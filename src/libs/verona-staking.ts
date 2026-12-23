import BigNumber from 'bignumber.js';
import type { Delegation } from '@/types';

export function byStake(a: Delegation, b: Delegation) {
  // All delegations on a chain use the same bond denomination.
  return (
    new BigNumber(b.balance.amount).comparedTo(a.balance.amount) ||
    a.delegation.validator_address.localeCompare(b.delegation.validator_address)
  );
}

type Reward = { amount: BigNumber; denom: string };

export function byReward(a: Reward, b: Reward) {
  // Compare display quantities after scaling each denomination, never raw base units.
  return b.amount.comparedTo(a.amount) || a.denom.localeCompare(b.denom);
}

export function rewardAmount(amount: BigNumber) {
  return amount.lt('0.000001')
    ? '<0.000001'
    : amount.decimalPlaces(6, BigNumber.ROUND_DOWN).toFormat();
}
