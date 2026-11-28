import { createHash } from 'node:crypto';
import { Actor, log } from 'apify';

const DEFAULT_TERMS = ['stablecoin', '"payment stablecoin"', '"GENIUS Act"', '"digital asset"', '"crypto asset"', '"virtual currency"'];
const TOPIC = /stablecoin|digital asset|crypto|virtual currency|tokeni[sz]|distributed ledger|blockchain|GENIUS Act/i;
const FIELDS = ['document_number', 'title', 'type', 'publication_date', 'agencies', 'html_url', 'pdf_url', 'abstract', 'comments_close_on', 'effective_on', 'docket_ids', 'action'];

await Actor.init();
const input = (await Actor.getInput()) ?? {};
const days = Math.min(365, Math.max(1, Number(input.days) || 14));
const terms = Array.isArray(input.terms) && input.terms.filter(Boolean).length ? input.terms.filter(Boolean).slice(0, 20) : DEFAULT_TERMS;
const types = Array.isArray(input.types) ? input.types : [];
const custom = terms !== DEFAULT_TERMS; const onTopicOnly = input.onTopicOnly !== false && !custom; const hashFullText = input.hashFullText !== false;
const since = new Date(Date.now() - days * 864e5).toISOString().slice(0, 10);
const TYPE_CODE = { Rule: 'RULE', 'Proposed Rule': 'PRORULE', Notice: 'NOTICE', 'Presidential Document': 'PRESDOCU' };

const found = new Map(); let failed = 0;
for (const term of terms) {
  for (let pageNo = 1; pageNo <= 5; pageNo++) {
    const u = new URL('https://www.federalregister.gov/api/v1/documents.json');
    u.searchParams.set('conditions[term]', term); u.searchParams.set('conditions[publication_date][gte]', since);
    u.searchParams.set('order', 'newest'); u.searchParams.set('per_page', '100'); u.searchParams.set('page', String(pageNo));
    for (const t of types) if (TYPE_CODE[t]) u.searchParams.append('conditions[type][]', TYPE_CODE[t]);
    for (const f of FIELDS) u.searchParams.append('fields[]', f);
    let j; try { const r = await fetch(u, { signal: AbortSignal.timeout(30000) }); if (!r.ok) throw new Error(`HTTP ${r.status}`); j = await r.json(); } catch (e) { failed++; log.warning(`Federal Register search for ${term} failed: ${e.message}`); break; }
    for (const d of j.results ?? []) {
      if (onTopicOnly && !TOPIC.test(`${d.title} ${d.abstract ?? ''}`)) continue;
      const prev = found.get(d.document_number);
      if (prev) { prev.matchedTerms.push(term); continue; }
      const [y, m, day] = String(d.publication_date).split('-');
      found.set(d.document_number, { documentNumber: d.document_number, date: d.publication_date, kind: d.type, action: d.action ?? null, agencies: (d.agencies ?? []).map((a) => a.name).filter(Boolean), title: d.title, abstract: d.abstract ?? null,
        commentsClose: d.comments_close_on ?? null, effectiveOn: d.effective_on ?? null, dockets: d.docket_ids ?? [], url: d.html_url, pdfUrl: d.pdf_url ?? null,
        textUrl: `https://www.federalregister.gov/documents/full_text/text/${y}/${m}/${day}/${d.document_number}.txt`, matchedTerms: [term] });
    }
    if (!j.next_page_url) break;
  }
}
if (failed === terms.length) await Actor.fail('The Federal Register API did not answer any search; nothing was charged. Try again later.');
const docs = [...found.values()].sort((a, b) => b.date.localeCompare(a.date) || a.documentNumber.localeCompare(b.documentNumber));
for (const d of docs) {
  if (hashFullText) {
    try { const r = await fetch(d.textUrl, { signal: AbortSignal.timeout(30000) }); const buf = Buffer.from(await r.arrayBuffer()); if (r.ok) { d.textBytes = buf.length; d.sha256 = createHash('sha256').update(buf).digest('hex'); d.textFetchedAt = new Date().toISOString(); } else d.textNote = `official text file answered ${r.status}`; }
    catch (e) { d.textNote = `official text file not fetched: ${e.name}`; }
  }
  await Actor.pushData(d);
  await Actor.charge({ eventName: 'document-returned' });
}
const closing = docs.filter((d) => d.commentsClose && d.commentsClose >= new Date().toISOString().slice(0, 10)).map((d) => ({ documentNumber: d.documentNumber, commentsClose: d.commentsClose, title: d.title }));
await Actor.setValue('SUMMARY', { since, days, terms, documents: docs.length, byKind: docs.reduce((o, d) => ({ ...o, [d.kind]: (o[d.kind] ?? 0) + 1 }), {}), openForComment: closing, source: 'https://www.federalregister.gov/developers/documentation/api/v1', finishedAt: new Date().toISOString() });
log.info(`${docs.length} document(s) since ${since}; ${closing.length} open for comment.`);
await Actor.exit();
