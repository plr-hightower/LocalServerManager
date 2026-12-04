import { IGameService } from "../../interfaces/IGameService.js";
import { ArkSettingsS, FileOwnerS, GameManifestS, GameManifestSchema, ServerSettingsS } from "@lsm/shared";
import { firstFreePort } from "../serverHelper.service.js";

// ARK: Survival Evolved: UDP game P, raw socket P+1, Steam query P+2; RCON not published.
const STEAM_UID = 1000;
const STEAM_GID = 1000;

export const GameService: IGameService = {

    getGameManifest: async (settings: ServerSettingsS): Promise<GameManifestS> => {
        const gs = settings.game_settings as ArkSettingsS;
        const port = settings.core_settings.host_port!;

        const env = [
            `SESSION_NAME=${settings.core_settings.name}`,
            `SERVER_MAP=${gs.SERVER_MAP}`,
            `SERVER_PASSWORD=${gs.SERVER_PASSWORD}`,
            `ADMIN_PASSWORD=${gs.ADMIN_PASSWORD}`,
            `MAX_PLAYERS=${settings.core_settings.max_num_players}`,
            `GAME_CLIENT_PORT=${port}`,
            `SERVER_LIST_PORT=${port + 2}`,
            `DISABLE_BATTLEYE=${gs.DISABLE_BATTLEYE}`,
            ...(gs.GAME_MOD_IDS ? [`GAME_MOD_IDS=${gs.GAME_MOD_IDS}`] : []),
            `PUID=${STEAM_UID}`,
            `PGID=${STEAM_GID}`,
            // frozen pre-Aquatica branch (server 358.24, client 358.26); players must pick the same beta
            `BETA=preaquatica`,
            `UPDATE_ON_START=true`,
            // no in-game countdown before each stop
            `WARN_ON_STOP=false`,
            `TZ=UTC`,
        ];

        const rawManifest = {
            image: 'hermsi/ark-server:latest-1796035238',
            env,
            protocols: ['udp'],
            // only Saved/ is exposed, not the ~25 GB install
            worldVolumes: [
                { path: '/app', subPath: 'server/ShooterGame/Saved' },
            ],
            extraPorts: [1, 2],
            useHostPort: true,
            // world save on SIGTERM needs more than Docker's 10 s
            stopTimeoutSeconds: 300,
        };

        return GameManifestSchema.parse(rawManifest);
    },

    getDefaultPort: (): string => '7777',

    getHostPort: (usedPorts: Set<number>): number => firstFreePort(7777, 3, usedPorts, [0, 1, 2]),

    getMaxPlayers: (): number | null => null,
    getFileOwner: (): FileOwnerS => ({ uid: STEAM_UID, gid: STEAM_GID }),
};
