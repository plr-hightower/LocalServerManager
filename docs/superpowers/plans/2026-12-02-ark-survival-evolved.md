# ARK: Survival Evolved Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add ARK: Survival Evolved as LSM's fourth game, reachable over the tailnet.

**Architecture:** New `ark.service.ts` implementing `IGameService` on `hermsi/ark-server`, three UDP ports per server with `useHostPort`. Two optional, generic manifest additions (`VolumeMount.subPath`, `stopTimeoutSeconds`) and a shared per-game RAM floor. Frontend form is schema-driven; only the RAM pickers change.

**Tech Stack:** TypeScript, Zod v4, Express, dockerode, Vue 3, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-02-ark-survival-evolved-design.md`

## Global Constraints

- Image: `hermsi/ark-server:latest-1796035238`, single-quoted after `image:` (fetch script greps `image:\s*'`).
- Game enum value: `"ark"`; service file `backend/src/services/games/ark.service.ts`.
- Ports: base 7777, step 3, offsets `[0, 1, 2]`; env `GAME_CLIENT_PORT=P`, `SERVER_LIST_PORT=P+2` (raw socket P+1 is implicit); `protocols: ['udp']`, `extraPorts: [1, 2]`, `useHostPort: true`.
- World volume: `{ path: '/app', subPath: 'server/ShooterGame/Saved' }`.
- `stopTimeoutSeconds: 300` for ARK; omitted for other games.
- `GAME_MIN_RAM_MB = { ark: 8192 }`.
- New manifest fields optional; Minecraft/Valheim/Palworld behaviour unchanged.
- Shared must be rebuilt (`cd shared && tsc`) before backend/frontend tests see schema changes.
- Test runner on this machine: `bun --bun x vitest run` (no Node installed). Pre-existing: `test/services/validate.service.test.ts` fails to load under Bun; ignore.

## Review Focus

1. ARK server created before ever starting → file manager/world download hit a missing `Saved/` dir; expect a clear "start it once" error, not a 500 stack. (Task 3 test.)
2. Switching game to ARK in the create form while RAM is 2 GB → RAM must jump to 8 GB, and the backend must still reject <8 GB if the UI is bypassed. (Tasks 1, 4.)
3. Second ARK server when P, P+1 or P+2 of 7777 is taken by any game → next block (7780). (Task 2 test.)
4. Mod IDs left blank → `GAME_MOD_IDS` not in env (empty value would fail the env regex). (Task 2 test.)
5. `subPath` with `..` or a leading `/` → rejected by schema, so it can't escape the volume. (Task 1 test.)

---

### Task 1: Shared schemas

**Files:**
- Modify: `shared/src/server.schema.ts`, `shared/src/game.schema.ts`
- Test: `backend/test/shared/schemas.test.ts` (new)

**Interfaces — Produces:**
- `GameEnum` includes `"ark"`; `ArkSettingsSchema`, `type ArkSettingsS`.
- `GAME_MIN_RAM_MB: Partial<Record<GameE, RamAllocMbE>>`, `minRamFor(game: GameE): number` (returns floor or `0`).
- `VolumeMountSchema.subPath?: string`; `GameManifestSchema.stopTimeoutSeconds?: number`.

- [ ] Write tests: ARK settings parse with defaults (`SERVER_MAP` `TheIsland`, `DISABLE_BATTLEYE` `true`, `GAME_MOD_IDS` `""`); missing `SERVER_PASSWORD` rejected; `GAME_MOD_IDS` `"123,456"` ok, `"12,"` / `"abc"` rejected; `CreateServerRequestSchema` with ark + 4096 rejected (issue path `core_settings.ram_alloc_mb`), ark + 8192 ok, minecraft + 1024 ok; `VolumeMountSchema` subPath `"a/b"` ok, `"../x"`, `"a/../../x"`, `"/abs"` rejected; manifest without `stopTimeoutSeconds` parses, with `0` rejected.
- [ ] Run, expect FAIL.
- [ ] Implement per spec §1 (field table and map list verbatim). Refine via `.superRefine` on `CreateServerRequestSchema`.
- [ ] Rebuild shared, run, expect PASS.

