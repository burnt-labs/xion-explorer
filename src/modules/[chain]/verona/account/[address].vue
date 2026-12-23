<script lang="ts" setup>
import { useBlockchain, useFormatter, useStakingStore, useTxDialog, useWalletStore } from '@/stores';
import DynamicComponent from '@/components/dynamic/DynamicComponent.vue';
import { computed, ref } from '@vue/reactivity';
import { onMounted, shallowRef, watchPostEffect } from 'vue';
import { useRoute } from 'vue-router';
import { Icon } from '@iconify/vue';

import type { AuthAccount, Delegation, TxResponse, DelegatorRewards, UnbondingResponses, Validator } from '@/types';
import type { Coin } from '@cosmjs/amino';
import Countdown from '@/components/Countdown.vue';
import PaginationBar from '@/components/PaginationBar.vue';
import { fromBase64 } from '@cosmjs/encoding';
import { PageRequest } from '@/types';
import { useWasmStore } from '../../cosmwasm/WasmStore';
import { byStake } from '@/libs/verona-staking';
import { accountPages } from '@/libs/verona-account-pages';
import AssetBalances from '@/components/verona/AssetBalances.vue';
import StakePosition from '@/components/verona/StakePosition.vue';
import { useQRCode } from '@vueuse/integrations/useQRCode';

const props = defineProps(['address', 'chain']);
const addressQrCode = useQRCode(computed(() => String(props.address || '')));

const blockchain = useBlockchain();
const stakingStore = useStakingStore();
const dialog = useTxDialog();
const wasmStore = useWasmStore();
const format = useFormatter();
const account = ref({} as AuthAccount);
const txs = ref({} as TxResponse[]);
const delegations = ref([] as Delegation[]);
const rewards = ref({} as DelegatorRewards);
const balances = ref([] as Coin[]);
const recentReceived = ref([] as TxResponse[]);
const contracts = ref<string[]>([]);
const contractsPage = ref(new PageRequest());
const contractsTotal = ref('0');
const unbonding = ref([] as UnbondingResponses[]);
const addressQrModal = ref(false);
const addressCopied = ref(false);
const publicKeyCopied = ref(false);
const copiedTxHash = ref('');
const wallet = useWalletStore();
const route = useRoute();
const stakingPanel = ref<HTMLElement>();
// The panel mounts only after balances have loaded. A hash link must wait for it.
watchPostEffect(() => {
  if (route.hash === '#staking' && stakingPanel.value) {
    stakingPanel.value.focus({ preventScroll: true });
    stakingPanel.value.scrollIntoView({ block: 'start' });
  }
});
const isOwner = computed(() => Boolean(wallet.currentAddress) && wallet.currentAddress === props.address);
const hasRewards = computed(() => rewards.value.rewards?.some(entry =>
  entry.reward.some(coin => Number(coin.amount) >= 1)));
function claimAll() {
  if (!isOwner.value || !hasRewards.value) return;
  wallet.rewards = rewards.value;
  dialog.open('withdraw', {}, updateEvent);
}
onMounted(() => {
  loadAccount(props.address);
  loadContracts(1);
});

function loadContracts(page: number) {
  contractsPage.value.count_total = false;
  contractsPage.value.setPage(page);
  wasmStore.wasmClient.getWasmContractsByCreator(props.address, contractsPage.value).then((response) => {
    contracts.value = response.contract_addresses || response.contracts || [];
    contractsTotal.value = response.pagination?.total || String(contracts.value.length);
  });
}
async function copyTxHash(hash: string) {
  await navigator.clipboard.writeText(hash);
  copiedTxHash.value = hash;
  window.setTimeout(() => {
    if (copiedTxHash.value === hash) copiedTxHash.value = '';
  }, 1200);
}
const balanceStatus = ref<'loading' | 'ready' | 'error'>('loading');
let balanceRequest = 0;
const operators = shallowRef(new Map<string, Validator>());
async function loadBalances(address: string) {
  const request = ++balanceRequest;
  operators.value = new Map();
  balanceStatus.value = 'loading';
  try {
    const rpc = blockchain.rpc;
    const [bank, staked, earned, pending] = await Promise.all([
      accountPages(key => rpc.getBankBalances(address, key), page => page.balances),
      accountPages(key => rpc.getStakingDelegations(address, key), page => page.delegation_responses),
      rpc.getDistributionDelegatorRewards(address),
      accountPages(key => rpc.getStakingDelegatorUnbonding(address, key), page => page.unbonding_responses),
    ]);
    if (request !== balanceRequest) return;
    if (!Array.isArray(earned.total)) throw new Error('Incomplete reward balances');
    if (pending.length && !stakingStore.params.bond_denom) {
      const params = await stakingStore.fetchParams();
      if (request !== balanceRequest) return;
      if (!params.bond_denom) throw new Error('Missing staking denomination');
    }
    balances.value = bank;
    delegations.value = staked.sort(byStake);
    rewards.value = earned;
    unbonding.value = pending;
    balanceStatus.value = 'ready';

    // Resolve unbonded operators together. Their metadata must not block balances
    // or become part of the bonded validator list used by the staking dialog.
    const bonded = new Set(stakingStore.validators.map(v => v.operator_address));
    if (staked.some(entry => !bonded.has(entry.delegation.validator_address))) {
      accountPages(key => rpc.getStakingDelegatorValidators(address, key), page => page.validators)
        .then(entries => {
          if (request === balanceRequest) {
            operators.value = new Map(entries.map(v => [v.operator_address, v]));
          }
        })
        .catch(error => console.warn('Could not load validator names', error));
    }
  } catch (error) {
    if (request !== balanceRequest) return;
    balanceStatus.value = 'error';
    console.warn('Could not load balances', error);
  }
}

