#!/usr/bin/env node
// Daily look at new Rakazo releases (Arun 2026-12-27: check daily, do not upgrade, say if there is a compelling reason).
// Prints the release notes not shown before that are newer than the running version, plus open bug reports naming them. Read-only.
//   rakazo-releases.mjs [--all]   --all repeats everything newer than the running version
import fs from 'node:fs'; import { execFileSync } from 'node:child_process';
const F = '/home/ubuntu/a9n9/state/rakazo-releases-seen.json', all = process.argv.includes('--all');
let seen = []; try { seen = JSON.parse(fs.readFileSync(F, 'utf8')); } catch { /* first run */ }
const num = (t) => t.replace(/^v/, '').split('.').map(Number), gt = (a, b) => { const x = num(a), y = num(b); for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); return false; };
const run = execFileSync('ssh', ['-n', 'botvm', "docker inspect -f '{{.Config.Image}}' rakazo-api-1"], { encoding: 'utf8' }).trim().split(':').pop();
const gh = async (p) => { const r = await fetch(`https://api.github.com${p}`, { headers: { 'user-agent': 'release-check' } }); if (!r.ok) throw new Error(`GitHub ${r.status}`); return r.json(); };
const rel = (await gh('/repos/elie222/rakazo/releases?per_page=30')).filter((r) => /^v\d+\.\d+\.\d+$/.test(r.tag_name) && !r.draft && !r.prerelease && gt(r.tag_name, run)).sort((a, b) => (gt(a.tag_name, b.tag_name) ? 1 : -1));
const fresh = rel.filter((r) => all || !seen.includes(r.tag_name));
console.log(JSON.stringify({ running: run, newest: rel.at(-1)?.tag_name ?? run, newSinceLastLook: fresh.map((r) => `${r.tag_name} ${r.published_at.slice(0, 16)}`) }));
for (const r of fresh) console.log(`\n### ${r.tag_name}\n` + (r.body || '').split('\n').filter((l) => /^(#+ |- )/.test(l) && !/^- \*\*(iOS|Android|Windows|macOS|Apple Watch|Mobile)/.test(l)).map((l) => l.replace(/\]\([^)]*\)/g, ']').slice(0, 420)).join('\n'));
const bugs = await gh(`/search/issues?q=repo:elie222/rakazo+is:issue+is:open+label:security&per_page=10&sort=created`).catch(() => ({ items: [] }));
if (bugs.items?.length) console.log('\n### open, labelled security\n' + bugs.items.map((i) => `- ${i.number} ${i.title}`).join('\n'));
const adv = await gh('/repos/elie222/rakazo/security-advisories?per_page=10').catch(() => []); if (Array.isArray(adv) && adv.length) console.log('\n### security advisories\n' + adv.map((a) => `- ${a.severity} ${a.summary} (affects ${a.vulnerabilities?.map((v) => v.vulnerable_version_range).join(', ')}) ${a.published_at?.slice(0, 10)}`).join('\n'));
fs.writeFileSync(F, JSON.stringify([...new Set([...seen, ...rel.map((r) => r.tag_name)])]));
