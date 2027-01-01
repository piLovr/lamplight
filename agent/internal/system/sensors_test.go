package system

import (
	"os"
	"path/filepath"
	"testing"
)

func write(t *testing.T, path, content string) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte(content), 0o644); err != nil {
		t.Fatal(err)
	}
}

func TestTemperatures(t *testing.T) {
	sys := t.TempDir()
	hwmon := filepath.Join(sys, "class/hwmon")
	write(t, hwmon+"/hwmon0/name", "acpitz\n")
	write(t, hwmon+"/hwmon0/temp1_input", "20000\n")
	write(t, hwmon+"/hwmon1/name", "coretemp\n")
	write(t, hwmon+"/hwmon1/temp1_input", "47450\n")
	// A spinning drive is never asked.
	write(t, hwmon+"/hwmon2/name", "drivetemp\n")
	write(t, hwmon+"/hwmon2/temp1_input", "36000\n")
	write(t, hwmon+"/hwmon3/name", "nvme\n")
	write(t, hwmon+"/hwmon3/temp1_input", "41850\n")
	write(t, sys+"/devices/nvme0/model", "x")
	if err := os.Symlink(sys+"/devices/nvme0", hwmon+"/hwmon3/device"); err != nil {
		t.Fatal(err)
	}
	cpu, ssds := temperatures(sys)
	if cpu != 47.5 || len(ssds) != 1 || ssds["nvme0n1"] != 41.9 {
		t.Fatalf("got %v and %v", cpu, ssds)
	}
}

func TestGPULeavesSleepingCardsAlone(t *testing.T) {
	sys := t.TempDir()
	write(t, sys+"/class/drm/card0/device/gpu_busy_percent", "18\n")
	write(t, sys+"/class/drm/card1/device/gpu_busy_percent", "90\n")
	write(t, sys+"/class/drm/card1/device/power/runtime_status", "suspended\n")
	if load, ok := gpuLoad(sys); !ok || load != 18 {
		t.Fatalf("got %v %v", load, ok)
	}
}
