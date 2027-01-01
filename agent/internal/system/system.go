// Package system says how busy a machine is, from /proc and statfs.
package system

import (
	"bufio"
	"io"
	"os"
	"runtime"
	"slices"
	"strconv"
	"strings"
	"sync"
	"syscall"
	"time"
)

// Disk is how full one file system is.
type Disk struct {
	Path  string `json:"path"`
	Total uint64 `json:"total"`
	Used  uint64 `json:"used"`
}

// System is one look at a machine.
type System struct {
	CPUs   int     `json:"cpus"`
	CPU    float64 `json:"cpu"` // percent of the whole machine
	Memory uint64  `json:"memory"`
	Used   uint64  `json:"used"`
	Net    float64 `json:"net"` // bytes per second
	Uptime uint64  `json:"uptime"`
	Disks  []Disk  `json:"disks"`
	// Degrees Celsius; missing where there is no sensor.
	Temperature float64            `json:"temperature,omitempty"`
	SSDs        map[string]float64 `json:"ssds,omitempty"`
	GPU         *float64           `json:"gpu,omitempty"` // percent
	OS          string             `json:"os,omitempty"`
}

// Reader keeps the counters, which only mean something next to the previous ones.
type Reader struct {
	Proc   string // usually /proc
	NetDev string // usually /proc/net/dev
	Disks  []string
	Sys    string // usually /sys
	// GPU also asks for the load of the graphics card, which only a PC has a use for.
	GPU bool
	OS  string

	gpuAt time.Time
	gpu   *float64

	mu          sync.Mutex
	at          time.Time
	busy, total uint64
	net         uint64
}

func cpuTimes(r io.Reader) (busy, total uint64) {
	s := bufio.NewScanner(r)
	for s.Scan() {
		f := strings.Fields(s.Text())
		if len(f) < 6 || f[0] != "cpu" {
			continue
		}
		// Guest time is already part of user time.
		for i, v := range f[1:min(len(f), 9)] {
			n, _ := strconv.ParseUint(v, 10, 64)
			total += n
			if i != 3 && i != 4 { // idle, iowait
				busy += n
			}
		}
		return
	}
	return
}

func memory(r io.Reader) (total, used uint64) {
	var available uint64
	s := bufio.NewScanner(r)
	for s.Scan() {
		f := strings.Fields(s.Text())
		if len(f) < 2 {
			continue
		}
		n, _ := strconv.ParseUint(f[1], 10, 64)
		switch f[0] {
		case "MemTotal:":
			total = n * 1024
		case "MemAvailable:":
			available = n * 1024
		}
	}
	return total, total - min(available, total)
}

// traffic sums what went through real network cards. Bridges and container
// interfaces would count the same bytes again.
func traffic(r io.Reader) (sum uint64) {
	s := bufio.NewScanner(r)
	for s.Scan() {
		name, rest, ok := strings.Cut(strings.TrimSpace(s.Text()), ":")
		f := strings.Fields(rest)
		if !ok || len(f) < 9 || name == "lo" || slices.ContainsFunc([]string{"veth", "br-", "docker", "virbr", "tun", "tap"}, func(p string) bool { return strings.HasPrefix(name, p) }) {
			continue
		}
		for _, i := range []int{0, 8} {
			n, _ := strconv.ParseUint(f[i], 10, 64)
			sum += n
		}
	}
	return
}

func open(path string, read func(io.Reader)) {
	if f, err := os.Open(path); err == nil {
		defer f.Close()
		read(f)
	}
}

// Read looks at the machine. The first call has no rates yet.
func (r *Reader) Read() System {
	r.mu.Lock()
	defer r.mu.Unlock()
	out := System{CPUs: runtime.NumCPU(), Disks: []Disk{}}
	var busy, total, net uint64
	open(r.Proc+"/stat", func(f io.Reader) { busy, total = cpuTimes(f) })
	open(r.Proc+"/meminfo", func(f io.Reader) { out.Memory, out.Used = memory(f) })
	open(r.Proc+"/uptime", func(f io.Reader) {
		b, _ := io.ReadAll(f)
		if first, _, ok := strings.Cut(string(b), " "); ok {
			seconds, _ := strconv.ParseFloat(first, 64)
			out.Uptime = uint64(seconds)
		}
	})
	open(r.NetDev, func(f io.Reader) { net = traffic(f) })
	now := time.Now()
	if !r.at.IsZero() {
		if total > r.total && busy >= r.busy {
			out.CPU = float64(busy-r.busy) / float64(total-r.total) * 100
		}
		if seconds := now.Sub(r.at).Seconds(); net >= r.net && seconds > 0 {
			out.Net = float64(net-r.net) / seconds
		}
	}
	r.at, r.busy, r.total, r.net = now, busy, total, net
	out.OS = r.OS
	if r.Sys != "" {
		out.Temperature, out.SSDs = temperatures(r.Sys)
	}
	if r.GPU && now.Sub(r.gpuAt) > 5*time.Second {
		r.gpuAt, r.gpu = now, nil
		load, ok := nvidiaLoad(r.Sys)
		if other, found := gpuLoad(r.Sys); found {
			load, ok = max(load, other), true
		}
		if ok {
			r.gpu = &load
		}
	}
	out.GPU = r.gpu
	for _, path := range r.Disks {
		var st syscall.Statfs_t
		if syscall.Statfs(path, &st) == nil {
			size := st.Blocks * uint64(st.Bsize)
			out.Disks = append(out.Disks, Disk{path, size, size - st.Bavail*uint64(st.Bsize)})
		}
	}
	return out
}
