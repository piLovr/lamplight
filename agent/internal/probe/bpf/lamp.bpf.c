// SPDX-License-Identifier: GPL-2.0 OR MIT
// Watches who touches which file system and which drive. It only observes:
// no probe changes anything, and nothing is read from the watched drives.

#include "types.h"
#include <bpf/bpf_core_read.h>
#include <bpf/bpf_helpers.h>
#include <bpf/bpf_tracing.h>

char LICENSE[] SEC("license") = "Dual MIT/GPL";

/* The file hooks are fentry programs, not kprobes: they attach through bpf()
 * alone. Kprobes need perf_event_open(), which some kernels refuse even to a
 * process with CAP_PERFMON. */

#define PATH_CAP 4096
#define NAME_CAP 256
#define MAX_DEPTH 32
#define REPEAT_NS 10000000000ULL /* report the same file at most every 10 s */

#define MAY_WRITE 2
#define FMODE_WRITE 2

enum kind {
	KIND_OPEN = 1,
	KIND_READ,
	KIND_WRITE,
	KIND_CREATE,
	KIND_DELETE,
	KIND_RENAME,
	KIND_BLOCK,
};

struct event {
	__u64 cgroup;    /* of the running task */
	__u64 io_cgroup; /* block events: whose data the request carries */
	__u32 dev; /* file system for file events, drive for block events */
	__u32 pid;
	__u32 bytes;
	__u32 op; /* block operation, or 1 if a file was opened for writing */
	__u32 kind;
	__u32 path_len;
	__u32 truncated;
	char comm[16];
	/* Path components, leaf first, each ending in NUL. */
	char path[PATH_CAP + NAME_CAP];
};

struct seen_key {
	__u64 cgroup;
	__u64 object;
	__u64 kind;
};

/* File systems and drives to watch, keyed by kernel dev_t. */
struct {
	__uint(type, BPF_MAP_TYPE_HASH);
	__uint(max_entries, 64);
	__type(key, __u32);
	__type(value, __u8);
} watched_fs SEC(".maps");

struct {
	__uint(type, BPF_MAP_TYPE_HASH);
	__uint(max_entries, 64);
	__type(key, __u32);
	__type(value, __u8);
} watched_disks SEC(".maps");

struct {
	__uint(type, BPF_MAP_TYPE_LRU_HASH);
	__uint(max_entries, 16384);
	__type(key, struct seen_key);
	__type(value, __u64);
} seen SEC(".maps");

struct {
	__uint(type, BPF_MAP_TYPE_PERCPU_ARRAY);
	__uint(max_entries, 1);
	__type(key, __u32);
	__type(value, struct event);
} scratch SEC(".maps");

struct {
	__uint(type, BPF_MAP_TYPE_RINGBUF);
	__uint(max_entries, 1 << 22);
} events SEC(".maps");

static __always_inline struct event *new_event(__u32 kind, __u32 dev)
{
	__u32 zero = 0;
	struct event *e = bpf_map_lookup_elem(&scratch, &zero);

	if (!e)
		return 0;
	e->cgroup = bpf_get_current_cgroup_id();
	e->io_cgroup = 0;
	e->dev = dev;
	e->pid = bpf_get_current_pid_tgid() >> 32;
	e->bytes = 0;
	e->op = 0;
	e->kind = kind;
	e->path_len = 0;
	e->truncated = 0;
	bpf_get_current_comm(&e->comm, sizeof(e->comm));
	return e;
}

static __always_inline void send(struct event *e)
{
	__u32 len = e->path_len;

	if (len > PATH_CAP)
		len = PATH_CAP;
	bpf_ringbuf_output(&events, e, __builtin_offsetof(struct event, path) + len, 0);
}

