---
title: Validator display metadata stays separate from the bonded staking set
type: module
scope: "src/**"
confidence: 0.99
sources: [38]
updated: 2026-12-24
---
`useStakingStore.validators` is the bonded set: `fetchValidators` assigns it only for `BOND_STATUS_BONDED`; inactive fetches return results without assigning it.
Account positions can include operators outside that set. The Verona account page resolves them through paginated `getStakingDelegatorValidators` into a separate `operators` map after balances become ready.
`StakePosition` uses `active ?? metadata ?? inactive` for display; detail views fetch a missing operator individually with watcher cleanup guarding stale results.
Its `canStake` uses only the bonded-store match and requires bonded status and `!jailed`, not the display metadata. Owner checks separately gate management actions.
When reviewing metadata enrichment, preserve this separation: names and avatars must neither populate the bonded set nor grant the position's Stake action, and metadata failures must not block loaded balances.
