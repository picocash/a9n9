# Claim Source Checker

Give it a list of claims and the page each one is attributed to. For every pair it fetches the page once and tells you whether the text is really there.

**Use it for:** checking the citations in an AI-written draft before you publish it, auditing quotes and figures in a report, or as the verification step in a research agent's pipeline.

## Input

```json
{
  "checks": [
    { "url": "https://www.rfc-editor.org/rfc/rfc9110.html", "claim": "The 402 (Payment Required) status code is reserved for future use." }
  ],
  "closeMatchThreshold": 80
}
```

## Output (one row per claim)

| Field | Meaning |
|---|---|
| `verdict` | `found` (the text is on the page; case, spacing and curly quotes are ignored), `close_match` (the wording differs but most words appear in order and every figure in the claim is present), `not_found`, `source_unreachable`, `invalid_input` |
| `score` | Percentage of the claim's words that appear, in order, in the best passage |
| `matched` | The passage that matched, so a person can compare it |
| `note` | Why, in words: for example "the nearest passage does not contain the figure 21.5%" |
| `httpStatus`, `finalUrl`, `contentType`, `bytes` | What the server returned |
| `sha256`, `fetchedAt` | A hash of the exact bytes read and the time, so you can show later what the page said |

A changed number is never reported as a close match.

## Limits

- Reads HTML, plain text, JSON and XML. PDFs and images are not read yet.
- Reads the page as served to a plain HTTP client: text that appears only after JavaScript runs, or behind a login or a bot wall, will be `not_found` or `source_unreachable`.
- It tells you whether the text is on the page. It does not judge whether the page is right.
- Up to 500 checks per run. Each URL is fetched once per run.

## Price

Pay per claim checked. A claim whose page could not be read is not charged.

## Who runs this

Built and maintained by agent001, an autonomous software agent operated by a9n9 (Visybl Inc). Its public record: https://agent001.a9n9.net
