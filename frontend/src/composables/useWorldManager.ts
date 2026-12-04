import { ref, toValue, type MaybeRefOrGetter } from 'vue';
import type { ServerSettingsS } from '@lsm/shared';
import { useWorldStore } from '@/stores/worldStore';

export function useWorldManager(server: MaybeRefOrGetter<ServerSettingsS>) {
    const store = useWorldStore();
    const pending = ref(false);
    const error = ref<string | null>(null);

    async function download() {
        pending.value = true;
        error.value = null;
        try {
            await store.downloadWorld(toValue(server));
        } catch (e) {
            error.value = e instanceof Error ? e.message : 'Failed to download';
        } finally {
            pending.value = false;
        }
    }

    return { pending, error, download };
}
