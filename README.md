<div align="center">
  <img src="frontend/LSM.png" alt="Local Server Manager" width="420">

  <h1>Local Server Manager</h1>
  <p><strong>Local Server Manager (LSM)</strong> — a self-hosted web UI that runs dedicated game servers as Docker containers on your own machine.</p>

  <p>
    <a href="LICENSE"><img alt="License: AGPL v3 or later" src="https://img.shields.io/badge/license-AGPL--3.0--or--later-blue.svg"></a>
    <a href="doc/CHANGELOG.md"><img alt="Changelog" src="https://img.shields.io/badge/changelog-keep%20a%20changelog-orange.svg"></a>
    <a href="https://ko-fi.com/plrhightower"><img alt="Support on Ko-fi" src="https://img.shields.io/badge/Ko--fi-support%20this%20project-FF5E5B?logo=ko-fi&logoColor=white"></a>
  </p>
</div>

---

<div align="center">
  <a href="https://ko-fi.com/plrhightower"><img alt="Support this project on Ko-fi" src="https://img.shields.io/badge/Ko--fi-Support%20this%20project-FF5E5B?logo=ko-fi&logoColor=white&style=for-the-badge"></a>
  <p><em>Free and open source forever — if it's useful to you, a coffee helps keep it going.</em></p>
</div>

---

Create a Minecraft, Valheim, Palworld, or ARK: Survival Evolved server from a form in your browser, then start, stop, monitor, and back it up from the same place. Each server is a Docker container on the host; worlds live in Docker volumes you can browse, upload to, and download as a zip straight from the UI.

**Features**

