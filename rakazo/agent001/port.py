#!/usr/bin/env python3
"""Build agent001's kit for its Rakazo computer (2026-12-06, Arun: "agent001 to run fully inside rakazo").

On Hermes the kit lived at /home/ubuntu/a9n9/agent001 on the home box and its tools called services on 127.0.0.1.
On Rakazo it lives in the bot's own home, /home/rakazo/agent001, on botvm, and has no local network: every service is
reached at its public address. This script copies the kit and rewrites those fixed paths and addresses. It changes no
tool logic. Run it again after any change to agent/bin; the sync job pushes the result to the bot.

  port.py <out dir>      writes <out dir>/agent001/{bin,lib,SOUL.md,policy.json,...} (no state, no secrets, no node)
"""
import os, re, shutil, stat, subprocess, sys

SRC = '/home/ubuntu/a9n9/agent001'          # the deployed kit (same files as repo agent/, plus the operator's json)
REPO = '/home/ubuntu/source/a9n9'
DST = '/home/rakazo/agent001'               # where it lives inside the bot computer
out = os.path.join(sys.argv[1], 'agent001')

REWRITES = [
    ("/home/ubuntu/source/a9n9/node_modules/playwright-core/index.mjs", f"{DST}/lib/node_modules/playwright-core/index.mjs"),
    ("/home/ubuntu/source/a9n9/services/tools/scripts/pay-e2e.mjs", f"{DST}/lib/pay-e2e.mjs"),
    ("/home/ubuntu/a9n9/agent001", DST),
    ("`/home/ubuntu/a9n9/${me}/state`", "`/home/rakazo/${me}/state`"),
    ("/home/ubuntu/a9n9/secrets", f"{DST}/secrets"),
    ("/home/ubuntu/a9n9/bin/buzz", f"{DST}/lib/buzz"),
    ('"$HOME/a9n9/secrets/', f'"{DST}/secrets/'),
    ('"$HOME/a9n9/bin/buzz"', f'"{DST}/lib/buzz"'),
    ("http://127.0.0.1:8810", "https://inbox.a9n9.net"),
    ("http://127.0.0.1:8830", "https://tools.a9n9.net/v1/nostr"),      # the Nostr signing service, through the tools service
    ("http://127.0.0.1:8860", "https://tools.a9n9.net"),
    ("execFileSync('node', [", "execFileSync(process.execPath, ["),
]
# Tools that cannot work outside Hermes or the home box: replaced by a one-line answer, so the agent is told and not left with a stack trace.
GONE = {
    'grok-usage': 'grok-usage read the Grok pool of the X Premium sign-in through the owner\'s browser on the old machine. Your thinking is on Rakazo now (./bin/life shows thinkingUsd); this tool has nothing to read.',
    'grok-xsearch': 'grok-xsearch used the xAI sign-in that only the old Hermes harness held. It did not move to Rakazo. Use parallel search, or bsky-search for Bluesky.',
    'publish-record': 'publish-record is run by the host, not by you.',
}
STUB = "#!{node}\nconsole.log(JSON.stringify({{ ok: false, error: {msg} }}, null, 1)); process.exit(4);\n"

shutil.rmtree(out, ignore_errors=True)
os.makedirs(f'{out}/bin'); os.makedirs(f'{out}/lib')
import json
left = []
for name in sorted(os.listdir(f'{SRC}/bin')):
    p = f'{SRC}/bin/{name}'
    if not os.path.isfile(p):
        continue
    if name in GONE:
        text = STUB.format(node=f'{DST}/node/bin/node', msg=json.dumps(GONE[name]))
    else:
        text = open(p, encoding='utf-8').read()
        for a, b in REWRITES:
            text = text.replace(a, b)
        if text.startswith('#!/usr/bin/env node'):
            text = f'#!{DST}/node/bin/node' + text[len('#!/usr/bin/env node'):]
        for m in re.finditer(r"/home/ubuntu[^'\"`\s)]*|127\.0\.0\.1:\d+|\.hermes", text):
            left.append((name, m.group(0)))
    open(f'{out}/bin/{name}', 'w', encoding='utf-8').write(text)
    os.chmod(f'{out}/bin/{name}', os.stat(p).st_mode & 0o777)

for f in ('policy.json', 'goals.json', 'sell-only.json', 'life-terms.json', 'fleet.json', 'affiliates.json'):
    if os.path.exists(f'{SRC}/{f}'):
        shutil.copy2(f'{SRC}/{f}', f'{out}/{f}')
# the wake signal and Rakazo's watch command (2026-12-09: the wake-up check runs inside the computer as a watch routine).
# The signal is the host's scripts/agent001-inbox-signal.mjs with the same path and address rewrites as the tools.
os.makedirs(f'{out}/scripts-hermes', exist_ok=True)
_sig = open(f'{REPO}/scripts/agent001-inbox-signal.mjs', encoding='utf-8').read()
for a_, b_ in REWRITES: _sig = _sig.replace(a_, b_)
open(f'{out}/scripts-hermes/signal.mjs', 'w', encoding='utf-8').write(_sig)
_w = open(f'{REPO}/rakazo/watch.mjs.tmpl', encoding='utf-8').read().replace('__DST__', DST)
open(f'{out}/bin/watch', 'w', encoding='utf-8').write(_w); os.chmod(f'{out}/bin/watch', 0o755)
soul = open(f'{SRC}/SOUL.md', encoding='utf-8').read().replace('/home/ubuntu/a9n9/agent001', DST)
open(f'{out}/SOUL.md', 'w', encoding='utf-8').write(soul)

# libraries: the browser driver the shared helper imports, the payment script as one bundled file, the Buzz command
shutil.copytree(f'{REPO}/node_modules/playwright-core', f'{out}/lib/node_modules/playwright-core', symlinks=False)
subprocess.run([f'{REPO}/node_modules/.bin/esbuild', f'{REPO}/services/tools/scripts/pay-e2e.mjs', '--bundle', '--platform=node', '--format=esm', '--target=node22',
                f'--outfile={out}/lib/pay-e2e.mjs', '--log-level=warning',
                '--banner:js=import { createRequire as __cr } from "node:module"; const require = __cr(import.meta.url);'], check=True, cwd=REPO)
shutil.copy2('/home/ubuntu/a9n9/bin/buzz', f'{out}/lib/buzz')

print('tools', len(os.listdir(f'{out}/bin')), '| replaced by a notice:', sorted(GONE))
print('references left to the old machine:', sorted(set(left)))
