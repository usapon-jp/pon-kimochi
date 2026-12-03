'use strict';

// ===== 記録する項目 =====
// ご機嫌サインは「気分ごと」にまとめる。どのサインがどの気分にあたるかは docs/research-plan.md の「うさぎ気分辞典」。
const SIGN_GROUPS = [
  { key: 'happy', label: 'うれしい・楽しい', positive: true, signs: [
    { id: 'binky', label: 'ビンキー', note: 'ジャンプしてひねる' },
    { id: 'zoomies', label: '走り回る', note: '部屋をダッシュ' },
    { id: 'circle', label: 'まわりをくるくる', note: '人のまわりを回る' },
  ] },
  { key: 'relax', label: 'リラックス・安心', positive: true, signs: [
    { id: 'flop', label: 'フロップ', note: 'ゴロンと横倒し' },
    { id: 'stretch', label: '伸び寝', note: '足を投げ出して寝る' },
    { id: 'groom', label: '毛づくろい', note: '' },
  ] },
  { key: 'curious', label: '好奇心', positive: true, signs: [
    { id: 'standup', label: '立ち上がり', note: '後ろ足で立つ' },
    { id: 'explore', label: '探検', note: 'においをかいで回る' },
  ] },
  { key: 'alert', label: '警戒・不満', positive: false, signs: [
    { id: 'thump', label: '足ダン', note: '後ろ足で床をたたく' },
    { id: 'freeze', label: '固まる', note: '動かず耳ピン' },
    { id: 'kick', label: '後ろ足キック', note: '後ろを向いて蹴る' },
  ] },
  { key: 'marking', label: 'マーキング', positive: null, signs: [
    { id: 'chinning', label: 'あごすり', note: '物にあごをこすりつける' },
  ] },
];
const SLEEP = [
  { id: 'flop', label: 'フロップ（横倒し）' },
  { id: 'stretch', label: '伸び寝' },
  { id: 'loaf', label: 'ゆるい香箱座り' },
  { id: 'tight', label: 'ぎゅっと丸まる' },
];
const APPETITE = [{ id: 'good', label: 'もりもり' }, { id: 'normal', label: 'ふつう' }, { id: 'low', label: '少なめ' }];
const POOP = [{ id: 'good', label: 'いつも通り' }, { id: 'small', label: '小さい' }, { id: 'few', label: '少ない' }];
const EVENTS = ['部屋んぽ', '新しいおもちゃ', 'ブラッシング', '爪切り', '来客', '留守番', '換毛', '通院', '模様替え'];
const MOOD = [
  { id: 5, label: 'ごきげん' }, { id: 4, label: 'のんびり' }, { id: 3, label: 'ふつう' },
  { id: 2, label: 'そわそわ' }, { id: 1, label: 'しょんぼり' },
];
const DIARY_MOOD = [
  { id: 5, label: 'とてもごきげん' }, { id: 4, label: 'ごきげん' },
  { id: 3, label: 'いつも通り' }, { id: 2, label: '少し気になる' }, { id: 0, label: 'わからない・未判定' },
];
const HEALTH = [
  { id: 3, label: 'いつも通り' }, { id: 2, label: '少し気になる' },
  { id: 1, label: '体調が心配' }, { id: 0, label: 'わからない・未判定' },
];
const PHOTO_LABELS = ['フロップ', '香箱座り', '伸び寝', '立ち上がり', '食べている', '毛づくろい', 'その他'];
const ALL_SIGNS = SIGN_GROUPS.flatMap(g => g.signs.map(s => ({ ...s, group: g.key, positive: g.positive })));

// 快適温度の目安（せってい画面で変えられる）
const DEFAULT_SETTINGS = { cmin: 18, cmax: 24, cold: 15, hot: 28, hmin: 40, hmax: 60 };

// ===== 日付 =====
const pad = n => String(n).padStart(2, '0');
const toDateStr = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const todayStr = () => toDateStr(new Date());
function shiftDate(str, days) {
  const [y, m, d] = str.split('-').map(Number);
  return toDateStr(new Date(y, m - 1, d + days));
}
function shortDate(str) {
  const [, m, d] = str.split('-').map(Number);
  return `${m}/${d}`;
}
function longDate(str) {
  const [y, m, d] = str.split('-').map(Number);
  const w = '日月火水木金土'[new Date(y, m - 1, d).getDay()];
  return `${m}月${d}日（${w}）`;
}