function loadAccount(address: string) {
  blockchain.rpc.getAuthAccount(address).then((x) => {
    account.value = x.account;
  });
  blockchain.rpc.getTxsBySender(address).then((x) => {
    txs.value = x.tx_responses;
  });
  loadBalances(address);

  const receivedQuery = `?&pagination.reverse=true&events=coin_received.receiver='${address}'&pagination.limit=5`;
  blockchain.rpc.getTxs(receivedQuery, {}).then((x) => {
    recentReceived.value = x.tx_responses;
  });
}

function updateEvent() {
  loadAccount(props.address);
}

async function copyAddress() {
  await navigator.clipboard.writeText(props.address);
  addressCopied.value = true;
  window.setTimeout(() => (addressCopied.value = false), 1200);
}

async function copyPublicKey(value: string) {
  await navigator.clipboard.writeText(value);
  publicKeyCopied.value = true;
  window.setTimeout(() => (publicKeyCopied.value = false), 1200);
}

function mapAmount(events: { type: string; attributes: { key: string; value: string }[] }[]) {
  if (!events) return [];
  return events
    .find((x) => x.type === 'coin_received')
    ?.attributes.filter((x) => x.key === 'YW1vdW50' || x.key === `amount`)
    .map((x) => (x.key === 'amount' ? x.value : String.fromCharCode(...fromBase64(x.value))));
}
</script>
<template>
  <div v-if="account">
    <!-- address -->
    <div class="bg-base-100 px-4 pt-3 pb-4 rounded mb-4 shadow">
      <div class="flex items-center">
        <!-- img -->
        <button
          type="button"
          class="inline-flex relative w-11 h-11 rounded-md"
          aria-label="Show address QR code"
          @click="addressQrModal = true"
        >
          <div class="w-11 h-11 absolute rounded-md opacity-10 bg-primary"></div>
          <div class="w-full inline-flex items-center align-middle flex-none justify-center">
            <Icon icon="mdi-qrcode" class="text-primary" style="width: 27px; height: 27px" />
          </div>
        </button>
        <!-- content -->
        <div class="flex flex-1 flex-col truncate pl-4">
          <h2 class="text-sm card-title">{{ $t('account.address') }}:</h2>
          <div class="flex items-center gap-1 overflow-hidden">
            <span class="text-xs truncate">{{ address }}</span>
            <button type="button" class="btn btn-ghost btn-xs shrink-0" :aria-label="addressCopied ? 'Address copied' : 'Copy address'" @click="copyAddress">
              <Icon :icon="addressCopied ? 'mdi-check' : 'mdi-content-copy'" class="text-sm" />
            </button>
          </div>
        </div>
      </div>
    </div>

    <input v-model="addressQrModal" type="checkbox" class="modal-toggle" />
    <div class="modal" role="dialog" aria-labelledby="address-qr-title">
      <div class="modal-box max-w-sm text-center">
        <div class="flex items-center justify-between">
          <h2 id="address-qr-title" class="text-xl font-semibold">Account Address</h2>
          <button type="button" class="btn btn-circle btn-ghost btn-sm" aria-label="Close" @click="addressQrModal = false">✕</button>
        </div>
        <img :src="addressQrCode" alt="Account address QR code" class="mx-auto my-6 h-64 w-64 rounded" />
        <button type="button" class="flex w-full items-center justify-center gap-2 break-all text-sm" @click="copyAddress">
          <span>{{ address }}</span>
          <Icon :icon="addressCopied ? 'mdi-check' : 'mdi-content-copy'" class="shrink-0" />
        </button>
      </div>
      <button type="button" class="modal-backdrop" aria-label="Close" @click="addressQrModal = false"></button>
    </div>

    <!-- Assets -->
    <div class="bg-base-100 px-4 pt-3 pb-4 rounded mb-4 shadow">
      <div class="flex justify-between">
        <h2 class="card-title mb-4">{{ $t('account.assets') }}</h2>
        <!-- button -->
        <div v-if="isOwner" class="mb-4 flex gap-2">
          <label for="send" class="btn btn-primary btn-sm" @click="dialog.open('send', {}, updateEvent)">{{
            $t('account.btn_send')
          }}</label>
          <RouterLink v-if="balanceStatus === 'ready'" class="btn btn-sm gap-1 normal-case"
            :to="{ path: route.path, query: route.query, hash: '#staking' }"
            @click="route.hash === '#staking' && stakingPanel?.scrollIntoView()">
            {{ $t('account.staking') }} <Icon icon="mdi-arrow-down" aria-hidden="true" />
          </RouterLink>
        </div>
      </div>
      <p v-if="balanceStatus === 'loading'" role="status" class="py-3 text-sm">{{ $t('account.loading_balances') }}</p>
      <div v-else-if="balanceStatus === 'error'" role="alert" class="flex flex-wrap items-center gap-2 text-sm">
        {{ $t('account.balance_error') }}
        <button type="button" class="btn btn-sm" @click="loadBalances(props.address)">{{ $t('account.retry') }}</button>
      </div>
      <AssetBalances v-else :balances="balances" :delegations="delegations" :rewards="rewards" :unbonding="unbonding" />
    </div>

    <section v-if="balanceStatus === 'ready'" id="staking" ref="stakingPanel" tabindex="-1"
      aria-labelledby="staking-title" class="mb-4 scroll-mt-24 rounded-lg bg-base-100 px-4 pt-4 pb-1 shadow">
      <div class="mb-2 flex flex-wrap items-center justify-between gap-2">
        <div class="flex flex-wrap items-baseline gap-x-4 gap-y-1">
          <h2 id="staking-title" class="card-title">{{ $t('account.staking') }}</h2>
          <RouterLink :to="`/${chain}/staking`" class="inline-flex items-center gap-1 text-sm hover:underline underline-offset-4">
            {{ $t('account.view_validators') }} <Icon icon="mdi:arrow-right" aria-hidden="true" />
          </RouterLink>
        </div>
        <div v-if="isOwner" class="flex flex-wrap gap-2">
          <button type="button" class="btn btn-primary btn-sm normal-case min-h-10 gap-1" @click="dialog.open('delegate', {}, updateEvent)">
            <Icon icon="mdi:plus" aria-hidden="true" />
            {{ $t('account.btn_delegate') }}
          </button>
          <button v-if="hasRewards" type="button" class="btn btn-sm normal-case min-h-10" @click="claimAll">
            {{ $t('account.claim_all_rewards') }}
          </button>
        </div>
        <span v-else class="text-sm text-base-content/70">{{ $t('account.read_only') }}</span>
      </div>
      <p v-if="isOwner && hasRewards" class="mb-4 text-sm text-base-content/70">{{ $t('account.restake_hint') }}</p>
      <div v-if="!delegations.length" class="py-4 text-center text-sm">{{ $t('account.no_delegations') }}</div>
      <StakePosition
        v-for="(entry, index) in delegations" :key="entry.delegation.validator_address"
        :metadata="operators.get(entry.delegation.validator_address)"
        :first="index === 0" :class="{ 'border-t border-base-300': index > 0 }" :owner="address" :position="entry"
        :rewards="rewards.rewards?.find(item => item.validator_address === entry.delegation.validator_address)?.reward"
        :on-confirmed="updateEvent"
      />
    </section>

    <!-- Unbonding Delegations -->
    <div class="bg-base-100 px-4 pt-3 pb-4 rounded mb-4 shadow" v-if="balanceStatus === 'ready' && unbonding.length > 0">
      <h2 class="card-title mb-4">{{ $t('account.unbonding_delegations') }}</h2>
      <div class="overflow-x-auto">
        <table class="table text-sm w-full">
          <thead>
            <tr>
              <th class="py-3">{{ $t('account.creation_height') }}</th>
              <th class="py-3">{{ $t('account.initial_balance') }}</th>
              <th class="py-3">{{ $t('account.balance') }}</th>
              <th class="py-3">{{ $t('account.completion_time') }}</th>
            </tr>
          </thead>
          <tbody class="text-sm" v-for="(v, index) in unbonding" :key="index">
            <tr>
              <td class="text-primary py-3 bg-slate-200" colspan="10">
                <RouterLink :to="`/${chain}/staking/${v.validator_address}`">{{ v.validator_address }}</RouterLink>
              </td>
            </tr>
            <tr v-for="entry in v.entries">
              <td class="py-3">{{ entry.creation_height }}</td>
              <td class="py-3">
                {{
                  format.formatToken(
                    {
                      amount: entry.initial_balance,
                      denom: stakingStore.params.bond_denom,
                    },
                    true,
                    '0,0.[00]'
                  )
                }}
              </td>
              <td class="py-3">
                {{
                  format.formatToken(
                    {
                      amount: entry.balance,
                      denom: stakingStore.params.bond_denom,
                    },
                    true,
                    '0,0.[00]'
                  )
                }}
              </td>
              <td class="py-3">
                <Countdown :time="new Date(entry.completion_time).getTime() - new Date().getTime()" />
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>

    <!-- Transactions -->
    <div class="bg-base-100 px-4 pt-3 pb-4 rounded mb-4 shadow">
      <h2 class="card-title mb-4">{{ $t('cosmwasm.contract_list') }}</h2>
      <div class="overflow-x-auto">
        <table class="table w-full text-sm">
          <thead>
            <tr>
              <th class="py-3">{{ $t('cosmwasm.contract_list') }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-if="contracts.length === 0">
              <td class="py-3 text-center text-base-content/60">No contracts</td>
            </tr>
            <tr v-for="contract in contracts" :key="contract">
              <td class="py-3">
                <RouterLink
                  :to="`/${chain}/cosmwasm/0/transactions?contract=${contract}`"
                  class="text-primary dark:invert"
                >
                  {{ contract }}
                </RouterLink>
              </td>
            </tr>
          </tbody>
        </table>
        <PaginationBar
          v-if="Number(contractsTotal) > contractsPage.limit"
          :limit="contractsPage.limit"
          :total="contractsTotal"
          :callback="loadContracts"
        />
      </div>
    </div>

    <!-- Transactions -->
    <div class="bg-base-100 px-4 pt-3 pb-4 rounded mb-4 shadow">
      <h2 class="card-title mb-4">{{ $t('account.transactions') }}</h2>
      <div class="overflow-x-auto">
        <table class="table w-full text-sm">
          <thead>
            <tr>
              <th class="py-3">{{ $t('account.height') }}</th>
              <th class="py-3">{{ $t('account.hash') }}</th>
              <th class="py-3">{{ $t('account.messages') }}</th>
              <th class="py-3">{{ $t('account.time') }}</th>
            </tr>
          </thead>
          <tbody class="text-sm">
            <tr v-if="txs.length === 0">
              <td colspan="10">
                <div class="text-center">{{ $t('account.no_transactions') }}</div>
              </td>
            </tr>
            <tr v-for="(v, index) in txs" :key="index">
              <td class="text-sm py-3">
                <RouterLink
                  :to="`/${chain}/block/${v.height}`"
                  class="text-primary dark:invert"
                  >{{ v.height }}</RouterLink
                >
              </td>
              <td class="py-3" style="max-width: 200px">
                <div class="flex min-w-0 items-center gap-1">
                <RouterLink
                  :to="`/${chain}/tx/${v.txhash}`"
                  class="truncate text-primary dark:invert"
                >
                  {{ v.txhash }}
                </RouterLink>
                <button type="button" class="btn btn-ghost btn-xs shrink-0" :aria-label="copiedTxHash === v.txhash ? 'Transaction hash copied' : 'Copy transaction hash'" @click="copyTxHash(v.txhash)"><Icon :icon="copiedTxHash === v.txhash ? 'mdi-check' : 'mdi-content-copy'" class="h-4 w-4" /></button>
                </div>
              </td>
              <td class="flex items-center py-3">
                <div class="mr-2">
                  {{ format.messages(v.tx.body.messages) }}
                </div>
                <Icon v-if="v.code === 0" icon="mdi-check" class="text-success text-lg" />
                <Icon v-else icon="mdi-multiply" class="text-error text-lg" />
              </td>
              <td class="py-3">
                {{ format.toLocaleDate(v.timestamp) }}
                <span class="text-xs">({{ format.toDay(v.timestamp, 'from') }})</span>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>

    <!-- Received -->
    <div class="bg-base-100 px-4 pt-3 pb-4 rounded mb-4 shadow">
      <h2 class="card-title mb-4">{{ $t('account.received') }}</h2>
      <div class="overflow-x-auto">
        <table class="table w-full text-sm">
          <thead>
            <tr>
              <th class="py-3">{{ $t('account.height') }}</th>
              <th class="py-3">{{ $t('account.hash') }}</th>
              <th class="py-3">{{ $t('account.amount') }}</th>
              <th class="py-3">{{ $t('account.time') }}</th>
            </tr>
          </thead>
          <tbody class="text-sm">
            <tr v-if="recentReceived.length === 0">
              <td colspan="10">
                <div class="text-center">{{ $t('account.no_transactions') }}</div>
              </td>
            </tr>
            <tr v-for="(v, index) in recentReceived" :key="index">
              <td class="text-sm py-3">
                <RouterLink
                  :to="`/${chain}/block/${v.height}`"
                  class="text-primary dark:invert"
                  >{{ v.height }}</RouterLink
                >
              </td>
              <td class="py-3" style="max-width: 200px">
                <div class="flex min-w-0 items-center gap-1">
                <RouterLink
                  :to="`/${chain}/tx/${v.txhash}`"
                  class="truncate text-primary dark:invert"
                >
                  {{ v.txhash }}
                </RouterLink>
                <button type="button" class="btn btn-ghost btn-xs shrink-0" :aria-label="copiedTxHash === v.txhash ? 'Transaction hash copied' : 'Copy transaction hash'" @click="copyTxHash(v.txhash)"><Icon :icon="copiedTxHash === v.txhash ? 'mdi-check' : 'mdi-content-copy'" class="h-4 w-4" /></button>
                </div>
              </td>
              <td class="flex items-center py-3">
                <div class="mr-2">
                  {{ mapAmount(v.events)?.join(', ') }}
                </div>
                <Icon v-if="v.code === 0" icon="mdi-check" class="text-success text-lg" />
                <Icon v-else icon="mdi-multiply" class="text-error text-lg" />
              </td>
              <td class="py-3">
                {{ format.toLocaleDate(v.timestamp) }}
                <span class="text-xs">({{ format.toDay(v.timestamp, 'from') }})</span>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>

    <!-- Account -->
    <div class="bg-base-100 px-4 pt-3 pb-4 rounded mb-4 shadow">
      <h2 class="card-title mb-4">{{ $t('account.acc') }}</h2>
      <div class="overflow-hidden rounded-lg">
        <table class="table w-full text-sm">
          <tbody>
            <template v-for="(value, key) in account" :key="key">
              <template v-if="key === 'pub_key' && value && typeof value === 'object'">
                <tr>
                  <td class="w-1/5 capitalize">Pub Key Type</td>
                  <td>{{ value['@type'] }}</td>
                </tr>
                <tr>
                  <td class="w-1/5 capitalize">Pub Key</td>
                  <td>
                    <div class="flex items-center gap-2">
                      <span class="break-all">{{ value.key }}</span>
                      <button
                        type="button"
                        class="btn btn-circle btn-ghost btn-xs shrink-0"
                        :aria-label="publicKeyCopied ? 'Public key copied' : 'Copy public key'"
                        :title="publicKeyCopied ? 'Copied' : 'Copy public key'"
                        @click="copyPublicKey(value.key)"
                      >
                        <Icon :icon="publicKeyCopied ? 'mdi-check' : 'mdi-content-copy'" class="h-4 w-4" />
                      </button>
                    </div>
                  </td>
                </tr>
              </template>
              <tr v-else-if="key === 'address'">
                <td class="w-1/5 capitalize">Address</td>
                <td>
                  <div class="flex items-center gap-2">
                    <span class="break-all">{{ value }}</span>
                    <button
                      type="button"
                      class="btn btn-circle btn-ghost btn-xs shrink-0"
                      :aria-label="addressCopied ? 'Address copied' : 'Copy address'"
                      :title="addressCopied ? 'Copied' : 'Copy address'"
                      @click="copyAddress"
                    >
                      <Icon :icon="addressCopied ? 'mdi-check' : 'mdi-content-copy'" class="h-4 w-4" />
                    </button>
                  </div>
                </td>
              </tr>
              <tr v-else>
                <td class="w-1/5 capitalize">{{ String(key).replaceAll('_', ' ') }}</td>
                <td><DynamicComponent :value="value" /></td>
              </tr>
            </template>
          </tbody>
        </table>
      </div>
    </div>
  </div>
  <div v-else class="text-no text-sm">{{ $t('account.error') }}</div>
</template>

<route>
{
  meta: { titleKey: 'account.acc', remountOnPathChange: true }
}
</route>
