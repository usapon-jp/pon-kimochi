'use strict';

const UNKNOWN = 'わからない・未判定';
const ALBUMS = [
  ['all', 'ぽんちゃんの毎日'], ['happy', '幸せアルバム'], ['rest', 'すやすやアルバム'],
  ['health', '体調の記録'], ['month', '今月の思い出'], ['calendar', 'カレンダー'],
];
const BEHAVIORS = [
  ...ALL_SIGNS,
  { id: 'loaf', label: '香箱座り', group: 'relax' },
  { id: 'eating', label: '食べている', group: 'appetite' },
];
const MEDIA_LABELS = [...new Set([...PHOTO_LABELS, ...BEHAVIORS.map(b => b.label), '休息'])];
const labelOf = (options, value) => options.find(o => o.id === value)?.label ?? '';
const isVideo = p => p.kind === 'video' || p.blob.type.startsWith('video/');
const byNewest = (a, b) => b.date.localeCompare(a.date) ||
  String(b.capturedAt || b.addedAt || '').localeCompare(String(a.capturedAt || a.addedAt || ''));
const healthConcern = day => day && (
  [1, 2].includes(day.health) || day.appetite === 'low' || ['small', 'few'].includes(day.poop)
);
const observedLabel = photo => photo.feedback?.label ?? photo.label ?? UNKNOWN;
const hasDayData = e => e && (
  [e.mood, e.diaryMood, e.health, e.weight, e.temp, e.hum, e.exercise, e.dailyObservation, e.nightMotion].some(v => v != null) ||
  e.memo?.trim() || e.sleep || e.appetite || e.poop || e.events?.length || Object.keys(e.signs || {}).length
);

let draft;
let draftUrl;
let month = todayStr().slice(0, 7);
let selectedCalendarDay = todayStr();
let albumRequest = 0;
let photoRequest = 0;
let chartDayRequest = 0;
let modelPromise;
let libraryPromise;

function node(tag, text, className) {
  const el = document.createElement(tag);
  if (text) el.textContent = text;
  if (className) el.className = className;
  return el;
}

function closeObservation() {
  draft = null;
  $('media-preview').replaceChildren();
  if (draftUrl) URL.revokeObjectURL(draftUrl);
  draftUrl = null;
  $('observation-form').hidden = true;
  $('media-status').textContent = '';
}

function localDateTime(date, iso) {
  const time = new Date(iso || Date.now());
  return `${date}T${pad(time.getHours())}:${pad(time.getMinutes())}`;
}

function openObservation(item) {
  closeObservation();
  draft = item;
  const current = draft;
  draftUrl = URL.createObjectURL(item.blob);
  const media = node(isVideo(item) ? 'video' : 'img');
  media.src = draftUrl;
  if (isVideo(item)) {
    media.controls = true;
    media.playsInline = true;
    media.preload = 'metadata';
  } else media.alt = '観察する写真';
  media.onerror = () => {
    if (draft === current) $('media-status').textContent = 'この端末でプレビューを表示できません。手動で観察を保存できます。';
  };
  $('media-preview').replaceChildren(media);
  $('captured-at').value = item.capturedAt || localDateTime(item.date, item.addedAt);
  $('observation-seconds').value = item.observationSeconds ?? '';
  const labels = [...new Set([...MEDIA_LABELS, observedLabel(item)])];
  $('photo-label').replaceChildren(new Option(UNKNOWN, UNKNOWN),
    ...labels.filter(l => l !== UNKNOWN).map(l => new Option(l, l)));
  $('photo-label').value = observedLabel(item);
  $('correction-reason').value = item.feedback?.reason ?? '';
  $('observation-note').value = item.feedback?.note ?? '';
  $('media-category').value = item.category ?? 'auto';
  $('observation-form').hidden = false;
  renderAnalysis();
  $('observation-form').scrollIntoView({ block: 'start' });
}

function renderAnalysis() {
  const analysis = draft?.analysis;
  $('analyze-photo').disabled = Boolean(draft?.analyzing || draft?.saving || analysis);
  $('save-photo').disabled = Boolean(draft?.analyzing || draft?.saving);
  $('ai-result').textContent = analysis
    ? `${analysis.label}${analysis.confidence == null ? '' : `（確信度 ${Math.round(analysis.confidence * 100)}%）`} — ${analysis.reason}`
    : 'AI分析を行うか、観察した内容を入力してください。';
}

