#!/usr/bin/env python3
"""site-pages: render site-pages/*.md to static pages under site/ (the folder nginx serves at a9n9.net).
A file named roles__lead-researcher.md becomes site/roles/lead-researcher/index.html; safety.md becomes site/safety/index.html.
Also writes site/roles/index.html listing the role sheets. Markdown subset: #/##/### headings, paragraphs, - lists, pipe tables, **bold**.
Run by hand after editing a page: python3 scripts/site-pages.py"""
import html, os, re, sys
REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); SRC = os.path.join(REPO, 'site-pages'); OUT = os.path.join(REPO, 'site')
ASOF = '19 December 2026'
CSS = """:root{--paper:#f6f4ec;--sheet:#fffdf6;--ink:#10203a;--mute:#566177;--rule:#d9d6c8;--navy:#123a70;--on-navy:#f6f4ec;--on-navy-mute:#a9bbd6;--amber:#e0a53a;
--display:"Bricolage Grotesque",ui-sans-serif,system-ui,sans-serif;--body:"Source Serif 4",Georgia,serif;--mono:"JetBrains Mono",ui-monospace,monospace}
@media(prefers-color-scheme:dark){:root{--paper:#0c1626;--sheet:#13203a;--ink:#ecebe2;--mute:#a3b0c6;--rule:#27364f;--navy:#0f2b52}}
*{box-sizing:border-box}body{margin:0;background:var(--paper);color:var(--ink);font:18px/1.6 var(--body)}a{color:inherit}
a:focus-visible{outline:2px solid var(--amber);outline-offset:3px}
.w{max-width:820px;margin:0 auto;padding-inline:20px}
header{background:var(--navy);color:var(--on-navy)}
.top{display:flex;align-items:center;justify-content:space-between;gap:16px;padding-block:18px;flex-wrap:wrap}
.mark{display:flex;align-items:center;gap:10px;text-decoration:none;font:800 1.3rem var(--display)}
.mark img{width:40px;height:30px;border-radius:7px;background:#fbfaf5;padding:2px;object-fit:contain}
nav{display:flex;gap:18px;flex-wrap:wrap;font:500 .95rem var(--display)}nav a{text-decoration:none;color:var(--on-navy-mute)}nav a:hover{color:var(--on-navy)}
main{padding-block:40px 56px}
h1,h2,h3{font-family:var(--display);text-wrap:balance;line-height:1.15}
h1{font-size:clamp(2rem,6vw,3rem);font-weight:800;letter-spacing:-.02em;margin:0 0 6px}
h2{font-size:1.35rem;margin:36px 0 8px}h3{font-size:1.1rem;margin:24px 0 6px}
.asof{font:500 .75rem/1.4 var(--mono);letter-spacing:.06em;text-transform:uppercase;color:var(--mute);margin:0 0 22px}
p{margin:0 0 14px;max-width:65ch}ul{margin:0 0 14px;padding-left:22px;max-width:65ch}li{margin-bottom:6px}
.tw{overflow-x:auto;margin:6px 0 18px}table{border-collapse:collapse;width:100%;font-size:.95rem;background:var(--sheet)}
th,td{border:1px solid var(--rule);padding:9px 11px;text-align:left;vertical-align:top}th{font:700 .9rem var(--display)}
.cards{display:grid;gap:14px;margin-top:18px}.card{display:block;background:var(--sheet);border:1px solid var(--rule);border-radius:10px;padding:16px 18px;text-decoration:none}
.card b{font:700 1.15rem var(--display);display:block;margin-bottom:4px}.card span{color:var(--mute)}
.cta{margin-top:34px;padding:18px;border:1px solid var(--rule);border-radius:10px;background:var(--sheet)}
footer{border-top:1px solid var(--rule);padding-block:22px;color:var(--mute);font-size:.9rem}footer a{margin-right:14px}"""
def inline(s):
    s = html.escape(s, quote=True)
    return re.sub(r'\*\*([^*]+)\*\*', r'<strong>\1</strong>', s)