// ===== 保存（IndexedDB） =====
const db = {
  _p: null,
  open() {
    if (!this._p) {
      this._p = new Promise((resolve, reject) => {
        const req = indexedDB.open('pon-kimochi', 1);
        req.onupgradeneeded = () => {
          const d = req.result;
          d.createObjectStore('entries', { keyPath: 'date' });
          d.createObjectStore('climate', { keyPath: 'date' });
          d.createObjectStore('photos', { keyPath: 'id' }).createIndex('date', 'date');
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
    }
    return this._p;
  },
  async run(store, mode, fn) {
    const d = await this.open();
    return new Promise((resolve, reject) => {
      const tx = d.transaction(store, mode);
      const result = fn(tx.objectStore(store));
      tx.oncomplete = () => resolve(result && 'result' in result ? result.result : undefined);
      tx.onabort = () => reject(tx.error);
    });
  },
  get: (store, key) => db.run(store, 'readonly', s => s.get(key)),
  all: (store) => db.run(store, 'readonly', s => s.getAll()),
  put: (store, value) => db.run(store, 'readwrite', s => s.put(value)),
  del: (store, key) => db.run(store, 'readwrite', s => s.delete(key)),
  putMany: (store, values) => db.run(store, 'readwrite', s => { values.forEach(v => s.put(v)); }),
  photosOn: (date) => db.run('photos', 'readonly', s => s.index('date').getAll(date)),
};

function loadSettings() {
  try {
    return { ...DEFAULT_SETTINGS, ...JSON.parse(localStorage.getItem('pon-settings') || '{}') };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}
function saveSettings() {
  try { localStorage.setItem('pon-settings', JSON.stringify(settings)); } catch { /* 保存できなくても動く */ }
}

// ===== 状態 =====
let settings = loadSettings();
let currentDate = todayStr();
let entry = null;
let climateToday = null;
let chartRange = 7;

const $ = id => document.getElementById(id);
const blankEntry = date => ({
  date, signs: {}, sleep: '', appetite: '', poop: '', weight: null, nightMotion: null,
  events: [], mood: null, diaryMood: null, health: null, exercise: null, dailyObservation: null,
  temp: null, hum: null, memo: '', updatedAt: null,
});
const numOrNull = v => (v === '' || v == null || Number.isNaN(Number(v)) ? null : Number(v));

// ===== きょうの画面 =====
let dayLoad = 0;
async function loadDay(date) {
  const request = ++dayLoad;
  const [saved, climate] = await Promise.all([db.get('entries', date), db.get('climate', date)]);
  if (request !== dayLoad) return;
  if (currentDate !== date) {
    closeObservation();
    $('saved-msg').textContent = '';
  }
  currentDate = date;
  $('entry-date').value = date;
  entry = { ...blankEntry(date), ...saved };
  climateToday = climate;
  renderToday();
  await renderPhotos();
}

function chipRow(el, options, isOn, onPick) {
  el.replaceChildren(...options.map(o => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'chip' + (isOn(o) ? ' on' : '');
    b.textContent = o.label;
    b.setAttribute('aria-pressed', isOn(o));
    b.onclick = () => onPick(o);
    return b;
  }));
}

function renderToday() {
  // ご機嫌サイン
  $('signs').replaceChildren(...SIGN_GROUPS.map(g => {
    const wrap = document.createElement('div');
    wrap.className = 'sign-group';
    const h = document.createElement('h3');
    h.textContent = g.label;
    const grid = document.createElement('div');
    grid.className = 'sign-grid';
    g.signs.forEach(s => grid.append(signButton(s)));
    wrap.append(h, grid);
    return wrap;
  }));

  chipRow($('sleep-chips'), SLEEP, o => entry.sleep === o.id, o => { entry.sleep = entry.sleep === o.id ? '' : o.id; changed(); });
  chipRow($('appetite-chips'), APPETITE, o => entry.appetite === o.id, o => { entry.appetite = entry.appetite === o.id ? '' : o.id; changed(); });
  chipRow($('poop-chips'), POOP, o => entry.poop === o.id, o => { entry.poop = entry.poop === o.id ? '' : o.id; changed(); });
  chipRow($('mood-chips'), DIARY_MOOD, o => entry.diaryMood === o.id, o => {
    entry.diaryMood = entry.diaryMood === o.id ? null : o.id;
    changed();
  });
  chipRow($('health-chips'), HEALTH, o => entry.health === o.id, o => {
    entry.health = entry.health === o.id ? null : o.id;
    changed();
  });
  $('legacy-mood').textContent = entry.mood == null ? '' : `旧形式の記録 　${labelOf(MOOD, entry.mood)}`;
  $('exercise').value = entry.exercise ?? '';
  $('daily-observation').value = entry.dailyObservation ?? '';
  chipRow($('event-chips'), EVENTS.map(e => ({ id: e, label: e })), o => entry.events.includes(o.id), o => {
    entry.events = entry.events.includes(o.id) ? entry.events.filter(e => e !== o.id) : [...entry.events, o.id];
    changed();
  });

  $('temp').value = entry.temp ?? '';
  $('hum').value = entry.hum ?? '';
  $('weight').value = entry.weight ?? '';
  $('night-motion').value = entry.nightMotion ?? '';
  $('memo').value = entry.memo;
  $('climate-note').textContent = climateToday
    ? `温湿度計の記録：平均 ${climateToday.avg.toFixed(1)}℃（${climateToday.min.toFixed(1)}〜${climateToday.max.toFixed(1)}℃）` +
      (climateToday.hum != null ? `、湿度 ${Math.round(climateToday.hum)}%` : '')
    : '温湿度計のCSVを取り込むと、その日の平均・最低・最高も表示されます。';
  renderComfort();
}

function signButton(s) {
  const b = document.createElement('button');
  b.type = 'button';
  const n = entry.signs[s.id] || 0;
  b.className = 'sign' + (n ? ' on' : '');
  b.innerHTML = `<span>${s.label}${s.note ? `<small>${s.note}</small>` : ''}</span><span class="count">${n}</span>`;
  b.setAttribute('aria-label', `${s.label} ${n}回`);
  let timer = null;
  let skipClick = false;
  const dec = () => {
    entry.signs[s.id] = Math.max(0, (entry.signs[s.id] || 0) - 1);
    changed();
  };
  b.addEventListener('pointerdown', () => {
    skipClick = false;
    timer = setTimeout(() => { skipClick = true; dec(); }, 550);
  });
  ['pointerup', 'pointerleave', 'pointercancel'].forEach(ev => b.addEventListener(ev, () => clearTimeout(timer)));
  b.addEventListener('contextmenu', e => { e.preventDefault(); if (!skipClick) dec(); skipClick = true; });
  b.addEventListener('click', () => {
    if (skipClick) { skipClick = false; return; }
    entry.signs[s.id] = (entry.signs[s.id] || 0) + 1;
    changed();
  });
  return b;
}

// 快適メーター：温度・湿度と寝姿から判定し、理由も出す
function judgeComfort(temp, hum, sleep, src) {
  if (temp == null) return { level: 'none', label: 'まだ判定できません', reasons: ['温度を入力するか、温湿度計のCSVを取り込んでください。'] };
  const st = settings;
  const reasons = [`部屋の温度 ${temp.toFixed(1)}℃（${src}）。快適の目安は ${st.cmin}〜${st.cmax}℃。`];
  let level, label;
  if (temp >= st.hot) { level = 'bad'; label = '暑すぎ注意'; }
  else if (temp > st.cmax) { level = 'warn'; label = 'ちょっと暑いかも'; }
  else if (temp <= st.cold) { level = 'bad'; label = '寒すぎ注意'; }
  else if (temp < st.cmin) { level = 'warn'; label = 'ちょっと寒いかも'; }
  else { level = 'good'; label = 'ちょうどよさそう'; }

  if (sleep === 'stretch' && temp > st.cmax) reasons.push('体を伸ばして寝ている → 暑いときに出やすい寝姿です。');
  else if (sleep === 'tight' && temp < st.cmin) reasons.push('ぎゅっと丸まっている → 寒いときに出やすい寝姿です。');
  else if (sleep === 'tight' && level === 'good') reasons.push('温度はちょうどよいのに丸まっています。寒さ以外（緊張など）も考えてみましょう。');
  else if ((sleep === 'stretch' || sleep === 'flop') && level === 'good') reasons.push('伸び寝・フロップはリラックスのサイン。快適そうです。');

  if (hum != null && (hum < st.hmin || hum > st.hmax)) {
    reasons.push(`湿度 ${Math.round(hum)}%（目安 ${st.hmin}〜${st.hmax}%）。`);
    if (level === 'good') { level = 'warn'; label = '湿度に注意'; }
  }
  return { level, label, reasons };
}

function renderComfort() {
  const manual = entry.temp != null;
  const temp = manual ? entry.temp : climateToday?.avg ?? null;
  const hum = entry.hum ?? climateToday?.hum ?? null;
  const r = judgeComfort(temp, hum, entry.sleep, manual ? '手入力' : '温湿度計の平均');
  const el = $('comfort');
  el.innerHTML = '';
  const badge = document.createElement('span');
  badge.className = `badge ${r.level}`;
  badge.textContent = r.label;
  const body = document.createElement('div');
  body.innerHTML = '<h2>快適メーター</h2>';
  const ul = document.createElement('ul');
  r.reasons.forEach(t => { const li = document.createElement('li'); li.textContent = t; ul.append(li); });
  body.append(ul);
  el.append(badge, body);
}

let saveRevision = 0;
async function changed(rerender = true) {
  if (rerender) renderToday();
  else renderComfort();
  const revision = ++saveRevision;
  const snapshot = structuredClone(entry);
  snapshot.updatedAt = new Date().toISOString();
  const status = $('saved-msg');
  try {
    await db.run('entries', 'readwrite', store => {
      const request = store.get(snapshot.date);
      request.onsuccess = () => {
        snapshot.memoryRecorded = Boolean(request.result?.memoryRecorded || hasDayData(request.result) || hasDayData(snapshot));
        store.put(snapshot);
      };
    });
    if (revision === saveRevision && currentDate === snapshot.date) status.textContent = '保存しました';
  } catch {
    if (revision === saveRevision && currentDate === snapshot.date) status.textContent = '保存できませんでした。入力を確認して再度お試しください。';
  }
}

function bindInputs() {
  const bindNum = (id, key) => $(id).addEventListener('input', e => { entry[key] = numOrNull(e.target.value); changed(false); });
  bindNum('temp', 'temp');
  bindNum('hum', 'hum');
  bindNum('weight', 'weight');
  bindNum('night-motion', 'nightMotion');
  bindNum('exercise', 'exercise');
  bindNum('daily-observation', 'dailyObservation');
  $('memo').addEventListener('input', e => { entry.memo = e.target.value; changed(false); });
  $('entry-date').addEventListener('change', e => { if (e.target.value) loadDay(e.target.value); });
  $('prev-day').onclick = () => loadDay(shiftDate(currentDate, -1));
  $('next-day').onclick = () => loadDay(shiftDate(currentDate, 1));
}

// ===== 写真 =====
const signTotal = (e, positiveOnly) => ALL_SIGNS
  .filter(s => positiveOnly == null || s.positive === positiveOnly)
  .reduce((n, s) => n + (e.signs?.[s.id] || 0), 0);

// ===== グラフ =====
const SVG_NS = 'http://www.w3.org/2000/svg';
function svgEl(tag, attrs = {}, text) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  if (text != null) el.textContent = text;
  return el;
}
function niceTicks(min, max, count = 4) {
  if (min === max) { min -= 1; max += 1; }
  const raw = (max - min) / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map(m => m * mag).find(s => s >= raw);
  const lo = Math.floor(min / step) * step;
  const hi = Math.ceil(max / step) * step;
  const ticks = [];
  for (let v = lo; v <= hi + step / 2; v += step) ticks.push(Math.round(v * 100) / 100);
  return ticks;
}
// 上だけ角を丸めた棒（下は基準線にぴったり）
function barPath(x, y, w, h) {
  const r = Math.min(4, w / 2, h);
  return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
}

const tip = () => $('tooltip');
function showTip(evt, html) {
  const t = tip();
  t.innerHTML = html;
  t.hidden = false;
  const r = t.getBoundingClientRect();
  let x = evt.clientX + 12;
  let y = evt.clientY - r.height - 12;
  if (x + r.width > window.innerWidth - 8) x = evt.clientX - r.width - 12;
  if (y < 8) y = evt.clientY + 16;
  t.style.left = `${Math.max(8, x)}px`;
  t.style.top = `${y}px`;
}
const hideTip = () => { tip().hidden = true; };

function drawChart(el, days, opts) {
  const W = 450, H = 160, M = { l: opts.labels ? 108 : 42, r: 20, t: 12, b: 24 };
  const iw = W - M.l - M.r, ih = H - M.t - M.b;
  const vals = days.flatMap(opts.extent).filter(v => v != null);
  if (!vals.length) { el.innerHTML = `<p class="empty">${opts.empty}</p>`; return; }
  let lo = Math.min(...vals), hi = Math.max(...vals);
  if (opts.zero) lo = 0;
  if (opts.zone) { lo = Math.min(lo, opts.zone[0]); hi = Math.max(hi, opts.zone[1]); }
  const ticks = opts.labels ? [...opts.labels.keys()].sort((a, b) => a - b) : niceTicks(lo, hi);
  const y0 = ticks[0], y1 = ticks[ticks.length - 1];
  const y = v => M.t + ih - ((v - y0) / (y1 - y0)) * ih;
  const bw = iw / days.length;
  const xc = i => M.l + bw * i + bw / 2;

  const svg = svgEl('svg', { viewBox: `0 0 ${W} ${H}`, role: 'group', 'aria-label': opts.aria });
  if (opts.zone) {
    svg.append(svgEl('rect', { class: 'zone', x: M.l, width: iw, y: y(opts.zone[1]), height: y(opts.zone[0]) - y(opts.zone[1]) }));
  }
  ticks.forEach(t => {
    svg.append(svgEl('line', { class: 'gridline', x1: M.l, x2: W - M.r, y1: y(t), y2: y(t) }));
    svg.append(svgEl('text', { x: M.l - 6, y: y(t) + 4, 'text-anchor': 'end' }, opts.labels?.get(t) ?? t));
  });
  const every = Math.max(1, Math.ceil(days.length / 7));
  days.forEach((d, i) => {
    if (i % every === 0 || i === days.length - 1) {
      svg.append(svgEl('text', { x: xc(i), y: H - 6, 'text-anchor': 'middle' }, shortDate(d.date)));
    }
  });

  // ホバー用の列（線や棒より下に置く）
  const hoverLayer = svgEl('g');
  svg.append(hoverLayer);
  opts.draw(svg, { days, y, xc, bw, baseline: y(y0) });
  days.forEach((d, i) => {
    const col = svgEl('rect', { class: 'hover-col', x: M.l + bw * i, y: M.t, width: bw, height: ih });
    col.addEventListener('pointermove', e => showTip(e, `<b>${longDate(d.date)}</b><br>${opts.tip(d)}`));
    col.addEventListener('pointerleave', hideTip);
    if (opts.extent(d).some(v => v != null)) {
      col.setAttribute('tabindex', '0');
      col.setAttribute('role', 'button');
      col.setAttribute('aria-label', `${longDate(d.date)} ${opts.tip(d).replace(/<[^>]+>/g, ' ')}`);
      col.onclick = () => showChartDay(d.date);
      col.onkeydown = e => {
        if (['Enter', ' '].includes(e.key)) { e.preventDefault(); showChartDay(d.date); }
      };
    }
    hoverLayer.append(col);
  });
  // 線や点の上でもツールチップが出るように、マークはポインターを通す
  svg.querySelectorAll('.line-temp, .dot-temp, .band, .bar-signs, .bar-motion').forEach(m => { m.style.pointerEvents = 'none'; });
  el.replaceChildren(svg);
}

async function renderCharts() {
  document.querySelectorAll('.seg').forEach(b => b.classList.toggle('active', Number(b.dataset.range) === chartRange));
  const [entries, climate] = await Promise.all([db.all('entries'), db.all('climate')]);
  const eMap = new Map(entries.map(e => [e.date, e]));
  const cMap = new Map(climate.map(c => [c.date, c]));
  const end = todayStr();
  let start;
  if (chartRange) start = shiftDate(end, -(chartRange - 1));
  else {
    const all = [...eMap.keys(), ...cMap.keys()].sort();
    start = all[0] || shiftDate(end, -13);
  }
  const days = [];
  for (let d = start; d <= end; d = shiftDate(d, 1)) {
    const e = eMap.get(d), c = cMap.get(d);
    days.push({
      date: d,
      signs: ALL_SIGNS.some(s => s.positive && e?.signs?.[s.id] != null) ? signTotal(e, true) : null,
      mood: e?.diaryMood ?? null,
      health: e?.health ?? null,
      humidity: c?.hum ?? e?.hum ?? null,
      weight: e?.weight ?? null,
      motion: e?.nightMotion ?? null,
      avg: c?.avg ?? e?.temp ?? null,
      min: c?.min ?? null,
      max: c?.max ?? null,
    });
  }

  renderResearch(days, eMap);
  drawDiaryTrend('mood', days, '気持ちの印象', DIARY_MOOD);
  drawDiaryTrend('health', days, '体調のようす', HEALTH);
  drawDiaryTrend('humidity', days, '湿度', null, '%');
  drawDiaryTrend('weight', days, '体重', null, 'g');

  drawChart($('chart-signs'), days, {
    aria: 'ご機嫌サインの回数の棒グラフ', empty: 'まだ記録がありません。', zero: true,
    extent: d => [d.signs],
    tip: d => (d.signs == null ? '記録なし' : `ご機嫌サイン ${d.signs}回`),
    draw(svg, { days, y, xc, bw, baseline }) {
      const w = Math.min(16, bw * 0.6);
      days.forEach((d, i) => {
        if (!d.signs) return;
        svg.append(svgEl('path', { class: 'bar-signs', d: barPath(xc(i) - w / 2, y(d.signs), w, baseline - y(d.signs)) }));
      });
    },
  });

  drawChart($('chart-temp'), days, {
    aria: '部屋の温度の折れ線グラフ', empty: '温度の記録がありません。温度を入力するか、CSVを取り込んでください。',
    zone: [settings.cmin, settings.cmax],
    extent: d => [d.avg, d.min, d.max],
    tip: d => (d.avg == null ? '記録なし'
      : `平均 ${d.avg.toFixed(1)}℃` + (d.min != null ? `<br>最低 ${d.min.toFixed(1)}℃ ／ 最高 ${d.max.toFixed(1)}℃` : '')),
    draw(svg, { days, y, xc }) {
      // 最低〜最高の帯（連続している日ごと）
      let seg = [];
      const flushBand = () => {
        if (seg.length > 1) {
          const top = seg.map(([i, d]) => `${xc(i)},${y(d.max)}`).join(' L');
          const bot = seg.slice().reverse().map(([i, d]) => `${xc(i)},${y(d.min)}`).join(' L');
          svg.append(svgEl('path', { class: 'band', d: `M${top} L${bot}Z` }));
        }
        seg = [];
      };
      days.forEach((d, i) => (d.min != null ? seg.push([i, d]) : flushBand()));
      flushBand();
      // 平均の線（記録のない日で途切れる）
      let path = '';
      let pen = false;
      days.forEach((d, i) => {
        if (d.avg == null) { pen = false; return; }
        path += `${pen ? 'L' : 'M'}${xc(i)},${y(d.avg)}`;
        pen = true;
      });
      if (path) svg.append(svgEl('path', { class: 'line-temp', d: path }));
      if (days.length <= 31) {
        days.forEach((d, i) => {
          if (d.avg != null) svg.append(svgEl('circle', { class: 'dot-temp', cx: xc(i), cy: y(d.avg), r: 4 }));
        });
      }
      svg.append(svgEl('text', { x: 40, y: y(settings.cmax) + 12 }, `快適の目安 ${settings.cmin}〜${settings.cmax}℃`));
    },
  });

  drawChart($('chart-motion'), days, {
    aria: '夜の動き検知の回数の棒グラフ', empty: 'まだ記録がありません。', zero: true,
    extent: d => [d.motion],
    tip: d => (d.motion == null ? '記録なし' : `夜の動き検知 ${d.motion}回`),
    draw(svg, { days, y, xc, bw, baseline }) {
      const w = Math.min(16, bw * 0.6);
      days.forEach((d, i) => {
        if (!d.motion) return;
        svg.append(svgEl('path', { class: 'bar-motion', d: barPath(xc(i) - w / 2, y(d.motion), w, baseline - y(d.motion)) }));
      });
    },
  });
}

// ===== 温湿度計CSVの取り込み =====
function parseCsvLine(line) {
  const out = [];
  let cur = '', q = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (q) {
      if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; }
      else if (ch === '"') q = false;
      else cur += ch;
    } else if (ch === '"') q = true;
    else if (ch === ',') { out.push(cur); cur = ''; }
    else cur += ch;
  }
  out.push(cur);
  return out.map(s => s.trim());
}