function modelRoot(value) {
  const url = new URL(value);
  if (url.origin !== 'https://teachablemachine.withgoogle.com' ||
      !/^\/models\/[A-Za-z0-9_-]+\/?$/.test(url.pathname) || url.search || url.hash) {
    throw new Error('共有された Teachable Machine 画像モデルのURLを入力してください。');
  }
  return url.href.replace(/\/?$/, '/');
}

function loadScript(url) {
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = url;
    script.onload = resolve;
    script.onerror = () => { script.remove(); reject(new Error('AIのライブラリを読み込めませんでした。')); };
    document.head.append(script);
  });
}

function loadModel(url) {
  if (modelPromise?.url === url) return modelPromise.result;
  libraryPromise ??= (async () => {
    if (!window.tf) await loadScript('https://cdn.jsdelivr.net/npm/@tensorflow/tfjs@4.22.0/dist/tf.min.js');
    if (!window.tmImage) await loadScript('https://cdn.jsdelivr.net/npm/@teachablemachine/image@0.8.5/dist/teachablemachine-image.min.js');
  })().catch(error => { libraryPromise = null; throw error; });
  const result = libraryPromise.then(() => window.tmImage.load(url + 'model.json', url + 'metadata.json'));
  modelPromise = { url, result };
  result.catch(() => { if (modelPromise?.result === result) modelPromise = null; });
  return result;
}

async function analyzeObservation() {
  const item = draft;
  if (!item || item.analyzing || item.saving) return;
  if (item.analysis) {
    $('ai-result').textContent = '保存された元のAI判定を保持しています。確認欄で修正できます。';
    return;
  }
  if (!settings.modelUrl) {
    $('ai-result').textContent = '「その他」のAI設定で画像モデルのURLを登録してください。';
    return;
  }
  $('media-status').textContent = '';
  const media = $('media-preview').firstElementChild;
  const video = isVideo(item);
  item.analyzing = true;
  renderAnalysis();
  $('ai-result').textContent = '分析中…';
  try {
    if (video) media.pause();
    const frameSeconds = video ? media.currentTime : null;
    const width = video ? media.videoWidth : media.naturalWidth;
    const height = video ? media.videoHeight : media.naturalHeight;
    if (!width || !height || (video && (media.readyState < 2 || media.seeking))) {
      throw new Error('写真または動画フレームが表示されてから分析してください。');
    }
    const source = document.createElement('canvas');
    const scale = Math.min(1, 640 / Math.max(width, height));
    source.width = Math.max(1, Math.round(width * scale));
    source.height = Math.max(1, Math.round(height * scale));
    source.getContext('2d').drawImage(media, 0, 0, source.width, source.height);
    const url = modelRoot(settings.modelUrl);
    const model = await loadModel(url);
    const predictions = (await model.predict(source)).filter(p => Number.isFinite(p.probability))
      .sort((a, b) => b.probability - a.probability);
    const top = predictions[0];
    if (!top) throw new Error('モデルから判定を取得できませんでした。');
    if (draft !== item) return;
    const enough = top.probability >= 0.7;
    const label = enough ? top.className : UNKNOWN;
    const sourceName = video ? `動画の ${frameSeconds.toFixed(1)} 秒のフレーム` : '写真';
    item.analysis = {
      label, candidate: top.className, confidence: top.probability, modelUrl: url, frameSeconds,
      analyzedAt: new Date().toISOString(), predictions,
      reason: `${sourceName}で「${top.className}」が最上位${enough ? 'でした。' : 'でしたが、確信度が70%未満でした。'}`,
    };
    if (![...$('photo-label').options].some(o => o.value === label)) $('photo-label').add(new Option(label, label));
    if ($('photo-label').value === UNKNOWN) $('photo-label').value = label;
  } catch (error) {
    if (draft === item) $('media-status').textContent = error.message;
  } finally {
    item.analyzing = false;
    if (draft === item) renderAnalysis();
  }
}

