import type { RouteRecordRaw } from 'vue-router';

// Links from before the rebrand use /xion/…, which no longer names a configured chain.
export const legacyXionRoute: RouteRecordRaw = {
  path: '/xion/:rest(.*)*',
  redirect: (to) => ({
    path: to.path.replace(/^\/xion(?=\/|$)/i, '/verona'),
    query: to.query,
    hash: to.hash,
  }),
};
