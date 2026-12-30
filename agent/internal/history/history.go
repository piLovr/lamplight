// Package history collects what happened on the drives until Lamplight has it.
package history

import (
	"slices"
	"sync"
	"time"
)

// Activity is what one caller did on one drive within one minute.
type Activity struct {
	Disk     string `json:"disk"`
	Minute   int64  `json:"minute"` // Unix time, start of the minute
	Who      string `json:"who"`
	Bytes    uint64 `json:"bytes"`
	Requests int    `json:"requests"`
}

// Cause is a file access seen around the time a drive woke.
type Cause struct {
	Kind string `json:"kind"`
	Who  string `json:"who"`
	Path string `json:"path"`
}

// Wake is a resting drive being used again.
type Wake struct {
	Disk   string  `json:"disk"`
	At     int64   `json:"at"`
	Idle   int64   `json:"idle"` // seconds
	Who    string  `json:"who"`
	Causes []Cause `json:"causes"`
}

// Batch is what is sent at once.
type Batch struct {
	Activity []Activity `json:"activity"`
	Wakes    []Wake     `json:"wakes"`
	// Minutes in which the drives were watched, so that what arrives late
	// does not look like a gap.
	Minutes []int64 `json:"minutes"`
}

// Bounds for a long time without Lamplight: about a week of a busy host.
const (
	maxActivity = 100_000
	maxWakes    = 5_000
	maxMinutes  = 7 * 24 * 60
	// Wakes carry paths, so fewer of them fit into one delivery.
	wakesAtOnce = 200
)

type key struct {
	disk   string
	minute int64
	who    string
}

// Buffer is safe to use from several goroutines.
type Buffer struct {
	mu       sync.Mutex
	activity map[key]*Activity
	wakes    []Wake
	minutes  []int64
}

// New returns an empty buffer.
func New() *Buffer { return &Buffer{activity: map[key]*Activity{}} }

func (b *Buffer) add(a Activity) {
	k := key{a.Disk, a.Minute, a.Who}
	if have := b.activity[k]; have != nil {
		have.Bytes += a.Bytes
		have.Requests += a.Requests
	} else if len(b.activity) < maxActivity {
		b.activity[k] = &a
	}
}

// Active records a request.
func (b *Buffer) Active(disk string, at time.Time, who string, bytes uint64) {
	b.mu.Lock()
	defer b.mu.Unlock()
	b.add(Activity{Disk: disk, Minute: at.Unix() / 60 * 60, Who: who, Bytes: bytes, Requests: 1})
}

// Watching says that the drives are being watched at this time.
func (b *Buffer) Watching(at time.Time) {
	b.mu.Lock()
	defer b.mu.Unlock()
	minute := at.Unix() / 60 * 60
	if n := len(b.minutes); n > 0 && b.minutes[n-1] >= minute {
		return
	}
	if len(b.minutes) == maxMinutes {
		b.minutes = b.minutes[1:]
	}
	b.minutes = append(b.minutes, minute)
}

// Woke records a wake-up.
func (b *Buffer) Woke(w Wake) {
	b.mu.Lock()
	defer b.mu.Unlock()
	if len(b.wakes) < maxWakes {
		b.wakes = append(b.wakes, w)
	}
}

// Take removes and returns up to limit entries of each kind.
func (b *Buffer) Take(limit int) Batch {
	b.mu.Lock()
	defer b.mu.Unlock()
	out := Batch{Activity: []Activity{}, Wakes: []Wake{}, Minutes: []int64{}}
	for k, a := range b.activity {
		if len(out.Activity) == limit {
			break
		}
		out.Activity = append(out.Activity, *a)
		delete(b.activity, k)
	}
	m := min(limit, len(b.minutes))
	out.Minutes = append(out.Minutes, b.minutes[:m]...)
	b.minutes = slices.Delete(b.minutes, 0, m)
	n := min(limit, wakesAtOnce, len(b.wakes))
	out.Wakes = append(out.Wakes, b.wakes[:n]...)
	b.wakes = slices.Delete(b.wakes, 0, n)
	return out
}

// Return puts back a batch that could not be delivered.
func (b *Buffer) Return(batch Batch) {
	b.mu.Lock()
	defer b.mu.Unlock()
	for _, a := range batch.Activity {
		b.add(a)
	}
	b.wakes = append(batch.Wakes, b.wakes...)
	b.minutes = append(batch.Minutes, b.minutes...)
	slices.Sort(b.minutes)
	b.minutes = slices.Compact(b.minutes)
}
