import { defineStore } from 'pinia';
import { fetchMarket } from '@/libs/verona-prices';
import localChainConfig from '@verona-chain-config';
import type { LoadingStatus } from '@/stores';

export interface PriceMeta {
  usd?: string;
  usd_24h_change?: string;
  cny?: string;
  cny_24h_change?: string;
  eur?: string;
  eur_24h_change?: string;
}

const LocalStoreKey = 'currency';
const pending = new Map<string, Promise<unknown>>();

// The mainnet chain config is the single source for every market request.
// Testnet has no market endpoint.
export const coingeckoUrl = localChainConfig.price_url
  ? (import.meta.env.DEV ? window.location.origin : new URL(localChainConfig.price_url).origin)
  : undefined;

export function proxyMarket<T>(path: string): Promise<T> {
  if (!coingeckoUrl) throw new Error('Market data unavailable on this network');
  const url = new URL('/api/v3/' + path, coingeckoUrl);
  const existing = pending.get(url.href) as Promise<T> | undefined;
  if (existing) return existing;

  // Let the Worker and HTTP cache own expiry. Only coalesce simultaneous reads.
  const request = fetchMarket(url)
    .then(({ data }) => data as T)
    .finally(() => pending.delete(url.href));
  pending.set(url.href, request);
  return request;
}

export const useCoingecko = defineStore('coingecko', {
  state: () => ({
    currency: localStorage.getItem(LocalStoreKey),
    loadStatus: {} as Record<string, LoadingStatus | undefined>,
    prices: {} as Record<string, PriceMeta>,
    marketChart: {},
  }),
  actions: {
    getMarketChart(days = 30, coinId = 'cosmos'): Promise<any> {
      return proxyMarket(`coins/${coinId}/market_chart?vs_currency=usd&days=${days}`);
    },
    async fetchCoinPrice(ids: string[]) {
      const currencies = [...new Set(['usd', this.currency].filter(Boolean))].join(',');
      const query = new URLSearchParams({
        ids: [...new Set(ids)].sort().join(','),
        vs_currencies: currencies,
        include_24hr_change: 'true',
        include_last_updated_at: 'true',
      });
      const prices = await proxyMarket<Record<string, PriceMeta>>('simple/price?' + query);
      this.prices = { ...this.prices, ...prices };
    },
    getCoinInfo(coinId: string): Promise<any> {
      return proxyMarket(`coins/${coinId}`);
    },
    setSecondaryCurrency(currency: string) {
      if (currency !== 'usd') {
        localStorage.setItem(LocalStoreKey, currency);
        this.currency = currency;
      }
    },
  },
});
