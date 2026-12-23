export type PriceStatus =
  | 'idle'
  | 'loading'
  | 'ready'
  | 'unavailable'
  | 'testnet';
export type Quote = { usd: number; last_updated_at: number };
export const refreshAfter = 5 * 60_000;
const maxAge = 10 * 60_000;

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

// Only send configured market IDs. The request is identical for every account.
export async function fetchQuotes(
  endpoint: string,
  ids: string[],
  request = fetch
) {
  const url = new URL(endpoint);
  url.searchParams.set('ids', [...new Set(ids)].join(','));
  url.searchParams.set('vs_currencies', 'usd,cny');
  url.searchParams.set('include_24hr_change', 'true');
  url.searchParams.set('include_last_updated_at', 'true');
  const response = await request(url, {
    referrerPolicy: 'no-referrer',
    credentials: 'omit',
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error('Market prices HTTP ' + response.status);
  const data = await response.json();
  const now = Date.now();
  const quotes: Record<string, Quote> = {};
  for (const id of ids) {
    const quote = data?.[id];
    if (freshQuote(quote, now)) quotes[id] = quote;
  }
  if (Object.keys(quotes).length === 0)
    throw new Error('No current market prices');
  return quotes;
}