static __always_inline int file_event(struct dentry *d, __u32 kind, __u32 op)
{
	__u32 dev = BPF_CORE_READ(d, d_sb, s_dev);

	if (!bpf_map_lookup_elem(&watched_fs, &dev))
		return 0;

	struct seen_key key = {
		.cgroup = bpf_get_current_cgroup_id(),
		.object = (__u64)d,
		.kind = kind,
	};
	__u64 now = bpf_ktime_get_ns();
	__u64 *last = bpf_map_lookup_elem(&seen, &key);

	if (last && now - *last < REPEAT_NS)
		return 0;
	bpf_map_update_elem(&seen, &key, &now, BPF_ANY);

	struct event *e = new_event(kind, dev);

	if (!e)
		return 0;
	e->op = op;

	for (int i = 0; i < MAX_DEPTH; i++) {
		struct dentry *parent = BPF_CORE_READ(d, d_parent);

		if (parent == d)
			break;

		__u32 off = e->path_len;

		if (off > PATH_CAP - NAME_CAP) {
			e->truncated = 1;
			break;
		}
		long n = bpf_probe_read_kernel_str(&e->path[off & (PATH_CAP - 1)], NAME_CAP,
						   BPF_CORE_READ(d, d_name.name));
		if (n <= 0)
			break;
		e->path_len = off + n;
		d = parent;
		if (i == MAX_DEPTH - 1)
			e->truncated = BPF_CORE_READ(d, d_parent) != d;
	}
	send(e);
	return 0;
}

SEC("fentry/security_file_open")
int BPF_PROG(on_open, struct file *file)
{
	__u32 writing = (BPF_CORE_READ(file, f_mode) & FMODE_WRITE) != 0;

	return file_event(BPF_CORE_READ(file, f_path.dentry), KIND_OPEN, writing);
}

/* Reads and writes on files that are already open, and directory listings. */
SEC("fentry/security_file_permission")
int BPF_PROG(on_access, struct file *file, int mask)
{
	return file_event(BPF_CORE_READ(file, f_path.dentry),
			  mask & MAY_WRITE ? KIND_WRITE : KIND_READ, 0);
}

SEC("fentry/security_inode_create")
int BPF_PROG(on_create, struct inode *dir, struct dentry *dentry)
{
	return file_event(dentry, KIND_CREATE, 0);
}

SEC("fentry/security_inode_mkdir")
int BPF_PROG(on_mkdir, struct inode *dir, struct dentry *dentry)
{
	return file_event(dentry, KIND_CREATE, 0);
}

SEC("fentry/security_inode_unlink")
int BPF_PROG(on_unlink, struct inode *dir, struct dentry *dentry)
{
	return file_event(dentry, KIND_DELETE, 0);
}

SEC("fentry/security_inode_rmdir")
int BPF_PROG(on_rmdir, struct inode *dir, struct dentry *dentry)
{
	return file_event(dentry, KIND_DELETE, 0);
}

SEC("fentry/security_inode_rename")
int BPF_PROG(on_rename, struct inode *old_dir, struct dentry *old_dentry,
	       struct inode *new_dir, struct dentry *new_dentry)
{
	return file_event(new_dentry, KIND_RENAME, 0);
}

SEC("raw_tracepoint/block_rq_issue")
int on_block(struct bpf_raw_tracepoint_args *ctx)
{
	struct request *rq = (struct request *)ctx->args[0];
	struct gendisk *disk = BPF_CORE_READ(rq, q, disk);

	if (!disk)
		return 0;

	__u32 dev = (BPF_CORE_READ(disk, major) << 20) | BPF_CORE_READ(disk, first_minor);

	if (!bpf_map_lookup_elem(&watched_disks, &dev))
		return 0;

	struct event *e = new_event(KIND_BLOCK, dev);

	if (!e)
		return 0;
	e->bytes = BPF_CORE_READ(rq, __data_len);
	e->op = BPF_CORE_READ(rq, cmd_flags) & 0xff;

	/* The request remembers whose data it carries, even when a kernel
	 * worker sends it to the drive later. */
	struct bio *bio = BPF_CORE_READ(rq, bio);

	if (bio)
		e->io_cgroup = BPF_CORE_READ(bio, bi_blkg, blkcg, css.cgroup, kn, id);
	send(e);
	return 0;
}