### Task 2: ARK game service

**Files:**
- Create: `backend/src/services/games/ark.service.ts`
- Test: `backend/test/services/games/ark.service.test.ts`

**Interfaces — Consumes:** Task 1 types. **Produces:** `GameService: IGameService`.

- [ ] Write tests: `getDefaultPort()` → `'7777'`; `getHostPort(new Set())` → 7777; with `{7779}` → 7780; with `{7778}` → 7780; manifest env contains `GAME_CLIENT_PORT=7780`, `SERVER_LIST_PORT=7782` for host_port 7780; `SESSION_NAME=<name>`, `MAX_PLAYERS=<core max>`, `PUID=1000`, `PGID=1000`, `UPDATE_ON_START=true`, `WARN_ON_STOP=false`, `DISABLE_BATTLEYE=true`; no `GAME_MOD_IDS` entry when empty, present when set; no `RCON_PORT` entry; manifest has image constant, `protocols ['udp']`, `extraPorts [1,2]`, `useHostPort true`, `stopTimeoutSeconds 300`, the subPath volume; `getFileOwner()` → `{uid:1000,gid:1000}`; `getMaxPlayers()` → `null`.
- [ ] Run, expect FAIL. Implement per spec §2. Run, expect PASS.

### Task 3: Docker StopTimeout and subPath roots

**Files:**
- Modify: `backend/src/services/docker.service.ts` (`createContainer`), `backend/src/services/world.service.ts` (`getWorldHostPaths`), `backend/src/services/file.service.ts`, file/world controllers if needed for the error status.
- Test: existing `docker.service.test.ts`, `world.service.test.ts`, `file.service.test.ts`.

**Interfaces — Produces:** `getWorldHostPaths` returns `Mountpoint` joined with `subPath`; throws `MissingSaveFolderError` (exported from `world.service.ts`) when that dir doesn't exist; controllers map it to 409 with message "This server hasn't created its save folder yet — start it once first."

- [ ] Tests: `createContainer` passes `StopTimeout: 300` when manifest sets it and no `StopTimeout` key otherwise; `getWorldHostPaths` joins subPath; missing dir throws `MissingSaveFolderError`; volume without subPath behaves as today (no existence check change).
- [ ] Run FAIL → implement → run PASS. Controller test: list/download for a missing save folder returns 409.

### Task 4: RAM floor in recreate + frontend pickers

**Files:**
- Modify: `backend/src/controllers/server.controller.ts` (`recreateServer`), `frontend/src/components/pages/CreateServerPage.vue`, `frontend/src/components/pages/ServerDetailPage.vue`.
- Test: `backend/test/controllers/server.controller.test.ts`.

- [ ] Test: recreate an ark server with `ram_alloc_mb: 4096` → 400; with 8192 → proceeds.
- [ ] Implement using `minRamFor`. Frontend: RAM options filtered by `minRamFor(game)`; on game change, raise RAM to the floor if below it (create page). Detail page filters by the server's game.
- [ ] Backend tests PASS; frontend `vitest run` and `vue-tsc --noEmit` PASS.

### Task 5: Docs

- [ ] README: intro sentence, ports table row, connect instructions (ARK console `open <ip>:<port>`; Steam Favorites `<ip>:<port+2>`), first-launch time / disk / RAM notes, Legal image row + trademark + EULA lines. CHANGELOG Unreleased entry.

### Task 6: Verify

- [ ] Shared `tsc`, backend `tsc --noEmit`, backend + frontend vitest, frontend `vue-tsc --noEmit` all clean (except the known Bun-only validate test).
- [ ] `grep -oP "image:\s*'\K[^']+" backend/src/services/games/ark.service.ts` prints the pinned image.
- [ ] Fresh review of the branch diff against the spec.
