<script setup lang="ts">
import { computed } from 'vue';
import { useBlockchain, useFormatter, useStakingStore, useTxDialog, useWalletStore } from '@/stores';
import type { Coin, Delegation } from '@/types';

const props = defineProps<{
  owner: string;
  position: Delegation;
  rewards?: Coin[];
  detail?: boolean;
  onConfirmed: () => void;
}>();

const wallet = useWalletStore();
const dialog = useTxDialog();
const format = useFormatter();
const chain = useBlockchain();
const validator = computed(() => props.position.delegation.validator_address);
const staking = useStakingStore();
const active = computed(() => staking.validators.find(entry => entry.operator_address === validator.value));
const moniker = computed(() => active.value?.description.moniker);
const canStake = computed(() => active.value?.status === 'BOND_STATUS_BONDED' && !active.value.jailed);
const canManage = computed(() => Boolean(wallet.currentAddress) &&
  props.owner === wallet.currentAddress &&
  props.position.delegation.delegator_address === props.owner);
const canClaim = computed(() => props.rewards?.some(coin => Number(coin.amount) >= 1));

function open(type: 'delegate' | 'redelegate' | 'unbond' | 'withdraw') {
  if (type === 'delegate' && !canStake.value) return;
  if (!canManage.value || (type === 'withdraw' && !canClaim.value)) return;
  dialog.open(type, { validator_address: validator.value }, props.onConfirmed);
}
</script>

<template>
  <section class="stake-position" :aria-label="moniker || validator">
    <div class="min-w-0">
      <div class="text-xs text-base-content/70">{{ $t('account.validator') }}</div>
      <component :is="detail ? 'span' : 'RouterLink'"
        :to="detail ? undefined : `/${chain.chainName}/staking/${validator}`"
        class="mt-1 block break-all text-base font-semibold" :class="{ 'underline underline-offset-4': !detail }"
        :title="validator">{{ moniker || validator }}</component>
    </div>
    <div class="min-w-0">
      <div class="text-xs text-base-content/70">{{ $t(canManage ? 'account.your_stake' : 'account.delegation') }}</div>
      <div class="mt-1 break-words font-semibold tabular-nums">{{ format.formatToken(position.balance, true, '0,0.[000000]') }}</div>
    </div>
    <div class="min-w-0">
      <div class="text-xs text-base-content/70">{{ $t('account.rewards') }}</div>
      <div class="mt-1 break-words font-semibold tabular-nums">
        {{ rewards === undefined ? '—' : rewards.length ? format.formatTokens(rewards, true, '0,0.[000000]') : '0' }}
      </div>
    </div>
    <div v-if="canManage" class="stake-actions">
      <button v-if="canStake" type="button" class="bg-accent text-accent-content" @click="open('delegate')">{{ $t('account.btn_delegate') }}</button>
      <button type="button" @click="open('redelegate')">{{ $t('account.btn_redelegate') }}</button>
      <button type="button" @click="open('unbond')">{{ $t('account.btn_unbond') }}</button>
      <button type="button" :disabled="!canClaim" @click="open('withdraw')">{{ $t('account.claim_rewards') }}</button>
    </div>
    <span v-else class="text-sm text-base-content/70">{{ $t('account.read_only') }}</span>
  </section>
</template>

<style scoped>
.stake-position {
  display: grid;
  gap: 1rem;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  align-items: center;
  padding: 1rem 0;
}
.stake-actions {
  grid-column: 1 / -1;
  display: grid;
  grid-template-columns: repeat(2,minmax(0,1fr));
  gap: .5rem;
}
.stake-actions button {
  min-height: 2.75rem;
  padding: .5rem .85rem;
  font-size: .875rem;
  font-weight: 600;
  border: 1px solid;
  border-color: color-mix(in srgb, currentColor 28%, transparent);
  border-radius: .5rem;
  overflow-wrap: anywhere;
}
.stake-actions button:enabled:hover { box-shadow: inset 0 0 0 1px currentColor; }
.stake-actions button:disabled { opacity: .5; cursor: not-allowed; }
.stake-actions button:focus-visible { outline: 2px solid #4cb1df; outline-offset: 3px; }
@media (min-width: 650px) {
  .stake-actions { display: flex; flex-wrap: wrap; }
}
@media (min-width: 1060px) {
  .stake-position { grid-template-columns: 1fr 1fr 1fr minmax(0, 1.95fr); }
  .stake-actions { grid-column: auto; justify-content: flex-end; }
}
@media (max-width: 560px) {
  .stake-position { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .stake-position > :first-child { grid-column: 1 / -1; }
}
</style>
