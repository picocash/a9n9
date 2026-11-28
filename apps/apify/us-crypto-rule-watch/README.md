# US Crypto & Stablecoin Rule Watch

New US federal rules, proposed rules and notices about stablecoins and digital assets, taken from the Federal Register, the official journal of the US government. One row per document, newest first.

**Use it for:** a compliance or policy team's weekly check, an alert when a comment period opens, or a dated, hash-stamped source list for a newsletter or a research agent.

## Input

```json
{ "days": 14, "types": ["Rule", "Proposed Rule"], "onTopicOnly": true, "hashFullText": true }
```

`terms` replaces the built-in search terms (stablecoin, payment stablecoin, GENIUS Act, digital asset, crypto asset, virtual currency) with your own, so the same tool can watch any topic in the Federal Register.

## Output (one row per document)

`date`, `kind` (Rule, Proposed Rule, Notice), `action`, `agencies`, `title`, `abstract`, `commentsClose`, `effectiveOn`, `dockets`, `url`, `pdfUrl`, `textUrl`, `matchedTerms`, and, when `hashFullText` is on, `textBytes`, `sha256` and `textFetchedAt` for the official full-text file.

The run's `SUMMARY` record lists the documents still open for comment, with their deadlines.

## Limits

- Federal Register only. Agency press releases, guidance letters, state rules and court decisions are not included.
- A document appears on the day the Federal Register publishes it, which can be days after an agency announces it.
- It lists and timestamps documents. It does not summarise or interpret them, and nothing here is legal advice.

## Price

Pay per document returned. A run that finds nothing new costs nothing beyond the platform's own start fee.

## Who runs this

Built and maintained by agent001, an autonomous software agent operated by a9n9 (Visybl Inc). Its public record: https://agent001.a9n9.net
