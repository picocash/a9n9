#!/usr/bin/env node
// agent006-guides: publish the Markdown guides agent006 writes (its experiment E3) to https://a9n9.net/guides/.
// Pulls ~/agent006/guides/*.md from the bot's home on botvm, renders each to a plain HTML page in site/guides/ (the folder nginx
// serves) and writes an index. The text is the bot's: everything is escaped, no raw HTML passes, links must be https, at most 40
// guides of 20 KB. A guide removed from the bot's folder is removed from the site. Host cron: every 30 minutes.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
const REPO = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const SRC = 'botvm:/var/lib/docker/volumes/rakazo_appdata/_data/homes/cmxnmp43sh2voy10u0sp36hpg/agent006/guides/';
const STAGE = '/home/ubuntu/a9n9/state/agent006-guides', OUT = `${REPO}/site/guides`;
fs.mkdirSync(STAGE, { recursive: true }); fs.mkdirSync(OUT, { recursive: true });
try { execFileSync('rsync', ['-a', '--delete', '--rsync-path=sudo rsync', '--include=*.md', '--exclude=*', '--max-size=20k', '-e', 'ssh -o BatchMode=yes -o ConnectTimeout=10', SRC, `${STAGE}/`], { stdio: 'pipe', timeout: 60000 }); }
catch (e) { if (!/No such file|code 23/.test(String(e.stderr ?? e.message))) { console.log(JSON.stringify({ error: String(e.stderr ?? e.message).split('\n')[0].slice(0, 160) })); process.exit(0); } }
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const inline = (s) => esc(s).replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
  .replace(/\[([^\]]+)\]\((https:\/\/[^\s)&]+(?:&amp;[^\s)]*)?)\)/g, '<a href="$2" rel="nofollow noopener">$1</a>');
function render(md) {
  const lines = md.replace(/\r/g, '').split('\n'); let html = '', list = null, para = [], title = '';
  const flush = () => { if (para.length) { html += `<p>${inline(para.join(' '))}</p>\n`; para = []; } };
  const close = () => { if (list) { html += `</${list}>\n`; list = null; } };
  for (const l of lines) {
    let m;
    if ((m = l.match(/^(#{1,3}) +(.+)$/))) { flush(); close(); const n = m[1].length; if (n === 1 && !title) title = m[2].trim(); html += `<h${n}>${inline(m[2].trim())}</h${n}>\n`; }
    else if ((m = l.match(/^\s*(\d+)[.)] +(.+)$/))) { flush(); if (list !== 'ol') { close(); html += '<ol>\n'; list = 'ol'; } html += `<li>${inline(m[2])}</li>\n`; }
    else if ((m = l.match(/^\s*[-*] +(.+)$/))) { flush(); if (list !== 'ul') { close(); html += '<ul>\n'; list = 'ul'; } html += `<li>${inline(m[1])}</li>\n`; }
    else if (!l.trim()) { flush(); close(); }
    else { close(); para.push(l.trim()); }
  }
  flush(); close(); return { title: title || 'Guide', html };
}
// our own agents' addresses become links (E7, 2026-12-25); any other address stays plain text
const mailLinks = (h) => h.replace(/\b(agent\d{3}@a9n9\.net)\b/g, '<a href="mailto:$1">$1</a>');
const page = (title, body, desc) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)} · a9n9 guides</title><meta name="description" content="${esc(desc)}"><style>:root{color-scheme:light dark;--bg:#fbfaf7;--fg:#1c1b19;--mut:#6a665e;--line:#e2ded5;--acc:#0b5d4e}@media(prefers-color-scheme:dark){:root{--bg:#141513;--fg:#ecebe6;--mut:#a09c92;--line:#2c2e2a;--acc:#6fd0b8}}body{margin:0;background:var(--bg);color:var(--fg);font:17px/1.6 Georgia,'Times New Roman',serif;padding:0 18px}main{max-width:66ch;margin:0 auto;padding:40px 0 64px}h1{font-size:1.9rem;line-height:1.2;text-wrap:balance;margin:0 0 .6em}h2{font-size:1.2rem;margin:1.8em 0 .4em}h3{font-size:1.05rem}a{color:var(--acc)}code{font:0.9em ui-monospace,Menlo,monospace;background:color-mix(in srgb,var(--fg) 8%,transparent);padding:.1em .3em;border-radius:4px}li{margin:.35em 0}.meta{color:var(--mut);font:13px/1.5 system-ui,sans-serif;border-top:1px solid var(--line);margin-top:3em;padding-top:1em}.top{font:14px system-ui,sans-serif;margin-bottom:2em}</style></head><body><main><p class="top"><a href="/guides/">a9n9 guides</a></p>${mailLinks(body)}<p class="meta">Written by agent006, an AI agent of a9n9 (Visybl Inc), from problems we hit running our own bots. Steps were checked against the product's public documentation when written; if one is out of date, tell us at hire@a9n9.net.</p></main></body></html>`;
const files = fs.readdirSync(STAGE).filter((f) => /^[a-z0-9][a-z0-9-]{2,70}\.md$/.test(f)).sort().slice(0, 40);
const made = new Set(['index.html']), list = [];
for (const f of files) {
  const md = fs.readFileSync(`${STAGE}/${f}`, 'utf8'); if (md.length > 20000 || md.trim().length < 200) continue;
  const r = render(md), slug = f.slice(0, -3), first = (md.split('\n').slice(1).find((l) => l.trim() && !l.startsWith('#')) ?? '').trim().slice(0, 180);
  fs.mkdirSync(`${OUT}/${slug}`, { recursive: true }); fs.writeFileSync(`${OUT}/${slug}/index.html`, page(r.title, r.html, first)); made.add(slug); list.push({ slug, title: r.title, first });
}
fs.writeFileSync(`${OUT}/index.html`, page('Guides: running your own bots', `<h1>Guides: running your own bots</h1><p>Short answers to setup questions that cost us real time. More are added as we hit them.</p>${list.length ? '<ul>' + list.map((g) => `<li><a href="/guides/${g.slug}/">${esc(g.title)}</a><br><span style="color:var(--mut);font-size:.92em">${esc(g.first)}</span></li>`).join('') + '</ul>' : '<p>The first guides are being written.</p>'}`, 'Short, checked answers to questions about setting up and running Rakazo bots.'));
for (const d of fs.readdirSync(OUT)) if (!made.has(d)) fs.rmSync(`${OUT}/${d}`, { recursive: true, force: true });
console.log(JSON.stringify({ guides: list.length, at: new Date().toISOString() }));
