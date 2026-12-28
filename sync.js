'use strict';
// حساب العائلة: كل الأجهزة المربوطة تشوف نفس المكتبة والضوابط.
// المفتاح هنا عام ومسموح نشره. البيانات ما تنقرأ إلا بمفتاح جهاز مربوط، وهو محفوظ في الجهاز نفسه.
const DB = 'https://siehrjkhicthhpyzrowr.supabase.co', DBKEY = 'sb_publishable_Plt6DK8ypurK5KZyRNMLdQ_Ryy7KTRg';
const LINK = 'kids-tv-link', SENT = 'kids-tv-sent', BEFORE = 'kids-tv-before', CLIP_MAX = 50 * 1024 * 1024;
const readJson = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
let link = readJson(LINK), sent = readJson(SENT) || {}, have = new Set(), syncing = null, again = false, pushT = 0, off = false, lastOk = 0, moving = false;
const isChild = () => link?.role === 'child';
const isParent = () => link?.role === 'parent';
const keep = (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, JSON.stringify(v)); } catch {} };

async function post(path, body) {
  const s = JSON.stringify(body), c = new AbortController(), t = setTimeout(() => c.abort(), 20000);
  try {
    const r = await fetch(DB + path, { method: 'POST', headers: { apikey: DBKEY, 'Content-Type': 'application/json' }, body: s, keepalive: s.length < 50000, signal: c.signal });
    const j = await r.json();
    if (!r.ok && !j.error) throw new Error(j.message || 'http ' + r.status);
    return j;
  } finally { clearTimeout(t); }
}
const rpc = (n, b) => post('/rest/v1/rpc/' + n, b);
const clipApi = (op, id, size) => post('/functions/v1/clip', { token: link.token, op, id, size });

// ---------- تحويل البيانات إلى عناصر ----------
const canon = (x) => Array.isArray(x) ? '[' + x.map(canon).join() + ']' : x && typeof x === 'object' ? '{' + Object.keys(x).sort().filter((k) => x[k] !== undefined).map((k) => JSON.stringify(k) + ':' + canon(x[k])).join() + '}' : JSON.stringify(x);
function mark32(s) { let a = 5381, b = 52711; for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a, 33) ^ c; b = Math.imul(b, 31) ^ c; } return (a >>> 0).toString(36) + (b >>> 0).toString(36) + s.length; }
// رقم الترتيب: كل عنصر أكبر من اللي قبله، فيبقى الترتيب نفسه في كل الأجهزة.
function order(l) { let m = 0; for (const v of l) { if (!(v.o > m)) v.o = m + 1; m = v.o; } }
function flat() {
  const m = new Map(), me = link.kid, mine = (k) => !me || k === me;
  if (isParent()) {
    order([...S.videos].reverse()); order(S.pending); order(S.kids);
    if (S.pin) m.set('set main', { pin: S.pin, paused: !!S.paused, tt: !!S.tt, seen: !!S.seen, off: S.off || [] });
    for (const { id, look, pal, ...k } of S.kids) m.set('kid ' + id, k);
    for (const { id, ...v } of S.videos) m.set('video ' + id, v);
    for (const { id, ...v } of S.pending) m.set('pending ' + id, v);
  }
  for (const k of S.kids) if (mine(k.id) && (k.look || k.pal)) m.set('look ' + k.id, { look: k.look, pal: k.pal });
  for (const [k, l] of Object.entries(S.fav)) if (mine(k)) for (const id of l) m.set('fav ' + k + '|' + id, {});
  for (const r of S.requests) if (mine(r.kid)) m.set('req ' + r.kid + '|' + r.id, {});
  for (const [d, ks] of Object.entries(S.log)) for (const [k, x] of Object.entries(ks)) if (mine(k) && (x.sec || x.done || x.ok || x.no)) m.set('log ' + d + '|' + k + '|' + link.dev, x);
  return m;
}
// يطبق عنصرًا وصل من جهاز ثاني.
function put(k, i, d) {
  const [a, b, c] = i.split('|'), list = { kid: S.kids, video: S.videos, pending: S.pending }[k];
  if (list) {
    if (!/^[\w-]+$/.test(i)) return;
    const n = list.findIndex((x) => x.id === i);
    if (!d) { if (n >= 0) list.splice(n, 1); return; }
    if (k !== 'kid' && !Array.isArray(d.kids) && k === 'video') return;
    const old = list[n] || {};
    const x = k === 'kid' ? { ...d, id: i, look: old.look, pal: old.pal } : { ...d, id: i };
    if (n >= 0) list[n] = x; else list.push(x);
  } else if (k === 'set') { if (d) Object.assign(S, { pin: d.pin, paused: !!d.paused, tt: !!d.tt, seen: !!d.seen, off: Array.isArray(d.off) ? d.off : [] }); }
  else if (k === 'look') { const x = S.kids.find((y) => y.id === a); if (x) { x.look = d?.look; x.pal = d?.pal; } }
  else if (k === 'fav') { const f = (S.fav[a] ??= []), n = f.indexOf(b); if (d && n < 0) f.push(b); if (!d && n >= 0) f.splice(n, 1); }
  else if (k === 'req') { const n = S.requests.findIndex((r) => r.kid === a && r.id === b); if (d && n < 0) S.requests.push({ kid: a, id: b }); if (!d && n >= 0) S.requests.splice(n, 1); }
  else if (k === 'log' && d && +d.sec >= 0) {
    const x = { sec: +d.sec, plays: d.plays || {} };
    for (const f of ['done', 'ok', 'no']) if (d[f] && typeof d[f] === 'object') x[f] = d[f];
    if (c === link.dev) (S.log[a] ??= {})[b] = x;
    else (((S.far ??= {})[a] ??= {})[b] ??= {})[c] = x;
  }
}
const STEP = { kid: 0, set: 1, video: 2, pending: 3, look: 4 };
function settleLists() {
  S.videos.sort((x, y) => (y.o || 0) - (x.o || 0)); S.pending.sort((x, y) => (x.o || 0) - (y.o || 0)); S.kids.sort((x, y) => (x.o || 0) - (y.o || 0));
  if (link.kid && S.kids.some((k) => k.id === link.kid)) S.cur = link.kid;
  else if (!S.kids.some((k) => k.id === S.cur)) S.cur = S.kids[0]?.id;
}

