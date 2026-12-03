# ARK: Survival Evolved support — design

Date: 2026-12-02 · Status: draft, awaiting approval

## Intent

Add **ARK: Survival Evolved** (ASE, Steam dedicated-server app 376030 — *not*
ARK: Survival Ascended) as LSM's fourth game, so the owner and friends can
create, run and play an ARK server from the LSM UI and connect over their
existing **Tailscale tailnet**.

A previous attempt (`origin/feature/ark-manifest`, commit 032b99d) built a
container but nobody could connect. This design replaces it; nothing from that
branch is reused except lessons:

- it used `networkMode: 'host'`, so Docker wrote no iptables rules and the
  host's active **UFW** dropped ARK's UDP traffic;
- it reserved ports in LSM but never passed them to the container, so every
  ARK container bound 7777/27015 regardless of what LSM displayed;
- RAM was capped at 8 GB with no per-game floor, inviting OOM restart loops;
- `thmhoag/arkserver:latest` is archived/unmaintained and needed TTY, chown
  and user-override hacks.

## Goals

- "ark" appears in the Create Server game list with its own settings form.
- An ARK server is reachable from the tailnet at `<host-tailnet-ip>:<port>`
  using the port shown on the server card.
- Several ARK servers can run side by side without port clashes.
- Stopping/deleting a server saves the world instead of killing it mid-save.
- World download and the file manager show ARK's save/config folder, not the
  25 GB server install.
- Follows the existing per-game pattern (`IGameService` + Zod settings schema);
  no new per-game code in the frontend.

## Non-goals

- Showing "starting" until ARK is actually joinable. The owner explicitly
  accepted waiting out the 15–30 min first launch (SteamCMD download + map
  load) and watching Dozzle. Status logic stays as is.
- RCON features, cluster/cross-ARK transfers, crossplay (Epic players can't
  reach a tailnet anyway), Steam server-browser visibility (doesn't work over
  a tailnet).
- Exposing gameplay multipliers in the form. They can be edited in
  `GameUserSettings.ini` through the file manager.
- Deleting the server's Docker volume when a server is deleted (existing
  behaviour for every game; for ARK it leaves ~25 GB behind — noted, not fixed
  here).

## Anti-goals

