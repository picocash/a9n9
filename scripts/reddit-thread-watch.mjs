#!/usr/bin/env node
// reddit-thread-watch <thread url>: comments on one Reddit thread that were not shown before. Read-only.
// Reads through the operator's signed-in Chrome on this box (DevTools port 9222) in a new tab that is closed again,
// because Reddit refuses plain fetches from here. Never posts, votes or replies.
import fs from 'node:fs';
import { chromium } from 'playwright-core';
const url = process.argv[2]; if (!/^https:\/\/www\.reddit\.com\/r\/[A-Za-z0-9_]+\/comments\/[a-z0-9]+\/?/.test(url ?? '')) { console.error('usage: reddit-thread-watch.mjs <thread url> [--all]'); process.exit(2); }
const F = `/home/ubuntu/a9n9/state/reddit-watch-${url.match(/comments\/([a-z0-9]+)/)[1]}.json`, all = process.argv.includes('--all');
const seen = new Set((() => { try { return JSON.parse(fs.readFileSync(F, 'utf8')).seen; } catch { return []; } })());
const b = await chromium.connectOverCDP('http://127.0.0.1:9222'); const p = await b.contexts()[0].newPage();
let r;
try {
  await p.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 }); await p.waitForTimeout(6000);
  r = await p.evaluate(() => { const post = document.querySelector('shreddit-post'); return { found: !!post, score: post?.getAttribute('score'), comments: post?.getAttribute('comment-count'), removed: /removed by|deleted by/i.test(post?.innerText ?? ''),
    list: [...document.querySelectorAll('shreddit-comment')].map((c) => ({ id: c.getAttribute('thingid'), author: c.getAttribute('author'), depth: c.getAttribute('depth'), score: c.getAttribute('score'), at: c.querySelector('time')?.getAttribute('datetime'), text: (c.querySelector('[slot="comment"]')?.innerText ?? '').trim().slice(0, 1500) })) }; });
} finally { await p.close(); await b.close(); }
const fresh = r.list.filter((c) => c.id && (all || !seen.has(c.id)));
if (!all) { for (const c of fresh) seen.add(c.id); fs.writeFileSync(F, JSON.stringify({ seen: [...seen] })); }
console.log(JSON.stringify({ found: r.found, score: r.score, comments: r.comments, removed: r.removed, new: fresh.length, list: fresh }, null, 1));
