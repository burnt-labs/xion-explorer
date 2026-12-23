<script setup lang="ts">
import { computed, shallowRef, watch } from 'vue';
import ValidatorAvatar from '@/components/ValidatorAvatar.vue';
import { portfolioBalances } from '@/libs/verona-portfolio';
import { byReward, rewardAmount } from '@/libs/verona-staking';
import { useBlockchain, useFormatter, useStakingStore, useTxDialog, useWalletStore } from '@/stores';
import type { Coin, Delegation, Validator } from '@/types';

const props = defineProps<{
  owner: string;
  position: Delegation;
  rewards?: Coin[];
  detail?: boolean;
  first?: boolean;
  metadata?: Validator;
  onConfirmed: () => void;
}>();

const wallet = useWalletStore();
const dialog = useTxDialog();
const format = useFormatter();
const chain = useBlockchain();
const validator = computed(() => props.position.delegation.validator_address);
const staking = useStakingStore();
const active = computed(() => staking.validators.find(entry => entry.operator_address === validator.value));
// The staking store holds bonded validators only. Keep inactive metadata
// separate so resolving a name never enables new delegations.
const inactive = shallowRef<Validator>();
watch([validator, active, () => chain.chainName], async ([address, bonded], _, onCleanup) => {
  inactive.value = undefined;
  if (!props.detail || bonded) return;
  let current = true;
  onCleanup(() => { current = false; });
  try {
    const result = await staking.fetchValidator(address);
    if (current && result.validator?.operator_address === address) inactive.value = result.validator;
  } catch (error) {
    if (current) console.warn('Could not resolve staking validator', error);
  }
}, { immediate: true });
const operator = computed(() => active.value ?? props.metadata ?? inactive.value);
const moniker = computed(() => operator.value?.description?.moniker?.trim());
const earnings = computed(() =>
  portfolioBalances(props.rewards ?? [], chain.current?.assets ?? []).sort(byReward)
);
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
  <section class="stake-position" :class="{ readonly: !canManage }" :aria-label="moniker || validator">
    <div v-if="first || detail" class="position-grid position-heading bg-base-200 text-base-content/75" aria-hidden="true">
      <span>{{ $t('account.validator') }}</span>
      <span>{{ $t(canManage ? 'account.your_stake' : 'account.delegation') }}<span v-if="first" class="ml-1">↓</span></span>
      <span>{{ $t('account.rewards') }}</span>
    </div>
    <div class="position-grid position-body">
      <div class="identity">
        <ValidatorAvatar v-if="operator" :validator="operator" class="h-10 w-10 rounded-full bg-white" />
        <div class="min-w-0">
          <component :is="detail ? 'span' : 'RouterLink'"
            :to="detail ? undefined : `/${chain.chainName}/staking/${validator}`"
            class="operator font-semibold" :class="{ 'hover:underline underline-offset-4': !detail }"
            :title="validator" :aria-label="moniker || validator">{{ moniker || validator.slice(0, 15) + '…' + validator.slice(-6) }}</component>
          <div v-if="operator && (operator.jailed || operator.status !== 'BOND_STATUS_BONDED')"
            class="mt-0.5 text-xs text-base-content/70">
            {{ $t(operator.jailed ? 'staking.jailed' : 'staking.inactive') }}
          </div>
        </div>
      </div>
      <div class="principal">
        <span class="field-label">{{ $t(canManage ? 'account.your_stake' : 'account.delegation') }}</span>
        <span class="font-semibold tabular-nums">{{ format.formatToken(position.balance, true, '0,0.[000000]') }}</span>
        <div v-if="canManage" class="stake-actions rounded-lg">
          <button v-if="canStake" type="button" @click="open('delegate')">{{ $t('account.btn_delegate') }}</button>
          <button type="button" @click="open('redelegate')">{{ $t('account.btn_redelegate') }}</button>
          <button type="button" @click="open('unbond')">{{ $t('account.btn_unbond') }}</button>
        </div>
      </div>
      <div class="earned">
        <span class="field-label">{{ $t('account.rewards') }}</span>
        <ul v-if="earnings.length" class="reward-list" :aria-label="$t('account.rewards')">
          <li v-for="coin in earnings" :key="coin.denom" :data-reward="coin.denom">
            <span class="tabular-nums font-medium" :title="coin.amount.toFixed()">{{ rewardAmount(coin.amount) }}</span>
            <span class="reward-unit text-base-content/75" :title="coin.denom">{{ coin.symbol }}</span>
          </li>
        </ul>
        <span v-else class="text-base-content/60">—</span>
      </div>
      <button v-if="canManage && canClaim" type="button"
        class="claim btn btn-sm normal-case" @click="open('withdraw')">{{ $t('account.claim_rewards') }}</button>
      <span v-if="!canManage && detail" class="text-sm text-base-content/70">{{ $t('account.read_only') }}</span>
    </div>
  </section>