async function saveObservation() {
  const item = draft;
  if (!item || item.saving || item.analyzing) return;
  const dateTime = $('captured-at');
  if (!dateTime.value || !dateTime.checkValidity()) {
    $('media-status').textContent = '撮影日時を入力してください。';
    return;
  }
  const seconds = $('observation-seconds');
  if (!seconds.reportValidity()) return;
  const label = $('photo-label').value;
  const observation = {
    id: item.id || `${Date.now()}-${Math.random().toString(36).slice(2)}`,
    date: dateTime.value.slice(0, 10),
    addedAt: item.addedAt || new Date().toISOString(),
    capturedAt: dateTime.value,
    observationSeconds: numOrNull(seconds.value),
    kind: isVideo(item) ? 'video' : 'image',
    blob: item.blob,
    label,
    category: $('media-category').value,
    analysis: item.analysis || null,
    feedback: { label, reason: $('correction-reason').value.trim(), note: $('observation-note').value.trim() },
  };
  item.saving = true;
  renderAnalysis();
  try {
    const database = await db.open();
    await new Promise((resolve, reject) => {
      const tx = database.transaction(['entries', 'photos'], 'readwrite');
      const entries = tx.objectStore('entries');
      const request = entries.get(observation.date);
      request.onsuccess = () => {
        entries.put({ ...blankEntry(observation.date), ...request.result, memoryRecorded: true });
      };
      tx.objectStore('photos').put(observation);
      tx.oncomplete = resolve;
      tx.onabort = () => reject(tx.error);
    });
    if (draft === item) {
      closeObservation();
      if (currentDate === item.date) await loadDay(observation.date);
      $('media-status').textContent = '観察を保存しました';
    }
  } catch {
    if (draft === item) $('media-status').textContent = '保存できませんでした。端末の空き容量を確認してください。';
  } finally {
    item.saving = false;
    if (draft === item) renderAnalysis();
  }
}

const mediaUrls = new WeakMap();

function clearMedia(container) {
  container.querySelectorAll('img, video').forEach(media => mediaUrls.get(media)?.());
}

function mediaElement(item, playable = false) {
  const video = isVideo(item);
  const media = node(video ? 'video' : 'img');
  const url = URL.createObjectURL(item.blob);
  const revoke = () => { URL.revokeObjectURL(url); mediaUrls.delete(media); };
  mediaUrls.set(media, revoke);
  if (video) {
    media.muted = !playable;
    media.controls = playable;
    media.playsInline = true;
    media.preload = playable ? 'metadata' : 'auto';
    if (!playable) media.addEventListener('loadeddata', revoke, { once: true });
  } else {
    media.alt = 'ぽんちゃんの写真';
    media.loading = 'lazy';
    media.addEventListener('load', revoke, { once: true });
  }
  media.addEventListener('error', revoke, { once: true });
  media.src = !playable && video ? url + '#t=0.001' : url;

  return media;
}

function goToDay(date) {
  showView('records');
  return loadDay(date);
}

function mediaCard(item, editable = false) {
  const card = node('div', '', 'photo diary-media');
  const button = node('button', '', 'media-tile');
  button.type = 'button';
  button.append(mediaElement(item), node('span', `${isVideo(item) ? '動画・' : ''}${observedLabel(item)}`));
  button.onclick = async () => {
    if (!editable) await goToDay(item.date);
    openObservation(item);
  };
  card.append(button);
  if (editable) {
    const remove = node('button', '×', 'del');
    remove.type = 'button';
    remove.setAttribute('aria-label', '観察を削除（もう一度押すと削除）');
    remove.onclick = async () => {
      if (!remove.dataset.armed) {
        remove.dataset.armed = '1';
        remove.textContent = '削除';
        return;
      }
      await db.del('photos', item.id);
      if (draft?.id === item.id) closeObservation();
      renderPhotos();
    };
    card.append(remove);
  }
  return card;
}

async function renderPhotos() {
  const request = ++photoRequest;
  const items = await db.photosOn(currentDate);
  if (request === photoRequest) {
    clearMedia($('photos'));
    $('photos').replaceChildren(...items.sort(byNewest).map(p => mediaCard(p, true)));
  }
}

async function diaryData() {
  const [days, items] = await Promise.all([db.all('entries'), db.all('photos')]);
  return { days: new Map(days.filter(hasDayData).map(d => [d.date, d])), memoryDates: days.filter(d => d.memoryRecorded || hasDayData(d)).map(d => d.date), items: items.sort(byNewest) };
}

function daySummary(day) {
  if (!day) return '';
  return [
    labelOf(DIARY_MOOD, day.diaryMood) || labelOf(MOOD, day.mood),
    day.health == null ? '' : day.health === 1 ? labelOf(HEALTH, day.health) : `体調 ${labelOf(HEALTH, day.health)}`,
  ].filter(Boolean).join('　');
}

