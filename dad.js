// Dad view (Richie's phone): live progress, weekly Dad check, results
(function () {
  PD.role = 'dad';
  const { $, $$, esc } = PD;
  const root = $('#app'), nav = $('#nav');
  let tab = 'progress', chk = null;
  let D = Object.assign({ checks: [] }, PD.load('pd_dad', {}));
  PD.remote = PD.load('pd_remote', null);
  const R = () => PD.remote || { ticks: {}, sess: [], miss: {}, qlog: [], pend: {} };
  const saveD = () => { PD.store('pd_dad', D); PD.putDoc('dad', D); };
  const mergeD = r => { const m = {}; D.checks.concat(r.checks || []).forEach(c => m[c.id] = c); D.checks = Object.values(m).sort((a, b) => a.ts - b.ts); PD.store('pd_dad', D); };
  const sRev = id => !!(R().ticks[id] && R().ticks[id].r);
  const ago = ts => { if (!ts) return 'not yet'; const m = Math.round((Date.now() - ts) / 60000); if (m < 2) return 'just now'; if (m < 90) return m + ' min ago'; const h = Math.round(m / 60); if (h < 36) return h + ' hours ago'; return Math.round(h / 24) + ' days ago'; };
  const lastSeen = () => { const r = R(); const t = [(r.sess || []).slice(-1)[0] ? r.sess.slice(-1)[0].ts : 0, (r.qlog || []).slice(-1)[0] ? r.qlog.slice(-1)[0].ts : 0, r.u || 0]; return Math.max(...t); };

  function renderSetup() {
    nav.classList.add('hide');
    if (!PD.hasFB()) { root.innerHTML = `<h1>Dad view</h1><div class="warn">Firebase is not set up yet. Follow the setup steps, put your details in firebase-config.js, then open this page again.</div>`; return; }
    root.innerHTML = `<h1>Dad view</h1><div class="sub">First time on this phone.</div>
      <button class="btn" data-act="make">Make Arlo's pairing code</button>
      <h2>Already have a code?</h2><input type="text" id="codein" autocapitalize="none" autocomplete="off" autocorrect="off" spellcheck="false" placeholder="xxxx-xxxx-xxxx"><button class="btn alt" data-act="use">Use this code</button>`;
  }

  function renderProgress() {
    const d = PD.today(), r = R(), p = PD.pace(r, d), df = PD.diffText(p.diff);
    const wk = PD.weekDone(r, d), tg = PD.weekTarget(d);
    let h = `<h1>Arlo's progress</h1><div><span class="pill ${df.k}">${df.t}</span> <span class="sub">${wk} of ${tg} sessions this week · last active ${ago(lastSeen())}</span></div>`;
    if (!PD.remote) h += `<div class="note">Nothing has arrived from Arlo's phone yet. Once he has typed the code and opened the app, it shows here live.</div>`;
    h += PD.overallHTML(d);
    const cur = PD.chapters.find(ch => ch.sections.some(s => !sRev(s.id))) || PD.chapters[PD.chapters.length - 1];
    const shown = [cur]; const nx = PD.chapters[PD.chapters.indexOf(cur) + 1]; if (nx) shown.push(nx);
    shown.forEach(ch => { const st = PD.chStatus(r, ch, d); h += PD.barHTML('Chapter ' + ch.id + ' ' + ch.title, `${ch.sections.filter(s => sRev(s.id)).length} of ${ch.sections.length} sections · due ${PD.fmtDate(ch.due)}`, st); });
    h += `<h2>Sections</h2>` + PD.sections.map(s => { const t = r.ticks[s.id] || {}; return `<div class="sec"><span class="id">${s.id}</span><span class="t">${esc(s.title)}<div class="tiny">due ${PD.fmtDate(s.due)}${t.r ? ' · ticked ' + ago(t.r) : ''}</div></span><span class="tk rv ${t.r ? 'on' : ''} ${t.p ? 'pend' : ''}">${t.r ? '✓' : ''}</span><span class="tk ts ${t.t ? 'on' : ''}">${t.t ? '✓' : ''}</span><span class="tk ex ${t.e ? 'on' : ''}">${t.e ? '✓' : ''}</span></div>`; }).join('');
    const mk = Object.keys(r.miss || {}).length; h += `<div class="tiny">${mk} card${mk === 1 ? '' : 's'} on Arlo's practise list. Paler Revised box = marked offline, not yet confirmed.</div>`;
    h += `<div class="tiny" id="syncline">${syncText()}</div><div class="tiny">Pairing code: <b>${PD.fmtCode(PD.code)}</b></div><button class="link" data-act="newcode">Use a new code (starts again)</button>`;
    root.innerHTML = h;
  }
  const syncText = () => PD.syncErr ? 'Not connected right now. Showing the last data received. ' + String(PD.lastErr || '').slice(0, 140) : (PD.synced ? 'Live ✓' : 'Connecting…');

  // ---------- Dad check ----------
  function weekSections() {
    const r = R(), since = Date.now() - 7 * 864e5;
    let ids = new Set();
    (r.sess || []).filter(s => s.ts >= since).forEach(s => (s.secs || []).forEach(x => ids.add(x)));
    PD.sections.forEach(s => { const t = r.ticks[s.id]; if (t && t.r && t.r >= since) ids.add(s.id); });
    if (!ids.size) PD.sections.forEach(s => { if (sRev(s.id)) ids.add(s.id); });
    return PD.sections.filter(s => ids.has(s.id));
  }
  function buildCheck() {
    const secs = weekSections(); if (!secs.length) return null;
    const pool = secs.map(s => PD.shuffle(s.dad.map((q, i) => ({ s: s.id, i, q }))));
    const items = []; let k = 0;
    while (items.length < 10 && pool.some(a => a.length)) { const a = pool[k++ % pool.length]; if (a.length) items.push(a.shift()); }
    return PD.shuffle(items);
  }
  function renderCheck() {
    if (!chk) {
      const secs = weekSections();
      let h = `<h1>Dad check</h1><div class="sub">About 10 questions on this week's sections. Ask out loud. Arlo answers without cards. Then you mark.</div>`;
      if (!secs.length) h += `<div class="note">No sections ticked yet, so nothing to ask. Check back after Arlo's first sections.</div>`;
      else h += `<div class="card">${secs.map(s => `<div>${s.id} ${esc(s.title)}</div>`).join('')}</div><button class="btn" data-act="startchk">Start the check</button>`;
      root.innerHTML = h; return;
    }
    if (chk.done) { return renderResultsCard(chk.saved, true); }
    const it = chk.items[chk.i], s = PD.sec(it.s);
    let h = `<div class="top"><h1>Question ${chk.i + 1} of ${chk.items.length}</h1><span class="sub">${esc(s.id + ' ' + s.title)}</span></div><div class="card"><div class="q" style="font-size:1.15rem">${esc(it.q.q)}</div></div>`;
    if (!chk.show) h += `<button class="btn alt" data-act="showkp">Show key points</button>`;
    else h += `<ul class="kp">${it.q.p.map(p => `<li class="n">${esc(p)}</li>`).join('')}</ul>`;
    h += `<div class="row"><button class="btn small g" data-act="mark" data-v="g">Got it</button><button class="btn small a" data-act="mark" data-v="p">Partly</button><button class="btn small r" data-act="mark" data-v="m">Missed</button></div>`;
    h += `<button class="link" data-act="abort">Stop the check</button>`;
    root.innerHTML = h;
  }

  // ---------- results ----------
  const score = items => items.reduce((n, x) => n + (x.r === 'g' ? 1 : x.r === 'p' ? 0.5 : 0), 0);
  function renderResultsCard(c, justDone) {
    const by = {}; c.items.forEach(x => (by[x.s] = by[x.s] || []).push(x));
    const byCh = {}; c.items.forEach(x => { const ch = PD.sec(x.s).ch; (byCh[ch] = byCh[ch] || []).push(x); });
    const tot = score(c.items), n = c.items.length;
    let h = `<h1>${justDone ? 'Check done' : 'Check on ' + new Date(c.ts).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}</h1><div class="flash ${tot / n >= .8 ? 'g' : tot / n >= .5 ? 'a' : 'r'}">${tot} out of ${n}</div>`;
    h += `<h2>By section</h2><table class="res">` + Object.keys(by).map(s => { const sc = score(by[s]); return `<tr><td>${s} ${esc(PD.sec(s).title)}</td><td>${sc} / ${by[s].length}</td></tr>`; }).join('') + `</table>`;
    h += `<h2>By chapter</h2><table class="res">` + Object.keys(byCh).map(ch => `<tr><td>Chapter ${ch}</td><td>${score(byCh[ch])} / ${byCh[ch].length}</td></tr>`).join('') + `</table>`;
    const weak = c.items.filter(x => x.r !== 'g');
    if (weak.length) h += `<h2>Weak list from this check</h2><ul class="pts">` + weak.map(x => `<li>${x.s}: ${esc(PD.sec(x.s).dad[x.i].q)} <span class="tiny">(${x.r === 'p' ? 'partly' : 'missed'})</span></li>`).join('') + `</ul>`;
    h += `<button class="btn alt" data-act="share" data-id="${c.id}">Share these results</button>`;
    h += justDone ? `<button class="btn" data-act="chkclose">Done</button>` : '';
    root.innerHTML = h;
  }
  function renderResults() {
    if (!D.checks.length && !Object.keys(R().miss || {}).length) { root.innerHTML = `<h1>Results</h1><div class="note">Results appear here after your first Dad check.</div>`; return; }
    const last = D.checks.slice(-8);
    let h = `<h1>Results</h1>`;
    if (last.length) {
      h += `<h2>Trend (last ${last.length} checks)</h2><div class="spark">${last.map(c => `<b style="height:${Math.max(5, score(c.items) / c.items.length * 100)}%" title="${Math.round(score(c.items) / c.items.length * 100)}%"></b>`).join('')}</div><div class="tiny">${last.map(c => Math.round(score(c.items) / c.items.length * 100) + '%').join(' · ')}</div>`;
      h += `<h2>All checks</h2>` + D.checks.slice().reverse().map(c => `<button class="sec" data-act="viewchk" data-id="${c.id}"><span class="t">${new Date(c.ts).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })}</span><b>${score(c.items)} / ${c.items.length}</b></button>`).join('');
    }
    // weak list: sections with repeated partial/missed answers + Arlo's own practise list
    const wk = {}; D.checks.forEach(c => c.items.forEach(x => { if (x.r !== 'g') wk[x.s] = (wk[x.s] || 0) + 1; }));
    const ws = Object.entries(wk).sort((a, b) => b[1] - a[1]);
    h += `<h2>Weak list</h2><div class="sub">For the Easter testing phase. No rewriting cards.</div>`;
    h += ws.length ? `<ul class="pts">${ws.map(([s, n]) => `<li>${s} ${esc(PD.sec(s).title)} <span class="tiny">(${n} slip${n === 1 ? '' : 's'} in your checks)</span></li>`).join('')}</ul>` : `<div class="tiny">Nothing from your checks yet.</div>`;
    const mk = Object.entries(R().miss || {}).sort((a, b) => b[1].n - a[1].n || b[1].ts - a[1].ts).slice(0, 12);
    if (mk.length) h += `<div class="sub" style="margin-top:10px">Cards Arlo keeps missing in the quiz</div><ul class="pts">${mk.map(([k, v]) => PD.cardByCode[k] ? `<li><b>${k}</b> ${esc(PD.cardByCode[k].q)}</li>` : '').join('')}</ul>`;
    root.innerHTML = h;
  }
  function shareText(c) {
    const by = {}; c.items.forEach(x => (by[x.s] = by[x.s] || []).push(x));
    return 'Arlo Dad check ' + new Date(c.ts).toLocaleDateString('en-GB') + ': ' + score(c.items) + '/' + c.items.length + '\n' +
      Object.keys(by).map(s => s + ' ' + PD.sec(s).title + ': ' + score(by[s]) + '/' + by[s].length).join('\n') + '\nWeak: ' +
      (c.items.filter(x => x.r !== 'g').map(x => x.s + ' "' + PD.sec(x.s).dad[x.i].q + '"').join('; ') || 'none');
  }

  function render() {
    if (!PD.hasFB() || !PD.code) return renderSetup();
    nav.classList.remove('hide');
    $$('#nav button').forEach(b => b.classList.toggle('on', b.dataset.tab === tab));
    if (tab === 'progress') renderProgress(); else if (tab === 'check') renderCheck(); else renderResults();
  }
  PD.onRemote = () => { PD.store('pd_remote', PD.remote); if (tab === 'progress' || (tab === 'results')) render(); };
  PD.onSync = () => { const e = $('#syncline'); if (e) e.textContent = syncText(); };

  document.addEventListener('click', async e => {
    const nb = e.target.closest('#nav button');
    if (nb) { tab = nb.dataset.tab; if (tab !== 'check') chk = null; render(); return; }
    const b = e.target.closest('[data-act]'); if (!b) return; const a = b.dataset.act;
    if (a === 'make' || a === 'use') {
      const c = a === 'make' ? PD.newCode() : PD.cleanCode($('#codein').value);
      if (c.length !== 12) return alert('The code has 12 letters and numbers.');
      PD.setCode(c); await PD.fbInit(); PD.syncStart(); PD.watch('dad', mergeAndRender);
      if (a === 'make') { root.innerHTML = `<h1>Arlo's code</h1><div class="sub">Give Arlo this code. He types it once in his app. Keep it private.</div><div class="big">${PD.fmtCode(c)}</div><button class="btn" data-act="codeok">Done</button>`; nav.classList.add('hide'); return; }
      render(); return;
    }
    if (a === 'codeok') return render();
    if (a === 'newcode') { if (!confirm('Start again with a new code? Arlo would need to type the new one.')) return; ['pd_code', 'pd_remote', 'pd_dad'].forEach(k => localStorage.removeItem(k)); location.reload(); return; }
    if (a === 'startchk') { const items = buildCheck(); if (!items) return; chk = { items, i: 0, res: [], show: false }; render(); return; }
    if (a === 'showkp') { chk.show = true; render(); return; }
    if (a === 'mark') {
      const it = chk.items[chk.i]; chk.res.push({ s: it.s, i: it.i, r: b.dataset.v }); chk.i++; chk.show = false;
      if (chk.i >= chk.items.length) { const c = { id: PD.uid(), ts: Date.now(), items: chk.res }; D.checks.push(c); saveD(); chk.done = true; chk.saved = c; }
      render(); return;
    }
    if (a === 'abort') { chk = null; render(); return; }
    if (a === 'chkclose') { chk = null; tab = 'results'; render(); return; }
    if (a === 'viewchk') { renderResultsCard(D.checks.find(c => c.id === b.dataset.id), false); root.insertAdjacentHTML('beforeend', `<button class="link" data-act="back">← Back</button>`); return; }
    if (a === 'back') { render(); return; }
    if (a === 'share') { const c = D.checks.find(x => x.id === b.dataset.id); const t = shareText(c); try { if (navigator.share) await navigator.share({ text: t }); else { await navigator.clipboard.writeText(t); b.textContent = 'Copied'; } } catch (er) { } return; }
  });
  function mergeAndRender(r) { mergeD(r); if (tab === 'results') render(); }

  render();
  (async () => { if (PD.hasFB() && PD.code) { await PD.fbInit(); PD.syncStart(); PD.watch('dad', mergeAndRender); } })();
})();
