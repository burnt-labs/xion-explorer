import BigNumber from 'bignumber.js';
import type { Coin, DenomMetadata } from '@/types';
import type { Asset } from '@/types/chaindata';

type AppAsset = Pick<Asset, 'base' | 'symbol' | 'logo_URIs'> & {
  exponent?: string;
};
type BankAsset = Pick<
  DenomMetadata,
  'base' | 'symbol' | 'name' | 'display' | 'denom_units'
>;

// A ticker or suffix can be shared by unrelated tokens. Only an exact,
// unambiguous base can select a display unit.
function byBase<T extends { base: string }>(records: T[]) {
  const index = new Map<string, T | undefined>();
  for (const item of records) {
    index.set(item.base, index.has(item.base) ? undefined : item);
  }
  return index;
}

function validExponent(value: number) {
  return Number.isInteger(value) && value >= 0 && value <= 255;
}

function displayUnit(asset: BankAsset) {
  // Token factory and IBC create records even for bare paths. A path
  // alone supplies neither a user-facing denomination nor a conversion.
  if (!asset.display?.trim() || asset.display.includes('/')) return;
  const units = asset.denom_units.filter(
    (unit) => unit.denom === asset.display
  );
  if (units.length !== 1 || !validExponent(units[0].exponent)) return;
  if (
    asset.display === asset.base &&
    (!asset.symbol?.trim() ||
      asset.symbol.toLowerCase() === asset.base.toLowerCase())
  )
    return;
  return units[0];
}

export function supplyRows(
  coins: Coin[],
  assets: AppAsset[],
  metadata: BankAsset[]
) {
  const app = byBase(assets);
  const bank = byBase(metadata);
  const order = new Map(assets.map((asset, i) => [asset.base, i]));
  return coins
    .map(({ denom: base, amount: units }) => {
      if (!base || !/^\d+$/.test(units)) throw new Error('Invalid supply');
      const configured = app.get(base);
      const details = bank.get(base);
      const info = {
        base,
        units,
        name: details?.name || '',
        display: details?.display || '',
      };
      const quantity = (exponent: number) =>
        new BigNumber(units).shiftedBy(-exponent).toFormat();
      if (configured) {
        const exponent = Number(configured.exponent);
        if (
          !configured.symbol?.trim() ||
          !configured.exponent?.trim() ||
          !validExponent(exponent)
        ) {
          throw new Error('Invalid app asset: ' + base);
        }
        return {
          ...info,
          source: 'app',
          symbol: configured.symbol,
          logo: configured.logo_URIs?.svg || configured.logo_URIs?.png,
          amount: quantity(exponent),
          rank: order.get(base)!,
        };
      }
      const unit = details && displayUnit(details);
      if (unit) {
        return {
          ...info,
          source: 'chain',
          symbol: details.symbol?.trim() || unit.denom,
          logo: undefined,
          amount: quantity(unit.exponent),
          rank: assets.length,
        };
      }
      const label = base.startsWith('factory/')
        ? base.split('/').slice(2).join('/')
        : base.startsWith('ibc/')
          ? 'IBC'
          : base;
      return {
        ...info,
        source: 'raw',
        symbol: label,
        logo: undefined,
        amount: quantity(0),
        rank: assets.length + 1,
      };
    })
    .sort(
      (a, b) =>
        a.rank - b.rank ||
        a.symbol.localeCompare(b.symbol) ||
        a.base.localeCompare(b.base)
    );
}
