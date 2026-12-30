# Lamplight

A dashboard for homelabs: one look shows what runs, what is stuck and what uses the machine.

**Status: early development.** The dashboard shows example data only; real services cannot be added yet.
[The agent](docs/agent.md), which finds out which container uses a sleeping hard drive, works on its own.

## Try it

    git clone https://github.com/piLovr/lamplight && cd lamplight
    docker compose up -d --build

Open <http://localhost:8420> and choose a password. Keep it in your home network.

Lamplight runs without any AI, and everything it does follows fixed rules.

## Licence

[MIT](LICENSE)
