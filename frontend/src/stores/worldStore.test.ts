import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import type { ServerSettingsS } from '@lsm/shared';

const apiMock = vi.hoisted(() => ({
    get: vi.fn(),
    getUri: vi.fn((cfg: { url: string; params: Record<string, unknown> }) =>
        `/api${cfg.url}?${new URLSearchParams(cfg.params as Record<string, string>)}`),
}));
vi.mock('@/services/http', () => ({ api: apiMock }));

import { downloadFilename, useWorldStore } from './worldStore';

describe('downloadFilename', () => {
    it('names the whole-world archive after the server', () => {
        expect(downloadFilename('goonab2', {})).toBe('goonab2.zip');
    });

    it('names a single-volume archive after the volume', () => {
        expect(downloadFilename('goonab2', { vol: 1 })).toBe('goonab2_vol1.zip');
    });

    it('uses the bare file name for a single file', () => {
        expect(downloadFilename('goonab2', { path: 'vol0/world/level.dat' })).toBe('level.dat');
    });

    it('prefers the path over the volume index', () => {
        expect(downloadFilename('goonab2', { vol: 1, path: 'vol0/ops.json' })).toBe('ops.json');
    });

    it('falls back when the path ends in a slash', () => {
        expect(downloadFilename('goonab2', { path: 'vol0/world/' })).toBe('download');
    });

    it('appends .zip for a folder', () => {
        expect(downloadFilename('goonab2', { path: 'vol0/world/region', isDir: true })).toBe('region.zip');
    });

    it('does not append .zip for a file', () => {
        expect(downloadFilename('goonab2', { path: 'vol0/world/region', isDir: false })).toBe('region');
    });
});

describe('downloadWorld', () => {
    const server = { core_settings: { name: 'dino', created_by: 'admin' } } as ServerSettingsS;
    let link: { href: string; download: string; click: ReturnType<typeof vi.fn> };

    beforeEach(() => {
        setActivePinia(createPinia());
        vi.clearAllMocks();
        link = { href: '', download: '', click: vi.fn() };
        vi.stubGlobal('document', { createElement: vi.fn(() => link) });
    });

    afterEach(() => vi.unstubAllGlobals());

    it('checks the download with the server before starting it', async () => {
        apiMock.get.mockResolvedValue({ status: 204 });

        await useWorldStore().downloadWorld(server, { vol: 0 });

        expect(apiMock.get).toHaveBeenCalledWith('/world/download', {
            params: { name: 'dino', created_by: 'admin', vol: 0, check: '1' },
        });
        expect(link.click).toHaveBeenCalledOnce();
        expect(link.href).not.toContain('check=');
        expect(link.download).toBe('dino_vol0.zip');
    });

    it('surfaces the server error and does not start the download', async () => {
        apiMock.get.mockRejectedValue(new Error("This server hasn't created its save folder yet. Start it once first."));

        await expect(useWorldStore().downloadWorld(server)).rejects.toThrow('Start it once first.');
        expect(link.click).not.toHaveBeenCalled();
    });
});
