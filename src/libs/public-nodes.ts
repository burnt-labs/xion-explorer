import type { Endpoint } from '@/types/chaindata';

export function publicEndpoints(endpoints: Endpoint[]) {
  const nodes = new Map<string, Endpoint>();
  for (const endpoint of endpoints) {
    const url = new URL(endpoint.address);
    if (
      url.protocol !== 'https:' ||
      url.username ||
      url.password ||
      url.search ||
      url.hash
    )
      throw new Error(
        'Public RPCs must use HTTPS and contain no credentials, query or fragment'
      );
    const address = url.href.replace(/\/+$/, '');
    if (!nodes.has(address)) nodes.set(address, { ...endpoint, address });
  }
  return Array.from(nodes.values());
}

export type NodeResult =
  | { state: 'synced' | 'syncing'; height: string }
  | {
      state: 'checking' | 'unverified' | 'wrongChain' | 'validator';
      height?: never;
    };

type Status = {
  node_info?: { network?: string };
  validator_info?: { voting_power?: unknown };
  sync_info?: { latest_block_height?: unknown; catching_up?: unknown };
};

export function classifyNode(chain: string, result?: Status): NodeResult {
  const network = result?.node_info?.network;
  if (!network) return { state: 'unverified' };
  if (network !== chain) return { state: 'wrongChain' };
  const raw = result?.validator_info?.voting_power;
  const power = typeof raw === 'number' ? String(raw) : raw;
  if (typeof power !== 'string' || !/^\d+$/.test(power))
    return { state: 'unverified' };
  if (BigInt(power) > 0n) return { state: 'validator' };
  const sync = result?.sync_info;
  const height = sync?.latest_block_height;
  if (
    typeof height !== 'string' ||
    !/^\d+$/.test(height) ||
    typeof sync?.catching_up !== 'boolean'
  )
    return { state: 'unverified' };
  return { state: sync.catching_up ? 'syncing' : 'synced', height };
}

export async function checkNode(
  address: string,
  chain: string,
  signal: AbortSignal
): Promise<NodeResult> {
  try {
    const response = await fetch(address + '/status', {
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      cache: 'no-store',
      redirect: 'error',
      signal,
    });
    if (!response.ok) return { state: 'unverified' };
    return classifyNode(chain, (await response.json()).result);
  } catch {
    // A blocked browser request does not establish whether the node is down.
    return { state: 'unverified' };
  }
}
