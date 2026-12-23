import test from 'node:test';
import assert from 'node:assert/strict';
import { supplyRows } from '../src/libs/supply.ts';

const coin = (denom, amount = '12345678901234567890000001') => ({
  denom,
  amount,
});
const listed = {
  base: 'uxion',
  symbol: 'VERONA',
  exponent: '6',
  logo_URIs: { svg: '/verona.png' },
};
const bank = (base, display = 'COIN', exponent = 6) => ({
  base,
  display,
  symbol: display,
  name: 'Coin',
  denom_units: [{ denom: display, exponent }],
});

test('app takes priority over conflicting chain labels, including exact icons and amounts', () => {
  const [row] = supplyRows(
    [coin('uxion')],
    [listed],
    [bank('uxion', 'XION', 3)]
  );
  assert.equal(row.source, 'app');
  assert.equal(row.amount, '12,345,678,901,234,567,890.000001');
  assert.equal(row.symbol, 'VERONA');
  assert.equal(row.display, 'XION');
  assert.equal(row.logo, '/verona.png');
  const plain = { ...listed, logo_URIs: { png: '/x.png' } };
  assert.equal(supplyRows([coin('uxion')], [plain], [])[0].logo, '/x.png');
});
test('distinct bases keep separate rows even with identical tickers', () => {
  const factory = 'factory/owner/uxion';
  const rows = supplyRows(
    [coin(factory, '1'), coin('uxion', '0')],
    [{ ...listed, logo_URIs: undefined }],
    [bank(factory, 'VERONA', 18)]
  );
  assert.deepEqual(
    rows.map((r) => [r.base, r.source, r.amount]),
    [
      ['uxion', 'app', '0'],
      [factory, 'chain', '0.000000000000000001'],
    ]
  );
  assert.equal(
    supplyRows([coin('uxion')], [], [bank(factory)])[0].source,
    'raw'
  );
});
test('bank must define a matching display unit, including real zero-decimal assets', () => {
  const unit = bank('utea', 'TEA', 0);
  const raw = bank('factory/maker/share', 'factory/maker/share', 0);
  const ibc = bank('ibc/123', 'transfer/channel-2/uosmo', 0);
  const ticket = { ...bank('ticket', 'ticket', 0), symbol: 'TIX' };
  const rows = supplyRows(
    [coin(ibc.base), coin(raw.base), coin('utea', '4'), coin('ticket', '7')],
    [],
    [unit, raw, ibc, ticket]
  );
  assert.deepEqual(
    rows.map((r) => r.symbol),
    ['TEA', 'TIX', 'IBC', 'share']
  );
  assert.deepEqual(
    rows.map((r) => r.source),
    ['chain', 'chain', 'raw', 'raw']
  );
  assert.equal(rows[0].amount, '4');
  assert.equal(rows[2].amount, '12,345,678,901,234,567,890,000,001');
  assert.equal(
    supplyRows([coin('utea')], [], [{ ...unit, symbol: ' ' }])[0].symbol,
    'TEA'
  );
  assert.deepEqual(supplyRows([], [], []), []);
});
test('raw, absent, ambiguous and malformed metadata cannot infer a display amount', () => {
  const unit = bank('denom', 'denom', 0);
  for (const data of [
    [],
    [unit],
    [unit, unit],
    [{ ...unit, symbol: '' }],
    [{ ...unit, display: '' }],
    [{ ...unit, display: 'MISSING' }],
    [bank('denom', 'C', -1)],
    [bank('denom', 'C', 256)],
    [bank('denom', 'C', 1.2)],
    [{ ...unit, denom_units: [...unit.denom_units, ...unit.denom_units] }],
  ]) {
    const [row] = supplyRows([coin('denom', '12345')], [], data);
    assert.equal(row.source, 'raw');
    assert.equal(row.amount, '12,345');
  }
  const [row] = supplyRows([coin('uxion')], [listed, listed], []);
  assert.equal(row.source, 'raw');
});
test('reject invalid supply and broken local listings', () => {
  for (const value of [coin(''), coin('ok', '-1'), coin('uxion', '1.1')])
    assert.throws(() => supplyRows([value], [], []), /supply/);
  for (const bad of [
    { symbol: '' },
    { exponent: '' },
    { exponent: 'no' },
    { exponent: '256' },
  ])
    assert.throws(
      () => supplyRows([coin('uxion')], [{ ...listed, ...bad }], []),
      /app asset/
    );
});

test('same-named factory assets sort by issuer without merging balances', () => {
  const rows = supplyRows(
    [coin('factory/b/share', '1'), coin('factory/a/share', '2')],
    [],
    []
  );
  assert.deepEqual(
    rows.map((r) => r.amount),
    ['2', '1']
  );
});
