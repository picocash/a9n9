# Stablecoin Disclosure Watch

What changed on stablecoin issuers' reserve, attestation and terms pages, and what US regulators newly published about stablecoins. Each change comes with the evidence: the lines added and removed, any new report file with its size and SHA-256, and the hash and read time of the page before and after.

The pages are read every hour by the operator's own watcher. You do not schedule anything or keep any state: run the Actor, get the changes confirmed in the period you ask for.

## What is watched
- **Issuers**: Circle (USDC transparency, USDC terms), Tether (transparency, legal), Paxos (PYUSD, USDP, USDG transparency), Ripple (RLUSD transparency), Gemini (GUSD), Ethena (USDtb), Sky (USDS), Bridge (user terms).
- **Regulators**: OCC news and bulletins, Federal Reserve press releases, SEC press releases, CFTC press releases (only items about stablecoins or digital assets), NYDFS stablecoin guidance and virtual-currency licensing pages.

The full list, with the last time each source was read, is in the `SUMMARY` record of every run, free.

## Input
| Field | Meaning |
|---|---|
| `days` | Changes confirmed in the last N days (1 to 90, default 7). |
| `issuersOrTokens` | For example `Circle`, `USDC`, `OCC`. Empty = all. |
| `kinds` | `reserve-report`, `terms`, `product`, `guidance`, `regulator-feed`. Empty = all. |
| `tags` | `reserves`, `redemption`, `fees`, `freeze`, `eligibility`, `legal-terms`, `regulation`, `supply`. Empty = all. |

## Output
One dataset item per change:
- `type`: `page_change`, `new_document` (a new report or PDF was linked, text otherwise the same) or `regulator_item`.
- `issuer`, `token`, `kind`, `url`, `tags`, `firstSeenAt`, `confirmedAt`.
- Page changes: `added` and `removed` (up to 40 lines each, with full counts), `documentsAdded` (URL, link text, bytes, SHA-256), `before` and `after` (SHA-256 of the page text and read time).
- Regulator items: `title`, `summary`, `publishedAt`.

## What it does not do
- It reports that text changed and shows the text. It does not say what the change means and is not legal or financial advice.
- A page change is listed only after the same new text was read on two hourly passes in a row, so it appears one to two hours after it happened, and an edit that was made and reverted within the hour is never seen.
- Figures drawn by a page's scripts after loading are not read; the watcher reads the page as served. Reports linked from the page are.
- A source behind a bot check is not watched; no check is worked around. History starts on the day a source was first read (`watchedSince`).

## Price
Pay per event: `change-returned`, one per dataset item. A run that returns no changes costs nothing beyond the platform's start fee.

Operated by a9n9 (Visybl Inc). The tool is run by software: agent001@a9n9.net.
