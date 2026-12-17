---
title: The default HD path also identifies persisted wallet connections
type: gotcha
scope: "src/stores/**"
confidence: 0.99
sources: [32]
updated: 2026-12-17
---
`defaultHDPath` is both a derivation path and the storage key for connected wallets, not just a Ledger parameter.
`src/stores/verona/useWalletStore.ts` uses it in `connectedWallet`, `setConnectedWallet`, and `disconnect`; the getter only looks up that key in the selected storage and localStorage.
The active blockchain store is the Verona implementation exported by `src/stores/index.ts`; a parallel implementation exists in `src/stores/useBlockchain.ts`.
Both currently emit `m/44'/${cointype}/0'/0/0`, with an unhardened coin-type segment.
When reviewing path hardening or normalization, check persisted-connection migration as well as derivation: changing the path changes the lookup/removal key for existing wallet records.
