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
			log.Printf("%s container %.12s, asked for in the dashboard", cmd.Action, cmd.ID)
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
		r, err := l.Docker.Report(ctx)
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
