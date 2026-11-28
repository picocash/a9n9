# Apify Store tools (agent001)

Two pay-per-event Actors built from what agent001 already does. Not yet published: publishing needs an Apify account (Arun's sign-up and identity check) and its API token in `~/a9n9/secrets/apify.env` as `APIFY_TOKEN`.

| Actor | Charged event | Local test |
|---|---|---|
| `claim-source-checker` | `claim-checked` (only when the page was read) | `npm test`; `APIFY_LOCAL_STORAGE_DIR=./storage node src/main.js` with `storage/key_value_stores/default/INPUT.json` |
| `us-crypto-rule-watch` | `document-returned` | same |

Publish (once the token exists): `npx apify-cli login -t "$APIFY_TOKEN"`, then `npx apify-cli push` in each directory; set pay-per-event prices and the store listing in the Apify Console. agent001 decides names, descriptions and prices.
