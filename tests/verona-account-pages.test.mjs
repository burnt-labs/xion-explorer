import test from 'node:test';
import assert from 'node:assert/strict';
import { accountPages } from '../src/libs/verona-account-pages.ts';

const rows = (page) => page.coins;
test('gather all balances, including pages after an empty filtered page', async () => {
  const keys = [];
  const read = async (key) => {
    keys.push(key);
    if (!key) return { coins: [1], pagination: { next_key: 'a+/=' } };
    if (key === 'a+/=') return { coins: [], pagination: { next_key: 'b' } };
    return { coins: [2, 3], pagination: { next_key: null } };
  };
  assert.deepEqual(await accountPages(read, rows), [1, 2, 3]);
  assert.deepEqual(keys, [undefined, 'a+/=', 'b']);
});
test('handle empty and unpaginated accounts', async () => {
  assert.deepEqual(await accountPages(async () => ({ coins: [] }), rows), []);
  const one = { coins: [1], pagination: { next_key: '' } };
  assert.deepEqual(await accountPages(async () => one, rows), [1]);
});
test('surface a later error or invalid cursor without returning partial totals', async () => {
  for (const next_key of [5, 'repeated']) {
    const read = async () => ({ coins: [2], pagination: { next_key } });
    await assert.rejects(accountPages(read, rows), /cursor/);
  }
  await assert.rejects(
    accountPages(async () => ({}), rows),
    /Incomplete/
  );
  await assert.rejects(
    accountPages(async (key) => {
      if (key) throw new Error('offline');
      return { coins: [1], pagination: { next_key: 'next' } };
    }, rows),
    /offline/
  );
});
