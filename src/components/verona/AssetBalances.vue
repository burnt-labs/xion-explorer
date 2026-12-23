<script setup lang="ts">
import { computed, ref, onMounted, onUnmounted } from 'vue';
import BigNumber from 'bignumber.js';
import { useBlockchain, useDashboard, useStakingStore } from '@/stores';
import { freshQuote } from '@/libs/verona-prices';
import type { Coin, Delegation, DelegatorRewards, UnbondingResponses } from '@/types';

const props = defineProps<{
  balances: Coin[];
  delegations: Delegation[];
  rewards: DelegatorRewards;
  unbonding: UnbondingResponses[];
}>();
const chain = useBlockchain();
const staking = useStakingStore();
const dashboard = useDashboard();
const now = ref(Date.now());
let timer: number;
function refresh() {
  now.value = Date.now();
  if (!document.hidden && dashboard.priceStatus !== 'testnet') dashboard.loadingPrices();
}
onMounted(() => {
  refresh();
  timer = window.setInterval(refresh, 15_000);
  document.addEventListener('visibilitychange', refresh);
});
onUnmounted(() => {
  window.clearInterval(timer);
  document.removeEventListener('visibilitychange', refresh);
});
const byShare = ref(false);
const labels = ['available_amount', 'staked_amount', 'rewards', 'unbonding_amount'];
const unknownIcon = '/unknown.png';
const failedIcons = ref(new Set<string>());
function dollars(value: BigNumber) {
  return value.lt('0.01') ? '<$0.01' : '$' + value.toFormat(2);
}
function unitPrice(price: number) {
  if (price < 0.000001) return '<$0.000001';
  return '$' + new BigNumber(price).decimalPlaces(6).toFormat();
}

