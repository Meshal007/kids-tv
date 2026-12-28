'use strict';
// البيانات محفوظة في هذا الجهاز (localStorage)، وترتفع لحساب العائلة إذا كان الجهاز مربوطًا (sync.js).
const KEY = 'kids-tv-v1';
const CATS = ['قصص', 'تعلّم', 'حركة', 'ترفيه'];
const GRACE = 600;          // أقصى مدة لإكمال المقطع بعد نهاية الوقت، بالثواني
const LOCK_AFTER = 300000;  // تنقفل لوحة الأهل بعد 5 دقائق خارج التطبيق
const app = document.getElementById('app');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const dayKey = (d = new Date()) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
const thumb = (id) => 'https://i.ytimg.com/vi/' + encodeURIComponent(id) + '/mqdefault.jpg';
// نوع المقطع من رقمه: يوتيوب 11 حرفًا، وتيك توك يبدأ بـ tt، وفيديو العائلة يبدأ بـ fm.
const kindOf = (id) => /^tt\d{15,22}$/.test(id) ? 'tt' : /^fm\w{10,}$/.test(id) ? 'fm' : 'yt';
const BLANK = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 9"><rect width="16" height="9" fill="#2A4A7F"/><path d="M6.500 2.700v3.600l3.200-1.800z" fill="#FFB703"/></svg>');
const pic = (v) => kindOf(v.id) === 'yt' ? thumb(v.id) : /^data:image\/jpeg;base64,[\w+/=]+$/.test(v.th || '') ? v.th : BLANK;
const from = (v) => kindOf(v.id) === 'fm' ? 'فيديو العائلة' : (kindOf(v.id) === 'tt' ? 'من تيك توك، ' : 'من يوتيوب، قناة ') + v.ch;
const num = (n, one, two, few, many) => n === 1 ? one : n === 2 ? two : n >= 3 && n <= 10 ? n + ' ' + few : n + ' ' + many;
const minutes = (n) => n === 0 ? 'أقل من دقيقة' : num(n, 'دقيقة', 'دقيقتين', 'دقائق', 'دقيقة');

let S = load();
let view = { name: S ? 'home' : 'setup' };
let player = null, ytP = null, alt = null, ytBusy = false, ticker = null, unsaved = 0, hiddenAt = 0;

function load() {
  try { const d = JSON.parse(localStorage.getItem(KEY)); return d && d.v === 1 ? d : null; } catch { return null; }
}
function save() { store(); touched(); }
function store() {
  try { localStorage.setItem(KEY, JSON.stringify(S)); } catch { toast('المتصفح ما سمح بالحفظ. اطلع من التصفح الخاص وجرّب.'); }
}
let toastT;
function toast(m) {
  const t = document.getElementById('toast');
  t.textContent = m; t.classList.add('on');
  clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), 3500);
}
async function hash(p) {
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('kids-tv:' + p));
  return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
}

// ---------- البيانات ----------
const kid = () => S.kids.find((k) => k.id === S.cur) || S.kids[0];
// وقت الطفل يجمع مشاهدته في كل أجهزة العائلة.
const logs = (k, day) => [S.log[day]?.[k.id], ...Object.values(S.far?.[day]?.[k.id] || {})].filter(Boolean);
const watched = (k, day = dayKey()) => logs(k, day).reduce((a, x) => a + (x.sec || 0), 0);
const left = (k) => Math.max(0, k.mins * 60 - watched(k));
const forKid = (k) => S.videos.filter((v) => !v.bad && v.kids.includes(k.id) && canPlay(v));
const choices = () => link?.kid && S.kids.some((k) => k.id === link.kid) ? [] : S.kids;
function logOf(k) {
  const d = (S.log[dayKey()] ??= {});
  return (d[k.id] ??= { sec: 0, plays: {} });
}
function blocked(k) {
  const n0 = need(k);
  if (n0 === 'move') return n0;
  if (S.paused) return 'paused';
  const n = new Date(), t = String(n.getHours()).padStart(2, '0') + ':' + String(n.getMinutes()).padStart(2, '0');
  if (t < k.from || t >= k.to) return 'hours';
  return left(k) <= 0 ? 'time' : n0;
}
function parseLink(text) {
  const m = String(text).match(/https?:\/\/\S+/);
  let u;
  try { u = new URL(m ? m[0] : 'https://' + String(text).trim()); } catch { return null; }
  const h = u.hostname.replace(/^(www|m|music)\./, '');
  const ok = (x) => /^[\w-]{11}$/.test(x || '') ? x : null;
  const p = u.pathname.split('/').filter(Boolean);
  let id = null;
  if (h === 'youtu.be') id = ok(p[0]);
  else if (h === 'youtube.com' || h === 'youtube-nocookie.com') id = p[0] === 'watch' ? ok(u.searchParams.get('v')) : ['shorts', 'live', 'embed'].includes(p[0]) ? ok(p[1]) : null;
  else return null;
  if (id) return { id, live: p[0] === 'live' };
  const list = u.searchParams.get('list');
  if (!list || !/^[\w-]+$/.test(list)) return null;
  return list.startsWith('RD') ? { mix: true } : { list };
}
// يرجع معلومات المقطع، أو bad إذا كان محذوفًا أو يمنع التشغيل خارج يوتيوب.
async function info(id) {
  const r = await fetch('https://www.youtube.com/oembed?format=json&url=' + encodeURIComponent('https://www.youtube.com/shorts/' + id));
  if ([400, 401, 403, 404].includes(r.status)) return { bad: true };
  if (!r.ok) throw new Error('http ' + r.status);
  const j = await r.json();
  // رابط shorts يرجع المقاس الحقيقي، فنعرف منه المقاطع الطولية.
  return { title: j.title, ch: j.author_name, tall: j.height > j.width };
}
async function refresh() {
  if (isChild()) return;
  const old = Date.now() - 7 * 864e5;
  for (const v of [...S.videos, ...S.pending].filter((v) => kindOf(v.id) === 'yt' && ((v.at || 0) < old || v.tall === undefined))) {
    try {
      const i = await info(v.id);
      if (i.bad) v.bad = true; else Object.assign(v, i, { bad: false });
      v.at = Date.now(); save();
    } catch { return; }
  }
}

