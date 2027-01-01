package system

import (
	"context"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"time"
)

func text(path string) string {
	b, err := os.ReadFile(path)
	if err != nil {
		return ""
	}
	return strings.TrimSpace(string(b))
}

// degrees reads one temperature, which the kernel gives in thousandths.
func degrees(path string) float64 {
	n, err := strconv.ParseFloat(text(path), 64)
	if err != nil || n <= 0 {
		return 0
	}
	return float64(int(n/100+0.5)) / 10
}

// temperatures reads the processor and the NVMe drives. Spinning drives are
// left out on purpose: asking one for its temperature could wake it.
func temperatures(sys string) (cpu float64, ssds map[string]float64) {
	chips, _ := filepath.Glob(filepath.Join(sys, "class/hwmon/*"))
	best := 0
	for _, chip := range chips {
		switch name := text(chip + "/name"); name {
		case "coretemp", "k10temp", "zenpower", "cpu_thermal", "acpitz":
			rank := 2
			if name == "acpitz" { // the mainboard's guess
				rank = 1
			}
			if t := degrees(chip + "/temp1_input"); t > 0 && rank > best {
				cpu, best = t, rank
			}
		case "nvme":
			// The chip's device is the controller, such as nvme0; its drive is nvme0n1.
			device, err := filepath.EvalSymlinks(chip + "/device")
			if t := degrees(chip + "/temp1_input"); err == nil && t > 0 {
				if ssds == nil {
					ssds = map[string]float64{}
				}
				ssds[filepath.Base(device)+"n1"] = t
			}
		}
	}
	return
}

// gpuLoad is the load of the busiest graphics card that is awake.
func gpuLoad(sys string) (load float64, found bool) {
	cards, _ := filepath.Glob(filepath.Join(sys, "class/drm/card*/device/gpu_busy_percent"))
	for _, file := range cards {
		if text(filepath.Join(filepath.Dir(file), "power/runtime_status")) == "suspended" {
			continue
		}
		if n, err := strconv.ParseFloat(text(file), 64); err == nil {
			load, found = max(load, n), true
		}
	}
	return
}

// nvidiaLoad asks NVIDIA's own tool. Cards that are allowed to sleep are left
// alone, because the question would keep them awake.
func nvidiaLoad(sys string) (float64, bool) {
	cards, _ := filepath.Glob("/proc/driver/nvidia/gpus/*")
	if len(cards) == 0 || slices.ContainsFunc(cards, func(card string) bool {
		return text(filepath.Join(sys, "bus/pci/devices", filepath.Base(card), "power/control")) != "on"
	}) {
		return 0, false
	}
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	out, err := exec.CommandContext(ctx, "nvidia-smi", "--query-gpu=utilization.gpu", "--format=csv,noheader,nounits").Output()
	if err != nil {
		return 0, false
	}
	load := 0.0
	for _, line := range strings.Fields(string(out)) {
		n, _ := strconv.ParseFloat(line, 64)
		load = max(load, n)
	}
	return load, true
}

// OSName is what the system calls itself.
func OSName(path string) string {
	for _, line := range strings.Split(text(path), "\n") {
		if name, ok := strings.CutPrefix(line, "PRETTY_NAME="); ok {
			return strings.Trim(name, `"'`)
		}
	}
	return ""
}