// 列の名前から「日時」「温度」「湿度」を探す（SwitchBotの書き出し形式が変わっても読めるように）
function parseClimateCsv(text) {
  const lines = text.replace(/^﻿/, '').split(/\r?\n/).filter(l => l.trim());
  if (lines.length < 2) throw new Error('データの行が見つかりません');
  const head = parseCsvLine(lines[0]);
  const find = re => head.findIndex(h => re.test(h));
  const iDate = find(/date|time|日時|日付|時刻/i);
  const iTemp = find(/temp|温度/i);
  const iHum = head.findIndex(h => /humid|湿度/i.test(h) && !/abs|絶対/i.test(h));
  if (iDate < 0 || iTemp < 0) throw new Error(`「日時」と「温度」の列が見つかりません（見つかった列：${head.join(', ')}）`);
  const fahrenheit = /°F|℉|fahrenheit/i.test(head[iTemp]);

  const days = new Map();
  let rows = 0;
  for (const line of lines.slice(1)) {
    const cols = parseCsvLine(line);
    const m = /(\d{4})[/\-.](\d{1,2})[/\-.](\d{1,2})/.exec(cols[iDate] || '');
    let t = parseFloat(cols[iTemp]);
    if (!m || Number.isNaN(t)) continue;
    if (fahrenheit) t = (t - 32) * 5 / 9;
    const date = `${m[1]}-${pad(m[2])}-${pad(m[3])}`;
    const h = iHum >= 0 ? parseFloat(cols[iHum]) : NaN;
    const d = days.get(date) || { date, min: Infinity, max: -Infinity, sum: 0, n: 0, hSum: 0, hN: 0 };
    d.min = Math.min(d.min, t);
    d.max = Math.max(d.max, t);
    d.sum += t; d.n++;
    if (!Number.isNaN(h)) { d.hSum += h; d.hN++; }
    days.set(date, d);
    rows++;
  }
  if (!rows) throw new Error('読み取れる行がありませんでした');
  const result = [...days.values()].map(d => ({
    date: d.date, min: d.min, max: d.max, avg: d.sum / d.n, hum: d.hN ? d.hSum / d.hN : null, samples: d.n,
  })).sort((a, b) => a.date.localeCompare(b.date));
  return { rows, days: result };
}

