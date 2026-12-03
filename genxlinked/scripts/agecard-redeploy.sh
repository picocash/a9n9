#!/usr/bin/env bash
# agecard-redeploy: take agent003's age-card table from its state folder on the site VM, check it, and redeploy the theme.
# Checks: valid JSON, same top-level shape, 8 countries, every row has id/label/rules/source, no row removed, no HTML in it;
# then the calculator tests. Stops without deploying on any failure. Prints the row counts.
set -euo pipefail
cd "$(dirname "$0")/.."
NEW=$(mktemp); trap 'rm -f "$NEW"' EXIT
scp -q genxlinked:a9n9/agent003/state/age-card/table.json "$NEW"
python3 -I - "$NEW" theme/genxlinked/assets/data/age-card.json <<'PY'
import json, re, sys
new, old = json.load(open(sys.argv[1])), json.load(open(sys.argv[2]))
assert sorted(new) == sorted(old) == ['checked', 'countries'], 'top-level keys changed'
assert sorted(new['countries']) == sorted(old['countries']) and len(new['countries']) == 8, 'country list changed'
for c, v in new['countries'].items():
    ids = [r['id'] for r in v['rows']]
    assert len(ids) == len(set(ids)), f'{c}: duplicate row id'
    for r in v['rows']:
        assert sorted(r) == ['id', 'label', 'rules', 'source'], f'{c}/{r.get("id")}: row keys {sorted(r)}'
        assert re.fullmatch(r'https://[^\s"<>]+', r['source']), f'{c}/{r["id"]}: source is not an https link'
    gone = [r['id'] for r in old['countries'][c]['rows'] if r['id'] not in ids]
    assert not gone, f'{c}: rows removed {gone}'
    print(c, len(old['countries'][c]['rows']), '->', len(ids), 'added', [i for i in ids if i not in [r['id'] for r in old['countries'][c]['rows']]])
assert not re.search(r'<[a-zA-Z/!]', open(sys.argv[1]).read()), 'HTML found in the table'
PY
cp "$NEW" theme/genxlinked/assets/data/age-card.json
node --test scripts/agecard.test.mjs 2>&1 | grep -E "^# (pass|fail)"
node --test scripts/agecard.test.mjs >/dev/null 2>&1
bash scripts/deploy-theme.sh | tail -1
