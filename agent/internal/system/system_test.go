package system

import (
	"strings"
	"testing"
)

func TestParse(t *testing.T) {
	busy, total := cpuTimes(strings.NewReader("cpu  10 0 10 70 10 0 0 0 5 0\ncpu0 1 1 1 1 1\n"))
	if busy != 20 || total != 100 {
		t.Fatal(busy, total)
	}
	all, used := memory(strings.NewReader("MemTotal: 10 kB\nMemFree: 1 kB\nMemAvailable: 4 kB\n"))
	if all != 10240 || used != 6144 {
		t.Fatal(all, used)
	}
	n := traffic(strings.NewReader("Inter-| x\n lo: 9 0 0 0 0 0 0 0 9\n eth0: 5 0 0 0 0 0 0 0 7\nveth1: 3 0 0 0 0 0 0 0 3\n"))
	if n != 12 {
		t.Fatal(n)
	}
}
