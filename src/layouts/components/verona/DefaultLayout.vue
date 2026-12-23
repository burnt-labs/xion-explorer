<script lang="ts" setup>
import { Icon } from '@iconify/vue';
import { computed, nextTick, ref, watch } from 'vue';
import { useMediaQuery } from '@vueuse/core';
import { useRouter } from 'vue-router';

// Components
import NavbarThemeSwitcher from '@/layouts/components/NavbarThemeSwitcher.vue';
import NavbarSearch from '@/layouts/components/NavbarSearch.vue';
import ChainProfile from './ChainProfile.vue';

import { useDashboard, useBaseStore, useBlockchain, useWalletStore } from '@/stores';
// Imported so Vite fingerprints it; a literal "/src/assets/..." src 404s in a build.
import veronaLogo from '@/assets/images/verona-logo-full.svg';

import NavBarI18n from '@/layouts/components/NavBarI18n.vue';
import NavBarWallet from './NavBarWallet.vue';
import type { NavLink } from '@/layouts/types';
import dayjs from 'dayjs';

const dashboard = useDashboard();
dashboard.initial();
const blockchain = useBlockchain();
const walletStore = useWalletStore();
const router = useRouter();
blockchain.randomSetupEndpoint();
const baseStore = useBaseStore();

const current = ref(''); // the current chain
const temp = ref('');
blockchain.$subscribe((m, s) => {
  if (current.value === s.chainName && temp.value != s.endpoint.address) {
    temp.value = s.endpoint.address;
    blockchain.initial();
  }
  if (current.value != s.chainName) {
    current.value = s.chainName;
    blockchain.randomSetupEndpoint();
  }
});