function quantity(amount: BigNumber) {
  if (amount.isPositive() && !amount.isZero() && amount.lt('0.000001')) return '<0.000001';
  return amount.decimalPlaces(6, BigNumber.ROUND_DOWN).toFormat();
}
function percentage(amount: BigNumber, total: BigNumber) {
  if (amount.isZero()) return '0%';
  const share = amount.times(100).div(total);
  return share.lt(0.01) ? '<0.01%' : share.decimalPlaces(2).toFixed() + '%';
}
const holdings = computed(() => {
  const amounts = new Map<string, BigNumber[]>();
  const bond = staking.params.bond_denom;
  function add(coin: Coin, category: number) {
    if (!coin.denom) return;
    const raw = new BigNumber(coin.amount);
    if (!raw.isFinite() || raw.lte(0)) return;
    const row = amounts.get(coin.denom) ?? labels.map(() => new BigNumber(0));
    row[category] = row[category].plus(raw);
    amounts.set(coin.denom, row);
  }
  props.balances.forEach(coin => add(coin, 0));
  props.delegations.forEach(entry => add(entry.balance, 1));
  props.rewards.total?.forEach(coin => add(coin, 2));
  props.unbonding.forEach(group => group.entries.forEach(entry => add({ denom: bond, amount: entry.balance }, 3)));

  return Array.from(amounts, ([denom, raw]) => {
    // Symbols repeat across routes. Only an unambiguous base denom identifies a token.
    const matches = chain.current?.assets.filter(asset => asset.base === denom);
    const asset = matches?.length === 1 ? matches[0] : undefined;
    const symbol = asset?.symbol;
    const logo = asset?.logo_URIs?.svg || asset?.logo_URIs?.png;
    const exponent = asset ? Math.max(...asset.denom_units.map(unit => Number(unit.exponent))) : 0;
    const values = raw.map(value => value.shiftedBy(-exponent));
    const total = values.reduce((sum, value) => sum.plus(value));
    const candidate = asset?.coingecko_id ? dashboard.prices[asset.coingecko_id] : undefined;
    const quote = freshQuote(candidate, now.value) ? candidate : undefined;
    const value = quote ? total.times(quote.usd) : null;
    const parts = values.map((value, index) => ({
      label: labels[index], amount: quantity(value), share: percentage(value, total),
      visible: !value.isZero(),
    })).filter(part => part.visible);
    return { denom, symbol, logo, quote, reference: asset?.price_reference, value, parts, amount: quantity(total), full: total.toFixed(), native: denom === bond };
  }).sort((a, b) => Number(b.native) - Number(a.native) || Number(Boolean(b.quote)) - Number(Boolean(a.quote)) || a.denom.localeCompare(b.denom));
});
const split = computed(() => holdings.value.some(row => row.parts.length > 1));
const priced = computed(() => holdings.value.flatMap(row =>
  row.quote && row.value ? [{ quote: row.quote, value: row.value }] : []
));
const subtotal = computed(() => priced.value.reduce((sum, row) => sum.plus(row.value), new BigNumber(0)));
const asOf = computed(() => {
  const oldest = Math.min(...priced.value.map(row => row.quote.last_updated_at));
  return new Date(oldest * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
});
</script>

<template>
  <div class="asset-balances">
    <p v-if="!holdings.length" class="py-4 text-sm">{{ $t('account.empty_assets') }}</p>
    <template v-else>
      <div class="row header bg-base-200 text-base-content/80" :class="{ quoted: priced.length }">
        <div v-if="split" class="flex gap-1" role="group" :aria-label="$t('account.token_balance')">
          <button v-for="option in [false, true]" :key="String(option)" type="button"
            :aria-pressed="byShare === option" class="rounded-md px-3 py-2"
            :class="{ 'bg-base-100 font-semibold shadow-sm': byShare === option }"
            @click="byShare = option">{{ $t(option ? 'account.asset_share' : 'account.asset_quantity') }}</button>
        </div>
        <span v-else class="px-2 py-2">{{ $t('account.token_balance') }}</span>
        <template v-if="priced.length">
          <span class="unit">{{ $t('account.unit_price') }}</span>
          <span class="value">{{ $t('account.usd_value') }}</span>
        </template>
      </div>
      <article v-for="row in holdings" :key="row.denom" :data-denom="row.denom" class="border-b border-base-300">
        <div class="row" :class="{ quoted: priced.length }">
          <div class="flex min-w-0 items-center gap-3">
            <img width="36" height="36" class="h-9 w-9 shrink-0 rounded-full bg-white object-contain"
              alt="" referrerpolicy="no-referrer" :src="row.logo && !failedIcons.has(row.logo) ? row.logo : unknownIcon"
              @error="row.logo && failedIcons.add(row.logo)" />
            <div class="min-w-0">
              <div class="balance font-semibold" :title="row.full + ' ' + row.denom">
                {{ row.amount }} <span>{{ row.symbol }}</span>
              </div>
              <div v-if="row.quote && row.reference" class="text-xs text-base-content/75">
                {{ $t('account.price_reference', {symbol: row.reference}) }}
              </div>
              <div v-if="!row.symbol" class="break-all text-xs text-base-content/75">{{ row.denom }}</div>
              <div v-if="row.parts.length === 1" class="text-xs text-base-content/75">{{ $t('account.' + row.parts[0].label) }}</div>
            </div>
          </div>
          <template v-if="priced.length">
            <span class="unit text-sm text-base-content/75">{{ row.quote ? unitPrice(row.quote.usd) : '' }}</span>
            <div v-if="row.value && row.quote" class="value font-medium">
              {{ dollars(row.value) }}
              <div class="each text-xs text-base-content/75">{{ $t('account.price_each', {price: unitPrice(row.quote.usd)}) }}</div>
            </div>
            <span v-else class="value text-xs text-base-content/75">{{ $t('account.no_quote') }}</span>
          </template>
        </div>
        <dl v-if="row.parts.length > 1" class="parts">
          <div v-for="part in row.parts" :key="part.label">
            <dt class="text-base-content/75">{{ $t('account.' + part.label) }}</dt>
            <dd class="font-medium">{{ byShare ? part.share : part.amount }}</dd>
          </div>
        </dl>
      </article>
      <div role="status" class="pt-3">
        <template v-if="priced.length">
          <div class="flex items-baseline justify-between gap-2 text-sm">
            <span>{{ priced.length === holdings.length ? $t('account.total_value') :
              $t('account.priced_subtotal', {count: priced.length, total: holdings.length}) }}</span>
            <strong class="value text-base">{{ dollars(subtotal) }}</strong>
          </div>
          <div class="mt-1 text-xs text-base-content/70">
            {{ $t('account.quotes_at', {time: asOf}) }} · <a href="https://www.coingecko.com/" target="_blank" rel="noopener noreferrer" class="underline underline-offset-2">CoinGecko</a>
          </div>
        </template>
        <p v-else-if="dashboard.priceStatus === 'testnet'" class="text-sm text-base-content/75">{{ $t('account.test_tokens') }}</p>
        <p v-else-if="dashboard.priceStatus === 'loading'" class="text-sm">{{ $t('account.loading_prices') }}</p>
        <div v-else class="flex flex-wrap items-center justify-between gap-2 text-sm">
          <span>{{ $t('account.prices_unavailable') }}</span>
          <button v-if="dashboard.priceStatus === 'unavailable'" type="button" class="btn btn-sm"
            @click="dashboard.loadingPrices(true)">{{ $t('account.retry') }}</button>
        </div>
      </div>
    </template>
  </div>
</template>

<style scoped>
.asset-balances { font-variant-numeric: tabular-nums; container-type: inline-size; }
.row { display: grid; align-items: center; gap: .75rem; padding: .95rem .75rem; }
.row.quoted { grid-template-columns: minmax(0, 1fr) 21% 23%; }
.header { padding: .25rem .75rem .25rem .25rem; border-radius: .5rem; font-size: .8125rem; }
.balance { font-size: 1.125rem; line-height: 1.4; }
.balance span { font-size: .875rem; letter-spacing: .01em; }
.unit, .value { text-align: right; min-width: 0; }
.each { display: none; }
.parts { display: flex; gap: 1.5rem; padding: 0 .75rem 1rem 3.75rem; font-size: .875rem; }
.parts div { min-width: 0; }
.parts div + div { border-left: 1px solid hsl(var(--b3)); padding-left: 1.5rem; }
.parts dt { font-size: .8125rem; }
.balance, .parts, .value, .unit { overflow-wrap: anywhere; }
button:focus-visible { outline: 2px solid currentColor; outline-offset: 2px; }
@container (max-width: 36rem) {
  .row { gap: .5rem; padding: .85rem 0; }
  .row.quoted { grid-template-columns: minmax(0, 1fr) 33%; }
  .header { padding: .25rem .5rem .25rem .25rem; font-size: .75rem; }
  .header button { padding-inline: .5rem; }
  .unit { display: none; }
  .each { display: block; }
  .balance { font-size: 1rem; }
  .parts { display: grid; gap: .375rem; padding: 0 0 .875rem 3rem; }
  .parts div { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: .375rem; align-items: baseline; }
  .parts div + div { border: none; padding: 0; }
  .parts dd { text-align: right; }
}
</style>
