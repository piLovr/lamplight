package drives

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

// fakeSys builds an invented machine: two spinning drives in a RAID with LVM
// on top, and one SSD.
func fakeSys(t *testing.T) string {
	t.Helper()
	sys := t.TempDir()
	link := func(name, real string) {
		p := filepath.Join(sys, "class/block", name)
		os.MkdirAll(filepath.Dir(p), 0o755)
		os.MkdirAll(filepath.Join(sys, "devices", real), 0o755)
		if err := os.Symlink(filepath.Join(sys, "devices", real), p); err != nil {
			t.Fatal(err)
		}
	}
	for disk, dev := range map[string]string{"sda": "8:0", "sdb": "8:16"} {
		link(disk, disk)
		write(t, filepath.Join(sys, "devices", disk, "dev"), dev+"\n")
		write(t, filepath.Join(sys, "devices", disk, "queue/rotational"), "1\n")
		link(disk+"1", disk+"/"+disk+"1")
		write(t, filepath.Join(sys, "devices", disk, disk+"1", "partition"), "1\n")
	}
	link("nvme0n1", "nvme0n1")
	write(t, filepath.Join(sys, "devices/nvme0n1/dev"), "259:0\n")
	write(t, filepath.Join(sys, "devices/nvme0n1/queue/rotational"), "0\n")

	link("md0", "md0")
	write(t, filepath.Join(sys, "devices/md0/slaves/sda1/keep"), "")
	write(t, filepath.Join(sys, "devices/md0/slaves/sdb1/keep"), "")
	link("dm-0", "dm-0")
	write(t, filepath.Join(sys, "devices/dm-0/dm/name"), "pool-data\n")
	write(t, filepath.Join(sys, "devices/dm-0/slaves/md0/keep"), "")
	return sys
}

const mountinfo = `21 1 259:0 / / rw - ext4 /dev/nvme0n1 rw
30 21 0:50 / /mnt/big rw shared:1 - btrfs /dev/mapper/pool-data rw
31 21 0:50 /media /srv/my\040media rw - btrfs /dev/mapper/pool-data rw
40 21 0:22 / /proc rw - proc proc rw
`

func TestScan(t *testing.T) {
	sys := fakeSys(t)
	info := filepath.Join(t.TempDir(), "mountinfo")
	write(t, info, mountinfo)

	all, err := Scan(info, sys)
	if err != nil {
		t.Fatal(err)
	}
	if len(all) != 2 {
		t.Fatalf("want 2 file systems, got %+v", all)
	}
	if all[0].Rotational() {
		t.Error("the SSD must not count as rotational")
	}
	big := all[1]
	if !big.Rotational() || len(big.Disks) != 2 || big.Disks[0].Name != "sda" || big.Disks[1].Dev != 8<<20|16 {
		t.Fatalf("wrong drives: %+v", big.Disks)
	}
	if big.Dev != 50 {
		t.Errorf("dev = %d", big.Dev)
	}
}

func TestHostPath(t *testing.T) {
	fs := Filesystem{Mounts: []Mount{
		{Root: "/", Point: "/mnt/big"},
		{Root: "/@home", Point: "/home"},
		{Root: "/", Point: "/var/lib/elsewhere/big"},
	}}
	for in, want := range map[string]string{
		"/films/a.mkv":   "/mnt/big/films/a.mkv",
		"/@home/u/notes": "/home/u/notes",
		"/@homework/x":   "/mnt/big/@homework/x",
	} {
		if got := fs.HostPath(in); got != want {
			t.Errorf("HostPath(%q) = %q, want %q", in, got, want)
		}
	}
}
