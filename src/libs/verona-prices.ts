export type PriceStatus =
  | 'idle'
  | 'loading'
  | 'ready'
  | 'unavailable'
  | 'testnet';
export type Quote = { usd: number; last_updated_at: number };
const interval = 15 * 60_000;
const maxAge = 18 * 60_000;

// A visit late in the interval must not restart another full 15 minutes.
export function nextQuoteCheck(now: number) {
  return (Math.floor(now / interval) + 1) * interval;
}

export function freshQuote(
  quote: Quote | undefined,
  now: number
): quote is Quote {
  if (
    !quote ||
    !Number.isFinite(quote.usd) ||
    quote.usd <= 0 ||
    !Number.isInteger(quote.last_updated_at)
  ) {
    return false;
  }
  const age = now - quote.last_updated_at * 1000;
  return age >= -60_000 && age < maxAge;
}

// The global spot quote carries snapshot metadata. The separate coin and
// chart endpoints retain CoinGecko's response shape and use HTTP caching.
export async function fetchMarket(url: URL, request = fetch) {
  const response = await request(url, {
    referrerPolicy: 'no-referrer',
    credentials: 'omit',
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error('Market prices HTTP ' + response.status);
  const body = await response.json();
  const now = Date.now();
  if (url.pathname.startsWith('/api/v3/coins/')) {
    const control = response.headers.get('cache-control');
    if (!control?.includes('max-age='))
      throw new Error('Missing market cache policy');
    return { data: body, expiresAt: nextQuoteCheck(now) };
  }
  const cache = body?._cache;
  if (
    !['MISS', 'HIT'].includes(cache?.status) ||
    !(Date.parse(cache.expires_at) > now)
  ) {
    throw new Error('No current proxy response');
  }
  const { _cache, ...data } = body;
  return { data, expiresAt: Date.parse(_cache.expires_at) };
}

// Only send configured market IDs. The request is identical for every account.
export async function fetchQuotes(
  endpoint: string,
  ids: string[],
  request = fetch
) {
  const url = new URL(endpoint);
  url.searchParams.set('ids', [...new Set(ids)].sort().join(','));
  url.searchParams.set('vs_currencies', 'usd,cny');
  url.searchParams.set('include_24hr_change', 'true');
  url.searchParams.set('include_last_updated_at', 'true');
  const { data, expiresAt } = await fetchMarket(url, request);
  const now = Date.now();
  const quotes: Record<string, Quote> = {};
  for (const id of ids) {
    const quote = data?.[id];
    if (freshQuote(quote, now)) quotes[id] = quote;
  }
  if (Object.keys(quotes).length === 0)
    throw new Error('No current market prices');
  return { quotes, expiresAt };
}
