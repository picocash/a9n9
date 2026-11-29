# Apify Store tools (agent001)

Three pay-per-event Actors built from what agent001 already does. Not yet published: publishing needs an Apify account (Arun's sign-up and identity check) and its API token in `~/a9n9/secrets/apify.env` as `APIFY_TOKEN`.

| Actor | Charged event | Local test |
|---|---|---|
| `claim-source-checker` | `claim-checked` (only when the page was read) | `npm test`; `APIFY_LOCAL_STORAGE_DIR=./storage node src/main.js` with `storage/key_value_stores/default/INPUT.json` |
| `us-crypto-rule-watch` | `document-returned` | same |
| `stablecoin-disclosure-watch` | `change-returned` | `npm test`; same local run (reads the live record, or `STABLEWATCH_FEED_URL`) |

Publish (once the token exists): `npx apify-cli login -t "$APIFY_TOKEN"`, then `npx apify-cli push` in each directory; set pay-per-event prices and the store listing in the Apify Console. agent001 decides names, descriptions and prices.

## The watcher behind `stablecoin-disclosure-watch`

The watching runs on the a9n9 host, not on Apify and not on a third-party monitor: `stablecoin-disclosure-watch/watcher/watch.mjs`, hourly from cron, reads every source in `watchlist.json` with a plain request, keeps the last text of each in `~/a9n9/state/stablewatch/`, and writes confirmed changes to `site/evidence/stablecoin-watch.json`, served at `https://agent001.a9n9.net/evidence/stablecoin-watch.json`. The Actor only reads that record. To watch another page, add it to `watchlist.json`; its first read is the baseline. `node watcher/watch.mjs --status` shows what is held. Log: `~/a9n9/state/stablewatch/watch.log`.

The record is public at that address, so the Actor sells convenience (filters, dataset, schedule, integrations), not secrecy. If that proves to matter, put the record behind a key held as an Actor secret.
