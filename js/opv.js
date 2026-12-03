/* =========================================================
   OPV-Lab – Animation: Operationsverstärker mit äußerer Beschaltung
   Modell: realer OPV mit sehr großer Leerlaufverstärkung V₀.
   Der Ausgang ändert sich so lange, wie eine Differenzspannung
   U_D = U_P − U_N anliegt (dU_A/dt = k · U_D), und ist durch die
   Versorgungsspannung begrenzt. Mit Gegenkopplung stellt sich
   dadurch automatisch U_D ≈ 0 ein – genau das zeigt die Animation.
   ========================================================= */
(() => {
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];

  const UB = 15, USAT = 13.5;            // Versorgung ±15 V, Aussteuergrenze ±13,5 V
  const E12 = [1, 1.2, 1.5, 1.8, 2.2, 2.7, 3.3, 3.9, 4.7, 5.6, 6.8, 8.2];
  const RV = [...E12, ...E12.map((v) => v * 10), 100];   // 1 kΩ … 100 kΩ
  const R2V = [0, ...RV];

  /* ---------------- Speicher & Farbschema ---------------- */
  const store = {
    get(k, d) { try { const v = JSON.parse(localStorage.getItem(k)); return v ?? d; } catch { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* ignorieren */ } },
  };
  const savedTheme = store.get('zd-theme', null);
  if (savedTheme) document.documentElement.dataset.theme = savedTheme;
  $('#themeBtn').onclick = () => {
    const cur = document.documentElement.dataset.theme
      || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
    const next = cur === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    store.set('zd-theme', next);
  };

  /* ---------------- Formatierung ---------------- */
  const num = (v, d = 2) => {
    const s = Math.abs(v).toFixed(d).replace('.', ',');
    return (v < 0 && Number(s.replace(',', '.')) !== 0 ? '−' : '') + s;
  };
  const sgn = (v, d = 2) => (v > 0 && Number(v.toFixed(d)) !== 0 ? '+' : '') + num(v, d);
  const V = (v, d = 2) => num(v, d) + ' V';
  const kOhm = (r) => (r === 0 ? '0 Ω' : num(r, r < 10 ? 1 : 0) + ' kΩ');
  const udText = (u) => (Math.abs(u) < 0.0005 ? '≈ 0 V' : Math.abs(u) < 0.1 ? sgn(u * 1000, 0) + ' mV' : sgn(u, 2) + ' V');
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

  /* Leitungsfarbe nach Potenzial: grau = 0 V, rot = positiv, blau = negativ */
  function vcol(v) {
    const t = clamp(Math.abs(v) / 12, 0, 1) ** 0.8;
    const g = [138, 143, 168], c = v >= 0 ? [239, 68, 68] : [59, 130, 246];
    return `rgb(${g.map((x, i) => Math.round(x + (c[i] - x) * t)).join(',')})`;
  }

  /* ---------------- Schaltungen ---------------- */
  const CIRCUITS = {
    follower: {
      title: 'Spannungsfolger (Impedanzwandler)',
      intro: 'Der Ausgang ist <b>direkt</b> mit dem invertierenden Eingang (−) verbunden. Der OPV verändert U<sub>A</sub> so lange, bis U<sub>N</sub> = U<sub>P</sub> ist – also bis U<sub>A</sub> genau gleich U<sub>E</sub> ist. Verstärkung V = 1, aber die Quelle wird praktisch nicht belastet.',
    },
    niv: {
      title: 'Nicht-invertierender Verstärker',
      intro: 'Jetzt wird nur ein <b>Teil</b> von U<sub>A</sub> über den Spannungsteiler R<sub>2</sub>/R<sub>1</sub> zurückgeführt. Damit U<sub>N</sub> wieder gleich U<sub>E</sub> wird, muss U<sub>A</sub> entsprechend größer werden: V = 1 + R<sub>2</sub>/R<sub>1</sub>. Ein- und Ausgang sind in Phase.',
    },
  };

  const S = {
    circ: 'follower', mode: 'dc', ue: 2, amp: 1, R1: 10, R2: 22,
    slow: true, broken: false, playing: true, speed: 1,
    t: 0, uA: 0, uE: 0, uN: 0, rate: 0, hist: [], lastHist: -1, flow: 0, flowK: 0,
    ...store.get('opv-state', {}),
  };
  Object.assign(S, { t: 0, uA: 0, hist: [], lastHist: -1, playing: true, broken: false });
  const save = () => store.set('opv-state', { circ: S.circ, mode: S.mode, ue: S.ue, amp: S.amp, R1: S.R1, R2: S.R2, slow: S.slow, speed: S.speed });

  const isNiv = () => S.circ === 'niv';
  const beta = () => (isNiv() ? S.R1 / (S.R1 + S.R2) : 1);   // Rückführfaktor
  const gain = () => 1 / beta();
  const sigF = () => (S.slow ? 0.1 : 0.25);                   // Frequenz des Sinus (Animationszeit)

  /* ---------------- Simulation ---------------- */
  function simulate(dt) {
    const k = gain() * (S.slow ? 1.4 : 60);   // Regelgeschwindigkeit (Zeitlupe: τ ≈ 0,7 s)
    const n = Math.max(1, Math.ceil(dt / 0.0005)), h = dt / n;
    const a0 = S.uA;
    for (let i = 0; i < n; i++) {
      S.t += h;
      S.uE = S.mode === 'dc' ? S.ue : S.amp * Math.sin(2 * Math.PI * sigF() * S.t);
      S.uN = S.broken ? 0 : S.uA * beta();
      const uD = S.uE - S.uN;
      const kk = S.broken ? 40 : k;            // ohne Rückführung: volle Leerlaufverstärkung
      S.uA = clamp(S.uA + kk * uD * h, -USAT, USAT);
    }
    S.uN = S.broken ? 0 : S.uA * beta();
    const r = dt > 0 ? (S.uA - a0) / dt : 0;
    S.rate += (r - S.rate) * Math.min(1, dt * 12);
    if (S.t - S.lastHist >= 0.025) {
      S.hist.push({ t: S.t, e: S.uE, n: S.uN, a: S.uA });
      S.lastHist = S.t;
      while (S.hist.length && S.t - S.hist[0].t > 10.5) S.hist.shift();
    }
    // Strom durch R2 und R1 (mA, R in kΩ)
    const I = isNiv() && !S.broken ? S.uA / (S.R1 + S.R2) : 0;
    S.flow -= I * 260 * dt;
  }

  const state = () => {
    const uD = S.uE - S.uN;
    const sat = Math.abs(S.uA) >= USAT - 1e-6 && Math.abs(uD) > 0.003;
    const moving = Math.abs(S.rate) > 0.08;
    return { uD, sat, moving, settled: !sat && !moving && Math.abs(uD) < 0.01 };
  };

  /* ---------------- Schaltplan ---------------- */
  function arrowDefs() {
    const m = (id, c) => `<marker id="${id}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0,0L10,5L0,10z" style="fill:${c}"/></marker>`;
    return `<defs>${m('a-ue', 'var(--c-l)')}${m('a-ua', 'var(--c-u)')}${m('a-ud', 'var(--c-r)')}${m('a-un', 'var(--c-c)')}${m('a-mu', 'var(--muted)')}${m('a-ac', 'var(--accent)')}</defs>`;
  }
  const ground = (x, y) => `<path d="M${x - 14} ${y}H${x + 14}M${x - 9} ${y + 5}H${x + 9}M${x - 4} ${y + 10}H${x + 4}" class="sch-gnd"/>`;
  const dot = (x, y) => `<circle cx="${x}" cy="${y}" r="4.5" class="sch-dot"/>`;

  function schematicSVG() {
    const niv = isNiv();
    let s = arrowDefs();
    // Leitungen (data-n = Knoten)
    s += `<path data-n="P" d="M70 238V140H320" class="wire"/>`;
    s += `<path data-n="O" d="M460 180H640M540 180V222" class="wire"/>`;
    s += `<path data-n="G" d="M70 282V400H640" class="wire"/>`;
    s += `<path data-n="VP" d="M390 140V108" class="wire"/><path data-n="VM" d="M390 220V250" class="wire"/>`;
    if (niv) {
      s += `<path data-n="N" d="M320 220H220V335M220 310H350" class="wire"/>`;
      s += `<path data-n="F" d="M540 252V310H450" class="wire"/>`;
      s += `<path data-n="G" d="M220 375V400" class="wire"/>`;
      // R2 und R1
      s += `<rect x="350" y="298" width="100" height="24" rx="3" class="sch-res"/>`;
      s += `<rect x="208" y="335" width="24" height="40" rx="3" class="sch-res"/><text x="242" y="352" class="sch-name">R₁</text>`;
      s += `<text x="242" y="369" class="sch-small" id="s-r1">${kOhm(S.R1)}</text>`;
      s += `<text x="400" y="342" text-anchor="middle" class="sch-name">R₂ <tspan class="sch-small" id="s-r2">${kOhm(S.R2)}</tspan></text>`;
      s += dot(220, 310);
      // Strompunkte
      s += `<path id="s-flow" d="M540 180V310H220V400" class="flow"/>`;
      s += `<text x="560" y="348" class="sch-small" id="s-i" style="fill:var(--c-i)"></text>`;
      // Zählpfeile U_R2 und U_N (= U_R1)
      s += `<line x1="448" y1="284" x2="356" y2="284" class="varrow" style="stroke:var(--muted)" marker-end="url(#a-mu)"/>`;
      s += `<text x="400" y="276" text-anchor="middle" class="sch-val" style="fill:var(--muted)">U<tspan class="sub" dy="4">R2</tspan><tspan dy="-4" id="s-ur2"></tspan></text>`;
      s += `<line x1="184" y1="318" x2="184" y2="392" class="varrow" style="stroke:var(--c-c)" marker-end="url(#a-un)"/>`;
      s += `<text x="176" y="352" text-anchor="end" class="sch-lbl" style="fill:var(--c-c)">U<tspan class="sub" dy="4">N</tspan></text>`;
      s += `<text x="176" y="372" text-anchor="end" class="sch-val" id="s-un" style="fill:var(--c-c)"></text>`;
    } else {
      s += `<path data-n="N" d="M320 220H220V310H540V252" class="wire"/>`;
      s += `<text x="380" y="330" text-anchor="middle" class="sch-small">direkte Rückführung: U<tspan class="sub" dy="3">N</tspan><tspan dy="-3"> = U</tspan><tspan class="sub" dy="3">A</tspan></text>`;
    }
    // Schalter in der Rückführung (anklickbar)
    s += `<g id="s-switch" class="sch-switch" role="button" tabindex="0" aria-label="Rückführung trennen oder schließen">
            <rect x="520" y="212" width="54" height="52" fill="transparent"/>
            <circle cx="540" cy="222" r="3.5" class="sch-contact"/><circle cx="540" cy="252" r="3.5" class="sch-contact"/>
            <path id="s-lever" d="M540 252L540 222" class="sch-lever"/>
            <text x="568" y="244" class="sch-small" id="s-swlbl">S</text></g>`;
    s += dot(540, 180);
    // OPV
    s += `<path d="M320 100L320 260L460 180Z" class="opv-body" id="s-opv"/>`;
    s += `<text x="331" y="146" class="opv-sign">+</text><text x="333" y="226" class="opv-sign">−</text>`;
    s += `<text x="376" y="186" class="sch-small" text-anchor="middle">V₀ ≈ 10⁵</text>`;
    s += `<text x="398" y="112" class="sch-small">+${UB} V</text><text x="398" y="252" class="sch-small">−${UB} V</text>`;
    s += `<text x="272" y="132" class="sch-tiny">I<tspan dy="3">P</tspan><tspan dy="-3"> = 0</tspan></text>`;
    s += `<text x="272" y="240" class="sch-tiny">I<tspan dy="3">N</tspan><tspan dy="-3"> = 0</tspan></text>`;
    // U_D zwischen den Eingängen
    s += `<line x1="300" y1="147" x2="300" y2="212" class="varrow" style="stroke:var(--c-r)" marker-end="url(#a-ud)"/>`;
    s += `<text x="292" y="176" text-anchor="end" class="sch-lbl" style="fill:var(--c-r)">U<tspan class="sub" dy="4">D</tspan></text>`;
    s += `<text x="292" y="196" text-anchor="end" class="sch-val" id="s-ud" style="fill:var(--c-r)"></text>`;
    // Quelle U_E
    s += `<circle cx="70" cy="260" r="22" class="sch-src"/><text x="70" y="268" text-anchor="middle" class="sch-srcsym" id="s-srcsym"></text>`;
    s += `<line x1="30" y1="150" x2="30" y2="390" class="varrow" style="stroke:var(--c-l)" marker-end="url(#a-ue)"/>`;
    s += `<text x="20" y="262" text-anchor="end" class="sch-lbl" style="fill:var(--c-l)">U<tspan class="sub" dy="4">E</tspan></text>`;
    s += `<text x="20" y="282" text-anchor="end" class="sch-val" id="s-ue" style="fill:var(--c-l)"></text>`;
    // Ausgang U_A
    s += `<circle cx="645" cy="180" r="5" class="sch-term"/><circle cx="645" cy="400" r="5" class="sch-term"/>`;
    s += `<line x1="672" y1="190" x2="672" y2="390" class="varrow" style="stroke:var(--c-u)" marker-end="url(#a-ua)"/>`;
    s += `<text x="682" y="282" class="sch-lbl" style="fill:var(--c-u)">U<tspan class="sub" dy="4">A</tspan></text>`;
    s += `<text x="682" y="302" class="sch-val" id="s-ua" style="fill:var(--c-u)"></text>`;
    s += ground(360, 400);
    return `<svg viewBox="-70 90 830 335" class="opv-sch" role="img" aria-label="Schaltplan ${CIRCUITS[S.circ].title}">${s}</svg>`;
  }

  /* ---------------- Regelkreis (Blockschaltbild) ---------------- */
  function loopSVG() {
    const bLabel = isNiv() ? 'R₁ / (R₁ + R₂)' : '1 (direkt)';
    return `<svg viewBox="0 0 600 210" class="opv-loop" role="img" aria-label="Regelkreis des OPV">
      ${arrowDefs()}
      <text x="14" y="66" class="sch-lbl" style="fill:var(--c-l)">U<tspan class="sub" dy="4">E</tspan></text>
      <path d="M48 60H128" class="lp-line" marker-end="url(#a-mu)"/>
      <path d="M48 60H128" class="lp-flow" data-lp="1"/>
      <circle cx="146" cy="60" r="17" class="lp-sum"/><text x="146" y="66" text-anchor="middle" class="lp-op">Σ</text>
      <text x="118" y="50" class="lp-op small">+</text><text x="152" y="98" class="lp-op small">−</text>
      <path d="M163 60H238" class="lp-line" marker-end="url(#a-mu)"/>
      <path d="M163 60H238" class="lp-flow" data-lp="1"/>
      <text x="200" y="48" text-anchor="middle" class="sch-lbl small" style="fill:var(--c-r)">U<tspan class="sub" dy="4">D</tspan></text>
      <text x="200" y="84" text-anchor="middle" class="sch-val small" id="lp-ud" style="fill:var(--c-r)"></text>
      <rect x="240" y="34" width="130" height="52" rx="10" class="lp-block" id="lp-opv"/>
      <text x="305" y="57" text-anchor="middle" class="lp-btxt">OPV</text>
      <text x="305" y="76" text-anchor="middle" class="sch-small">V₀ ≈ 100 000</text>
      <path d="M370 60H520" class="lp-line" marker-end="url(#a-mu)"/>
      <path d="M370 60H520" class="lp-flow" data-lp="2"/>
      <text x="530" y="66" class="sch-lbl" style="fill:var(--c-u)">U<tspan class="sub" dy="4">A</tspan></text>
      <text x="445" y="48" text-anchor="middle" class="sch-val small" id="lp-ua" style="fill:var(--c-u)"></text>
      <circle cx="450" cy="60" r="4" class="sch-dot"/>
      <path d="M450 60V160H372" class="lp-line" id="lp-back1" marker-end="url(#a-mu)"/>
      <path d="M450 60V160H372" class="lp-flow" data-lp="3"/>
      <rect x="240" y="136" width="130" height="48" rx="10" class="lp-block"/>
      <text x="305" y="157" text-anchor="middle" class="lp-btxt small">Rückführung</text>
      <text x="305" y="175" text-anchor="middle" class="sch-small">${bLabel}</text>
      <path d="M240 160H146V79" class="lp-line" id="lp-back2" marker-end="url(#a-mu)"/>
      <path d="M240 160H146V79" class="lp-flow" data-lp="3"/>
      <text x="158" y="128" class="sch-lbl small" style="fill:var(--c-c)">U<tspan class="sub" dy="4">N</tspan></text>
      <text x="158" y="148" class="sch-val small" id="lp-un" style="fill:var(--c-c)"></text>
      <text x="470" y="110" class="sch-small" id="lp-cut" style="fill:var(--bad)"></text>
    </svg>`;
  }

  /* ---------------- Oszilloskop ---------------- */
  const SC = { W: 620, H: 280, L: 46, R: 14, T: 26, B: 28, win: 10 };
  const scY = (v) => SC.T + (1 - (v + 15) / 30) * (SC.H - SC.T - SC.B);
  function scopeFrame() {
    let s = '';
    for (let v = -15; v <= 15; v += 5) {
      s += `<line x1="${SC.L}" y1="${scY(v)}" x2="${SC.W - SC.R}" y2="${scY(v)}" class="grid-line${v ? ' faint' : ''}"/><text x="${SC.L - 6}" y="${scY(v) + 4}" text-anchor="end" class="tick-text">${num(v, 0)}</text>`;
    }
    s += `<line x1="${SC.L}" y1="${scY(0)}" x2="${SC.W - SC.R}" y2="${scY(0)}" class="axis-line"/>`;
    for (const v of [USAT, -USAT]) s += `<line x1="${SC.L}" y1="${scY(v)}" x2="${SC.W - SC.R}" y2="${scY(v)}" class="sat-line"/>`;
    s += `<text x="${SC.W - SC.R - 4}" y="${scY(USAT) - 5}" text-anchor="end" class="tick-text" style="fill:var(--bad)">Aussteuergrenze +13,5 V</text>`;
    s += `<text x="${SC.L - 6}" y="10" text-anchor="end" class="tick-text">U in V</text>`;
    s += `<text x="${SC.W - SC.R}" y="${SC.H - 6}" text-anchor="end" class="tick-text">Zeit →</text>`;
    s += `<path id="sc-n" class="curve thin" style="stroke:var(--c-c)" stroke-dasharray="6 5"/><path id="sc-e" class="curve" style="stroke:var(--c-l)"/><path id="sc-a" class="curve" style="stroke:var(--c-u)"/>`;
    return `<svg viewBox="0 0 ${SC.W} ${SC.H}" class="diagram" role="img" aria-label="Oszilloskop: U_E, U_N und U_A über der Zeit"><defs><clipPath id="scclip"><rect x="${SC.L}" y="0" width="${SC.W - SC.L - SC.R}" height="${SC.H}"/></clipPath></defs>${s.replace(/<path id="sc-/g, '<path clip-path="url(#scclip)" id="sc-')}</svg>`;
  }
  function scopeUpdate() {
    const x = (t) => SC.W - SC.R - ((S.t - t) / SC.win) * (SC.W - SC.L - SC.R);
    const line = (key) => S.hist.map((p, i) => (i ? 'L' : 'M') + x(p.t).toFixed(1) + ' ' + scY(p[key]).toFixed(1)).join('');
    $('#sc-e')?.setAttribute('d', line('e'));
    $('#sc-a')?.setAttribute('d', line('a'));
    $('#sc-n')?.setAttribute('d', line('n'));
  }

  /* ---------------- Übertragungskennlinie ---------------- */
  const KL = { W: 320, H: 270, cx: 170, cy: 128, sx: 13, sy: 7.6 };
  function kennlinieSVG() {
    const X = (u) => KL.cx + u * KL.sx, Y = (u) => KL.cy - u * KL.sy;
    let s = '';
    for (let u = -10; u <= 10; u += 5) s += `<line x1="${X(u)}" y1="${Y(15)}" x2="${X(u)}" y2="${Y(-15)}" class="grid-line faint"/><text x="${X(u)}" y="${Y(-15) + 16}" text-anchor="middle" class="tick-text">${num(u, 0)}</text>`;
    for (let u = -15; u <= 15; u += 5) s += `<line x1="${X(-10)}" y1="${Y(u)}" x2="${X(10)}" y2="${Y(u)}" class="grid-line faint"/><text x="${X(-10) - 6}" y="${Y(u) + 4}" text-anchor="end" class="tick-text">${num(u, 0)}</text>`;
    s += `<line x1="${X(-10)}" y1="${Y(0)}" x2="${X(10)}" y2="${Y(0)}" class="axis-line"/><line x1="${X(0)}" y1="${Y(15)}" x2="${X(0)}" y2="${Y(-15)}" class="axis-line"/>`;
    s += `<text x="${X(10)}" y="${Y(0) - 6}" text-anchor="end" class="tick-text">U<tspan dy="3">E</tspan><tspan dy="-3"> in V</tspan></text>`;
    s += `<text x="${X(0) + 6}" y="${Y(15) + 10}" class="tick-text">U<tspan dy="3">A</tspan><tspan dy="-3"> in V</tspan></text>`;
    for (const v of [USAT, -USAT]) s += `<line x1="${X(-10)}" y1="${Y(v)}" x2="${X(10)}" y2="${Y(v)}" class="sat-line"/>`;
    let d = '';
    if (S.broken) d = `M${X(-10)} ${Y(-USAT)}H${X(0)}V${Y(USAT)}H${X(10)}`;
    else for (let i = 0; i <= 200; i++) { const u = -10 + i / 10; d += (i ? 'L' : 'M') + X(u).toFixed(1) + ' ' + Y(clamp(u * gain(), -USAT, USAT)).toFixed(1); }
    s += `<path d="${d}" class="curve" style="stroke:var(--accent)"/>`;
    s += `<line id="kl-h" class="cursor-line"/><line id="kl-v" class="cursor-line"/><circle id="kl-p" r="6.5" fill="var(--c-u)" stroke="var(--card)" stroke-width="2"/>`;
    s += `<text x="${X(10) - 2}" y="${Y(-11)}" text-anchor="end" class="legend-text strong" id="kl-txt"></text>`;
    return `<svg viewBox="0 0 ${KL.W} ${KL.H}" class="diagram" role="img" aria-label="Übertragungskennlinie U_A über U_E">${s}</svg>`;
  }
  function kennlinieUpdate() {
    const X = (u) => KL.cx + clamp(u, -10.5, 10.5) * KL.sx, Y = (u) => KL.cy - u * KL.sy;
    const p = $('#kl-p'); if (!p) return;
    p.setAttribute('cx', X(S.uE)); p.setAttribute('cy', Y(S.uA));
    const h = $('#kl-h'), v = $('#kl-v');
    h.setAttribute('x1', X(0)); h.setAttribute('x2', X(S.uE)); h.setAttribute('y1', Y(S.uA)); h.setAttribute('y2', Y(S.uA));
    v.setAttribute('x1', X(S.uE)); v.setAttribute('x2', X(S.uE)); v.setAttribute('y1', Y(0)); v.setAttribute('y2', Y(S.uA));
    $('#kl-txt').textContent = S.broken ? 'ohne Rückführung: Komparator' : `Steigung V = ${num(gain(), 2)}`;
  }

  /* ---------------- Seitenaufbau ---------------- */
  const main = $('#opv');

  function render() {
    const c = CIRCUITS[S.circ], niv = isNiv();
    $$('[data-circ]').forEach((b) => b.setAttribute('aria-selected', b.dataset.circ === S.circ));
    main.innerHTML = `
      <div class="hero card">
        <h1>${c.title}</h1>
        <p>${c.intro}</p>
      </div>
      <div class="layout-aside">
        <aside class="card stack">
          <div>
            <div class="type-group-name">Eingangsspannung</div>
            <div class="seg seg-2" role="radiogroup" aria-label="Art der Eingangsspannung">
              <button class="seg-btn" data-mode="dc" aria-checked="${S.mode === 'dc'}">= Gleichspannung</button>
              <button class="seg-btn" data-mode="sine" aria-checked="${S.mode === 'sine'}">∿ Sinus</button>
            </div>
          </div>
          ${S.mode === 'dc' ? `
            ${slider('ue', 'U<sub>E</sub>', S.ue, -10, 10, 0.1, 'V', 'var(--c-l)')}
            <div class="quick">${[-4, -2, -1, 0, 1, 2, 4].map((v) => `<button class="btn ghost xs" data-q="${v}">${sgn(v, 0)} V</button>`).join('')}</div>
            <p class="caption">Ändere U<sub>E</sub> sprunghaft und beobachte, wie der OPV nachregelt.</p>`
          : slider('amp', 'Amplitude û<sub>E</sub>', S.amp, 0.1, 10, 0.1, 'V', 'var(--c-l)')}
          ${niv ? `${rSlider('R1', 'R<sub>1</sub> (nach Masse)', S.R1, RV)}${rSlider('R2', 'R<sub>2</sub> (Rückführung)', S.R2, R2V)}` : ''}
          <hr>
          <label class="switch"><input type="checkbox" id="o-slow" ${S.slow ? 'checked' : ''}><span></span>Zeitlupe (Regelvorgang sichtbar)</label>
          <label class="switch"><input type="checkbox" id="o-broken" ${S.broken ? 'checked' : ''}><span></span>Rückführung trennen (Schalter S)</label>
          <div class="row gap-s wrap">
            <button class="btn ghost sm" id="o-play">${S.playing ? '⏸ Pause' : '▶ Weiter'}</button>
            <button class="btn ghost sm" id="o-reset"><span>↺ U<sub>A</sub> = 0 setzen</span></button>
            <label class="mini-range">Tempo <input type="range" id="o-speed" min="0.25" max="2" step="0.25" value="${S.speed}"></label>
          </div>
          <div class="kv" id="o-kv"></div>
        </aside>
        <div class="stack">
          <div class="card">
            <div class="card-head">
              <h2>Schaltung – live</h2>
              <div class="legend-chips">
                <span><i style="background:rgb(239,68,68)"></i>positives Potenzial</span>
                <span><i style="background:rgb(59,130,246)"></i>negatives Potenzial</span>
                ${niv ? '<span><i class="dots"></i>Strom I</span>' : ''}
              </div>
            </div>
            <div class="sch-wrap">${schematicSVG()}</div>
            <div class="narr" id="o-narr" aria-live="polite"></div>
          </div>
          <div class="grid-loop">
            <div class="card">
              <div class="card-head"><h2>Der Regelkreis im OPV</h2></div>
              ${loopSVG()}
              <ol class="loop-steps" id="o-steps">
                <li data-s="1"><span><b>Vergleichen:</b> Der OPV misst U<sub>D</sub> = U<sub>P</sub> − U<sub>N</sub>.</span></li>
                <li data-s="2"><span><b>Verstärken:</b> Ist U<sub>D</sub> ≠ 0, ändert sich U<sub>A</sub> (riesige Verstärkung V₀).</span></li>
                <li data-s="3"><span><b>Zurückmelden:</b> ${niv ? 'Der Spannungsteiler R<sub>2</sub>/R<sub>1</sub> gibt den Anteil R<sub>1</sub>/(R<sub>1</sub>+R<sub>2</sub>) von U<sub>A</sub>' : 'Die Leitung gibt U<sub>A</sub> vollständig'} an den −Eingang zurück.</span></li>
                <li data-s="4"><span><b>Gleichgewicht:</b> Sobald U<sub>N</sub> = U<sub>P</sub>, ist U<sub>D</sub> ≈ 0 – U<sub>A</sub> bleibt stehen.</span></li>
              </ol>
            </div>
            <div class="card">
              <div class="card-head"><h2>Übertragungskennlinie</h2></div>
              <div id="o-kl">${kennlinieSVG()}</div>
              <p class="caption">Der Punkt zeigt den aktuellen Arbeitspunkt. Außerhalb von ±13,5 V ist der OPV <b>übersteuert</b>.</p>
            </div>
          </div>
          <div class="card">
            <div class="card-head">
              <h2>Oszilloskop</h2>
              <div class="legend-chips">
                <span><i style="background:var(--c-l)"></i>U<sub>E</sub> = U<sub>P</sub></span>
                <span><i style="background:var(--c-c)"></i>U<sub>N</sub> (gestrichelt)</span>
                <span><i style="background:var(--c-u)"></i>U<sub>A</sub></span>
              </div>
            </div>
            ${scopeFrame()}
            <p class="caption" id="o-scap"></p>
          </div>
          <div class="grid-2">
            <div class="card f-card" id="o-formula"></div>
            <div class="card f-card">
              <h2>Die „goldenen Regeln“ des idealen OPV</h2>
              <div class="rule"><span class="rule-n">1</span><div><b>Keine Eingangsströme:</b> I<sub>P</sub> = I<sub>N</sub> = 0. Der Eingangswiderstand ist (fast) unendlich groß.</div></div>
              <div class="rule"><span class="rule-n">2</span><div><b>Mit Gegenkopplung gilt U<sub>D</sub> ≈ 0:</b> Der OPV stellt U<sub>A</sub> genau so ein, dass U<sub>N</sub> = U<sub>P</sub> wird.</div></div>
              <div class="rule"><span class="rule-n">3</span><div><b>Grenzen:</b> U<sub>A</sub> kann die Versorgungsspannung nicht überschreiten (hier etwa ±13,5 V bei ±15 V). Dann ist der OPV übersteuert und Regel 2 gilt nicht mehr.</div></div>
              <p class="caption">Gegenkopplung heißt: Der Ausgang wird auf den <b>invertierenden (−)</b> Eingang zurückgeführt. Ohne sie springt U<sub>A</sub> wegen V₀ ≈ 100 000 sofort an eine Aussteuergrenze.</p>
            </div>
          </div>
        </div>
      </div>`;
    bind();
    updateFormula();
    frame(0);
  }

  function slider(key, label, v, min, max, step, unit, color) {
    return `<div class="ctrl" style="--accent-c:${color}">
      <div class="ctrl-head"><label for="o-${key}">${label}</label>
        <span class="num-wrap"><input id="o-${key}n" type="number" class="num" min="${min}" max="${max}" step="${step}" value="${v}"><span class="u">${unit}</span></span></div>
      <input type="range" id="o-${key}" min="${min}" max="${max}" step="${step}" value="${v}">
    </div>`;
  }
  function rSlider(key, label, v, list) {
    const idx = list.reduce((b, x, i) => (Math.abs(x - v) < Math.abs(list[b] - v) ? i : b), 0);
    return `<div class="ctrl" data-r="${key}">
      <div class="ctrl-head"><label for="o-${key}">${label}</label><b id="o-${key}v">${kOhm(list[idx])}</b></div>
      <input type="range" id="o-${key}" min="0" max="${list.length - 1}" step="1" value="${idx}">
    </div>`;
  }

  function bind() {
    $$('[data-mode]').forEach((b) => (b.onclick = () => {
      S.mode = b.dataset.mode;
      S.slow = S.mode === 'dc';
      save(); render();
    }));
    const pair = (key, apply) => {
      const r = $('#o-' + key), n = $('#o-' + key + 'n');
      if (!r) return;
      r.oninput = () => { n.value = r.value; apply(Number(r.value)); };
      n.oninput = () => { const v = Number(String(n.value).replace(',', '.')); if (Number.isFinite(v)) { r.value = v; apply(clamp(v, Number(r.min), Number(r.max))); } };
    };
    pair('ue', (v) => { S.ue = v; save(); });
    pair('amp', (v) => { S.amp = v; save(); });
    $$('[data-q]').forEach((b) => (b.onclick = () => {
      S.ue = Number(b.dataset.q); $('#o-ue').value = S.ue; $('#o-uen').value = S.ue; save();
    }));
    $$('[data-r]').forEach((c) => {
      const key = c.dataset.r, list = key === 'R1' ? RV : R2V, r = $('input', c);
      r.oninput = () => {
        S[key] = list[Number(r.value)];
        $('#o-' + key + 'v').textContent = kOhm(S[key]);
        { const e = $('#s-' + key.toLowerCase()); if (e) e.textContent = kOhm(S[key]); }
        $('#o-kl').innerHTML = kennlinieSVG();
        save(); updateFormula();
      };
    });
    $('#o-slow').onchange = (e) => { S.slow = e.target.checked; save(); };
    $('#o-broken').onchange = (e) => setBroken(e.target.checked);
    const sw = $('#s-switch');
    sw.onclick = () => setBroken(!S.broken);
    sw.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setBroken(!S.broken); } };
    $('#o-play').onclick = () => { S.playing = !S.playing; $('#o-play').textContent = S.playing ? '⏸ Pause' : '▶ Weiter'; };
    $('#o-reset').onclick = () => { S.uA = 0; };
    $('#o-speed').oninput = (e) => { S.speed = Number(e.target.value); save(); };
  }

  function setBroken(v) {
    S.broken = v;
    $('#o-broken').checked = v;
    $('#o-kl').innerHTML = kennlinieSVG();
    updateFormula();
  }

  function updateFormula() {
    const el = $('#o-formula'); if (!el) return;
    const ue = S.mode === 'dc' ? S.ue : S.amp, w = S.mode === 'dc' ? 'U<sub>E</sub>' : 'û<sub>E</sub>';
    const ideal = ue * gain(), clipped = Math.abs(ideal) > USAT;
    if (!isNiv()) {
      el.innerHTML = `<h2>Formeln: Spannungsfolger</h2>
        <div class="f-row"><span>Rückführung</span><span class="f-big">U<sub>N</sub> = U<sub>A</sub></span></div>
        <div class="f-row"><span>Regel 2: U<sub>N</sub> = U<sub>P</sub> = U<sub>E</sub></span><span class="f-big">U<sub>A</sub> = U<sub>E</sub></span></div>
        <div class="f-row"><span>Verstärkung</span><span class="f-big">V = U<sub>A</sub> / U<sub>E</sub> = 1</span></div>
        <div class="f-row"><span>Hier</span><span class="f-big">${w} = ${V(ue)} ⇒ ${S.mode === 'dc' ? 'U<sub>A</sub>' : 'û<sub>A</sub>'} = ${V(clamp(ideal, -USAT, USAT))}</span></div>
        <div class="info-box"><b>Wozu, wenn V = 1?</b> Der Spannungsfolger ist ein <b>Impedanzwandler</b>: Sein Eingangswiderstand ist sehr groß (die Quelle liefert keinen Strom), sein Ausgangswiderstand sehr klein (die Last darf Strom ziehen). So wird z. B. ein Sensor oder ein Spannungsteiler nicht belastet.</div>`;
    } else {
      el.innerHTML = `<h2>Formeln: Nicht-invertierender Verstärker</h2>
        <div class="f-row"><span>Spannungsteiler</span><span class="f-big">U<sub>N</sub> = U<sub>A</sub> · R<sub>1</sub> / (R<sub>1</sub> + R<sub>2</sub>)</span></div>
        <div class="f-row"><span>Regel 2: U<sub>N</sub> = U<sub>E</sub></span><span class="f-big">U<sub>A</sub> = U<sub>E</sub> · (1 + R<sub>2</sub>/R<sub>1</sub>)</span></div>
        <div class="f-row"><span>Verstärkung</span><span class="f-big">V = 1 + R<sub>2</sub>/R<sub>1</sub> = 1 + ${kOhm(S.R2)} / ${kOhm(S.R1)} = ${num(gain(), 2)}</span></div>
        <div class="f-row"><span>Hier</span><span class="f-big">${S.mode === 'dc' ? 'U<sub>A</sub>' : 'û<sub>A</sub>'} = ${V(ue)} · ${num(gain(), 2)} = ${V(ideal)}</span></div>
        <div class="f-row"><span>Strom durch R<sub>1</sub> und R<sub>2</sub></span><span class="f-big">I = U<sub>E</sub> / R<sub>1</sub>${S.mode === 'dc' && !clipped ? ` = ${num(ue / S.R1, 3)} mA` : ''}</span></div>
        ${clipped ? `<div class="fb warn">⚠ ${V(ideal)} liegt außerhalb der Aussteuergrenze ±13,5 V → der Ausgang wird begrenzt. Verkleinere ${w} oder die Verstärkung.</div>` : ''}
        <p class="caption">Sonderfall: R<sub>2</sub> = 0 ergibt V = 1 – das ist der Spannungsfolger.</p>`;
    }
  }

  /* ---------------- Animation ---------------- */
  let lastNarr = '', lastStep = '';
  function frame(dtReal) {
    if (S.playing) simulate(Math.min(dtReal, 0.05) * S.speed);
    const st = state(), niv = isNiv();
    // Leitungsfarben
    const pot = { P: S.uE, N: S.uN, O: S.uA, F: S.broken ? S.uN : S.uA, G: 0, VP: UB, VM: -UB };
    $$('.opv-sch [data-n]').forEach((p) => (p.style.stroke = vcol(pot[p.dataset.n])));
    const set = (id, t) => { const e = $(id); if (e) e.textContent = t; };
    set('#s-ue', V(S.uE)); set('#s-ua', V(S.uA)); set('#s-ud', udText(st.uD));
    set('#s-srcsym', S.mode === 'dc' ? '=' : '∿');
    $('#s-lever')?.setAttribute('d', S.broken ? 'M540 252L562 226' : 'M540 252L540 222');
    set('#s-swlbl', S.broken ? 'S offen' : 'S');
    $('#s-opv')?.classList.toggle('sat', st.sat);
    if (niv) {
      const I = S.broken ? 0 : S.uA / (S.R1 + S.R2);
      set('#s-un', V(S.uN));
      set('#s-ur2', ' = ' + V(S.broken ? 0 : S.uA - S.uN));
      set('#s-i', 'I = ' + num(I, 3) + ' mA');
      const f = $('#s-flow');
      if (f) { f.style.strokeDashoffset = S.flow; f.style.opacity = Math.abs(I) > 0.0005 ? 1 : 0; }
    }
    // Regelkreis
    set('#lp-ud', udText(st.uD)); set('#lp-ua', V(S.uA)); set('#lp-un', V(S.uN));
    set('#lp-cut', S.broken ? '✂ getrennt' : '');
    $('#lp-back1')?.classList.toggle('cut', S.broken); $('#lp-back2')?.classList.toggle('cut', S.broken);
    $('#lp-opv')?.classList.toggle('sat', st.sat);
    S.flowK -= dtReal * 40 * (S.playing ? 1 : 0);
    $$('.lp-flow').forEach((p) => {
      const on = st.moving && !(p.dataset.lp === '3' && S.broken);
      p.style.opacity = on ? 1 : 0;
      p.style.strokeDashoffset = S.flowK;
    });
    const stepKey = st.settled ? '4' : st.moving || st.sat ? '123' : '';
    if (stepKey !== lastStep) {
      $$('#o-steps li').forEach((li) => li.classList.toggle('on', stepKey.includes(li.dataset.s)));
      lastStep = stepKey;
    }
    // Schaubilder
    scopeUpdate(); kennlinieUpdate();
    // Werte
    const kv = $('#o-kv');
    if (kv) kv.innerHTML = `
      <div><span>Verstärkung V</span><strong>${S.broken ? '– (offen)' : num(gain(), 2)}</strong></div>
      <div><span>U<sub>P</sub> = U<sub>E</sub></span><strong style="color:var(--c-l)">${V(S.uE)}</strong></div>
      <div><span>U<sub>N</sub></span><strong style="color:var(--c-c)">${V(S.uN)}</strong></div>
      <div><span>U<sub>D</sub> = U<sub>P</sub> − U<sub>N</sub></span><strong style="color:var(--c-r)">${udText(st.uD)}</strong></div>
      <div><span>U<sub>A</sub></span><strong style="color:var(--c-u)">${V(S.uA)}</strong></div>`;
    // Erklärung
    const n = narration(st);
    if (n !== lastNarr) { $('#o-narr').innerHTML = n; lastNarr = n; }
    const cap = S.mode === 'sine'
      ? (S.slow ? 'Zeitlupe: Der OPV regelt hier absichtlich langsam – deshalb hinkt U<sub>A</sub> etwas hinterher. Schalte die Zeitlupe aus, um das reale Verhalten zu sehen.' : `U<sub>A</sub> ist ${isNiv() ? 'um den Faktor V vergrößert und ' : 'genauso groß wie U<sub>E</sub> und '}<b>in Phase</b> mit U<sub>E</sub>. Wird û<sub>A</sub> größer als 13,5 V, werden die Kuppen abgeschnitten.`)
      : 'U<sub>N</sub> (gestrichelt) läuft nach jedem Sprung auf U<sub>E</sub> zu – genau dann ist U<sub>D</sub> = 0 und U<sub>A</sub> bleibt stehen.';
    const sc = $('#o-scap'); if (sc && sc.dataset.c !== cap) { sc.innerHTML = cap; sc.dataset.c = cap; }
  }

  function narration(st) {
    const d = (v) => `<b>${V(v)}</b>`;
    const fb = isNiv() ? 'über den Spannungsteiler R<sub>2</sub>/R<sub>1</sub>' : 'über die direkte Rückführung';
    if (S.broken) {
      return `<span class="narr-tag bad">✂ Rückführung getrennt</span> Am −Eingang liegen 0 V. Der OPV verstärkt U<sub>D</sub> = ${d(S.uE)} mit V₀ ≈ 100 000 – schon wenige Mikrovolt reichen, damit U<sub>A</sub> an die Aussteuergrenze (±13,5 V) läuft. <b>Ohne Gegenkopplung</b> kennt der OPV nur „ganz oben“ oder „ganz unten“ – er arbeitet als <b>Komparator</b>.`;
    }
    if (st.sat) {
      return `<span class="narr-tag warn">⚠ Übersteuert</span> Damit U<sub>N</sub> = U<sub>E</sub> wird, müsste U<sub>A</sub> = ${d(S.uE * gain())} sein. Mehr als ${d(Math.sign(S.uA) * USAT)} schafft der OPV mit ±15 V Versorgung aber nicht. Deshalb bleibt U<sub>D</sub> = <b>${udText(st.uD)}</b> übrig – der Ausgang ist begrenzt.`;
    }
    if (st.moving) {
      const up = S.rate > 0;
      return `<span class="narr-tag run">⟳ Der OPV regelt nach</span> U<sub>P</sub> = ${d(S.uE)} ist ${up ? 'größer' : 'kleiner'} als U<sub>N</sub> = ${d(S.uN)} → U<sub>D</sub> = <b>${udText(st.uD)}</b>. Der OPV ${up ? '<b>erhöht</b>' : '<b>senkt</b>'} deshalb U<sub>A</sub> ${up ? '↑' : '↓'}. ${fb[0].toUpperCase() + fb.slice(1)} ${up ? 'steigt' : 'sinkt'} U<sub>N</sub> mit – U<sub>D</sub> wird immer kleiner.`;
    }
    const extra = isNiv()
      ? `Der Spannungsteiler meldet nur ${num(beta() * 100, 1)} % von U<sub>A</sub> zurück, also muss U<sub>A</sub> = ${num(gain(), 2)} · U<sub>E</sub> sein.`
      : 'Weil U<sub>A</sub> vollständig zurückgeführt wird, ist U<sub>A</sub> = U<sub>E</sub>.';
    return `<span class="narr-tag ok">✔ Gleichgewicht</span> U<sub>N</sub> = U<sub>P</sub> = ${d(S.uE)} → U<sub>D</sub> ≈ 0. ${extra} ${S.mode === 'dc' ? 'Ändere U<sub>E</sub> und schau zu, wie der OPV nachregelt!' : ''}`;
  }

  let lastT = null;
  function loop(t) {
    if (lastT == null) lastT = t;
    const dt = (t - lastT) / 1000; lastT = t;
    if (!document.hidden) frame(Math.min(dt, 0.1));
    requestAnimationFrame(loop);
  }

  $$('[data-circ]').forEach((b) => (b.onclick = () => {
    if (S.circ === b.dataset.circ) return;
    S.circ = b.dataset.circ; S.broken = false; S.hist = []; S.uA = 0; S.t = 0; S.lastHist = -1;
    history.replaceState(null, '', '#' + S.circ);
    save(); render(); window.scrollTo({ top: 0 });
  }));
  const h = location.hash.slice(1);
  if (CIRCUITS[h]) S.circ = h;
  render();
  requestAnimationFrame(loop);
})();
