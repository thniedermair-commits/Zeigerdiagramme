/* NeuroLab – Dashboard (reines JavaScript, keine externen Bibliotheken) */
'use strict';
const $ = (s) => document.querySelector(s);
const PAL = ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23', '#9887ef', '#eb6263'];
const SURFACE = [25, 25, 25];
const POS = [51, 140, 237], NEG = [235, 98, 99], MID = [56, 56, 56];
const SEQ_LO = [25, 25, 25], SEQ_HI = [204, 227, 253];
const COL = { train: '#338ced', val: '#e76624', text: '#efefef', text2: '#9c9c9c', grid: '#2a2a2a' };

const PRESETS = {
  spiral:  { model: 'mlp', hidden: '32,32,16', activation: 'tanh', epochs: 200, batch_size: 32, lr: 0.01, weight_decay: 0, classes: 3, noise: 0.1, samples: 1200, dropout: 0, batchnorm: false },
  moons:   { model: 'mlp', hidden: '16,16', activation: 'relu', epochs: 60, batch_size: 32, lr: 0.01, weight_decay: 0, noise: 0.3, samples: 1200, dropout: 0, batchnorm: false },
  circles: { model: 'mlp', hidden: '8,8', activation: 'tanh', epochs: 60, batch_size: 32, lr: 0.02, weight_decay: 0, noise: 0.2, samples: 1200, dropout: 0, batchnorm: false },
  xor:     { model: 'mlp', hidden: '8,8', activation: 'tanh', epochs: 80, batch_size: 32, lr: 0.02, weight_decay: 0, noise: 0.2, samples: 1200, dropout: 0, batchnorm: false },
  blobs:   { model: 'mlp', hidden: '8', activation: 'relu', epochs: 40, batch_size: 32, lr: 0.01, weight_decay: 0, classes: 3, noise: 0.3, samples: 1200, dropout: 0, batchnorm: false },
  mnist:   { model: 'cnn', width: 32, blocks: 1, hidden: '256,128', activation: 'relu', epochs: 6, batch_size: 256, lr: 0.003, weight_decay: 0.05, dropout: 0.1, augment: true, label_smoothing: 0.05 },
  fashion: { model: 'cnn', width: 32, blocks: 1, hidden: '256,128', activation: 'relu', epochs: 12, batch_size: 256, lr: 0.003, weight_decay: 0.05, dropout: 0.2, augment: true, label_smoothing: 0.05 },
  cifar10: { model: 'cnn', width: 32, blocks: 2, hidden: '512,256', activation: 'relu', epochs: 20, batch_size: 256, lr: 0.003, weight_decay: 0.05, dropout: 0.2, augment: true, label_smoothing: 0.1 },
};
const BASE = { optimizer: 'adamw', scheduler: 'onecycle', label_smoothing: 0, augment: false, amp: false, seed: 0, width: 32, blocks: 1 };
const TOY = new Set(['spiral', 'moons', 'circles', 'xor', 'blobs']);
const FIELDS = ['dataset', 'classes', 'noise', 'samples', 'model', 'hidden', 'width', 'blocks', 'activation', 'dropout', 'batchnorm',
  'optimizer', 'lr', 'epochs', 'batch_size', 'scheduler', 'weight_decay', 'label_smoothing', 'augment', 'amp', 'seed'];

let info = null, st = null, viz = null, vizVersion = -1, live = null, liveFmaps = null;

/* ---------------- Hilfsfunktionen ---------------- */
function mix(a, b, t) { return [0, 1, 2].map(i => Math.round(a[i] + (b[i] - a[i]) * t)); }
function rgb(c, a = 1) { return a === 1 ? `rgb(${c[0]},${c[1]},${c[2]})` : `rgba(${c[0]},${c[1]},${c[2]},${a})`; }
function hex2rgb(h) { const n = parseInt(h.slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255]; }
function div(v) { v = Math.max(-1, Math.min(1, v)); return v >= 0 ? mix(MID, POS, v) : mix(MID, NEG, -v); }
function seq(t) { return mix(SEQ_LO, SEQ_HI, Math.max(0, Math.min(1, t))); }
function b64(s) { const b = atob(s), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; }
function fmtNum(n) { return n >= 1e6 ? (n / 1e6).toFixed(2) + ' Mio.' : n >= 1e3 ? (n / 1e3).toFixed(1) + ' Tsd.' : String(n); }
function pct(v, d = 1) { return v == null ? '–' : (v * 100).toFixed(d).replace('.', ',') + ' %'; }
function fmtTime(s) { s = Math.round(s); return s < 60 ? s + ' s' : Math.floor(s / 60) + ' min ' + String(s % 60).padStart(2, '0') + ' s'; }
function de(v, d) { return Number(v).toFixed(d).replace('.', ','); }
function setup(cv, h) {
  const dpr = window.devicePixelRatio || 1, w = cv.clientWidth || 300;
  h = h ?? w;
  cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); cv.style.height = h + 'px';
  const ctx = cv.getContext('2d'); ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return [ctx, w, h];
}
const tip = $('#tip');
function showTip(e, html) { tip.innerHTML = html; tip.hidden = false;
  const x = Math.min(e.clientX + 14, innerWidth - tip.offsetWidth - 8), y = Math.min(e.clientY + 14, innerHeight - tip.offsetHeight - 8);
  tip.style.left = x + 'px'; tip.style.top = y + 'px'; }
