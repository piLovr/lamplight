// Package limits reads how much of the AI subscriptions is used up, from files
// the tools leave behind. It reads percentages and reset times, never a login.
package limits

import (
	"bufio"
	"encoding/json"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"time"
)

// Limit is one window of one tool.
type Limit struct {
	Tool    string  `json:"tool"`
	Window  int     `json:"window"` // minutes
	Percent float64 `json:"percent"`
	Resets  int64   `json:"resets"` // Unix seconds
	At      int64   `json:"at"`     // when it was measured
}

type claudeWindow struct {
	Used   *float64 `json:"used_percentage"`
	Resets int64    `json:"resets_at"`
}

type claude struct {
	RateLimits struct {
		FiveHour *claudeWindow `json:"five_hour"`
		SevenDay *claudeWindow `json:"seven_day"`
	} `json:"rate_limits"`
}

func (c claude) limits(at int64) (out []Limit) {
	for _, w := range []struct {
		minutes int
		w       *claudeWindow
	}{{300, c.RateLimits.FiveHour}, {7 * 24 * 60, c.RateLimits.SevenDay}} {
		if w.w != nil && w.w.Used != nil {
			out = append(out, Limit{"Claude", w.minutes, *w.w.Used, w.w.Resets, at})
		}
	}
	return
}

// Statusline is run by Claude Code as its status line: it gets a JSON object,
// keeps the limits in file and prints them. Nothing else of the input is kept.
func Statusline(in io.Reader, out io.Writer, file string, now time.Time) error {
	var c claude
	if err := json.NewDecoder(io.LimitReader(in, 1<<20)).Decode(&c); err != nil {
		return err
	}
	list := c.limits(now.Unix())
	if len(list) == 0 {
		return nil
	}
	var parts []string
	for _, l := range list {
		name := "5 h"
		if l.Window > 300 {
			name = "week"
		}
		parts = append(parts, fmt.Sprintf("%s %.0f%%", name, l.Percent))
	}
	fmt.Fprintln(out, strings.Join(parts, " · "))
	body, err := json.Marshal(list)
	if err != nil {
		return err
	}
	if err := os.MkdirAll(filepath.Dir(file), 0o700); err != nil {
		return err
	}
	// Several sessions write this; a rename never leaves half a file.
	tmp, err := os.CreateTemp(filepath.Dir(file), "limits-*")
	if err != nil {
		return err
	}
	defer os.Remove(tmp.Name())
	_, err = tmp.Write(body)
	if closed := tmp.Close(); err == nil {
		err = closed
	}
	if err != nil {
		return err
	}
	return os.Rename(tmp.Name(), file)
}

type codexWindow struct {
	Used     float64 `json:"used_percent"`
	Minutes  int     `json:"window_minutes"`
	Resets   int64   `json:"resets_at"`
	ResetsIn int64   `json:"resets_in_seconds"` // older versions
}

type codexLine struct {
	Timestamp time.Time `json:"timestamp"`
	Payload   struct {
		RateLimits *struct {
			Primary   *codexWindow `json:"primary"`
			Secondary *codexWindow `json:"secondary"`
		} `json:"rate_limits"`
	} `json:"payload"`
}

func codexFile(path string) (out []Limit) {
	f, err := os.Open(path)
	if err != nil {
		return nil
	}
	defer f.Close()
	s := bufio.NewScanner(f)
	s.Buffer(make([]byte, 64*1024), 16<<20)
	for s.Scan() {
		// Most lines are conversation; they are not even decoded.
		if !strings.Contains(s.Text(), `"rate_limits":{`) {
			continue
		}
		var line codexLine
		if json.Unmarshal(s.Bytes(), &line) != nil || line.Payload.RateLimits == nil {
			continue
		}
		at := line.Timestamp.Unix()
		out = out[:0]
		for _, w := range []*codexWindow{line.Payload.RateLimits.Primary, line.Payload.RateLimits.Secondary} {
			if w == nil || w.Minutes == 0 {
				continue
			}
			resets := w.Resets
			if resets == 0 && w.ResetsIn > 0 {
				resets = at + w.ResetsIn
			}
			out = append(out, Limit{"Codex", w.Minutes, w.Used, resets, at})
		}
	}
	return
}

// Codex looks for the newest session that says something about limits.
func Codex(dir string) []Limit {
	type file struct {
		path string
		at   time.Time
	}
	var files []file
	filepath.WalkDir(dir, func(path string, d fs.DirEntry, err error) error {
		if err != nil || d.IsDir() || !strings.HasSuffix(path, ".jsonl") {
			return nil
		}
		if info, err := d.Info(); err == nil {
			files = append(files, file{path, info.ModTime()})
		}
		return nil
	})
	slices.SortFunc(files, func(a, b file) int { return b.at.Compare(a.at) })
	for _, f := range files[:min(len(files), 30)] {
		if found := codexFile(f.path); len(found) > 0 {
			return found
		}
	}
	return nil
}

// Read collects what is known now. A window that has reset since it was
// measured starts at zero again.
func Read(claudeFile, codexDir string, now time.Time) []Limit {
	out := []Limit{}
	if body, err := os.ReadFile(claudeFile); err == nil {
		var saved []Limit
		if json.Unmarshal(body, &saved) == nil {
			out = append(out, saved...)
		}
	}
	out = append(out, Codex(codexDir)...)
	for i, l := range out {
		if l.Resets > 0 && l.Resets <= now.Unix() {
			out[i].Percent, out[i].Resets = 0, 0
		}
	}
	return out
}
