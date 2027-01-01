// lamplight-agent tells which container, path and drive are involved whenever
// a spinning drive is used, and reports the containers to Lamplight.
package main

import (
	"cmp"
	"context"
	"errors"
	"fmt"
	"log"
	"os"
	"os/signal"
	"path/filepath"
	"runtime"
	"slices"
	"strings"
	"syscall"
	"time"
	_ "time/tzdata" // so that TZ works in an empty image

	"github.com/cilium/ebpf/ringbuf"

	"github.com/pilovr/lamplight/agent/internal/docker"
	"github.com/pilovr/lamplight/agent/internal/drives"
	"github.com/pilovr/lamplight/agent/internal/history"
	"github.com/pilovr/lamplight/agent/internal/limits"
	"github.com/pilovr/lamplight/agent/internal/link"
	"github.com/pilovr/lamplight/agent/internal/probe"
	"github.com/pilovr/lamplight/agent/internal/processes"
	"github.com/pilovr/lamplight/agent/internal/report"
	"github.com/pilovr/lamplight/agent/internal/system"
	"github.com/pilovr/lamplight/agent/internal/volumes"
	"github.com/pilovr/lamplight/agent/internal/who"
)

const self = "lamplight-agent" // as the kernel shows the process name

type config struct {
	mountinfo, sys, cgroup, containers string
	watch                              []string // mount points; empty means all spinning drives
	sleepAfter, summaryEvery           time.Duration
}

func env(key, fallback string) string {
	return cmp.Or(os.Getenv(key), fallback)
}

func duration(key, fallback string) (time.Duration, error) {
	d, err := time.ParseDuration(env(key, fallback))
	if err != nil || d <= 0 {
		return 0, fmt.Errorf("%s: %q is not a duration like 10m", key, env(key, fallback))
	}
	return d, nil
}

func readConfig() (c config, err error) {
	c = config{
		mountinfo:  env("LAMPLIGHT_MOUNTINFO", "/proc/1/mountinfo"),
		sys:        env("LAMPLIGHT_SYS", "/sys"),
		cgroup:     env("LAMPLIGHT_CGROUP", "/sys/fs/cgroup"),
		containers: env("LAMPLIGHT_CONTAINERS", "/var/lib/docker/containers"),
	}
	for _, m := range strings.Split(os.Getenv("LAMPLIGHT_WATCH"), ",") {
		if m = strings.TrimSpace(m); m != "" {
			c.watch = append(c.watch, m)
		}
	}
	if c.sleepAfter, err = duration("LAMPLIGHT_SLEEP_AFTER", "10m"); err != nil {
		return c, err
	}
	c.summaryEvery, err = duration("LAMPLIGHT_SUMMARY_EVERY", "10m")
	return c, err
}

// watched is what the agent currently observes.
type watched struct {
	filesystems map[uint32]drives.Filesystem
	disks       map[uint32]string
}

func scan(c config) (watched, error) {
	w := watched{map[uint32]drives.Filesystem{}, map[uint32]string{}}
	all, err := drives.Scan(c.mountinfo, c.sys)
	if err != nil {
		return w, err
	}
	for _, fs := range all {
		wanted := fs.Rotational()
		if len(c.watch) > 0 {
			wanted = slices.ContainsFunc(fs.Mounts, func(m drives.Mount) bool { return slices.Contains(c.watch, m.Point) })
		}
		if !wanted {
			continue
		}
		w.filesystems[fs.Dev] = fs
		for _, d := range fs.Disks {
			// With an explicit list every drive below it counts, otherwise
			// only the spinning ones.
			if d.Rotational || len(c.watch) > 0 {
				w.disks[d.Dev] = d.Name
			}
		}
	}
	return w, nil
}

func (w watched) diskNames(fs drives.Filesystem) []string {
	var names []string
	for _, d := range fs.Disks {
		if _, ok := w.disks[d.Dev]; ok {
			names = append(names, d.Name)
		}
	}
	return names
}

func (w watched) describe() string {
	var parts []string
	for _, fs := range w.filesystems {
		point := fs.Mounts[0].Point
		for _, m := range fs.Mounts {
			if len(m.Point) < len(point) {
				point = m.Point
			}
		}
		parts = append(parts, fmt.Sprintf("%s (%s on %s)", point, fs.Type, cmp.Or(strings.Join(w.diskNames(fs), " "), "unknown drive")))
	}
	slices.Sort(parts)
	return strings.Join(parts, ", ")
}

func apply(p *probe.Probe, w watched, r *report.Reporter) error {
	var fs, disks []uint32
	for dev := range w.filesystems {
		fs = append(fs, dev)
	}
	for dev, name := range w.disks {
		disks = append(disks, dev)
		r.Watch(name)
	}
	return p.Watch(fs, disks)
}

type lookup interface{ Lookup(uint64) who.Name }