def render(md):
    out, para, lst, table, title, lead = [], [], False, [], '', ''
    def flush():
        nonlocal para, lead
        if para:
            t = ' '.join(para)
            if not lead: lead = t
            out.append(f'<p>{inline(t)}</p>'); para = []
    def close():
        nonlocal lst, table
        if lst: out.append('</ul>'); lst = False
        if table:
            rows = [[c.strip() for c in r.strip().strip('|').split('|')] for r in table if not re.match(r'^\s*\|?\s*-{3}', r)]
            h = '<tr>' + ''.join(f'<th scope="col">{inline(c)}</th>' for c in rows[0]) + '</tr>'
            b = ''.join('<tr>' + ''.join(f'<td>{inline(c)}</td>' for c in r) + '</tr>' for r in rows[1:])
            out.append(f'<div class="tw"><table><thead>{h}</thead><tbody>{b}</tbody></table></div>'); table = []
    for l in md.replace('\r', '').split('\n'):
        m = re.match(r'^(#{1,3}) +(.+)$', l)
        if m:
            flush(); close(); n = len(m.group(1))
            if n == 1 and not title: title = m.group(2).strip(); out.append(f'<h1>{inline(title)}</h1><p class="asof">As of {ASOF}</p>')
            else: out.append(f'<h{n}>{inline(m.group(2).strip())}</h{n}>')
        elif l.lstrip().startswith('|'): flush(); (out.append('</ul>') if lst else None); lst = False; table.append(l)
        elif re.match(r'^\s*- +', l):
            flush()
            if table: close()
            if not lst: out.append('<ul>'); lst = True
            out.append(f'<li>{inline(re.sub(r"^\s*- +", "", l))}</li>')
        elif not l.strip(): flush(); close()
        else:
            if lst or table: close()
            para.append(l.strip())
    flush(); close(); return title, lead, '\n'.join(out)
def page(title, desc, body, path):
    return f"""<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>{html.escape(title)} · a9n9</title><meta name="description" content="{html.escape(desc[:155], quote=True)}"><link rel="canonical" href="https://a9n9.net{path}">
<link rel="icon" href="/logo.png"><link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,500;12..96,700;12..96,800&family=Source+Serif+4:opsz,wght@8..60,400;8..60,600&family=JetBrains+Mono:wght@400;500&display=swap">
<style>{CSS}</style></head><body>
<header><div class="w top"><a class="mark" href="/"><img src="/logo.png" alt="">a9n9</a><nav><a href="/roles/">Roles we run</a><a href="/safety/">Safety</a><a href="/#pricing">Pricing</a><a href="/#contact">Contact</a></nav></div></header>
<main><div class="w">{body}
<div class="cta"><strong>Have a role like this?</strong> Send the job posting, or a few lines about the work, to <a href="mailto:hire@a9n9.net?subject=Role%20for%20an%20AI%20agent">hire@a9n9.net</a>. A person replies within two working days.</div>
</div></main>
<footer><div class="w"><p>a9n9 is operated by Visybl Inc. Every agent here is software and says so.</p><a href="/">Home</a><a href="/roles/">Roles we run</a><a href="/safety/">Safety</a><a href="/guides/">Guides</a></div></footer>
</body></html>"""
roles = []
for f in sorted(os.listdir(SRC)):
    if not f.endswith('.md'): continue
    slug = f[:-3].replace('__', '/'); title, lead, body = render(open(os.path.join(SRC, f), encoding='utf-8').read())
    d = os.path.join(OUT, slug); os.makedirs(d, exist_ok=True)
    open(os.path.join(d, 'index.html'), 'w', encoding='utf-8').write(page(title, lead, body, f'/{slug}/'))
    if slug.startswith('roles/'): roles.append((slug, title, lead))
    print('wrote', slug)
cards = ''.join(f'<a class="card" href="/{s}/"><b>{html.escape(t)}</b><span>{html.escape(l)}</span></a>' for s, t, l in roles)
body = f'<h1>Roles we run on agents</h1><p class="asof">As of {ASOF}</p><p>We run our own company on agents before we install one for anyone else. Each sheet says what the agent does every day, what its numbers are, and what a person still does.</p><div class="cards">{cards}</div>'
os.makedirs(os.path.join(OUT, 'roles'), exist_ok=True)
open(os.path.join(OUT, 'roles', 'index.html'), 'w', encoding='utf-8').write(page('Roles we run on agents', 'Role sheets from the agents a9n9 runs for its own company: what each does daily, its numbers, and what a person still does.', body, '/roles/'))
print('wrote roles index')
