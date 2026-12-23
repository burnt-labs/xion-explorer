<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useBlockchain, useTxDialog, useWalletStore } from '@/stores';
import { operatorAddressToAccount } from '@/libs';
import type { Coin, Delegation } from '@/types';
import { accountPages } from '@/libs/verona-account-pages';
import StakePosition from '@/components/verona/StakePosition.vue';
import ValidatorPage from '../../staking/[validator].vue';

const props = defineProps<{ validator: string; chain: string }>();
const dialog = useTxDialog();
const wallet = useWalletStore();
const blockchain = useBlockchain();
const isOperator = computed(() => Boolean(wallet.currentAddress) &&
  wallet.currentAddress === operatorAddressToAccount(props.validator));
const position = ref<Delegation>();
const rewards = ref<Coin[]>([]);
const state = ref<'idle' | 'loading' | 'ready' | 'failed'>('idle');
const revision = ref(0);
function refresh() { revision.value++; }

watch([() => wallet.currentAddress, () => props.validator, () => props.chain, revision],
  async ([address, validator], _, onCleanup) => {
    let current = true;
    onCleanup(() => { current = false; });
    position.value = undefined;
    rewards.value = [];
    if (!address) {
      state.value = 'idle';
      return;
    }
    state.value = 'loading';
    try {
      const rpc = blockchain.rpc;
      const [delegations, distribution] = await Promise.all([
        accountPages(key => rpc.getStakingDelegations(address, key), page => page.delegation_responses),
        rpc.getDistributionDelegatorRewards(address),
      ]);
      if (!current) return;
      position.value = delegations.find(entry =>
        entry.delegation.validator_address === validator &&
        entry.delegation.delegator_address === address && Number(entry.balance.amount) > 0);
      rewards.value = distribution.rewards.find(entry => entry.validator_address === validator)?.reward ?? [];
      state.value = 'ready';
    } catch {
      if (current) state.value = 'failed';
    }
  }, { immediate: true });
</script>

<template>
  <div>
    <div v-if="position || state === 'loading' || state === 'failed'"
      class="mb-3 rounded border-l-4 border-primary bg-base-100 px-4 shadow">
      <StakePosition v-if="position" :owner="wallet.currentAddress" :position="position"
        :rewards="rewards" :on-confirmed="refresh" detail />
      <div v-else-if="state === 'loading'" class="py-4" role="status">{{ $t('account.checking_stake') }}</div>
      <div v-else class="flex items-center gap-3 py-4" role="alert">
        {{ $t('account.stake_error') }}
        <button type="button" class="btn btn-sm" @click="refresh">{{ $t('account.retry') }}</button>
      </div>
    </div>
    <ValidatorPage :key="validator" :validator="validator" :chain="chain">
      <template #delegate-action="{ validator: current }">
        <label v-if="!wallet.currentAddress" for="VeronaConnectWallet"
          class="btn btn-accent btn-sm" role="button" tabindex="0"
          @keydown.enter.prevent="($event.currentTarget as HTMLLabelElement).click()" @keydown.space.prevent="($event.currentTarget as HTMLLabelElement).click()">
          {{ $t('account.connect_wallet') }}
        </label>
        <button v-else-if="!position && state === 'ready' && current.operator_address === validator && !current.jailed && current.status === 'BOND_STATUS_BONDED'"
          type="button" class="btn btn-accent btn-sm"
          @click="dialog.open('delegate', { validator_address: validator }, refresh)">
          {{ $t('account.btn_delegate') }}
        </button>
      </template>
      <template #commission-action="{ validator: current }">
        <button v-if="isOperator && current.operator_address === validator" type="button"
          class="btn btn-accent w-full"
          @click="dialog.open('withdraw_commission', { validator_address: validator })">
          {{ $t('account.withdraw_commission') }}
        </button>
      </template>
    </ValidatorPage>
  </div>
</template>

<route>
{
  path: '/:chain/staking/:validator'
}
</route>
