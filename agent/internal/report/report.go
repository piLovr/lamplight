// Package report decides what gets printed: it keeps floods short, notices
// when a resting drive is used again, and counts the agent's own accesses.
package report

import (
	"fmt"
	"io"
	"maps"
	"slices"
	"sort"
	"strings"
	"time"

	"github.com/pilovr/lamplight/agent/internal/history"
)

// Command is the Op of a request that sends a device command.
const Command = "command"

const (
	window      = 10 * time.Second
	filesPerWin = 15 // lines per caller and kind within one window
	diskPerWin  = 1  // lines per drive, caller and operation

	causeBefore = 5 * time.Second
	// A drive takes several seconds to spin up, and the file is only reported
	// once it could be opened, so the wake report waits for what follows.
	causeAfter = 20 * time.Second
)

// Access is one file access on a watched file system.
type Access struct {
	Time  time.Time
	Kind  string
	Who   string
	Path  string
	Disks []string
}

// IO is one request to a watched drive.
type IO struct {
	Time  time.Time
	Disk  string
	Op    string
	Bytes uint64
	Who   string
}

type burst struct {
	start      time.Time
	printed    int
	suppressed int
	bytes      uint64
	text       string
}

type drive struct {
	last     time.Time // zero until the first request
	since    time.Time // start of the current quiet time
	longest  time.Duration
	requests int
	wakes    int
	// Device commands by caller. They move no data.
	commands map[string]int
}

// Sink also gets what the lines say, for the history.
type Sink interface {
	Active(disk string, at time.Time, who string, bytes uint64)
	Woke(history.Wake)
}

type wake struct {
	at    time.Time
	disk  string
	idle  time.Duration
	first IO
}

// Reporter turns accesses and requests into lines.
type Reporter struct {
	out        io.Writer
	sleepAfter time.Duration
	start      time.Time
	bursts     map[string]*burst
	drives     map[string]*drive
	recent     []Access
	wakes      []wake

	OwnFiles, OwnRequests int
	// Sink may stay nil.
	Sink Sink
}

// New returns a reporter. A drive that was quiet for sleepAfter is assumed to
// have spun down.
func New(out io.Writer, sleepAfter time.Duration, now time.Time) *Reporter {
	return &Reporter{
		out: out, sleepAfter: sleepAfter, start: now,
		bursts: map[string]*burst{}, drives: map[string]*drive{},
	}
}

func (r *Reporter) line(t time.Time, format string, args ...any) {
	fmt.Fprintf(r.out, "%s "+format+"\n", append([]any{t.Format("2006-01-02 15:04:05")}, args...)...)
}

// allow reports whether another line may be printed for key, and otherwise
// counts it for the summary of the window.
func (r *Reporter) allow(key, text string, limit int, bytes uint64, now time.Time) bool {
	b := r.bursts[key]
	if b == nil || now.Sub(b.start) >= window {
		if b != nil {
			r.flush(b, now)
		}
		b = &burst{start: now, text: text}
		r.bursts[key] = b
	}
	if b.printed < limit {
		b.printed++
		return true
	}
	b.suppressed++
	b.bytes += bytes
	return false
}

func (r *Reporter) flush(b *burst, now time.Time) {
	if b.suppressed == 0 {
		return
	}
	size := ""
	if b.bytes > 0 {
		size = ", " + Size(b.bytes)
	}
	r.line(now, "  … %d more%s: %s", b.suppressed, size, b.text)
}

// Watch registers a drive so that it appears in the summary even when unused.
func (r *Reporter) Watch(disk string) {
	if r.drives[disk] == nil {
		r.drives[disk] = &drive{since: r.start, commands: map[string]int{}}
	}
}

// File records a file access.
func (r *Reporter) File(a Access) {
	r.recent = append(r.recent, a)
	r.prune(a.Time)
	what := a.Kind + " by " + a.Who
	if r.allow("file|"+a.Kind+"|"+a.Who, what, filesPerWin, 0, a.Time) {
		r.line(a.Time, "%-6s %s  %s  [%s]", a.Kind, a.Who, a.Path, strings.Join(a.Disks, " "))
	}
}

