'use strict';
// المهام ووقت الحركة. الإنجاز ينحفظ داخل سجل اليوم، فيتزامن مع بقية الأجهزة ويبدأ من جديد كل يوم.
const DO = ['todo', 'act', 'yay'];
const PLAN = { on: false, m: 2, q: 3, sure: true, home: [] };
const planOf = (k) => ({ ...PLAN, ...k.plan });
const fits = (l, k, a = 1) => k.age ? l.filter((x) => k.age >= x[a] && k.age <= x[a + 1] && !(S.off || []).includes(x[0])) : [];
// اختيار ثابت لنفس اليوم ونفس الطفل، ويتغير بكرة.
const pick = (l, n, seed) => l.map((x) => [mark32(seed + x[0]), x]).sort((a, b) => a[0] < b[0] ? -1 : 1).slice(0, n).map((x) => x[1]);
const seenAt = (k, f, key) => Math.max(0, ...logs(k, dayKey()).map((x) => +x[f]?.[key] || 0));
// الحالة: '' ما بدأت، wait تنتظر تأكيد الأهل، ok خلصت.
function stateOf(k, t) {
  const d = seenAt(k, 'done', t.key);
  if (!d || seenAt(k, 'no', t.key) >= d) return '';
  return !t.sure || seenAt(k, 'ok', t.key) >= d ? 'ok' : 'wait';
}
function moveList(k) {
  const m = k.move;
  if (!m || m.day !== dayKey()) return [];
  return pick(fits(MOVES, k), +m.n || 3, m.id + k.id).map((x, i) => ({ key: m.id + i, type: 'move', x, name: x[3] }));
}
function dayList(k) {
  const p = planOf(k), seed = dayKey() + k.id, q = pick(fits(QUIZ, k), +p.q, seed);
  return [...p.home.map((h) => ({ key: 'h' + h.id, type: 'home', name: h.t, sure: p.sure })),
    ...pick(fits(MOVES, k), +p.m, seed).map((x, i) => ({ key: 'dm' + i, type: 'move', x, name: x[3] })),
    ...(q.length ? [{ key: 'dq', type: 'quiz', qs: q, name: num(q.length, 'سؤال واحد', 'سؤالين', 'أسئلة', 'سؤالًا') }] : [])];
}
const allOk = (k, l) => l.every((t) => stateOf(k, t) === 'ok');
const need = (k) => !allOk(k, moveList(k)) ? 'move' : planOf(k).on && !allOk(k, dayList(k)) ? 'tasks' : '';
const listNow = (k) => need(k) === 'move' ? moveList(k) : dayList(k);
function stamp(k, f, key, at) { (logOf(k)[f] ??= {})[key] = at; save(); }

// ---------- الصوت ----------
const voice = () => window.speechSynthesis?.getVoices().find((v) => /^ar/i.test(v.lang));
function speak(t) {
  try {
    if (!window.speechSynthesis) return;
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(t), v = voice();
    u.lang = v?.lang || 'ar-SA'; if (v) u.voice = v; u.rate = 0.9;
    speechSynthesis.speak(u);
  } catch {}
}
try { speechSynthesis.getVoices(); } catch {}
function beat(hz = 150, vol = 0.25) {
  try {
    const c = (boing.c ??= new AudioContext()), o = c.createOscillator(), g = c.createGain(), t = c.currentTime;
    c.resume(); o.frequency.setValueAtTime(hz, t); o.frequency.exponentialRampToValueAtTime(50, t + 0.12);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.16); o.connect(g).connect(c.destination); o.start(t); o.stop(t + 0.17);
  } catch {}
}
const hearBtn = (t) => `<button class="chip hear" data-a="hear" data-v="${esc(t)}">${ICON.sound} اسمعها</button>`;
const kidsRow = () => choices().length > 1 ? `<div class="row wrapw">${choices().map((x) => `<button class="chip" data-a="who" data-v="${x.id}" aria-pressed="${x.id === kid().id}">${esc(x.name)}</button>`).join('')}</div>` : '';

