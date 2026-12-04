import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import type { ServerSettingsS } from '@lsm/shared';

const apiMock = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));
vi.mock('@/services/http', () => ({ api: apiMock }));

import { useServerStore } from './serverStore';

const server = (status: string) => ({
    core_settings: { server_id: 7, name: 'ARK-TEST', status },
}) as unknown as ServerSettingsS;

describe('changeStatus', () => {
    beforeEach(() => {
        setActivePinia(createPinia());
        vi.clearAllMocks();
    });

    it('shows the server as stopping while the stop request runs', async () => {
        const store = useServerStore();
        store.servers = [server('started')];
        let finishStop!: () => void;
        apiMock.post.mockReturnValue(new Promise(r => { finishStop = () => r({ data: { success: true } }); }));
        apiMock.get.mockResolvedValue({ data: [server('stopped')] });

        const pending = store.changeStatus(store.servers[0], 'stopped');
        expect(store.getById(7)!.core_settings.status).toBe('stopping');

        finishStop();
        await pending;
        expect(store.getById(7)!.core_settings.status).toBe('stopped');
    });

    it('reloads the real status when the request fails', async () => {
        const store = useServerStore();
        store.servers = [server('started')];
        apiMock.post.mockRejectedValue(new Error('Failed to change server status'));
        apiMock.get.mockResolvedValue({ data: [server('started')] });

        await expect(store.changeStatus(store.servers[0], 'stopped')).rejects.toThrow();
        expect(store.getById(7)!.core_settings.status).toBe('started');
    });

    it('does not mark a start as stopping', async () => {
        const store = useServerStore();
        store.servers = [server('stopped')];
        apiMock.post.mockResolvedValue({ data: { success: true } });
        apiMock.get.mockResolvedValue({ data: [server('started')] });

        const pending = store.changeStatus(store.servers[0], 'started');
        expect(store.getById(7)!.core_settings.status).toBe('stopped');
        await pending;
    });
});
