// Package probe loads the eBPF programs and turns their records into events.
package probe

import (
	"bytes"
	"encoding/binary"
	"errors"
	"fmt"
	"strings"
	"unsafe"

	"github.com/cilium/ebpf"
	"github.com/cilium/ebpf/link"
	"github.com/cilium/ebpf/ringbuf"
	"github.com/cilium/ebpf/rlimit"
)

//go:generate go tool bpf2go -target amd64 lamp bpf/lamp.bpf.c -- -O2 -Wall

// Kind says what happened. The values match enum kind in lamp.bpf.c.
type Kind uint32

const (
	Open Kind = iota + 1
	Read
	Write
	Create
	Delete
	Rename
	Block
)

func (k Kind) String() string {
	names := [...]string{"?", "open", "read", "write", "create", "delete", "rename", "disk"}
	if int(k) >= len(names) {
		return "?"
	}
	return names[k]
}

// header is the fixed part of struct event.
type header struct {
	Cgroup    uint64
	IOCgroup  uint64
	Dev       uint32
	PID       uint32
	Bytes     uint32
	Op        uint32
	Kind      uint32
	PathLen   uint32
	Truncated uint32
	Comm      [16]byte
}

const headerSize = int(unsafe.Offsetof(header{}.Comm)) + 16

// Event is one record from the kernel.
type Event struct {
	Cgroup   uint64 // of the running task
	IOCgroup uint64 // Block only: whose data the request carries, 0 if unknown
	Dev      uint32 // kernel dev_t of the file system, or of the drive for Block
	PID      uint32
	Bytes    uint32
	Op       uint32
	Kind     Kind
	Comm     string
	Path     string // from the root of the file system
}

// Decode parses one ring buffer record.
func Decode(raw []byte) (Event, error) {
	var h header
	if len(raw) < headerSize {
		return Event{}, fmt.Errorf("short record: %d bytes", len(raw))
	}
	if err := binary.Read(bytes.NewReader(raw[:headerSize]), binary.NativeEndian, &h); err != nil {
		return Event{}, err
	}
	comm, _, _ := bytes.Cut(h.Comm[:], []byte{0})
	e := Event{
		Cgroup: h.Cgroup, IOCgroup: h.IOCgroup, Dev: h.Dev, PID: h.PID, Bytes: h.Bytes,
		Op: h.Op, Kind: Kind(h.Kind), Comm: string(comm),
	}
	if e.Kind != Block {
		e.Path = joinPath(raw[headerSize:], h.Truncated != 0)
	}
	return e, nil
}

// joinPath turns "leaf\0dir\0top\0" into "/top/dir/leaf".
func joinPath(b []byte, truncated bool) string {
	parts := strings.Split(strings.TrimSuffix(string(b), "\x00"), "\x00")
	for i, j := 0, len(parts)-1; i < j; i, j = i+1, j-1 {
		parts[i], parts[j] = parts[j], parts[i]
	}
	path := "/" + strings.Join(parts, "/")
	if truncated {
		path = "/…" + path
	}
	return path
}

// Probe is the set of attached programs.
type Probe struct {
	objs   lampObjects
	links  []link.Link
	reader *ringbuf.Reader

	// Missing lists the hooks that could not be attached.
	Missing []string
}

// Start loads the programs and attaches as many as the kernel accepts.
func Start() (*Probe, error) {
	if err := rlimit.RemoveMemlock(); err != nil {
		return nil, fmt.Errorf("raise memory limit: %w", err)
	}
	p := &Probe{}
	if err := loadLampObjects(&p.objs, nil); err != nil {
		return nil, fmt.Errorf("load eBPF programs (needs CAP_BPF, CAP_PERFMON and kernel BTF): %w", err)
	}

	for _, h := range []struct {
		name string
		prog *ebpf.Program
	}{
		{"security_file_open", p.objs.OnOpen},
		{"security_file_permission", p.objs.OnAccess},
		{"security_inode_create", p.objs.OnCreate},
		{"security_inode_mkdir", p.objs.OnMkdir},
		{"security_inode_unlink", p.objs.OnUnlink},
		{"security_inode_rmdir", p.objs.OnRmdir},
		{"security_inode_rename", p.objs.OnRename},
	} {
		l, err := link.AttachTracing(link.TracingOptions{Program: h.prog})
		if err != nil {
			p.Missing = append(p.Missing, fmt.Sprintf("%s: %v", h.name, err))
			continue
		}
		p.links = append(p.links, l)
	}
	l, err := link.AttachRawTracepoint(link.RawTracepointOptions{Name: "block_rq_issue", Program: p.objs.OnBlock})
	if err != nil {
		p.Missing = append(p.Missing, fmt.Sprintf("block_rq_issue: %v", err))
	} else {
		p.links = append(p.links, l)
	}
	if len(p.links) == 0 {
		p.Close()
		return nil, fmt.Errorf("no hook could be attached: %s", strings.Join(p.Missing, "; "))
	}

	p.reader, err = ringbuf.NewReader(p.objs.Events)
	if err != nil {
		p.Close()
		return nil, fmt.Errorf("open ring buffer: %w", err)
	}
	return p, nil
}

// Watch replaces the sets of watched file systems and drives (kernel dev_t).
func (p *Probe) Watch(filesystems, disks []uint32) error {
	return errors.Join(replace(p.objs.WatchedFs, filesystems), replace(p.objs.WatchedDisks, disks))
}

func replace(m *ebpf.Map, keys []uint32) error {
	want := make(map[uint32]bool, len(keys))
	for _, k := range keys {
		want[k] = true
		if err := m.Put(k, uint8(1)); err != nil {
			return err
		}
	}
	var key uint32
	var value uint8
	var stale []uint32
	it := m.Iterate()
	for it.Next(&key, &value) {
		if !want[key] {
			stale = append(stale, key)
		}
	}
	for _, k := range stale {
		if err := m.Delete(k); err != nil {
			return err
		}
	}
	return it.Err()
}

// Next blocks until the next event. It returns ringbuf.ErrClosed after Close.
func (p *Probe) Next() (Event, error) {
	record, err := p.reader.Read()
	if err != nil {
		return Event{}, err
	}
	return Decode(record.RawSample)
}

// Close detaches everything.
func (p *Probe) Close() {
	if p.reader != nil {
		p.reader.Close()
	}
	for _, l := range p.links {
		l.Close()
	}
	p.objs.Close()
}
