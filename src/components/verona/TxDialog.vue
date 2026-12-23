<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { coin, GasPrice, type StdFee } from '@cosmjs/stargate';
import type { EncodeObject, OfflineSigner } from '@cosmjs/proto-signing';
import { fromBech32, toUtf8 } from '@cosmjs/encoding';
import { useBlockchain, useStakingStore } from '@/stores';
import { formatSeconds } from '@/libs/utils';
import { useWalletStore } from '@/stores/verona/useWalletStore';
import { getAbstraxionSigningClient } from '@/services/abstraxion';
import {
  connectCosmWasmSigningClient,
  connectStargateSigningClient,
  estimateFee,
  walletSigner,
  type WalletProvider,
} from '@/libs/wallet-signing';
import type { Validator } from '@/types';
import { useI18n } from 'vue-i18n';

type DelegatedValidator = {
  address: string;
  balance: { amount: string; denom: string };
  validator: Validator;
};

const props = defineProps<{
  type: string;
  sender: string;
  endpoint: string;
  params: string;
  hdPath?: string;
  registryName?: string;
  visible: boolean;
}>();
const emit = defineEmits<{
  close: [];
  view: [event: { detail: { eventType: string; hash: string } }];
  confirmed: [result: unknown];
  failed: [message: string];
}>();
const chain = useBlockchain();
const stakingStore = useStakingStore();
const wallet = useWalletStore();
const { t } = useI18n();
const recipient = ref('');
const amount = ref<string | number>('');
const denom = ref('');
const amountDenom = ref('');
const validator = ref('');
const destinationValidator = ref('');
const activeValidatorsOnly = ref(true);
const validators = ref<Validator[]>([]);
const delegatedValidators = ref<DelegatedValidator[]>([]);
const sourceValidatorInfo = ref<Validator | null>(null);
const voteOption = ref(1);
const contract = ref('');
const message = ref('{}');
const memo = ref('');
const advanced = ref(false);
const feeAmount = ref('2000');
const gas = ref('400000');
const broadcastMode = ref('sync');
const busy = ref(false);
const balances = ref<{ amount: string; denom: string }[]>([]);
const stakingDenom = ref('');
const delegatedBalance = ref<{ amount: string; denom: string } | null>(null);
const error = ref('');
const result = ref('');

const params = computed<Record<string, any>>(() => {
  try { return JSON.parse(props.params || '{}'); } catch { return {}; }
});
const hasPresetSourceValidator = computed(() => Boolean(params.value.validator_address));
const assets = computed(() => chain.current?.assets || []);
const selectedAsset = computed(() => assets.value.find((asset) => asset.base === denom.value) || assets.value[0]);
const amountUnits = computed(() => [...(selectedAsset.value?.denom_units || [])].sort((a, b) => Number(b.exponent) - Number(a.exponent)));
const selectedUnit = computed(() => amountUnits.value.find((unit) => unit.denom === amountDenom.value) || amountUnits.value[0]);
const title = computed(() => {
  const stakingTitleKeys: Record<string, string> = {
    delegate: 'account.btn_delegate',
    redelegate: 'account.btn_redelegate',
    unbond: 'account.btn_unbond',
    withdraw: params.value.validator_address ? 'account.claim_rewards' : 'account.claim_all_rewards',
    withdraw_commission: 'account.withdraw_commission',
  };
  const stakingTitleKey = stakingTitleKeys[props.type];
  return stakingTitleKey ? t(stakingTitleKey) : props.type.replace(/^wasm_/, '').replaceAll('_', ' ').replace(/\b\w/g, (c) => c.toUpperCase());
});
const isBulkWithdraw = computed(() => props.type === 'withdraw' && !params.value.validator_address);
const isAmountAction = computed(() => ['send', 'delegate', 'redelegate', 'unbond', 'deposit'].includes(props.type));
const isWasmExecute = computed(() => props.type === 'wasm_execute_contract');
const isStakingAmountAction = computed(() => ['delegate', 'redelegate', 'unbond'].includes(props.type));
const available = computed(() => {
  if (props.type === 'redelegate' || props.type === 'unbond') return delegatedBalance.value?.amount || '0';
  return balances.value.find((balance) => balance.denom === denom.value)?.amount || '0';
});
const validatorOptions = computed(() => validators.value.slice().sort(
  (a, b) => Number(b.delegator_shares) - Number(a.delegator_shares)
));
const recipientIsValid = computed(() => {
  const value = recipient.value.trim();
  if (!value) return false;
  try {
    const decoded = fromBech32(value);
    return decoded.prefix === chain.current?.bech32Prefix && decoded.data.length > 0;
  } catch {
    return false;
  }
});
const recipientError = computed(() => recipient.value.trim() && !recipientIsValid.value
  ? `Enter a valid ${chain.current?.bech32Prefix || 'account'} address.`
  : '');