// caller names who did something.
func caller(names lookup, e probe.Event) string {
	// A request remembers whose data it carries, even when a kernel worker
	// sends it later. Without a cgroup of its own for disk traffic, a
	// container shows up only as its parent there, so the running task counts.
	if e.IOCgroup != 0 {
		if n := names.Lookup(e.IOCgroup); n.Container != "" {
			return n.Container
		}
	}
	if n := names.Lookup(e.Cgroup); n.Container != "" {
		return n.Container
	}
	for _, prefix := range []string{"kworker", "jbd2/", "btrfs", "md", "flush-"} {
		if e.Kind == probe.Block && strings.HasPrefix(e.Comm, prefix) {
			return "kernel (" + e.Comm + ")"
		}
	}
	return "host · " + e.Comm
}

func operation(op uint32) string {
	switch op {
	case 0:
		return "read"
	case 1:
		return "write"
	case 2:
		return "flush"
	case 3, 5:
		return "discard"
	case 34, 35:
		return report.Command
	default:
		return fmt.Sprintf("op%d", op)
	}
}

// connect reports to Lamplight in the background, if an address is configured.
// home returns a path below the user's folder, or "" without one.
func home(parts ...string) string {
	dir, err := os.UserHomeDir()
	if err != nil {
		return ""
	}
	return filepath.Join(append([]string{dir}, parts...)...)
}

func claudeFile() string {
	return env("LAMPLIGHT_CLAUDE_LIMITS", home(".cache", "lamplight", "claude-limits.json"))
}

func tokenFile(companion bool) string {
	fallback := "/link/agent-token"
	if companion {
		fallback = home(".config", "lamplight", "token")
	}
	return env("LAMPLIGHT_TOKEN_FILE", fallback)
}

func isCompanion() bool { return os.Getenv("LAMPLIGHT_COMPANION") == "1" }

// machine adds what only a further machine reports.
func machine(l *link.Link) {
	disks := []string{"/"}
	if more := os.Getenv("LAMPLIGHT_DISKS"); more != "" {
		disks = strings.Split(more, ",")
	}
	r := &system.Reader{Proc: "/proc", NetDev: env("LAMPLIGHT_NETDEV", "/proc/net/dev"), Disks: disks, Sys: env("LAMPLIGHT_SYS", "/sys")}
	l.System = r.Read
	if isCompanion() {
		r.GPU, r.OS = true, system.OSName("/etc/os-release")
		codex := env("CODEX_HOME", home(".codex"))
		l.Limits = func() []limits.Limit {
			return limits.Read(claudeFile(), filepath.Join(codex, "sessions"), time.Now())
		}
	}
}

// pairIfAsked pairs a machine that has a code and no token yet.
func pairIfAsked(ctx context.Context) error {
	code, file := os.Getenv("LAMPLIGHT_PAIR"), tokenFile(isCompanion())
	if _, err := os.Stat(file); code == "" || err == nil {
		return nil
	}
	name, _ := os.Hostname()
	name = env("LAMPLIGHT_NAME", name)
	if err := link.Pair(ctx, os.Getenv("LAMPLIGHT_SERVER"), code, name, kind(), file); err != nil {
		return fmt.Errorf("pair with Lamplight: %w", err)
	}
	log.Printf("paired with Lamplight as %q", name)
	return nil
}

func kind() string {
	if isCompanion() {
		return "pc"
	}
	return "server"
}

func connect(ctx context.Context, seen *history.Buffer, drivesWatched bool) bool {
	server := os.Getenv("LAMPLIGHT_SERVER")
	if server == "" {
		return false
	}
	l := &link.Link{Server: server, TokenFile: tokenFile(isCompanion()), History: seen}
	socket := env("LAMPLIGHT_DOCKER_SOCKET", "/var/run/docker.sock")
	// A further machine may have no Docker at all.
	if _, err := os.Stat(socket); err == nil || drivesWatched {
		l.Docker = docker.New(socket)
	}
	if drivesWatched {
		l.Volumes = func() (volumes.Report, error) {
			// The agent's own mount list: the probe folders are mounted into it.
			return volumes.Read("/proc/self/mountinfo", env("LAMPLIGHT_SYS", "/sys"),
				env("LAMPLIGHT_VOLUMES", "/host/volumes"), "/proc/mdstat")
		}
		// With the host's process list, process 1 is the host's and sees its network cards.
		l.System = (&system.Reader{Proc: "/proc", NetDev: env("LAMPLIGHT_NETDEV", "/proc/1/net/dev"), Sys: env("LAMPLIGHT_SYS", "/sys")}).Read
	} else {
		machine(l)
	}
	programs := &processes.Reader{Proc: "/proc", CPUs: runtime.NumCPU()}
	if programs.Visible() {
		l.Processes = programs.Read
	} else {
		log.Printf("MISSING processes outside of Docker: run the agent with the host's process list (pid: host)")
	}
	go l.Run(ctx)
	log.Printf("reporting to %s", server)
	return true
}

func run() error {
	stopped, cancel := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer cancel()
	// Drives are watched on the NAS only, not on a further machine.
	watching := os.Getenv("LAMPLIGHT_DRIVES") != "0" && !isCompanion()
	if err := pairIfAsked(stopped); err != nil {
		return err
	}
	seen := history.New()
	connected := connect(stopped, seen, watching)
	if !watching {
		if !connected {
			return errors.New("set LAMPLIGHT_SERVER to the address of Lamplight")
		}
		<-stopped.Done()
		return nil
	}
	err := watchDrives(stopped, seen)
	// Each source can fail alone: without drive watching the containers are
	// still reported.
	if err != nil && connected {
		log.Printf("MISSING drive watching: %v", err)
		<-stopped.Done()
		return nil
	}
	return err
}

