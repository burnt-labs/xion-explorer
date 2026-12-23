<script lang="ts" setup>
import { computed, ref, watch } from 'vue';
import { CosmosRestClient } from '@/libs/client';
import { accountPages } from '@/libs/verona-account-pages';
import { freshQuote } from '@/libs/verona-prices';
import { usePriceClock } from '@/composables/usePriceClock';
import {
  useBaseStore,
  useBlockchain,
  useCoingecko,
  useFormatter,
  useStorageStore,
} from '@/stores';
import type { AccountEntry } from './utils';
import type { Coin } from '@/types';
import DonutChart from '@/components/charts/DonutChart.vue';
import ApexCharts from 'vue3-apexcharts';
import { getMarketPriceChartConfig } from '@/components/charts/apexChartConfig';

const format = useFormatter();
const storage = useStorageStore().currentStorage;
const conf: Record<string, AccountEntry[]> = JSON.parse(
  storage.getItem('imported-addresses') ||
    localStorage.getItem('imported-addresses') ||
    '{}'
);
const chainStore = useBlockchain();
const { dashboard, now } = usePriceClock();
const market = useCoingecko();
const baseStore = useBaseStore();
const currency = ref(
  localStorage.getItem('currency') === 'cny' ? 'cny' : 'usd'
);
const currencySign = computed(() => (currency.value === 'cny' ? '¥' : '$'));
const holdings = ref<Coin[]>([]);
const loading = ref(true);
const failed = ref(false);

async function loadAccounts() {
  loading.value = true;
  failed.value = false;
  try {
    const accounts = Object.values(conf)
      .flat()
      .filter((x) => x?.address && x.endpoint);
    const balances = await Promise.all(
      accounts.map(async (x) => {
        const endpoint = chainStore.randomEndpoint(x.chainName);
        const client = CosmosRestClient.newDefault(
          endpoint?.address || x.endpoint!
        );
        const [bank, staked] = await Promise.all([
          accountPages(
            (key) => client.getBankBalances(x.address, key),
            (page) => page.balances
          ),
          accountPages(
            (key) => client.getStakingDelegations(x.address, key),
            (page) => page.delegation_responses
          ),
        ]);
        return bank.concat(staked.map((d) => d.balance));
      })
    );
    holdings.value = balances.flat();
  } catch {
    failed.value = true;
  } finally {
    loading.value = false;
  }
}
loadAccounts();

const quantities = computed(() => {
  const totals = new Map<string, number>();
  for (const { denom, amount } of holdings.value) {
    if (Number(amount) > 0)
      totals.set(denom, (totals.get(denom) || 0) + Number(amount));
  }
  return totals;
});
const priced = computed(() => {
  const assets = chainStore.current?.assets || [];
  return [...quantities.value.entries()]
    .flatMap(([denom, amount]) => {
      const matches = assets.filter((a) => a.base === denom);
      const asset = matches.length === 1 ? matches[0] : undefined;
      const id = asset?.coingecko_id;
      if (!asset || !id) return [];
      const quote = dashboard.prices[id];
      const price = quote?.[currency.value];
      const change = quote?.[currency.value + '_24h_change'];
      if (
        !freshQuote(quote, now.value) ||
        !Number.isFinite(price) ||
        price <= 0
      )
        return [];
      const qty =
        amount /
        10 ** Math.max(...asset.denom_units.map((u) => Number(u.exponent)));
      const value = price * qty;
      return [
        {
          denom,
          id,
          qty,
          value,
          symbol: asset.symbol,
          reference: asset.price_reference,
          logo: asset.logo_URIs?.svg || asset.logo_URIs?.png,
          change:
            Number.isFinite(change) && change > -100
              ? (value * change) / (100 + change)
              : null,
        },
      ];
    })
    .sort((a, b) => b.value - a.value);
});
const totalValue = computed(() =>
  priced.value.reduce((sum, row) => sum + row.value, 0)
);
const totalChangeIn24 = computed(() =>
  priced.value.some((row) => row.change === null)
    ? null
    : priced.value.reduce((sum, row) => sum + row.change!, 0)
);