// ---------- بطاقات تأكيد الأهل ----------
const waits = () => S.kids.flatMap((k) => dayList(k).filter((t) => stateOf(k, t) === 'wait').map((t) => ({ k, t })));
const waitCards = () => waits().map(({ k, t }) => `<div class="card alert"><p><strong>${esc(k.name)}: خلصت المهمة</strong><br>${esc(t.name)}</p><div class="row wrapw"><button class="btn small ok" data-a="sayok" data-v="${k.id}|${t.key}">صح، خلصت</button><button class="btn small plain" data-a="sayno" data-v="${k.id}|${t.key}">يعيدها</button></div></div>`).join('');
const actsCard = () => { const k = kid(), l = moveList(k).length ? moveList(k) : planOf(k).on ? dayList(k) : []; return `<button class="card row between" style="flex-direction:row;text-align:start" data-a="acts"><span><strong>المهام ووقت الحركة</strong><br><span class="muted">${l.length ? `${esc(k.name)}: خلص ${l.filter((t) => stateOf(k, t) === 'ok').length} من ${l.length}` : 'مهام وحركات وأسئلة تناسب عمر الطفل'}</span></span>${ICON.back}</button>`; };
const sw = (on, a, label, v = '') => `<button class="sw good" role="switch" aria-checked="${!!on}" aria-label="${label}" data-a="${a}" data-v="${v}"><i></i></button>`;
const count = (label, f, n, max) => `<div class="row between"><span>${label}</span><span class="row" style="gap:8px"><button class="chip edge" data-a="less" data-v="${f}" aria-label="أقل" ${n <= 0 ? 'disabled' : ''}>−</button><strong style="min-width:24px;text-align:center">${n}</strong><button class="chip edge" data-a="more" data-v="${f}" data-m="${max}" aria-label="أكثر" ${n >= max ? 'disabled' : ''}>+</button></span></div>`;

