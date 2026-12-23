// Shared code for Arlo's app and the Dad view. No secrets in here: the Firebase config in
// firebase-config.js is public by design; access is protected by Firestore rules + the pairing code.
(function () {
  const CFG = window.PD_CONFIG || {};
  const FB_BASE = 'https://www.gstatic.com/firebasejs/13.5.1/';
  const PD = (window.PD = { CFG, fb: null, ai: null, online: navigator.onLine });

  // ---------- small helpers ----------
  PD.$ = (s, r) => (r || document).querySelector(s);
  PD.$$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  PD.esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  PD.iso = d => { const z = new Date(d.getTime() - d.getTimezoneOffset() * 6e4); return z.toISOString().slice(0, 10); };
  PD.today = () => PD.iso(new Date());
  PD.dayNum = s => Math.round(Date.parse(s + 'T00:00:00Z') / 864e5);
  PD.fmtDate = s => new Date(s + 'T12:00:00').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
  PD.rnd = n => Math.floor(Math.random() * n);
  PD.shuffle = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = PD.rnd(i + 1);[a[i], a[j]] = [a[j], a[i]]; } return a; };
  PD.uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  PD.load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch (e) { return d; } };
  PD.store = (k, v) => localStorage.setItem(k, JSON.stringify(v));

  // ---------- content ----------
  PD.chapters = (window.PD_CH || []).slice().sort((a, b) => a.id - b.id);
  PD.sections = [];
  PD.cardByCode = {};
  PD.chapters.forEach(ch => ch.sections.forEach(s => {
    s.ch = ch.id; s.chTitle = ch.title;
    s.cards.forEach((c, i) => { c.code = s.id + '-' + (i + 1); c.sec = s.id; PD.cardByCode[c.code] = c; });
    s.dad = s.d || [];
    PD.sections.push(s);
  }));
  PD.sec = id => PD.sections.find(s => s.id === id);

  // ---------- plan (the pace ramp) ----------
  // sessions per day in each period: Christmas week 2, 28 Dec-3 Jan 3, 4 and 11 Jan 4 a week, then 5 a week
  PD.PLAN = [
    { f: '2026-12-23', t: '2026-12-27', r: 2 / 5 },
    { f: '2026-12-28', t: '2027-01-03', r: 3 / 7 },
    { f: '2027-01-04', t: '2027-01-17', r: 4 / 7 },
    { f: '2027-01-18', t: '2027-12-31', r: 5 / 7 }
  ];
  PD.EXAM_PLAN = '2027-06-01'; // exam date not known yet; plan runs to here
  PD.CARDS_TARGET = '2027-03-26';
  PD.planned = date => {
    const d = PD.dayNum(date); let tot = 0;
    PD.PLAN.forEach(p => { const a = PD.dayNum(p.f), b = PD.dayNum(p.t) + 1; const n = Math.max(0, Math.min(d, b) - a); tot += n * p.r; });
    return tot;
  };
  PD.weekTarget = date => { const d = PD.dayNum(date); const p = PD.PLAN.find(p => d >= PD.dayNum(p.f) && d <= PD.dayNum(p.t)) || (d < PD.dayNum(PD.PLAN[0].f) ? PD.PLAN[0] : PD.PLAN[3]); return Math.round(p.r * 7); };
  PD.deadline = W => { let d = PD.dayNum(PD.PLAN[0].f); for (let i = 0; i < 400; i++, d++) { const s = new Date(d * 864e5).toISOString().slice(0, 10); if (PD.planned(s) >= W - 1e-9) return s; } return PD.EXAM_PLAN; };
  let cum = 0;
  PD.sections.forEach(s => { s.prevW = cum; cum += s.w; s.cumW = cum; s.due = PD.deadline(s.cumW); });
  PD.chapters.forEach(ch => { const f = ch.sections[0], l = ch.sections[ch.sections.length - 1]; ch.prevW = f.prevW; ch.W = l.cumW - f.prevW; ch.due = l.due; });

  // ---------- state ----------
  const blank = () => ({ v: 1, ticks: {}, sess: [], miss: {}, qlog: [], star: {}, pend: {}, u: 0 });
  PD.S = Object.assign(blank(), PD.load('pd_state', {}));
  PD.code = localStorage.getItem('pd_code') || '';
  let pushT = null;
  PD.save = () => { PD.S.u = Date.now(); PD.store('pd_state', PD.S); PD.onChange && PD.onChange(); clearTimeout(pushT); pushT = setTimeout(PD.push, 700); };

  PD.merge = (a, b) => {
    const o = blank();
    new Set([...Object.keys(a.ticks || {}), ...Object.keys(b.ticks || {})]).forEach(k => {
      const x = (a.ticks || {})[k] || {}, y = (b.ticks || {})[k] || {}; const t = {};
      ['r', 't', 'e'].forEach(l => { const m = Math.max(x[l] || 0, y[l] || 0); if (m) t[l] = m; });
      if ((x.p && x.r === t.r) || (y.p && y.r === t.r)) t.p = 1;
      o.ticks[k] = t;
    });
    const seen = {}; o.sess = [];
    [].concat(a.sess || [], b.sess || []).forEach(s => { if (!seen[s.id]) { seen[s.id] = 1; o.sess.push(s); } });
    o.sess.sort((x, y) => x.ts - y.ts);
    const m = {}; const am = a.miss || {}, bm = b.miss || {};
    new Set([...Object.keys(am), ...Object.keys(bm)]).forEach(k => { const x = am[k], y = bm[k]; const w = !x ? y : !y ? x : (x.ts >= y.ts ? x : y); if (w) m[k] = w; });
    o.miss = m;
    const qs = {}; [].concat(a.qlog || [], b.qlog || []).forEach(q => qs[q.ts + q.c] = q);
    o.qlog = Object.values(qs).sort((x, y) => x.ts - y.ts).slice(-500);
    o.star = Object.assign({}, a.star, b.star);
    o.pend = Object.assign({}, b.pend, a.pend);
    Object.keys(o.pend).forEach(k => { if (!o.ticks[k] || !o.ticks[k].p) delete o.pend[k]; });
    o.u = Math.max(a.u || 0, b.u || 0);
    return o;
  };

  // ---------- progress maths ----------
  PD.revised = id => !!(PD.S.ticks[id] && PD.S.ticks[id].r);
  PD.doneW = () => PD.sections.reduce((n, s) => n + (PD.revised(s.id) ? s.w : 0), 0);
  PD.nextSection = () => PD.sections.find(s => !PD.revised(s.id)) || null;
  PD.weekStart = (date) => { const d = new Date(date + 'T12:00:00'); const k = (d.getDay() + 6) % 7; d.setDate(d.getDate() - k); return PD.iso(d); };
  PD.weekDone = (S, date) => { const a = new Date(PD.weekStart(date) + 'T00:00:00').getTime(); return S.sess.filter(s => s.ts >= a && s.ts < a + 7 * 864e5).reduce((n, s) => n + (s.half ? 0.5 : 1), 0); };
  PD.pace = (S, date) => {
    const done = PD.sections.reduce((n, s) => n + (S.ticks[s.id] && S.ticks[s.id].r ? s.w : 0), 0);
    const plan = PD.planned(date);
    return { done, plan, diff: done - plan };
  };
  PD.diffText = diff => {
    const h = Math.round(Math.abs(diff) * 2) / 2;
    if (diff >= 0.75) return { t: h + ' session' + (h === 1 ? '' : 's') + ' ahead', k: 'g' };
    if (diff > -1) return { t: 'On pace', k: 'g' };
    return { t: h + ' session' + (h === 1 ? '' : 's') + ' to catch up', k: 'a' };
  };
  // chapter bar status: red only when a section past its deadline is still not ticked
  PD.chStatus = (S, ch, date) => {
    const overdue = ch.sections.filter(s => date > s.due && !(S.ticks[s.id] && S.ticks[s.id].r));
    const done = ch.sections.reduce((n, s) => n + (S.ticks[s.id] && S.ticks[s.id].r ? s.w : 0), 0);
    const want = Math.max(0, Math.min(ch.W, PD.planned(date) - ch.prevW));
    const behind = want - done;
    let k = 'g', label = 'On pace';
    if (overdue.length) { k = 'r'; label = 'Past deadline: ' + overdue.map(s => s.id).join(', '); }
    else if (behind >= 1) { k = 'a'; label = (Math.round(behind * 2) / 2) + ' sessions to catch up'; }
    else if (done - want >= 0.75) { label = (Math.round((done - want) * 2) / 2) + ' ahead'; }
    return { k, label, done, want, pct: done / ch.W * 100, mark: want / ch.W * 100 };
  };
  PD.barHTML = (title, sub, st) => `<div class="bar-row"><div class="bar-top"><b>${PD.esc(title)}</b><span class="pill ${st.k}">${PD.esc(st.label)}</span></div>
    <div class="bar"><i class="${st.k}" style="width:${Math.min(100, st.pct)}%"></i><u style="left:${Math.min(100, st.mark)}%"></u></div>
    <div class="sub">${sub}</div></div>`;
  PD.overallHTML = date => {
    const a = PD.dayNum(PD.PLAN[0].f), b = PD.dayNum(PD.EXAM_PLAN), n = PD.dayNum(date);
    const pct = Math.max(0, Math.min(100, (n - a) / (b - a) * 100)); const wk = Math.max(0, Math.ceil((b - n) / 7));
    return `<div class="bar-row"><div class="bar-top"><b>Time to the exam</b><span class="pill n">${wk} weeks left</span></div>
    <div class="bar"><i class="n" style="width:${pct}%"></i></div><div class="sub">Plan runs to 1 June (exam date to be confirmed). Cards finished by 26 March, then testing and past papers.</div></div>`;
  };

  // ---------- Firebase (sync + AI marking) ----------
  PD.hasFB = () => !!(CFG.firebase && CFG.firebase.apiKey);
  PD.fbInit = async () => {
    if (PD.fb || !PD.hasFB()) return PD.fb;
    try {
      const A = await import(FB_BASE + 'firebase-app.js');
      const Au = await import(FB_BASE + 'firebase-auth.js');
      const F = await import(FB_BASE + 'firebase-firestore.js');
      const app = A.initializeApp(CFG.firebase);
      if (CFG.appCheckSiteKey) {
        const AC = await import(FB_BASE + 'firebase-app-check.js');
        AC.initializeAppCheck(app, { provider: new AC.ReCaptchaEnterpriseProvider(CFG.appCheckSiteKey), isTokenAutoRefreshEnabled: true });
      }
      const auth = Au.getAuth(app);
      await Au.signInAnonymously(auth);
      const db = F.initializeFirestore(app, { localCache: F.persistentLocalCache() });
      PD.fb = { app, F, db };
    } catch (e) { console.warn('Firebase unavailable', e); PD.lastErr = 'Firebase: ' + (e.message || e); PD.fb = null; }
    return PD.fb;
  };
  const docRef = name => PD.fb.F.doc(PD.fb.db, 'f', PD.code, 'd', name);
  PD.push = async () => {
    if (!PD.fb || !PD.code || PD.role === 'dad') return;
    try { await PD.fb.F.setDoc(docRef('arlo'), { s: JSON.stringify(PD.S), u: PD.S.u }); PD.synced = Date.now(); PD.syncErr = null; } catch (e) { PD.syncErr = e; PD.lastErr = 'Sync: ' + (e.message || e); }
    PD.onSync && PD.onSync();
  };
  // subscribe to a doc; cb(parsedObject)
  PD.watch = (name, cb) => {
    if (!PD.fb || !PD.code) return;
    PD.fb.F.onSnapshot(docRef(name), snap => { if (snap.exists()) { try { cb(JSON.parse(snap.data().s)); } catch (e) { } } PD.synced = Date.now(); PD.onSync && PD.onSync(); }, err => { PD.syncErr = err; PD.lastErr = 'Sync: ' + (err.message || err); PD.onSync && PD.onSync(); });
  };
  PD.putDoc = async (name, obj) => { if (!PD.fb || !PD.code) return; try { await PD.fb.F.setDoc(docRef(name), { s: JSON.stringify(obj), u: Date.now() }); } catch (e) { console.warn(e); } };
  PD.syncStart = () => {
    if (!PD.fb || !PD.code) return;
    PD.watch('arlo', remote => {
      if (PD.role === 'dad') { PD.remote = remote; PD.onRemote && PD.onRemote(); return; }
      const m = PD.merge(PD.S, remote);
      if (JSON.stringify(m) !== JSON.stringify(PD.S)) { PD.S = m; PD.store('pd_state', PD.S); PD.onChange && PD.onChange(); if (m.u > (remote.u || 0)) { clearTimeout(pushT); pushT = setTimeout(PD.push, 700); } }
    });
    if (PD.role !== 'dad') PD.push();
  };
  PD.newCode = () => { const c = '23456789abcdefghjkmnpqrstuvwxyz'; const a = new Uint8Array(12); crypto.getRandomValues(a); return Array.from(a, x => c[x % 31]).join(''); };
  PD.fmtCode = c => c.replace(/(.{4})(?=.)/g, '$1-');
  PD.cleanCode = s => s.toLowerCase().replace(/[^a-z0-9]/g, '');
  PD.setCode = c => { PD.code = c; localStorage.setItem('pd_code', c); };

  // ---------- AI marking ----------
  PD.aiReady = async () => {
    if (PD.ai) return PD.ai;
    if (!CFG.ai || !PD.hasFB() || !navigator.onLine) return null;
    const fb = await PD.fbInit(); if (!fb) return null;
    try {
      const AI = await import(FB_BASE + 'firebase-ai.js');
      const ai = AI.getAI(fb.app, { backend: new AI.GoogleAIBackend() });
      PD.ai = AI.getGenerativeModel(ai, { model: CFG.model || 'gemini-3.5-flash-lite', generationConfig: { responseMimeType: 'application/json', temperature: 0 } });
    } catch (e) { console.warn('AI unavailable', e); PD.lastErr = 'AI setup: ' + (e.message || e); PD.ai = null; }
    return PD.ai;
  };
  const withTimeout = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))]);
  const numsIn = s => {
    s = String(s).replace(/[\u00d7\u2715*]/g, 'x').replace(/\u2212/g, '-').replace(/,/g, '');
    const out = [];
    s = s.replace(/(-?\d+(?:\.\d+)?)\s*x\s*10\s*\^?\s*\(?(-?\d+)\)?/gi, (_, m, e) => { out.push(parseFloat(m) * Math.pow(10, parseInt(e, 10))); return ' '; });
    (s.match(/-?\d+(?:\.\d+)?(?:e-?\d+)?/gi) || []).forEach(x => out.push(parseFloat(x)));
    return out;
  };
  PD.numericOK = (card, ans) => { if (!card.n) return null; const got = numsIn(ans); return got.some(g => card.n.some(n => Math.abs(g - n) <= Math.abs(n) * 0.012)); };
  // returns {pts:[bool], fb} or null if it could not be marked by AI
  PD.mark = async (card, ans) => {
    const model = await PD.aiReady(); if (!model) return null;
    const keys = card.p.map((p, i) => (i + 1) + '. ' + p).join('\n');
    const prompt = 'You mark a 17-year-old\'s short answer against key points from a Product Design revision guide. For each key point say whether it is covered. Count a point as covered if the student clearly expresses the same idea in any wording, including synonyms, misspellings, and spoken or rambling style. Do not require exact words. Do not give credit for vague or wrong statements, or for a point that is only implied by the question itself. Where a key point says "use:" followed by examples, one correct example is enough. Ignore extra correct detail. If the student states something false about a key point, mark it not covered.' +
      (card.m ? ' This is a maths question: the final value must be correct (any equivalent unit or form is fine) for the result point to be covered.' : '') +
      '\nQuestion: ' + card.q + '\nKey points:\n' + keys + '\nStudent answer: """' + String(ans).slice(0, 800) + '"""\nReply ONLY as JSON: {"points":[{"id":1,"covered":true}],"feedback":"one friendly sentence naming what was missed, max 20 words, empty if nothing was missed"}';
    try {
      const r = await withTimeout(model.generateContent(prompt), 15000);
      const j = JSON.parse(r.response.text().replace(/^```json|```$/g, '').trim());
      const pts = card.p.map((_, i) => { const f = (j.points || []).find(x => +x.id === i + 1); return !!(f && f.covered); });
      return { pts, fb: String(j.feedback || '') };
    } catch (e) { console.warn('mark failed', e); PD.lastErr = 'Marking: ' + (e.message || e); return null; }
  };
  PD.colour = pts => { const n = pts.filter(Boolean).length; return n === pts.length ? 'g' : n === 0 ? 'r' : 'a'; };

  window.addEventListener('online', () => { PD.online = true; PD.onOnline && PD.onOnline(); });
  window.addEventListener('offline', () => { PD.online = false; });
  if ('serviceWorker' in navigator && false) navigator.serviceWorker.register('sw.js');
})();
