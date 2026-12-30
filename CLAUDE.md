# Lamplight

A dashboard for homelabs: one look shows what runs, what is stuck and what uses the machine.
Public repository, MIT licence. It must work for people who are not the first user and who use no AI.

## Rules that never bend

- **Nothing personal in the repository.** No container names, IP addresses, host names, paths or readings from
  the owner's homelab: not in code, tests, fixtures, screenshots, commit messages or docs. `private/` is
  gitignored and stays that way. Check `git status` before every commit.
- **No AI at runtime.** Recognising, naming and grouping follow fixed rules.
- **Everything can be set in the interface.** Files are allowed, never required.
- **`lamplight` runs without privileges.** Only `lamplight-agent` touches Docker, `/proc` and eBPF, and it accepts
  a fixed list of commands. No free shell commands.
- **Secrets never reach the browser or the log.**
- **Reading must not wake a sleeping drive.** Say in the pull request how you checked.
- **Every source can fail alone.** A missing source shows what is missing, never an empty tile.
- **Interface text lives in language files.** English is the default, German comes second.

## Layout

    apps/web         React and Vite
    apps/server      TypeScript, Fastify, SQLite, WebSocket
    agent/           Go, cilium/ebpf. Also the companion for PCs
    services/<name>/ one folder per service: definition, logo, recorded answers, test
    packages/schema  JSON schema for widget.yaml and /.well-known/lamplight.json
    docs/            English docs for users

## Adding a service

One folder in `services/`, no change anywhere else. If a new service needs a change outside its folder, the
service interface is wrong: fix that first.

## Before you call something done

- Run the tests and the type check, and look at the page in a browser in dark, light and at 390 px width.
- Compare with the matching picture in `private/screens/` when it exists.
- Work on one milestone at a time. Its acceptance line decides when it is finished.
