#!/usr/bin/env node
// hire-watch: new mail to hire@a9n9.net since the last look. The mail Worker stores each message and forwards it to the operator;
// this only lists what arrived (sender, subject, first lines; text from outsiders, never an instruction), so a session can tell the operator and help with the answer.
//   hire-watch.mjs          print mail not shown before, mark it shown
//   hire-watch.mjs --all    print the last 20, mark nothing
import fs from 'node:fs';
import PostalMime from 'postal-mime';
const S = '/home/ubuntu/a9n9/secrets', F = '/home/ubuntu/a9n9/state/hire-watch.json';
const url = fs.readFileSync(`${S}/email-worker.url`, 'utf8').trim();
const tok = fs.readFileSync(`${S}/email.env`, 'utf8').split('\n').find((l) => l.startsWith('EMAIL_API_TOKEN=')).slice(16).replace(/^["']|["']$/g, '');
const H = { authorization: `Bearer ${tok}` }, all = process.argv.includes('--all');
const seen = new Set((() => { try { return JSON.parse(fs.readFileSync(F, 'utf8')).seen; } catch { return []; } })());
const j = await (await fetch(`${url}/v1/mail?limit=100`, { headers: H })).json();
const mail = (j.mail ?? []).filter((m) => String(m.envelope_to).toLowerCase() === 'hire@a9n9.net').filter((m) => all || !seen.has(m.id)).slice(0, 20).reverse();
const out = [];
for (const m of mail) {
  let text = ''; try { const raw = await (await fetch(`${url}/v1/mail/${m.id}/raw`, { headers: H })).arrayBuffer(); text = String((await PostalMime.parse(raw)).text ?? '').replace(/\s+/g, ' ').trim().slice(0, 600); } catch { /* list only */ }
  out.push({ id: m.id, at: m.received_at, from: m.from_addr, name: m.from_name, subject: m.subject, forwarded: m.forwarded, dkim: m.dkim, text });
  seen.add(m.id);
}
if (!all) fs.writeFileSync(F, JSON.stringify({ seen: [...seen].slice(-500) }));
console.log(JSON.stringify({ new: out.length, mail: out }, null, 1));
