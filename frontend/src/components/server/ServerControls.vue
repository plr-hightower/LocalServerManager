<template>
    <div class="server-card__actions">
        <button v-if="!isRunning" class="btn btn--primary btn--sm" :disabled="pending" @click="start">
            {{ pending ? '…' : 'Start' }}
        </button>
        <button v-else class="btn btn--sm" :disabled="pending || isStopping" @click="stop">
            {{ isStopping ? 'Stopping…' : pending ? '…' : 'Stop' }}
        </button>
        <button
            v-if="showDownload && canDownload"
            class="btn btn--primary btn--sm"
            :disabled="downloadPending"
            @click="download"
        >
            {{ downloadPending ? '…' : 'Download World Files' }}
        </button>
        <p v-if="showDownload && downloadError" class="field-error">{{ downloadError }}</p>
    </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import type { ServerSettingsS } from '@lsm/shared';
import { useServerStatus } from '@/composables/useServerStatus';
import { useWorldManager } from '@/composables/useWorldManager';

const props = defineProps<{ server: ServerSettingsS; showDownload?: boolean }>();
const { start, stop, pending } = useServerStatus(() => props.server);
const { download, pending: downloadPending, error: downloadError } = useWorldManager(() => props.server);

const isStopping = computed(() => props.server.core_settings.status === 'stopping');

const isRunning = computed(() =>
    ['started', 'starting', 'stopping'].includes(props.server.core_settings.status),
);

const canDownload = computed(() => props.server.core_settings.status === 'stopped');
</script>