// ---------- المزامنة ----------
function sync() {
  if (!link || !S) return Promise.resolve();
  if (syncing) { again = true; return syncing; }
  return syncing = once().catch(() => { off = true; }).finally(() => {
    syncing = null;
    if (again) { again = false; setTimeout(sync, 300); }
  });
}
async function once() {
  const mine = link, old = dayKey(new Date(Date.now() - 40 * 864e5));
  for (const l of [S.log, S.far || {}]) for (const d of Object.keys(l)) if (d < old) delete l[d];
  // أول مرة في عائلة لها مكتبة: يستقبل فقط، عشان ما يكتب فوق إعداداتها.
  const m = mine.fresh ? new Map() : flat(), marks = new Map(), changes = [];
  for (const [key, d] of m) {
    const h = mark32(canon(d)); marks.set(key, h);
    if (sent[key] !== h) { const n = key.indexOf(' '); changes.push({ k: key.slice(0, n), i: key.slice(n + 1), d }); }
  }
  for (const key of Object.keys(sent)) if (!m.has(key)) { const n = key.indexOf(' '), k = key.slice(0, n); if (k === 'log') delete sent[key]; else changes.push({ k, i: key.slice(n + 1), g: true }); }
  const part = changes.slice(0, 500);
  const r = await rpc('kt_sync', { token: mine.token, since: mine.rev || 0, changes: part });
  if (link !== mine) return;
  if (r.error === 'token') return cut(true);
  if (r.error || !Array.isArray(r.items)) throw new Error(r.error || 'sync');
  off = false; lastOk = Date.now();
  for (const c of part) { const key = c.k + ' ' + c.i; if (c.g) delete sent[key]; else sent[key] = marks.get(key); }
  // إذا تغيّر شيء في هذا الجهاز أثناء الإرسال، يبقى تغييره ويرتفع في المرة الجاية.
  const now2 = r.items.length ? flat() : null, wrote = [];
  for (const x of r.items.sort((a, b) => (STEP[a.k] ?? 9) - (STEP[b.k] ?? 9))) {
    const key = x.k + ' ' + x.i, was = now2.get(key);
    if (was && marks.has(key) && mark32(canon(was)) !== marks.get(key)) continue;
    put(x.k, x.i, x.g ? null : x.d || {}); wrote.push(key);
  }
  delete mine.fresh; mine.rev = r.rev; mine.role = r.role; mine.kid = r.kid;
  if (r.items.length) {
    settleLists();
    const f = flat(); for (const key of wrote) if (f.has(key)) sent[key] = mark32(canon(f.get(key))); else delete sent[key];
  }
  keep(SENT, sent); keep(LINK, mine); store();
  if (r.items.length) { repaint(); if (r.items.some((x) => x.k === 'video')) tidy(); }
  if (changes.length > part.length) again = true;
  if (part.some((c) => c.k === 'video' && c.g && c.i.startsWith('fm'))) clipApi('sweep').catch(() => {});
  move();
}
// يحدّث الشاشة الحالية بدون ما يقطع فيديو أو يمسح شيء ينكتب.
function repaint() {
  if (document.querySelector('.pin')) return;
  const n = view.name;
  if (n === 'play') { if (!forKid(kid()).some((v) => v.id === view.id)) { go('home'); toast('أهلك غيّروا المكتبة'); } return; }
  if (['home', 'end', 'todo'].includes(n)) return (gate() || 'home') === n ? draw() : go('home');
  if (n === 'act') { if (gate() !== 'todo') go('home'); return; }
  if (n === 'yay') { if (view.wait && !gate()) go('home'); return; }
  if (n === 'acts') { if (!/INPUT|SELECT/.test(document.activeElement?.tagName)) { const y = scrollY; draw(); scrollTo(0, y); } return; }
  if (n === 'parent' || (n === 'library' && !view.sure) || n === 'gadget' || (n === 'review' && !view.preview && !S.pending.some((v) => !v.bad && v.id === view.shown))) draw();
}
// تنادى بعد كل حفظ. وقت العرض يكفي الإرسال كل 15 ثانية.
function touched() { if (!link || view.name === 'play') return; clearTimeout(pushT); pushT = setTimeout(sync, 1200); }
setInterval(() => { if (!document.hidden) { sync(); if (view.name === 'family') devices(); } }, 15000);
addEventListener('online', () => sync());