// Request records a request to a drive.
func (r *Reporter) Request(q IO) {
	r.Watch(q.Disk)
	d := r.drives[q.Disk]
	// A health or power query, such as from smartctl, moves no data. Monitoring
	// tools send them all the time, so counting them as use would hide every
	// rest of the drive. The first one per caller is shown, the summary counts.
	if q.Op == Command {
		if d.commands[q.Who] == 0 {
			r.line(q.Time, "disk   %s  command by %s (further ones are only counted in the summary)", q.Disk, q.Who)
		}
		d.commands[q.Who]++
		return
	}
	idle := q.Time.Sub(d.since)
	d.longest = max(d.longest, idle)
	d.requests++
	// Before the first request nothing is known about the drive, unless the
	// agent has already watched it rest for long enough.
	if idle >= r.sleepAfter {
		d.wakes++
		r.wakes = append(r.wakes, wake{at: q.Time, disk: q.Disk, idle: idle, first: q})
	}
	d.last, d.since = q.Time, q.Time
	if r.Sink != nil {
		r.Sink.Active(q.Disk, q.Time, q.Who, q.Bytes)
	}

	what := fmt.Sprintf("%s %s by %s", q.Disk, q.Op, q.Who)
	if r.allow("disk|"+what, what, diskPerWin, q.Bytes, q.Time) {
		r.line(q.Time, "disk   %s  %s %s  by %s", q.Disk, q.Op, Size(q.Bytes), q.Who)
	}
}

func (r *Reporter) prune(now time.Time) {
	// Keep what a pending wake report may still need.
	limit := now.Add(-causeBefore - causeAfter)
	i := 0
	for i < len(r.recent) && r.recent[i].Time.Before(limit) {
		i++
	}
	if len(r.recent)-i > 2000 {
		i = len(r.recent) - 2000
	}
	r.recent = r.recent[i:]
}

// Tick prints what became due. Call it about once a second.
func (r *Reporter) Tick(now time.Time) {
	for key, b := range r.bursts {
		if now.Sub(b.start) >= window {
			r.flush(b, now)
			delete(r.bursts, key)
		}
	}
	r.wakes = slices.DeleteFunc(r.wakes, func(w wake) bool {
		if now.Sub(w.at) < causeAfter {
			return false
		}
		r.printWake(w)
		return true
	})
}

func (r *Reporter) printWake(w wake) {
	r.line(w.at, "WAKE   %s used again after %s of rest, first request: %s %s by %s",
		w.disk, w.idle.Round(time.Second), w.first.Op, Size(w.first.Bytes), w.first.Who)
	causes := []history.Cause{}
	defer func() {
		if r.Sink != nil {
			r.Sink.Woke(history.Wake{Disk: w.disk, At: w.at.Unix(), Idle: int64(w.idle.Seconds()), Who: w.first.Who, Causes: causes})
		}
	}()
	n := 0
	for _, a := range r.recent {
		if a.Time.Before(w.at.Add(-causeBefore)) || a.Time.After(w.at.Add(causeAfter)) || !slices.Contains(a.Disks, w.disk) {
			continue
		}
		r.line(a.Time, "  cause?  %s %s  %s", a.Kind, a.Who, a.Path)
		causes = append(causes, history.Cause{Kind: a.Kind, Who: a.Who, Path: a.Path})
		if n++; n == 10 {
			break
		}
	}
}

// Summary prints what happened since the start.
func (r *Reporter) Summary(now time.Time) {
	r.line(now, "SUMMARY after %s", now.Sub(r.start).Round(time.Second))
	names := make([]string, 0, len(r.drives))
	for n := range r.drives {
		names = append(names, n)
	}
	sort.Strings(names)
	for _, n := range names {
		d := r.drives[n]
		r.line(now, "  %s: %d requests, quiet for %s now, longest quiet %s, %d wake-ups",
			n, d.requests, now.Sub(d.since).Round(time.Second),
			max(d.longest, now.Sub(d.since)).Round(time.Second), d.wakes)
		for _, who := range slices.Sorted(maps.Keys(d.commands)) {
			r.line(now, "  %s: %d device commands by %s, not counted as use", n, d.commands[who], who)
		}
	}
	r.line(now, "  lamplight-agent itself on these drives: %d file accesses, %d requests", r.OwnFiles, r.OwnRequests)
}

// Size formats a number of bytes.
func Size(n uint64) string {
	switch {
	case n >= 1<<20:
		return fmt.Sprintf("%.1f MiB", float64(n)/(1<<20))
	case n >= 1<<10:
		return fmt.Sprintf("%d KiB", n>>10)
	default:
		return fmt.Sprintf("%d B", n)
	}
}