function hideTip() { tip.hidden = true; }
async function api(path, body) {
  const r = await fetch(path, body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json(); if (j.error) throw new Error(j.error); return j;
}
function message(text, kind) { const m = $('#msg'); m.hidden = !text; m.textContent = text || ''; m.className = 'msg ' + (kind || ''); }
function legend(el, items) { el.innerHTML = items.map(([n, c, cls]) => `<span><i class="${cls || ''}" style="background:${c};border-color:${c}"></i>${n}</span>`).join(''); }
/* Graustufen-/Farbbild aus uint8-Daten auf ein Canvas malen */
function paint(cv, data, off, c, h, w, mode) {
  cv.width = w; cv.height = h;
  const ctx = cv.getContext('2d'), img = ctx.createImageData(w, h), hw = h * w;
  for (let p = 0; p < hw; p++) {
    let col;
    if (mode === 'rgb') col = [data[off + p], data[off + hw + p], data[off + 2 * hw + p]];
    else if (mode === 'sym') col = div((data[off + p] - 127.5) / 127.5);
    else if (mode === 'seq') col = seq(data[off + p] / 255);
    else col = [data[off + p], data[off + p], data[off + p]];
    img.data.set([col[0], col[1], col[2], 255], p * 4);
  }
  ctx.putImageData(img, 0, 0);
}

/* ---------------- Formular ---------------- */
function readCfg() {
  const c = {};
  for (const f of FIELDS) { const el = $('#' + f); c[f] = el.type === 'checkbox' ? el.checked : el.value; }
  for (const k of ['classes', 'samples', 'width', 'blocks', 'epochs', 'batch_size', 'seed']) c[k] = parseInt(c[k], 10) || 0;
  for (const k of ['noise', 'dropout', 'lr', 'weight_decay', 'label_smoothing']) c[k] = parseFloat(c[k]) || 0;
  if (!TOY.has(c.dataset) && c.model !== 'cnn') c.model = 'mlp';
  if (TOY.has(c.dataset)) c.model = 'mlp';
  return c;
}
function writeCfg(c) {
  for (const [k, v] of Object.entries(c)) { const el = $('#' + k); if (!el) continue; if (el.type === 'checkbox') el.checked = !!v; else el.value = v; }
  syncUI();
}
function applyPreset() { const ds = $('#dataset').value; writeCfg({ ...BASE, ...PRESETS[ds], dataset: ds }); }
function syncUI() {
  const ds = $('#dataset').value, toy = TOY.has(ds), cnn = !toy && $('#model').value === 'cnn';
  document.body.classList.toggle('is-toy', toy); document.body.classList.toggle('is-img', !toy);
  document.body.classList.toggle('is-cnn', cnn);
  document.body.classList.toggle('no-classes', !['spiral', 'blobs'].includes(ds));
  for (const k of ['classes', 'noise', 'dropout', 'label_smoothing']) { const o = $('#' + k + 'Out'); if (o) o.textContent = $('#' + k).value; }
}
function syncVizBody() {
  // Ansicht richtet sich nach dem tatsächlich trainierten Modell (nicht nach dem Formular)
  if (!viz) return syncUI();
  document.body.classList.toggle('is-toy', viz.kind === 'toy'); document.body.classList.toggle('is-img', viz.kind !== 'toy');
  document.body.classList.toggle('is-cnn', viz.model === 'cnn');
  const ds = st?.cfg?.dataset;
  document.body.classList.toggle('no-draw', !(ds === 'mnist' || ds === 'fashion'));
}
$('#dataset').addEventListener('change', () => { applyPreset(); if (!viz) syncUI(); });
$('#model').addEventListener('change', syncUI);
for (const k of ['classes', 'noise', 'dropout', 'label_smoothing']) $('#' + k).addEventListener('input', syncUI);
$('#btnPreset').addEventListener('click', applyPreset);

/* ---------------- Steuerung ---------------- */
$('#btnStart').onclick = () => start(readCfg());
$('#btnStop').onclick = () => api('/api/stop', {});
$('#btnPause').onclick = async () => { const r = await api('/api/pause', {}); $('#btnPause').textContent = r.paused ? '▶ Weiter' : '⏸ Pause'; };
$('#btnSave').onclick = async () => {
  try { const r = await api('/api/save', {}); message('Gespeichert: checkpoints/' + r.file, 'info'); await loadInfo(); $('#ckpts').value = r.file; }
  catch (e) { message(e.message); }
};
$('#btnLoad').onclick = () => { const f = $('#ckpts').value; if (f) start({ checkpoint: f, epochs: 0 }); };
$('#btnResume').onclick = () => { const f = $('#ckpts').value; if (f) start({ ...readCfg(), checkpoint: f }); };
async function start(cfg) {
  try { message(''); live = liveFmaps = null; clearPad(false); await api('/api/start', cfg); vizVersion = -1; if (st) { st.status = 'loading'; st.epoch_hist = []; renderStatus(); } }
  catch (e) { message(e.message); }
}
async function loadInfo() {
  info = await api('/api/info');
  $('#device').textContent = '⚡ ' + info.device;
  document.body.classList.toggle('no-gpu', info.device_type === 'cpu');
  const sel = $('#ckpts'), cur = sel.value;
  sel.innerHTML = info.checkpoints.length ? info.checkpoints.map(f => `<option>${f}</option>`).join('') : '<option value="">– keine –</option>';
  if (info.checkpoints.includes(cur)) sel.value = cur;
}

/* ---------------- Abfrage-Schleife ---------------- */
async function poll() {
  try {
    const s = await api('/api/state?viz=' + vizVersion);
    st = s;
    if (s.viz) { viz = s.viz; vizVersion = s.viz_version; syncVizBody(); renderViz(); }
    renderStatus();
    renderCharts();
  } catch (e) { $('#status').textContent = 'Server nicht erreichbar'; }
  setTimeout(poll, st && st.status === 'training' ? 400 : 1000);
}

const STATUS = { idle: 'bereit', loading: 'lädt …', training: 'trainiert', done: 'fertig', stopped: 'gestoppt', error: 'Fehler' };
function renderStatus() {
  const s = st, running = s.status === 'training' || s.status === 'loading';
  const pill = $('#status'); pill.textContent = s.paused ? 'pausiert' : STATUS[s.status] || s.status; pill.className = 'pill ' + s.status;
  $('#btnStart').disabled = running; $('#btnPause').disabled = s.status !== 'training'; $('#btnStop').disabled = !running;
  $('#btnSave').disabled = !viz || s.status === 'loading'; $('#btnLoad').disabled = $('#btnResume').disabled = running;
  if (!s.paused) $('#btnPause').textContent = '⏸ Pause';
  const frac = s.total_steps ? s.step / s.total_steps : (s.status === 'done' ? 1 : 0);
  $('#bar').style.width = (frac * 100).toFixed(1) + '%';
  $('#eta').textContent = s.status === 'training' && frac > 0.01 ? 'noch ca. ' + fmtTime(s.elapsed / frac - s.elapsed) : '';
  if (s.status === 'error') message('Fehler: ' + s.message);
  else if (s.status === 'loading' && s.message) message(s.message, 'info');
  else if ($('#msg').classList.contains('info') && $('#msg').textContent.startsWith('Lade')) message('');
  const last = s.epoch_hist[s.epoch_hist.length - 1];
  $('#kEpoch').textContent = s.epochs ? `${s.epoch} / ${s.epochs}` : '–';
  $('#kAcc').textContent = last ? pct(last.val_acc, 2) : '–';
  $('#kLoss').textContent = last ? de(last.val_loss, 4) : '–';
  $('#kParams').textContent = s.params ? fmtNum(s.params) : '–';
  $('#kSpeed').textContent = s.status === 'training' && s.samples_per_sec ? fmtNum(Math.round(s.samples_per_sec)) + '/s' : '–';
  $('#kTime').textContent = s.elapsed ? fmtTime(s.elapsed) : '–';
  if (s.status === 'done' || s.status === 'stopped') { if (!renderStatus.saidDone) loadInfo(); renderStatus.saidDone = true; } else renderStatus.saidDone = false;
}

/* ---------------- Linien-Diagramme mit Fadenkreuz ---------------- */
function lineChart(cv, cfg, hover) {
  cv._cfg = cfg;
  const [ctx, W, H] = setup(cv, 220);
  const L = 46, R = 12, T = 10, B = 26, pw = W - L - R, ph = H - T - B;
  const xs = cfg.series.flatMap(s => s.x), ys = cfg.series.flatMap(s => s.y);
  ctx.clearRect(0, 0, W, H);
  if (!xs.length) { ctx.fillStyle = COL.text2; ctx.font = '12px sans-serif'; ctx.fillText('Noch keine Daten – starte ein Training.', L, H / 2); return; }
  const xMax = Math.max(cfg.xMax || 1, ...xs), xMin = 0;
  let yMin = cfg.yMin ?? 0, yMax = cfg.yMax ?? (Math.max(...ys) * 1.05 || 1);
  const X = v => L + (v - xMin) / (xMax - xMin || 1) * pw, Y = v => T + ph - (v - yMin) / (yMax - yMin || 1) * ph;
  ctx.font = '11px -apple-system, sans-serif'; ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
  for (let i = 0; i <= 4; i++) {
    const v = yMin + (yMax - yMin) * i / 4, y = Y(v);
    ctx.strokeStyle = COL.grid; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(L, y); ctx.lineTo(W - R, y); ctx.stroke();
    ctx.fillStyle = COL.text2; ctx.fillText(cfg.fmt(v), L - 6, y);
  }
  ctx.textAlign = 'center'; ctx.textBaseline = 'top';
  const ep = cfg.epochSteps;
  if (ep && cfg.epochs) {
    const every = Math.max(1, Math.ceil(cfg.epochs / 8));
    for (let e = 0; e <= cfg.epochs; e += every) if (X(e * ep) < W - R - 50) ctx.fillText(String(e), X(e * ep), T + ph + 7);
    ctx.textAlign = 'right'; ctx.fillText('Epoche', W - R, T + ph + 7);
  }
  for (const s of cfg.series) {
    ctx.strokeStyle = s.color; ctx.fillStyle = s.color; ctx.lineWidth = 2; ctx.lineJoin = 'round';
    if (s.dots && s.x.length > 40) {
      ctx.lineWidth = 2; ctx.beginPath(); s.x.forEach((x, i) => (i ? ctx.lineTo(X(x), Y(s.y[i])) : ctx.moveTo(X(x), Y(s.y[i])))); ctx.stroke();
    } else if (s.dots) {
      if (s.x.length > 1) { ctx.beginPath(); s.x.forEach((x, i) => (i ? ctx.lineTo(X(x), Y(s.y[i])) : ctx.moveTo(X(x), Y(s.y[i])))); ctx.stroke(); }
      s.x.forEach((x, i) => { ctx.beginPath(); ctx.arc(X(x), Y(s.y[i]), 4, 0, 7); ctx.fill(); ctx.strokeStyle = '#191919'; ctx.lineWidth = 2; ctx.stroke(); ctx.strokeStyle = s.color; ctx.lineWidth = 2; });
    } else {
      ctx.beginPath(); s.x.forEach((x, i) => (i ? ctx.lineTo(X(x), Y(s.y[i])) : ctx.moveTo(X(x), Y(s.y[i])))); ctx.stroke();
    }
  }
  cv._map = { X, L, pw, xMin, xMax, Y };
  if (hover != null) {
    const hx = xMin + (hover - L) / pw * (xMax - xMin);
    ctx.strokeStyle = '#555'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(hover, T); ctx.lineTo(hover, T + ph); ctx.stroke();
    const rows = [];
    for (const s of cfg.series) {
      if (!s.x.length) continue;
      let bi = 0; s.x.forEach((x, i) => { if (Math.abs(x - hx) < Math.abs(s.x[bi] - hx)) bi = i; });
      if (s.dots && Math.abs(X(s.x[bi]) - hover) > 30) continue;
      ctx.beginPath(); ctx.arc(X(s.x[bi]), Y(s.y[bi]), 4.5, 0, 7); ctx.fillStyle = s.color; ctx.fill(); ctx.strokeStyle = '#191919'; ctx.lineWidth = 2; ctx.stroke();
      rows.push(`<i style="display:inline-block;width:8px;height:8px;border-radius:2px;background:${s.color};margin-right:5px"></i>${s.name}: <b>${cfg.fmt(s.y[bi], true)}</b>`);
    }
    const epoch = ep ? de(hx / ep, 1) : '';
    cv._tip = `<div class="muted">Epoche ${epoch}</div>` + rows.join('<br>');
  }
}
for (const id of ['lossChart', 'accChart']) {
  const cv = $('#' + id);
  cv.addEventListener('mousemove', e => {
    if (!cv._cfg || !cv._map) return;
    const r = cv.getBoundingClientRect(), x = e.clientX - r.left;
    if (x < cv._map.L || x > cv._map.L + cv._map.pw) { lineChart(cv, cv._cfg); hideTip(); return; }
    cv._hover = x; lineChart(cv, cv._cfg, x); if (cv._tip) showTip(e, cv._tip);
  });
  cv.addEventListener('mouseleave', () => { cv._hover = null; hideTip(); if (cv._cfg) lineChart(cv, cv._cfg); });
}
function renderCharts() {
  const s = st; if (!s) return;
  const spe = s.epochs ? s.total_steps / s.epochs : 0;
  const h = s.history, eh = s.epoch_hist;
  const ex = eh.map(e => e.epoch * spe);
  const lossMax = h.loss.length ? Math.max(...h.loss.slice(Math.floor(h.loss.length * 0.03)), ...eh.map(e => e.val_loss)) * 1.08 : 1;
  const base = { xMax: s.total_steps, epochSteps: spe, epochs: s.epochs };
  lineChart($('#lossChart'), { ...base, yMax: lossMax, fmt: (v, t) => de(v, t ? 4 : 2),
    series: [{ name: 'Training', color: COL.train, x: h.step, y: h.loss.map(v => Math.min(v, lossMax)) },
             { name: 'Test', color: COL.val, x: ex, y: eh.map(e => e.val_loss), dots: true }] }, $('#lossChart')._hover);
  lineChart($('#accChart'), { ...base, yMin: 0, yMax: 1, fmt: (v, t) => pct(v, t ? 2 : 0),
    series: [{ name: 'Training', color: COL.train, x: h.step, y: h.acc },
             { name: 'Test', color: COL.val, x: ex, y: eh.map(e => e.val_acc), dots: true }] }, $('#accChart')._hover);
}
legend($('#lossLegend'), [['Training', COL.train, 'dash'], ['Test (je Epoche)', COL.val]]);
legend($('#accLegend'), [['Training', COL.train, 'dash'], ['Test (je Epoche)', COL.val]]);

/* ---------------- Visualisierungen ---------------- */
function renderViz() {
  drawNet();
  if (viz.kind === 'toy') { drawBoundary(); drawNeuronMaps(); }
  else { drawGallery(); drawFilters(); drawFmaps(); renderDrawProbs(); }
  drawConfusion(); drawLayers();
}

/* Netz-Graph */
const netCv = $('#net');
let netHit = [];
function drawNet() {
  if (!viz) return;
  netHit = [];
  if (viz.model === 'cnn') return drawCnn();
  const g = viz.graph, layers = g.layers, n = layers.length;
  const [ctx, W, H] = setup(netCv, 340);
  ctx.clearRect(0, 0, W, H);
  const padL = 70, padR = 110, xs = layers.map((_, i) => padL + i * (W - padL - padR) / (n - 1));
  const maxShown = Math.max(...layers.map(l => l.shown), 2);
  const gap = Math.min(24, (H - 50) / maxShown), rad = Math.max(4, Math.min(9, gap * 0.36));
  const pos = layers.map((l, li) => Array.from({ length: l.shown }, (_, j) => [xs[li], H / 2 - 8 + (j - (l.shown - 1) / 2) * gap]));
  const inputBlock = viz.kind === 'image';
  // Kanten
  g.edges.forEach((m, li) => {
    let mx = 1e-6; m.forEach(r => r.forEach(v => { mx = Math.max(mx, Math.abs(v)); }));
    m.forEach((row, o) => row.forEach((v, i) => {
      const t = Math.abs(v) / mx; if (t < 0.04) return;
      const [x1, y1] = pos[li][i], [x2, y2] = pos[li + 1][o];
      ctx.strokeStyle = rgb(v > 0 ? POS : NEG, 0.15 + 0.7 * t); ctx.lineWidth = 0.4 + 2.6 * t;
      ctx.beginPath(); ctx.moveTo(x1 + rad, y1); ctx.lineTo(x2 - rad, y2); ctx.stroke();
    }));
  });
  if (inputBlock) {
    const bx = xs[0], bh = Math.min(H - 60, 180), c = viz.layers[0]?.shape;
    ctx.fillStyle = '#222326'; ctx.strokeStyle = '#3a3b40'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.roundRect(bx - 26, H / 2 - 8 - bh / 2, 52, bh, 8); ctx.fill(); ctx.stroke();
    ctx.fillStyle = COL.text2; ctx.font = '11px -apple-system, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText(layers[0].size, bx, H / 2 - 12); ctx.fillText('Pixel', bx, H / 2 + 4);
    pos[1].forEach(([x2, y2]) => { ctx.strokeStyle = 'rgba(160,160,160,.12)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(bx + 26, H / 2 - 8); ctx.lineTo(x2 - rad, y2); ctx.stroke(); });
  }
  // Neuronen
  const liveActs = live?.acts, probs = live?.probs;
  layers.forEach((l, li) => {
    let acts = null;
    if (li > 0 && li < n - 1) acts = liveActs ? liveActs[li - 1] : l.act;
    const mx = acts ? Math.max(1e-6, ...acts.map(Math.abs)) : 1;
    pos[li].forEach(([x, y], j) => {
      let fill = [60, 60, 64], val = null, label;
      if (acts) { val = acts[j]; fill = div(val / mx); }
      if (li === n - 1 && probs) { val = probs[j]; fill = seq(0.15 + 0.85 * val); }
      ctx.beginPath(); ctx.arc(x, y, rad, 0, 7); ctx.fillStyle = rgb(fill); ctx.fill();
      ctx.lineWidth = 2; ctx.strokeStyle = '#191919'; ctx.stroke();
      if (li === 0) label = viz.kind === 'toy' ? ['x₁', 'x₂'][j] : '';
      if (li === n - 1) label = viz.classes[j] + (probs ? '  ' + pct(probs[j], 0) : '');
      if (label) {
        ctx.fillStyle = li === n - 1 && probs && probs[j] === Math.max(...probs) ? COL.text : COL.text2;
        ctx.font = '11px -apple-system, sans-serif'; ctx.textBaseline = 'middle';
        ctx.textAlign = li === 0 ? 'right' : 'left'; ctx.fillText(label, li === 0 ? x - rad - 6 : x + rad + 6, y);
      }
      netHit.push({ x, y, r: rad + 3, li, j, val, n });
    });
    ctx.fillStyle = COL.text2; ctx.font = '11px -apple-system, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
    const name = li === 0 ? 'Eingabe' : li === n - 1 ? 'Ausgabe' : `Schicht ${li}`;
    ctx.fillText(name, xs[li], H - 18);
    ctx.fillText(l.size > l.shown && !(li === 0 && inputBlock) ? `${l.shown} von ${l.size}` : `${l.size}`, xs[li], H - 4);
  });
  $('#netNote').textContent = live ? 'Live-Eingabe' : 'Mittelwert über 16 Testbeispiele';
}
function drawCnn() {
  const [ctx, W, H] = setup(netCv, 260);
  ctx.clearRect(0, 0, W, H);
  const b = viz.graph.blocks, n = b.length, step = (W - 40) / n;
  b.forEach((blk, i) => {
    const s = blk.shape, x = 20 + i * step + step / 2;
    const hw = s.length === 3 ? s[1] : 1, ch = s[0];
    const h = s.length === 3 ? 30 + 110 * Math.sqrt(hw / 32) : 26, d = s.length === 3 ? 6 + 26 * Math.log2(ch + 1) / 8 : 0;
    const w = s.length === 3 ? 14 + 8 * Math.log2(ch + 1) / 2 : 20, top = H / 2 - 20 - h / 2;
    const col = blk.act == null ? [60, 60, 64] : mix([40, 40, 44], POS, Math.min(1, blk.act * 2));
    // 3D-Quader: Tiefe = Kanäle, Höhe = Bildgröße
    ctx.fillStyle = rgb(mix(col, [0, 0, 0], 0.35)); ctx.beginPath(); ctx.moveTo(x - w / 2 + w, top); ctx.lineTo(x + w / 2 + d, top - d); ctx.lineTo(x + w / 2 + d, top - d + h); ctx.lineTo(x + w / 2, top + h); ctx.closePath(); ctx.fill();
    ctx.fillStyle = rgb(mix(col, [255, 255, 255], 0.12)); ctx.beginPath(); ctx.moveTo(x - w / 2, top); ctx.lineTo(x - w / 2 + d, top - d); ctx.lineTo(x + w / 2 + d, top - d); ctx.lineTo(x + w / 2, top); ctx.closePath(); ctx.fill();
    ctx.fillStyle = rgb(col); ctx.fillRect(x - w / 2, top, w, h);
    ctx.fillStyle = COL.text; ctx.font = '12px -apple-system, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText(blk.name, x, H - 40);
    ctx.fillStyle = COL.text2; ctx.font = '11px -apple-system, sans-serif';
    ctx.fillText(s.length === 3 ? `${s[0]}×${s[1]}×${s[2]}` : `${s[0]} Klassen`, x, H - 24);
    if (i < n - 1) { ctx.strokeStyle = '#555'; ctx.lineWidth = 1.5; const ax = x + w / 2 + d + 6, bx = x + step - 30; if (bx > ax) { ctx.beginPath(); ctx.moveTo(ax, H / 2 - 20); ctx.lineTo(bx, H / 2 - 20); ctx.stroke(); ctx.beginPath(); ctx.moveTo(bx, H / 2 - 24); ctx.lineTo(bx + 5, H / 2 - 20); ctx.lineTo(bx, H / 2 - 16); ctx.fill(); } }
    netHit.push({ x, y: top + h / 2, r: Math.max(w, h) / 2 + 4, cnn: blk });
  });
  ctx.fillStyle = COL.text2; ctx.textAlign = 'left'; ctx.font = '11px -apple-system, sans-serif';
  ctx.fillText('Höhe = Bildgröße · Tiefe = Anzahl Kanäle · Helligkeit = mittlere Aktivierung', 20, H - 6);
  $('#netNote').textContent = `ResNet · ${viz.layers.length} Schichten mit Gewichten`;
}
netCv.addEventListener('mousemove', e => {
  const r = netCv.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
  const h = netHit.find(p => Math.hypot(p.x - x, p.y - y) < p.r);
  if (!h) return hideTip();
  if (h.cnn) return showTip(e, `<b>${h.cnn.name}</b><br>Form: ${h.cnn.shape.join(' × ')}${h.cnn.act != null ? '<br>mittlere Aktivierung: ' + de(h.cnn.act, 3) : ''}`);
  const name = h.li === 0 ? 'Eingabe' : h.li === h.n - 1 ? 'Ausgabe: ' + viz.classes[h.j] : `Schicht ${h.li}, Neuron ${h.j + 1}`;
  showTip(e, `<b>${name}</b>${h.val != null ? '<br>' + (h.li === h.n - 1 ? 'Wahrscheinlichkeit: ' + pct(h.val) : 'Aktivierung: ' + de(h.val, 3)) : ''}`);
});
netCv.addEventListener('mouseleave', hideTip);

/* Entscheidungsgrenze (2D) */
const bCv = $('#boundary');
let probePt = null;
function drawBoundary() {
  const v = viz; if (!v.pred) return;
  const [ctx, W] = setup(bCv);
  const G = v.grid, pred = b64(v.pred), conf = b64(v.conf);
  const off = document.createElement('canvas'); off.width = off.height = G;
  const octx = off.getContext('2d'), img = octx.createImageData(G, G);
  const cols = v.classes.map((_, i) => hex2rgb(PAL[i]));
  for (let p = 0; p < G * G; p++) img.data.set([...mix(SURFACE, cols[pred[p]], 0.12 + 0.5 * conf[p] / 255), 255], p * 4);
  octx.putImageData(img, 0, 0);
  ctx.imageSmoothingEnabled = true; ctx.drawImage(off, 0, 0, W, W);
  const [x0, x1, y0, y1] = v.bounds, X = a => (a - x0) / (x1 - x0) * W, Y = b => (y1 - b) / (y1 - y0) * W;
  bCv._inv = (px, py) => [x0 + px / W * (x1 - x0), y1 - py / W * (y1 - y0)];
  for (const [a, b, c] of v.points.train) {
    ctx.beginPath(); ctx.arc(X(a), Y(b), 3.2, 0, 7); ctx.fillStyle = PAL[c]; ctx.fill(); ctx.lineWidth = 1.5; ctx.strokeStyle = '#191919'; ctx.stroke();
  }
  if ($('#showVal').checked) for (const [a, b, c] of v.points.val) {
    ctx.beginPath(); ctx.arc(X(a), Y(b), 4.2, 0, 7); ctx.lineWidth = 3.5; ctx.strokeStyle = '#191919'; ctx.stroke(); ctx.lineWidth = 2; ctx.strokeStyle = PAL[c]; ctx.stroke();
  }
  // Achsen durch den Ursprung
  ctx.strokeStyle = 'rgba(255,255,255,.12)'; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(X(0), 0); ctx.lineTo(X(0), W); ctx.moveTo(0, Y(0)); ctx.lineTo(W, Y(0)); ctx.stroke();
  if (probePt) { const [px, py] = probePt; ctx.beginPath(); ctx.arc(X(px), Y(py), 7, 0, 7); ctx.lineWidth = 2.5; ctx.strokeStyle = '#fff'; ctx.stroke(); }
  legend($('#boundaryLegend'), [...v.classes.map((c, i) => [c, PAL[i]]), ['Testpunkt', '#9c9c9c', 'ring']]);
  renderToyProbs();
}
let predBusy = false, predNext = null;
async function predictLive(payload) {
  if (predBusy) { predNext = payload; return; }
  predBusy = true;
  try { const r = await api('/api/predict', payload); live = r; liveFmaps = r.fmaps || null; drawNet(); if (viz.kind === 'toy') { drawBoundary(); } else { renderDrawProbs(); drawFmaps(); } }
  catch (e) { /* noch kein Modell */ }
  predBusy = false;
  if (predNext) { const p = predNext; predNext = null; predictLive(p); }
}
bCv.addEventListener('mousemove', e => {
  if (!bCv._inv) return;
  const r = bCv.getBoundingClientRect(); probePt = bCv._inv(e.clientX - r.left, e.clientY - r.top);
  predictLive({ point: probePt });
});
bCv.addEventListener('mouseleave', () => { probePt = null; live = null; drawNet(); drawBoundary(); });
$('#showVal').addEventListener('change', () => viz && drawBoundary());
function renderToyProbs() {
  const el = $('#toyProbs');
  if (!live || !probePt) { el.innerHTML = '<span class="muted">Maus über die Fläche bewegen …</span>'; return; }
  el.innerHTML = `<div class="muted" style="margin-bottom:4px">(${de(probePt[0], 2)} | ${de(probePt[1], 2)})</div>` +
    live.probs.map((p, i) => `<div class="row"><span><i style="display:inline-block;width:8px;height:8px;border-radius:2px;background:${PAL[i]};margin-right:4px"></i>${viz.classes[i]}</span><div class="bar"><div style="width:${p * 100}%;background:${PAL[i]}"></div></div><span class="num">${pct(p, 0)}</span></div>`).join('');
}
function drawNeuronMaps() {
  const el = $('#neuronMaps'); el.innerHTML = '';
  const G = viz.neuron_grid;
  viz.neurons.forEach((s, li) => {
    const data = b64(s), n = data.length / (G * G);
    const row = document.createElement('div'); row.className = 'nm-row';
    row.innerHTML = `<span>Schicht ${li + 1}</span><div class="tiles"></div>`;
    for (let j = 0; j < n; j++) {
      const cv = document.createElement('canvas'); paint(cv, data, j * G * G, 1, G, G, 'sym');
      cv.onmousemove = e => showTip(e, `<b>Schicht ${li + 1}, Neuron ${j + 1}</b><br>blau = aktiv (positiv), rot = negativ`); cv.onmouseleave = hideTip;
      row.lastChild.appendChild(cv);
    }
    el.appendChild(row);
  });
}

/* Bilder */
function drawGallery() {
  const g = viz.gallery, el = $('#gallery'); el.innerHTML = '';
  for (const it of g.items) {
    const fig = document.createElement('figure'), cv = document.createElement('canvas');
    paint(cv, b64(it.img), 0, g.c, g.h, g.w, g.c === 3 ? 'rgb' : 'gray');
    const p = it.top[0][0], ok = p === it.true;
    fig.appendChild(cv);
    fig.insertAdjacentHTML('beforeend', `<figcaption class="${ok ? 'ok' : 'no'}">${ok ? '✓' : '✗'} ${viz.classes[p]}</figcaption>`);
    fig.onmousemove = e => showTip(e, `<b>Richtig: ${viz.classes[it.true]}</b><br>` + it.top.map(([c, q]) => `${viz.classes[c]}: ${pct(q)}`).join('<br>'));
    fig.onmouseleave = hideTip;
    el.appendChild(fig);
  }
}
function drawFilters() {
  const f = viz.filters, el = $('#filters'), data = b64(f.data); el.innerHTML = '';
  el.classList.toggle('big', viz.model !== 'cnn');
  $('#filterHint').innerHTML = viz.model === 'cnn'
    ? `Die ersten ${f.n} Faltungskerne (${f.h}×${f.w}). Jeder sucht ein winziges Muster – Kanten, Punkte, Farbübergänge.`
    : `Gewichte der ersten ${f.n} Neuronen als Bild: <b class="pos">blau</b> = dieses Pixel spricht für das Neuron, <b class="neg">rot</b> = dagegen. Man erkennt oft Strich-Schablonen.`;
  const sz = f.c * f.h * f.w;
  for (let i = 0; i < f.n; i++) {
    const cv = document.createElement('canvas'); paint(cv, data, i * sz, f.c, f.h, f.w, f.mode);
    cv.onmousemove = e => showTip(e, `Filter ${i + 1}`); cv.onmouseleave = hideTip;
    el.appendChild(cv);
  }
}
function drawFmaps() {
  const el = $('#fmaps');
  const maps = liveFmaps || viz?.fmaps; if (!maps) { el.innerHTML = ''; return; }
  $('#fmapNote').textContent = liveFmaps ? 'für deine Zeichnung' : 'für das erste Testbild';
  el.innerHTML = '';
  for (const m of maps) {
    const data = b64(m.data), row = document.createElement('div'); row.className = 'nm-row';
    row.innerHTML = `<span>${m.name}<br>${m.h}×${m.w}</span><div class="tiles"></div>`;
    for (let j = 0; j < m.n; j++) { const cv = document.createElement('canvas'); paint(cv, data, j * m.h * m.w, 1, m.h, m.w, 'seq'); row.lastChild.appendChild(cv); }
    el.appendChild(row);
  }
}

/* Konfusionsmatrix */
const cCv = $('#confusion');
function drawConfusion() {
  const m = viz.confusion, k = viz.classes.length;
  const [ctx, W] = setup(cCv, Math.min((cCv.clientWidth || 300) - 80, 380) + 24);
  const H = cCv.clientHeight; ctx.clearRect(0, 0, W, H);
  if (!m) { ctx.fillStyle = COL.text2; ctx.font = '12px sans-serif'; ctx.fillText('Erscheint nach der ersten Epoche.', 10, 20); cCv._m = null; return; }
  const L = 74, T = 18, size = Math.min(W - L - 6, H - T - 6), cell = size / k;
  ctx.font = `${Math.max(9, Math.min(12, cell * 0.32))}px -apple-system, sans-serif`;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  m.forEach((row, i) => {
    const tot = row.reduce((a, b) => a + b, 0) || 1;
    row.forEach((v, j) => {
      const t = v / tot;
      ctx.fillStyle = rgb(i === j ? seq(0.15 + 0.85 * t) : mix(SURFACE, NEG, Math.min(1, Math.sqrt(t) * 1.6)));
      ctx.fillRect(L + j * cell + 1, T + i * cell + 1, cell - 2, cell - 2);
      if (v && cell > 22) { ctx.fillStyle = (i === j && t > 0.5) ? '#111' : COL.text; ctx.fillText(v, L + (j + 0.5) * cell, T + (i + 0.5) * cell); }
    });
  });
  ctx.fillStyle = COL.text2; ctx.textAlign = 'right';
  viz.classes.forEach((c, i) => ctx.fillText(c.slice(0, 10), L - 5, T + (i + 0.5) * cell));
  ctx.textAlign = 'center'; ctx.font = '10px -apple-system, sans-serif';
  viz.classes.forEach((c, j) => ctx.fillText(k > 6 ? c.slice(0, 4) : c.slice(0, 8), L + (j + 0.5) * cell, T - 8));
  cCv._m = { L, T, cell, k, m };
}
cCv.addEventListener('mousemove', e => {
  const g = cCv._m; if (!g) return;
  const r = cCv.getBoundingClientRect(), j = Math.floor((e.clientX - r.left - g.L) / g.cell), i = Math.floor((e.clientY - r.top - g.T) / g.cell);
  if (i < 0 || j < 0 || i >= g.k || j >= g.k) return hideTip();
  const tot = g.m[i].reduce((a, b) => a + b, 0) || 1;
  showTip(e, `Wahr: <b>${viz.classes[i]}</b> → erkannt als <b>${viz.classes[j]}</b><br>${g.m[i][j]} Beispiele (${pct(g.m[i][j] / tot)} der Zeile)`);
});
cCv.addEventListener('mouseleave', hideTip);

/* Schichten-Tabelle */
function drawLayers() {
  const tb = $('#layers tbody'); tb.innerHTML = '';
  for (const l of viz.layers) {
    const tr = document.createElement('tr');
    tr.innerHTML = `<td>${l.name}</td><td class="muted">${l.shape.join('×')}</td><td></td><td class="num">${de(l.norm, 2)}</td><td class="num">${l.grad == null ? '–' : l.grad < 1e-3 ? l.grad.toExponential(1) : de(l.grad, 4)}</td>`;
    const cv = document.createElement('canvas'); tr.children[2].appendChild(cv); tb.appendChild(tr);
    const [ctx, W, H] = setup(cv, 22), n = l.hist.length, mx = Math.max(...l.hist, 1), bw = W / n;
    l.hist.forEach((v, i) => { const h = v / mx * (H - 2); ctx.fillStyle = rgb(div(((i + 0.5) / n) * 2 - 1)); ctx.fillRect(i * bw + 0.5, H - h, bw - 1, h); });
    tr.onmousemove = e => showTip(e, `<b>${l.name}</b><br>Gewichte von −${de(l.max, 3)} bis +${de(l.max, 3)}`); tr.onmouseleave = hideTip;
  }
}

/* Zeichenfläche */
const pad = $('#pad'), pctx = pad.getContext('2d');
let drawing = false, last = null;
function clearPad(redraw = true) {
  pctx.fillStyle = '#000'; pctx.fillRect(0, 0, pad.width, pad.height);
  live = liveFmaps = null;
  if (redraw && viz) { drawNet(); drawFmaps(); renderDrawProbs(); }
}
clearPad(false);
pad.addEventListener('pointerdown', e => { drawing = true; last = padPos(e); pad.setPointerCapture(e.pointerId); stroke(last); });
pad.addEventListener('pointermove', e => { if (!drawing) return; const p = padPos(e); stroke(p); last = p; sendPad(); });
pad.addEventListener('pointerup', () => { drawing = false; sendPad(); });
$('#btnClear').onclick = () => clearPad();
function padPos(e) { const r = pad.getBoundingClientRect(); return [(e.clientX - r.left) * pad.width / r.width, (e.clientY - r.top) * pad.height / r.height]; }
function stroke(p) { pctx.strokeStyle = '#fff'; pctx.lineWidth = 20; pctx.lineCap = 'round'; pctx.beginPath(); pctx.moveTo(last[0], last[1]); pctx.lineTo(p[0], p[1]); pctx.stroke(); }
let padTimer = null;
function sendPad() { if (padTimer) return; padTimer = setTimeout(() => { padTimer = null; const px = padTo28(); if (px) predictLive({ image: px }); }, 50); }
/* Zeichnung wie MNIST vorbereiten: zuschneiden, auf 20×20 skalieren, nach Schwerpunkt in 28×28 zentrieren */
function padTo28() {
  const W = pad.width, d = pctx.getImageData(0, 0, W, W).data;
  let x0 = W, y0 = W, x1 = -1, y1 = -1;
  for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) if (d[(y * W + x) * 4] > 30) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  if (x1 < 0) return null;
  const fit = st?.cfg?.dataset === 'fashion' ? 26 : 20;
  const bw = x1 - x0 + 1, bh = y1 - y0 + 1, s = fit / Math.max(bw, bh);
  const tmp = document.createElement('canvas'); tmp.width = tmp.height = 28;
  const t = tmp.getContext('2d'); t.fillStyle = '#000'; t.fillRect(0, 0, 28, 28); t.imageSmoothingEnabled = true; t.imageSmoothingQuality = 'high';
  t.drawImage(pad, x0, y0, bw, bh, (28 - bw * s) / 2, (28 - bh * s) / 2, bw * s, bh * s);
  const td = t.getImageData(0, 0, 28, 28).data;
  let px = Array.from({ length: 784 }, (_, i) => td[i * 4] / 255);
  if (fit === 20) {  // Schwerpunkt-Zentrierung (wie im Original-MNIST)
    let sx = 0, sy = 0, sm = 0; px.forEach((v, i) => { sx += v * (i % 28); sy += v * Math.floor(i / 28); sm += v; });
    const dx = Math.round(13.5 - sx / sm), dy = Math.round(13.5 - sy / sm), out = new Array(784).fill(0);
    px.forEach((v, i) => { const x = i % 28 + dx, y = Math.floor(i / 28) + dy; if (x >= 0 && x < 28 && y >= 0 && y < 28) out[y * 28 + x] = v; });
    px = out;
  }
  return px;
}
function renderDrawProbs() {
  const el = $('#drawProbs');
  if (!viz || viz.kind === 'toy') return;
  const ds = st?.cfg?.dataset;
  $('#drawHint').textContent = ds === 'fashion' ? 'Zeichne ein Kleidungsstück (Umriss gefüllt, hell auf dunkel) – das Netz rät live mit.' : 'Zeichne mit der Maus oder dem Trackpad eine Ziffer – das Netz rät live mit.';
  if (!live) { el.innerHTML = '<span class="muted">Hier erscheinen die Wahrscheinlichkeiten.</span>'; return; }
  const best = live.probs.indexOf(Math.max(...live.probs));
  el.innerHTML = live.probs.map((p, i) => `<div class="row ${i === best ? 'top' : ''}"><span>${viz.classes[i]}</span><div class="bar"><div style="width:${p * 100}%"></div></div><span class="num">${pct(p, 0)}</span></div>`).join('');
}

/* ---------------- Start ---------------- */
window.addEventListener('resize', () => { if (viz) renderViz(); renderCharts(); });
applyPreset();
loadInfo().catch(() => {});
poll();