function dayCard(date, day, items) {
  const card = node('article', '', 'card diary-day');
  const link = node('button', longDate(date), 'date-link');
  link.type = 'button';
  link.onclick = () => goToDay(date);
  const summary = daySummary(day);
  card.append(link);
  if (summary) card.append(node('p', summary, 'hint'));
  if (day?.memo) card.append(node('p', day.memo, 'diary-note'));
  if (items.length) {
    const grid = node('div', '', 'photos');
    grid.append(...items.map(item => mediaCard(item)));
    card.append(grid);
  }
  return card;
}

async function renderHome() {
  const { days, items } = await diaryData();
  const today = todayStr();
  const newestPhoto = items.find(p => !isVideo(p)) || items[0];
  const initial = node('div', '', 'home-empty');
  const icon = node('img');
  icon.src = 'assets/diary/rest.png';
  icon.alt = '';
  initial.append(icon, node('p', 'ぽんちゃんの写真を残そう'));
  clearMedia($('home-photo'));
  $('home-photo').replaceChildren(newestPhoto ? mediaElement(newestPhoto, isVideo(newestPhoto)) : initial);
  const todayDay = days.get(today);
  const todayItems = items.filter(p => p.date === today);
  const summary = $('today-summary');
  summary.replaceChildren();
  const evaluation = daySummary(todayDay);
  if (evaluation) summary.append(node('p', evaluation));
  if (todayDay?.memo) summary.append(node('p', todayDay.memo, 'diary-note'));
  if (todayItems.length) summary.append(node('p', `写真・動画 ${todayItems.length}件`, 'hint'));
  if (!summary.childNodes.length) summary.append(node('p', todayDay ? '今日の観察を記録しました。' : '今日はまだ記録がありません。', 'hint'));
  const latest = [...days.keys(), ...items.map(p => p.date)].sort().at(-1);
  clearMedia($('latest-record'));
  $('latest-record').replaceChildren(latest
    ? dayCard(latest, days.get(latest), items.filter(p => p.date === latest).slice(0, 3))
    : node('p', 'ここに日記や写真が並びます。', 'hint'));
}

function albumCategory(item, day) {
  if (item.category && item.category !== 'auto') return item.category;
  const label = observedLabel(item);
  if (['フロップ', '伸び寝', '香箱座り', '休息', 'リラックス'].includes(label)) return 'rest';
  if (['ビンキー', '走り回る', '探検', 'うれしい', '喜びジャンプ'].includes(label)) return 'happy';
  return healthConcern(day) ? 'health' : 'all';
}

function renderCalendar(dates, days) {
  const [year, number] = month.split('-').map(Number);
  $('month-title').textContent = `${year}年${number}月`;
  const calendar = $('calendar');
  calendar.className = 'calendar-grid';
  calendar.replaceChildren(...[...'日月火水木金土'].map(d => node('span', d)));
  for (let i = 0; i < new Date(year, number - 1, 1).getDay(); i++) calendar.append(node('span'));
  for (let n = 1; n <= new Date(year, number, 0).getDate(); n++) {
    const date = `${month}-${pad(n)}`;
    const b = node('button', String(n));
    b.type = 'button';
    b.setAttribute('aria-pressed', selectedCalendarDay === date);
    const summary = daySummary(days.get(date));
    if (dates.has(date)) {
      b.dataset.record = healthConcern(days.get(date)) ? 'health' : 'yes';
      b.setAttribute('aria-label', `${longDate(date)} 記録あり ${summary}`);
    } else b.setAttribute('aria-label', longDate(date));
    b.onclick = () => { selectedCalendarDay = date; renderAlbum(date); };
    calendar.append(b);
  }
}

