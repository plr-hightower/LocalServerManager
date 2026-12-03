import * as z from "zod";
import { CoreServerSettingsSchema } from "./server.schema.js";
import { FilePathSchema } from "./file.schema.js";

export const VolumeMountSchema = z.object({
    path: z.string().refine(
        p => p.startsWith('/') && !p.includes('..'),
        "Must be an absolute path and cannot contain '..'"
    ),
    // Distinguishes multiple volumes on the same server (toBind uses this to
    // avoid every volume collapsing onto the same server-named volume). Games
    // with a single volume (Minecraft, Valheim) can omit this.
    label: z.string().regex(/^[a-zA-Z0-9_-]+$/).optional(),
    // folder inside the volume that download and the file manager treat as root
    subPath: z.string().refine(
        p => p.length > 0 && !p.startsWith('/') && !p.split('/').includes('..'),
        "Must be a relative path and cannot contain '..'"
    ).optional(),
});

export const FileOwnerSchema = z.object({
    uid: z.number().int().min(0),
    gid: z.number().int().min(0),
});

export const GameManifestSchema = z.object({
    image: z.string().min(1),
    env: z.array(z.string().regex(/^[A-Z0-9_]+=.+$/)), // Validates "KEY=VALUE" format
    protocols: z.array(z.enum(["tcp", "udp"])).default(["tcp"]),
    worldVolumes: z.array(VolumeMountSchema),
    // Mounted like worldVolumes, but NOT included in the world-download zip
    // (e.g. a steamcmd cache or backup folder that isn't the actual save data).
    supportVolumes: z.array(VolumeMountSchema).default([]),
    extraPorts: z.array(z.number().int()).default([]),
    // Steam hosted games need to have this true since steam gets the port in the container
    // hence we gotta map that shit to itself inside aswell
    useHostPort: z.boolean().default(false),
    // Docker StopTimeout in seconds; omit for the 10 s default
    stopTimeoutSeconds: z.number().int().positive().optional(),
});

export const ContainerStatSchema = z.object({
    containerId: z.string(),
    name: z.string(),
    cpuUsagePercent: z.number(),
    memoryUsageMb: z.number(),
    memoryLimitMb: z.number(),
    memoryUsagePercent: z.number(),
});

export const HealthCheckResponseSchema = z.object({
    servers: z.object({
        total: z.number().int(),
        running: z.number().int(),
        available: z.number().int(),
    }),
    containers: z.array(ContainerStatSchema),
});

export const WorldRequestSchema = CoreServerSettingsSchema
    .pick({ name: true, created_by: true })
    .extend({
        vol: z.coerce.number().int().min(0).optional(),
        path: FilePathSchema.optional(),
        // "1" = validate only and answer 204
        check: z.literal("1").optional(),
    });


export type WorldRequestS = z.infer<typeof WorldRequestSchema>;
export type VolumeMountS = z.infer<typeof VolumeMountSchema>;
export type ContainerStatS = z.infer<typeof ContainerStatSchema>;
export type HealthCheckResponseS = z.infer<typeof HealthCheckResponseSchema>;
export type GameManifestS = z.infer<typeof GameManifestSchema>;
export type FileOwnerS = z.infer<typeof FileOwnerSchema>;

// you must have : separating the name and path, name -> volume, path -> the folder to redirect
export function toBind(serverName: string, mount: VolumeMountS): string {
    const volumeName = mount.label ? `${serverName}-${mount.label}` : serverName;
    return `${volumeName}:${mount.path}`;
}