</template>

<style scoped>
.stake-position { container-type: inline-size; }
.position-grid {
  display: grid;
  grid-template-columns: minmax(0, 1.08fr) minmax(0, 1.22fr) minmax(0, 1fr) 9rem;
  align-items: center;
  gap: 1rem;
  padding: 1rem .75rem;
}
.position-heading {
  border-radius: .5rem;
  font-size: .8125rem;
  font-weight: 500;
  padding-block: .625rem;
}
.position-body { font-size: .9375rem; }
.identity { display: flex; align-items: center; gap: .75rem; }
.operator, .principal, .reward-unit, .tabular-nums { overflow-wrap: anywhere; }
.field-label {
  position: absolute;
  clip-path: inset(50%);
  width: 1px;
  height: 1px;
  overflow: hidden;
}
.reward-list { display: grid; gap: .25rem .4rem; grid-template-columns: minmax(0, 6.75rem) minmax(4rem, 1fr); }
.reward-list li { display: grid; grid-template-columns: subgrid; grid-column: 1 / -1; align-items: baseline; }
.reward-list .tabular-nums { text-align: end; }
.reward-unit { font-size: .8125rem; }
.stake-actions { display: flex; flex-wrap: wrap; align-items: center; margin-top: .125rem; }
.stake-actions button {
  display: inline-flex;
  align-items: center;
  min-height: 2rem;
  font-size: .8125rem;
  font-weight: 500;
  line-height: 1.25;
  text-align: start;
}
.stake-actions button + button::before {
  content: '';
  border-inline-start: 1px solid currentColor;
  opacity: .22;
  height: .875rem;
  margin-inline: .65rem;
}
.stake-actions button:hover { text-decoration: underline; text-underline-offset: .2rem; }
.stake-actions button:focus-visible, .operator:focus-visible { outline: 2px solid currentColor; outline-offset: 2px; }
.claim { justify-self: end; height: auto; min-height: 2.375rem; line-height: 1.3; padding-block: .5rem; }
@container (min-width: 50.01rem) {
  .readonly .position-grid { grid-template-columns: minmax(0, 1.1fr) minmax(0, 1fr) minmax(0, 1fr); }
}
@container (max-width: 50rem) {
  .position-heading { display: none; }
  .position-body { grid-template-columns: minmax(0, 1fr) auto; gap: .875rem .625rem; padding: 1rem 0; }
  .identity { grid-column: 1 / -1; gap: .5rem; }
  .position-body:has(.claim) .identity { grid-column: 1; }
  .claim { grid-area: 1 / 2; font-size: .8125rem; max-width: 8rem; }
  .principal, .earned { grid-column: 1 / -1; display: grid; grid-template-columns: minmax(4rem, 30%) minmax(0,1fr); gap: .5rem; text-align: end; }
  .field-label { position: static; width: auto; height: auto; clip-path: none; overflow: visible; font-size: .875rem; opacity: .75; text-align: start; }
  .reward-list { grid-template-columns: minmax(0, 1fr) minmax(0, max-content); }
  .reward-unit { text-align: start; }
  .stake-actions { grid-column: 1 / -1; justify-content: space-between; background: color-mix(in srgb, currentColor 5%, transparent); }
  .stake-actions button { min-height: 2.5rem; justify-content: center; flex: 1; padding-inline: .375rem; }
  .stake-actions button + button { border-inline-start: 1px solid color-mix(in srgb, currentColor 14%, transparent); }
  .stake-actions button + button::before { display: none; }
}
@container (max-width: 19rem) {
  .operator { font-size: .875rem; }
  .identity { gap: .375rem; }
  .identity .avatar { width: 2rem; height: 2rem; }
  .claim { padding-inline: .5rem; font-size: .75rem; }
  .principal, .earned { grid-template-columns: minmax(0, 25%) minmax(0, 1fr); font-size: .875rem; }
  .field-label { font-size: .8125rem; }
}
</style>