- No host networking, and no requirement to change UFW or the host firewall.
- No changes that alter behaviour for Minecraft, Valheim or Palworld (all new
  manifest fields are optional and default to today's behaviour).

## Constraints / facts this design relies on

- **Image:** `hermsi/ark-server:latest-1796035238` (Docker Hub, immutable
  weekly snapshot of `latest`, pushed 2026-11-30; repo actively maintained,
  ASE-only). Single-quoted in the service file so
  `scripts/fetch_all_images.sh` picks it up.
- Image is configured entirely by env vars. Relevant ones: `SESSION_NAME`,
  `SERVER_MAP`, `SERVER_PASSWORD`, `ADMIN_PASSWORD`, `MAX_PLAYERS`,
  `GAME_CLIENT_PORT` (ARK binds the raw socket on game port + 1 itself;
  the image's `UDP_SOCKET_PORT` is build-time `EXPOSE` metadata only),
  `SERVER_LIST_PORT` (Steam query), `RCON_PORT`, `GAME_MOD_IDS`
  (comma-separated), `DISABLE_BATTLEYE`, `UPDATE_ON_START`, `WARN_ON_STOP`,
  `PUID`, `PGID`.
- Image defaults to bad values if a var is omitted (e.g.
  `SERVER_PASSWORD=YouShallNotPass`), and LSM's manifest env regex
  (`^[A-Z0-9_]+=.+$`) forbids empty values. So any var we want "empty" must be
  either required non-empty or the image default must be acceptable.
- Single volume `/app` holds the ~25 GB install **and** saves; saves/config
  live at `/app/server/ShooterGame/Saved` (incl. `Config/LinuxServer/*.ini`).
  arkmanager backups go to `/app/backup` (outside `Saved`).
- Base image `cm2network/steamcmd` runs the game as user `steam`, uid/gid
  1000. The entrypoint runs as root, adopts `PUID`/`PGID`, and only chowns
  `/app` when its top-level owner differs from the target — so with
  PUID/PGID 1000 on a fresh volume there's no long chown.
- Docker waits 10 s on `docker stop` by default; the image's shutdown
  (warn → `arkmanager stop --saveworld` → exit) needs much more. Image README
  recommends 5 minutes.
- ASE needs ~6–8 GB RAM loaded (more with mods/DLC maps). Host has 62 GB,
  641 GB free disk, nofile hard limit 1048576 (no ulimit work needed).
- nginx proxies `/api/` with 3600 s read/send timeouts, so a slow stop
  request won't 504.
- Players connect over the tailnet with the ARK console command
  `open <tailnet-ip>:<game port>`, or Steam → View → Servers → Favorites →
  `<tailnet-ip>:<query port>`. Bridge-mode published ports are reachable on
  the tailnet interface, same as Valheim/Palworld today.

## Approaches considered

**Where saves live vs. the 25 GB install (world download / file manager)**

| | Approach | Trade-off |
|---|---|---|
| **A (chosen)** | One `/app` world volume plus a new optional `subPath` on volume mounts; world download and file manager root at `/app/server/ShooterGame/Saved`. | Small, generic change to `getWorldHostPaths`. Folder doesn't exist until first start — must be handled. |
| B | Two volumes: install in a support volume at `/app`, saves in a world volume mounted at `/app/server/ShooterGame/Saved`. | Matches existing world/support split, but the nested volume is created root-owned and the image's entrypoint skips its chown when `/app` is already uid 1000 → ARK can't write saves. Would need the old chown-helper hack. |
| C | One `/app` world volume, no change. | Every world download zips ~25 GB of game install. Rejected. |

**Ports**

| | Approach | Trade-off |
|---|---|---|
| **A (chosen)** | Three published UDP ports per server — game P, raw P+1, query P+2 — via `extraPorts: [1, 2]`, `useHostPort: true`. RCON stays on the image default 27020 inside the container, unpublished. | Zero port-binding code changes; mirrors Valheim. No RCON from outside (nothing in LSM uses it). |
| B | Also publish RCON (TCP) at P+3. | Manifest binds every port on every protocol; would need per-port protocols. No current consumer. Rejected for now. |
| C | Host networking (old branch). | Breaks under UFW and multi-server. Rejected (anti-goal). |

**Status while installing:** offered showing "starting" until the image's
Docker healthcheck passes; owner declined.

## Design

### 1. Shared schemas (`shared/src/`)

**`server.schema.ts`**

- `GameEnum` gains `"ark"`.
- New `ArkSettingsSchema`:

  | Field | Schema | Notes |
  |---|---|---|
  | `game` | `z.literal("ark")` | discriminator |
  | `SERVER_MAP` | `z.enum([...]).default("TheIsland")` | `TheIsland, TheCenter, ScorchedEarth_P, Ragnarok, Aberration_P, Extinction, Valguero_P, Genesis, Gen2, CrystalIsles, LostIsland, Fjordur` |
  | `SERVER_PASSWORD` | `z.string().min(1, …).meta({ secret: true })` | Required: env can't be empty and the image default is a fixed public password. Same as Valheim/Palworld. |
  | `ADMIN_PASSWORD` | `z.string().min(1, …).meta({ secret: true })` | Required; also the in-game admin/RCON password. |
  | `GAME_MOD_IDS` | `z.string().regex(/^(\d+(,\d+)*)?$/, "Comma-separated Steam Workshop IDs").default("")` | Omitted from env when empty. |
  | `DISABLE_BATTLEYE` | `z.boolean().default(true)` | Friends-only tailnet server; BattlEye adds nothing. |

  Added to `GameSettingsSchema` union; `ArkSettingsS` type exported.

- New `GAME_MIN_RAM_MB: Partial<Record<GameE, RamAllocMbE>> = { ark: 8192 }`
  (exported). `CreateServerRequestSchema` gets a `superRefine` that rejects
  `core_settings.ram_alloc_mb` below the game's minimum with a clear message
  on path `core_settings.ram_alloc_mb`. Games without an entry are unaffected.

**`game.schema.ts`**

- `VolumeMountSchema` gains optional `subPath`: relative path, no leading
  `/`, no `..` segments (same spirit as the `path` refine). Does **not**
  affect `toBind` — the whole volume is still mounted at `path`.
- `GameManifestSchema` gains optional `stopTimeoutSeconds:
  z.number().int().positive().optional()`.

### 2. ARK game service (`backend/src/services/games/ark.service.ts`)

Exports `GameService: IGameService`, patterned on `valheim.service.ts`.

`getGameManifest(settings)` returns (validated by `GameManifestSchema.parse`):

```ts
{
  image: 'hermsi/ark-server:latest-1796035238',
  env: [
    `SESSION_NAME=${core.name}`,
    `SERVER_MAP=${gs.SERVER_MAP}`,
    `SERVER_PASSWORD=${gs.SERVER_PASSWORD}`,
    `ADMIN_PASSWORD=${gs.ADMIN_PASSWORD}`,
    `MAX_PLAYERS=${core.max_num_players}`,
    `GAME_CLIENT_PORT=${P}`,
    `SERVER_LIST_PORT=${P + 2}`,
    `DISABLE_BATTLEYE=${gs.DISABLE_BATTLEYE}`,
    ...(gs.GAME_MOD_IDS ? [`GAME_MOD_IDS=${gs.GAME_MOD_IDS}`] : []),
    `PUID=1000`, `PGID=1000`,
    `BETA=preaquatica`,       // frozen: server v358.24 / client v358.26; clients must pick the same beta
    `UPDATE_ON_START=true`,   // keeps the install on that branch
    `WARN_ON_STOP=false`,     // keep stops fast; arkmanager's warn countdown can delay shutdown by minutes
    `TZ=UTC`,
  ],
  protocols: ['udp'],
  worldVolumes: [{ path: '/app', subPath: 'server/ShooterGame/Saved' }],
  extraPorts: [1, 2],
  useHostPort: true,
  stopTimeoutSeconds: 300,
}
```

where `P = core.host_port`. `RCON_PORT` is left at the image default (27020,
container-internal, not published).

- `getDefaultPort()` → `'7777'`
- `getHostPort(used)` → `firstFreePort(7777, 3, used, [0, 1, 2])`
- `getMaxPlayers()` → `null` (core `max_num_players`, 1–10, is used)
- `getFileOwner()` → `{ uid: 1000, gid: 1000 }`

No changes needed in `game.service.ts` (dynamic import by game name) or the DB
(`game_container` is VARCHAR since migration 002).

### 3. Docker service (`backend/src/services/docker.service.ts`)

- `createContainer` passes `StopTimeout: manifest.stopTimeoutSeconds` in the
  container config (top level, not HostConfig). Docker then uses it for every
  `container.stop()` without an explicit `t` — covering `stopContainer`,
  `deleteContainer` and `recreateContainer`. Omitted when undefined, so other
  games keep Docker's default.
- No port-binding changes: `useHostPort: true` already maps host P→container
  P and each extra offset the same way, for each protocol.

### 4. World / file services (`backend/src/services/world.service.ts`, `file.service.ts`)

- `getWorldHostPaths` returns `path.join(Mountpoint, volume.subPath)` when
  `subPath` is set. Because both world download and the file manager resolve
  roots through this function, both automatically root at `Saved/`.
- If the resolved subPath directory doesn't exist yet (server never started),
  listing, download and upload must fail with a clear message, e.g. "This
  server hasn't created its save folder yet — start it once first." (HTTP
  status: builder's choice, 404 or 409.) Path-escape checks in
  `resolvePath` keep working because the root is the subPath directory.

### 5. Server controller (`backend/src/controllers/server.controller.ts`)

- `recreateServer`: when `ram_alloc_mb` is changed, reject values below
  `GAME_MIN_RAM_MB[game]` with 400 (create is covered by the schema refine).

### 6. Frontend (`frontend/src/components/pages/CreateServerPage.vue`)

- RAM `<select>` only lists options ≥ `GAME_MIN_RAM_MB[core.game_container]`.
- When the selected game changes and the current RAM is below that game's
  minimum, bump it to the minimum (ARK → 8 GB).
- Everything else (ARK settings form, secret fields hidden on the detail page)
  comes from the schema through `useServerForm` unchanged.
- `ServerDetailPage.vue`'s recreate RAM `<select>` (`RAM_OPTIONS`) applies
  the same minimum filter for the server's game.

### 7. Docs

- **README:** add ARK to the intro sentence; ports table row
  `ARK: Survival Evolved | UDP | 7777 upward, three per server (port, port+1, port+2 = Steam query)`;
  connect instructions (`open <tailnet-ip>:<port>` in the ARK console, or
  Steam Favorites with `port+2`); first launch takes 15–30 min (follow in
  Dozzle); ~25 GB disk and ≥ 8 GB RAM per server; deleted servers leave their
  volume behind. **Legal:** image table row
  (`hermsi/ark-server`, https://github.com/Hermsi1337/docker-ark-server),
  trademark line (ARK: Survival Evolved is a trademark of Studio Wildcard),
  EULA line.
- **`doc/CHANGELOG.md`:** "Added ARK: Survival Evolved support" under
  Unreleased.

### 8. Tests

- `backend/test/services/games/ark.service.test.ts` (modelled on the
  Minecraft test): default port; `getHostPort` steps by 3 and skips blocks
  where P, P+1 or P+2 is taken; env contains the three port vars derived from
  `host_port`; `GAME_MOD_IDS` omitted when empty and present when set;
  `DISABLE_BATTLEYE` rendered as `true`/`false`; manifest parses with
  `extraPorts [1,2]`, `useHostPort`, `stopTimeoutSeconds 300`, subPath volume.
- Shared schema tests: `subPath` rejects `..`, absolute paths; ARK create
  request with 4096 MB rejected, 8192 accepted; Minecraft with 1024 still
  accepted.
- `docker.service` test: `StopTimeout` passed when set, absent when not.
- `world.service` / `file.service` tests: subPath joined onto the mountpoint;
  missing subPath dir yields the "start it once" error.
- Frontend: `useServerForm` produces a select for `SERVER_MAP`, booleans for
  `DISABLE_BATTLEYE`, hidden-by-default for both passwords.

### 9. Manual acceptance (on the rig)

0. Pre-flight: no leftovers from the old ARK attempt. `servers` has no rows
   with `game_container='ark'` (they would fail `ServerSettingsSchema.parse`
   in `getServerList` under the new schema and 500 the server list), no
   `thmhoag/arkserver` container is running (it would hold host ports
   7777/27015 that LSM can't see), and no stale volume shares the name of the
   ARK server about to be created. Checked 2026-12-02 on the dev machine:
   no ARK process and nothing bound to 7777/7778/27015/27020; LSM wasn't
   running there, and containers, volumes and DB rows couldn't be listed
   (no Docker access). LSM runs on a separate server that was offline at
   design time, so this check happens at deploy time. On the LSM host, run:

   ```bash
   docker ps -a --format '{{.Names}}\t{{.Image}}\t{{.Status}}' | grep -i ark
   docker volume ls --format '{{.Name}}'
   docker compose exec database sh -c 'mysql -uroot -p"$MYSQL_ROOT_PASSWORD" "$MYSQL_DATABASE" -e "SELECT server_id, name, game_container FROM servers WHERE game_container = \"ark\";"'
   ```

   Remove any old ARK container (`docker rm -f <name>`) and its volume
   (`docker volume rm <name>`), and delete any `ark` rows, **before**
   deploying the build that adds `"ark"` back to `GameEnum`.
1. `./scripts/fetch_all_images.sh` pulls `hermsi/ark-server:latest-1796035238`.
2. Create an ARK server (8 GB, TheIsland). Card shows port P (7777 for the
   first one). Dozzle shows SteamCMD install then map load.
3. From another tailnet machine: ARK console `open <tailnet-ip>:7777` joins.
4. Create a second ARK server → gets 7780; both join.
5. Build something, stop the server from LSM → Dozzle shows a world save
   before exit; restart → the build is still there.
6. File manager and world download show only `Saved/` (zip is MBs, not GBs).
   Before the very first start, "Download World Files" shows "This server
   hasn't created its save folder yet. Start it once first." under the button
   instead of the browser saving a failed download.
7. Minecraft/Valheim/Palworld create/stop still behave as before.

## Calls made by the designer (not decided by the owner)

- Image and pinned tag; three-UDP-port layout with RCON unpublished.
- `subPath` approach for saves.
- Server password required; BattlEye off by default; mods via Workshop IDs;
  map list above.
- `BETA=preaquatica` (chosen by the user on 2026-12-03 for client v358.26; the server build on that branch is 13834083 = v358.24, since 358.25/358.26 were client-only), `UPDATE_ON_START=true`, `WARN_ON_STOP=false`, `stopTimeoutSeconds 300`.
- Known image issue: right after SteamCMD updates itself, the first `app_update` can fail with state `0x426`, and arkmanager applies the staging copy anyway, so the server keeps its old files until the next start. Seen once in the live test; the next start succeeded.
- 8 GB minimum RAM for ARK via a shared `GAME_MIN_RAM_MB` map.
- Gameplay multipliers left to `GameUserSettings.ini` rather than the form.

## Left to the builder

- HTTP status for "save folder doesn't exist yet".
- Exact error wording, test file layout, and whether the min-RAM check also
  shows inline in the form.
- Verify on first run that edits to `Saved/Config/LinuxServer/GameUserSettings.ini`
  survive a restart (arkmanager passes session/password on the command line;
  multipliers in the ini should be untouched). If they are overwritten, note
  it in the README rather than expanding scope.

## 10. Changes after review (2026-12-03)

- Docker's `kill` event (sent when a stop begins) now maps to `stopping`; only `die`/`stop` mark a server `stopped`, so `Saved/` stays read-only during ARK's up-to-5-minute save.
- The rebuild RAM floor applies only when RAM actually changes; the detail page keeps the current size in the dropdown.
- ARK passwords are limited to `[A-Za-z0-9_.!@#%+-]`; create requests must have `game_settings.game === core_settings.game_container`.
