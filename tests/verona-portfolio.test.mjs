import test from 'node:test';
import assert from 'node:assert/strict';
import {
  portfolioBalances,
  portfolioValue,
  portfolioShare,
} from '../src/libs/verona-portfolio.ts';

const coin = (denom, amount) => ({ denom, amount });
const token = {
  base: 'uxion',
  symbol: 'VERONA',
  denom_units: [{ exponent: 6 }, { exponent: 0 }],
  logo_URIs: { png: '/verona.png' },
};

test('preserve and aggregate balances without a market or price, including testnet', () => {
  const [row] = portfolioBalances(
    [
      coin('uxion', '9007199254740993'),
      coin('uxion', '2'),
      coin('zero', '0'),
      coin('bad', 'NaN'),
      coin('negative', '-1'),
    ],
    [token]
  );
  assert.equal(row.amount.toFixed(), '9007199254.740995');
  assert.equal(row.symbol, 'VERONA');
  assert.equal(row.logo, '/verona.png');
  assert.equal(row.id, undefined);
  assert.deepEqual(
    portfolioBalances(
      [coin('z', '0'), coin('n', '-1'), coin('n', 'Infinity')],
      []
    ),
    []
  );
});

test('keep missing and ambiguous assets in base units without guessing a price', () => {
  const coins = [
    coin('ibc/unknown', '12345678901234567890'),
    coin('uxion', '1234'),
  ];
  const rows = portfolioBalances(coins, [
    token,
    { ...token, coingecko_id: 'wrong' },
  ]);
  assert.deepEqual(
    rows.map((x) => [x.symbol, x.amount.toFixed(), x.logo, x.id]),
    coins.map((c) => [c.denom, c.amount, '/unknown.png', undefined])
  );
});

test('retain references, display precision and quantity for configured assets', () => {
  const [usd, tiny] = portfolioBalances(
    [coin('factory/coin', '15000000'), coin('ibc/wei', '1')],
    [
      {
        ...token,
        base: 'factory/coin',
        symbol: 'verUSD',
        coingecko_id: 'stable-coin-2',
        price_reference: 'SBC',
        logo_URIs: { svg: '/usd.svg' },
      },
      { base: 'ibc/wei', symbol: 'WETH', denom_units: [{ exponent: 18 }] },
    ]
  );
  assert.deepEqual(
    [usd.amount.toFixed(), usd.symbol, usd.logo, usd.id, usd.reference],
    ['15', 'verUSD', '/usd.svg', 'stable-coin-2', 'SBC']
  );
  assert.equal(tiny.amount.toFixed(), '0.000000000000000001');
});

test('preserve sub-cent values and tiny shares without showing zero or NaN', () => {
  assert.equal(portfolioValue(0.000006, '$'), '<$0.01');
  assert.equal(portfolioValue(0.005, '¥'), '<¥0.01');
  assert.equal(portfolioValue(0.01, '$'), '$0.01');
  assert.equal(portfolioValue(1250.009, '¥'), '¥1,250.01');
  assert.equal(portfolioValue(0, '$'), '$0.00');
  assert.equal(portfolioShare(0.000006, 6863.58), '<0.01%');
  assert.equal(portfolioShare(1, 10000), '0.01%');
  assert.equal(portfolioShare(1, 3), '33.33%');
  assert.equal(portfolioShare(100, 100), '100%');
});
