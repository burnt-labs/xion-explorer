import assert from 'node:assert/strict';
import test from 'node:test';
import { networkSection } from '../src/libs/verona-network.ts';

const sections = {
  staking: 'staking',
  governance: 'gov',
  blocks: 'block',
  tx: 'tx',
  supply: 'supply',
  ibc: 'ibc/connection',
  cosmwasm: 'cosmwasm',
  parameters: 'params',
};
const features = Object.keys(sections);
const routes = [
  { path: '/:chain/account/:address', meta: {} },
  { path: '/wallet', meta: { i18n: 'wallet' } },
  { path: '/:chain/block/:height', meta: { i18n: 'blocks' } },
  ...Object.entries(sections).map(([i18n, path]) => ({
    path: '/:chain/' + path,
    meta: { i18n },
  })),
];
const home = { path: '/', title: 'account.acc' };

for (const [feature, path] of Object.entries(sections)) {
  test('network switch opens the public ' + feature + ' list', () => {
    for (const suffix of ['', '?q=example#view', '/record?connect=true']) {
      const current = '/verona/' + path + suffix;
      assert.deepEqual(networkSection(current, routes, features), {
        path: '/verona/' + path,
        title: 'module.' + feature,
      });
    }
  });
}

test('an account belongs to the destination wallet', () => {
  for (const path of ['/verona', '/verona/account/demo?connect=true', '/']) {
    assert.deepEqual(networkSection(path, routes, features), home);
  }
});

test('disabled sections and partial names do not select public routes', () => {
  assert.deepEqual(networkSection('/verona/tx', routes, []), home);
  assert.deepEqual(networkSection('/verona/tx', routes, undefined), home);
  assert.deepEqual(networkSection('/verona/tx-extra', routes, features), home);
});