// The chain accent (Sky/Gold) is too light for text on Linen, so the network
// reads as a tinted chip: accent-tinted background, ink text on light, accent
// text on dark - mirroring app.burnt.com's ACTIVE badge.
function accentTint(hex?: string, alpha = 0.16) {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex?.trim() || '');
  if (!m) return 'hsl(var(--b2))';
  const h = m[1].length === 3 ? m[1].split('').map((c) => c + c).join('') : m[1];
  const n = parseInt(h, 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

const sidebarShow = ref(false);
const menuButton = ref<HTMLButtonElement>();
const closeButton = ref<HTMLButtonElement>();
const desktop = useMediaQuery('(min-width: 1280px)');
watch(desktop, () => { sidebarShow.value = false; });
function showMenu(show: boolean) {
  sidebarShow.value = show;
  nextTick(() => (show ? closeButton : menuButton).value?.focus());
}
const showAdvancedStats = computed(() => {
  const route = router.currentRoute.value;
  return route.matched.some((record) =>
    String(record.meta.i18n || '') === 'parameters'
  );
});

// Use the same feature-filtered routes as the explorer. Only the grouping
// and labels change here, so other layouts keep their existing menu.
type MenuLink = NavLink & { module?: string; action?: 'account' };
const navigation = computed(() => {
  const manage = new Set(['account', 'staking', 'governance']);
  const groups = blockchain.computedChainMenu.flatMap(item =>
    'children' in item ? item.children : []
  );
  const links = groups.flatMap(item =>
    'children' in item ? item.children : [item]
  ).filter((item): item is MenuLink => !('children' in item)).map(item => ({
    title: item.action ? 'account.acc' : item.module === 'staking' ? 'module.staking_link' : item.title,
    module: item.action || item.module || item.title,
    to: item.to,
  }));
  return [
    { title: 'module.manage', links: links.filter(item => manage.has(item.module)) },
    { title: 'module.explore', links: links.filter(item => !manage.has(item.module)) },
  ].filter(section => section.links.length);
});

const icons: Record<string, string> = {
  account: 'mdi-wallet-outline',
  staking: 'mdi-layers-triple-outline',
  governance: 'mdi-vote-outline',
  blocks: 'mdi-cube-outline',
  tx: 'mdi-swap-horizontal',
  supply: 'mdi-chart-donut',
  ibc: 'mdi-lan-connect',
  cosmwasm: 'mdi-file-document-outline',
  parameters: 'mdi-tune-variant',
};

function selected(path: string) {
  const currentPath = router.currentRoute.value.path;
  return currentPath === path || currentPath.startsWith(path + '/');
}
const viewingAccount = computed(() => {
  const home = '/' + blockchain.chainName;
  return router.currentRoute.value.path === home ||
    router.currentRoute.value.path === home + '/account/' + walletStore.currentAddress;
});

const blocktime = computed(() => {
  return dayjs(baseStore.latest?.block?.header?.time);
});

const behind = computed(() => {
  const current = dayjs().subtract(10, 'minute');
  return blocktime.value.isBefore(current);
});

async function openAccount() {
  sidebarShow.value = false;
  await nextTick();
  if (walletStore.currentAddress) {
    router.push({ path: `/${blockchain.chainName}/account/${walletStore.currentAddress}` });
  } else {
    document.getElementById('VeronaConnectWallet')?.click();
  }
}

const transactionDialogIds = new Set([
  'delegate',
  'deposit',
  'redelegate',
  'send',
  'transfer',
  'unbond',
  'vote',
  'withdraw',
  'withdraw_commission',
  'wasm_clear_admin',
  'wasm_execute_contract',
  'wasm_instantiate_contract',
  'wasm_migrate_contract',
  'wasm_store_code',
  'wasm_update_admin',
]);

function redirectDisconnectedTransaction(event: MouseEvent) {
  if (walletStore.currentAddress) return;
  const trigger = (event.target as HTMLElement | null)?.closest<HTMLLabelElement>('label[for]');
  if (!trigger || !transactionDialogIds.has(trigger.htmlFor)) return;
  event.preventDefault();
  event.stopPropagation();
  document.querySelector<HTMLLabelElement>('label[for="VeronaConnectWallet"]')?.click();
}

dayjs();
</script>

<template>
  <div class="bg-base-200 dark:bg-base-300">
    <div v-if="sidebarShow" class="fixed inset-0 z-40 bg-black/40 xl:!hidden" aria-hidden="true" @click="showMenu(false)" />
    <!-- sidebar -->
    <div
      id="verona-menu" @keydown.esc="sidebarShow && showMenu(false)"
      class="verona-sidebar w-64 fixed z-50 left-0 top-0 bottom-0 flex flex-col bg-base-100 border-r border-gray-100 dark:border-gray-700"
      :class="{ flex: sidebarShow, 'hidden xl:!flex': !sidebarShow }"
    >
      <div class="flex justify-between mt-1 pl-4 py-4 mb-1">
        <RouterLink to="/" @click="sidebarShow = false" class="flex flex-col items-start gap-[3px]">
          <img class="h-6 w-auto max-w-[150px] object-contain invert dark:invert-0" :src="veronaLogo" alt="Verona" />
          <!-- network reads as an eyebrow under the wordmark rather than crowding it -->
          <span
            class="xl:!hidden font-hedvig-sans text-[10px] uppercase tracking-[0.18em] leading-none rounded px-[6px] py-[3px] text-base-content dark:text-[color:var(--net-accent)]"
            :style="`--net-accent: ${blockchain.current?.themeColor}; background-color: ${accentTint(blockchain.current?.themeColor)}`"
          >
            {{ blockchain.current?.networkType || 'mainnet' }}
          </span>
        </RouterLink>
        <button ref="closeButton" type="button" class="drawer-control xl:!hidden"
          :aria-label="$t('module.close_menu')" @click="showMenu(false)">
          <Icon icon="mdi-close" class="text-2xl" />
        </button>
      </div>
      <nav class="flex-1 overflow-auto px-3 pb-4" :aria-label="$t('module.menu')">
        <section v-for="section in navigation" :key="section.title" class="nav-section">
          <h2 class="mb-2 px-3 text-xs uppercase tracking-widest font-semibold text-base-content/70">
            {{ $t(section.title) }}
          </h2>
          <template v-for="link in section.links" :key="link.module">
            <RouterLink v-if="link.to" class="nav-item" :to="link.to"
              :aria-current="selected(link.to.path) ? 'page' : undefined" @click="sidebarShow = false">
              <Icon :icon="icons[link.module]" aria-hidden="true" />
              {{ $t(link.title) }}
            </RouterLink>
            <button v-else type="button" class="nav-item" :aria-current="viewingAccount ? 'page' : undefined" @click="openAccount">
              <Icon :icon="icons.account" aria-hidden="true" />
              {{ $t(link.title) }}
            </button>
          </template>
        </section>
      </nav>
    </div>
    <div class="xl:!ml-64 px-3 pt-4" :inert="sidebarShow || undefined">
      <!-- header -->
      <div
        class="flex items-center py-3 bg-base-100 mb-4 rounded px-4 sticky top-0 z-10"
      >
        <button ref="menuButton" type="button" :aria-label="$t('module.menu')" aria-controls="verona-menu"
          :aria-expanded="sidebarShow" class="drawer-control -ml-3 mr-1 xl:!hidden" @click="showMenu(true)">
          <Icon icon="mdi-menu" class="text-2xl" />
        </button>

        <ChainProfile />

        <div class="flex-1 w-0"></div>

        <!-- <NavSearchBar />-->
        <NavBarI18n class="hidden md:!inline-block" />
        <NavbarThemeSwitcher class="!inline-block" />
        <NavbarSearch class="!inline-block" />
        <NavBarWallet />
      </div>

      <!-- 👉 Pages -->
      <div style="min-height: calc(100vh - 180px)" @click.capture="redirectDisconnectedTransaction">
        <div v-if="behind" class="alert alert-error mb-4">
          <div class="flex gap-2">
            <svg
              xmlns="http://www.w3.org/2000/svg"
              fill="none"
              viewBox="0 0 24 24"
              class="stroke-current flex-shrink-0 w-6 h-6"
            >
              <path
                stroke-linecap="round"
                stroke-linejoin="round"
                stroke-width="2"
                d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
              ></path>
            </svg>
            <span
              >{{ $t('pages.out_of_sync') }} {{ blocktime.format() }} ({{
                blocktime.fromNow()
              }})</span
            >
          </div>
        </div>
        <RouterView v-slot="{ Component }">
          <Transition mode="out-in">
            <div class="verona-page" :class="{ 'verona-advanced-page': showAdvancedStats }">
              <Component :is="Component" :key="$route.meta.remountOnPathChange ? $route.path : undefined" />
            </div>
          </Transition>
        </RouterView>
      </div>
    </div>
  </div>
</template>

<style scoped>
.drawer-control { width: 44px; height: 44px; display: grid; place-items: center; flex-shrink: 0; }
.nav-section h2 { font-family: inherit; letter-spacing: .12em; }
.nav-section + .nav-section { margin-top: 1.25rem; padding-top: 1.25rem; border-top: 1px solid hsl(var(--b3)); }
.nav-item {
  display: flex;
  align-items: center;
  gap: .8rem;
  width: 100%;
  min-height: 44px;
  padding: .6rem .75rem;
  border-radius: .6rem;
  color: hsl(var(--bc));
  font-size: .96rem;
  text-align: left;
}
.nav-item svg { font-size: 1.25rem; flex-shrink: 0; }
.nav-item:hover { background: var(--bg-active); }
.verona-sidebar a.nav-item:hover { color: hsl(var(--bc)) !important; }
.nav-item[aria-current] { color: #192550; background: #e5f4fc; font-weight: 600; }
html[data-theme='dark'] .nav-item[aria-current] { background: #1d3937; color: #bce9ff; }
.drawer-control:focus-visible, .nav-item:focus-visible { outline: 2px solid currentColor; outline-offset: 1px; }

.verona-advanced-page :deep(.tabs) {
  margin-bottom: 1rem;
  background: transparent;
}

.verona-advanced-page :deep(.tabs .tab) {
  min-height: 2.5rem;
  height: 2.5rem;
  padding-inline: 1rem;
  text-transform: capitalize !important;
}

.verona-advanced-page :deep(.tabs .tab-active) {
  border-radius: 0.75rem;
}

.verona-advanced-page :deep(.input),
.verona-advanced-page :deep(.select) {
  min-height: 2.5rem;
  height: 2.5rem;
}

.verona-page :deep(table) {
  width: 100%;
  border-radius: 0.5rem;
  overflow: hidden;
  background: hsl(var(--b1));
}

.verona-page :deep(table thead th),
.verona-page :deep(table thead td) {
  background-color: #f1ece3;
}

html[data-theme='dark'] .verona-page :deep(table thead th),
html[data-theme='dark'] .verona-page :deep(table thead td) {
  background-color: #101a14;
}

.verona-page :deep(table th),
.verona-page :deep(table thead td) {
  color: hsl(var(--bc) / 0.65);
  font-size: 0.75rem;
  font-weight: 600;
  text-transform: uppercase;
}

.verona-page :deep(table :where(th, td)) {
  padding: 0.75rem;
}

.verona-page :deep(table tbody td) {
  background-color: hsl(var(--b1));
}

.verona-page :deep(table tbody tr:hover td) {
  background-color: var(--bg-active);
}

.verona-page :deep(.overflow-x-auto:has(> table)),
.verona-page :deep(.overflow-auto:has(> table)),
.verona-page :deep(.overflow-hidden:has(> table)) {
  border-radius: 0.5rem;
  background: hsl(var(--b1));
  overflow: hidden;
  box-shadow: 0 1px 3px rgb(0 0 0 / 0.1);
}
</style>