- Create servers from a per-game form (versions, modpacks, RAM, ports, game-specific settings) with schema validation shared between the frontend and backend.
- Start / stop / restart, live status reconciled against Docker's own event stream, CPU and RAM stats per server.
- World and file manager: browse a server's volumes, upload files, download files or whole directories as zip archives.
- Per-server manager password (bcrypt-hashed) gating destructive actions, with an optional host-wide admin override.
- Guardrails against overcommitting the host: RAM safety margin, a total server cap, and a creation rate limit.
- Container logs through an embedded [Dozzle](https://dozzle.dev/) at `/dozzle`.
- Seven themes, remembered in local storage.

**Stack** — Vue 3 + Vite + Pinia behind nginx · Express 5 + TypeScript + dockerode · MySQL 8 · zod schemas in a shared npm workspace · Vitest on both sides.

---

## ⚠️ Read this before you install

This is a **trusted-LAN tool, not an internet-facing control panel.**

- **There is no login.** The web UI is unauthenticated. Anyone who can reach port 80 can create and delete game servers. The per-server manager password only gates management actions on an individual server.
- **The backend mounts `/var/run/docker.sock` and runs as `root`.** That is, by design, full control of the Docker daemon — which is equivalent to root on the host. Anyone who can reach the API can, in effect, run arbitrary containers on your machine.
- **MySQL is published on the host** (port 3306 by default) and the database container uses `DB_PASSWORD` as its **root** password.

Run it on a machine you own, on a network you trust. **Do not port-forward it.** To play with friends who aren't on your LAN, use a VPN — see [Remote access: playing with friends](#remote-access-playing-with-friends) below. An authenticating reverse proxy is the other acceptable option. A bare port forward is not.

---

## Quick start

Linux host with Docker and the Compose plugin, then:

```bash
git clone https://github.com/plr-hightower/HightowerServers.git
cd HightowerServers
cp .env.example .env && $EDITOR .env   # set DB_PASSWORD
./scripts/fetch_all_images.sh          # pull the game images (a few GB, one-off)
./scripts/init.sh                      # build, start, migrate
```

Open <http://localhost>, hit **Create Server**, pick a game, and you're running. Playing with friends off your LAN? Set up a [VPN](#remote-access-playing-with-friends) — don't port-forward.

Details, requirements, and configuration below.

---

## Requirements

- Linux host (the scripts use bash, `systemctl`, and host paths such as `/var/lib/docker/volumes`)
- [Docker Engine](https://docs.docker.com/engine/install/) with the Compose plugin (`docker compose`), and permission to use it (`sudo`, or your user in the `docker` group)
- Node.js 20+ and npm — only needed for local development; the containers build their own
- Disk space for game images and worlds (the Minecraft image alone is a few GB)
- Enough RAM for the servers you intend to run, plus headroom for the host
- ARK: Survival Evolved needs **at least 8 GB RAM** (up to 16 GB for heavily modded servers; other games max out at 12 GB) and about **25 GB of disk per server**. Its first start downloads the game server through SteamCMD and then loads the map, which takes **15–30 minutes**; the card says *started* long before players can join, so follow progress in Dozzle. LSM pins ARK to Steam's frozen **`preaquatica`** branch (the last build before the Aquatica DLC: the server reports v358.24, clients on that branch show v358.26); every player must pick the same branch in Steam → ARK → *Properties → Betas*, or they can't join. Deleting a server keeps its Docker volume, so remove it with `docker volume rm <server-name>` to get the disk space back.

## Setup

The three commands in the quick start above are the whole install:

| Command | What it does |
|---|---|
| `cp .env.example .env` | Creates your local config. **`DB_PASSWORD` is the only required value**; every other variable has a working default |
| `./scripts/fetch_all_images.sh` | Pulls each game's Docker image from its publisher, saves it to `images/`, and loads it. One-off per machine, several GB |
| `./scripts/init.sh` | Starts Docker if needed, loads the saved images, runs `docker compose up -d --build`, then applies migrations |

Once it's up:

| | |
|---|---|
| Web UI | <http://localhost> |
| API | <http://localhost/api> (backend listens on `:4532`) |
| Container logs | <http://localhost/dozzle> |
| Database | `localhost:3306` |

`init.sh` is idempotent — re-run it after pulling changes and it will rebuild the containers and apply any new migrations. Migrations are tracked in a `migrations` table, so applied files are skipped.

### Why images are fetched separately

Game server images are **not** included in this repository, and `images/*.tar` is git-ignored. `fetch_all_images.sh` reads the image reference out of each `backend/src/services/games/*.service.ts`, pulls it, `docker save`s it to `images/<game>.tar`, and loads it. That keeps the repo small and means you pull each upstream image from its own publisher, under its own license, rather than getting a redistributed copy from me.

If a game directory `docker/<game>/Dockerfile` exists, that image is **built** locally instead of pulled — the hook for running a patched fork of an upstream image.

## Configuration

Every variable lives in `.env`; `.env.example` documents all of them. The ones that matter most:

| Variable | Default | Purpose |
|---|---|---|
| `DB_PASSWORD` | — | **Required.** MySQL user password *and* the database container's root password |
| `DB_USER` / `DB_NAME` | `lsm-admin` / `lsm` | Database credentials |
| `DB_HOST` | `127.0.0.1` | Only used when running the backend outside Docker; Compose overrides it to `database` |
| `DB_EXPOSE_PORT` | `3306` | Published MySQL port, also the backend's connection port |
| `MIGRATIONS_DIR` | `./backend/src/db/migrations` | Where `migration.sh` looks for `.sql` files |
| `ADMIN_MASTER_PASSWORD` | unset | Optional override that unlocks any server. Unset = disabled |
| `MAX_TOTAL_SERVERS` | `40` | Hard cap on concurrent servers |
| `MAX_SERVERS_WITHIN_WINDOW` / `CREATE_SERVER_WINDOW_MINUTES` | `1` / `60` | Server-creation rate limit |
| `RAM_SAFETY_MARGIN_MB` | `512` | Host RAM kept free; creation is refused if a server would eat into it |
| `MAX_UPLOAD_FILE_MB` | `32768` | Upload size limit for the file manager |
| `LOG_LEVEL` | `info` | Pino log level |

## Remote access: playing with friends

The web UI has no login and the backend controls Docker, so it must never be exposed to the internet. But your friends still need to reach the game servers. **A VPN solves both problems at once:** your friends' machines join a private network with the host, the game ports become reachable without a single port forward, and nothing is published to the open internet.

Any VPN works — LSM neither knows nor cares which one you use. It just serves HTTP on port 80 and the game servers listen on their own ports; whatever puts your players on the same network as the host is fine.

### Pick a VPN

| Option | Type | Why you'd pick it |
|---|---|---|
| [Tailscale](https://tailscale.com/) | Mesh VPN (hosted control plane) | Easiest by far. Free tier covers a friend group, works through almost any NAT, gives each machine a DNS name. Best default if you just want it working |
| [NetBird](https://netbird.io/) | Mesh VPN (hosted or self-hosted) | Similar experience to Tailscale, open source, can be fully self-hosted later |
| [ZeroTier](https://www.zerotier.com/) | Mesh VPN (hosted control plane) | Long-established alternative; network-level rather than device-identity model |
| [Headscale](https://headscale.net/) | Self-hosted Tailscale control plane | You want the Tailscale clients but no third party holding your network's identity |
| [WireGuard](https://www.wireguard.com/) | Plain point-to-point VPN | Maximum control, no third party at all. You configure keys and peers by hand, and need a reachable endpoint |
| Authenticating reverse proxy | Not a VPN | Only sensible if you want the *web UI* reachable publicly with a real login in front. Game ports still need separate handling |

**Mesh VPNs carry all TCP and UDP traffic**, which matters here, because LSM assigns ports itself and the games don't agree on a protocol:

| Game | Protocol | Ports assigned from |
|---|---|---|
| Minecraft | TCP | 25565 upward, one per server |
| Valheim | UDP | 7000 upward, **two** per server (`port` and `port+1`) |
| Palworld | UDP | 8211 upward, one per server |
| ARK: Survival Evolved | UDP | 7777 upward, **three** per server (`port`, `port+1`, and `port+2` for the Steam query) |

Each server's actual port is shown on its card in the UI. Over a mesh VPN all of this works untouched — no per-port setup, no forwarding.

### The setup, whichever you choose

1. **Install the VPN on the host** — the machine running LSM — and bring it up. Confirm it got a VPN address (e.g. Tailscale's `100.x.y.z` range).
2. **Install the same VPN on each player's device** and have them sign in or join.
3. **Authorize them onto your network.** Every product words this differently — Tailscale shares a single device by invite link, ZeroTier authorizes members into a network ID, WireGuard means adding each peer's public key. Whatever the mechanism, only add people you actually trust: **anyone on the VPN can reach the LSM web UI, and the UI has no login.**
4. **Find the host's VPN address or name.** Most mesh VPNs also give you a hostname (Tailscale's MagicDNS makes the host reachable as just `hostname`), which is friendlier than an address that can change.
5. **Open the UI** at `http://<host-vpn-name-or-address>` — for example `http://myhost/serverList`. That's the same interface you'd see locally.
6. **Connect game clients** to `<host-vpn-name-or-address>:<port>`, where the port is shown on each server's card in the UI. In Minecraft that goes in *Add Server*; in Valheim, *Join Game → Add server*; in ARK (client on the `preaquatica` beta), add `<host-ip>:<port+2>` under Steam → *View → Game Servers → Favorites*, then launch ARK, open *Join ARK*, set the session filter to **Favorites** (with *Show Password Protected Servers* ticked) and join from there; ARK asks for the server password. Don't use Steam's own *Connect* button (ARK fails with "Unable to query server info for invite"), and the console's `open <host>:<port>` gets rejected because it sends no password. ARK servers won't appear in the normal in-game server list over a VPN.

> **Tip for the operator:** don't hand your players raw addresses that can change — give them the hostname. And write your friends a short guide with *your* network's specifics; a screenshot-by-screenshot walkthrough saves you repeating yourself. Keep any invite link private to the people you're inviting — it is effectively a key to your network.

### Security notes

- A VPN puts the *whole* LSM UI in reach of everyone you add, with no password on it. Per-server manager passwords still gate destructive actions, and `ADMIN_MASTER_PASSWORD` gates admin ones — set both if your VPN includes people you wouldn't hand your host's root password to.
- Don't combine a VPN with a port forward "just in case". The point is that nothing is publicly reachable.
- If you enable the in-app update button, remember that anyone on the VPN can reach that endpoint too, and it's gated only by the master password.

## Development

```bash
npm install              # installs all workspaces (frontend, backend, shared)

npm run build:shared     # the shared package must be built before the others resolve it
npm run dev:backend      # tsx watch — needs DB_HOST=127.0.0.1 and the database container up
npm run dev:frontend     # vite dev server

npm test --workspace=backend
npm test --workspace=frontend
npm run build:all
```

Useful scripts:

| Script | What it does |
|---|---|
| `scripts/init.sh` | Full bring-up: load images → `docker compose up -d --build` → migrations |
| `scripts/fetch_all_images.sh` | Pull/build, save, and load every game image referenced in the code |
| `scripts/migration.sh` | Apply pending SQL migrations, tracked in the `migrations` table |
| `scripts/release.sh start\|finish` | GitFlow release: version bump across workspaces, changelog roll, tag, merge |

### Adding a game

1. Add `backend/src/services/games/<game>.service.ts` implementing `IGameService`, with an `image: '<publisher>/<image>:<tag>'` field.
2. Add its settings schema to `shared/src/`.
3. Run `./scripts/fetch_all_images.sh` — it discovers the new image reference automatically, no list to update.

Every pull request must update [`doc/CHANGELOG.md`](doc/CHANGELOG.md); CI enforces it. See [CONTRIBUTING.md](CONTRIBUTING.md).

---

## Legal

### License

Copyright (C) 2026 Alexandre Dmitriev.

This program is free software: you can redistribute it and/or modify it under the terms of the **GNU Affero General Public License** as published by the Free Software Foundation, either version 3 of the License, or (at your option) any later version. See [LICENSE](LICENSE) for the full text.

It is distributed in the hope that it will be useful, but **WITHOUT ANY WARRANTY**; without even the implied warranty of MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.

The AGPL means: if you modify this software and let other people use it over a network, you must offer those users the complete source of your modified version under the same license.

### Source code notice (AGPL section 13)

The AGPL requires that anyone interacting with this program **over a network** be offered its complete corresponding source. This repository is that source for the unmodified version, and the running application shows a **Source code** link in its footer pointing here.

**If you modify LSM and let anyone else use it over a network** (a friend's browser counts), you must:

1. publish your modified source under the AGPL-3.0-or-later, and
2. change `sourceUrl` in [`frontend/src/App.vue`](frontend/src/App.vue) so the footer link points at *your* source instead of this repository.

Leaving that link pointing here while running modified code does not satisfy section 13.

### Third-party software

This repository contains no third-party game code or binaries. Game servers run in Docker images published by their own maintainers, pulled directly from Docker Hub at setup time and each governed by its own license:

| Game | Image | Upstream |
|---|---|---|
| Minecraft | `itzg/minecraft-server` | <https://github.com/itzg/docker-minecraft-server> |
| Valheim | `lloesche/valheim-server` | <https://github.com/lloesche/valheim-server-docker> |
| Palworld | `thijsvanloef/palworld-server-docker` | <https://github.com/thijsvanloef/palworld-server-docker> |
| ARK: Survival Evolved | `hermsi/ark-server` | <https://github.com/Hermsi1337/docker-ark-server> |

It also runs `mysql:8`, `nginx:alpine`, `node:20-slim`, and `amir20/dozzle`. Node dependencies are MIT / Apache-2.0 / ISC / BSD licensed.

### Trademarks and game terms of service

Minecraft is a trademark of Mojang Synergies AB / Microsoft. Valheim is a trademark of Iron Gate AB. Palworld is a trademark of Pocketpair, Inc. ARK: Survival Evolved is a trademark of Studio Wildcard. This project is **not affiliated with, endorsed by, or sponsored by** any of them, and uses their names only to identify which game server software it can launch.

**You are the server operator, and the game publishers' terms apply to you:**

- Running a Minecraft server means accepting the [Minecraft EULA](https://www.minecraft.net/eula) and Mojang's [commercial usage guidelines](https://www.minecraft.net/usage-guidelines). For convenience this application sets `EULA=TRUE` on the Minecraft container by default — **by creating a Minecraft server with it you are accepting that EULA yourself.** If you don't accept it, don't create Minecraft servers.
- Valheim, Palworld, and ARK: Survival Evolved dedicated servers are likewise subject to their publishers' EULAs and server-hosting terms.
- Nothing here distributes or circumvents any game client, license check, or paid content. Your players still need their own legitimately purchased copies.

---

## Support this project

If LSM saves you some time, you can buy me a coffee — it's genuinely appreciated and entirely optional. The software is and stays free.

<a href="https://ko-fi.com/plrhightower"><img alt="Support me on Ko-fi" src="https://img.shields.io/badge/Ko--fi-plrhightower-FF5E5B?logo=ko-fi&logoColor=white&style=for-the-badge"></a>