// ---------- فيديوهات الجوال ----------
async function scan() { try { have = new Set(await files('readonly', (s) => s.getAllKeys())); } catch {} }
const canPlay = (v) => kindOf(v.id) !== 'fm' || !link || v.up || have.has(v.id);
async function move() {
  if (moving || !link || !S) return;
  moving = true;
  const mine = link;
  try {
    await scan();
    for (const v of [...S.videos]) {
      if (link !== mine) return;
      if (kindOf(v.id) !== 'fm' || v.bad) continue;
      if (isParent() && !v.up && !v.big && have.has(v.id)) {
        const b = await files('readonly', (s) => s.get(v.id)), real = () => S.videos.find((x) => x.id === v.id);
        if (b.size > CLIP_MAX) { if (real()) { real().big = true; save(); } continue; }
        const u = await clipApi('put', v.id, b.size);
        if (u.error === 'full') { toast('امتلأ مخزن العائلة. احذف فيديوهات قديمة من جوالك.'); return; }
        if (!u.url) return;
        const r = await fetch(u.url, { method: 'PUT', headers: { 'Content-Type': b.type.startsWith('video/') ? b.type : 'video/mp4' }, body: b });
        if (!r.ok) return;
        if (real()) { real().up = true; save(); if (view.name === 'library') draw(); }
      } else if (isChild() && v.up && !have.has(v.id) && (!link.kid || v.kids.includes(link.kid))) {
        const u = await clipApi('get', v.id); if (!u.url) continue;
        const r = await fetch(u.url); if (!r.ok) continue;
        const b = await r.blob();
        try { await files('readwrite', (s) => s.put(b, v.id)); have.add(v.id); } catch { return; }
      }
    }
  } catch {} finally { moving = false; }
}

