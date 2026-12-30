// Package who names the container behind a cgroup id. It reads the host's
// cgroup tree and Docker's container folder, never the Docker socket.
package who

import (
	"encoding/json"
	"io/fs"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"syscall"
	"time"
)

var containerID = regexp.MustCompile(`[0-9a-f]{64}`)

// Resolver maps cgroup ids to names.
type Resolver struct {
	cgroupRoot string
	containers string
	paths      map[uint64]string
	names      map[string]string
	scanned    time.Time
}

// New returns a resolver for the given cgroup v2 mount and container folder.
func New(cgroupRoot, containers string) *Resolver {
	return &Resolver{cgroupRoot: cgroupRoot, containers: containers, names: map[string]string{}}
}

// Name is the answer for one cgroup.
type Name struct {
	Container string // empty if the cgroup is not a container
	Unit      string // last part of the cgroup path, empty for the root
}

// Lookup names a cgroup id.
func (r *Resolver) Lookup(id uint64) Name {
	path, ok := r.paths[id]
	// A new container has a new cgroup: read the tree again, but not too often.
	if !ok && time.Since(r.scanned) > time.Second {
		r.scan()
		path, ok = r.paths[id]
	}
	if !ok || path == "." {
		return Name{}
	}
	n := Name{Unit: filepath.Base(path)}
	if cid := containerID.FindString(path); cid != "" {
		n.Container = r.containerName(cid)
	}
	return n
}

func (r *Resolver) scan() {
	r.scanned = time.Now()
	paths := map[uint64]string{}
	filepath.WalkDir(r.cgroupRoot, func(p string, d fs.DirEntry, err error) error {
		if err != nil || !d.IsDir() {
			return nil
		}
		info, err := d.Info()
		if err != nil {
			return nil
		}
		// The inode number of a cgroup directory is its cgroup id.
		if st, ok := info.Sys().(*syscall.Stat_t); ok {
			rel, _ := filepath.Rel(r.cgroupRoot, p)
			paths[st.Ino] = rel
		}
		return nil
	})
	r.paths = paths
}

func (r *Resolver) containerName(id string) string {
	if n, ok := r.names[id]; ok {
		return n
	}
	name, err := readName(filepath.Join(r.containers, id, "config.v2.json"))
	if err != nil {
		return id[:12]
	}
	r.names[id] = name
	return name
}

// readName takes the name out of Docker's file and drops everything else,
// which includes the container's environment variables.
func readName(path string) (string, error) {
	raw, err := os.ReadFile(path)
	if err != nil {
		return "", err
	}
	var c struct{ Name string }
	if err := json.Unmarshal(raw, &c); err != nil {
		return "", err
	}
	if c.Name == "" {
		return "", fs.ErrNotExist
	}
	return strings.TrimPrefix(c.Name, "/"), nil
}

// Known reports how many container names can be read.
func (r *Resolver) Known() (int, error) {
	entries, err := os.ReadDir(r.containers)
	if err != nil {
		return 0, err
	}
	n := 0
	for _, e := range entries {
		if _, err := readName(filepath.Join(r.containers, e.Name(), "config.v2.json")); err == nil {
			n++
		}
	}
	return n, nil
}
