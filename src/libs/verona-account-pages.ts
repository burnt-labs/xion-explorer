type AccountPage = { pagination?: { next_key?: string | null } };

// Follow opaque Cosmos cursors. Return only a complete series, even if an
// intermediate delegation page consists entirely of filtered zero amounts.
export async function accountPages<Page extends AccountPage, Item>(
  read: (key?: string) => Promise<Page>,
  rows: (page: Page) => Item[]
): Promise<Item[]> {
  const result: Item[] = [];
  const seen = new Set<string>();
  let key: string | undefined;
  for (;;) {
    const page = await read(key);
    const items = rows(page);
    if (!Array.isArray(items)) throw new Error('Incomplete account response');
    result.push(...items);
    const next = page.pagination?.next_key;
    if (next == null || next === '') return result;
    if (typeof next !== 'string' || seen.has(next)) {
      throw new Error('Invalid account pagination cursor');
    }
    seen.add(next);
    key = next;
  }
}