Object.assign(V, {
  todo: () => {
    const k = kid(), mv = need(k) === 'move', l = listNow(k), n = l.filter((t) => stateOf(k, t) === 'ok').length;
    const sub = mv ? 'خلص الحركات ويرجع الفيديو' : 'خلص مهامك وينفتح الفيديو';
    return `<main class="wrap kid"><div class="hero"><svg class="scene" viewBox="0 0 400 170" preserveAspectRatio="xMidYMax slice" aria-hidden="true">${SCENE[lookOf(k)]}</svg><button class="pal" data-a="poke" aria-label="${PALS[palOf(k)].n}">${pal(palOf(k))}</button><h1 id="say">${mv ? 'وقت الحركة' : 'مهام اليوم'}</h1><button class="round key" data-a="pin" aria-label="دخول الأهل">${ICON.lock}</button></div>
${kidsRow()}<div class="card time"><div class="row between"><span>${sub}</span><span>${n} من ${l.length}</span></div><div class="bar"><i style="width:${Math.round(n / (l.length || 1) * 100)}%"></i></div></div>
<div class="todo">${l.map((t) => { const s = stateOf(k, t); return `<button data-a="act" data-v="${t.key}" class="${s}" ${s ? 'disabled' : ''}><span class="ic" aria-hidden="true">${s === 'ok' ? '⭐' : s === 'wait' ? '⏳' : { home: '🏠', move: '🤸', quiz: '❓' }[t.type]}</span><span class="grow"><b>${esc(t.name)}</b><small>${s === 'ok' ? 'خلصتها' : s === 'wait' ? 'تنتظر أهلك يتأكدون' : 'اضغط وابدأ'}</small></span></button>`; }).join('')}</div></main>`;
  },
  act: () => {
    const k = kid(), t = view.t, head = `<div class="row"><button class="chip row" data-a="home">${ICON.back} رجوع</button></div>`;
    if (t.type === 'quiz') {
      const q = t.qs[view.i], big = pics(q);
      return `<main class="wrap kid">${head}<div class="doing"><span class="muted2">سؤال ${view.i + 1} من ${t.qs.length}</span><h1>${esc(q[3])}</h1>${hearBtn(askText(q, view.o))}<p id="qm" role="status">&nbsp;</p><div class="opts ${big ? 'pics' : ''}">${view.o.map((o) => `<button data-a="answer" data-v="${esc(o)}">${esc(o)}</button>`).join('')}</div></div></main>`;
    }
    const how = t.type === 'home' ? t.name : t.x[4], fz = t.x?.[6] === 'freeze';
    return `<main class="wrap kid">${head}<div class="doing"><div class="coach ${view.run && !fz ? t.x?.[6] || '' : ''}" id="coach">${pal(palOf(k))}</div><h1>${esc(t.name)}</h1>${t.type === 'move' ? `<p>${esc(how)}</p>` : '<p>روح سوها، وبعدها ارجع واضغط خلصت.</p>'}${hearBtn(how)}
${t.type === 'home' ? '<button class="btn gold huge" data-a="finish">خلصت</button>' : view.run ? `<strong id="clock" class="clock">${view.s}</strong><p id="cue" role="status">${fz ? 'تحرك' : 'يلا'}</p>` : view.done ? '<button class="btn gold huge" data-a="finish">خلصت</button><button class="chip" data-a="go">مرة ثانية</button>' : '<button class="btn gold huge" data-a="go">ابدأ</button>'}</div></main>`;
  },
  yay: () => `<main class="wrap kid"><div class="doing"><div class="stars" aria-hidden="true">⭐⭐⭐</div><div class="coach jump">${pal(palOf(kid()))}</div><h1>${view.wait ? 'أحسنت' : 'بطل، خلصت كل شيء'}</h1><p>${view.wait ? 'باقي أهلك يتأكدون، وبعدها ينفتح الفيديو.' : ''}</p><button class="btn gold huge" data-a="home">${view.wait ? 'تمام' : 'يلا نشوف'}</button></div></main>`,

  acts: () => {
    const k = kid(), p = planOf(k), on = moveList(k), chores = CHORES.filter((c) => k.age >= c[0] && k.age <= c[1] && !p.home.some((h) => h.t === c[2]));
    return `<main class="wrap adult">${top_('المهام ووقت الحركة')}<div class="row wrapw">${S.kids.map((x) => `<button class="chip" data-a="pick" data-v="${x.id}" aria-pressed="${x.id === k.id}">${esc(x.name)}</button>`).join('')}</div>${waitCards()}
<div class="card"><label class="field">عمر ${esc(k.name)}<select data-c="age"><option value="">اختر العمر</option>${[3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((n) => `<option value="${n}" ${+k.age === n ? 'selected' : ''}>${num(n, 'سنة', 'سنتين', 'سنوات', 'سنة')}</option>`).join('')}</select></label><p class="muted">التطبيق يختار الحركات والأسئلة حسب العمر.</p></div>
${!k.age ? '' : `<div class="card"><h2>وقت الحركة الآن</h2><p>يوقف الفيديو مباشرة، وتطلع 3 حركات. يرجع الفيديو بعد ما يخلصها.</p>${on.length ? `<p><strong>خلص ${on.filter((t) => stateOf(k, t) === 'ok').length} من ${on.length}</strong></p><button class="btn plain" data-a="unmove">${allOk(k, on) ? 'أخفها' : 'ألغها ورجع الفيديو'}</button>` : ''}${!on.length || allOk(k, on) ? `<div class="pair"><button class="btn ok" data-a="move">${esc(k.name)}</button>${S.kids.length > 1 ? '<button class="btn plain" data-a="move" data-v="*">كل الأطفال</button>' : ''}</div>` : ''}</div>
<div class="card"><div class="row between"><div><h2>المهام اليومية</h2><p class="muted">لازم يخلصها كل يوم قبل الفيديو</p></div>${sw(p.on, 'planon', 'المهام اليومية تقفل الفيديو')}</div>
${count('حركات', 'm', p.m, 5)}${count('أسئلة', 'q', p.q, 10)}
<strong>مهام البيت</strong>${p.home.map((h) => `<div class="row between"><span>${esc(h.t)}</span><button class="btn small danger" data-a="delhome" data-v="${h.id}">حذف</button></div>`).join('') || '<p class="muted">ما أضفت مهام إلى الآن.</p>'}
<form data-f="home" class="row"><input name="t" maxlength="60" placeholder="اكتب مهمة" aria-label="اكتب مهمة" required class="line"><button class="btn small ok">أضف</button></form>
${chores.length ? `<div class="row wrapw">${chores.map((c) => `<button class="chip edge" data-a="chore" data-v="${esc(c[2])}">+ ${esc(c[2])}</button>`).join('')}</div>` : ''}
<div class="row between"><div><strong>أتأكد من مهام البيت بنفسي</strong><p class="muted">الفيديو ينتظر تأكيدك من جوالك أو من جهاز الطفل برمزك</p></div>${sw(p.sure, 'plansure', 'أتأكد من مهام البيت بنفسي')}</div></div>
<button class="btn plain" data-a="bank">راجع الحركات والأسئلة</button>`}</main>`;
  },
  bank: () => {
    const ages = S.kids.filter((k) => k.age), show = (l) => l.filter((x) => ages.some((k) => k.age >= x[1] && k.age <= x[2])), off = S.off || [];
    const row = (x, sub) => `<div class="row between" style="padding:6px 0"><div><strong>${esc(x[3])}</strong><p class="muted">${esc(sub)}</p></div>${sw(!off.includes(x[0]), 'flip', esc(x[3]), x[0])}</div>`;
    return `<main class="wrap adult">${top_('راجع الأنشطة').replace('data-a="parent"', 'data-a="acts"')}<p class="muted">هذي المناسبة لأعمار أطفالك. وقف أي شيء ما يعجبك.</p>${S.seen ? '' : '<button class="btn ok" data-a="seenbank">راجعتها واعتمدتها</button>'}
<div class="card"><h2>الحركات</h2>${show(MOVES).map((x) => row(x, x[4])).join('')}</div><div class="card"><h2>الأسئلة</h2>${show(QUIZ).map((x) => row(x, 'الجواب: ' + x[4] + '، والخيارات: ' + x[5] + '، ' + x[6])).join('')}</div>${S.seen ? '' : '<button class="btn ok" data-a="seenbank">راجعتها واعتمدتها</button>'}</main>`;
  }
});
// ما يوصل للأطفال أي نشاط قبل ما يراجعه الأهل أول مرة.
function reviewed(then) { if (S.seen) return true; go('bank', { then }); toast('راجع الأنشطة أول، ثم اعتمدها'); return false; }
const setPlan = (x) => { const k = kid(); k.plan = { ...planOf(k), ...x }; save(); const y = scrollY; draw(); scrollTo(0, y); };
const byKey = (v) => { const [a, key] = v.split('|'), k = S.kids.find((x) => x.id === a); return [k, key, seenAt(k, 'done', key)]; };
Object.assign(A, {
  acts: () => go('acts'), bank: () => go('bank'), hear: (v) => speak(v),
  planon: () => { const on = !planOf(kid()).on; if (!on || reviewed('plan')) setPlan({ on }); },
  plansure: () => setPlan({ sure: !planOf(kid()).sure }),
  less: (f) => setPlan({ [f]: Math.max(0, planOf(kid())[f] - 1) }), more: (f, b) => setPlan({ [f]: Math.min(+b.dataset.m, planOf(kid())[f] + 1) }),
  chore: (t) => setPlan({ home: [...planOf(kid()).home, { id: uid(), t }].slice(0, 12) }),
  delhome: (v) => setPlan({ home: planOf(kid()).home.filter((h) => h.id !== v) }),
  move: (v) => {
    if (!reviewed()) return;
    const id = 'x' + uid(), l = (v === '*' ? S.kids : [kid()]).filter((k) => k.age);
    l.forEach((k) => { k.move = { id, day: dayKey(), n: 3 }; }); save(); draw();
    toast(v === '*' && l.length < S.kids.length ? 'بدأ للأطفال اللي حددت أعمارهم' : 'بدأ وقت الحركة');
  },
  unmove: () => { delete kid().move; save(); draw(); },
  flip: (v, b) => { const l = (S.off ??= []), i = l.indexOf(v); if (i < 0) l.push(v); else l.splice(i, 1); save(); b.setAttribute('aria-checked', i >= 0); },
  seenbank: () => { S.seen = true; const p = view.then === 'plan'; save(); go('acts'); if (p) setPlan({ on: true }); toast(p ? 'اشتغلت المهام اليومية' : 'اعتمدت الأنشطة'); },
  sayok: (v) => { const [k, key, at] = byKey(v); stamp(k, 'ok', key, at); draw(); },
  sayno: (v) => { const [k, key, at] = byKey(v); stamp(k, 'no', key, at); draw(); },
  act: (v) => {
    const t = listNow(kid()).find((x) => x.key === v);
    if (!t) return go('home');
    go('act', { t, i: 0, o: t.qs && mix(t.qs[0]) });
    if (kid().age < 7 || t.type === 'quiz') speak(t.type === 'home' ? t.name : t.type === 'move' ? t.x[4] : askText(t.qs[0], view.o));
  },
  go: () => {
    view.run = true; view.s = view.t.x[5]; draw(); beat();
    const fz = view.t.x[6] === 'freeze'; let still = false, turn = 5, n = 0, end = Date.now() + view.s * 1000;
    clearInterval(ticker);
    ticker = setInterval(() => {
      if (document.hidden) { end += 250; return; }
      n++; view.s = Math.max(0, Math.ceil((end - Date.now()) / 1000)); $('clock').textContent = view.s;
      if (fz) {
        if (!still && n % 2) beat(n % 8 === 1 ? 190 : 120);
        if (n >= turn * 4) { still = !still; turn = n / 4 + (still ? 3 : 4 + Math.random() * 5); $('cue').textContent = still ? 'تجمد!' : 'تحرك'; $('coach').className = 'coach' + (still ? '' : ' jump'); }
        else if (n === 1) $('coach').className = 'coach jump';
      }
      if (view.s <= 0) { clearInterval(ticker); ticker = null; view.run = false; view.done = true; draw(); boing(); }
    }, 250);
  },
  answer: (v, b) => {
    const q = view.t.qs[view.i], m = $('qm'), mine = view;
    if (view.lock) return;
    if (v !== q[4]) { b.disabled = true; m.textContent = 'قريب، جرب مرة ثانية'; return; }
    view.lock = true; b.classList.add('yes'); m.textContent = 'صح عليك'; boing();
    setTimeout(() => {
      if (view !== mine) return;
      if (++view.i >= view.t.qs.length) return A.finish();
      view.lock = false; view.o = mix(view.t.qs[view.i]); draw(); speak(askText(view.t.qs[view.i], view.o));
    }, 900);
  },
  finish: () => {
    const k = kid(), l = listNow(k), t = view.t;
    stamp(k, 'done', t.key, Date.now()); boing();
    if (l.some((x) => !stateOf(k, x))) { go('home'); toast('أحسنت'); }
    else go('yay', { wait: !allOk(k, l) });
    if (link) sync();
  }
});
// من يقرأ توّه يسمع الخيارات بعد مع السؤال.
const pics = (q) => /\p{Extended_Pictographic}/u.test(q[4]);
const askText = (q, o) => pics(q) ? q[3] : q[3] + ' ' + o.join('، ');
const mix = (q) => q.slice(4).map((x) => [Math.random(), x]).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
F.home = (d) => { const t = d.t.trim(); if (t) A.chore(t); };
app.addEventListener('change', (e) => { if (e.target.dataset.c === 'age') { kid().age = +e.target.value || undefined; save(); draw(); } });