const submitDisabled = computed(() => {
  if (busy.value) return true;
  const numericAmount = Number(String(amount.value).replaceAll(',', ''));
  if (props.type === 'send') {
    return !recipientIsValid.value || !Number.isFinite(numericAmount) || numericAmount <= 0;
  }
  if (props.type === 'delegate') {
    return !stakingDenom.value || !validators.value.some(entry => entry.operator_address === validator.value)
      || !Number.isFinite(numericAmount) || numericAmount <= 0;
  }
  if (props.type === 'unbond') {
    return !validator.value || !delegatedBalance.value || !Number.isFinite(numericAmount) || numericAmount <= 0;
  }
  if (props.type === 'redelegate') {
    return !validator.value || !destinationValidator.value || !delegatedBalance.value || !Number.isFinite(numericAmount) || numericAmount <= 0;
  }
  if (isBulkWithdraw.value) return wallet.rewards.rewards.length === 0;
  return false;
});

function validatorLabel(entry: Validator) {
  const commission = Number(entry.commission?.commission_rates?.rate || 0) * 100;
  const inactive = entry.status === 'BOND_STATUS_BONDED' ? '' : ' — Inactive';
  return `${entry.description?.moniker || entry.operator_address} (${commission.toLocaleString('en-US', { maximumFractionDigits: 2 })}%)${inactive}`;
}

function selectSourceValidator(address: string) {
  const source = delegatedValidators.value.find((entry) => entry.address === address);
  sourceValidatorInfo.value = source?.validator || null;
  delegatedBalance.value = source?.balance || null;
  amount.value = '';
}

async function loadValidators() {
  if (!['delegate', 'redelegate'].includes(props.type)) return;
  const statuses = activeValidatorsOnly.value
    ? ['BOND_STATUS_BONDED']
    : ['BOND_STATUS_BONDED', 'BOND_STATUS_UNBONDING', 'BOND_STATUS_UNBONDED'];
  const responses = await Promise.all(statuses.map(async (status) => {
    const query = new URLSearchParams({ status, 'pagination.limit': '500' });
    const response = await fetch(`${props.endpoint}/cosmos/staking/v1beta1/validators?${query}`);
    if (!response.ok) throw new Error(`Unable to load validators (${response.status})`);
    return response.json() as Promise<{ validators?: Validator[] }>;
  }));
  validators.value = responses.flatMap((response) => response.validators || []);
}

async function loadBalances() {
  if (!props.endpoint || !props.sender) {
    balances.value = [];
    return;
  }
  const response = await fetch(`${props.endpoint}/cosmos/bank/v1beta1/balances/${props.sender}`);
  if (!response.ok) throw new Error(`Unable to load balances (${response.status})`);
  const body = await response.json() as { balances?: { amount: string; denom: string }[] };
  balances.value = body.balances || [];
}

