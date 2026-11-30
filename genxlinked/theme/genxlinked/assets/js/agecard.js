/* Gen X age card calculator (agent003 ask 7749441aba). Shown only on the piece with slug gen-x-age-card-calculator.
   Reader picks a birth year (1965-1980) and one of the countries in assets/data/age-card.json (agent003's table);
   the page lists each row's age and the calendar year the reader turns it. Nothing typed, nothing stored, nothing sent:
   the choice lives only in the link (?y=1971&c=ie). compute() is pure and tested in scripts/agecard.test.mjs. */
(function () {
  'use strict';
  var Y0 = 1965, Y1 = 1980;

  function compute(table, y, c, now) {
    var co = table && table.countries && Object.prototype.hasOwnProperty.call(table.countries, c) ? table.countries[c] : null;
    if (!co || !(y >= Y0 && y <= Y1) || y !== Math.floor(y)) return null;
    var rows = [];
    co.rows.forEach(function (r) {
      var u = r.rules.filter(function (x) { return x.born[0] <= y && y <= x.born[1]; })[0];
      if (!u) return;
      var last = /-last$/.test(r.id);
      var o = { id: r.id, label: r.label, text: u.text, source: /^https:\/\//.test(r.source) ? r.source : '', age: u.age, until: u.until == null ? null : u.until, every: u.every == null ? null : u.every, last: last };
      if (u.age === null) { o.status = 'none'; o.chip = 'Not offered'; o.when = 'No programme found'; rows.push(o); return; }
      o.year = y + u.age; o.untilYear = o.until === null ? null : y + o.until;
      var d = o.year - now;
      if (last) {
        o.status = d > 0 ? 'ahead' : d === 0 ? 'this-year' : 'past';
        o.chip = d > 1 ? 'Ends in ' + d + ' years' : d === 1 ? 'Ends next year' : d === 0 ? 'Ends this year' : 'Ended';
        o.when = 'Up to age ' + u.age + ' · ' + o.year;
      } else {
        o.status = o.untilYear !== null && now > o.untilYear ? 'past' : d > 0 ? 'ahead' : d === 0 ? 'this-year' : 'open';
        o.chip = o.status === 'past' ? 'Past the age range' : d > 1 ? 'In ' + d + ' years' : d === 1 ? 'Next year' : d === 0 ? 'This year' : 'Open to you now';
        o.when = o.until !== null && o.until !== u.age ? 'Ages ' + u.age + ' to ' + o.until + ' · ' + o.year + ' to ' + o.untilYear : 'Age ' + u.age + ' · ' + o.year;
      }
      if (o.every) o.when += o.every === 1 ? ' · every year' : ' · every ' + o.every + ' years';
      rows.push(o);
    });
    return { code: c, country: co.name, born: y, turns: now - y, now: now, rows: rows };
  }

  if (typeof module !== 'undefined' && module.exports) { module.exports = { compute: compute, Y0: Y0, Y1: Y1 }; return; }

  var box = document.getElementById('gxl-agecard'); if (!box) return;
  function h(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function toast(msg) { var t = h('div', 'gxl-toast', msg); document.body.appendChild(t); setTimeout(function () { t.remove(); }, 2500); }

  fetch(box.getAttribute('data-src'), { credentials: 'omit' }).then(function (r) { if (!r.ok) throw new Error('data'); return r.json(); }).then(function (table) {
    var codes = Object.keys(table.countries), now = new Date().getFullYear();
    box.textContent = '';
    box.appendChild(h('p', 'gxl-kicker', 'Gen X age card'));
    box.appendChild(h('h2', 'gxl-agecard-h', 'What starts when, for your year and your country'));
    var form = h('form', 'gxl-agecard-form'); form.addEventListener('submit', function (e) { e.preventDefault(); });
    function field(id, label, opts, first) {
      var w = h('div', 'gxl-agecard-field'), l = h('label', null, label), s = h('select'); l.htmlFor = id; s.id = id;
      var o0 = h('option', null, first); o0.value = ''; s.appendChild(o0);
      opts.forEach(function (o) { var e = h('option', null, o[1]); e.value = o[0]; s.appendChild(e); });
      w.appendChild(l); w.appendChild(s); form.appendChild(w); return s;
    }
    var years = []; for (var y = Y0; y <= Y1; y++) years.push([String(y), String(y)]);
    var selY = field('gxl-agecard-y', 'Year you were born', years, 'Choose a year');
    var selC = field('gxl-agecard-c', 'Country', codes.map(function (c) { return [c, table.countries[c].name]; }), 'Choose a country');
    box.appendChild(form);
    var out = h('div', 'gxl-agecard-out'); out.setAttribute('aria-live', 'polite'); box.appendChild(out);

    function link() { return location.origin + location.pathname + '?y=' + selY.value + '&c=' + selC.value; }
    function render() {
      var res = compute(table, Number(selY.value), selC.value, now);
      out.textContent = '';
      if (!res) { out.appendChild(h('p', 'gxl-agecard-empty', 'Choose your birth year and your country to see your card.')); return; }
      try { history.replaceState(null, '', location.pathname + '?y=' + res.born + '&c=' + res.code + location.hash); } catch (x) {}
      out.appendChild(h('h3', 'gxl-agecard-title', 'Born ' + res.born + ' · ' + res.country));
      out.appendChild(h('p', 'gxl-agecard-sub', 'You turn ' + res.turns + ' in ' + res.now + '. Each year below is the year you turn that age.'));
      var ul = h('ul', 'gxl-agecard-rows');
      res.rows.forEach(function (r) {
        var li = h('li', 'gxl-agecard-row is-' + r.status), top = h('div', 'gxl-agecard-top');
        top.appendChild(h('span', 'gxl-agecard-label', r.label)); top.appendChild(h('span', 'gxl-agecard-chip', r.chip));
        li.appendChild(top); li.appendChild(h('p', 'gxl-agecard-when', r.when));
        var p = h('p', 'gxl-agecard-text', r.text + ' ');
        if (r.source) { var a = h('a', null, 'Source'); a.href = r.source; a.target = '_blank'; a.rel = 'noopener'; p.appendChild(a); }
        li.appendChild(p); ul.appendChild(li);
      });
      out.appendChild(ul);
      out.appendChild(h('p', 'gxl-agecard-note', 'Checked ' + table.checked + '. Exact dates depend on your birthday and where you live, and rules change: follow the source on each line before you act. General information, not medical or financial advice.'));
      var acts = h('div', 'gxl-agecard-acts'), copy = h('button', 'gxl-btn', 'Copy the link to this card'); copy.type = 'button';
      copy.addEventListener('click', function () {
        var u = link();
        if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(u).then(function () { toast('Link copied'); }, function () { prompt('Copy this link', u); });
        else prompt('Copy this link', u);
      });
      acts.appendChild(copy);
      if (navigator.share) {
        var sh = h('button', 'gxl-btn gxl-btn-ghost', 'Share…'); sh.type = 'button';
        sh.addEventListener('click', function () { navigator.share({ title: 'Gen X age card', text: 'My Gen X age card: born ' + res.born + ', ' + res.country, url: link() }).catch(function () {}); });
        acts.appendChild(sh);
      }
      out.appendChild(acts);
      if (document.body.getAttribute('data-gxl-member') !== '1') {
        var j = h('form', 'gxl-answer-join gxl-first-join gxl-agecard-join');
        j.appendChild(h('p', 'gxl-fj-copy', 'Join GenXLinked free: one letter a week for people born 1965 to 1980. No password; we email you a 6-digit code.'));
        var jl = h('label', 'gxl-fj-label', 'Email'), ji = h('input', 'gxl-fj-email'), jb = h('button', 'gxl-btn', 'Join free');
        jl.htmlFor = 'gxl-agecard-email'; ji.id = 'gxl-agecard-email'; ji.type = 'email'; ji.required = true; ji.autocomplete = 'email'; ji.placeholder = 'you@example.com'; jb.type = 'submit';
        j.appendChild(jl); j.appendChild(ji); j.appendChild(jb);
        j.addEventListener('submit', function (e) {
          e.preventDefault(); if (!window.gxlJoin) return;
          var f1 = document.querySelector('.gxl-join-f1'); f1.querySelector('#gxl-join-email').value = ji.value.trim();
          window.gxlJoin.state.ref = ''; window.gxlJoin.open();
          if (f1.requestSubmit) f1.requestSubmit(); else f1.querySelector('button[type=submit]').click();
        });
        out.appendChild(j);
      }
    }
    var q = new URLSearchParams(location.search), qy = q.get('y') || '', qc = (q.get('c') || '').toLowerCase();
    if (/^\d{4}$/.test(qy) && Number(qy) >= Y0 && Number(qy) <= Y1) selY.value = qy;
    if (codes.indexOf(qc) >= 0) selC.value = qc;
    selY.addEventListener('change', render); selC.addEventListener('change', render);
    render();
  }).catch(function () { box.textContent = ''; box.appendChild(h('p', 'gxl-agecard-empty', 'The age card could not load. Reload the page to try again.')); });
})();
