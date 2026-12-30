// Package drives finds out which mounted file system lives on which drive.
// It reads only mountinfo and sysfs, so it never touches a drive.
package drives

import (
	"bufio"
	"io"
	"os"
	"path/filepath"
	"slices"
	"sort"
	"strconv"
	"strings"
)

// Mount is one line of mountinfo that is backed by a block device.
type Mount struct {
	Dev    uint32 // kernel dev_t of the file system
	Root   string // directory of the file system that is mounted
	Point  string // where it is mounted
	Type   string
	Source string
}

// Disk is a physical drive.
type Disk struct {
	Name       string
	Dev        uint32
	Rotational bool
}

// Filesystem is one file system with every place it is mounted at.
type Filesystem struct {
	Dev    uint32
	Type   string
	Mounts []Mount
	Disks  []Disk
}

// Rotational reports whether any of the drives under the file system spins.
func (f Filesystem) Rotational() bool {
	return slices.ContainsFunc(f.Disks, func(d Disk) bool { return d.Rotational })
}

// HostPath turns a path inside the file system into the path on the host.
func (f Filesystem) HostPath(path string) string {
	best, bestLen := path, -1
	for _, m := range f.Mounts {
		root := strings.TrimSuffix(m.Root, "/")
		if path != root && !strings.HasPrefix(path, root+"/") {
			continue
		}
		p := filepath.Join(m.Point, strings.TrimPrefix(path, root))
		// The deepest mounted directory wins, then the shortest result.
		if len(root) > bestLen || (len(root) == bestLen && len(p) < len(best)) {
			best, bestLen = p, len(root)
		}
	}
	return best
}

func devT(majorMinor string) (uint32, bool) {
	a, b, ok := strings.Cut(strings.TrimSpace(majorMinor), ":")
	major, err1 := strconv.ParseUint(a, 10, 12)
	minor, err2 := strconv.ParseUint(b, 10, 20)
	return uint32(major<<20 | minor), ok && err1 == nil && err2 == nil
}

var unescape = strings.NewReplacer(`\040`, " ", `\011`, "\t", `\012`, "\n", `\134`, `\`)

// ParseMountinfo returns the mounts that come from a block device.
func ParseMountinfo(r io.Reader) ([]Mount, error) {
	var mounts []Mount
	s := bufio.NewScanner(r)
	s.Buffer(make([]byte, 64*1024), 1024*1024)
	for s.Scan() {
		left, right, ok := strings.Cut(s.Text(), " - ")
		l, rf := strings.Fields(left), strings.Fields(right)
		if !ok || len(l) < 5 || len(rf) < 2 || !strings.HasPrefix(rf[1], "/dev/") {
			continue
		}
		dev, ok := devT(l[2])
		if !ok {
			continue
		}
		mounts = append(mounts, Mount{
			Dev: dev, Root: unescape.Replace(l[3]), Point: unescape.Replace(l[4]),
			Type: rf[0], Source: unescape.Replace(rf[1]),
		})
	}
	return mounts, s.Err()
}

// Scan combines the mounts with the drives below them.
func Scan(mountinfo, sys string) ([]Filesystem, error) {
	f, err := os.Open(mountinfo)
	if err != nil {
		return nil, err
	}
	defer f.Close()
	mounts, err := ParseMountinfo(f)
	if err != nil {
		return nil, err
	}

	byDev := map[uint32]*Filesystem{}
	var order []uint32
	for _, m := range mounts {
		fs := byDev[m.Dev]
		if fs == nil {
			fs = &Filesystem{Dev: m.Dev, Type: m.Type, Disks: disksFor(sys, m)}
			byDev[m.Dev] = fs
			order = append(order, m.Dev)
		}
		fs.Mounts = append(fs.Mounts, m)
	}
	out := make([]Filesystem, 0, len(order))
	for _, dev := range order {
		out = append(out, *byDev[dev])
	}
	return out, nil
}

func exists(path string) bool {
	_, err := os.Stat(path)
	return err == nil
}

// blockName finds the sysfs name of the device a mount comes from.
func blockName(sys string, m Mount) string {
	class := filepath.Join(sys, "class/block")
	base := filepath.Base(m.Source)
	if exists(filepath.Join(class, base)) {
		return base
	}
	// /dev/mapper/<name> is listed in sysfs as dm-N.
	names, _ := filepath.Glob(filepath.Join(class, "*/dm/name"))
	for _, n := range names {
		if b, err := os.ReadFile(n); err == nil && strings.TrimSpace(string(b)) == base {
			return filepath.Base(filepath.Dir(filepath.Dir(n)))
		}
	}
	link := filepath.Join(sys, "dev/block", strconv.Itoa(int(m.Dev>>20))+":"+strconv.Itoa(int(m.Dev&0xfffff)))
	if target, err := filepath.EvalSymlinks(link); err == nil {
		return filepath.Base(target)
	}
	return ""
}

func disksFor(sys string, m Mount) []Disk {
	name := blockName(sys, m)
	if name == "" {
		return nil
	}
	members := []string{name}
	// btrfs can span several devices while mountinfo names only one.
	if m.Type == "btrfs" {
		if found, _ := filepath.Glob(filepath.Join(sys, "fs/btrfs/*/devices", name)); len(found) > 0 {
			all, _ := os.ReadDir(filepath.Dir(found[0]))
			for _, e := range all {
				members = append(members, e.Name())
			}
		}
	}

	seen := map[string]Disk{}
	for _, member := range members {
		walk(sys, member, seen, 0)
	}
	disks := make([]Disk, 0, len(seen))
	for _, d := range seen {
		disks = append(disks, d)
	}
	sort.Slice(disks, func(i, j int) bool { return disks[i].Name < disks[j].Name })
	return disks
}

// walk follows RAID, LVM, encryption and partitions down to whole drives.
func walk(sys, name string, out map[string]Disk, depth int) {
	dir := filepath.Join(sys, "class/block", name)
	if depth > 8 || !exists(dir) {
		return
	}
	if slaves, _ := os.ReadDir(filepath.Join(dir, "slaves")); len(slaves) > 0 {
		for _, s := range slaves {
			walk(sys, s.Name(), out, depth+1)
		}
		return
	}
	if exists(filepath.Join(dir, "partition")) {
		if real, err := filepath.EvalSymlinks(dir); err == nil {
			walk(sys, filepath.Base(filepath.Dir(real)), out, depth+1)
		}
		return
	}
	raw, err := os.ReadFile(filepath.Join(dir, "dev"))
	if err != nil {
		return
	}
	dev, ok := devT(string(raw))
	if !ok {
		return
	}
	rot, _ := os.ReadFile(filepath.Join(dir, "queue/rotational"))
	out[name] = Disk{Name: name, Dev: dev, Rotational: strings.TrimSpace(string(rot)) == "1"}
}
