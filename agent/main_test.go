package main

import (
	"testing"

	"github.com/pilovr/lamplight/agent/internal/probe"
	"github.com/pilovr/lamplight/agent/internal/who"
)

type fake map[uint64]who.Name

func (f fake) Lookup(id uint64) who.Name { return f[id] }

func TestCaller(t *testing.T) {
	names := fake{2: {Unit: "system.slice"}, 3: {Container: "writer"}, 4: {Container: "syncer"}}
	for _, c := range []struct {
		event probe.Event
		want  string
	}{
		// A kernel worker writes back a container's data.
		{probe.Event{Kind: probe.Block, Cgroup: 1, IOCgroup: 3, Comm: "kworker/0:1"}, "writer"},
		// The request only knows the parent cgroup, the task is a container.
		{probe.Event{Kind: probe.Block, Cgroup: 4, IOCgroup: 2, Comm: "sync"}, "syncer"},
		{probe.Event{Kind: probe.Block, Cgroup: 1, IOCgroup: 2, Comm: "jbd2/md0-8"}, "kernel (jbd2/md0-8)"},
		{probe.Event{Kind: probe.Open, Cgroup: 2, Comm: "filed"}, "host · filed"},
	} {
		if got := caller(names, c.event); got != c.want {
			t.Errorf("%+v: got %q, want %q", c.event, got, c.want)
		}
	}
}
