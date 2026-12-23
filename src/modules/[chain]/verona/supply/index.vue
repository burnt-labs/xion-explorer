<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, shallowRef, watch } from 'vue';
import { Icon } from '@iconify/vue';
import Loading from '@/components/Loading.vue';
import { useBlockchain } from '@/stores';
import { PageRequest } from '@/types';
import { accountPages } from '@/libs/verona-account-pages';
import { supplyRows } from '@/libs/supply';

defineProps<{ chain: string }>();
const chainStore = useBlockchain();
const rows = shallowRef<ReturnType<typeof supplyRows>>([]);
const status = ref<'loading' | 'ready' | 'error'>('loading');
const search = ref('');
const limit = 5;
const expanded = ref({ recognized: false, other: false });
watch(search, () => { expanded.value = { recognized: false, other: false }; });
const copied = ref('');
const copyFailed = ref('');
const failedIcons = ref(new Set<string>());

const groups = computed(() => {
  const query = search.value.trim().toLowerCase();
  const matches = rows.value.filter(row =>
    [row.symbol, row.base, row.display, row.name].some(value => value.toLowerCase().includes(query))
  );
  return (['recognized', 'other'] as const).map(id => {
    const items = matches.filter(row => (row.source === 'raw') === (id === 'other'));
    const visible = expanded.value[id] ? items : items.slice(0, limit);
    return { id, visible, count: items.length };
  }).filter(group => group.count);
});

function shorten(base: string) {
  if (base.length <= 26) return base;
  if (base.startsWith('factory/')) {
    const issuer = base.split('/')[1];
    return 'factory/' + issuer.slice(0, 9) + '…' + issuer.slice(-5);
  }
  return base.slice(0, 12) + '…' + base.slice(-10);
}

let copyAttempt = 0;
let clearFeedback: number;
onUnmounted(() => {
  copyAttempt++;
  window.clearTimeout(clearFeedback);
});

async function copy(key: string, value: string) {
  const attempt = ++copyAttempt;
  window.clearTimeout(clearFeedback);
  copied.value = copyFailed.value = '';
  try {
    await navigator.clipboard.writeText(value);
    if (attempt !== copyAttempt) return;
    copied.value = key;
    clearFeedback = window.setTimeout(() => { copied.value = ''; }, 1600);
  } catch {
    if (attempt === copyAttempt) copyFailed.value = key;
  }
}

function request(key?: string) {
  const page = new PageRequest();
  page.limit = 200;
  page.count_total = false;
  page.key = key;
  return page;
}

async function loadSupply() {
  status.value = 'loading';
  const rpc = chainStore.rpc;
  try {
    const [coins, metadata] = await Promise.all([
      accountPages(key => rpc.getBankSupply(request(key)), page => page.supply),
      accountPages(key => rpc.getBankDenomMetadata(request(key)), page => page.metadatas),
    ]);
    const config = chainStore.current;
    if (!config) throw new Error('Missing chain configuration');
    rows.value = supplyRows(coins, config.assets, metadata);
    status.value = 'ready';
  } catch {
    status.value = 'error';
  }
}
onMounted(loadSupply);
</script>