async function loadStakingContext() {
  if (!isStakingAmountAction.value) return;
  const paramsResponse = await fetch(`${props.endpoint}/cosmos/staking/v1beta1/params`);
  if (!paramsResponse.ok) throw new Error(`Unable to load staking parameters (${paramsResponse.status})`);
  const staking = await paramsResponse.json() as { params?: { bond_denom?: string } };
  const bondDenom = staking.params?.bond_denom;
  if (!bondDenom) throw new Error('Staking bond denomination is unavailable');
  stakingDenom.value = bondDenom;
  denom.value = bondDenom;

  if (props.type !== 'redelegate' && props.type !== 'unbond') return;
  const delegationResponse = await fetch(`${props.endpoint}/cosmos/staking/v1beta1/delegations/${props.sender}`);
  if (!delegationResponse.ok) throw new Error(`Unable to load bonded amount (${delegationResponse.status})`);
  const delegationBody = await delegationResponse.json() as {
    delegation_responses?: Array<{
      delegation?: { validator_address?: string };
      balance?: { amount: string; denom: string };
    }>;
  };
  const sources = await Promise.all((delegationBody.delegation_responses || []).map(async (entry) => {
    const address = entry.delegation?.validator_address;
    const balance = entry.balance;
    if (!address || !balance || balance.denom !== bondDenom || Number(balance.amount) <= 0) return null;
    const validatorResponse = await fetch(`${props.endpoint}/cosmos/staking/v1beta1/validators/${address}`);
    if (!validatorResponse.ok) throw new Error(`Unable to load source validator (${validatorResponse.status})`);
    const validatorBody = await validatorResponse.json() as { validator?: Validator };
    if (!validatorBody.validator) throw new Error('Source validator is unavailable');
    return { address, balance, validator: validatorBody.validator };
  }));
  delegatedValidators.value = sources.filter((entry): entry is DelegatedValidator => Boolean(entry));

  const sourceValidator = params.value.validator_address;
  if (sourceValidator) {
    validator.value = sourceValidator;
    selectSourceValidator(sourceValidator);
    if (!delegatedBalance.value) throw new Error('Bonded staking balance is unavailable');
  }
}

function assetExponent(asset = selectedAsset.value) {
  return Math.max(...(asset?.denom_units || []).map((unit) => Number(unit.exponent)), 0);
}
function displayAmount(raw: string, power = Number(selectedUnit.value?.exponent ?? assetExponent())) {
  const value = Number(raw) / 10 ** power;
  return Number.isFinite(value) ? value.toLocaleString('en-US', { maximumFractionDigits: power }) : '0';
}
function inputAmount(raw: string, power = Number(selectedUnit.value?.exponent ?? assetExponent())) {
  const value = Number(raw) / 10 ** power;
  return Number.isFinite(value) ? value.toLocaleString('en-US', { maximumFractionDigits: power, useGrouping: false }) : '0';
}
function displayAssetAmount(raw: string, asset: typeof selectedAsset.value) {
  return displayAmount(raw, assetExponent(asset));
}
function unitName(denomValue: string) {
  return selectedAsset.value?.denom_aliases?.[denomValue] || denomValue;
}
function baseAmount() {
  const numeric = Number(String(amount.value).replaceAll(',', ''));
  if (!Number.isFinite(numeric) || numeric <= 0) throw new Error('Enter a valid amount');
  return String(Math.round(numeric * 10 ** Number(selectedUnit.value?.exponent || 0)));
}
function fillAvailable() { amount.value = inputAmount(available.value); }

watch(denom, () => {
  amountDenom.value = amountUnits.value[0]?.denom || denom.value;
  amount.value = '';
});

watch(activeValidatorsOnly, () => {
  if (props.visible) void loadValidators().catch((cause) => {
    error.value = cause instanceof Error ? cause.message : String(cause);
  });
});

watch(() => [props.visible, props.params] as const, ([visible]) => {
  if (!visible) return;
  const initial = params.value;
  recipient.value = initial.recipient || '';
  validator.value = initial.validator_address || '';
  destinationValidator.value = initial.validator_dst_address || '';
  activeValidatorsOnly.value = true;
  contract.value = initial.contract || '';
  message.value = JSON.stringify(initial.execution || {}, null, 2);
  denom.value = assets.value[0]?.base || '';
  amountDenom.value = amountUnits.value[0]?.denom || denom.value;
  amount.value = '';
  error.value = '';
  result.value = '';
  delegatedBalance.value = null;
  delegatedValidators.value = [];
  sourceValidatorInfo.value = null;
  void Promise.all([loadBalances(), loadStakingContext(), loadValidators()]).catch((cause) => {
    error.value = cause instanceof Error ? cause.message : String(cause);
  });
});

