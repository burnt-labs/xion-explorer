<script setup lang="ts">
import { Icon } from '@iconify/vue';
</script>

<template>
  <label
    for="VeronaConnectWallet"
    class="btn btn-sm btn-primary m-1 lowercase truncate !inline-flex text-xs md:!text-sm"
    role="button"
    tabindex="0"
    aria-haspopup="dialog"
    :aria-label="$t('account.connect_wallet')"
    :title="$t('account.connect_wallet')"
    @keydown.enter.prevent="($event.currentTarget as HTMLLabelElement).click()"
    @keydown.space.prevent="($event.currentTarget as HTMLLabelElement).click()"
  >
    <Icon icon="mdi:wallet" aria-hidden="true" />
    <span class="ml-1 hidden md:block">Wallet</span>
  </label>
</template>
