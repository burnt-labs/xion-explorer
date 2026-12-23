<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { onClickOutside } from '@vueuse/core';
import { Icon } from '@iconify/vue';
import { useBlockchain, useBaseStore } from '@/stores';
import type { Endpoint } from '@/types/chaindata';
import { useRoute, useRouter } from 'vue-router';
import { networkSection } from '@/libs/verona-network';
import { useI18n } from 'vue-i18n';
const chainStore = useBlockchain();
const baseStore = useBaseStore();
chainStore.initial();
const router = useRouter();
const route = useRoute();
const { t } = useI18n();

const pageTitle = computed(() => {
  const matched = [...route.matched].reverse();
  const titleKey = matched.find((record) => record.meta.titleKey)?.meta.titleKey;
  if (titleKey) return t(String(titleKey));

  const section = matched.find((record) => record.meta.i18n)?.meta.i18n;
  if (!section) return t('pages.title');
  return t(`module.${String(section)}`);
});

const environment = __VERONA_ENVIRONMENT__;
const isTestnet = environment.network === 'testnet';
const network = isTestnet ? 'Testnet' : 'Mainnet';
const other = isTestnet ? 'Mainnet' : 'Testnet';
const panel = ref<HTMLElement>();
const trigger = ref<HTMLButtonElement>();
const open = ref(false);
onClickOutside(panel, () => { open.value = false; });

function onFocusOut(event: FocusEvent) {
  if (event.relatedTarget instanceof Node && !panel.value?.contains(event.relatedTarget)) {
    open.value = false;
  }
}

function dismiss() {
  open.value = false;
  trigger.value?.focus();
}

const destination = computed(() =>
  networkSection(route.path, router.getRoutes(), chainStore.current?.features)
);
// An automatic IBC connection selection stays within the current section.
watch(() => destination.value.path, () => { open.value = false; });

function changeEndpoint(item: Endpoint) {
  open.value = false;
  chainStore.setRestEndpoint(item);
  if (chainStore.current) router.push(`/${chainStore.current.chainName}`);
}
</script>
<template>
  <div ref="panel" class="relative" @keydown.esc.stop="dismiss" @focusout="onFocusOut">
    <button ref="trigger" type="button" :aria-controls="open ? 'verona-networks' : undefined" :aria-expanded="open"
      :aria-label="t('networkPicker.name') + ', ' + network" class="network-choice"
      :class="{ testnet: isTestnet }" @click="open = !open">
      <img class="w-6 h-6 rounded-full" :src="isTestnet ? '/verona-gold.png' : '/verona.png'" alt="" />
      {{ network }}
      <Icon icon="mdi-chevron-down" class="text-lg" aria-hidden="true" />
    </button>
    <span v-if="!baseStore.connected" class="absolute -bottom-2 left-1 text-error md:!hidden text-[10px] font-semibold leading-none">
      {{ t('networkPicker.disconnected') }}
    </span>
    <div v-if="open" id="verona-networks" class="network-list bg-base-100 text-base-content rounded-xl shadow-lg border border-base-300">
      <div class="px-3 pt-1 pb-2 text-xs font-semibold uppercase tracking-wider text-base-content/70">{{ t('networkPicker.name') }}</div>
      <div class="flex items-center justify-between p-3 bg-base-200 rounded-lg">
        <div>
          <strong>{{ network }}</strong>
          <div class="text-sm text-base-content/75">{{ t(isTestnet ? 'networkPicker.test' : 'networkPicker.live') }}</div>
        </div>
        <Icon icon="mdi-check" class="text-xl" aria-hidden="true" />
      </div>
      <a :href="environment.otherNetworkUrl + destination.path" class="switch-link flex items-center justify-between rounded-lg p-3 hover:bg-base-200">
        <div>
          <strong>{{ t('networkPicker.switch', { name: other }) }}</strong>
          <div class="text-sm text-base-content/75">{{ t(destination.title) }} · {{ t(isTestnet ? 'networkPicker.live' : 'networkPicker.test') }}</div>
        </div>
        <Icon icon="mdi-arrow-right" class="text-xl" aria-hidden="true" />
      </a>
      <details class="border-t border-base-300 mt-1 px-3 text-sm">
        <summary class="cursor-pointer py-3 font-semibold">{{ t('networkPicker.details') }}</summary>
        <dl class="mb-2">
          <dt>{{ t('networkPicker.chain') }}</dt>
          <dd>{{ baseStore.latest.block?.header.chain_id || '—' }}</dd>
          <dt>{{ t('networkPicker.height') }}</dt>
          <dd>{{ baseStore.connected ? baseStore.latest.block?.header.height : '—' }}</dd>
        </dl>
        <div class="text-base-content/70">{{ t('networkPicker.endpoint') }}</div>
        <button v-for="item in chainStore.current?.endpoints?.rest" :key="item.address" type="button"
          class="block py-2 text-left break-all w-full" :aria-pressed="item.address === chainStore.endpoint?.address"
          @click="changeEndpoint(item)">
          <span class="flex items-center gap-2">{{ item.provider }}
            <Icon v-if="item.address === chainStore.endpoint?.address" icon="mdi-check" aria-hidden="true" />
          </span>
          <span class="text-xs">{{ item.address }}</span>
        </button>
      </details>
    </div>
  </div>
  <div class="ml-4 min-w-0 hidden md:!block">
    <div class="truncate text-base font-semibold">{{ pageTitle }}</div>
    <div v-if="!baseStore.connected" class="text-xs text-error">{{ chainStore.connErr || t('networkPicker.disconnected') }}</div>
  </div>
</template>
<style scoped>
.network-choice {
  display: flex;
  align-items: center;
  gap: .45rem;
  color: #192550;
  font-size: .9rem;
  font-weight: 600;
  padding: .45rem .6rem;
  min-height: 44px;
  border-radius: .7rem;
  background: #e8f5fc;
  border: 1px solid #b5deef;
}
.network-choice.testnet { background: #fff1d4; border-color: #debc70; color: #604016; }
.network-list {
  position: absolute;
  top: calc(100% + .65rem);
  left: 0;
  z-index: 20;
  padding: .625rem;
  width: min(20rem, calc(100vw - 2rem));
  max-height: calc(100dvh - 6rem);
  overflow: auto;
}
.network-list a.switch-link:hover { color: hsl(var(--bc)) !important; }
.network-list dl { display: grid; grid-template-columns: auto 1fr; gap: .25rem; }
.network-list dd { text-align: right; }
:is(a,button,summary):focus-visible { outline: 2px solid currentColor; outline-offset: 2px; }
@media (max-width: 520px) {
  .network-list { position: fixed; left: 1rem; top: 5rem; }
}
@media (max-width: 375px) {
  .network-choice img { display: none; }
}
</style>