// ---------- الربط ----------
const digits = (s) => String(s).replace(/[٠-٩]/g, (c) => '٠١٢٣٤٥٦٧٨٩'.indexOf(c)).replace(/\D/g, '');
const gadgetName = () => /iPad/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1) ? 'آيباد' : /iPhone/.test(navigator.userAgent) ? 'آيفون' : /Android/.test(navigator.userAgent) ? 'أندرويد' : 'متصفح';
async function join(code) {
  code = digits(code);
  if (code.length !== 10) return 'الرمز 10 أرقام.';
  let r;
  try { r = await rpc('kt_join', { code, name: gadgetName() }); } catch { return 'ما قدرنا نوصل لحساب العائلة. تأكد من الإنترنت.'; }
  if (r.error) return { code: 'الرمز غلط أو انتهى. اطلع رمزًا جديدًا من جوال الأهل.', wait: 'محاولات كثيرة. انتظر 10 دقائق.', full: 'وصلتم أقصى عدد أجهزة، وهو 30.' }[r.error] || 'ما تم الربط.';
  const mine = { token: r.token, dev: r.dev, role: r.role, kid: r.kid, rev: 0, fresh: !r.empty };
  sent = {}; keep(SENT, sent);
  if (!r.empty) {
    if (S && !localStorage.getItem(BEFORE)) keep(BEFORE, S);
    S = { v: 1, pin: '', cur: '', paused: false, prem: S?.prem, log: {}, far: {}, fav: {}, requests: [], kids: [], videos: [], pending: [] };
  }
  link = mine; keep(LINK, link);
  if (!S) { view = { name: 'setup' }; draw(); return ''; }
  view = { name: 'wait' }; draw();
  await sync();
  await opened();
  return '';
}
async function opened() {
  if (!link) return;
  if (!S?.kids.length) { view = { name: 'wait', stuck: true }; return draw(); }
  go(isChild() ? 'home' : 'family');
  toast(isChild() ? 'انربط الجهاز بحساب العائلة' : 'حساب العائلة شغال');
}
// فك الربط: ترجع المكتبة اللي كانت في الجهاز قبل الربط إن وجدت.
function cut(removed) {
  link = null; sent = {}; keep(LINK, null); keep(SENT, null);
  S = readJson(BEFORE); keep(BEFORE, null);
  if (S) { store(); go('home'); } else { stopPlayer(); keep(KEY, null); view = { name: 'setup' }; draw(); }
  tidy();
  toast(removed ? 'أهلك فكوا ربط هذا الجهاز' : 'انفك ربط الجهاز');
}
async function devices(remove) {
  const mine = view;
  try {
    const r = await rpc('kt_devices', { token: link.token, remove: remove || null });
    if (view !== mine || !r.devices) return;
    const n = r.devices.length, done = view.code && view.count && n > view.count && !remove;
    if (done) { view.code = null; toast('انربط الجهاز الجديد'); }
    view.count = n; view.list2 = r.devices; draw();
  } catch { if (view === mine) { view.fail = true; draw(); } }
}
const ago = (t) => { const m = Math.round((Date.now() - new Date(t)) / 60000); return m < 3 ? 'متصل الحين' : m < 60 ? 'قبل ' + minutes(m) : m < 1440 ? 'قبل ' + num(Math.round(m / 60), 'ساعة', 'ساعتين', 'ساعات', 'ساعة') : 'قبل ' + num(Math.round(m / 1440), 'يوم', 'يومين', 'أيام', 'يومًا'); };
const joinForm = (label) => `<form data-f="join" style="display:grid;gap:12px"><label class="field">${label}<input name="code" inputmode="numeric" autocomplete="off" dir="ltr" maxlength="14" placeholder="12345 67890" value="${esc(view.typed || '')}" required></label>${view.err ? `<p role="alert" style="color:var(--red);font-weight:600">${esc(view.err)}</p>` : ''}<button class="btn ok" ${view.busy ? 'disabled' : ''}>${view.busy ? 'لحظة...' : 'اربط'}</button></form>`;
const syncLine = () => off ? 'ما فيه اتصال الحين. التغييرات ترتفع أول ما يرجع الإنترنت.' : lastOk ? 'آخر تحديث ' + new Date(lastOk).toLocaleTimeString('ar', { hour: 'numeric', minute: '2-digit' }) : 'نحدّث الحين...';

