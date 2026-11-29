// Pure helpers for the stablecoin disclosure watcher: page text as lines, a line diff, document links, feed items, topic tags.
// No network and no clock in here, so all of it is unit-tested.
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', hellip: '…', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“' };
const decode = (s) => String(s)
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
  .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
  .replace(/&([a-z]+);/gi, (m, n) => ENT[n.toLowerCase()] ?? m);

/** Visible text of an HTML page, one line per block element, whitespace collapsed, empty and one-character lines dropped. */
export function htmlToLines(html) {
  const t = String(html)
    .replace(/<(script|style|noscript|template|svg|head)\b[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<\/?(p|div|section|article|li|ul|ol|tr|td|th|table|h[1-6]|br|hr|header|footer|nav|main|blockquote|dd|dt|dl|option|button|a)\b[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, ' ');
  return decode(t).split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter((l) => l.length > 1);
}

/** Lines that appear in one version and not the other, counted as a multiset so a moved paragraph is not a change. */
export function diffLines(before, after, ignore = []) {
  const keep = (l) => !ignore.some((re) => re.test(l));
  const count = (ls) => { const m = new Map(); for (const l of ls) if (keep(l)) m.set(l, (m.get(l) ?? 0) + 1); return m; };
  const a = count(before), b = count(after); const added = [], removed = [];
  for (const [l, n] of b) for (let i = a.get(l) ?? 0; i < n; i++) added.push(l);
  for (const [l, n] of a) for (let i = b.get(l) ?? 0; i < n; i++) removed.push(l);
  return { added, removed };
}

/** Absolute links to documents (PDF, or anything whose link text or address names a report or attestation). */
export function documentLinks(html, base) {
  const out = new Map();
  for (const m of String(html).matchAll(/<a\b[^>]*?href\s*=\s*(?:"([^"]*)"|'([^']*)')[^>]*>([\s\S]*?)<\/a>/gi)) {
    const href = decode(m[1] ?? m[2] ?? '').trim(); if (!href || /^(#|mailto:|javascript:|tel:)/i.test(href)) continue;
    const text = decode(m[3].replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
    let u; try { u = new URL(href, base); } catch { continue; }
    if (!/^https?:$/.test(u.protocol)) continue;
    if (!/\.pdf($|[?#])/i.test(u.pathname + u.search) && !/attestation|assurance|reserve[- ]?report|examination report|audit report/i.test(`${text} ${u.pathname}`)) continue;
    u.hash = ''; if (!out.has(u.href)) out.set(u.href, { url: u.href, text: text.slice(0, 160) });
  }
  return [...out.values()];
}

/** Items of an RSS or Atom feed: id, title, link, date, summary. */
export function feedItems(xml) {
  const tag = (s, n) => { const m = s.match(new RegExp(`<${n}\\b[^>]*>([\\s\\S]*?)</${n}>`, 'i')); return m ? decode(m[1].replace(/^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/, '$1').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim() : ''; };
  const items = [];
  for (const m of String(xml).matchAll(/<(item|entry)\b[\s\S]*?<\/\1>/gi)) {
    const s = m[0]; const href = s.match(/<link\b[^>]*href\s*=\s*"([^"]+)"/i)?.[1];
    const link = decode(href ?? tag(s, 'link')); const title = tag(s, 'title');
    const date = tag(s, 'pubDate') || tag(s, 'updated') || tag(s, 'published') || tag(s, 'dc:date');
    const id = tag(s, 'guid') || tag(s, 'id') || link || title; if (!id) continue;
    const d = date ? new Date(date) : null;
    items.push({ id, title, link, date: d && !Number.isNaN(+d) ? d.toISOString() : null, summary: (tag(s, 'description') || tag(s, 'summary')).slice(0, 600) });
  }
  return items;
}

export const TOPIC = /stablecoin|GENIUS Act|digital[- ]asset|crypto|virtual currenc|tokeni[sz]|distributed ledger|blockchain|payment stablecoin/i;
const TAGS = [
  ['reserves', /\breserves?\b|attestation|assurance|\baudit|treasur(y|ies)|repurchase|\brepo\b|custod|backed|collateral|money market/i],
  ['redemption', /redeem|redemption|\bmint(ing|ed)?\b|\bburn/i],
  ['fees', /\bfees?\b|\bcharges?\b|basis points|\bbps\b/i],
  ['freeze', /freez|blacklist|blocklist|\bblock(ed)? address|seiz|sanction/i],
  ['eligibility', /restricted|prohibited|jurisdiction|eligib|residents? of|not available in/i],
  ['legal-terms', /arbitrat|liabilit|governing law|indemn|terminat|warrant/i],
  ['regulation', /GENIUS Act|\bOCC\b|charter|licen[sc]e|regulat|supervis|rulemaking|proposed rule|final rule/i],
  ['supply', /circulation|circulating|outstanding|total supply|market cap/i],
];
export const tagsFor = (text) => TAGS.filter(([, re]) => re.test(text)).map(([t]) => t);