// Spot quotes carry no historical series. Use the proxy's USD chart route
// and only combine days for which every priced asset has an observation.
const history = ref<Record<string, Record<string, number>>>({});
const chartIds = computed(() =>
  currency.value === 'usd'
    ? [...new Set(priced.value.map((row) => row.id))].sort().join(',')
    : ''
);
watch(
  chartIds,
  async (ids, _, onCleanup) => {
    history.value = {};
    if (!ids) return;
    let active = true;
    onCleanup(() => {
      active = false;
    });
    try {
      const series = await Promise.all(
        ids.split(',').map(async (id) => {
          const { prices } = await market.getMarketChart(7, id);
          const days: Record<string, number> = {};
          for (const [timestamp, price] of prices) {
            if (Number.isFinite(price) && price > 0)
              days[new Date(timestamp).toISOString().slice(0, 10)] = price;
          }
          return [id, days] as const;
        })
      );
      if (active) history.value = Object.fromEntries(series);
    } catch (error) {
      console.warn('Portfolio history unavailable', error);
    }
  },
  { immediate: true }
);
const dates = computed(() =>
  Object.keys(history.value[priced.value[0]?.id] || {})
    .filter((day) => priced.value.every((row) => history.value[row.id]?.[day]))
    .sort()
);
const chartConfig = computed(() =>
  getMarketPriceChartConfig(baseStore.theme, dates.value)
);
const changeData = computed(() => [
  {
    name: 'USD',
    data: dates.value.map((day) =>
      priced.value.reduce(
        (sum, row) => sum + row.qty * history.value[row.id][day],
        0
      )
    ),
  },
]);
</script>
<template>
  <div class="overflow-x-auto w-full rounded-md">
    <div class="flex flex-wrap justify-between bg-base-100 p-5">
      <div class="min-w-0">
        <h2
          class="text-2xl font-bold leading-7 sm:!truncate sm:!text-3xl sm:!tracking-tight"
        >
          Portfolio
        </h2>
        <div>
          <div class="flex items-center text-sm">
            Currency:
            <select
              v-model="currency"
              @change="market.setSecondaryCurrency(currency)"
              class="ml-1 uppercase"
            >
              <option>usd</option>
              <option>cny</option>
            </select>
          </div>
        </div>
      </div>
      <div v-if="priced.length" class="text-right">
        <div>
          {{
            priced.length === quantities.size
              ? $t('account.total_value')
              : $t('account.priced_subtotal', {
                  count: priced.length,
                  total: quantities.size,
                })
          }}
        </div>
        <div class="text-success font-bold">
          {{ currencySign }} {{ format.formatNumber(totalValue, '0,0.[00]') }}
        </div>
        <div
          v-if="totalChangeIn24 !== null"
          class="text-xs"
          :class="{
            'text-success': totalChangeIn24 > 0,
            'text-error': totalChangeIn24 < 0,
          }"
        >
          {{ format.formatNumber(totalChangeIn24, '+0,0.[00]') }}
        </div>
      </div>
    </div>
    <div class="bg-base-100">
      <p v-if="loading" role="status" class="p-4">
        {{ $t('account.loading_balances') }}
      </p>
      <p v-else-if="failed" role="alert" class="p-4">
        {{ $t('account.balance_error') }}
        <button type="button" class="btn btn-sm" @click="loadAccounts">
          {{ $t('account.retry') }}
        </button>
      </p>
      <p v-else-if="!quantities.size" class="p-4">
        {{ $t('account.empty_assets') }}
      </p>
      <p v-else-if="dashboard.priceStatus === 'testnet'" class="p-4">
        {{ $t('account.test_tokens') }}
      </p>
      <p v-else-if="!priced.length" class="p-4">
        {{
          $t(
            dashboard.priceStatus === 'loading'
              ? 'account.loading_prices'
              : 'account.prices_unavailable'
          )
        }}
      </p>
      <div v-else class="grid grid-cols-1 md:grid-cols-3">
        <div>
          <DonutChart
            height="280"
            :series="priced.map((row) => row.value)"
            :labels="priced.map((row) => row.symbol)"
          />
        </div>
        <div v-if="dates.length" class="md:col-span-2">
          <ApexCharts
            type="area"
            height="280"
            :options="chartConfig"
            :series="changeData"
          />
        </div>
      </div>
      <div v-if="priced.length" class="overflow-x-auto mt-4">
        <table class="table w-full">
          <thead class="bg-base-200">
            <tr>
              <th>Token</th>
              <th class="text-right">Value</th>
              <th class="text-right">Percent</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="x in priced" :key="x.denom">
              <td>
                <div class="flex gap-1 text-xs items-center">
                  <div class="avatar">
                    <div class="mask mask-squircle w-6 h-6 mr-2">
                      <img :src="x.logo" alt="" />
                    </div>
                  </div>
                  <span class="font-bold text-lg">{{ x.symbol }}</span>
                  <span v-if="x.reference">{{
                    $t('account.price_reference', { symbol: x.reference })
                  }}</span>
                </div>
              </td>
              <td class="text-right">
                {{ currencySign }}{{ format.formatNumber(x.value, '0,0.[00]') }}
              </td>
              <td class="text-right">
                {{ format.percent(x.value / totalValue) }}
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
    <div class="text-center my-5 bg-base-200">
      <RouterLink to="./accounts" class="btn btn-link"
        >Add More Asset</RouterLink
      >
    </div>
  </div>
</template>
