// Package link connects the agent to Lamplight. The agent always calls; it
// listens on no port.
package link

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"log"
	"net/http"
	"os"
	"strings"
	"time"

	"github.com/pilovr/lamplight/agent/internal/docker"
	"github.com/pilovr/lamplight/agent/internal/history"
	"github.com/pilovr/lamplight/agent/internal/limits"
	"github.com/pilovr/lamplight/agent/internal/processes"
	"github.com/pilovr/lamplight/agent/internal/system"
	"github.com/pilovr/lamplight/agent/internal/volumes"
)

const (
	watchedEvery = 2 * time.Second
	idleEvery    = time.Minute
	retry        = 5 * time.Second
)

// Link is the connection to one Lamplight.
type Link struct {
	Server    string
	TokenFile string
	Docker    *docker.Client
	History   *history.Buffer
	// System and Limits are set on a further machine. Both may be nil.
	System func() system.System
	Limits func() []limits.Limit
	// Processes lists what runs outside of Docker; may be nil.
	Processes func() []processes.Program
	// Volumes reads how full the volumes are; nil if the drives are not watched.
	Volumes func() (volumes.Report, error)

	http http.Client
}

func (l *Link) call(ctx context.Context, method, path string, body, into any) error {
	// Read every time: Lamplight may have been set up anew meanwhile.
	token, err := os.ReadFile(l.TokenFile)
	if err != nil {
		return fmt.Errorf("read the token: %w", err)
	}
	var payload bytes.Buffer
	if body != nil {
		if err := json.NewEncoder(&payload).Encode(body); err != nil {
			return err
		}
	}
	req, err := http.NewRequestWithContext(ctx, method, strings.TrimSuffix(l.Server, "/")+path, &payload)
	if err != nil {
		return err
	}
	req.Header.Set("Authorization", "Bearer "+strings.TrimSpace(string(token)))
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	res, err := l.http.Do(req)
	if err != nil {
		return err
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		return fmt.Errorf("%s answered %s", path, res.Status)
	}
	if into == nil {
		return nil
	}
	return json.NewDecoder(res.Body).Decode(into)
}

type answer struct {
	Watched  bool `json:"watched"`
	Commands []struct {
		Action string `json:"action"`
		ID     string `json:"id"`
	} `json:"commands"`
}

// Run reports and takes commands until ctx ends.
func (l *Link) Run(ctx context.Context) {
	l.http.Timeout = 90 * time.Second
	watched := make(chan bool)
	now := make(chan struct{}, 1)
	go l.report(ctx, watched, now)
	if l.Volumes != nil {
		go l.storage(ctx)
	}

	seen, failing := false, false
	for ctx.Err() == nil {
		var a answer
		query := "/api/agent/poll?watched=0"
		if seen {
			query = "/api/agent/poll?watched=1"
		}
		if err := l.call(ctx, "GET", query, nil, &a); err != nil {
			if !failing {
				log.Printf("MISSING connection to Lamplight, retrying: %v", err)
				failing = true
			}
			select {
			case <-time.After(retry):
			case <-ctx.Done():
			}
			continue
		}
		if failing {
			log.Printf("connected to Lamplight again")
			failing = false
		}
		for _, cmd := range a.Commands {
			if cmd.Action == docker.Updates {
				log.Printf("looking for newer images, asked for in the dashboard")
			} else {
				log.Printf("%s container %.12s, asked for in the dashboard", cmd.Action, cmd.ID)
			}
			if l.Docker == nil {
				continue
			}
			go func() {
				if err := l.Docker.Run(ctx, cmd.Action, cmd.ID); err != nil {
					log.Printf("that did not work: %v", err)
				}
				select {
				case now <- struct{}{}:
				default:
				}
			}()
		}
		if a.Watched != seen {
			seen = a.Watched
			select {
			case watched <- seen:
			case <-ctx.Done():
			}
		}
	}
}

// storage sends the state of the volumes and the drive history once a minute.
// What cannot be delivered is kept for the next time.
func (l *Link) storage(ctx context.Context) {
	failing := false
	tick := time.NewTimer(5 * time.Second)
	for {
		select {
		case <-ctx.Done():
			return
		case <-tick.C:
		}
		state, err := l.Volumes()
		if err == nil {
			batch := l.History.Take(2000)
			body := struct {
				volumes.Report
				history.Batch
			}{state, batch}
			if err = l.call(ctx, "POST", "/api/agent/storage", body, nil); err != nil {
				l.History.Return(batch)
			}
		}
		if err != nil && !failing {
			log.Printf("MISSING storage report: %v", err)
		}
		failing = err != nil
		tick.Reset(time.Minute)
	}
}

type body struct {
	docker.Report
	System    *system.System      `json:"system,omitempty"`
	Limits    []limits.Limit      `json:"limits,omitempty"`
	Processes []processes.Program `json:"processes,omitempty"`
}

// gather collects one report. A machine without Docker still has a system.
func (l *Link) gather(ctx context.Context) (body, error) {
	out := body{Report: docker.Report{Containers: []docker.Container{}}}
	if l.Docker != nil {
		r, err := l.Docker.Report(ctx)
		if err != nil && (l.System == nil || l.Volumes != nil) {
			return out, err
		}
		if err == nil {
			out.Report = r
		}
	}
	if l.System != nil {
		s := l.System()
		if s.OS == "" {
			s.OS = out.Report.OS
		}
		out.System = &s
		if out.Memory == 0 {
			out.CPUs, out.Memory = s.CPUs, s.Memory
		}
	}
	if l.Limits != nil {
		out.Limits = l.Limits()
	}
	if l.Processes != nil {
		out.Processes = l.Processes()
	}
	return out, nil
}

func (l *Link) report(ctx context.Context, watched <-chan bool, now <-chan struct{}) {
	every, failing := idleEvery, false
	timer := time.NewTimer(0)
	for {
		select {
		case <-ctx.Done():
			return
		case w := <-watched:
			every = idleEvery
			if w {
				every = watchedEvery
				timer.Reset(0)
			}
			continue
		case <-now:
		case <-timer.C:
		}
		r, err := l.gather(ctx)
		if err == nil {
			err = l.call(ctx, "POST", "/api/agent/report", r, nil)
		}
		if err != nil && !failing {
			log.Printf("MISSING report of the containers: %v", err)
		}
		failing = err != nil
		if failing {
			timer.Reset(retry)
		} else {
			timer.Reset(every)
		}
	}
}
