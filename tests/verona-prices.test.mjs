import test from 'node:test';
import assert from 'node:assert/strict';
import { freshQuote, fetchQuotes } from '../src/libs/verona-prices.ts';
import main from '../chains/mainnet/verona.json' with { type: 'json' };
import testnet from '../chains/testnet/verona.json' with { type: 'json' };

const quote = { usd: 0.0837, last_updated_at: Math.floor(Date.now() / 1000) };
const now = quote.last_updated_at * 1000;
const endpoint = main.price_url;

test('use Verona’s market and the exact verUSD base without assuming a peg', () => {
  assert.equal(new URL(endpoint).hostname, 'api.coingecko.com');
  assert.equal(testnet.price_url, undefined);
  for (const network of [main, testnet]) {
    assert.equal(
      network.assets.find((a) => a.base === 'uxion').coingecko_id,
      'verona'
    );
    const usd = network.assets.find(
      (a) =>
        a.base === 'factory/xion17grq736740r70awldugfs3mls3stu9haewctv2/verusd'
    );
    assert.equal(usd.symbol, 'verUSD');
    assert.equal(usd.exponent, '6');
    assert.equal(usd.coingecko_id, undefined);
    assert.ok(usd.logo.endsWith('/verusd.svg'));
  }
  assert.equal(
    main.assets.find((a) => a.symbol === 'axlUSDC').coingecko_id,
    'axlusdc'
  );
});

test('only accept finite positive prices and recent Unix seconds', () => {
  for (const usd of [0, -1, NaN, Infinity, null, '1'])
    assert.equal(freshQuote({ ...quote, usd }, now), false);
  for (const time of [
    null,
    undefined,
    0,
    3.5,
    now,
    quote.last_updated_at + 61,
    quote.last_updated_at - 600,
  ]) {
    assert.equal(freshQuote({ ...quote, last_updated_at: time }, now), false);
  }
  assert.equal(freshQuote(undefined, now), false);
  assert.ok(freshQuote(quote, now + 599999));
  assert.ok(freshQuote(quote, now - 60000));
});

test('one batched, address-free request retains only valid requested prices and market fields', async () => {
  const verona = { ...quote, usd_24h_change: -0.01, cny: 1 };
  const result = await fetchQuotes(
    endpoint,
    ['verona', 'osmosis', 'verona', 'usd-coin'],
    async (url, init) => {
      assert.equal(url.origin + url.pathname, endpoint);
      assert.deepEqual(Object.fromEntries(url.searchParams), {
        ids: 'verona,osmosis,usd-coin',
        vs_currencies: 'usd,cny',
        include_last_updated_at: 'true',
        include_24hr_change: 'true',
      });
      assert.equal(init.credentials, 'omit');
      assert.equal(init.referrerPolicy, 'no-referrer');
      assert.ok(init.signal);
      return Response.json({
        verona,
        osmosis: { ...quote, usd: 0 },
        extra: quote,
      });
    }
  );
  assert.deepEqual(result, { verona });
});

test('fail closed on upstream HTTP, invalid JSON, missing quotes and connection failures', async () => {
  for (const status of [401, 429, 503]) {
    await assert.rejects(
      fetchQuotes(endpoint, ['verona'], async () =>
        Response.json({ verona: quote }, { status })
      ),
      /HTTP/
    );
  }
  for (const response of [null, { error: 'Unauthorized' }, { verona: {} }]) {
    await assert.rejects(
      fetchQuotes(endpoint, ['verona'], async () => Response.json(response)),
      /No current/
    );
  }
  await assert.rejects(
    fetchQuotes(endpoint, ['verona'], async () => new Response('<html>')),
    SyntaxError
  );
  await assert.rejects(
    fetchQuotes(endpoint, ['verona'], async () => {
      throw new Error('offline');
    }),
    /offline/
  );
});
