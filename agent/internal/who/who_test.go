package who

import (
	"os"
	"path/filepath"
	"strings"
	"syscall"
	"testing"
)

func inode(t *testing.T, path string) uint64 {
	t.Helper()
	var st syscall.Stat_t
	if err := syscall.Stat(path, &st); err != nil {
		t.Fatal(err)
	}
	return st.Ino
}

func TestLookup(t *testing.T) {
	id := strings.Repeat("ab", 32)
	cg, containers := t.TempDir(), t.TempDir()
	scope := filepath.Join(cg, "system.slice", "docker-"+id+".scope")
	service := filepath.Join(cg, "system.slice", "files.service")
	for _, d := range []string{scope, service, filepath.Join(containers, id)} {
		if err := os.MkdirAll(d, 0o755); err != nil {
			t.Fatal(err)
		}
	}
	config := `{"Name":"/example-app","Config":{"Env":["TOKEN=do-not-keep"]}}`
	if err := os.WriteFile(filepath.Join(containers, id, "config.v2.json"), []byte(config), 0o600); err != nil {
		t.Fatal(err)
	}

	r := New(cg, containers)
	if got := r.Lookup(inode(t, scope)); got.Container != "example-app" {
		t.Errorf("container: %+v", got)
	}
	if got := r.Lookup(inode(t, service)); got.Container != "" || got.Unit != "files.service" {
		t.Errorf("service: %+v", got)
	}
	if got := r.Lookup(inode(t, cg)); got != (Name{}) {
		t.Errorf("root: %+v", got)
	}
	if n, err := r.Known(); err != nil || n != 1 {
		t.Errorf("Known() = %d, %v", n, err)
	}
}
