// Package volumes says how full the volumes are and whether their RAID is whole.
// It asks the kernel only: statfs and /proc/mdstat are answered from memory and
// do not read from a drive.
package volumes

import (
	"bufio"
	"io"
	"os"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"syscall"

	"github.com/pilovr/lamplight/agent/internal/drives"
)

// Raid is one md array.
type Raid struct {
	Name    string   `json:"name"`
	Level   string   `json:"level"`
	Members []string `json:"members"`
	Total   int      `json:"total"`
	Active  int      `json:"active"`
}

// Disk is one drive below a volume.
type Disk struct {
	Name       string `json:"name"`
	Rotational bool   `json:"rotational"`
}

// Volume is one file system a probe folder was mounted from.
type Volume struct {
	Name  string `json:"name"`
	Type  string `json:"type"`
	Total uint64 `json:"total"`
	Used  uint64 `json:"used"`
	Disks []Disk `json:"disks"`
}

// Report is the state of the storage.
type Report struct {
	Volumes []Volume `json:"volumes"`
	Raid    []Raid   `json:"raid"`
}

var (
	head   = regexp.MustCompile(`^(md\w+) : \w+(?: \([\w-]+\))? (raid\d+|linear) (.+)$`)
	member = regexp.MustCompile(`^(nvme\d+n\d+|mmcblk\d+|[a-z]+)`)
	counts = regexp.MustCompile(`\[(\d+)/(\d+)\]`)
)

// ParseMdstat reads the arrays from /proc/mdstat.
func ParseMdstat(r io.Reader) []Raid {
	out := []Raid{}
	s := bufio.NewScanner(r)
	for s.Scan() {
		line := s.Text()
		if m := head.FindStringSubmatch(line); m != nil {
			raid := Raid{Name: m[1], Level: m[2], Members: []string{}}
			for _, f := range strings.Fields(m[3]) {
				if name := member.FindString(f); name != "" {
					raid.Members = append(raid.Members, name)
				}
			}
			slices.Sort(raid.Members)
			raid.Members = slices.Compact(raid.Members)
			raid.Total, raid.Active = len(raid.Members), len(raid.Members)
			out = append(out, raid)
		} else if m := counts.FindStringSubmatch(line); m != nil && len(out) > 0 {
			out[len(out)-1].Total, _ = strconv.Atoi(m[1])
			out[len(out)-1].Active, _ = strconv.Atoi(m[2])
		}
	}
	return out
}

// Read looks at every probe folder below root, such as /host/volumes/big.
func Read(mountinfo, sys, root, mdstat string) (Report, error) {
	out := Report{Volumes: []Volume{}, Raid: []Raid{}}
	if f, err := os.Open(mdstat); err == nil {
		out.Raid = ParseMdstat(f)
		f.Close()
	}
	all, err := drives.Scan(mountinfo, sys)
	if err != nil {
		return out, err
	}
	for _, fs := range all {
		for _, m := range fs.Mounts {
			name, ok := strings.CutPrefix(m.Point, root+"/")
			if !ok || strings.Contains(name, "/") {
				continue
			}
			var st syscall.Statfs_t
			if syscall.Statfs(m.Point, &st) != nil {
				continue
			}
			v := Volume{Name: name, Type: fs.Type, Total: st.Blocks * uint64(st.Bsize), Disks: []Disk{}}
			v.Used = v.Total - st.Bavail*uint64(st.Bsize)
			for _, d := range fs.Disks {
				v.Disks = append(v.Disks, Disk{d.Name, d.Rotational})
			}
			slices.SortFunc(v.Disks, func(a, b Disk) int { return strings.Compare(a.Name, b.Name) })
			out.Volumes = append(out.Volumes, v)
		}
	}
	slices.SortFunc(out.Volumes, func(a, b Volume) int { return strings.Compare(a.Name, b.Name) })
	return out, nil
}
