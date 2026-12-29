import test from 'node:test';
import assert from 'node:assert/strict';
import { createMemoryHistory, createRouter } from 'vue-router';
import { legacyXionRoute } from '../src/router/legacy-links.ts';

const page = { template: '<div />' };
const router = createRouter({
  history: createMemoryHistory(),
  // The same shapes as the app: every page route starts with a chain parameter.
  routes: [
    { path: '/:chain', component: page },
    { path: '/:chain/account/:address', component: page },
    { path: '/:chain/staking', component: page },
    { path: '/:chain/tx/:hash', component: page },
    { path: '/:chain/supply/:denom', component: page },
    legacyXionRoute,
  ],
});

const open = async (path) => {
  await router.push('/verona/staking?start=1');
  await router.push(path);
  return router.currentRoute.value.fullPath;
};

test('old /xion links open the matching /verona page', async () => {
  assert.equal(await open('/xion'), '/verona');
  assert.equal(await open('/xion/staking'), '/verona/staking');
  assert.equal(
    await open('/xion/account/xion1abc'),
    '/verona/account/xion1abc'
  );
  assert.equal(router.currentRoute.value.params.chain, 'verona');
  assert.equal(router.currentRoute.value.params.address, 'xion1abc');
});

test('old links keep their query, fragment and encoded path segments', async () => {
  assert.equal(
    await open('/xion/tx/ABC?a=1&b=two#events'),
    '/verona/tx/ABC?a=1&b=two#events'
  );
  assert.equal(
    await open('/xion/supply/ibc%2FDEAD'),
    '/verona/supply/ibc%2FDEAD'
  );
  assert.equal(router.currentRoute.value.params.denom, 'ibc/DEAD');
});

test('current links and similar chain names are left alone', async () => {
  assert.equal(
    await open('/verona/account/xion1abc'),
    '/verona/account/xion1abc'
  );
  assert.equal(await open('/xionfoo'), '/xionfoo');
  assert.equal(await open('/xionfoo/staking'), '/xionfoo/staking');
});
