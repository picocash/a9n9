#!/usr/bin/env python3
"""Build agent002's kit for its Rakazo computer (2026-12-07). On Hermes the kit was mounted at /agent inside its container
and its working files were in /opt/data/workspace; on Rakazo both live in the bot's home, /home/rakazo/agent002. This copies
the kit and rewrites those fixed paths. It changes no tool logic.   port.py <kit source dir> <out dir>"""
import os, re, shutil, sys
SRC, out = sys.argv[1], os.path.join(sys.argv[2], 'agent002')
DST = '/home/rakazo/agent002'
REWRITES = [("'/agent'", f"'{DST}'"), ('"/agent"', f'"{DST}"'), ('/agent/', f'{DST}/'), ('/opt/data/workspace', f'{DST}/workspace'), ('http://10.0.1.101:8860', 'https://tools.a9n9.net')]
shutil.rmtree(out, ignore_errors=True); os.makedirs(f'{out}/bin')
left = []
for name in sorted(os.listdir(f'{SRC}/bin')):
    p = f'{SRC}/bin/{name}'
    if not os.path.isfile(p): continue
    if name == 'buzz':                     # the Buzz command is a binary
        shutil.copy2(p, f'{out}/bin/{name}'); continue
    text = open(p, encoding='utf-8').read()
    text = text.replace('/v1/agent/', '\x00V1AGENT\x00')          # the mail service's own URL path, not the kit folder
    for a, b in REWRITES: text = text.replace(a, b)
    text = text.replace('\x00V1AGENT\x00', '/v1/agent/')
    if text.startswith('#!/usr/bin/env node'): text = f'#!{DST}/node/bin/node' + text[len('#!/usr/bin/env node'):]
    for m in re.finditer(r"/home/ubuntu[^'\"`\s)]*|(?<![A-Za-z0-9.])/agent\b|10\.0\.\d+\.\d+|/opt/data", text):
        if name != '_picocash-wallet.mjs': left.append((name, m.group(0)))
    open(f'{out}/bin/{name}', 'w', encoding='utf-8').write(text); os.chmod(f'{out}/bin/{name}', os.stat(p).st_mode & 0o777)
# the wake signal and Rakazo's watch command (2026-12-09: the wake-up check runs inside the computer as a watch routine).
# The signal is agent002/scripts/events-signal.mjs; it reads the agent's own state and the kpi/ folder the hub copies in.
_repo = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
os.makedirs(f'{out}/scripts-hermes', exist_ok=True)
_sig = open(f'{_repo}/agent002/scripts/events-signal.mjs', encoding='utf-8').read().replace("process.env.AGENT002_ROOT || '/home/ubuntu/a9n9/agent002'", f"process.env.AGENT_HOME || '{DST}'").replace('http://10.0.1.101:8860', 'https://tools.a9n9.net')
open(f'{out}/scripts-hermes/signal.mjs', 'w', encoding='utf-8').write(_sig)
_w = open(f'{_repo}/rakazo/watch.mjs.tmpl', encoding='utf-8').read().replace('__DST__', DST)
open(f'{out}/bin/watch', 'w', encoding='utf-8').write(_w); os.chmod(f'{out}/bin/watch', 0o755)
shutil.copytree(f'{SRC}/node_modules', f'{out}/node_modules')
for f in ('affiliates.json', 'game.json', 'goals.json', 'parked.json', 'package.json', 'owner-facts.jsonl'):
    if os.path.exists(f'{SRC}/{f}'): shutil.copy2(f'{SRC}/{f}', f'{out}/{f}')
# the bot's computer has no LAN: `game today` and `game board` read the game's public address (2026-12-08, agent002 9c7f203a62)
if os.path.exists(f'{out}/game.json'):
    import json as _j
    g = _j.load(open(f'{out}/game.json')); g['lan'] = g.get('public') or g.get('lan'); open(f'{out}/game.json', 'w').write(_j.dumps(g, indent=1) + '\n')
soul = open(f'{SRC}/SOUL.md', encoding='utf-8').read().replace('/opt/data/workspace', '~/agent002/workspace').replace('/agent/', '~/agent002/')
open(f'{out}/SOUL.md', 'w', encoding='utf-8').write(soul)
print('tools', len(os.listdir(f'{out}/bin')), '| references left to the old container:', sorted(set(left)))
