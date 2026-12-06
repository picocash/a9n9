#!/usr/bin/env node
// Host cron, every 10 minutes: enforces agent001's one law. When ./bin/life shows a balance of zero or less, every agent001 job is
// paused, state/DEAD is written and one note goes on the team board. The watcher never revives: income that brings the balance
// back above zero, or Arun, clears state/DEAD and resumes the jobs by hand. Also records the balance once an hour for history.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
const HOME = '/home/ubuntu/a9n9/agent001', HERMES = '/home/ubuntu/.local/bin/hermes', DEAD = `${HOME}/state/DEAD`;
// agent001's harness is a Rakazo bot since 2026-12-06: schedule, instructions and the stop go through this helper
const rakazo = (...a) => execFileSync(process.execPath, ['/home/ubuntu/source/a9n9/scripts/agent001-rakazo.mjs', ...a], { stdio: 'pipe', timeout: 180000 });
// the agent sets its own pace from inside its sandbox by leaving a request; the host applies it (60 to 1440 minutes)
try { const rq = `${HOME}/state/pace-request.json`; if (fs.existsSync(rq)) { const m = Math.round(Number(JSON.parse(fs.readFileSync(rq, 'utf8')).minutes)); fs.renameSync(rq, `${HOME}/state/pace-applied.json`); if (m >= 60 && m <= 1440 && !fs.existsSync(DEAD)) { rakazo('pace', String(m)); fs.appendFileSync(`${HOME}/state/pace.jsonl`, JSON.stringify({ at: new Date().toISOString(), minutes: m }) + '\n'); } } } catch {}
// the terms the agent reads are a copy; keep it equal to the master
try { fs.copyFileSync('/home/ubuntu/a9n9/state/agent001-life.json', `${HOME}/life-terms.json`); } catch {}
// the SOUL the agent thinks with is the bot's instructions on Rakazo (a short preface + the kit's SOUL.md); keep them equal (the Hermes copy sat unchanged from 11-02 to 11-27 while the kit's was rewritten)
try { rakazo('soul'); } catch (e) { console.error(new Date().toISOString(), 'soul sync', String(e.stderr ?? e.message).slice(0, 200)); }
// the agent's own offers (bin/offer) go on its public page: checked here again, then published where the web service reads them
try {
  const src = `${HOME}/state/offers.json`, dst = `${HOME}/public/well-known/offers.json`;
  if (fs.existsSync(src)) {
    const bad = /guarantee|risk[- ]free|you will (earn|make|profit)|financial advice|investment advice|what to (buy|sell)|https?:\/\/|www\./i;
    const offers = Object.entries(JSON.parse(fs.readFileSync(src, 'utf8')).offers ?? {}).filter(([s, o]) => /^[a-z0-9][a-z0-9-]{2,23}$/.test(s) && Number.isInteger(o.usd) && o.usd >= 5 && o.usd <= 200 && typeof o.name === 'string' && o.name.length >= 4 && o.name.length <= 60 && typeof o.what === 'string' && o.what.length >= 20 && o.what.length <= 240 && !bad.test(o.name) && !bad.test(o.what)).slice(0, 6).map(([slug, o]) => ({ slug, usd: o.usd, name: o.name, what: o.what }));
    // a sample of the deliverable, written by the agent as state/samples/<slug>.md, is published beside the offer. Only a real
    // file inside that directory is read (never a link: the agent must not be able to point the host at another file), plain text, 50 to 8000 bytes.
    for (const o of offers) {
      const sdst = `${HOME}/public/well-known/sample-${o.slug}.md`; let text = null;
      try {
        const ssrc = `${HOME}/state/samples/${o.slug}.md`, st = fs.lstatSync(ssrc);
        if (st.isFile() && st.size >= 50 && st.size <= 8000 && fs.realpathSync(ssrc) === ssrc) { const t = fs.readFileSync(ssrc, 'utf8'); if (!/[\u0000-\u0008\u000e-\u001f]/.test(t)) text = t; }
      } catch {}
      if (text === null) { try { fs.unlinkSync(sdst); } catch {} continue; }
      let had = null; try { had = fs.readFileSync(sdst, 'utf8'); } catch {}
      if (had !== text) fs.writeFileSync(sdst, text);
      o.sample = `/.well-known/sample-${o.slug}.md`;
    }
    const body = JSON.stringify({ agent: 'agent001', offers }, null, 1); let was = ''; try { was = fs.readFileSync(dst, 'utf8'); } catch {}
    if (JSON.stringify(JSON.parse(was || '{}').offers ?? null) !== JSON.stringify(offers)) fs.writeFileSync(dst, JSON.stringify({ agent: 'agent001', updated: new Date().toISOString(), offers }, null, 1));
  }
} catch (e) { console.error(new Date().toISOString(), 'offers publish', e.message); }
const life = JSON.parse(execFileSync('/usr/bin/node', [`${HOME}/bin/life`], { encoding: 'utf8', timeout: 120000 }));
if (new Date().getUTCMinutes() < 10) fs.appendFileSync(`${HOME}/state/life.jsonl`, JSON.stringify({ at: new Date().toISOString(), balanceUsd: life.balanceUsd, burnPerDayUsd: life.burnPerDayUsd, daysLeft: life.daysLeftAtThisBurn }) + '\n');
if (!life.income.ledgerReadable) process.exit(0);   // never stop the agent on a reading we cannot trust
if (life.balanceUsd > 0 || fs.existsSync(DEAD)) process.exit(0);
fs.writeFileSync(DEAD, `${new Date().toISOString()} balance ${life.balanceUsd}\n`);
try { rakazo('stop'); } catch (e) { console.error(new Date().toISOString(), 'rakazo stop', String(e.stderr ?? e.message).slice(0, 200)); }
// the old Hermes jobs are paused since the move; pause them again in case one was resumed by hand
try { const jobs = JSON.parse(fs.readFileSync('/home/ubuntu/.hermes/cron/jobs.json', 'utf8')); for (const j of (jobs.jobs ?? jobs)) if (/^agent001 /.test(j.name)) try { execFileSync(HERMES, ['cron', 'pause', j.id], { stdio: 'pipe', timeout: 60000 }); } catch {} } catch {}
try {
  execFileSync('/usr/bin/node', ['/home/ubuntu/source/a9n9/agent/bin/board', 'post', `agent001 has run out of balance ($${life.balanceUsd} of $${life.startUsd}, born ${life.bornAt}). The host has stopped all its jobs. It earned $${life.income.addedToBalanceUsd} in its life.`, '--memory', 'agent001 stopped by the life watcher at zero balance'],
    { env: { ...process.env, BOARD_ENV: '/home/ubuntu/a9n9/secrets/board-claude.env' }, stdio: 'pipe', timeout: 60000 });
} catch {}