func watchDrives(stopped context.Context, seen *history.Buffer) error {
	c, err := readConfig()
	if err != nil {
		return err
	}
	w, err := scan(c)
	if err != nil {
		return fmt.Errorf("read the mounted file systems: %w", err)
	}
	if len(w.filesystems) == 0 {
		return errors.New("nothing to watch: no file system on a spinning drive was found (set LAMPLIGHT_WATCH to mount points to watch anyway)")
	}

	p, err := probe.Start()
	if err != nil {
		return err
	}
	defer p.Close()

	r := report.New(os.Stdout, c.sleepAfter, time.Now())
	r.Sink = seen
	if err := apply(p, w, r); err != nil {
		return fmt.Errorf("set what to watch: %w", err)
	}

	log.Printf("watching %s", w.describe())
	for _, m := range p.Missing {
		log.Printf("MISSING hook %s", m)
	}
	names := who.New(c.cgroup, c.containers)
	if n, err := names.Known(); err != nil || n == 0 {
		log.Printf("MISSING container names: none readable in %s (%v); ids are shown instead", c.containers, err)
	} else {
		log.Printf("%d container names readable", n)
	}
	if _, err := os.Stat(c.cgroup + "/cgroup.controllers"); err != nil {
		log.Printf("MISSING cgroup tree at %s; containers cannot be told apart", c.cgroup)
	}
	log.Printf("a drive counts as asleep after %s without requests", c.sleepAfter)

	eventCh := make(chan probe.Event, 1024)
	failed := make(chan error, 1)
	go func() {
		for {
			e, err := p.Next()
			if errors.Is(err, ringbuf.ErrClosed) {
				return
			}
			if err != nil {
				failed <- err
				return
			}
			eventCh <- e
		}
	}()

	tick := time.NewTicker(time.Second)
	rescan := time.NewTicker(time.Minute)
	summary := time.NewTicker(c.summaryEvery)

	for {
		select {
		case e := <-eventCh:
			now := time.Now()
			if e.Kind == probe.Block {
				if e.Comm == self {
					r.OwnRequests++
				}
				r.Request(report.IO{Time: now, Disk: w.disks[e.Dev], Op: operation(e.Op), Bytes: uint64(e.Bytes), Who: caller(names, e)})
				continue
			}
			fs, ok := w.filesystems[e.Dev]
			if !ok {
				continue
			}
			if e.Comm == self {
				r.OwnFiles++
			}
			kind := e.Kind.String()
			if e.Kind == probe.Open && e.Op == 1 {
				kind = "open-w"
			}
			r.File(report.Access{Time: now, Kind: kind, Who: caller(names, e), Path: fs.HostPath(e.Path), Disks: w.diskNames(fs)})
		case now := <-tick.C:
			r.Tick(now)
			seen.Watching(now)
		case <-rescan.C:
			next, err := scan(c)
			if err != nil {
				log.Printf("MISSING mounted file systems, keeping the last list: %v", err)
				continue
			}
			changed := next.describe() != w.describe()
			w = next
			if err := apply(p, w, r); err != nil {
				log.Printf("MISSING could not update what is watched: %v", err)
			} else if changed {
				log.Printf("now watching %s", w.describe())
			}
		case now := <-summary.C:
			r.Summary(now)
		case err := <-failed:
			return fmt.Errorf("read events: %w", err)
		case <-stopped.Done():
			r.Summary(time.Now())
			return nil
		}
	}
}

// command handles the one-off subcommands.
func command(args []string) error {
	switch {
	case args[0] == "statusline":
		return limits.Statusline(os.Stdin, os.Stdout, claudeFile(), time.Now())
	case args[0] == "pair" && len(args) == 3:
		// Pairing by hand is how a PC is set up.
		name, _ := os.Hostname()
		file := tokenFile(true)
		if err := link.Pair(context.Background(), args[1], args[2], env("LAMPLIGHT_NAME", name), "pc", file); err != nil {
			return err
		}
		conf := filepath.Join(filepath.Dir(file), "companion.env")
		if err := os.WriteFile(conf, []byte("LAMPLIGHT_SERVER="+args[1]+"\n"), 0o600); err != nil {
			return err
		}
		fmt.Println("paired; now start the companion: systemctl --user enable --now lamplight-companion")
		return nil
	}
	return errors.New("usage: lamplight-agent [pair <address> <code> | statusline]")
}

func main() {
	log.SetFlags(log.LstdFlags)
	log.SetOutput(os.Stdout)
	if len(os.Args) > 1 {
		if err := command(os.Args[1:]); err != nil {
			fmt.Fprintln(os.Stderr, "lamplight-agent:", err)
			os.Exit(1)
		}
		return
	}
	if err := run(); err != nil {
		log.Fatalf("lamplight-agent: %v", err)
	}
}
