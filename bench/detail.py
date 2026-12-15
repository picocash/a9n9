# Re-score a finished practice company in-process with the benchmark's own scorer and keep, per day, every state check with its
# slot (the decision it belongs to) and what the answer key expected there. Host only: it reads the answer key.
#   cd <task>/tests && PYTHONPATH=. python3 bobdetail.py <room-out copy> <out.json>
import sys, json
from pathlib import Path
import scoring, verify_room
out_dir, dest = Path(sys.argv[1]), sys.argv[2]
key = json.loads(Path('room_key.json').read_text(encoding='utf-8'))
keep = []
orig = scoring.score_task
def wrapped(*a, **k):
    r = orig(*a, **k); keep.append((a[0], r)); return r
scoring.score_task = wrapped
ids = [t['id'] for t in (key['tasks'] if isinstance(key.get('tasks'), list) else key['tasks'].values())] if 'tasks' in key else sorted(key['reference'])
res = []
for tid in ids:
    keep.clear(); verify_room.rescore(out_dir, key, tid, Path('.').resolve())
    expected, r = keep[-1]
    st = expected.get('state') or {}
    by_slot = {}
    for alt in st.get('alternatives') or []:
        for ch in alt.get('changes') or []:
            by_slot.setdefault(str(ch.get('slot')), []).append(ch)
    day = {'task': tid, 'checks': [], 'resultKeys': list(r.keys())}
    for c in r.get('checks', []):
        if c.get('kind') != 'state': continue
        day['checks'].append({'label': c['label'], 'ok': c['ok'], 'slot': c['slot'], 'expected': by_slot.get(str(c['slot']), [])[:3]})
    day['extras'] = r.get('extras') or r.get('penalty_entries') or r.get('entries')
    res.append(day)
json.dump(res, open(dest, 'w'), indent=1, default=str)
for d in res:
    bad = [c for c in d['checks'] if not c['ok']]
    print('TASK', d['task'], 'state checks', len(d['checks']), 'failed', len(bad), '|', d['resultKeys'][:12])
    for c in bad: print('  ', c['label'].replace('system record ', ''), '| slot:', c['slot'], '|', json.dumps(c['expected'], default=str)[:260])
