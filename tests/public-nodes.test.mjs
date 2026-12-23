import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  classifyNode,
  publicEndpoints,
  checkNode,
} from '../src/libs/public-nodes.ts';

const node = {
  node_info: { network: 'test' },
  validator_info: { voting_power: '0' },
  sync_info: { catching_up: false, latest_block_height: '9007199254740993' },
};

test('public endpoints normalize addresses, prefer configured providers and do not accept private URL data', () => {
  const item = { address: 'https://example.org/rpc', provider: 'Test' };
  assert.deepEqual(
    publicEndpoints([item, { address: 'https://EXAMPLE.org:443/rpc//' }]),
    [item]
  );
  for (const url of [
    'http://a.org',
    'https://u@a.org',
    'https://:p@a.org',
    'https://a.org?k',
    'https://a.org/#x',
  ])
    assert.throws(() => publicEndpoints([{ address: url }]));
});
test('Verona separates wallet RPCs from public status checks on both networks', () => {
  for (const [name, walletCount, publicCount] of [
    ['mainnet', 1, 7],
    ['testnet', 3, 4],
  ]) {
    const config = JSON.parse(readFileSync('chains/' + name + '/verona.json'));
    assert.equal(config.rpc.length, walletCount);
    const endpoints = publicEndpoints([...config.rpc, ...config.uptime_rpc]);
    assert.equal(endpoints.length, publicCount);
    assert.equal(
      endpoints.every(
        (node) => node.address.includes('testnet') === (name === 'testnet')
      ),
      true
    );
  }
});
test('only nodes with zero voting power on this chain are displayed as public RPCs', () => {
  assert.deepEqual(classifyNode('test', node), {
    state: 'synced',
    height: '9007199254740993',
  });
  assert.equal(
    classifyNode('test', {
      ...node,
      validator_info: { voting_power: 0 },
      sync_info: { ...node.sync_info, catching_up: true },
    }).state,
    'syncing'
  );
  assert.equal(classifyNode('other', node).state, 'wrongChain');
  assert.equal(
    classifyNode('test', { ...node, validator_info: { voting_power: '50' } })
      .state,
    'validator'
  );
  for (const bad of [
    undefined,
    {},
    { node_info: node.node_info },
    { ...node, validator_info: {} },
    { ...node, sync_info: undefined },
    { ...node, sync_info: {} },
    { ...node, sync_info: { latest_block_height: '45' } },
    { ...node, validator_info: { voting_power: [0] } },
  ])
    assert.deepEqual(classifyNode('test', bad), { state: 'unverified' });
});
test('read-only RPC status requests omit credentials and report failed checks as unverified', async (t) => {
  const controller = new AbortController();
  const get = t.mock.method(globalThis, 'fetch', async () =>
    Response.json({ result: node })
  );
  const read = () =>
    checkNode('https://example.org', 'test', controller.signal);
  assert.equal((await read()).state, 'synced');
  const [url, init] = get.mock.calls[0].arguments;
  assert.equal(url, 'https://example.org/status');
  assert.equal(init.credentials, 'omit');
  assert.equal(init.signal, controller.signal);
  get.mock.mockImplementation(async () => new Response(null, { status: 429 }));
  assert.equal((await read()).state, 'unverified');
  get.mock.mockImplementation(async () => {
    throw new TypeError('blocked');
  });
  assert.equal((await read()).state, 'unverified');
});
