import test from 'node:test';
import assert from 'node:assert/strict';
import BigNumber from 'bignumber.js';
import { portfolioBalances } from '../src/libs/verona-portfolio.ts';
import { byStake, byReward, rewardAmount } from '../src/libs/verona-staking.ts';

test('sort the full staked balance before display rounding and break ties by operator', () => {
  const position = (validator_address, amount) => ({
    delegation: { validator_address },
    balance: { amount },
  });
  const rows = [
    position('a', '9007199254740992'),
    position('c', '9007199254740993'),
    position('b', '9007199254740993'),
    position('z', '1'),
  ];
  assert.deepEqual(
    rows.sort(byStake).map((x) => x.delegation.validator_address),
    ['b', 'c', 'a', 'z']
  );
});

test('combine rewards per denomination and order scaled quantities, including small fractions', () => {
  const coins = [
    ['verusd', '2667'],
    ['usdc', '234233'],
    ['uxion', '7744481704'],
    ['wei', '12345678901234'],
    ['uxion', '1'],
    ['other', '2667'],
    ['dust', '0.6'],
    ['empty', '0'],
  ];
  const rewards = portfolioBalances(
    coins.map(([denom, amount]) => ({ denom, amount })),
    coins
      .slice(0, 7)
      .filter((_, i) => i !== 4)
      .map(([base]) => ({
        base,
        symbol: base,
        denom_units: [{ exponent: base === 'wei' ? 18 : 6 }],
      }))
  ).sort(byReward);
  assert.deepEqual(
    rewards.map((r) => r.denom),
    ['uxion', 'usdc', 'other', 'verusd', 'wei', 'dust']
  );
  assert.deepEqual(
    rewards.map((r) => rewardAmount(r.amount)),
    [
      '7,744.481705',
      '0.234233',
      '0.002667',
      '0.002667',
      '0.000012',
      '<0.000001',
    ]
  );
  assert.equal(rewardAmount(new BigNumber('0.000001')), '0.000001');
});
