import { Request, Response } from 'express';
import { DbService } from '../repository/db.repository.js';
import { ZodError } from 'zod';
import { WorldRequestSchema } from '@lsm/shared';
import type { WorldRequestS } from '@lsm/shared';
import { streamWorldDownload, getWorldHostPaths } from '../services/world.service.js';
import { streamPathDownload } from '../services/file.service.js';
import { MissingSaveFolderError } from '../services/errors.js';


const db = new DbService();

/// <summary>
/// Downloads the world files for a server as a zip archive, or the single file
/// or folder at the given path.
/// </summary>
const downloadWorld = async (req: Request, res: Response) => {
    try {
        const { name , created_by, vol, path, check }: WorldRequestS = WorldRequestSchema.parse(req.query);

        console.log('[downloadWorld] looking up server:', JSON.stringify(name));
        const server = await db.getServerByName(name);
        console.log('[downloadWorld] found:', server?.core_settings.name ?? 'null');
        if (!server) {
            return res.status(404).json(({ error: "Server not found" }));
        }

        if (server.core_settings.status !== "stopped") {
            return res.status(400).json(({ error: "Stop the server before downloading" }));
        }

        if (check) {
            await getWorldHostPaths(server);
            return res.status(204).end();
        }

        if (path) {
            await streamPathDownload(server, res, path);
        } else {
            await streamWorldDownload(server, res, vol);
        }

    } catch (err: unknown) {
        if (err instanceof ZodError) {
            return res.status(400).json(({ error: "Invalid request", details: err.issues.toString() }));
        }
        if (err instanceof MissingSaveFolderError) {
            return res.status(409).json(({ error: err.message }));
        }
        if (err instanceof Error) {
            return res.status(500).json(({ error: "Failed to download world", details: err.message }));
        }
        res.status(500).json(({ error: "Unknown error" }));
    }
};

export const worldController = {
    downloadWorld
}