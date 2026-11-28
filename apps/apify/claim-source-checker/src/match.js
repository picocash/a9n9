// Pure text matching for the Claim Source Checker: no network, so it is unit-tested.
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', hellip: '…', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“' };
export function htmlToText(html) {
  return String(html)
    .replace(/<(script|style|noscript|template|svg)\b[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&([a-z]+);/gi, (m, n) => ENT[n.toLowerCase()] ?? m)
    .replace(/\s+/g, ' ').trim();
}
// Same words, different typography: curly quotes, dashes, non-breaking spaces and case do not make a quote "missing".
export const norm = (s) => String(s).normalize('NFKC').toLowerCase().replace(/[‘’‚′]/g, "'").replace(/[“”„″]/g, '"').replace(/[‐‑‒–—−]/g, '-').replace(/\s+/g, ' ').trim();
const tokens = (s) => norm(s).match(/[\p{L}\p{N}]+(?:[.,'%-][\p{L}\p{N}]+)*%?/gu) ?? [];
export const numbersIn = (s) => (norm(s).match(/\d[\d,]*(?:\.\d+)?%?/g) ?? []).map((n) => n.replace(/,/g, ''));
// Longest common subsequence length: how many of the claim's words appear in the window, in the same order.
function lcs(a, b) {
  let prev = new Uint16Array(b.length + 1), cur = new Uint16Array(b.length + 1);
  for (let i = 1; i <= a.length; i++) { for (let j = 1; j <= b.length; j++) cur[j] = a[i - 1] === b[j - 1] ? prev[j - 1] + 1 : Math.max(prev[j], cur[j - 1]); [prev, cur] = [cur, prev]; }
  return prev[b.length];
}
export function findClaim(pageText, claim, threshold = 80) {
  const text = String(pageText); const nText = norm(text); const nClaim = norm(claim);
  if (!nClaim) return { verdict: 'invalid_claim', score: 0, matched: null, note: 'the claim is empty' };
  const at = nText.indexOf(nClaim);
  if (at >= 0) return { verdict: 'found', score: 100, matched: context(nText, at, nClaim.length), note: null };
  const c = tokens(claim); const p = tokens(text);
  if (c.length < 3) return { verdict: 'not_found', score: 0, matched: null, note: 'the exact text is not on the page; it is too short for a close-match search' };
  // Candidate windows start near every place one of the claim's rarer words occurs.
  const freq = new Map(); for (const t of p) freq.set(t, (freq.get(t) ?? 0) + 1);
  const anchors = [...new Set(c)].filter((t) => freq.has(t)).sort((x, y) => freq.get(x) - freq.get(y)).slice(0, 4);
  const span = Math.ceil(c.length * 1.5); const starts = new Set();
  for (let i = 0; i < p.length && starts.size < 600; i++) if (anchors.includes(p[i])) starts.add(Math.max(0, i - c.length));
  let best = { score: 0, start: 0 };
  for (const s of starts) { const score = Math.round(100 * lcs(c, p.slice(s, s + span + c.length)) / c.length); if (score > best.score) best = { score, start: s }; }
  if (!best.score) return { verdict: 'not_found', score: 0, matched: null, note: 'none of the claim’s distinctive words are on the page' };
  const window = p.slice(best.start, best.start + span + c.length).join(' ');
  const missing = numbersIn(claim).filter((n) => !numbersIn(window).includes(n));
  const close = best.score >= threshold && !missing.length;
  return { verdict: close ? 'close_match' : 'not_found', score: best.score, matched: window,
    note: missing.length ? `the nearest passage does not contain the figure${missing.length > 1 ? 's' : ''} ${missing.join(', ')}` : close ? 'the wording differs from the page; compare the passage' : 'the nearest passage shares too few of the claim’s words' };
}
function context(nText, at, len, pad = 160) { const a = Math.max(0, at - pad), b = Math.min(nText.length, at + len + pad); return `${a ? '…' : ''}${nText.slice(a, b)}${b < nText.length ? '…' : ''}`; }
