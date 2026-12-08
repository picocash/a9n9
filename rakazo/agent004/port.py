#!/usr/bin/env python3
"""Build agent004's kit for its Rakazo computer (2026-12-08). On Hermes the kit was mounted at /agent inside its container and
its working files were in /opt/data/workspace; on Rakazo both live in the bot's home, /home/rakazo/agent004. This copies the
kit and rewrites those fixed paths. Three things were Hermes- or Buzz-only and are replaced here, nothing else changes:
  - `pipeline open` made four tasks on a Hermes kanban board for three Hermes profiles. It now writes the same four briefs to
    state/desk/tasks-<cid>.json; the orchestrator runs the three stages as Rakazo subagents. A stage says who it is with
    PIPELINE_ROLE=<stage> (Hermes set HERMES_PROFILE for it).
  - `team send` and workspace/scripts/runs_post.sh posted to Buzz, retired 2026-12-08 (Arun). `team` here keeps the text and
    tells the agent how it reaches Arun on Rakazo. (runs_post.sh is the agent's own file; the hub replaces it once at the move.)
  - the wake signal (scripts-hermes/signal.mjs) is run every 2 minutes inside a copy of the computer by the hub.
port.py <kit source dir> <out dir>"""
import os, re, shutil, sys
SRC, out = sys.argv[1], os.path.join(sys.argv[2], 'agent004')
DST = '/home/rakazo/agent004'
REWRITES = [("'/agent'", f"'{DST}'"), ('"/agent"', f'"{DST}"'), ('/agent/', f'{DST}/'), ('/opt/data/workspace', f'{DST}/workspace'), ('http://10.0.1.101:8860', 'https://tools.a9n9.net')]
WORDS = [('tell Arun on Buzz with /agent/bin/team send (--mention his pubkey)', 'tell Arun with the message_user tool'),
         ("write to Arun on Buzz (`/agent/bin/team send '<text>' --mention <Arun's pubkey>`)", 'write to Arun with the message_user tool'),
         ("tell Arun on Buzz with `/agent/bin/team send '<text>' --mention <Arun's pubkey>`", 'tell Arun with the message_user tool'),
         ("--source 'buzz <message id>'", "--source 'rakazo chat <date and time>'"), ("--from 'buzz <message id>'", "--from 'rakazo chat <date and time>'"),
         ('and the Buzz event id', ''), ('tell Arun on Buzz', 'tell Arun with message_user'), ('Ask him (Buzz or board)', 'Ask him (message_user or the board)'), ('tell him on Buzz', 'tell him with message_user'),
         ('report to Arun on Buzz', 'report to Arun in Rakazo'), ('an @agent004 message on Buzz, a DM, or mail', 'a message in your Rakazo chat or a group chat, or mail'),
         ('Answer Arun on Buzz or mail', 'Answer Arun in Rakazo or by mail'), ('post to Buzz #team (@mention Arun for alerts)', 'keeps a message for Arun and tells you to deliver it with message_user (Buzz is retired)'),
         ('Drip content goes to Arun (Buzz, the board, your notes)', 'Drip content goes to Arun (your Rakazo chat, the board, your notes)')]


def port_text(text):
    text = text.replace('/v1/agent/', '\x00V1AGENT\x00')          # the mail service's own URL path, not the kit folder
    for a, b in WORDS: text = text.replace(a, b)
    for a, b in REWRITES: text = text.replace(a, b)
    return text.replace('\x00V1AGENT\x00', '/v1/agent/')


def must(text, a, b, what):
    if text.count(a) != 1: sys.exit(f'port: expected exactly one "{what}" in the source, found {text.count(a)}')
    return text.replace(a, b)