<template>
  <div class="supply">
    <span class="sr-only" role="status">{{ copied ? $t('supply.copied') : '' }}</span>
    <h1 class="mb-3 text-2xl font-semibold md:!hidden">{{ $t('module.supply') }}</h1>
    <label class="mb-4 flex items-center gap-2 rounded-lg border border-base-300 bg-base-100 px-4 focus-within:ring-2">
      <Icon icon="mdi-magnify" class="shrink-0 text-xl" aria-hidden="true" />
      <input v-model="search" type="search" class="h-11 min-w-0 flex-1 bg-transparent text-base outline-none"
        :placeholder="$t('supply.search')" :aria-label="$t('supply.search')" />
    </label>
    <Loading v-if="status === 'loading'" :text="$t('supply.loading')" />
    <div v-else-if="status === 'error'" role="alert" class="flex flex-wrap items-center gap-3 rounded-lg bg-base-100 p-4">
      {{ $t('supply.error') }}
      <button type="button" class="btn btn-sm" @click="loadSupply">{{ $t('supply.retry') }}</button>
    </div>
    <div v-else-if="!groups.length" role="status" class="p-5 text-center">
      {{ $t(rows.length ? 'supply.noMatches' : 'supply.empty') }}
      <button v-if="rows.length" type="button" class="ml-2 underline" @click="search = ''">{{ $t('supply.clear') }}</button>
    </div>
    <template v-else>
    <section v-for="group in groups" :key="group.id" :data-group="group.id"
      :aria-labelledby="'heading-'+group.id" class="mb-5 rounded-xl bg-base-100 px-4 py-3 shadow-sm">
      <div class="mb-2 flex items-baseline gap-2">
        <h2 :id="'heading-'+group.id" class="text-xl sm:text-2xl font-semibold">{{ $t('supply.'+group.id) }}</h2>
        <span class="text-sm tabular-nums text-base-content/70" aria-live="polite">{{ group.count }}</span>
        <span class="ml-auto hidden text-sm text-base-content/75 sm:!inline sm:mr-8">
          {{ $t(group.id === 'recognized' ? 'supply.total' : 'supply.raw') }}
        </span>
      </div>
      <p class="mb-3 text-sm text-base-content/75">{{ $t('supply.'+group.id+'Hint') }}</p>
      <details v-for="row in group.visible" :key="row.base" :data-denom="row.base" class="border-t border-base-300">
        <summary class="supply-row cursor-pointer py-3">
          <img v-if="row.source !== 'raw'" class="h-8 w-8 rounded-full object-contain" alt="" referrerpolicy="no-referrer"
            :src="row.logo && !failedIcons.has(row.logo) ? row.logo : '/unknown.png'"
            @error="row.logo && failedIcons.add(row.logo)" />
          <strong class="identity">{{ row.symbol }}</strong>
          <span class="base font-mono text-xs text-base-content/75" :title="row.base">{{ shorten(row.base) }}</span>
          <span v-if="row.source !== 'raw'" class="origin text-xs text-base-content/75">{{ $t('supply.'+row.source) }}</span>
          <span class="amount text-right font-semibold tabular-nums">{{ row.amount }}</span>
          <Icon icon="mdi-chevron-down" class="chevron text-xl" aria-hidden="true" />
        </summary>
        <dl class="mb-3 space-y-2 rounded-lg bg-base-200 p-3 text-sm">
          <div v-for="(value, field) in { base: row.base, display: row.display, units: row.units }" :key="field">
            <template v-if="value && (field !== 'display' || value !== row.base)">
              <dt class="text-xs font-semibold">{{ $t('supply.'+field) }}</dt>
              <dd class="flex items-center gap-2">
                <code class="min-w-0 flex-1 break-all select-all">{{ value }}</code>
                <button type="button" class="copy-field shrink-0 rounded-lg"
                  :aria-label="$t('supply.copy') + ' ' + $t('supply.' + field)"
                  :title="copied === row.base + ':' + field ? $t('supply.copied') : $t('supply.copy') + ' ' + $t('supply.' + field)"
                  @click="copy(row.base + ':' + field, value)">
                  <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none"
                    stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
                    <path v-if="copied === row.base + ':' + field" class="text-success" d="M4 12l5 5L20 6" />
                    <g v-else>
                      <rect x="8" y="3" width="8" height="4" rx="1.5" />
                      <path d="M8 5H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2" />
                    </g>
                  </svg>
                </button>
              </dd>
              <p v-if="copyFailed === row.base + ':' + field" role="alert">{{ $t('supply.copyFailed') }}</p>
            </template>
          </div>
        </dl>
      </details>
      <button v-if="group.count > limit" type="button" class="mt-1 min-h-11 w-full text-sm font-semibold"
        :aria-expanded="expanded[group.id]" @click="expanded[group.id] = !expanded[group.id]">
        {{ expanded[group.id] ? $t('supply.less') : $t('supply.show', { count: group.count }) }}
      </button>
    </section>
    </template>
  </div>
</template>

<style scoped>
.copy-field {
  display: grid;
  place-items: center;
  width: 44px;
  height: 44px;
  color: hsl(var(--bc) / .8);
}
.copy-field:hover { background: hsl(var(--bc) / .08); }
.copy-field:focus-visible { outline: 2px solid currentColor; outline-offset: 1px; }
.supply-row {
  display: grid;
  grid-template-columns: 2rem minmax(0, 2fr) minmax(6rem, 1fr) minmax(0, 2fr) 1.25rem;
  grid-template-areas: "logo symbol source amount arrow" "logo base source amount arrow";
  align-items: center;
  column-gap: .75rem;
  overflow-wrap: anywhere;
}
.supply-row::-webkit-details-marker { display: none; }
.supply-row:hover { background-color: var(--bg-active); }
.supply-row img { grid-area: logo; }
.identity { grid-area: symbol; }
.base { grid-area: base; }
.origin { grid-area: source; }
.amount { grid-area: amount; }
.chevron { grid-area: arrow; }
details[open] .chevron { transform: rotate(180deg); }
[data-group="other"] .supply-row {
  grid-template-areas: "symbol symbol symbol amount arrow" "base base base amount arrow";
}
@media (max-width: 639px) {
  .supply-row {
    grid-template-columns: 2rem minmax(0, 1fr) minmax(0, 1.8fr) 1.25rem;
    grid-template-areas: "logo symbol amount arrow" "logo base base arrow" "logo source source arrow";
    column-gap: .5rem;
  }
  [data-group="other"] .supply-row {
    grid-template-areas: "symbol symbol amount arrow" "base base base arrow";
  }
  .amount { font-size: .875rem; }
  .origin { font-size: .75rem; }
}
@media (max-width: 360px) {
  .supply-row {
    grid-template-columns: 1.75rem minmax(0, 1fr) minmax(0, 1fr) 1rem;
    grid-template-areas: "logo symbol source arrow" "logo amount amount arrow" "logo base base arrow";
  }
  .identity { font-size: .875rem; }
  .origin { text-align: right; }
  .amount { text-align: left; }
  [data-group="other"] .supply-row {
    grid-template-areas: "symbol symbol symbol arrow" "amount amount amount arrow" "base base base arrow";
  }
}
</style>

<route>
{
  path: '/:chain/supply',
  meta: { i18n: 'supply', order: 17 }
}
</route>
