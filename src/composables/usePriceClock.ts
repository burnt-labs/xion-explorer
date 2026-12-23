import { onMounted, onUnmounted, ref } from 'vue';
import { useDashboard } from '@/stores';

// Both account views share the same store and the next scheduled refresh.
// The local clock also expires stale prices when a tab wakes up.
export function usePriceClock() {
  const dashboard = useDashboard();
  const now = ref(Date.now());
  let timer: number;
  function refresh() {
    now.value = Date.now();
    if (!document.hidden && dashboard.priceStatus !== 'testnet')
      dashboard.loadingPrices();
  }
  onMounted(() => {
    refresh();
    timer = window.setInterval(refresh, 15_000);
    document.addEventListener('visibilitychange', refresh);
  });
  onUnmounted(() => {
    window.clearInterval(timer);
    document.removeEventListener('visibilitychange', refresh);
  });
  return { dashboard, now };
}