TEAM = f"""#!{DST}/node/bin/node
// team — on Hermes this posted to Buzz #team. Buzz was retired on 2026-12-08 (Arun). The command stays so that old notes and
// routines that call it still end somewhere useful: it keeps the text and says how the message really reaches Arun now.
//   team send '<text>' [--mention ...] [--reply-to ...]     team read [n]
import fs from 'node:fs';
const [cmd, ...rest] = process.argv.slice(2), F = '{DST}/state/to-arun.jsonl';
const out = (o) => console.log(JSON.stringify(o, null, 1));
if (cmd === 'send') {{
  const text = rest[0] === '-' ? fs.readFileSync(0, 'utf8') : String(rest[0] ?? '');
  if (text.trim().length < 3) {{ out({{ ok: false, error: "usage: team send '<text>'" }}); process.exit(2); }}
  fs.appendFileSync(F, JSON.stringify({{ at: new Date().toISOString(), text }}) + '\\n');
  out({{ ok: true, sent: false, kept: F, next: 'NOT delivered yet. Buzz is retired. Deliver it now yourself: call the message_user tool with exactly this text. That is how Arun is told on Rakazo.', text }});
}} else if (cmd === 'read') {{
  const n = Number(rest[0]) || 10; let rows = []; try {{ rows = fs.readFileSync(F, 'utf8').split('\\n').filter(Boolean).slice(-n).map((l) => JSON.parse(l)); }} catch {{}}
  out({{ ok: true, note: 'Buzz is retired: there is no #team channel to read. Arun writes to you in your Rakazo chat. These are the last messages you kept for him.', messages: rows }});
}} else {{ out({{ ok: false, error: "usage: team send '<text>' | team read [n]" }}); process.exit(2); }}
"""

shutil.rmtree(out, ignore_errors=True); os.makedirs(f'{out}/bin')
left = []
for name in sorted(os.listdir(f'{SRC}/bin')):
    p = f'{SRC}/bin/{name}'
    if not os.path.isfile(p) or '.bak' in name: continue
    if name == 'buzz': continue                       # Buzz is retired: the binary is not carried over
    if name == 'team':
        open(f'{out}/bin/team', 'w', encoding='utf-8').write(TEAM); os.chmod(f'{out}/bin/team', 0o755); continue
    text = open(p, encoding='utf-8').read()
    if name == '_desk.mjs':
        text = must(text, "export const who = () => process.env.HERMES_PROFILE || 'default';", "export const who = () => process.env.PIPELINE_ROLE || process.env.HERMES_PROFILE || 'default';   // Rakazo: a stage subagent sets PIPELINE_ROLE", 'who()')
    if name == 'pipeline':
        a = text.index('  const mk = (title, assignee, body, parents = [])'); b = text.index("  journal(c.cid, 'open', 'opened', { tasks, board: 'desk', packMissing: p.missing });")
        how = "  const how = (s) => `You are the ${s} stage. Your role file is ${HOME}/profiles/${s}/SOUL.md: read it first and follow it. Start with: ${HOME}/bin/pipeline show ${c.cid}. Write your JSON to a file in ${HOME}/workspace/desk-tmp (format: ${HOME}/bin/pipeline schema ${s}) and record it with: PIPELINE_ROLE=${s} ${HOME}/bin/pipeline record ${c.cid} ${s} --file <file>. Fix every validation error it reports. Your final answer: 3 lines on what you recorded.`;\n"
        new = how + """  const briefs = {
    evidence: { stage: 'evidence', after: [], brief: `${head}\\n${how('evidence')}` },
    narrative: { stage: 'narrative', after: [], brief: `${head}\\n${how('narrative')}` },
    analyst: { stage: 'analyst', after: ['evidence', 'narrative'], brief: `${head}\\nThe evidence and narrative records are in. ${how('analyst')}` },
    report: { stage: 'report', after: ['analyst'], brief: `${head}\\nYou are the orchestrator (skill desk-pipeline). 1) ${HOME}/bin/pipeline risk ${c.cid}  2) ${HOME}/bin/pipeline show ${c.cid}  3) tell Arun with the message_user tool: the view, the 2 strongest observations, the strongest objection, the invalidation, the risk result with any failed check by name, and the intended paper order if it passed, all marked "for your decision"  4) log the analyst's prediction in predictions.md with a reminder for its check date  5) ${HOME}/bin/pipeline close ${c.cid} --note '<what you sent>'.` },
  };
  fs.mkdirSync(DESK, { recursive: true }); fs.writeFileSync(`${DESK}/tasks-${c.cid}.json`, JSON.stringify(briefs, null, 1));
  const tasks = Object.fromEntries(Object.keys(briefs).map((k) => [k, `${c.cid}:${k}`]));
"""
        text = text[:a] + new + text[b:]
        text = must(text, "  journal(c.cid, 'open', 'opened', { tasks, board: 'desk', packMissing: p.missing });\n  return { tasks, packMissing: p.missing };",
                    "  journal(c.cid, 'open', 'opened', { tasks, board: 'rakazo-subagents', packMissing: p.missing });\n  return { tasks, packMissing: p.missing, briefsFile: `${DESK}/tasks-${c.cid}.json`, next: 'Now run the stages in THIS run with the run_subagent tool: evidence and narrative together (give each its brief from briefsFile, word for word), then analyst when both are recorded, then do the report brief yourself. Do not do a stage\\'s work yourself.' };", 'open return')
        text = must(text, "const HERMES = ['/opt/hermes/bin/hermes', '/usr/local/bin/hermes'].find(", "const HERMES_UNUSED = ['/opt/hermes/bin/hermes', '/usr/local/bin/hermes'].find(", 'HERMES const')
    text = port_text(text).replace('create the 4 kanban tasks', 'write the 4 stage briefs (run them as subagents)')
    if text.startswith('#!/usr/bin/env node'): text = f'#!{DST}/node/bin/node' + text[len('#!/usr/bin/env node'):]
    for m in re.finditer(r"/home/ubuntu[^'\"`\s)]*|(?<![A-Za-z0-9.])/agent\b|10\.0\.\d+\.\d+|/opt/data|kanban", text):
        if name != '_picocash-wallet.mjs': left.append((name, m.group(0)))
    open(f'{out}/bin/{name}', 'w', encoding='utf-8').write(text); os.chmod(f'{out}/bin/{name}', os.stat(p).st_mode & 0o777)
