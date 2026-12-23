<script lang="ts" setup>
import type { PropType } from 'vue';

const props = defineProps({
  blocks: { type: Array as PropType<{ height: string; color: string }[]> },
});
</script>
<template>
  <div class="flex gap-0.5">
    <div class="cursor-default" v-for="(item, index) in blocks" :key="index">
      <div class="tooltip" :data-tip="item.height" :class="item.color" style="width: 3px">&nbsp;</div>
    </div>
  </div>
</template>

<style scoped>
/* Keep block labels inside the screen on narrow devices. */
@media (max-width: 380px) {
  .cursor-default:nth-child(-n+5) .tooltip::before { left: 0; transform: none; }
  .cursor-default:nth-last-child(-n+5) .tooltip::before { left: auto; right: 0; transform: none; }
}
</style>
