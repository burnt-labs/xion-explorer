import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';

test('every validator logo is scoped to a chain, operator and identity, with no stale asset files', () => {
  const paths = new Set();
  for (const network of ['mainnet', 'testnet']) {
    const chain = JSON.parse(
      readFileSync('chains/' + network + '/verona.json')
    );
    const map = Object.entries(chain.validator_logos);
    assert.ok(map.length);
    for (const [key, path] of map) {
      assert.match(key, /^xionvaloper1[a-z0-9]+:[A-Z0-9]*$/);
      assert.match(path, /^\/validator-icons\/[a-f0-9]{16}\.(jpg|png|gif)$/);
      const file = readFileSync('public' + path);
      const digest = createHash('sha256')
        .update(file)
        .digest('hex')
        .slice(0, 16);
      assert.equal(path.split('/').pop().split('.')[0], digest);
      paths.add(path);
    }
  }
  assert.deepEqual(
    paths,
    new Set(
      readdirSync('public/validator-icons').map(
        (name) => '/validator-icons/' + name
      )
    )
  );
});