// ---------- تيك توك ----------
async function shrink(blob) {
  const b = await createImageBitmap(blob), c = document.createElement('canvas');
  c.width = 320; c.height = Math.round(320 * b.height / b.width); c.getContext('2d').drawImage(b, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.7);
}
async function tikInfo(text) {
  const url = (String(text).match(/https?:\/\/\S+/) || ['https://' + String(text).trim()])[0].split('?')[0];
  const r = await fetch('https://www.tiktok.com/oembed?url=' + encodeURIComponent(url));
  const j = r.ok ? await r.json() : {}, id = String(j.embed_product_id || url.match(/\/(?:video|photo|v)\/(\d{15,22})/)?.[1] || '');
  if (!r.ok || !/^\d{15,22}$/.test(id)) return { bad: true, short: /\/\/(vm|vt|lite)\.|\/t\//.test(url) };
  let th; try { th = await shrink(await (await fetch(j.thumbnail_url)).blob()); } catch {}
  return { id: 'tt' + id, title: (j.title || '').slice(0, 120), ch: j.author_name || 'تيك توك', tall: !(j.width > j.height), th };
}

// ---------- فيديوهات العائلة (محفوظة في الجهاز فقط) ----------
async function files(mode, fn) {
  const d = await new Promise((ok, no) => { const q = indexedDB.open('kids-tv', 1); q.onupgradeneeded = () => q.result.createObjectStore('files'); q.onsuccess = () => ok(q.result); q.onerror = () => no(q.error); });
  try {
    return await new Promise((ok, no) => { const t = d.transaction('files', mode), q = fn(t.objectStore('files')); t.oncomplete = () => ok(q.result); t.onerror = t.onabort = () => no(t.error); });
  } finally { d.close(); }
}
const dropFile = (id) => files('readwrite', (s) => s.delete(id)).catch(() => {});
async function tidy() {
  if (link && !S?.kids.length) return;
  try { for (const id of await files('readonly', (s) => s.getAllKeys())) if (![...(S?.videos || []), ...(readJson(BEFORE)?.videos || [])].some((v) => v.id === id)) await dropFile(id); } catch {}
}
function probe(file) {
  return new Promise((done) => {
    const v = document.createElement('video'), url = URL.createObjectURL(file); let out = null, t = 0;
    const end = () => { clearTimeout(t); URL.revokeObjectURL(url); v.removeAttribute('src'); done(out); };
    t = setTimeout(end, 8000);
    v.muted = v.playsInline = true; v.preload = 'auto';
    v.onloadedmetadata = () => { if (!v.videoWidth) return end(); out = { tall: v.videoHeight > v.videoWidth }; v.currentTime = Math.min(1, (v.duration || 1) / 4); };
    v.onseeked = () => { try { const c = document.createElement('canvas'); c.width = 320; c.height = Math.round(320 * v.videoHeight / v.videoWidth); c.getContext('2d').drawImage(v, 0, 0, c.width, c.height); out.th = c.toDataURL('image/jpeg', 0.7); } catch {} end(); };
    v.onerror = end; v.src = url; v.load();
  });
}

// ---------- مشغل يوتيوب ----------
let ytReady;
function yt() {
  return ytReady ??= new Promise((ok, no) => {
    if (window.YT?.Player) return ok(window.YT);
    window.onYouTubeIframeAPIReady = () => ok(window.YT);
    const s = document.createElement('script');
    s.src = 'https://www.youtube.com/iframe_api';
    s.onerror = () => { ytReady = null; s.remove(); no(new Error('yt')); };
    document.head.append(s);
  });
}
function stopPlayer() {
  try { speechSynthesis.cancel(); } catch {}
  clearInterval(ticker); ticker = null;
  if (unsaved) { unsaved = 0; save(); }
  if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
  for (const p of new Set([player, ytP, alt])) try { p?.destroy(); } catch {}
  player = ytP = alt = null; ytBusy = false;
}
async function mount(opts) {
  const mine = view;
  let Y;
  try { Y = await yt(); } catch { toast('ما قدرنا نوصل ليوتيوب. تأكد من الإنترنت.'); return null; }
  const el = document.getElementById('yt');
  if (view !== mine || !el) return null;
  player = new Y.Player(el, {
    // نسخة الخصوصية ما تتعرف على اشتراك Premium، فنستخدم النسخة العادية لمن فعّله.
    host: S.prem ? 'https://www.youtube.com' : 'https://www.youtube-nocookie.com', width: '100%', height: '100%',
    ...opts, playerVars: { rel: 0, playsinline: 1, hl: 'ar', origin: location.origin, ...opts.playerVars }
  });
  return player;
}
// شاشة العرض مثل Shorts: كل مقطع صفحة كاملة داخل قائمة تتحرك عموديًا.
// المشغل واحد فقط، وينتقل لمكان المقطع الظاهر بعد ما تستقر القائمة. ما فيه شيء فوق المشغل.
let now = null, fails = 0, settleT = 0, peak = 0, stray = 0;
const $ = (id) => document.getElementById(id);
function queue() {
  const all = forKid(kid()), q = (view.q || []).map((id) => all.find((v) => v.id === id)).filter(Boolean);
  return q.length ? q : all;
}
function near(d) {
  const l = view.list, i = l.findIndex((v) => v.id === view.id);
  for (let n = 1; n < l.length; n++) { const x = l[(i + d * n + l.length * n) % l.length]; if (!x.bad) return x; }
  return null;
}
function step(d) {
  const n = near(d);
  if (!n) return;
  if (blocked(kid())) return go('end');
  const i = view.list.indexOf(n), far = Math.abs(i - view.list.findIndex((v) => v.id === view.id)) > 1;
  const calm = matchMedia('(prefers-reduced-motion:reduce)').matches;
  $('sc').scrollTo({ top: i * $('sc').clientHeight, behavior: far || calm ? 'instant' : 'smooth' });
}
function place() {
  const el = document.querySelector(`.slide[data-i="${view.list.findIndex((v) => v.id === view.id)}"]`), slot = el?.querySelector('.slot');
  if (slot) Object.assign($('stage').style, { top: slot.offsetTop + 'px', left: slot.offsetLeft + 'px', width: slot.offsetWidth + 'px', height: slot.offsetHeight + 'px' });
}
function settle() {
  if (view.name !== 'play') return;
  const sc = $('sc'), i = Math.round(sc.scrollTop / sc.clientHeight), n = view.list[i];
  // سحبة قصيرة رجعت لمكانها: نعتبرها سحبة كاملة، لأن حركة الأطفال غالبًا قصيرة.
  const p = peak; peak = 0;
  if (n?.id === view.id && Math.abs(p) > sc.clientHeight * 0.12 && view.list[i + Math.sign(p)]) return void sc.scrollTo({ top: (i + Math.sign(p)) * sc.clientHeight, behavior: 'smooth' });
  if (!n || n.id === view.id) return;
  if (blocked(kid())) return go('end');
  if (!forKid(kid()).some((v) => v.id === n.id)) return go('home');
  view.id = n.id; now = { v: n, counted: false, over: 0 };
  layout(); heart(); peak = 0; hop($('bud'));
  show(n);
}
function heart() {
  const on = (S.fav[kid().id] || []).includes(view.id), b = $('love');
  press(b, on); b.querySelector('svg').setAttribute('fill', on ? '#FF5A6E' : 'none');
  const asked = S.requests.some((r) => r.kid === kid().id && r.id === view.id), l = $('like');
  l.disabled = asked; l.innerHTML = asked ? 'وصل<br>لأهلك' : 'أبي<br>مثله'; l.setAttribute('aria-label', asked ? 'وصل طلبك لأهلك' : 'أبي مثل هذا');
}
// يحسب مقاس الفيديو حسب الشاشة الفعلية، ويعيد الحساب عند تدوير الجوال أو فتحه وطيه.
function layout() {
  if (view.name !== 'play') return;
  const f = $('feed'), W = innerWidth, H = innerHeight, max = !!view.max;
  const c = getComputedStyle($('safe')), [sT, sR, sB, sL] = ['Top', 'Right', 'Bottom', 'Left'].map((k) => parseFloat(c['padding' + k]) || 0);
  const tall = !!view.list.find((v) => v.id === view.id)?.tall;
  const turn = max && !tall && W / H < 0.7, wide = turn || W > H, vw = turn ? H : W, vh = turn ? W : H;
  // المقطع العريض: الأزرار تحته أو جنبه. المقطع الطولي: يملأ الارتفاع والأزرار في عمود جنبه.
  const geo = (t) => {
    const side = wide || t, small = max || t;
    const top = small ? (turn ? 0 : sT) : 64 + sT, bottom = side ? (turn ? 0 : sB) : (max ? 84 : 100) + sB;
    const rail = side ? (small ? 64 : 92) + (turn ? sB : sR) : 0, lead = side ? (turn ? sT : sL) : 0;
    const text = small || vh < 480 ? 0 : 136, W1 = vw - rail - lead, H1 = vh - top - bottom - text, q = t ? 9 / 16 : 16 / 9;
    const w = Math.floor(Math.max(t ? 200 : 0, Math.min(W1, H1 * q)));
    return { top, bottom, rail, lead, text, w, h: Math.min(Math.floor(w / q), H1) };
  };
  const put = (el, g) => { for (const k of ['top', 'bottom', 'rail', 'lead', 'w', 'h']) el.style.setProperty('--' + k, g[k] + 'px'); };
  const flat = geo(false), high = geo(true), cur = tall ? high : flat;
  f.className = [(max || tall) && 'max', tall && 'tall', turn && 'turn', (wide || tall) && 'wide'].filter(Boolean).join(' ');
  Object.assign(f.style, { width: vw + 'px', height: vh + 'px' });
  put(f, cur);
  document.querySelectorAll('.slide').forEach((el, n) => { const g = view.list[n].tall ? high : flat; put(el, g); el.classList.toggle('bare', !g.text); });
  const sc = $('sc'); peak = 0;
  sc.scrollTo({ top: view.list.findIndex((v) => v.id === view.id) * sc.clientHeight, behavior: 'instant' });
  place();
}
// ثلاثة مشغلات بنفس الأوامر: يوتيوب، وتيك توك، وفيديو العائلة. واحد منها فقط يشتغل.
function onState(d) {
  const k = kid();
  if (d !== 3) mark();
  if (d === 1 && hush && !autoNo[kindOf(now.v.id)]) setTimeout(() => loud(true), 400);
  if (d === 1 && !now.counted) { now.counted = true; fails = 0; const p = logOf(k).plays, id = now.v.id; p[id] = (p[id] || 0) + 1; save(); }
  if (d === 0 && now.counted) {
    if (blocked(k)) go('end');
    else if (k.auto !== false && near(1)) step(1);
    else go('done', { id: view.id, q: view.q });
  }
}
function onFail(code, gone) {
  const n = near(1);
  if (gone) { now.v.bad = true; save(); }
  // مقطع واحد معطل نتخطاه. إذا تعطل مقطعان ورا بعض فالمشكلة غالبًا من الإنترنت.
  if (n && ++fails < 2) step(1); else { fails = 0; go('home'); }
  toast('مقطع ما اشتغل، رمز الخطأ ' + code);
}
// الصوت شغال دائمًا. إذا منعه المتصفح أول مرة، يبدأ المقطع صامتًا ثم نرجع الصوت لحالنا،
// وإذا رفض المتصفح ننتظر أول لمسة في أي مكان. وقتها يتحول زر التشغيل إلى سماعة.
let hush = false, autoNo = {}, loudAt = 0;
function mark() {
  const pp = $('pp'); if (!pp) return;
  const on = player?.getPlayerState?.() === 1;
  pp.innerHTML = hush ? ICON.sound : on ? ICON.stop : ICON.play;
  pp.setAttribute('aria-label', hush ? 'شغّل الصوت' : on ? 'إيقاف مؤقت' : 'تشغيل');
}
function quiet(t, tries = 0) {
  if (view.name !== 'play' || now !== t || t.counted || !player?.mute) return;
  // مقطع يحمّل ببطء مو ممنوع، فننتظره بدون ما نقطع صوته.
  if (player.getPlayerState?.() === 3 && tries < 6) return void setTimeout(quiet, 1500, t, tries + 1);
  hush = true;
  try { player.mute(); player.playVideo(); } catch {}
  mark();
}
function loud(auto) {
  if (!hush || !player) return;
  const p = player, t = now;
  try { p.unMute(); p.setVolume?.(100); p.playVideo(); } catch {}
  hush = false; loudAt = Date.now(); mark();
  if (!auto && p.silent) setTimeout(() => {
    if (now !== t || !p.silent()) return;
    hush = true; mark(); toast('اضغط علامة الصوت اللي داخل الفيديو');
  }, 1200);
  if (auto) setTimeout(() => {
    if (now !== t || player !== p || ([0, 1, 3].includes(p.getPlayerState()) && !p.silent?.())) return;
    autoNo[kindOf(t.v.id)] = true; hush = true;
    try { p.mute(); p.playVideo(); } catch {}
    mark();
  }, 900);
}
for (const n of ['touchend', 'click', 'keydown']) addEventListener(n, () => { if (view.name === 'play') loud(); }, true);
function show(v) {
  const mine = view, t = now;
  try { alt?.destroy(); } catch {}
  alt = null; hush = false;
  const kind = kindOf(v.id);
  $('ytw').hidden = kind !== 'yt';
  if (kind !== 'yt') {
    try { ytP?.pauseVideo?.(); } catch {}
    alt = player = kind === 'tt' ? tikPlayer(v) : filePlayer(v);
    if (kind === 'tt') setTimeout(quiet, 5000, t);
    return;
  }
  player = ytP;
  if (ytP?.loadVideoById) { ytP.loadVideoById(v.id); hush = !!ytP.isMuted?.(); mark(); setTimeout(quiet, 3000, t); return; }
  if (ytP || ytBusy) return;
  ytBusy = true;
  const mineYt = () => view === mine && kindOf(now.v.id) === 'yt';
  mount({
    videoId: v.id, playerVars: { autoplay: 1, controls: 0, fs: 0, disablekb: 1, iv_load_policy: 3 },
    events: {
      onReady: (e) => {
        if (view !== mine) return;
        if (!mineYt()) return e.target.pauseVideo();
        if (now.v.id !== v.id) e.target.loadVideoById(now.v.id);
        setTimeout(quiet, 2500, now);
      },
      onStateChange: (e) => { if (mineYt()) onState(e.data); else if (view === mine && e.data === 1) e.target.pauseVideo(); },
      onError: (e) => { if (mineYt()) onFail(e.data, [2, 100, 101, 150].includes(e.data)); }
    }
  }).then((p) => { if (view !== mine) return; ytBusy = false; ytP = p; if (kindOf(view.id) !== 'yt') player = alt; });
}
function tikPlayer(v) {
  const f = document.createElement('iframe'), t = now; let state = -1, still = true;
  f.src = 'https://www.tiktok.com/player/v1/' + v.id.slice(2) + '?autoplay=1&controls=1&play_button=0&progress_bar=0&timestamp=0&fullscreen_button=0&volume_control=1&rel=0&music_info=0&description=0&closed_caption=0&native_context_menu=0';
  f.allow = 'autoplay; encrypted-media'; f.title = 'تيك توك';
  const say = (type) => f.contentWindow?.postMessage({ type, 'x-tiktok-player': true }, 'https://www.tiktok.com');
  const hear = (e) => {
    if (e.source !== f.contentWindow || e.origin !== 'https://www.tiktok.com' || now !== t) return;
    let d = e.data; try { if (typeof d === 'string') d = JSON.parse(d); } catch { return; }
    if (!d?.['x-tiktok-player']) return;
    if (d.type === 'onPlayerReady') say('play');
    // مشغل تيك توك يبدأ صامتًا، ويرسل onMute لما يتغير الصوت.
    if (d.type === 'onMute') { still = !!d.value; if (!still) { hush = false; mark(); } }
    if (d.type === 'onStateChange') { state = d.value; if (state === 1 && still) hush = true; onState(state); }
    if (d.type === 'onPlayerError') { const c = d.value?.errorCode; if (c === 3002) quiet(t); else { onFail(c || 'تيك توك', c === 1001); if (c === 2005) toast('تيك توك رفض التشغيل مؤقتًا. جرّبه بعد شوي.'); } }
  };
  addEventListener('message', hear);
  $('alt').replaceChildren(f);
  return { getPlayerState: () => state, playVideo: () => say('play'), pauseVideo: () => say('pause'), mute: () => say('mute'), unMute: () => say('unMute'), silent: () => still, destroy: () => { removeEventListener('message', hear); f.remove(); } };
}
// عنصر واحد لكل فيديوهات العائلة: أول ضغطة من الطفل تسمح له بالصوت، ويبقى مسموحًا.
const clip = document.createElement('video');
clip.playsInline = true; clip.setAttribute('playsinline', '');
function filePlayer(v) {
  const el = clip, t = now, off = new AbortController(); let url = '', dead = false;
  const api = { getPlayerState: () => el.ended ? 0 : el.paused ? 2 : 1, playVideo: () => el.play().catch(() => {}), pauseVideo: () => el.pause(), mute: () => { el.muted = true; }, unMute: () => { el.muted = false; }, destroy: () => { dead = true; off.abort(); el.pause(); el.removeAttribute('src'); el.load(); el.remove(); if (url) URL.revokeObjectURL(url); } };
  const on = (name, d) => el.addEventListener(name, () => { if (!dead && now === t) onState(d); }, { signal: off.signal });
  el.muted = false; on('playing', 1); on('pause', 2); on('ended', 0);
  el.addEventListener('click', () => A.toggle(), { signal: off.signal });
  el.addEventListener('error', () => { if (!dead && now === t) onFail('ملف', false); }, { signal: off.signal });
  $('alt').replaceChildren(el);
  files('readonly', (s) => s.get(v.id)).then((b) => {
    if (dead) return;
    const start = () => el.play().catch(() => { if (!dead) quiet(t); });
    if (b) { el.src = url = URL.createObjectURL(b); return start(); }
    if (!link || !v.up) return onFail('الملف غير موجود', !link);
    // الملف ما نزل في هذا الجهاز إلى الآن، فنشغله من مخزن العائلة مباشرة.
    return clipApi('get', v.id).then((u) => { if (dead) return; if (!u.url) return onFail('الملف غير موجود', false); el.src = u.url; start(); });
  }).catch(() => { if (!dead) onFail('التخزين', false); });
  return api;
}
function play(v, q) {
  const k = kid();
  if (blocked(k)) return go('end');
  go('play', { id: v.id, q });
  const mine = view;
  $('sc').addEventListener('scroll', () => {
    const sc = $('sc'), d = sc.scrollTop - view.list.findIndex((x) => x.id === view.id) * sc.clientHeight;
    if (Math.abs(d) > Math.abs(peak)) peak = d;
    clearTimeout(settleT); settleT = setTimeout(settle, 110); }, { passive: true });
  layout();
  now = { v, counted: false, over: 0 };
  show(v);
  ticker = setInterval(() => {
    const k = kid();
    let on = false, live = !!now.v.live;
    try { on = player?.getPlayerState?.() === 1; live ||= !!player?.getVideoData?.().isLive; } catch {}
    // إذا اشتغل داخل المشغل مقطع ما وافق عليه الأهل، نرجع للمقطع المعتمد.
    // ننتظر 35 ثانية لأن إعلان يوتيوب ممكن يظهر برقم مختلف، وإعادة التحميل وقته تعيد الإعلان.
    let id = ''; try { id = player?.getVideoData?.().video_id || ''; } catch {}
    if (on && id && id !== view.id) { if (++stray >= 35 && (now.back = (now.back || 0) + 1) <= 2) { stray = 0; player.loadVideoById(view.id); } } else stray = 0;
    const b = blocked(k);
    if (b === 'paused' || b === 'move') return go('end');
    if (on) {
      logOf(k).sec++;
      if (++unsaved >= 5) { unsaved = 0; save(); }
      if (b) now.over++;
    }
    // المقطع العادي يكمل بعد نهاية الوقت، والبث المباشر يوقف مباشرة لأنه ما ينتهي.
    if (b && (live || now.over >= GRACE)) return go('end');
    const t = document.getElementById('left');
    if (t) t.textContent = b === 'tasks' ? 'بعد المقطع مهامك' : b ? 'هذا آخر مقطع اليوم' : 'باقي ' + minutes(Math.floor(left(k) / 60));
  }, 1000);
}

addEventListener('resize', layout);
addEventListener('keydown', (e) => { if (view.name === 'play' && ['ArrowDown', 'ArrowUp'].includes(e.key)) { e.preventDefault(); step(e.key === 'ArrowDown' ? 1 : -1); } });

// ---------- الشاشات ----------
const ICON = {
  play: '<svg width="38" height="38" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7 4.500v15l13-7.500z"/></svg>',
  sound: '<svg width="38" height="38" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9.500v5h3.500L12 19V5L7.500 9.500zM15.500 9a4.500 4.500 0 0 1 0 6M18 6.500a8 8 0 0 1 0 11"/></svg>',
  stop: '<svg width="38" height="38" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M6 4h4.500v16H6zM13.500 4H18v16h-4.500z"/></svg>',
  down: '<svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 9l7 7 7-7"/></svg>',
  small: '<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"/></svg>',
  full: '<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>',
  back: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg>',
  lock: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>'
};
const top_ = (t) => `<div class="row"><button class="round" data-a="parent" aria-label="رجوع">${ICON.back}</button><h1 class="grow">${t}</h1></div>`;
const hour = (t) => { const [h, m] = t.split(':').map(Number); return ((h % 12) || 12) + (m ? ':' + String(m).padStart(2, '0') : '') + (h < 12 ? ' صباحًا' : ' مساءً'); };

const premCard = () => `<div class="card"><div class="row between"><div><h2>عندي YouTube Premium</h2><p class="muted">يقلل الإعلانات إذا كان حسابك مفتوحًا في نفس المتصفح</p></div><button class="sw good" role="switch" aria-checked="${!!S.prem}" aria-label="عندي YouTube Premium" data-a="prem"><i></i></button></div>${S.prem ? `<a class="btn small plain" target="_blank" rel="noopener" href="https://www.youtube.com/">سجّل دخولك في يوتيوب</a><p class="muted">على الآيفون والآيباد: الإعدادات، ثم التطبيقات، ثم Safari، وأوقف «منع التتبع عبر المواقع». وافتح التطبيق من Safari نفسه.</p>` : ''}</div>`;

const V = {
  setup: () => `<main class="wrap adult"><h1>جهّز التطبيق لطفلك</h1>
<form class="card" data-f="setup">
<label class="field">رمز الأهل، 4 أرقام<input name="pin" type="password" inputmode="numeric" pattern="[0-9]{4}" maxlength="4" autocomplete="off" required></label>
<label class="field">اسم الطفل أو لقبه<input name="name" maxlength="20" required></label>
<label class="field">عمر الطفل<select name="age" required><option value="">اختر العمر</option>${[3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((n) => `<option value="${n}" ${0 === n ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
<label class="field">الوقت اليومي بالدقائق<input name="mins" type="number" min="5" max="300" value="60" required></label>
<button class="btn ok">ابدأ</button></form>
${link ? '' : '<div class="card"><h2>عندكم مكتبة في جوال الأهل؟</h2><p>اربط هذا الجهاز فيها، وتوصله نفس المقاطع والأوقات.</p><button class="btn plain" data-a="join">عندي رمز عائلة</button></div>'}
<p class="muted">احفظ الرمز، لأن استرجاعه يحتاج مسح بيانات التطبيق.</p></main>`,

  home: () => {
    const k = kid(), all = forKid(k), cats = CATS.filter((c) => all.some((v) => v.cat === c));
    const fav = S.fav[k.id] || [];
    if (fav.some((id) => all.some((v) => v.id === id))) cats.unshift('أحبها');
    const tab = cats.includes(view.tab) ? view.tab : 'الكل';
    const list = all.filter((v) => tab === 'الكل' || (tab === 'أحبها' ? fav.includes(v.id) : v.cat === tab));
    const l = left(k);
    return `<main class="wrap kid"><div class="hero"><svg class="scene" viewBox="0 0 400 170" preserveAspectRatio="xMidYMax slice" aria-hidden="true">${SCENE[lookOf(k)]}</svg>
<button class="pal" data-a="poke" aria-label="${PALS[palOf(k)].n}">${pal(palOf(k))}</button><h1 id="say">أهلًا ${esc(k.name)}</h1>
<button class="round key" data-a="pin" aria-label="دخول الأهل">${ICON.lock}</button><button class="chip paint" data-a="look">غيّر الشكل</button></div>
${choices().length > 1 ? `<div class="row wrapw">${choices().map((x) => `<button class="chip" data-a="who" data-v="${x.id}" aria-pressed="${x.id === k.id}">${esc(x.name)}</button>`).join('')}</div>` : ''}
<div class="card time"><div class="row between"><span>باقي من وقتك اليوم</span><span>${minutes(Math.floor(l / 60))}</span></div><div class="bar"><i style="width:${Math.round(l / (k.mins * 60) * 100)}%"></i></div></div>
${cats.length > 1 ? `<div class="row wrapw">${['الكل', ...cats].map((c) => `<button class="chip" data-a="tab" data-v="${c}" aria-pressed="${c === tab}">${c}</button>`).join('')}</div>` : ''}
${list.length ? `<div class="grid">${list.map((v) => `<button class="vid" data-a="play" data-v="${v.id}"><img src="${esc(pic(v))}" alt="" loading="lazy"><span class="two" dir="auto">${esc(v.title)}</span></button>`).join('')}</div>` : '<div class="card"><h2>ما فيه فيديوهات إلى الآن</h2><p>اطلب من أهلك يضيفون لك.</p></div>'}</main>`;
  },

  play: () => {
    const k = kid(), l = view.list ??= queue(), two = l.length > 1;
    return `<div id="feed"><div id="sc">${l.map((v, i) => { const asked = S.requests.some((r) => r.kid === k.id && r.id === v.id); return `<section class="slide" data-i="${i}"><div class="slot"><img src="${esc(pic(v))}" alt="" loading="lazy" draggable="false"></div>
<div class="about"><h1 class="two" dir="auto">${esc(v.title)}</h1><p>${esc(from(v))}</p><button class="ask" data-a="ask" ${asked ? 'disabled' : ''}>${asked ? 'وصل طلبك لأهلك' : 'أبي مثل هذا'}</button></div></section>`; }).join('')}
<div id="stage"><div id="ytw"><div id="yt"></div></div><div id="alt"></div></div></div>
<div class="topbar"><button class="chip row" data-a="home">${ICON.back} رجوع</button><span id="bud">${pal(palOf(k))}</span><strong id="left">باقي ${minutes(Math.floor(left(k) / 60))}</strong></div>
<div class="ctl"><button id="bk" data-a="home" aria-label="رجوع">${ICON.back}</button><button id="love" data-a="love" aria-label="أحب هذا المقطع"><svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="#FF5A6E" stroke-width="2.2" stroke-linejoin="round" aria-hidden="true"><path d="M12 20S4 15 4 9.2A4.2 4.2 0 0 1 12 7a4.2 4.2 0 0 1 8 2.2C20 15 12 20 12 20Z"/></svg></button>
<button class="big" id="pp" data-a="toggle" aria-label="تشغيل">${ICON.play}</button>${two ? `<button id="nx" data-a="step" data-v="1" aria-label="الفيديو التالي">${ICON.down}</button>` : ''}<button id="like" data-a="ask"></button><button id="fs" data-a="full" aria-label="تكبير الشاشة">${ICON.full}</button></div></div><div id="safe" aria-hidden="true"></div>`;
  },

  look: () => {
    const k = kid();
    return `<main class="wrap kid"><div class="hero tallh"><svg class="scene" viewBox="0 0 400 170" preserveAspectRatio="xMidYMax slice" aria-hidden="true">${SCENE[lookOf(k)]}</svg><button class="pal" data-a="poke" aria-label="${PALS[palOf(k)].n}">${pal(palOf(k))}</button><h1 id="say">${PALS[palOf(k)].n}</h1></div>
<h2>اختر صديقك</h2><div class="picks four">${Object.entries(PALS).map(([id, p]) => `<button data-a="setpal" data-v="${id}" aria-pressed="${id === palOf(k)}" aria-label="${p.n}">${pal(id)}</button>`).join('')}</div>
<h2>اختر مكانك</h2><div class="picks three">${Object.entries(LOOKS).map(([id, t]) => `<button data-a="setlook" data-v="${id}" aria-pressed="${id === lookOf(k)}"><svg viewBox="215 0 185 170" preserveAspectRatio="xMidYMax slice" aria-hidden="true">${SCENE[id]}</svg><b>${t.n}</b></button>`).join('')}</div>
<button class="btn gold" data-a="home">تمام، يلا نشوف</button></main>`;
  },

  done: () => `<main class="wrap kid"><div class="row"><button class="pal mid" data-a="poke" aria-label="${PALS[palOf(kid())].n}">${pal(palOf(kid()))}</button><h1 class="grow" id="say">خلص المقطع</h1></div>
<div class="row wrapw"><button class="btn gold" data-a="play" data-v="${esc(view.id)}">شغّله مرة ثانية</button><button class="btn plain" data-a="home">كل الفيديوهات</button></div>${nextUp(kid(), view.id)}</main>`,

  end: () => {
    const k = kid(), b = blocked(k);
    const early = b === 'hours' && dayTime() < k.from;
    const [h, p] = b === 'paused' ? ['المشاهدة موقفة', 'أهلك وقفوا المشاهدة الحين']
      : b === 'hours' ? ['مو وقت المشاهدة', 'فيديوهاتك تنتظرك ' + (early ? 'اليوم' : 'بكرة') + ' الساعة ' + hour(k.from)]
      : ['خلص وقت اليوم', 'فيديوهاتك تنتظرك بكرة الساعة ' + hour(k.from)];
    return `<main class="wrap kid"><div class="bye"><div class="nap"><svg viewBox="0 0 100 100" aria-hidden="true"><path d="M60 6a44 44 0 1 0 30 72a41 41 0 0 1 -30 -72Z" fill="#FFE066"/></svg>${pal(palOf(k), true)}</div><h1>${h}</h1><p>${p}</p></div>
${choices().length > 1 ? `<div class="row wrapw" style="justify-content:center">${choices().map((x) => `<button class="chip" style="color:#14213D" data-a="who" data-v="${x.id}" ${x.id === k.id ? 'hidden' : ''}>${esc(x.name)}</button>`).join('')}</div>` : ''}
<button class="btn" style="background:rgba(255,255,255,.18)" data-a="pin">دخول الأهل</button></main>`;
  },

  parent: () => {
    const k = kid(), days = [...Array(7)].map((_, i) => { const d = new Date(); d.setDate(d.getDate() - 6 + i); return d; });
    const m = days.map((d) => Math.round(watched(k, dayKey(d)) / 60)), max = Math.max(30, ...m), sum = m.reduce((a, b) => a + b, 0);
    const plays = {};
    for (const d of days) for (const x of logs(k, dayKey(d))) for (const [id, n] of Object.entries(x.plays || {})) plays[id] = (plays[id] || 0) + n;
    const best = Object.entries(plays).sort((a, b) => b[1] - a[1])[0], bv = best && S.videos.find((v) => v.id === best[0]);
    const bad = S.videos.filter((v) => v.bad), pend = S.pending.filter((v) => !v.bad).length;
    return `<main class="wrap adult"><div class="row between"><h1>لوحة الأهل</h1><button class="chip" data-a="exit">شاشة الطفل</button></div>
<div class="row wrapw">${S.kids.map((x) => `<button class="chip" data-a="pick" data-v="${x.id}" aria-pressed="${x.id === k.id}">${esc(x.name)}</button>`).join('')}<button class="chip edge" data-a="newkid">أضف طفل</button></div>
${pend ? `<button class="card dark" data-a="review"><b>${pend}</b><span class="grow"><strong>مقاطع تنتظر موافقتك</strong><span class="muted">ما تظهر للطفل قبل ما توافق</span></span></button>` : ''}
${waitCards()}${S.requests.map((r) => { const v = S.videos.find((x) => x.id === r.id), c = S.kids.find((x) => x.id === r.kid); return v && c ? `<div class="card alert"><p><strong>طلب من ${esc(c.name)}</strong><br>مقطع يشبه: ${esc(v.title)}</p><div class="row wrapw">${kindOf(v.id) === 'fm' ? '' : `<a class="btn small" target="_blank" rel="noopener" href="https://www.youtube.com/results?search_query=${encodeURIComponent(v.ch)}">ابحث في يوتيوب</a>`}<button class="btn small plain" data-a="seen" data-v="${r.kid}|${r.id}">تم</button></div></div>` : ''; }).join('')}
${bad.length ? `<button class="card alert" style="text-align:start" data-a="library"><strong>${num(bad.length, 'مقطع واحد ما عاد يشتغل', 'مقطعان ما عاد يشتغلان', 'مقاطع ما عادت تشتغل', 'مقطعًا ما عاد يشتغل')}</strong><span>انحذف من يوتيوب أو منعه صاحبه. اضغط لتحذفه أو تبدله.</span></button>` : ''}
<div class="card"><div class="row between"><h2>آخر 7 أيام</h2><strong>${sum ? minutes(sum) : 'لا توجد مشاهدة'}</strong></div>
<div class="chart">${m.map((x, i) => `<div><i class="${i === 6 ? 'today' : ''}" style="height:${Math.round(x / max * 92)}px" title="${x} دقيقة"></i>${days[i].toLocaleDateString('ar', { weekday: 'short' })}</div>`).join('')}</div>
${bv ? `<p class="muted">الأكثر تكرارًا: ${esc(bv.title)}، ${num(best[1], 'مرة واحدة', 'مرتين', 'مرات', 'مرة')}</p>` : ''}</div>
<div class="pair"><button class="btn ok" data-a="add">أضف مقطع</button><button class="btn plain" data-a="rules">الوقت والضوابط</button><button class="btn plain" data-a="library">المكتبة</button><button class="btn plain" data-a="backup">نقل المكتبة</button></div>
${actsCard()}
<button class="card row between" style="flex-direction:row;text-align:start" data-a="family"><span><strong>أجهزة العائلة</strong><br><span class="muted">${link ? syncLine() : 'اربط جوالك بأجهزة أطفالك'}</span></span>${ICON.back}</button>
${premCard()}
<div class="card row between" style="flex-direction:row"><div><h2>إيقاف المشاهدة الآن</h2><p class="muted">${link ? 'على كل أجهزة العائلة' : 'على هذا الجهاز'}</p></div><button class="sw" role="switch" aria-checked="${!!S.paused}" aria-label="إيقاف المشاهدة الآن" data-a="pause"><i></i></button></div></main>`;
  },

  add: () => {
    const f = view.found;
    return `<main class="wrap adult">${top_('أضف مقطع')}
<form class="card" data-f="find"><label class="field">رابط من يوتيوب أو تيك توك<input id="link" name="link" dir="ltr" inputmode="url" autocomplete="off" placeholder="https://youtu.be/..." value="${esc(view.link || '')}" required></label>
<button class="btn" ${view.busy ? 'disabled' : ''}>${view.busy ? 'لحظة...' : 'اقرأ الرابط'}</button>${view.err ? `<p role="alert" style="color:var(--red);font-weight:600">${esc(view.err)}</p>` : ''}</form>
${view.list ? '<div class="screen"><div id="yt"></div></div>' : ''}
${f ? `<form class="card" data-f="keep"><img class="pic" src="${esc(pic(f))}" alt="" ${f.tall ? 'style="object-fit:contain"' : ''}>${kindOf(f.id) === 'yt' ? `<h2>${esc(f.title)}</h2>` : `<label class="field">اسم المقطع<input id="title" name="title" maxlength="80" value="${esc(f.title)}" placeholder="مثال: جدي يحكي قصة" required></label>`}<p class="muted">${esc(from(f))}</p>${pickers()}
${kindOf(f.id) === 'tt' && !S.tt ? '<label class="row" style="align-items:flex-start;font-weight:600"><input type="checkbox" name="tt" required style="width:24px;height:24px;flex:none">تيك توك يشترط عمر 13 سنة أو أكثر خارج نسخته للأطفال. أنا ولي الأمر، وأعرضه لطفلي على مسؤوليتي.</label>' : ''}<button class="btn ok" ${view.saving ? 'disabled' : ''}>احفظ في المكتبة</button></form>` : view.list ? '' : `<div class="card"><h2>فيديو من جوالك</h2><p>${link ? 'يرتفع لمخزن عائلتك الخاص، ويوصل أجهزة الأطفال. الحد 50 ميجا للفيديو، والأكبر يبقى في هذا الجهاز.' : 'ينحفظ في هذا الجهاز فقط، وما يرتفع لأي مكان.'}</p><label class="btn plain">${view.reading ? 'لحظة...' : 'اختر فيديو'}<input id="clip" type="file" accept="video/*" style="position:absolute;opacity:0;width:1px;height:1px"></label></div>`}</main>`;
  },

  review: () => {
    const q = S.pending.filter((v) => !v.bad), v = q[0]; view.shown = v?.id;
    if (!v) return `<main class="wrap adult">${top_('مقاطع تنتظر موافقتك')}<div class="card"><h2>راجعتها كلها</h2><p>المقاطع اللي وافقت عليها صارت في شاشة الطفل.</p><button class="btn" data-a="parent">لوحة الأهل</button></div></main>`;
    return `<main class="wrap adult">${top_('مقاطع تنتظر موافقتك')}<p class="muted">باقي ${num(q.length, 'مقطع واحد', 'مقطعان', 'مقاطع', 'مقطعًا')}</p>
<form class="card" data-f="approve">${view.preview ? '<div class="screen"><div id="yt"></div></div>' : `<img class="pic" src="${esc(pic(v))}" alt="">`}
<h2>${esc(v.title)}</h2><p class="muted">يوتيوب، قناة ${esc(v.ch)}</p>
${view.preview ? '' : '<button type="button" class="btn plain" data-a="preview">شاهده قبل ما تقرر</button>'}${pickers()}
<div class="pair"><button class="btn ok">موافق</button><button type="button" class="btn no" data-a="reject">رفض</button></div></form></main>`;
  },

  library: () => `<main class="wrap adult">${top_('المكتبة')}<p class="muted">اضغط اسم الطفل عشان تظهر له المقطع أو تخفيه عنه.</p>
${S.videos.length ? S.videos.map((v) => `<div class="card ${v.bad ? 'alert' : ''}"><div class="lib"><img src="${esc(pic(v))}" alt="" loading="lazy"><div><strong class="two" dir="auto">${esc(v.title)}</strong><span class="muted">${v.bad ? 'ما عاد يشتغل' : esc(v.cat) + '، ' + esc(v.ch)}${link && kindOf(v.id) === 'fm' && !v.up ? v.big || !have.has(v.id) ? '، في جهاز واحد فقط' : '، يرتفع الحين' : ''}</span></div></div>
<div class="row wrapw">${S.kids.map((k) => `<button class="chip edge" data-a="assign" data-v="${v.id}" data-k="${k.id}" aria-pressed="${v.kids.includes(k.id)}">${esc(k.name)}</button>`).join('')}<button class="btn small danger" data-a="remove" data-v="${v.id}">${view.sure === v.id ? 'أكيد؟ احذف' : 'حذف'}</button></div></div>`).join('') : '<div class="card"><p>المكتبة فاضية.</p><button class="btn ok" data-a="add">أضف مقطع</button></div>'}</main>`,

  rules: () => {
    const k = view.fresh ? { name: '', mins: 60, from: '08:00', to: '21:00' } : kid();
    return `<main class="wrap adult">${top_(view.fresh ? 'طفل جديد' : 'ضوابط ' + esc(k.name))}
<form class="card" data-f="rules"><label class="field">الاسم أو اللقب<input name="name" maxlength="20" value="${esc(k.name)}" required></label>
<label class="field">عمر الطفل<select name="age" required><option value="">اختر العمر</option>${[3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((n) => `<option value="${n}" ${+k.age === n ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
<label class="field">الوقت اليومي بالدقائق<input name="mins" type="number" min="5" max="300" value="${k.mins}" required></label>
<div class="pair"><label class="field">من الساعة<input name="from" type="time" value="${k.from}" required></label><label class="field">إلى الساعة<input name="to" type="time" value="${k.to}" required></label></div>
<label class="row" style="font-weight:600;min-height:44px"><input name="auto" type="checkbox" style="width:24px;height:24px;flex:none" ${k.auto !== false ? 'checked' : ''}>يشتغل المقطع اللي بعده لحاله</label>
<p class="muted">إذا خلص الوقت أثناء مقطع، يكمله الطفل ثم توقف المشاهدة. الحد الأعلى للإكمال 10 دقائق، والبث المباشر يوقف مباشرة.</p>
<button class="btn ok">احفظ</button></form>
${!view.fresh && S.kids.length > 1 ? `<button class="btn danger" data-a="delkid">${view.sure ? 'أكيد؟ احذف ' + esc(k.name) : 'احذف ' + esc(k.name)}</button>` : ''}</main>`;
  },

  backup: () => `<main class="wrap adult">${top_('نقل المكتبة')}<div class="card"><h2>من هذا الجهاز</h2><p>احفظ ملفًا فيه المقاطع والأطفال والضوابط، ثم أرسله لجهازك الثاني. فيديوهات جوالك ما تدخل في الملف، أضفها في كل جهاز.</p><button class="btn" data-a="export">احفظ الملف</button></div>
<div class="card"><h2>إلى هذا الجهاز</h2><p>الملف يستبدل ${link ? 'المكتبة في كل أجهزة العائلة' : 'كل الموجود هنا'}، ويستخدم رمز الأهل اللي في الجهاز الأول.</p><label class="field">اختر الملف<input id="file" type="file" accept=".json,application/json" style="padding:12px"></label></div></main>`
};
const dayTime = () => { const n = new Date(); return String(n.getHours()).padStart(2, '0') + ':' + String(n.getMinutes()).padStart(2, '0'); };
function nextUp(k, id) {
  const all = forKid(k), i = all.findIndex((v) => v.id === id), n = [...all.slice(i + 1), ...all.slice(0, Math.max(0, i))].slice(0, 3);
  return n.length ? `<h2 style="font-size:21px">شوف بعده</h2><div class="grid" style="grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:12px">${n.map((v) => `<button class="vid next" data-a="play" data-v="${v.id}"><img src="${esc(pic(v))}" alt=""><span class="two" dir="auto">${esc(v.title)}</span></button>`).join('')}</div>` : '';
}
function pickers() {
  const ks = view.kids ??= S.kids.map((k) => k.id), c = view.cat ??= 'ترفيه';
  return `<strong>يظهر عند</strong><div class="row wrapw">${S.kids.map((k) => `<button type="button" class="chip edge" data-a="tk" data-v="${k.id}" aria-pressed="${ks.includes(k.id)}">${esc(k.name)}</button>`).join('')}</div>
<strong>القسم</strong><div class="row wrapw">${CATS.map((x) => `<button type="button" class="chip edge" data-a="tc" data-v="${x}" aria-pressed="${x === c}">${x}</button>`).join('')}</div>`;
}
function draw() {
  app.innerHTML = V[view.name]();
  const b = document.body, play = view.name === 'play', night = view.name === 'end', child = play || night || ['home', 'done', 'look', ...DO].includes(view.name);
  b.className = play ? 'cinema' : night ? 'night' : child ? 'child' : 'parent';
  const id = child ? lookOf(kid()) : 'sea', t = LOOKS[id];
  for (const [n, v] of [['--sky', t.bg], ['--deep', t.deep], ['--gold', child ? t.pop : '#FFB703'], ['--ink', child ? t.ink : '#14213D'], ['--tile', child ? tile(id, play || night ? 0.09 : 0.5) : 'none']]) b.style.setProperty(n, v);
  document.querySelector('meta[name=theme-color]').content = play || night ? t.deep : child ? t.bg : '#F3F6FA';
}
const SAYS = ['هلا والله', 'وش نشوف اليوم؟', 'ضحّكتني', 'أحب أشوف معك', 'سوّها مرة ثانية', 'أنت صديقي', 'يلا نتعلم شي جديد'];
function boing() {
  try {
    const c = (boing.c ??= new AudioContext()), o = c.createOscillator(), g = c.createGain(), t = c.currentTime;
    c.resume(); o.frequency.setValueAtTime(320 + Math.random() * 160, t); o.frequency.exponentialRampToValueAtTime(820, t + 0.13);
    g.gain.setValueAtTime(0.12, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
    o.connect(g).connect(c.destination); o.start(t); o.stop(t + 0.23);
  } catch {}
}
function hop(el) { if (!el) return; el.classList.remove('hop'); void el.offsetWidth; el.classList.add('hop'); }
// الشاشة اللي لازم يشوفها الطفل بدل الرئيسية، أو فاضي إذا المشاهدة مفتوحة.
function gate() { const b = blocked(kid()); return b === 'move' || b === 'tasks' ? 'todo' : b ? 'end' : ''; }
function go(name, extra = {}) {
  stopPlayer();
  // جهاز الطفل ما فيه لوحة تحكم، لأن التحكم من جوال الأهل.
  if (isChild() && ['parent', 'add', 'review', 'library', 'rules', 'backup', 'family', 'acts', 'bank'].includes(name)) name = 'gadget';
  if (['home', 'look', 'end'].includes(name)) name = gate() || (name === 'look' ? name : 'home');
  view = { name, ...extra };
  draw(); scrollTo(0, 0);
  if (name === 'play') heart();
}
// التكبير داخل الصفحة يشتغل على الآيفون، ومعه ملء الشاشة الحقيقي في الأجهزة اللي تدعمه.
function big(on) {
  if (view.name !== 'play' || !!view.max === on) return;
  view.max = on; layout();
  const b = $('fs'); b.innerHTML = on ? ICON.small : ICON.full; b.setAttribute('aria-label', on ? 'تصغير الشاشة' : 'تكبير الشاشة');
  if (on) document.documentElement.requestFullscreen?.().catch(() => {});
  else if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
}
document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement) big(false); });
// يحدّث الأزرار المختارة بدون ما يعيد رسم المشغل.
function press(b, on) { b.setAttribute('aria-pressed', on); }

// ---------- رمز الأهل ----------
let pin = '', wrong = 0, waitTill = 0;
function pinPad() {
  pin = '';
  document.querySelector('.pin')?.remove();
  const d = document.createElement('div');
  d.className = 'pin'; d.setAttribute('role', 'dialog'); d.setAttribute('aria-modal', 'true'); d.setAttribute('aria-label', 'رمز الأهل');
  d.innerHTML = `<h2 style="font-size:26px">رمز الأهل</h2><div class="dots" dir="ltr">${'<i></i>'.repeat(4)}</div><p id="pinmsg" role="alert"></p>
<div class="keys" dir="ltr">${[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => `<button data-a="key" data-v="${n}">${n}</button>`).join('')}<span></span><button data-a="key" data-v="0">0</button><button data-a="key" data-v="x" aria-label="مسح">⌫</button></div>
<button class="chip" style="background:none;color:#fff" data-a="closepin">رجوع</button>`;
  app.append(d);
  d.querySelector('.keys button').focus();
}
async function key(v) {
  const msg = document.getElementById('pinmsg');
  if (Date.now() < waitTill) { msg.textContent = 'انتظر دقيقة ثم جرّب'; return; }
  if (pin.length >= 4) return;
  pin = v === 'x' ? pin.slice(0, -1) : pin + v;
  document.querySelectorAll('.dots i').forEach((e, i) => e.classList.toggle('on', i < pin.length));
  if (pin.length < 4) return;
  if (await hash(pin) === S.pin) { wrong = 0; return go('parent'); }
  wrong++;
  if (wrong >= 5) { waitTill = Date.now() + 60000; wrong = 0; }
  msg.textContent = Date.now() < waitTill ? 'انتظر دقيقة ثم جرّب' : 'الرمز غير صحيح';
  pin = ''; document.querySelectorAll('.dots i').forEach((e) => e.classList.remove('on'));
}

// ---------- الأوامر ----------
const A = {
  look: () => go('look'),
  poke: (_, b) => { const s = $('say'), o = SAYS.filter((x) => x !== s.textContent); s.textContent = o[Math.floor(Math.random() * o.length)]; hop(b); boing(); },
  setpal: (v) => { kid().pal = v; save(); draw(); hop(document.querySelector('.pal')); boing(); },
  setlook: (v) => { kid().look = v; save(); draw(); hop(document.querySelector('.pal')); boing(); },
  home: () => go('home'), exit: () => go('home'), parent: () => go('parent'), add: () => go('add'), review: () => go('review'),
  library: () => go('library'), rules: () => go('rules'), backup: () => go('backup'), newkid: () => go('rules', { fresh: true }),
  pin: pinPad, closepin: () => document.querySelector('.pin')?.remove(), key,
  who: (v) => { S.cur = v; save(); go('home'); },
  pick: (v) => { S.cur = v; save(); draw(); },
  tab: (v) => { view.tab = v; draw(); },
  play: (v) => {
    const x = forKid(kid()).find((y) => y.id === v);
    const q = view.name === 'home' ? [...document.querySelectorAll('.vid')].map((b) => b.dataset.v) : view.q;
    if (S.videos.some((y) => kindOf(y.id) === 'fm')) { clip.load(); clip.play().catch(() => {}); }
    if (x) play(x, q); else go('home');
  },
  toggle: () => {
    if (Date.now() - loudAt < 700) return;
    try { player.getPlayerState() === 1 ? player.pauseVideo() : player.playVideo(); } catch {}
  },
  step: (v) => step(+v),
  full: () => big(!view.max),
  love: () => {
    const f = (S.fav[kid().id] ??= []), i = f.indexOf(view.id);
    if (i < 0) f.push(view.id); else f.splice(i, 1);
    save(); heart();
  },
  ask: () => {
    S.requests.push({ kid: kid().id, id: view.id }); save(); heart(); toast('وصل طلبك لأهلك: تبي مقاطع مثل هذا');
    const b = document.querySelector(`.slide[data-i="${view.list.findIndex((v) => v.id === view.id)}"] .ask`);
    b.disabled = true; b.textContent = 'وصل طلبك لأهلك';
  },
  seen: (v) => { S.requests = S.requests.filter((r) => r.kid + '|' + r.id !== v); save(); draw(); },
  prem: () => { S.prem = !S.prem; save(); draw(); },
  pause: () => { S.paused = !S.paused; save(); draw(); },
  tk: (v, b) => { const i = view.kids.indexOf(v); if (i < 0) view.kids.push(v); else view.kids.splice(i, 1); press(b, i < 0); },
  tc: (v, b) => { view.cat = v; b.parentNode.querySelectorAll('button').forEach((x) => press(x, x === b)); },
  preview: () => { view.preview = true; draw(); mount({ videoId: view.shown, playerVars: { autoplay: 1 } }); },
  reject: () => { const v = S.pending.find((x) => x.id === view.shown); if (v) S.pending = S.pending.filter((x) => x !== v); save(); go('review', { kids: view.kids, cat: view.cat }); },
  assign: (v, b) => { const x = S.videos.find((y) => y.id === v), k = b.dataset.k, i = x.kids.indexOf(k); if (i < 0) x.kids.push(k); else x.kids.splice(i, 1); save(); press(b, i < 0); },
  remove: (v) => {
    if (view.sure !== v) { view.sure = v; return draw(); }
    if (kindOf(v) === 'fm') dropFile(v);
    S.videos = S.videos.filter((x) => x.id !== v); S.requests = S.requests.filter((r) => r.id !== v); view.sure = ''; save(); draw();
  },
  delkid: () => {
    if (!view.sure) { view.sure = true; return draw(); }
    const id = kid().id;
    S.kids = S.kids.filter((k) => k.id !== id); S.videos.forEach((v) => { v.kids = v.kids.filter((k) => k !== id); });
    S.requests = S.requests.filter((r) => r.kid !== id); delete S.fav[id]; Object.values(S.log).forEach((d) => delete d[id]);
    S.cur = S.kids[0].id; save(); go('parent');
  },
  export: () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify({ ...S, far: undefined, videos: S.videos.filter((v) => kindOf(v.id) !== 'fm') })], { type: 'application/json' }));
    a.download = 'kids-library.json'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }
};
const known = (id) => S.videos.some((v) => v.id === id);
const F = {
  setup: async (d) => {
    const id = uid();
    S = { v: 1, pin: await hash(d.pin), cur: id, paused: false, log: {}, fav: {}, requests: [],
      kids: [{ id, name: d.name.trim() || 'طفلي', age: +d.age, mins: +d.mins, from: '08:00', to: '21:00' }],
      videos: SEED.videos.map((v) => ({ ...v, kids: [id], at: Date.now() })), pending: SEED.pending.map((v) => ({ ...v, at: Date.now() })) };
    save(); go('home');
  },
  find: async (d) => {
    const p = parseLink(d.link);
    const fail = (err) => { stopPlayer(); view = { name: 'add', link: d.link, err }; draw(); };
    if (/tiktok\.com/i.test(d.link)) {
      stopPlayer(); view = { name: 'add', link: d.link, busy: true }; draw();
      const mine = view;
      try {
        const f = await tikInfo(d.link);
        if (view !== mine) return;
        if (f.bad) return fail(f.short ? 'ما قدرنا نقرأ الرابط المختصر. افتحه في المتصفح، ثم انسخ الرابط الطويل من فوق والصقه هنا.' : 'هذا المقطع خاص أو محذوف في تيك توك. اختر غيره.');
        if (known(f.id)) return fail('هذا المقطع موجود في المكتبة.');
        view = { name: 'add', link: d.link, found: f }; draw();
      } catch { if (view === mine) fail('ما قدرنا نوصل لتيك توك. تأكد من الإنترنت وجرّب مرة ثانية.'); }
      return;
    }
    if (!p) return fail('هذا مو رابط مقطع من يوتيوب أو تيك توك. افتح المقطع، واضغط مشاركة، ثم انسخ الرابط.');
    if (p.mix) return fail('هذي قائمة Mix يغيّرها يوتيوب تلقائيًا، فما نقدر نثبّتها. انسخ رابط كل مقطع لحاله.');
    if (p.id && known(p.id)) return fail('هذا المقطع موجود في المكتبة.');
    stopPlayer();
    view = { name: 'add', link: d.link, busy: true, list: p.list }; draw();
    const mine = view;
    if (p.id) {
      try {
        const i = await info(p.id);
        if (view !== mine) return;
        if (i.bad) return fail('هذا المقطع محذوف أو صاحبه يمنع تشغيله خارج يوتيوب. اختر غيره.');
        view = { name: 'add', link: d.link, found: { id: p.id, live: p.live, ...i } }; draw();
      } catch { if (view === mine) fail('ما قدرنا نوصل ليوتيوب. تأكد من الإنترنت وجرّب مرة ثانية.'); }
      return;
    }
    const ids = await listIds(p.list);
    if (view !== mine) return;
    const fresh = ids.filter((id) => !known(id) && !S.pending.some((v) => v.id === id)).slice(0, 50);
    if (!fresh.length) return fail(ids.length ? 'كل مقاطع القائمة موجودة عندك.' : 'ما قدرنا نقرأ القائمة. تأكد أنها عامة.');
    let n = 0;
    for (const id of fresh) {
      try { const i = await info(id); if (!i.bad) { S.pending.push({ id, ...i, at: Date.now() }); n++; } } catch {}
      if (view !== mine) break;
    }
    save();
    if (view !== mine) return;
    if (!n) return fail('مقاطع القائمة تمنع التشغيل خارج يوتيوب.');
    toast('أضفنا ' + num(n, 'مقطعًا واحدًا', 'مقطعين', 'مقاطع', 'مقطعًا') + ' لقائمة المراجعة'); go('review');
  },
  keep: async (d) => {
    if (!view.kids.length) return toast('اختر طفلًا واحدًا على الأقل');
    const { file, ...f } = view.found, mine = view;
    if (kindOf(f.id) !== 'yt') f.title = d.title.trim() || from(f);
    if (d.tt) S.tt = true;
    if (file) {
      if (view.saving) return;
      view.saving = true; toast('نحفظ الفيديو...');
      try { await files('readwrite', (s) => s.put(file, f.id)); have.add(f.id); navigator.storage?.persist?.().catch(() => {}); }
      catch { mine.saving = false; return toast('ما فيه مساحة كافية في الجهاز لهذا الفيديو'); }
    }
    S.videos.unshift({ ...f, cat: mine.cat, kids: [...mine.kids], at: Date.now() });
    S.pending = S.pending.filter((v) => v.id !== f.id);
    save(); if (view === mine) go('add'); toast('انحفظ المقطع');
  },
  approve: () => {
    if (!view.kids.length) return toast('اختر طفلًا واحدًا على الأقل');
    const v = S.pending.find((x) => x.id === view.shown);
    if (!v) return go('review', { kids: view.kids, cat: view.cat });
    S.pending = S.pending.filter((x) => x !== v);
    if (!known(v.id)) S.videos.unshift({ ...v, cat: view.cat, kids: [...view.kids] });
    save(); go('review', { kids: view.kids, cat: view.cat });
  },
  rules: (d) => {
    if (d.from >= d.to) return toast('وقت البداية لازم يكون قبل وقت النهاية');
    const x = { name: d.name.trim(), age: +d.age, mins: +d.mins, from: d.from, to: d.to, auto: !!d.auto };
    if (!x.name) return toast('اكتب اسم الطفل');
    if (view.fresh) { const id = uid(); S.kids.push({ id, ...x }); S.cur = id; } else Object.assign(kid(), x);
    const fresh = view.fresh;
    save(); go(fresh ? 'library' : 'parent'); toast(fresh ? 'اختر المقاطع اللي تظهر له' : 'انحفظت الضوابط');
  }
};
function listIds(list) {
  return new Promise((done) => {
    const t = setTimeout(() => done([]), 15000);
    const read = (p) => { const l = p.getPlaylist?.(); if (l?.length) { clearTimeout(t); done(l); } };
    mount({ playerVars: { listType: 'playlist', list }, events: { onReady: (e) => { let n = 0; const i = setInterval(() => { read(e.target); if (++n > 24 || e.target.getPlaylist?.()?.length) clearInterval(i); }, 500); }, onStateChange: (e) => read(e.target), onError: () => { clearTimeout(t); done([]); } } });
  });
}
app.addEventListener('click', (e) => { const b = e.target.closest('[data-a]'); if (b && !b.disabled) A[b.dataset.a](b.dataset.v, b); });
app.addEventListener('submit', (e) => { e.preventDefault(); F[e.target.dataset.f](Object.fromEntries(new FormData(e.target))); });
app.addEventListener('change', async (e) => {
  if (e.target.id === 'clip' && e.target.files[0]) {
    const file = e.target.files[0], mine = view;
    if (file.size > 500e6) return toast('الفيديو أكبر من 500 ميجا. اختر مقطعًا أقصر.');
    toast('نجهز الفيديو...');
    const p = await probe(file);
    if (view !== mine) return;
    if (!p) return toast('هذا الجهاز ما يقدر يشغّل الفيديو. جرّب غيره.');
    view = { name: 'add', found: { id: 'fm' + uid(), title: '', ch: 'فيديو العائلة', ...p, file } }; return draw();
  }
  if (e.target.id !== 'file' || !e.target.files[0]) return;
  try {
    const d = JSON.parse(await e.target.files[0].text());
    const okId = (v) => /^[\w-]{11}$/.test(v.id) || kindOf(v.id) === 'tt';
    if (d.v !== 1 || !/^[0-9a-f]{64}$/.test(d.pin) || !d.kids?.length || !d.kids.every((k) => /^\w+$/.test(k.id) && +k.mins > 0 && /^\d\d:\d\d$/.test(k.from) && /^\d\d:\d\d$/.test(k.to)) || !d.videos.every((v) => okId(v) && Array.isArray(v.kids)) || !d.pending.every(okId) || !d.log || !d.fav || !Array.isArray(d.requests)) throw 0;
    d.kids.forEach((k) => { k.mins = +k.mins; });
    // فيديوهات العائلة ما تنتقل بالملف، فنبقي الموجود منها في هذا الجهاز.
    const ids = d.kids.map((k) => k.id), own = S.videos.filter((v) => kindOf(v.id) === 'fm').map((v) => { const ks = v.kids.filter((k) => ids.includes(k)); return { ...v, kids: ks.length ? ks : ids }; });
    d.videos = [...own, ...d.videos.filter((v) => kindOf(v.id) !== 'fm')];
    d.far = S.far; S = d; save(); go('parent'); toast('انتقلت المكتبة');
  } catch { toast('الملف غير صالح'); }
});
addEventListener('keydown', (e) => {
  if (!document.querySelector('.pin')) return;
  if (/^[0-9]$/.test(e.key)) key(e.key); else if (e.key === 'Backspace') key('x'); else if (e.key === 'Escape') A.closepin();
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { hiddenAt = Date.now(); if (unsaved) { unsaved = 0; save(); } sync(); return; }
  if (!S?.kids.length) return;
  sync();
  const kidView = ['home', 'look', 'play', 'done', 'end', ...DO].includes(view.name);
  if (!kidView && Date.now() - hiddenAt > LOCK_AFTER) go('home');
  else if (['home', 'end', 'todo'].includes(view.name) && !document.querySelector('.pin')) go('home');
});
setInterval(() => { if (S?.kids.length && ['home', 'end', 'todo'].includes(view.name) && (gate() || 'home') !== view.name && !document.querySelector('.pin')) go('home'); }, 15000);

// يبدأ من start() بعد ما يحمّل sync.js.
function start() {
  if (S?.kids.length) { go('home'); scan().then(() => { if (link) { if (view.name === 'home') draw(); sync(); } }); refresh(); tidy(); }
  else if (S) A.retry(); else draw();
}
