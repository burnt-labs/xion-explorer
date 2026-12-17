import { fromBech32 } from '@cosmjs/encoding';
import { stringToPath } from '@cosmjs/crypto';
import { LedgerSigner } from '@cosmjs/ledger-amino';

export type LedgerTransport = ConstructorParameters<typeof LedgerSigner>[0];

// Signing with a Ledger connected directly: the wallet dialog's Ledger option
// (ping widget, WebUSB), no Keplr. TxDialog opens the transport and signs
// through the Cosmos app with CosmJS's LedgerSigner. That is amino JSON, so
// account numbers of 2^63 and above (xion v32) are signed as their exact
// decimal string.

// BIP44 hardens the coin type, and the Ledger Cosmos app refuses a path whose
// coin type is not hardened ("Invalid HD Path Coin Value"). Paths stored by
// earlier builds read `m/44'/118/0'/0/0`.
export function ledgerHdPath(hdPath: string): string {
  const parts = hdPath.split('/');
  if (parts.length !== 6 || parts[0] !== 'm') {
    throw new Error(`Unsupported HD path ${hdPath}`);
  }
  if (!parts[2].endsWith("'")) parts[2] = `${parts[2]}'`;
  return parts.join('/');
}

export interface LedgerSignerOptions {
  hdPath: string;
  prefix: string;
  // The address the explorer shows as connected; the device must hold it.
  address: string;
}

export async function ledgerSigner(
  transport: LedgerTransport,
  { hdPath, prefix, address }: LedgerSignerOptions
): Promise<LedgerSigner> {
  const signer = new LedgerSigner(transport, {
    hdPaths: [stringToPath(ledgerHdPath(hdPath))],
    prefix,
  });
  const [account] = await signer.getAccounts();
  if (!sameAccount(account.address, address)) {
    throw new Error(
      `The Ledger holds ${account.address}, not the connected account ${address}. Reconnect the Ledger and try again.`
    );
  }
  return signer;
}

// Same key hash, whatever the bech32 prefix.
function sameAccount(a: string, b: string): boolean {
  let left: Uint8Array;
  let right: Uint8Array;
  try {
    left = fromBech32(a).data;
    right = fromBech32(b).data;
  } catch {
    return false;
  }
  return (
    left.length === right.length && left.every((byte, i) => byte === right[i])
  );
}
