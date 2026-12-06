#!/usr/bin/env node
// box: the command door of one agent's work machine (2026-12-06, agent001's move from Hermes to Rakazo).
// It runs INSIDE the agent's sandbox container, as the sandbox user, and does one thing: run a shell command in the agent's
// own folder and return what it printed. The agent's harness (a Rakazo bot on botvm) has no files and no keys of its own;
// its ./bin tools, its state and its secrets stay here, exactly where the host's own jobs expect them.
//
// Reached only through the tools service (tools.a9n9.net/v1/box/exec), which checks the agent's key and adds X-Box-Token.
// The container is on the sandbox network only, so nothing else on the box or the LAN can call it without that token.
//   POST /exec  {cmd, stdin?, timeoutSec?}  ->  {ok, code, stdout, stderr, ms, truncated}
//   GET  /livez
// Env: BOX_TOKEN (required), BOX_CWD (default /home/ubuntu/a9n9/agent001), BOX_PORT (8750), BOX_LOG (jsonl of commands, no output).
import http from 'node:http';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';

const TOKEN = process.env.BOX_TOKEN ?? '', CWD = process.env.BOX_CWD ?? '/home/ubuntu/a9n9/agent001', PORT = Number(process.env.BOX_PORT ?? 8750);
const LOG = process.env.BOX_LOG ?? '', MAX_OUT = 60_000, MAX_BODY = 2_000_000, MAX_RUNNING = 4;
if (TOKEN.length < 24) { console.error('BOX_TOKEN missing or too short'); process.exit(1); }
let running = 0;

const send = (res, code, body) => { const b = JSON.stringify(body); res.writeHead(code, { 'content-type': 'application/json', 'content-length': Buffer.byteLength(b) }); res.end(b); };
const same = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };
const cut = (s) => (s.length > MAX_OUT ? `${s.slice(0, MAX_OUT / 2)}\n[... ${s.length - MAX_OUT} characters left out ...]\n${s.slice(-MAX_OUT / 2)}` : s);
const note = (o) => { if (LOG) try { fs.appendFileSync(LOG, `${JSON.stringify({ at: new Date().toISOString(), ...o })}\n`); } catch { /* the log is a record, not a dependency */ } };

http.createServer((req, res) => {
  if (req.method === 'GET' && req.url === '/livez') return send(res, 200, { ok: true, running });
  if (req.method !== 'POST' || req.url !== '/exec') return send(res, 404, { ok: false, error: 'not found' });
  if (!same(req.headers['x-box-token'] ?? '', TOKEN)) return send(res, 401, { ok: false, error: 'unauthorized' });
  const chunks = []; let size = 0;
  req.on('data', (d) => { size += d.length; if (size > MAX_BODY) req.destroy(); else chunks.push(d); });
  req.on('end', () => {
    let j; try { j = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { return send(res, 400, { ok: false, error: 'body must be JSON' }); }
    const cmd = typeof j.cmd === 'string' ? j.cmd : '';
    if (!cmd.trim() || cmd.length > 20_000) return send(res, 400, { ok: false, error: 'cmd is required (up to 20,000 characters)' });
    if (running >= MAX_RUNNING) return send(res, 429, { ok: false, error: `${MAX_RUNNING} commands are already running; wait for one to finish` });
    const timeoutSec = Math.min(900, Math.max(1, Number(j.timeoutSec) || 120)), t0 = Date.now();
    running++;
    // its own process group, so a timeout takes the whole tree down and not only the shell
    const child = spawn('bash', ['-lc', cmd], { cwd: CWD, env: { ...process.env, BOX_TOKEN: '', HOME: process.env.HOME ?? '/root' }, detached: true, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '', err = '', timedOut = false, done = false;
    const grab = (cur, d) => (cur.length < MAX_OUT * 4 ? cur + d.toString('utf8') : cur);
    child.stdout.on('data', (d) => { out = grab(out, d); }); child.stderr.on('data', (d) => { err = grab(err, d); });
    child.stdin.on('error', () => {}); child.stdin.end(typeof j.stdin === 'string' ? j.stdin : '');
    const timer = setTimeout(() => { timedOut = true; try { process.kill(-child.pid, 'SIGKILL'); } catch { /* already gone */ } }, timeoutSec * 1000);
    const finish = (code, error) => {
      if (done) return; done = true; clearTimeout(timer); running--;
      const ms = Date.now() - t0;
      note({ cmd: cmd.slice(0, 400), code, ms, timedOut, out: out.length, err: err.length });
      send(res, 200, { ok: !error && !timedOut && code === 0, code, ms, ...(timedOut ? { error: `stopped after ${timeoutSec} s` } : error ? { error } : {}), stdout: cut(out), stderr: cut(err), truncated: out.length > MAX_OUT || err.length > MAX_OUT });
    };
    child.on('error', (e) => finish(null, String(e.message)));
    child.on('close', (code) => finish(code));
  });
}).listen(PORT, '0.0.0.0', () => console.log(`box listening on ${PORT}, cwd ${CWD}`));
