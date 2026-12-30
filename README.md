# Lamplight

A dashboard for homelabs: one look shows what runs, what is stuck and what uses the machine.

**Status: early development.** The dashboard shows your containers under Tasks: names, groups, load, start and stop.
Services cannot be connected yet; `LAMPLIGHT_DEMO=1` shows what that will look like. [The agent](docs/agent.md) also
finds out which container uses a sleeping hard drive.

## Try it

    git clone https://github.com/piLovr/lamplight && cd lamplight
    docker compose up -d --build

Open <http://localhost:8420> and choose a password. Keep it in your home network.

Lamplight runs without any AI, and everything it does follows fixed rules.

## Licence

[MIT](LICENSE)