for d in ('scripts-hermes', 'profiles', 'desk', 'skills'):
    for root, _, fs_ in os.walk(f'{SRC}/{d}'):
        for f in fs_:
            p = os.path.join(root, f); q = os.path.join(out, os.path.relpath(p, SRC)); os.makedirs(os.path.dirname(q), exist_ok=True)
            text = port_text(open(p, encoding='utf-8').read())
            if d == 'profiles': text = text.replace('Finish the kanban task with a 3-line summary.', 'End with a 3-line summary.').replace('kanban task', 'stage')
            open(q, 'w', encoding='utf-8').write(text); os.chmod(q, os.stat(p).st_mode & 0o777)
# desk-pipeline was rewritten for Rakazo subagents (rakazo/agent004/skills/desk-pipeline/SKILL.md)
_sk = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'skills/desk-pipeline/SKILL.md')
if os.path.exists(_sk): shutil.copy(_sk, f'{out}/skills/desk-pipeline/SKILL.md')
# Rakazo's watch command (2026-12-09: the wake-up check runs inside the computer as a watch routine)
_w = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'watch.mjs.tmpl'), encoding='utf-8').read().replace('__DST__', DST)
open(f'{out}/bin/watch', 'w', encoding='utf-8').write(_w); os.chmod(f'{out}/bin/watch', 0o755)
for f in ('goals.json',):
    if os.path.exists(f'{SRC}/{f}'): shutil.copy2(f'{SRC}/{f}', f'{out}/{f}')
soul = port_text(open(f'{SRC}/SOUL.md', encoding='utf-8').read()).replace(f'{DST}/', '~/agent004/')
open(f'{out}/SOUL.md', 'w', encoding='utf-8').write(soul)
print('tools', len(os.listdir(f'{out}/bin')), '| references left to the old container:', sorted(set(left)))