Object.assign(V, {
  wait: () => `<main class="wrap adult"><div class="card"><h2>${view.stuck ? 'ما وصلت المكتبة' : 'نجهز مكتبة العائلة...'}</h2><p>${view.stuck ? 'الجهاز مربوط، بس الإنترنت انقطع.' : 'ثواني وتخلص.'}</p>${view.stuck ? '<button class="btn" data-a="retry">جرّب مرة ثانية</button>' : ''}</div></main>`,
  join: () => `<main class="wrap adult"><div class="row"><button class="round" data-a="unjoin" aria-label="رجوع">${ICON.back}</button><h1 class="grow">اربط بحساب العائلة</h1></div><div class="card"><p>من جوال الأهل: لوحة الأهل، ثم أجهزة العائلة، ثم اختر صاحب الجهاز. يطلع لك رمز من 10 أرقام.</p>${joinForm('رمز الربط')}</div></main>`,
  family: () => {
    if (!link) return `<main class="wrap adult">${top_('أجهزة العائلة')}<div class="card"><h2>اربط هذا الجهاز</h2><p>بعد الربط تتحكم من جوالك، والمقاطع والأوقات توصل أجهزة أطفالك.</p><p class="muted">ترتفع مكتبتك والأسماء والضوابط وسجل المشاهدة إلى مخزن خاص بعائلتك. وترتفع معها فيديوهات جوالك اللي حجمها 50 ميجا أو أقل. إذا كان للعائلة مكتبة من قبل، تظهر هنا بدل مكتبة هذا الجهاز.</p>${joinForm('رمز الربط')}</div></main>`;
    const l = view.list2;
    return `<main class="wrap adult">${top_('أجهزة العائلة')}<p class="muted">${syncLine()}</p>
${view.code ? `<div class="card dark" style="display:grid;gap:8px;text-align:center"><strong>رمز ${esc(view.who)}</strong><b dir="ltr" style="font-size:38px;letter-spacing:2px;width:auto;height:auto;background:none;color:#fff;border-radius:0" id="code">${view.code.slice(0, 5)} ${view.code.slice(5)}</b><span class="muted">في الجهاز الثاني: إذا كان التطبيق جديدًا عليه، اضغط «عندي رمز عائلة». وإذا كان فيه مكتبة، ادخل لوحة الأهل ثم أجهزة العائلة. يشتغل الرمز مرة وحدة خلال 15 دقيقة.</span></div>` : ''}
<div class="card"><h2>أضف جهاز</h2><p>لمن الجهاز؟</p><div class="row wrapw">${S.kids.map((k) => `<button class="chip edge" data-a="code" data-v="${k.id}">${esc(k.name)}</button>`).join('')}${S.kids.length > 1 ? '<button class="chip edge" data-a="code" data-v="*">جهاز مشترك للأطفال</button>' : ''}<button class="chip edge" data-a="code" data-v="+">الأم أو الأب</button></div></div>
${l ? l.map((d) => `<div class="card row between" style="flex-direction:row"><div><strong>${esc(d.role === 'parent' ? 'جهاز الأهل' : S.kids.find((k) => k.id === d.kid)?.name || 'جهاز مشترك')}</strong><p class="muted">${esc(d.name)}، ${d.me ? 'هذا الجهاز' : ago(d.seen)}</p></div>${d.me ? '' : `<button class="btn small danger" data-a="unlink" data-v="${esc(d.id)}">${view.sure === d.id ? 'أكيد؟ افصله' : 'افصل'}</button>`}</div>`).join('') : `<p class="muted">${view.fail ? 'ما قدرنا نجيب قائمة الأجهزة.' : 'نجيب قائمة الأجهزة...'}</p>`}</main>`;
  },
  gadget: () => `<main class="wrap adult"><div class="row between"><h1>هذا الجهاز</h1><button class="chip" data-a="exit">شاشة الطفل</button></div>
<div class="card"><h2>مربوط بحساب العائلة</h2><p>${esc(S.kids.find((k) => k.id === link?.kid)?.name || 'جهاز مشترك للأطفال')}</p><p class="muted">${syncLine()}</p><p>إضافة المقاطع وتغيير الوقت من جوال الأهل.</p></div>
${waitCards()}${premCard()}
<button class="btn danger" data-a="leave">${view.sure ? 'أكيد؟ افصل هذا الجهاز' : 'افصل هذا الجهاز'}</button></main>`
});
Object.assign(A, {
  join: () => { view = { name: 'join' }; draw(); },
  unjoin: () => { view = { name: 'setup' }; draw(); },
  retry: async () => { view = { name: 'wait' }; draw(); await sync(); await opened(); },
  family: () => { go('family'); if (link) devices(); },
  code: async (v) => {
    const mine = view, child = v !== '+', who = v === '*' ? 'الجهاز المشترك' : child ? 'جهاز ' + S.kids.find((k) => k.id === v)?.name : 'جهاز الأم أو الأب';
    view.code = null; draw();
    await sync();
    try {
      const r = await rpc('kt_code', { token: link.token, role: child ? 'child' : 'parent', kid: child && v !== '*' ? v : null });
      if (view !== mine) return;
      if (!r.code) throw 0;
      Object.assign(view, { code: r.code, who }); draw(); scrollTo(0, 0);
    } catch { toast('ما طلع الرمز. تأكد من الإنترنت.'); }
  },
  unlink: (v) => { if (view.sure !== v) { view.sure = v; return draw(); } view.sure = ''; devices(v); },
  leave: async () => {
    if (!view.sure) { view.sure = true; return draw(); }
    try { const r = await rpc('kt_leave', { token: link.token }); if (r.error) throw 0; cut(); } catch { toast('ما انفصل الجهاز. تأكد من الإنترنت.'); }
  }
});
F.join = async (d) => {
  if (view.busy) return;
  const at = view.name;
  view = { name: at, typed: d.code, busy: true }; draw();
  const mine = view, err = await join(d.code);
  if (err && view === mine) { view = { name: at, typed: d.code, err }; draw(); }
  else if (!err && view.name === 'family') devices();
};
