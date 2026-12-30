# Further machines

A rented server or a PC can report to the dashboard. Each one calls Lamplight; nothing has to be opened on it. In the
dashboard, open Services, choose "Add a server" or "Add a PC" and you get a code that works once, for ten minutes.
The machine exchanges it for a token of its own. Removing the machine in the dashboard ends that token.

The connection is plain HTTP like the dashboard itself. Do not put Lamplight on the open internet for this: let a
machine outside your home reach it through a VPN such as Tailscale or WireGuard.

## A Linux server

Save [`agent/companion/compose.yaml`](../agent/companion/compose.yaml) on the server and run the command the dashboard
shows. It reports load, memory, the root file system, the network and the containers, and starts and stops containers
when you ask. The Docker socket amounts to root on that machine. Drives are not watched there.

The Tasks page also lists what runs outside of Docker, summed up by program: name, processor, memory and, where the
system lets the agent read it, disk traffic. Arguments are never sent. In a container this needs `pid: host`, which the
compose files set.

Recognised services on a further machine are offered under Services, and its containers under Uptime. The address
offered is the one the machine calls from. It is left empty when Docker hides it, and the service's port has to be
reachable from the machine Lamplight runs on.

## A Linux PC (companion)

The companion is the same program, running as you without extra rights. It needs systemd. Take the program out of the
image (or build it with Go from [`agent/`](../agent)) and install the service:

    mkdir -p ~/.local/bin ~/.config/systemd/user
    id=$(docker create ghcr.io/pilovr/lamplight-agent:edge)
    docker cp "$id":/lamplight-agent ~/.local/bin/lamplight-agent
    docker rm "$id"
    cp agent/companion/lamplight-companion.service ~/.config/systemd/user/

Then run the two commands the dashboard shows. It reports load, memory, disks and network, your containers if you may
use Docker, and the AI limits.

## AI limits

Only percentages and reset times are sent, never a login. They come from files on the PC:

- **Codex** writes them into its session files; nothing to set up.
- **Claude Code** hands them to a status line command. Add this to `~/.claude/settings.json`:

      "statusLine": { "type": "command", "command": "~/.local/bin/lamplight-agent statusline" }

  The status line then shows both windows. If you already have a status line, have your script pipe its input into
  `lamplight-agent statusline` as well. Claude Code provides limits for Pro and Max subscriptions, after the first
  answer of a session.

The values are only as new as your last use of the tool; the widget says so when they are old.
