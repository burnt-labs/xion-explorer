<script setup lang="ts">
import { computed, ref } from 'vue';
import BigNumber from 'bignumber.js';
import { useBlockchain, useFormatter, useStakingStore } from '@/stores';
import type { Coin, Delegation, DelegatorRewards, UnbondingResponses } from '@/types';

const props = defineProps<{
  balances: Coin[];
  delegations: Delegation[];
  rewards: DelegatorRewards;
  unbonding: UnbondingResponses[];
}>();
const chain = useBlockchain();
const staking = useStakingStore();
const format = useFormatter();
const byShare = ref(false);
const labels = ['available_amount', 'staked_amount', 'rewards', 'unbonding_amount'];
const unknownIcon = '/unknown.png';
const failedIcons = ref(new Set<string>());
const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });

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
    const price = asset && format.priceInfo(denom)?.usd;
    const dollars = typeof price === 'number' && Number.isFinite(price) ? total.times(price) : null;
    const parts = values.map((value, index) => ({
      label: labels[index], amount: quantity(value), share: percentage(value, total),
      visible: denom === bond || !value.isZero(),
    })).filter(part => part.visible);
    return { denom, symbol, logo, dollars, parts, amount: quantity(total), full: total.toFixed(), native: denom === bond };
  }).sort((a, b) => Number(b.native) - Number(a.native) || a.denom.localeCompare(b.denom));
});
const totalUsd = computed(() => {
  if (!holdings.value.length || holdings.value.some(row => row.dollars === null)) return null;
  return holdings.value.reduce((total, row) => total.plus(row.dollars!), new BigNumber(0));
});
</script>

<template>
  <div class="asset-balances">
    <div class="mb-2 flex flex-wrap items-center justify-between gap-2">
      <div class="flex rounded-lg bg-base-200 p-1 text-sm" role="group" :aria-label="$t('account.assets')">
        <button v-for="option in [false, true]" :key="String(option)" type="button"
          :aria-pressed="byShare === option" class="rounded-md px-3 py-2"
          :class="{ 'bg-base-100 font-semibold shadow-sm': byShare === option }"
          @click="byShare = option">{{ $t(option ? 'account.asset_share' : 'account.asset_quantity') }}</button>
      </div>
      <span v-if="totalUsd" class="text-sm text-base-content/70">{{ $t('account.total_value') }} · {{ usd.format(totalUsd.toNumber()) }}</span>
    </div>
    <p v-if="!holdings.length" class="py-4 text-sm">{{ $t('account.empty_assets') }}</p>
    <article v-for="row in holdings" :key="row.denom" :data-denom="row.denom" class="border-t border-base-300 py-3">
      <div class="flex items-center gap-3">
        <img width="36" height="36" class="h-9 w-9 shrink-0 rounded-full bg-white object-contain"
          alt="" referrerpolicy="no-referrer" :src="row.logo && !failedIcons.has(row.logo) ? row.logo : unknownIcon"
          @error="row.logo && failedIcons.add(row.logo)" />
        <div class="min-w-0 flex-1">
          <div class="break-words text-lg font-semibold tabular-nums leading-tight" :title="row.full + ' ' + row.denom">
            {{ row.amount }} {{ row.symbol }}
          </div>
          <div v-if="!row.symbol" class="break-all text-xs text-base-content/70">{{ row.denom }}</div>
          <div v-if="row.parts.length === 1" class="text-xs text-base-content/70">{{ $t('account.' + row.parts[0].label) }} · {{ row.parts[0].share }}</div>
        </div>
        <span class="text-sm tabular-nums text-base-content/70" :title="row.dollars === null ? $t('account.unpriced') : undefined">
          {{ row.dollars === null ? '—' : usd.format(row.dollars.toNumber()) }}
        </span>
      </div>
      <dl v-if="row.parts.length > 1" class="mt-3 grid items-baseline gap-x-3 gap-y-2 text-sm tabular-nums sm:ml-12"
        :class="byShare ? 'shares' : 'amounts'">
        <template v-for="part in row.parts" :key="part.label">
          <dt class="break-words text-base-content/75">{{ $t('account.' + part.label) }}</dt>
          <dd class="text-right font-semibold">{{ byShare ? part.share : part.amount }}</dd>
          <dd class="text-right text-xs text-base-content/70">{{ byShare ? part.amount : part.share }}</dd>
        </template>
      </dl>
    </article>
  </div>
</template>

<style scoped>
.asset-balances dl { grid-template-columns: minmax(0, 1fr) minmax(0, 1fr) minmax(4.25rem, auto); }
.asset-balances dl.shares { grid-template-columns: minmax(0, 1fr) 4.5rem minmax(0, 1fr); }
.asset-balances dd { overflow-wrap: anywhere; }
.asset-balances button:focus-visible { outline: 2px solid currentColor; outline-offset: 2px; }
</style>
