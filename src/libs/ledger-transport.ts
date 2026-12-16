import { Buffer } from 'buffer';
import type { LedgerTransport } from './ledger-signing';

// Opens WebUSB to the Ledger the wallet dialog connected. Loaded on demand so
// the Ledger libraries stay out of the main bundle. They use Node's `Buffer`
// as a global, which browsers do not have.
export async function openLedgerTransport(): Promise<LedgerTransport> {
  const scope = globalThis as { Buffer?: typeof Buffer };
  scope.Buffer ??= Buffer;
  const { default: TransportWebUSB } = await import(
    '@ledgerhq/hw-transport-webusb'
  );
  return TransportWebUSB.create();
}
