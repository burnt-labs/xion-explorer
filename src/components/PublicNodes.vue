<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import type { Endpoint } from '@/types/chaindata';
import { checkNode, publicEndpoints, type NodeResult } from '@/libs/public-nodes';

const props = defineProps<{ chainId: string; endpoints: Endpoint[] }>();
const revision = ref(0);
const checked = ref('');
const nodes = ref<Array<Endpoint & NodeResult>>([]);
const verified = computed(() => nodes.value.filter(n => n.height !== undefined));
const unknown = computed(() => nodes.value.filter(n => n.state === 'unverified' || n.state === 'wrongChain'));
const pending = computed(() => nodes.value.some(n => n.state === 'checking'));

watch([() => props.chainId, () => props.endpoints, revision], async ([chain, endpoints], _, onCleanup) => {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 6500);
  let current = true;
  onCleanup(() => {
    current = false;
    clearTimeout(timeout);
    controller.abort();
  });
  checked.value = '';
  const list = publicEndpoints(endpoints);
  nodes.value = list.map(endpoint => ({ ...endpoint, state: 'checking' }));
  await Promise.all(list.map(async (endpoint, i) => {
    const result = await checkNode(endpoint.address, chain, controller.signal);
    if (current) nodes.value[i] = { ...endpoint, ...result };
  }));
  clearTimeout(timeout);
  if (current) checked.value = new Date().toLocaleTimeString();
}, { immediate: true });
</script>

<template>
  <section class="public-nodes mt-4 rounded-lg bg-base-100 p-4 sm:p-5" aria-labelledby="public-nodes-title">
    <div class="flex flex-wrap items-center justify-between gap-2">
      <h3 id="public-nodes-title" class="card-title">{{ $t('uptime.publicNodes') }}</h3>
      <button type="button" class="btn btn-sm min-h-10 normal-case" :disabled="pending" @click="revision++">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
          <path d="M20 5v6h-6M20 11a8 8 0 1 0-2 6" />
        </svg>
        {{ $t('uptime.refresh') }}
      </button>
    </div>
    <p class="mt-1 text-sm text-base-content/75">{{ $t('uptime.rpcHint') }}</p>
    <ul>
      <li v-for="node in verified" :key="node.address" class="rpc-row">
        <div class="min-w-0">
          <strong class="text-sm">{{ node.provider }}</strong>
          <code class="block select-all text-xs text-base-content/80">{{ node.address }}</code>
        </div>
        <div class="flex items-center justify-between gap-4 text-sm">
          <span class="inline-flex items-center gap-2">
            <span class="h-2 w-2 rounded-full" :class="node.state === 'synced' ? 'bg-success' : 'bg-warning'"></span>
            {{ $t('uptime.' + node.state) }}
          </span>
          <div class="text-right">
            <span class="block text-xs text-base-content/75">{{ $t('uptime.blockHeight') }}</span>
            <span class="tabular-nums">{{ BigInt(node.height!).toLocaleString() }}</span>
          </div>
        </div>
      </li>
    </ul>
    <p v-if="!pending && !verified.length" class="py-3 text-sm">{{ $t('uptime.noVerified') }}</p>
    <details v-if="unknown.length" class="border-t border-base-300 text-sm">
      <summary class="cursor-pointer py-3 font-semibold">{{ $t('uptime.unverified') }} ({{ unknown.length }})</summary>
      <p class="text-xs text-base-content/75">{{ $t('uptime.checkHint') }}</p>
      <ul>
        <li v-for="node in unknown" :key="node.address" class="rpc-row">
          <div class="min-w-0">
            <strong>{{ node.provider }}</strong>
            <code class="block select-all text-xs">{{ node.address }}</code>
          </div>
          <span>{{ $t('uptime.' + node.state) }}</span>
        </li>
      </ul>
    </details>
    <p role="status" class="pt-2 text-xs text-base-content/75">
      {{ pending ? $t('uptime.checking') : $t('uptime.checked', { time: checked }) }}
    </p>
  </section>
</template>

<style scoped>
.rpc-row { display: grid; gap: .5rem; padding: .8rem 0; align-items: center; overflow-wrap: anywhere; }
.rpc-row + .rpc-row { border-top: 1px solid hsl(var(--b3)); }
@media (min-width: 700px) {
  .rpc-row { grid-template-columns: minmax(0, 1fr) 16rem; gap: 1rem; }
}
</style>
