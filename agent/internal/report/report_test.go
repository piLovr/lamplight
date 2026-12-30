package report

import (
	"strings"
	"testing"
	"time"
)

var start = time.Date(2030, 1, 1, 12, 0, 0, 0, time.UTC)

func TestFloodIsShortened(t *testing.T) {
	var out strings.Builder
	r := New(&out, time.Hour, start)
	for i := 0; i < 100; i++ {
		r.File(Access{Time: start, Kind: "open", Who: "scanner", Path: "/big/x", Disks: []string{"sda"}})
	}
	r.Tick(start.Add(window))
	if got := strings.Count(out.String(), "\n"); got != filesPerWin+1 {
		t.Fatalf("got %d lines", got)
	}
	if !strings.Contains(out.String(), "85 more: open by scanner") {
		t.Fatal(out.String())
	}
}

func TestWakeNamesTheFileOpenedAfterwards(t *testing.T) {
	var out strings.Builder
	r := New(&out, 10*time.Minute, start)
	at := start.Add(15 * time.Minute)
	r.Request(IO{Time: at, Disk: "sda", Op: "read", Bytes: 16384, Who: "kernel"})
	// The open only succeeds after the spin-up.
	r.File(Access{Time: at.Add(9 * time.Second), Kind: "open", Who: "player", Path: "/big/film", Disks: []string{"sda"}})
	r.File(Access{Time: at.Add(9 * time.Second), Kind: "open", Who: "other", Path: "/elsewhere", Disks: []string{"sdz"}})

	r.Tick(at.Add(causeAfter))
	got := out.String()
	if !strings.Contains(got, "WAKE   sda used again after 15m0s") || !strings.Contains(got, "cause?  open player  /big/film") {
		t.Fatal(got)
	}
	if strings.Contains(got, "cause?  open other") {
		t.Fatal("an access on another drive is not a cause")
	}
}

func TestNoWakeWhileBusy(t *testing.T) {
	var out strings.Builder
	r := New(&out, 10*time.Minute, start)
	for i := 0; i < 5; i++ {
		r.Request(IO{Time: start.Add(time.Duration(i) * time.Minute), Disk: "sda", Op: "write", Who: "db"})
	}
	r.Tick(start.Add(time.Hour))
	if strings.Contains(out.String(), "WAKE") {
		t.Fatal(out.String())
	}
}

func TestSummaryShowsOwnAccesses(t *testing.T) {
	var out strings.Builder
	r := New(&out, time.Minute, start)
	r.Watch("sda")
	r.Summary(start.Add(time.Hour))
	for _, want := range []string{"sda: 0 requests, quiet for 1h0m0s", "0 file accesses, 0 requests"} {
		if !strings.Contains(out.String(), want) {
			t.Fatalf("missing %q in\n%s", want, out.String())
		}
	}
}

func TestDeviceCommandsAreNotUse(t *testing.T) {
	var out strings.Builder
	r := New(&out, 10*time.Minute, start)
	for i := 0; i < 90; i++ {
		r.Request(IO{Time: start.Add(time.Duration(i) * 10 * time.Second), Disk: "sda", Op: Command, Who: "monitor"})
	}
	r.Request(IO{Time: start.Add(15 * time.Minute), Disk: "sda", Op: "read", Who: "player"})
	r.Summary(start.Add(15 * time.Minute))
	got := out.String()
	if strings.Count(got, "command by monitor") != 1 {
		t.Fatal(got)
	}
	r.Tick(start.Add(16 * time.Minute))
	got = out.String()
	for _, want := range []string{"WAKE", "sda: 1 requests", "90 device commands by monitor"} {
		if !strings.Contains(got, want) {
			t.Fatalf("missing %q in\n%s", want, got)
		}
	}
}
