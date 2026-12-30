# The agent

`lamplight-agent` reports the containers to the dashboard and tells which container, path and drive are involved
whenever a spinning drive is used. It writes that to its log, and with the dashboard it also sends it to the
Storage page once a minute. Use the [`compose.yaml`](../compose.yaml) in the root folder then.

## Volumes and RAID

For how full a volume is, mount one empty folder of each volume into the agent below `/host/volumes`:

    - /mnt/big/.lamplight:/host/volumes/big:ro

The name after `/host/volumes/` is what the Storage page shows. The agent asks the file system for its sizes and reads
`/proc/mdstat` for the RAID arrays. The kernel answers both from memory, so this does not wake a sleeping drive.
Without such a folder the page says that no volume is measured.

The rest of this page is about running the agent on its own.

## Requirements

- Linux on x86-64 with kernel 5.8 or newer and BTF (`/sys/kernel/btf/vmlinux` exists)
- Docker with cgroup v2 (`docker info` shows `Cgroup Version: 2`)

## Start it

Take [`agent/compose.yaml`](../agent/compose.yaml) and run `docker compose up -d`, or paste it into a new stack in
your Docker interface. Three settings matter:

| Variable | Meaning | Default |
| --- | --- | --- |
| `DOCKER_DATA` | the "Docker Root Dir" from `docker info` | `/var/lib/docker` |
| `LAMPLIGHT_SLEEP_AFTER` | after how long without requests your drives spin down | `10m` |
| `TZ` | time zone for the log, such as `Europe/Berlin` | `UTC` |

`LAMPLIGHT_WATCH` takes a list of mount points to watch instead of all spinning drives, which is useful for trying
it on a machine without hard drives. `LAMPLIGHT_SUMMARY_EVERY` sets how often the summary appears.

## Read the log

    2030-01-01 21:14:02 open   player  /mnt/big/films/example.mkv  [sda sdb]
    2030-01-01 21:14:02 disk   sda  read 512 KiB  by player
    2030-01-01 21:14:02 WAKE   sda used again after 34m0s of rest, first request: read 16 KiB by player
    2030-01-01 21:14:02   cause?  open player  /mnt/big/films/example.mkv

- `open`, `read`, `write`, `create`, `delete`, `rename`: who did what with which file. `host · name` is a process
  outside any container, such as a file share.
- `disk`: a request that really reached a drive. A file that is still in memory causes none.
- `disk … command`: a health or power query, such as from `smartctl`. It moves no data, so it does not count as
  use. Only the first one per caller is shown, the summary counts the rest.
- `WAKE`: a drive was used after resting. The agent derives this from the quiet time; it does not ask the drive,
  because asking can wake it. `cause?` lists the file accesses around that moment. The report follows about 20
  seconds later.
- `SUMMARY`: requests and quiet times per drive, and how often the agent itself touched the watched drives. That
  number should always be zero.

The same file is reported at most every 10 seconds, and floods are shortened to "… N more". Access through memory
mapping is visible only when the file is opened and when the drive is used.

## What it may do

It runs with two capabilities, `BPF` and `PERFMON`, without network, with a read-only root file system and without
the Docker socket. It only observes (with the dashboard, see `compose.yaml` for what it additionally gets). It reads the list of mounts, the cgroup tree and Docker's container folder, and
takes nothing but the names from the latter. The watched drives are not mounted into the container.

If the log says that loading or attaching the programs is not permitted, your kernel is stricter than usual. Please
open an issue with the message.
