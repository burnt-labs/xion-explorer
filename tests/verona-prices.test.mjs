import test from 'node:test';
import assert from 'node:assert/strict';
import {
  nextQuoteCheck,
  freshQuote,
  fetchQuotes,
  fetchMarket,
} from '../src/libs/verona-prices.ts';
import main from '../chains/mainnet/verona.json' with { type: 'json' };
import testnet from '../chains/testnet/verona.json' with { type: 'json' };

const quote = { usd: 0.0837, last_updated_at: Math.floor(Date.now() / 1000) };
const now = quote.last_updated_at * 1000;
const endpoint = main.price_url;
const cache = {
  status: 'MISS',
  expires_at: new Date(Date.now() + 300000).toISOString(),
};

test('use Verona’s market and the exact verUSD base without assuming a peg', () => {
  assert.equal(new URL(endpoint).hostname, 'coingecko-proxy.burnt.com');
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
    assert.equal(usd.coingecko_id, network === main ? 'stable-coin-2' : undefined);
    assert.equal(usd.price_reference, network === main ? 'SBC' : undefined);
    assert.ok(usd.logo.endsWith('/verusd.svg'));
  }
  const sbc = main.assets.find((a) => a.base.endsWith('/sbc'));
  assert.equal(sbc.coingecko_id, 'stable-coin-2');
  assert.equal(sbc.price_reference, undefined);
  assert.equal(main.assets.find((a) => a.symbol === 'ELYS').coingecko_id, 'elys-network');
  assert.equal(main.assets.find((a) => a.symbol === 'USDC').coingecko_id, 'usd-coin');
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
    quote.last_updated_at - 1080,
  ]) {
    assert.equal(freshQuote({ ...quote, last_updated_at: time }, now), false);
  }
  assert.equal(freshQuote(undefined, now), false);
  assert.ok(freshQuote(quote, now + 1079999));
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
        ids: 'osmosis,usd-coin,verona',
        vs_currencies: 'usd,cny',
        include_last_updated_at: 'true',
        include_24hr_change: 'true',
      });
      assert.equal(init.credentials, 'omit');
      assert.equal(init.referrerPolicy, 'no-referrer');
      assert.ok(init.signal);
      return Response.json({
        _cache: cache,
        verona,
        osmosis: { ...quote, usd: 0 },
        extra: quote,
      });
    }
  );
  assert.deepEqual(result, {
    quotes: { verona },
    expiresAt: Date.parse(cache.expires_at),
  });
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
  for (const response of [
    null,
    { error: 'Unauthorized' },
    { _cache: cache, verona: {} },
  ]) {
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

test('reject stale or unverified HTTP 200 responses, even with recent price timestamps', async () => {
  for (const _cache of [
    undefined,
    { ...cache, status: 'STALE' },
    { ...cache, status: 'ERROR' },
    { ...cache, expires_at: new Date(0).toISOString() },
    { ...cache, expires_at: 'invalid' },
  ]) {
    await assert.rejects(
      fetchQuotes(endpoint, ['verona'], async () =>
        Response.json({ verona: quote, _cache })
      ),
      /No current proxy response/
    );
  }
  const data = await fetchQuotes(endpoint, ['verona'], async () =>
    Response.json({ verona: quote, _cache: { ...cache, status: 'HIT' } })
  );
  assert.deepEqual(data, {
    quotes: { verona: quote },
    expiresAt: Date.parse(cache.expires_at),
  });
});

test('check for a new snapshot on each UTC quarter hour', () => {
  const start = Date.UTC(2026, 11, 23, 2, 15);
  assert.equal(nextQuoteCheck(start - 1), start);
  assert.equal(nextQuoteCheck(start), start + 900000);
  assert.equal(nextQuoteCheck(start + 899999), start + 900000);
  assert.ok(freshQuote(quote, now + 900000));
});

test('coin and chart endpoints carry HTTP cache headers instead of a snapshot', async () => {
  const url = new URL('/api/v3/coins/verona/market_chart', endpoint);
  const prices = { prices: [[now, 0.087]] };
  const response = await fetchMarket(url, async () =>
    Response.json(prices, {
      headers: { 'cache-control': 'public, max-age=900' },
    })
  );
  assert.deepEqual(response.data, prices);
  await assert.rejects(
    fetchMarket(url, async () => Response.json(prices)),
    /Missing market cache policy/
  );
});
