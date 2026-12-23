// Arlo's app: Today | Quiz | Progress
(function () {
  const { $, $$, esc } = PD;
  const root = $('#app'), nav = $('#nav');
  let tab = window.START_TAB || 'today';
  let view = null;               // section id being looked at (not today's)
  let sess = PD.load('pd_sess', null);   // current session {id,start,sec,phase,secs,dismissed}
  let quiz = null;               // running quiz
  let note = '';
  const S = () => PD.S;
  const saveSess = () => PD.store('pd_sess', sess);
  const todayStr = () => PD.today();

  // ---------- progress helpers ----------
  const secLabel = s => s.id + ' ' + s.title;
  const startedSecs = () => PD.sections.filter(s => PD.revised(s.id) || S().sess.some(x => (x.secs || []).includes(s.id)) || (sess && (sess.secs || []).includes(s.id)));
  const lastTicked = n => PD.sections.filter(s => PD.revised(s.id)).sort((a, b) => S().ticks[b.id].r - S().ticks[a.id].r).slice(0, n);
  const missCount = () => Object.keys(S().miss).length;

  function missUpdate(code, col) {
    const m = S().miss;
    if (col === 'g') { if (m[code]) { m[code].n--; m[code].ts = Date.now(); if (m[code].n <= 0) delete m[code]; } }
    else m[code] = { n: (m[code] ? m[code].n : 0) + 1, ts: Date.now() };
  }
  const pick = (arr, n) => PD.shuffle(arr).slice(0, n);

  function warmItems() {
    const pool = startedSecs().flatMap(s => s.cards);
    if (!pool.length) return [];
    const recentIds = lastTicked(2).map(s => s.id);
    const recent = pool.filter(c => recentIds.includes(c.sec));
    const older = pool.filter(c => !recentIds.includes(c.sec));
    const missed = Object.keys(S().miss).sort((a, b) => S().miss[b].ts - S().miss[a].ts).map(k => PD.cardByCode[k]).filter(Boolean);
    let items = missed.slice(0, 3);
    items = items.concat(pick(recent.filter(c => !items.includes(c)), 3 - items.length));
    items = items.concat(pick(older.filter(c => !items.includes(c)), 2));
    if (items.length < 5) items = items.concat(pick(pool.filter(c => !items.includes(c)), 5 - items.length));
    return items.slice(0, 5);
  }

  // ---------- session ----------
  function startSession(secId) {
    const first = !S().sess.length && !startedSecs().length;
    sess = { id: PD.uid(), start: Date.now(), sec: secId, phase: 'write', secs: [], dismissed: 0 };
    const w = first ? [] : warmItems();
    saveSess();
    if (w.length) { sess.phase = 'warm'; saveSess(); startQuiz({ mode: 'warm', title: 'Warm-up', items: w }); }
    else render();
  }
  function endSession() {
    if (!sess) return;
    const min = Math.round((Date.now() - sess.start) / 60000);
    if (min >= 10) { S().sess.push({ id: sess.id, ts: sess.start, min, half: min < 30, secs: sess.secs || [] }); PD.save(); }
    else note = 'Session under 10 minutes, so it was not counted.';
    sess = null; saveSess(); view = null; tab = 'today'; render();
  }

  // ---------- quiz engine ----------
  function startQuiz(o) {
    quiz = Object.assign({ i: 0, res: [], phase: 'ask', cur: null, round: 1, all: [], anySelf: false, ans: {} }, o);
    quiz.all = o.items.slice();
    render();
  }
  async function checkAnswer(ans, dontKnow) {
    const c = quiz.items[quiz.i];
    quiz.cur = { ans, c, r: null };
    if (dontKnow) { quiz.cur.col = 'r'; quiz.cur.pts = c.p.map(() => false); quiz.cur.fb = ''; quiz.phase = 'result'; render(); return; }
    quiz.phase = 'marking'; render();
    let r = null;
    if (c.n && PD.numericOK(c, ans)) r = { pts: c.p.map(() => true), fb: '' };
    else r = await PD.mark(c, ans);
    if (!quiz || quiz.items[quiz.i] !== c) return;
    if (r) { quiz.cur.pts = r.pts; quiz.cur.fb = r.fb; quiz.cur.col = PD.colour(r.pts); quiz.phase = 'result'; }
    else { quiz.cur.self = true; quiz.anySelf = true; quiz.phase = 'self'; }
    render();
  }
  function selfMark(col) { const c = quiz.cur.c; quiz.cur.col = col; quiz.cur.pts = c.p.map(() => col === 'g' ? true : false); if (col === 'a') quiz.cur.pts[0] = true; quiz.cur.fb = ''; commitAnswer(); }
  function commitAnswer() {
    const q = quiz, cur = q.cur;
    q.res.push({ c: cur.c, col: cur.col, ans: cur.ans, self: !!cur.self });
    q.ans[cur.c.code] = cur.ans;
    S().qlog.push({ ts: Date.now(), c: cur.c.code, r: cur.col, o: cur.over ? 1 : 0 });
    missUpdate(cur.c.code, cur.col);
    if (S().qlog.length > 500) S().qlog = S().qlog.slice(-500);
    PD.save();
    q.i++; q.cur = null; q.phase = 'ask';
    if (q.i >= q.items.length) return finishQuiz();
    render();
  }
  function finishQuiz() {
    const q = quiz;
    if (q.mode === 'sec') {
      const missed = q.res.filter(r => r.col !== 'g').map(r => r.c);
      if (q.round === 1 && missed.length) { q.phase = 'retry'; q.retry = missed; render(); return; }
      tickRevised(q);
      return;
    }
    q.phase = 'summary'; render();
  }
  function tickRevised(q) {
    const id = q.secId, t = S().ticks[id] = S().ticks[id] || {};
    t.r = Date.now();
    if (q.anySelf && PD.hasFB() && PD.CFG.ai) { t.p = 1; S().pend[id] = { a: q.ans }; } else { delete t.p; delete S().pend[id]; }
    if (sess && !sess.secs.includes(id)) sess.secs.push(id);
    if (sess) { sess.phase = 'done'; sess.sec = id; saveSess(); }
    PD.save();
    q.phase = 'ticked'; render();
  }

  // ---------- views ----------
  function paceLine() {
    const p = PD.pace(S(), todayStr()), d = PD.diffText(p.diff);
    const wk = PD.weekDone(S(), todayStr()), tg = PD.weekTarget(todayStr());
    return `<span class="pill ${d.k}">${d.t}</span> <span class="sub">${wk} of ${tg} sessions this week</span>`;
  }
  function cardHTML(c, active) {
    const star = S().star[c.code];
    return `<div class="card ${c.m ? 'maths' : ''}">
      <div class="top"><div><span class="code">${c.code}</span><span class="q">${esc(c.q)}</span></div>${active ? `<button class="star" data-act="star" data-c="${c.code}" aria-label="Star and skip">${star ? '★' : '☆'}</button>` : ''}</div>
      <button class="link" data-act="rev" data-c="${c.code}">Have a go first, then tap</button>
      <div class="reveal hide" id="rv-${c.code}">${c.m ? `<b>Working and answer</b><div>${esc(c.a)}</div>` : `<ul class="pts">${c.p.map(p => `<li>${esc(p)}</li>`).join('')}</ul>`}</div>
      <div class="tiny">${c.m ? 'Maths book p' + esc(c.pg.replace('Maths book ', '')) : 'Revision guide p' + esc(c.pg)}</div></div>`;
  }
  function renderToday() {
    const s = view ? PD.sec(view) : (sess && sess.sec && sess.phase !== 'done' ? PD.sec(sess.sec) : PD.nextSection());
    if (!s) { root.innerHTML = `<h1>Chapter 1 done</h1><p>Every section in this upload is ticked. The next chapters arrive in the next update.</p>`; return; }
    const writing = sess && sess.phase === 'write' && !view && sess.sec === s.id;
    let h = '';
    if (note) { h += `<div class="note">${esc(note)}</div>`; note = ''; }
    h += `<div class="stick"><div class="top"><div><h1>${esc(s.id + ' ' + s.title)}</h1><div class="sub">Read ${esc(s.pg)} of the revision guide · ${s.cards.length} cards</div></div>${writing ? `<div class="timer" id="timer">0:00</div>` : ''}</div>
      <div>${paceLine()}</div></div>`;
    if (view) h += `<button class="link" data-act="closeview">← Back to today</button>`;
    if (sess && sess.phase === 'done' && !view) h += `<button class="btn" data-act="nextsec" data-s="${s.id}">Keep going: ${esc(s.id + ' ' + s.title)}</button><button class="btn alt" data-act="end">End session</button>`;
    if (!sess && !view) h += `<button class="btn" data-act="start" data-s="${s.id}">Start session</button>`;
    if (sess && !view && sess.sec === s.id && sess.phase === 'warm') h += `<button class="btn" data-act="resumewarm">Continue warm-up</button>`;
    if (writing) {
      h += `<div class="note">Write each question on the front of a card, the answer on the back. Write the code in the corner.</div>`;
      if (Date.now() - sess.start > 30 * 60000 && !sess.dismissed) h += `<div class="warn">30 minutes in. Take 5 if you want. <button class="link" data-act="dismiss">OK</button></div>`;
    }
    h += s.cards.map(c => cardHTML(c, writing)).join('');
    if (writing) {
      h += `<button class="btn" data-act="secquiz">Cards written: quiz me on this section</button>
        <div class="tiny">Stuck on a card for 2 minutes? Star it and move on.</div>
        <button class="link" data-act="end">End session now</button>`;
    }
    root.innerHTML = h;
    tick();
  }
  function renderQuizHome() {
    const pool = startedSecs().flatMap(s => s.cards);
    let h = `<h1>Quick quiz</h1><div class="sub">Type your answer. It is marked against the book's key points.</div>`;
    if (!pool.length) h += `<div class="note">The quiz opens once you have started your first section.</div>`;
    else {
      h += `<button class="btn" data-act="free" data-n="5">5 questions</button><button class="btn alt" data-act="free" data-n="10">10 questions</button>`;
      const mc = missCount();
      if (mc) h += `<button class="btn alt" data-act="free" data-n="miss">Cards I missed (${mc})</button>`;
    }
    if (Object.keys(S().pend).length) h += `<div class="note">${Object.keys(S().pend).length} section(s) were marked offline. They get checked when you are online.</div>`;
    root.innerHTML = h;
  }
  function freeItems(n) {
    const pool = startedSecs().flatMap(s => s.cards);
    const missed = Object.keys(S().miss).map(k => PD.cardByCode[k]).filter(Boolean);
    if (n === 'miss') return pick(missed, 10);
    n = +n; let items = pick(missed, Math.ceil(n * 0.4));
    items = items.concat(pick(pool.filter(c => !items.includes(c)), n - items.length));
    return PD.shuffle(items);
  }
  function renderProgress() {
    const d = todayStr(); let h = `<h1>Progress</h1><div>${paceLine()}</div><div class="sub">Dad sees these same bars.</div>` + PD.overallHTML(d);
    const cur = PD.chapters.find(ch => ch.sections.some(s => !PD.revised(s.id))) || PD.chapters[PD.chapters.length - 1];
    const shown = [cur]; const nx = PD.chapters[PD.chapters.indexOf(cur) + 1]; if (nx) shown.push(nx);
    shown.forEach(ch => { const st = PD.chStatus(S(), ch, d); h += PD.barHTML('Chapter ' + ch.id + ' ' + ch.title, `${ch.sections.filter(s => PD.revised(s.id)).length} of ${ch.sections.length} sections · due ${PD.fmtDate(ch.due)}`, st); });
    const mc = missCount(); if (mc) h += `<div class="note">${mc} card${mc === 1 ? '' : 's'} to practise. The warm-ups bring them back.</div>`;
    h += `<h2>Sections</h2>` + PD.sections.map(s => { const t = S().ticks[s.id] || {}; return `<button class="sec" data-act="open" data-s="${s.id}"><span class="id">${s.id}</span><span class="t">${esc(s.title)}<div class="tiny">due ${PD.fmtDate(s.due)}</div></span>
      <span title="Revised" class="tk rv ${t.r ? 'on' : ''} ${t.p ? 'pend' : ''}">${t.r ? '✓' : ''}</span><span title="Tested" class="tk ts ${t.t ? 'on' : ''}">${t.t ? '✓' : ''}</span><span title="Exam ready" class="tk ex ${t.e ? 'on' : ''}">${t.e ? '✓' : ''}</span></button>`; }).join('');
    h += `<div class="tiny">Boxes: Revised (blue) · Tested (green, from Easter) · Exam ready (red). A paler Revised box is waiting to be checked online.</div>`;
    h += `<div class="tiny" id="syncline">${syncText()}</div>`;
    root.innerHTML = h;
  }
  const syncText = () => PD.code ? (PD.syncErr ? 'Not syncing right now. Your ticks are safe on this phone. ' + String(PD.lastErr || '').slice(0, 120) : (PD.synced ? 'Synced with Dad ✓' : 'Connecting…')) : '';

  // ---------- quiz screens ----------
  function renderQuizScreen() {
    const q = quiz; let h = '';
    if (q.phase === 'summary') {
      const g = q.res.filter(r => r.col === 'g').length;
      h = `<h1>${esc(q.title)} done</h1><div class="flash ${g === q.res.length ? 'g' : 'a'}">${g} of ${q.res.length} fully right</div>`;
      h += q.res.filter(r => r.col !== 'g').map(r => `<div class="card"><span class="code">${r.c.code}</span>${esc(r.c.q)}</div>`).join('');
      h += `<button class="btn" data-act="qdone">${q.mode === 'warm' ? 'Start writing' : 'Done'}</button>`; root.innerHTML = h; return;
    }
    if (q.phase === 'retry') {
      h = `<h1>${esc(q.title)}</h1><div class="flash a">${q.retry.length} to try again</div><div class="sub">Look back at the cards, then answer these once more. Then the section is ticked.</div>`;
      h += q.retry.map(c => `<div class="card"><span class="code">${c.code}</span>${esc(c.q)}</div>`).join('');
      h += `<button class="btn" data-act="retry">Try them again</button>`; root.innerHTML = h; return;
    }
    if (q.phase === 'ticked') {
      const nxt = PD.nextSection(), s = PD.sec(q.secId);
      h = `<h1>${esc(secLabel(s))}</h1><div class="flash g">✓ Revised ticked${S().ticks[q.secId].p ? ' (waiting to be checked online)' : ''}</div>`;
      if (nxt) h += `<button class="btn" data-act="nextsec" data-s="${nxt.id}">Keep going: ${esc(nxt.id + ' ' + nxt.title)}</button>`;
      h += `<button class="btn alt" data-act="end">End session</button>`; root.innerHTML = h; return;
    }
    const c = q.items[q.i];
    h = `<div class="top"><h1>${esc(q.title)}</h1><span class="sub">${q.i + 1} of ${q.items.length}</span></div>`;
    h += `<div class="card ${c.m ? 'maths' : ''}"><span class="code">${c.code}</span><span class="q">${esc(c.q)}</span></div>`;
    if (q.phase === 'ask') {
      h += `<textarea id="ans" placeholder="Type your answer (or use the mic on your keyboard)"></textarea>
        <button class="btn" data-act="check">Check</button><button class="link" data-act="dk">I don't know</button>`;
    } else if (q.phase === 'marking') {
      h += `<div class="note">Marking…</div>`;
    } else if (q.phase === 'self') {
      h += `<div class="note">Can't mark this online right now. Check yourself against the book's answer.${PD.lastErr && PD.hasFB() ? `<div class="tiny">${esc(PD.lastErr).slice(0, 160)}</div>` : ''}</div>`;
      h += c.m ? `<div class="reveal"><div>${esc(c.a)}</div></div>` : `<ul class="kp">${c.p.map(p => `<li class="n">${esc(p)}</li>`).join('')}</ul>`;
      h += `<div class="row"><button class="btn small g" data-act="self" data-v="g">Got it all</button><button class="btn small a" data-act="self" data-v="a">Some</button><button class="btn small r" data-act="self" data-v="r">Missed</button></div>`;
    } else if (q.phase === 'result') {
      const cur = q.cur, w = { g: 'All the points', a: 'Some of the points', r: 'Not this time' }[cur.col];
      h += `<div class="flash ${cur.col}">${w}</div><ul class="kp">${c.p.map((p, i) => `<li class="${cur.pts[i] ? 'y' : 'n'}">${cur.pts[i] ? '✓' : '✗'} ${esc(p)}</li>`).join('')}</ul>`;
      if (c.m) h += `<div class="reveal"><div>${esc(c.a)}</div></div>`;
      if (cur.fb) h += `<div class="note">${esc(cur.fb)}</div>`;
      if (cur.col !== 'g') h += `<button class="link" data-act="over">I said it differently</button>`;
      h += `<button class="btn" data-act="next">${q.i + 1 >= q.items.length ? 'Finish' : 'Next'}</button>`;
    }
    root.innerHTML = h;
    const ta = $('#ans'); if (ta) ta.focus();
  }

  // ---------- pairing ----------
  function renderPair() {
    nav.classList.add('hide');
    root.innerHTML = `<h1>Connect to Dad</h1><div class="sub">Dad gives you a code. Type it once.</div>
      <input type="text" id="codein" autocapitalize="none" autocomplete="off" autocorrect="off" spellcheck="false" placeholder="xxxx-xxxx-xxxx">
      <button class="btn" data-act="pair">Connect</button><div class="note hide" id="perr"></div>`;
  }

  // ---------- timer ----------
  let tm = null;
  function tick() {
    clearInterval(tm);
    const el = $('#timer'); if (!el || !sess) return;
    const f = () => { const s = Math.floor((Date.now() - sess.start) / 1000); const e = $('#timer'); if (e) e.textContent = Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
    f(); tm = setInterval(f, 1000);
  }

  // ---------- main render ----------
  function render() {
    nav.classList.remove('hide');
    $$('#nav button').forEach(b => b.classList.toggle('on', b.dataset.tab === tab && !quiz));
    if (PD.hasFB() && !PD.code) return renderPair();
    if (quiz) return renderQuizScreen();
    if (tab === 'quiz') return renderQuizHome();
    if (tab === 'progress') return renderProgress();
    renderToday();
  }
  PD.onChange = () => { if (!quiz && (tab === 'progress' || tab === 'today') && !document.activeElement.matches('textarea,input')) render(); };
  PD.onSync = () => { const e = $('#syncline'); if (e) e.textContent = syncText(); };

  // ---------- events ----------
  document.addEventListener('click', async e => {
    const nb = e.target.closest('#nav button');
    if (nb) { if (quiz && quiz.mode !== 'warm' && quiz.mode !== 'sec') quiz = null; if (!quiz) { tab = nb.dataset.tab; view = null; render(); } else if (quiz) { /* in a session quiz: keep going */ } return; }
    const b = e.target.closest('[data-act]'); if (!b) return;
    const a = b.dataset.act;
    if (a === 'pair') {
      const c = PD.cleanCode($('#codein').value);
      if (c.length !== 12) { const p = $('#perr'); p.textContent = 'The code has 12 letters and numbers.'; p.classList.remove('hide'); return; }
      PD.setCode(c); b.disabled = true; b.textContent = 'Connecting…';
      await PD.fbInit(); PD.syncStart(); render(); return;
    }
    if (a === 'start') return startSession(b.dataset.s);
    if (a === 'resumewarm') { const w = warmItems(); if (w.length) startQuiz({ mode: 'warm', title: 'Warm-up', items: w }); else { sess.phase = 'write'; saveSess(); render(); } return; }
    if (a === 'rev') { document.getElementById('rv-' + b.dataset.c).classList.toggle('hide'); return; }
    if (a === 'star') { const k = b.dataset.c; if (S().star[k]) delete S().star[k]; else S().star[k] = 1; PD.store('pd_state', S()); b.textContent = S().star[k] ? '★' : '☆'; return; }
    if (a === 'dismiss') { sess.dismissed = 1; saveSess(); render(); return; }
    if (a === 'closeview') { view = null; render(); return; }
    if (a === 'open') { view = b.dataset.s; tab = 'today'; render(); window.scrollTo(0, 0); return; }
    if (a === 'end') { quiz = null; endSession(); return; }
    if (a === 'secquiz') { const s = PD.sec(sess.sec); sess.phase = 'quiz'; saveSess(); startQuiz({ mode: 'sec', title: s.id + ' ' + s.title, secId: s.id, items: PD.shuffle(s.cards) }); return; }
    if (a === 'nextsec') { quiz = null; sess.sec = b.dataset.s; sess.phase = 'write'; saveSess(); view = null; tab = 'today'; render(); window.scrollTo(0, 0); return; }
    if (a === 'free') { const it = freeItems(b.dataset.n); if (it.length) startQuiz({ mode: 'free', title: 'Quick quiz', items: it }); return; }
    if (a === 'check') { const v = $('#ans').value.trim(); if (v) checkAnswer(v, false); return; }
    if (a === 'dk') return checkAnswer('', true);
    if (a === 'self') return selfMark(b.dataset.v);
    if (a === 'over') { quiz.cur.col = 'g'; quiz.cur.pts = quiz.cur.c.p.map(() => true); quiz.cur.over = 1; quiz.cur.fb = ''; renderQuizScreen(); return; }
    if (a === 'next') return commitAnswer();
    if (a === 'retry') { quiz.round = 2; quiz.items = quiz.retry; quiz.i = 0; quiz.res = []; quiz.phase = 'ask'; render(); return; }
    if (a === 'qdone') { const m = quiz.mode; quiz = null; if (m === 'warm') { sess.phase = 'write'; saveSess(); tab = 'today'; } render(); return; }
  });

  // ---------- offline answers get checked when back online ----------
  async function processPending() {
    const ids = Object.keys(S().pend); if (!ids.length || !navigator.onLine) return;
    for (const id of ids) {
      const ans = S().pend[id].a || {}; let ok = true;
      for (const code of Object.keys(ans)) {
        const c = PD.cardByCode[code]; if (!c) continue;
        let r = c.n && PD.numericOK(c, ans[code]) ? { pts: c.p.map(() => true) } : await PD.mark(c, ans[code]);
        if (!r) { ok = false; break; }
        if (PD.colour(r.pts) !== 'g') missUpdate(code, 'a');
      }
      if (!ok) return;
      const t = S().ticks[id]; if (t) { t.r = Date.now(); delete t.p; } delete S().pend[id]; PD.save();
    }
  }
  PD.onOnline = () => processPending();

  render();
  (async () => { if (PD.hasFB() && PD.code) { await PD.fbInit(); PD.syncStart(); PD.aiReady(); setTimeout(processPending, 2500); } })();
})();