// The signer for a connected browser wallet, and how to release it. A Ledger
// connected directly (the dialog's Ledger option records `LedgerUSB`) signs on
// the device over WebUSB; every other wallet signs through Keplr. The Ledger
// modules load only when a Ledger is used, the transport first: it installs
// the `Buffer` global the Ledger libraries expect.
async function signer(sender: string): Promise<{ signer: OfflineSigner; release: () => Promise<void> }> {
  const connected = wallet.connectedWallet;
  if (connected?.wallet === 'LedgerUSB') {
    const { openLedgerTransport } = await import('@/libs/ledger-transport');
    const transport = await openLedgerTransport();
    try {
      const { ledgerSigner } = await import('@/libs/ledger-signing');
      const device = await ledgerSigner(transport, {
        hdPath: connected.hdPath || chain.defaultHDPath,
        prefix: chain.current?.bech32Prefix || 'xion',
        address: sender,
      });
      return { signer: device, release: () => transport.close() };
    } catch (cause) {
      await transport.close();
      throw cause;
    }
  }
  const keplr = await walletSigner((window as any).keplr as WalletProvider | undefined, chain.current?.chainId);
  return { signer: keplr, release: async () => {} };
}

async function submit() {
  busy.value = true;
  error.value = '';
  result.value = '';
  let release = async () => {};
  try {
    // Every configured RPC, in order: the first is preferred, the rest are
    // fallbacks when it fails (see FailoverRpcClient).
    const rpcs = (chain.current?.endpoints?.rpc || []).map((x) => x.address).filter(Boolean);
    if (!rpcs.length) throw new Error('RPC endpoint is unavailable');
    const sender = props.sender || wallet.currentAddress;
    if (!sender) throw new Error('Connect a wallet first');
    const isAbstractAccount = wallet.connectedWallet?.connectionType === 'oauth';
    const abstractClient = isAbstractAccount ? await getAbstraxionSigningClient() : undefined;
    let offlineSigner: OfflineSigner | undefined;
    if (!isAbstractAccount) ({ signer: offlineSigner, release } = await signer(sender));
    const gasPrice = GasPrice.fromString(`0.001${assets.value[0]?.base || 'uxion'}`);
    const funds = () => coin(baseAmount(), denom.value);
    let messages: EncodeObject[];
    if (isWasmExecute.value) messages = [{ typeUrl: '/cosmwasm.wasm.v1.MsgExecuteContract', value: { sender, contract: contract.value, msg: toUtf8(message.value), funds: [] } }];
    else if (props.type === 'send') messages = [{ typeUrl: '/cosmos.bank.v1beta1.MsgSend', value: { fromAddress: sender, toAddress: recipient.value, amount: [funds()] } }];
    else if (props.type === 'delegate') messages = [{ typeUrl: '/cosmos.staking.v1beta1.MsgDelegate', value: { delegatorAddress: sender, validatorAddress: validator.value, amount: funds() } }];
    else if (props.type === 'unbond') messages = [{ typeUrl: '/cosmos.staking.v1beta1.MsgUndelegate', value: { delegatorAddress: sender, validatorAddress: validator.value, amount: funds() } }];
    else if (props.type === 'redelegate') messages = [{ typeUrl: '/cosmos.staking.v1beta1.MsgBeginRedelegate', value: { delegatorAddress: sender, validatorSrcAddress: validator.value, validatorDstAddress: destinationValidator.value, amount: funds() } }];
    else if (props.type === 'withdraw') {
      const validators = validator.value ? [validator.value] : wallet.rewards.rewards.map((reward) => reward.validator_address);
      messages = validators.map((address) => ({ typeUrl: '/cosmos.distribution.v1beta1.MsgWithdrawDelegatorReward', value: { delegatorAddress: sender, validatorAddress: address } }));
    } else if (props.type === 'withdraw_commission') messages = [{ typeUrl: '/cosmos.distribution.v1beta1.MsgWithdrawValidatorCommission', value: { validatorAddress: validator.value } }];
    else if (props.type === 'vote') messages = [{ typeUrl: '/cosmos.gov.v1beta1.MsgVote', value: { proposalId: BigInt(params.value.proposal_id), voter: sender, option: voteOption.value } }];
    else if (props.type === 'deposit') messages = [{ typeUrl: '/cosmos.gov.v1beta1.MsgDeposit', value: { proposalId: BigInt(params.value.proposal_id), depositor: sender, amount: [funds()] } }];
    else throw new Error(`${title.value} is not implemented in the native transaction dialog`);
    const customFee: StdFee | undefined = advanced.value
      ? { amount: [coin(feeAmount.value, assets.value[0]?.base || 'uxion')], gas: gas.value }
      : undefined;
    let response;
    if (abstractClient) {
      // xion.js applies its own gas margin and the treasury fee grant.
      response = await abstractClient.signAndBroadcast(sender, messages, customFee || 'auto', memo.value);
    } else {
      const client = isWasmExecute.value
        ? await connectCosmWasmSigningClient(rpcs, offlineSigner!, gasPrice)
        : await connectStargateSigningClient(rpcs, offlineSigner!, gasPrice);
      // Not CosmJS `auto` (simulated x1.4): too little for small txs on xion.
      const fee = customFee || await estimateFee(client, sender, messages, memo.value, gasPrice);
      response = await client.signAndBroadcast(sender, messages, fee, memo.value);
    }
    if (!response) return;
    if ('code' in response && response.code !== 0) throw new Error(response.rawLog || `Transaction failed with code ${response.code}`);
    result.value = 'transactionHash' in response ? response.transactionHash : '';
    await wallet.loadMyAsset();
    emit('confirmed', response);
    emit('close');
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : String(cause);
    emit('failed', message);
    emit('close');
  } finally {
    busy.value = false;
    await release().catch(() => {});
  }
}
</script>

