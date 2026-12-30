package limits

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestBothTools(t *testing.T) {
	dir := t.TempDir()
	file := filepath.Join(dir, "state", "claude.json")
	var out strings.Builder
	in := `{"cwd":"/secret","rate_limits":{"five_hour":{"used_percentage":23.5,"resets_at":2000},"seven_day":{"used_percentage":41,"resets_at":500}}}`
	if err := Statusline(strings.NewReader(in), &out, file, time.Unix(1000, 0)); err != nil {
		t.Fatal(err)
	}
	if out.String() != "5 h 24% · week 41%\n" {
		t.Fatal(out.String())
	}
	if kept, _ := os.ReadFile(file); strings.Contains(string(kept), "secret") {
		t.Fatal("kept more than the limits")
	}
	codex := filepath.Join(dir, "sessions", "2030")
	os.MkdirAll(codex, 0o700)
	os.WriteFile(filepath.Join(codex, "a.jsonl"), []byte(`{"timestamp":"1970-01-01T00:10:00Z","payload":{"type":"token_count","rate_limits":{"primary":{"used_percent":7,"window_minutes":300,"resets_in_seconds":900},"secondary":null}}}
{"payload":{"rate_limits":null}}
`), 0o600)
	got := Read(file, filepath.Join(dir, "sessions"), time.Unix(1200, 0))
	if len(got) != 3 || got[0].Percent != 23.5 || got[1].Percent != 0 || got[2] != (Limit{"Codex", 300, 7, 1500, 600}) {
		t.Fatalf("%+v", got)
	}
}