async function renderAlbum(focusDate) {
  const request = ++albumRequest;
  const filter = $('album-filter').value;
  const { days, items } = await diaryData();
  if (request !== albumRequest) return;
  const allDates = new Set([...days.keys(), ...items.map(p => p.date)]);
  const calendarMode = filter === 'calendar';
  const monthMode = filter === 'month' || calendarMode;
  $('album-month').hidden = !monthMode;
  $('calendar').hidden = !calendarMode;
  if (calendarMode) renderCalendar(allDates, days);
  if (monthMode && !calendarMode) $('month-title').textContent = month.replace('-', '年') + '月';
  const groups = new Map();
  for (const item of items) {
    if (!groups.has(item.date)) groups.set(item.date, []);
    groups.get(item.date).push(item);
  }
  const cards = [];
  for (const date of [...allDates].sort().reverse()) {
    if (monthMode && !date.startsWith(month)) continue;
    if (calendarMode && date !== selectedCalendarDay) continue;
    const day = days.get(date);
    const photos = (groups.get(date) || []).filter(p => ['all', 'month', 'calendar'].includes(filter) || albumCategory(p, day) === filter);
    const includeDay = ['all', 'month', 'calendar'].includes(filter) ||
      (filter === 'health' && healthConcern(day)) || (filter === 'happy' && day?.diaryMood >= 4) ||
      (filter === 'rest' && ['flop', 'stretch', 'loaf'].includes(day?.sleep));
    if (photos.length || includeDay) cards.push(dayCard(date, includeDay ? day : null, photos));
  }
  clearMedia($('album-content'));
  $('album-content').replaceChildren(...(cards.length ? cards : [node('p', 'この表示にはまだ記録がありません。', 'empty')]));
  if (focusDate) $('calendar').querySelector('[aria-pressed="true"]')?.focus();
}

function changeMonth(direction) {
  const [year, number] = month.split('-').map(Number);
  month = toDateStr(new Date(year, number - 1 + direction, 1)).slice(0, 7);
  selectedCalendarDay = `${month}-01`;
  renderAlbum();
}

async function showChartDay(date) {
  const request = ++chartDayRequest;
  const [day, items] = await Promise.all([db.get('entries', date), db.photosOn(date)]);
  if (request !== chartDayRequest || $('view-charts').hidden) return;
  const panel = $('chart-day');
  clearMedia(panel);
  panel.replaceChildren(dayCard(date, day, items));
  panel.hidden = false;
  panel.scrollIntoView({ block: 'nearest' });
}

function drawDiaryTrend(key, days, title, options, unit = '') {
  const labels = options && new Map(options.map(o => [o.id, o.label]));
  drawChart($('chart-' + key), days, {
    aria: title, empty: 'まだ記録がありません。', labels,
    extent: d => [d[key]],
    tip: d => {
      const value = d[key];
      if (value == null) return '記録なし';
      return labels?.get(value) ?? `${value}${unit}`;
    },
    draw(svg, { y, xc }) {
      let previous = null;
      days.forEach((d, i) => {
        const value = d[key];
        if (value == null) { previous = null; return; }
        const point = [xc(i), y(value)];
        if (previous && !(options && value === 0)) {
          svg.append(svgEl('line', { class: 'trend-line', x1: previous[0], y1: previous[1], x2: point[0], y2: point[1] }));
        }
        svg.append(svgEl('circle', { class: 'trend-dot', cx: point[0], cy: point[1], r: 4 }));
        previous = options && value === 0 ? null : point;
      });
    },
  });
}

function comparisonTable(id, headings, rows) {
  const target = $(id);
  if (!rows.length) {
    target.replaceChildren(node('p', '組み合わせられる記録がありません。', 'hint'));
    return;
  }
  const table = node('table', '', 'research-table');
  const header = table.createTHead().insertRow();
  header.append(...headings.map(heading => {
    const cell = node('th', heading);
    cell.scope = 'col';
    return cell;
  }));
  const body = table.createTBody();
  rows.forEach(row => {
    const tr = body.insertRow();
    row.forEach(value => { tr.insertCell().textContent = value; });
  });
  target.replaceChildren(table);
}

function renderResearch(days, entries) {
  const activity = [];
  const poses = new Map();
  for (const day of days) {
    const entry = entries.get(day.date);
    if (!entry) continue;
    if (entry.exercise != null && entry.dailyObservation > 0 && day.signs != null) {
      activity.push([shortDate(day.date), entry.exercise, day.signs, (60 * day.signs / entry.dailyObservation).toFixed(1)]);
    }
    if (entry.sleep && day.avg != null) {
      if (!poses.has(entry.sleep)) poses.set(entry.sleep, []);
      poses.get(entry.sleep).push(day.avg);
    }
  }
  comparisonTable('exercise-comparison', ['日付', 'へやんぽ分', 'ご機嫌サイン回数', '観察1時間あたり'], activity);
  comparisonTable('pose-comparison', ['寝姿', '日数', '平均室温 °C'], [...poses].map(([pose, temperatures]) => [
    labelOf(SLEEP, pose), temperatures.length, (temperatures.reduce((a, b) => a + b, 0) / temperatures.length).toFixed(1),
  ]));
}

