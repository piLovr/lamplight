package processes

import (
	"os"
	"path/filepath"
	"testing"
)

func TestRead(t *testing.T) {
	proc := t.TempDir()
	add := func(pid, cmdline, cgroup string) {
		dir := filepath.Join(proc, pid)
		os.MkdirAll(dir, 0o700)
		for file, content := range map[string]string{
			"comm": "x\n", "cmdline": cmdline, "cgroup": cgroup, "statm": "10 5 2 0 0 0 0",
			"stat": pid + " (a b) S 1 1 1 0 -1 0 0 0 0 0 7 3 0 0 20 0 1 0 100 0 0",
		} {
			os.WriteFile(filepath.Join(dir, file), []byte(content), 0o600)
		}
	}
	add("1", "/sbin/init\x00", "0::/init.scope")
	add("2", "/usr/bin/tool\x00--password=secret\x00", "0::/user.slice")
	add("3", "/opt/tool\x00", "0::/user.slice")
	add("4", "/app\x00", "0::/system.slice/docker-abc.scope")
	add("5", "", "0::/")
	r := &Reader{Proc: proc, CPUs: 2}
	got := r.Read()
	if len(got) != 2 || got[0].Name != "tool" || got[0].Count != 2 || got[0].RAM != 6*uint64(os.Getpagesize()) || got[0].Disk != nil {
		t.Fatalf("%+v", got)
	}
	if used, started := ticks(read(filepath.Join(proc, "2", "stat"))); used != 10 || started != "100" {
		t.Fatal(used, started)
	}
}
