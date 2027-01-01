# Lamplight

A dashboard for homelabs: one look shows what runs, what is stuck and what uses the machine.

**Status: early development.** The dashboard shows your containers under Tasks: names, groups, load, start and stop.
Under Services you can connect Jellyfin, Seerr, Sonarr, Radarr, SABnzbd, Home Assistant,
Fritzbox, Nginx Proxy Manager, Palworld and [your own apps](docs/connect-your-app.md); these are new and not yet
proven against many real installations. `LAMPLIGHT_DEMO=1` shows invented data. [Apps and Proxy](docs/apps-and-names.md) open
everything with one tap and give services names instead of ports. [The agent](docs/agent.md) also
finds out which container uses a sleeping hard drive.

## Try it

    git clone https://github.com/piLovr/lamplight && cd lamplight
    docker compose up -d --build

Open <http://localhost:8420> and choose a password. Keep it in your home network.

Lamplight runs without any AI, and everything it does follows fixed rules.

## Licence

[MIT](LICENSE)

## Icons

The image contains the brand logos of [dashboard-icons](https://github.com/homarr-labs/dashboard-icons) and the symbols of
[Material Design Icons](https://github.com/Templarian/MaterialDesign-SVG), both Apache-2.0, so nothing is loaded while
Lamplight runs. Logos are trademarks of their owners. You can also add your own pictures (SVG, PNG, WebP).
For development without Docker, `scripts/fetch-icons.sh icons/brands` fetches the brand logos once.