async function renderExtras() {
  const { days, items, memoryDates } = await diaryData();
  $('points').textContent = `${new Set([...memoryDates, ...items.map(p => p.date)]).size.toLocaleString('ja-JP')} pt`;
  const labels = new Set(items.map(observedLabel));
  const values = [...days.values()];
  const found = BEHAVIORS.filter(b => labels.has(b.label) ||
    values.some(d => (d.signs?.[b.id] || 0) > 0 || d.sleep === b.id));
  $('guide-count').textContent = `${found.length} / ${BEHAVIORS.length}`;
  const icons = { relax: 'rest', happy: 'happy', curious: 'curious', appetite: 'appetite', alert: 'room', marking: 'room' };
  $('guide-tiles').replaceChildren(...BEHAVIORS.map(b => {
    const discovered = found.includes(b);
    const tile = node('div', '', 'guide-tile');
    tile.dataset.found = discovered;
    const icon = node('img');
    icon.src = `assets/diary/${icons[b.group]}.png`;
    icon.alt = '';
    tile.append(icon, node('span', b.label), node('small', discovered ? '観察済み' : '未観察'));
    return tile;
  }));
}

async function exportObservations() {
  const items = (await db.all('photos')).sort(byNewest);
  const headers = ['記録ID', '日付', '撮影日時', '追加日時', '種類', '観察秒数', 'AI元判定', 'AI最上位候補', 'AI確信度',
    'AI判定理由', 'モデルURL', '動画フレーム秒', 'AI分析日時', '飼い主の確認・修正', '修正理由', '補足', '分類'];
  const rows = items.map(p => [
    p.id, p.date, p.capturedAt, p.addedAt, isVideo(p) ? '動画' : '写真', p.observationSeconds,
    p.analysis?.label, p.analysis?.candidate, p.analysis?.confidence, p.analysis?.reason, p.analysis?.modelUrl,
    p.analysis?.frameSeconds, p.analysis?.analyzedAt, observedLabel(p), p.feedback?.reason, p.feedback?.note, p.category,
  ]);
  download(`pon-observations-${todayStr()}.csv`,
    '\uFEFF' + [headers, ...rows].map(row => row.map(csvCell).join(',')).join('\n'), 'text/csv');
}

function bindDiary() {
  document.querySelectorAll('[data-go]').forEach(b => {
    b.onclick = async () => {
      if (b.dataset.go !== 'records') { showView(b.dataset.go); return; }
      const picker = b.dataset.focus === 'photo-input';
      if (picker && currentDate === todayStr()) {
        showView('records');
        $('photo-input').click();
        return;
      }
      await goToDay(todayStr());
      if (picker) $('photo-input').closest('label').scrollIntoView({ block: 'center' });
      else $('memo').focus();
    };
  });
  for (const id of ['photo-input', 'camera-input', 'video-input']) {
    $(id).onchange = async event => {
      const file = event.target.files[0];
      event.target.value = '';
      if (!file) return;
      const date = currentDate;
      const video = file.type.startsWith('video/') || /\.(mp4|mov|webm|m4v)$/i.test(file.name);
      const addedAt = new Date().toISOString();
      const item = { date, blob: file, kind: video ? 'video' : 'image', addedAt };
      openObservation(item);
    };
  }
  $('analyze-photo').onclick = analyzeObservation;
  $('save-photo').onclick = saveObservation;
  $('cancel-photo').onclick = closeObservation;
  $('media-category').replaceChildren(new Option('自動分類', 'auto'),
    ...ALBUMS.slice(0, 4).map(([value, label]) => new Option(label, value)));
  $('album-filter').replaceChildren(...ALBUMS.map(([value, label]) => new Option(label, value)));
  $('album-filter').onchange = () => renderAlbum();
  $('previous-month').onclick = () => changeMonth(-1);
  $('following-month').onclick = () => changeMonth(1);
  $('export-observations').onclick = exportObservations;
  $('model-url').onchange = e => {
    try {
      settings.modelUrl = e.target.value.trim() ? modelRoot(e.target.value.trim()) : '';
      e.target.value = settings.modelUrl;
      saveSettings();
      $('model-status').textContent = settings.modelUrl ? 'モデルURLを保存しました。' : 'モデルの設定を解除しました。';
    } catch (error) {
      $('model-status').textContent = error.message;
    }
  };
}

init();
