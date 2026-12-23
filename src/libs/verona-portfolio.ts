import BigNumber from 'bignumber.js';
import type { Coin } from '@/types';
import type { Asset } from '@/types/chaindata';

// Balances come from the chain. A price only determines whether a row has a valuation.
export function portfolioBalances(coins: Coin[], assets: Asset[]) {
  const totals = new Map<string, BigNumber>();
  for (const { denom, amount } of coins) {
    const units = new BigNumber(amount);
    if (!units.isFinite() || !units.gt(0)) continue;
    totals.set(denom, units.plus(totals.get(denom) ?? 0));
  }

  return Array.from(totals, ([denom, units]) => {
    const matches = assets.filter((asset) => asset.base === denom);
    const asset = matches.length === 1 ? matches[0] : undefined;
    const exponent = asset
      ? Math.max(0, ...asset.denom_units.map((unit) => Number(unit.exponent)))
      : 0;
    return {
      denom,
      amount: units.shiftedBy(-exponent),
      symbol: asset?.symbol || denom,
      logo: asset?.logo_URIs?.svg || asset?.logo_URIs?.png || '/unknown.png',
      id: asset?.coingecko_id,
      reference: asset?.price_reference,
    };
  });
}

export function portfolioValue(value: number, currencySign: string) {
  return value > 0 && value < 0.01
    ? '<' + currencySign + '0.01'
    : currencySign + new BigNumber(value).toFormat(2);
}

export function portfolioShare(value: number, total: number) {
  const percent = (value / total) * 100;
  if (percent < 0.01) return '<0.01%';
  return new BigNumber(percent).decimalPlaces(2).toFixed() + '%';
}