<template>
  <div v-if="visible" class="modal modal-open" role="dialog" aria-modal="true" :aria-label="title">
    <div class="modal-box max-w-lg">
      <div class="flex items-center justify-between">
        <h2 class="text-xl font-semibold">{{ title }}</h2>
        <button class="btn btn-circle btn-ghost btn-sm" aria-label="Close" @click="emit('close')">✕</button>
      </div>
      <p v-if="type === 'withdraw'" class="mt-3 text-sm">{{ t('account.restake_hint') }}</p>
      <p v-if="type === 'redelegate'" class="mt-3 text-sm">{{ t('account.move_hint') }}</p>
      <p v-if="type === 'unbond' && stakingStore.params.unbonding_time" class="mt-3 text-sm">
        {{ t('account.unbond_period') }} · {{ formatSeconds(stakingStore.params.unbonding_time) }}
      </p>
      <div class="mt-5">
        <div class="form-control"><label class="label"><span class="label-text">Sender</span></label><input :value="sender" class="input border !border-gray-300 dark:!border-gray-600" /></div>
        <div v-if="isAmountAction && !isStakingAmountAction" class="form-control"><label class="label"><span class="label-text">Balances</span></label><select v-model="denom" class="select select-bordered"><option value="">Select a token</option><option v-for="asset in assets" :key="asset.base" :value="asset.base">{{ asset.symbol }} {{ displayAssetAmount(balances.find((b) => b.denom === asset.base)?.amount || '0', asset) }}</option></select></div>
        <div v-if="type === 'send'" class="form-control"><label class="label"><span class="label-text">Recipient</span></label><input v-model.trim="recipient" class="input border border-gray-300 dark:border-gray-600" :class="{ '!border-error': recipientError }" aria-describedby="send-recipient-error" /><p v-if="recipientError" id="send-recipient-error" class="mt-1 text-sm text-error">{{ recipientError }}</p></div>
        <div v-if="type === 'delegate'" class="form-control"><label class="label"><span class="label-text">Validator</span><span class="flex items-center gap-2"><input v-model="activeValidatorsOnly" type="checkbox" class="checkbox checkbox-sm checkbox-primary" /><span class="label-text">Active Only</span></span></label><select v-model="validator" class="select select-bordered"><option value="">Select a validator</option><option v-for="entry in validatorOptions" :key="entry.operator_address" :value="entry.operator_address">{{ validatorLabel(entry) }}</option></select></div>
        <div v-if="(type === 'withdraw' && !isBulkWithdraw) || type === 'withdraw_commission'" class="form-control"><label class="label"><span class="label-text">Validator</span></label><input v-model.trim="validator" class="input border border-gray-300 dark:border-gray-600" /></div>
        <div v-if="type === 'redelegate' || type === 'unbond'" class="form-control"><label class="label"><span class="label-text">Source Validator</span></label><input v-if="hasPresetSourceValidator" :value="sourceValidatorInfo ? validatorLabel(sourceValidatorInfo) : validator" class="input border border-gray-300" readonly /><select v-else v-model="validator" class="select select-bordered" @change="selectSourceValidator(validator)"><option value="">Select a delegated validator</option><option v-for="entry in delegatedValidators" :key="entry.address" :value="entry.address">{{ validatorLabel(entry.validator) }}</option></select></div>
        <div v-if="type === 'redelegate'" class="form-control"><label class="label"><span class="label-text">Destination Validator</span><span class="flex items-center gap-2"><input v-model="activeValidatorsOnly" type="checkbox" class="checkbox checkbox-sm checkbox-primary" /><span class="label-text">Active Only</span></span></label><select v-model="destinationValidator" class="select select-bordered"><option value="">Select a validator</option><option v-for="entry in validatorOptions" :key="entry.operator_address" :value="entry.operator_address" :disabled="entry.operator_address === validator">{{ validatorLabel(entry) }}</option></select></div>
        <div v-if="isAmountAction" class="form-control"><label class="label"><span class="label-text">Amount</span><button type="button" class="btn btn-primary btn-xs h-auto min-h-0 px-2 py-1 normal-case" @click="fillAvailable">{{ displayAmount(available) }} {{ unitName(amountDenom) }}</button></label><label class="input-group"><input v-model="amount" type="number" :placeholder="`Available: ${displayAmount(available)}`" class="input border border-gray-300 dark:border-gray-600 w-full" /><select v-model="amountDenom" class="select select-bordered"><option v-for="unit in amountUnits" :key="unit.denom" :value="unit.denom">{{ unitName(unit.denom) }}</option></select></label></div>
        <div v-if="type === 'vote'" class="form-control"><label class="label"><span class="label-text">Vote</span></label><select v-model="voteOption" class="select border border-gray-300 dark:border-gray-600"><option :value="1">Yes</option><option :value="2">Abstain</option><option :value="3">No</option><option :value="4">No with veto</option></select></div>
        <template v-if="isWasmExecute"><div class="form-control"><label class="label"><span class="label-text">Contract</span></label><input v-model.trim="contract" class="input border border-gray-300 dark:border-gray-600" /></div><div class="form-control"><label class="label"><span class="label-text">Message</span></label><textarea v-model="message" class="textarea border border-gray-300 dark:border-gray-600 font-mono" rows="8" /></div></template>
        <div :class="advanced ? '' : 'hidden'">
          <div class="form-control"><label class="label"><span class="label-text">Fees</span></label><label class="input-group"><input v-model="feeAmount" class="input border border-gray-300 flex-1" /><select class="select input border border-gray-300 w-[200px]"><option>{{ assets[0]?.base }}</option></select></label></div>
          <div class="form-control"><label class="label"><span class="label-text">Gas</span></label><input v-model="gas" type="number" class="input border border-gray-300" /></div>
          <div class="form-control"><label class="label"><span class="label-text">Memo</span></label><input v-model="memo" class="input border border-gray-300" placeholder="Memo" /></div>
          <div class="form-control"><label class="label"><span class="label-text">Broadcast Mode</span></label><select v-model="broadcastMode" class="select input border border-gray-300 w-[200px]"><option value="sync">Sync</option><option value="async">Async</option><option value="block">Block</option></select></div>
        </div>
      </div>
      <div class="modal-action flex justify-between items-center"><div class="flex items-center cursor-pointer"><input :id="`${type}-advance`" v-model="advanced" type="checkbox" class="checkbox checkbox-sm checkbox-primary mr-2" /><label :for="`${type}-advance`" class="cursor-pointer">Advanced</label></div><button class="btn btn-primary" :disabled="submitDisabled" @click="submit"><span v-if="busy" class="loading loading-spinner"></span>{{ busy ? 'Sending…' : isStakingAmountAction || type === 'withdraw' || type === 'withdraw_commission' ? title : 'Send' }}</button></div>
    </div>
    <button class="modal-backdrop" aria-label="Close" @click="emit('close')"></button>
  </div>
</template>
