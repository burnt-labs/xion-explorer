<script lang="ts">
const pictures = new Map<string, Promise<string>>();
</script>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useBlockchain, useStakingStore } from '@/stores';
import type { Validator } from '@/types';

const props = defineProps<{ validator: Validator }>();
const chain = useBlockchain();
const staking = useStakingStore();
const url = ref('');
const failed = ref(false);

function keybasePhoto(identity: string) {
  const cached = pictures.get(identity);
  if (cached) return cached;
  const request = staking.keybase(identity).then(data => {
    const pictures = data?.them;
    const photo = pictures?.length === 1 && pictures[0]?.pictures?.primary?.url;
    if (typeof photo !== 'string' || !photo.startsWith('https://s3.amazonaws.com/keybase_processed_uploads/'))
      throw new Error('No published Keybase photo');
    return photo;
  });
  pictures.set(identity, request);
  return request;
}

// Bind configured artwork to this chain, operator and advertised identity.
// A change of identity invalidates the old association immediately.
const identityKey = computed(() => props.validator.description?.identity?.trim().toUpperCase() ?? '');
const listedPhoto = computed(() =>
  chain.current?.validatorLogos?.[props.validator.operator_address + ':' + identityKey.value]
);

watch([listedPhoto, identityKey], async ([configured, identity], _, onCleanup) => {
  let current = true;
  onCleanup(() => { current = false; });
  failed.value = false;
  url.value = '';
  if (configured) {
    url.value = configured;
  } else if (identity && /^(?:[A-F0-9]{16}|[A-F0-9]{40})$/.test(identity)) {
    try {
      const photo = await keybasePhoto(identity);
      if (current) url.value = photo;
    } catch {
      pictures.delete(identity);
      if (current) failed.value = true;
    }
  }
}, { immediate: true });
</script>

<template>
  <span class="avatar inline-flex shrink-0 overflow-hidden" :data-operator="validator.operator_address">
    <img v-if="url && !failed" :key="url" :src="url" alt="" referrerpolicy="no-referrer"
      class="h-full w-full object-contain" @error="failed = true" />
  </span>
</template>