async function importCsv(file) {
  const out = $('csv-result');
  try {
    const { rows, days } = parseClimateCsv(await file.text());
    await db.putMany('climate', days);
    out.textContent = `${rows}行を読み取り、${days.length}日分（${shortDate(days[0].date)}〜${shortDate(days[days.length - 1].date)}）を取り込みました。`;
    if (days.some(d => d.date === currentDate)) loadDay(currentDate);
  } catch (e) {
    out.textContent = `取り込めませんでした：${e.message}`;
  }
}

// ===== 書き出し・バックアップ =====
function download(name, content, type) {
  const blob = content instanceof Blob ? content : new Blob([content], { type });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.append(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}
const csvCell = v => {
  const s = v == null ? '' : String(v);
  const cell = typeof v === 'string' && /^[\t\r\n ]*[=+@-]/.test(s) ? "'" + s : s;
  return /[",\r\n]/.test(cell) ? `"${cell.replace(/"/g, '""')}"` : cell;
};

async function exportCsv() {
  const [entries, climate, photos] = await Promise.all([db.all('entries'), db.all('climate'), db.all('photos')]);
  const cMap = new Map(climate.map(c => [c.date, c]));
  const photoCount = photos.reduce((m, p) => m.set(p.date, (m.get(p.date) || 0) + 1), new Map());
  const dates = [...new Set([...entries.map(e => e.date), ...climate.map(c => c.date), ...photoCount.keys()])].sort();
  const eMap = new Map(entries.map(e => [e.date, e]));
  const head = ['日付', ...ALL_SIGNS.map(s => s.label), 'ご機嫌サイン合計', '警戒サイン合計', '寝姿', '食欲', 'うんち', '体重g',
    '夜の動き検知', '飼い主の印象(1-5)', 'できごと', '温度(手入力)', '湿度(手入力)', '温度平均', '温度最低', '温度最高', '湿度平均', '写真・動画数', 'メモ', '気持ちの印象', '体調の評価', 'へやんぽ分', '日別観察分', '温湿度サンプル数'];
  const rows = dates.map(d => {
    const e = eMap.get(d) || blankEntry(d);
    const c = cMap.get(d);
    const f1 = v => (v == null ? '' : v.toFixed(1));
    const observed = positive => ALL_SIGNS.some(s => s.positive === positive && e.signs?.[s.id] != null);
    return [d, ...ALL_SIGNS.map(s => e.signs?.[s.id]), observed(true) ? signTotal(e, true) : '', observed(false) ? signTotal(e, false) : '',
      SLEEP.find(s => s.id === e.sleep)?.label || '', APPETITE.find(a => a.id === e.appetite)?.label || '',
      POOP.find(p => p.id === e.poop)?.label || '', e.weight, e.nightMotion, e.mood, e.events.join('・'),
      e.temp, e.hum, f1(c?.avg), f1(c?.min), f1(c?.max), c?.hum == null ? '' : Math.round(c.hum),
      photoCount.get(d) || 0, e.memo, labelOf(DIARY_MOOD, e.diaryMood), labelOf(HEALTH, e.health), e.exercise, e.dailyObservation, c?.samples].map(csvCell).join(',');
  });
  download(`pon-kiroku-${todayStr()}.csv`, '﻿' + [head.join(','), ...rows].join('\n'), 'text/csv');
}

const blobToDataUrl = blob => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(reader.result);
  reader.onerror = () => reject(reader.error);
  reader.readAsDataURL(blob);
});
const dataUrlToBlob = async url => {
  if (typeof url !== 'string' || !/^data:(?:image\/|video\/|application\/octet-stream|;)/i.test(url)) {
    throw new Error('写真・動画データの形式が正しくありません');
  }
  return (await fetch(url)).blob();
};

async function exportBackup() {
  const out = $('backup-result');
  out.textContent = 'バックアップを作っています…';
  const [entries, climate, photos] = await Promise.all([db.all('entries'), db.all('climate'), db.all('photos')]);
  const photoData = [];
  for (const p of photos) photoData.push({ ...p, blob: undefined, dataUrl: await blobToDataUrl(p.blob) });
  const json = JSON.stringify({ app: 'pon-kimochi', version: 2, exportedAt: new Date().toISOString(), settings, entries, climate, photos: photoData });
  download(`pon-backup-${todayStr()}.json`, json, 'application/json');
  out.textContent = `記録 ${entries.length}日分、写真・動画 ${photos.length}件をバックアップしました。`;
}

async function restoreBackup(file) {
  const out = $('backup-result');
  try {
    const data = JSON.parse(await file.text());
    if (data.app !== 'pon-kimochi' || ![1, 2].includes(data.version)) throw new Error('このアプリのバックアップではありません');
    const photos = [];
    for (const p of data.photos || []) {
      const { dataUrl, ...rest } = p;
      photos.push({ ...rest, blob: await dataUrlToBlob(dataUrl) });
    }
    const database = await db.open();
    await new Promise((resolve, reject) => {
      const tx = database.transaction(['entries', 'climate', 'photos'], 'readwrite');
      tx.oncomplete = resolve;
      tx.onabort = () => reject(tx.error || new Error('データ形式が正しくありません'));
      try {
        for (const [store, values] of Object.entries({ entries: data.entries || [], climate: data.climate || [], photos })) {
          for (const value of values) tx.objectStore(store).put(value);
        }
      } catch {
        tx.abort();
      }
    });
    if (data.settings) { settings = { ...DEFAULT_SETTINGS, ...data.settings }; saveSettings(); renderSettings(); }
    out.textContent = `記録 ${(data.entries || []).length}日分、写真・動画 ${photos.length}件を戻しました（同じ日の記録は上書き）。`;
    await loadDay(currentDate);
    if (!$('view-settings').hidden) await renderExtras();
  } catch (e) {
    out.textContent = `戻せませんでした：${e.message}`;
  }
}

// ===== せってい =====
const SETTING_INPUTS = { 'set-cmin': 'cmin', 'set-cmax': 'cmax', 'set-cold': 'cold', 'set-hot': 'hot', 'set-hmin': 'hmin', 'set-hmax': 'hmax' };
function renderSettings() {
  for (const [id, key] of Object.entries(SETTING_INPUTS)) $(id).value = settings[key];
  $('model-url').value = settings.modelUrl || '';
}
function bindSettings() {
  for (const [id, key] of Object.entries(SETTING_INPUTS)) {
    $(id).addEventListener('change', e => {
      const v = numOrNull(e.target.value);
      settings[key] = v ?? DEFAULT_SETTINGS[key];
      saveSettings();
      renderComfort();
    });
  }
  $('csv-input').addEventListener('change', e => { if (e.target.files[0]) importCsv(e.target.files[0]); e.target.value = ''; });
  $('export-csv').onclick = exportCsv;
  $('export-backup').onclick = async () => {
    try { await exportBackup(); }
    catch { $('backup-result').textContent = 'バックアップを作成できませんでした。'; }
  };
  $('restore-input').addEventListener('change', e => { if (e.target.files[0]) restoreBackup(e.target.files[0]); e.target.value = ''; });
}

// ===== 画面の切りかえ =====
function showView(name) {
  document.querySelectorAll('.view').forEach(v => { v.hidden = v.id !== `view-${name}`; });
  document.querySelectorAll('.tabbar button').forEach(b => {
    const active = b.dataset.view === name;
    b.classList.toggle('active', active);
    if (active) b.setAttribute('aria-current', 'page');
    else b.removeAttribute('aria-current');
  });
  hideTip();
  if (name === 'today') renderHome();
  if (name === 'album') renderAlbum();
  if (name === 'settings') renderExtras();
  if (name === 'charts') renderCharts();
  window.scrollTo(0, 0);
}

// ===== はじめに =====
async function init() {
  bindDiary();
  document.querySelectorAll('.tabbar button').forEach(b => { b.onclick = () => showView(b.dataset.view); });
  document.querySelectorAll('.seg').forEach(b => { b.onclick = () => { chartRange = Number(b.dataset.range); renderCharts(); }; });
  bindInputs();
  bindSettings();
  renderSettings();
  try {
    await loadDay(todayStr());
    showView('today');
  } catch (e) {
    document.querySelector('main').insertAdjacentHTML('afterbegin',
      `<div class="card"><b>データを保存できません。</b><p class="hint">プライベートブラウズを使っていないか確かめてください。（${e.message}）</p></div>`);
  }
}
