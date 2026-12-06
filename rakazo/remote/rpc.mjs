// Runs inside the Rakazo API container. Steps: [{path, input, as}]; "$<as>.<field>" in an input is replaced by an earlier result.
// Prints one JSON object {as: result}. A step with "optional": true records its error instead of stopping.
import crypto from 'node:crypto';
import fs from 'node:fs';
const tok = process.env.TOK, space = process.env.SPACE;
const sig = crypto.createHmac('sha256', process.env.BETTER_AUTH_SECRET).update(tok).digest('base64');
const H = { authorization: `Bearer ${tok}.${sig}`, 'content-type': 'application/json', 'x-rakazo-space-id': space };
const port = process.env.API_PORT ?? 3100;
const rpc = async (path, json) => { const r = await fetch(`http://127.0.0.1:${port}/rpc/${path}`, { method: 'POST', headers: H, body: JSON.stringify({ json }) }); const t = await r.text(); if (!r.ok) throw new Error(`${path} ${r.status} ${t.slice(0, 300)}`); return JSON.parse(t).json; };
const steps = JSON.parse(process.env.STEPS_FILE ? fs.readFileSync(process.env.STEPS_FILE, 'utf8') : Buffer.from(process.env.STEPS, 'base64').toString());
const out = {};
const fill = (v) => JSON.parse(JSON.stringify(v ?? {}).replace(/\$([a-zA-Z0-9]+)\.([a-zA-Z0-9]+)/g, (m, a, f) => out[a]?.[f] ?? m));
for (const s of steps) {
  try { out[s.as] = await rpc(s.path, fill(s.input)); }
  catch (e) { if (!s.optional) { console.log(JSON.stringify({ error: String(e.message), done: Object.keys(out) })); process.exit(1); } out[s.as] = { error: String(e.message) }; }
}
console.log(JSON.stringify(out));
