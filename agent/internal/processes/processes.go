// Package processes sums up what runs outside of Docker, by program. It reads
// what every user may read in /proc and passes on names only: never the
// arguments, which can hold passwords.
package processes

import (
	"cmp"
	"os"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"
)

// Program is all processes of one name.
type Program struct {
	Name  string  `json:"name"`
	Count int     `json:"count"`
	CPU   float64 `json:"cpu"` // percent of the whole machine
	RAM   uint64  `json:"ram"`
	// Disk is missing where the system does not let the agent read it.
	Disk *float64 `json:"disk,omitempty"`
}

const (
	ticksPerSecond = 100 // USER_HZ, the same on every common Linux
	limit          = 60
)

type sample struct {
	ticks, bytes uint64
	io           bool
}

// Reader keeps the counters between two looks.
type Reader struct {
	Proc string
	CPUs int

	mu   sync.Mutex
	at   time.Time
	last map[string]sample
}

func read(path string) string {
	b, _ := os.ReadFile(path)
	return string(b)
}

// Visible reports whether the processes of the machine can be seen: a container
// without the host's process list only finds itself.
func (r *Reader) Visible() bool {
	first := strings.TrimSpace(read(filepath.Join(r.Proc, "1", "comm")))
	return first != "" && !strings.HasPrefix(first, "lamplight")
}

// name prefers the file that was started over the shortened kernel name.
func name(dir string) (string, bool) {
	argv0, _, _ := strings.Cut(read(filepath.Join(dir, "cmdline")), "\x00")
	if argv0 == "" {
		return "", false // a kernel thread
	}
	// Some programs rewrite their command line into a sentence.
	argv0, _, _ = strings.Cut(argv0, " ")
	base := strings.TrimSuffix(filepath.Base(strings.TrimPrefix(argv0, "-")), ":")
	if base == "" || base == "." || base == "exe" {
		base = strings.TrimSpace(read(filepath.Join(dir, "comm")))
	}
	return base[:min(len(base), 60)], base != ""
}

func inContainer(cgroup string) bool {
	return strings.Contains(cgroup, "/docker-") || strings.Contains(cgroup, "/docker/") || strings.Contains(cgroup, "libpod-")
}

// ticks returns the CPU time used and when the process started.
func ticks(stat string) (used uint64, started string) {
	// The name is in brackets and may itself hold spaces.
	f := strings.Fields(stat[strings.LastIndexByte(stat, ')')+1:])
	if len(f) < 20 {
		return 0, ""
	}
	user, _ := strconv.ParseUint(f[11], 10, 64)
	system, _ := strconv.ParseUint(f[12], 10, 64)
	return user + system, f[19]
}

// private is the memory only this process uses: shared pages would be counted
// once for every process of a program.
func private(statm string) uint64 {
	f := strings.Fields(statm)
	if len(f) < 3 {
		return 0
	}
	resident, _ := strconv.ParseUint(f[1], 10, 64)
	shared, _ := strconv.ParseUint(f[2], 10, 64)
	return (resident - min(shared, resident)) * uint64(os.Getpagesize())
}

func traffic(io string) (sum uint64, ok bool) {
	for _, line := range strings.Split(io, "\n") {
		key, value, _ := strings.Cut(line, ": ")
		if key == "read_bytes" || key == "write_bytes" {
			n, _ := strconv.ParseUint(value, 10, 64)
			sum, ok = sum+n, true
		}
	}
	return
}

// Read returns the programs that use the most. The first call has no rates yet.
func (r *Reader) Read() []Program {
	r.mu.Lock()
	defer r.mu.Unlock()
	now := time.Now()
	seconds := now.Sub(r.at).Seconds()
	entries, _ := os.ReadDir(r.Proc)
	next := map[string]sample{}
	sums := map[string]*Program{}
	for _, e := range entries {
		if _, err := strconv.Atoi(e.Name()); err != nil {
			continue
		}
		dir := filepath.Join(r.Proc, e.Name())
		if inContainer(read(filepath.Join(dir, "cgroup"))) {
			continue
		}
		title, ok := name(dir)
		if !ok {
			continue
		}
		p := sums[title]
		if p == nil {
			p = &Program{Name: title}
			sums[title] = p
		}
		p.Count++
		p.RAM += private(read(filepath.Join(dir, "statm")))
		used, started := ticks(read(filepath.Join(dir, "stat")))
		bytes, io := traffic(read(filepath.Join(dir, "io")))
		key := e.Name() + "/" + started
		next[key] = sample{used, bytes, io}
		if io && p.Disk == nil {
			p.Disk = new(float64)
		}
		// Only a process seen before has a rate.
		if before, ok := r.last[key]; ok && seconds > 0 {
			if used >= before.ticks {
				p.CPU += float64(used-before.ticks) / ticksPerSecond / seconds / float64(max(r.CPUs, 1)) * 100
			}
			if io && before.io && bytes >= before.bytes {
				*p.Disk += float64(bytes-before.bytes) / seconds
			}
		}
	}
	r.at, r.last = now, next
	out := make([]Program, 0, len(sums))
	for _, p := range sums {
		out = append(out, *p)
	}
	// Busy programs first, then large ones, so that neither gets cut off.
	weight := func(p Program) float64 { return p.CPU*200e6 + float64(p.RAM) }
	slices.SortFunc(out, func(a, b Program) int {
		return cmp.Or(cmp.Compare(weight(b), weight(a)), strings.Compare(a.Name, b.Name))
	})
	return out[:min(len(out), limit)]
}
