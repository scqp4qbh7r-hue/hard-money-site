// ============================================================================
// Hard Money — interactive BTC vs Fiat purchasing-power model
// ============================================================================

// ---------- Theme toggle ----------
(function () {
  const root = document.documentElement;
  const btn = document.querySelector('[data-theme-toggle]');
  const moon = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>';
  const sun = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41"/></svg>';
  let mode = matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  root.setAttribute('data-theme', mode);
  const render = () => {
    btn.innerHTML = mode === 'dark' ? sun : moon;
    btn.setAttribute('aria-label', `Switch to ${mode === 'dark' ? 'light' : 'dark'} mode`);
  };
  render();
  btn.addEventListener('click', () => {
    mode = mode === 'dark' ? 'light' : 'dark';
    root.setAttribute('data-theme', mode);
    render();
    draw(); // recolor chart
  });
})();

// ---------- State ----------
const baseline = {
  principal: 100000,
  monthly: 1000,
  years: 15,
  deflation: 3.0,
  expansion: 7.0,
  btcCagr: 25,
  btcVol: 2.0,
};
const state = { ...baseline };
let chartScale = 'linear';

// ---------- Inputs ----------
const inputs = {
  principal: document.getElementById('principal'),
  monthly: document.getElementById('monthly'),
  years: document.getElementById('years'),
  deflation: document.getElementById('deflation'),
  expansion: document.getElementById('expansion'),
  btcCagr: document.getElementById('btc-cagr'),
  btcVol: document.getElementById('btc-vol'),
};
const outs = {
  principal: document.getElementById('principal-out'),
  monthly: document.getElementById('monthly-out'),
  years: document.getElementById('years-out'),
  deflation: document.getElementById('deflation-out'),
  expansion: document.getElementById('expansion-out'),
  btcCagr: document.getElementById('btc-cagr-out'),
  btcVol: document.getElementById('btc-vol-out'),
};

const fmtUSD = (n, opts = {}) => {
  const abs = Math.abs(n);
  if (abs >= 1e12) return `$${(n / 1e12).toFixed(2)}T`;
  if (abs >= 1e9) return `$${(n / 1e9).toFixed(2)}B`;
  if (abs >= 1e6) return `$${(n / 1e6).toFixed(2)}M`;
  if (abs >= 1e3 && !opts.full) {
    const v = n / 1e3;
    const dec = opts.decimals ?? (Math.abs(v) >= 100 ? 0 : 1);
    return `$${v.toFixed(dec)}K`;
  }
  return `$${n.toLocaleString('en-US', { maximumFractionDigits: 0 })}`;
};
const fmtPct = (p, decimals = 1) => `${p >= 0 ? '' : ''}${p.toFixed(decimals)}%`;

function setRangeFill(el) {
  const min = +el.min, max = +el.max, val = +el.value;
  const pct = ((val - min) / (max - min)) * 100;
  el.style.setProperty('--pct', `${pct}%`);
}

function syncFromInputs() {
  state.principal = +inputs.principal.value;
  state.monthly = +inputs.monthly.value;
  state.years = +inputs.years.value;
  state.deflation = +inputs.deflation.value;
  state.expansion = +inputs.expansion.value;
  state.btcCagr = +inputs.btcCagr.value;
  state.btcVol = +inputs.btcVol.value;

  outs.principal.textContent = fmtUSD(state.principal, { full: state.principal < 1e6 });
  outs.monthly.textContent = `$${state.monthly.toLocaleString('en-US')}` + (state.monthly === 0 ? ' (off)' : ' / mo');
  outs.years.textContent = `${state.years} years`;
  outs.deflation.textContent = `${state.deflation.toFixed(1)}% / yr`;
  outs.expansion.textContent = `${state.expansion.toFixed(1)}% / yr`;
  outs.btcCagr.textContent = `${state.btcCagr}% / yr`;
  outs.btcVol.textContent = `${state.btcVol.toFixed(1)}% / yr`;

  Object.values(inputs).forEach(setRangeFill);
}

// ---------- Model ----------
// Monthly cadence so dollar-cost averaging is exact.
function compute() {
  const m = state.expansion / 100;
  const d = state.deflation / 100;
  const r = state.btcCagr / 100;
  const v = state.btcVol / 100;
  const c = state.monthly;
  // Effective fiat inflation against goods basket
  const i = (1 + m) / (1 - d) - 1;
  const rNet = r - v;
  const breakeven = i + v;

  // Convert annual rates to monthly geometric equivalents
  const iM = Math.pow(1 + i, 1 / 12) - 1;
  const gM = Math.pow(1 + rNet, 1 / 12) - 1; // BTC monthly growth (can be negative)

  const totalMonths = state.years * 12;

  // Step the BTC stack month by month: lump sum compounds, then each
  // contribution buys at end of that month and compounds from there.
  // We build a monthly fiat balance (just sums) and BTC balance.
  const monthlyFiat = new Array(totalMonths + 1);
  const monthlyBtc = new Array(totalMonths + 1);
  monthlyFiat[0] = state.principal;
  monthlyBtc[0] = state.principal;
  for (let k = 1; k <= totalMonths; k++) {
    // Fiat: previous balance + new contribution (cash doesn't grow nominally)
    monthlyFiat[k] = monthlyFiat[k - 1] + c;
    // BTC: previous balance grows one month, then contribution is added
    monthlyBtc[k] = monthlyBtc[k - 1] * (1 + gM) + c;
  }

  const series = [];
  for (let t = 0; t <= state.years; t++) {
    const k = t * 12;
    const basket = 1500 * Math.pow(1 + i, t);
    const inflFactor = Math.pow(1 + i, -t);
    const fiatNominal = monthlyFiat[k];
    const fiatReal = fiatNominal * inflFactor;
    const btcNominal = monthlyBtc[k];
    const btcReal = btcNominal * inflFactor;
    const contributed = state.principal + c * 12 * t;
    series.push({ t, basket, fiatNominal, fiatReal, btcNominal, btcReal, contributed });
  }

  const totalContributed = state.principal + c * totalMonths;
  return { i, rNet, breakeven, series, totalContributed };
}

// ---------- KPIs ----------
function renderKpis(model) {
  const last = model.series[model.series.length - 1];
  // Compare against total nominal contributed (fairer than principal alone)
  const denom = model.totalContributed > 0 ? model.totalContributed : 1;
  const fiatChange = (last.fiatReal / denom - 1) * 100;
  const ratio = last.btcReal / Math.max(last.fiatReal, 1);

  document.getElementById('kpi-contributed').textContent = fmtUSD(model.totalContributed, {
    full: model.totalContributed < 1e6,
  });
  const subEl = document.getElementById('kpi-contributed-sub');
  if (state.monthly > 0 && state.principal > 0) {
    subEl.textContent = `${fmtUSD(state.principal, { full: state.principal < 1e6 })} + ${state.years} yrs × $${state.monthly.toLocaleString()}/mo`;
  } else if (state.monthly > 0) {
    subEl.textContent = `${state.years} yrs × $${state.monthly.toLocaleString()}/mo`;
  } else {
    subEl.textContent = `lump sum only — no recurring deposits`;
  }

  document.getElementById('kpi-inflation').textContent = fmtPct(model.i * 100, 2);

  document.getElementById('kpi-fiat-real').textContent = fmtUSD(last.fiatReal, {
    full: last.fiatReal < 1e6,
  });
  const fiatLossEl = document.getElementById('kpi-fiat-loss');
  fiatLossEl.textContent = `${fiatChange >= 0 ? '+' : '−'}${Math.abs(fiatChange).toFixed(1)}% vs contributed`;
  fiatLossEl.className = 'kpi-sub ' + (fiatChange >= 0 ? 'gain' : 'loss');

  document.getElementById('kpi-btc-real').textContent = fmtUSD(last.btcReal);
  const mult = document.getElementById('kpi-btc-multiple');
  if (isFinite(ratio) && ratio > 0 && last.fiatReal > 0) {
    if (ratio >= 1) mult.textContent = `${ratio.toFixed(1)}× the fiat saver`;
    else mult.textContent = `${(1 / ratio).toFixed(2)}× behind the fiat saver`;
  } else {
    mult.textContent = '—';
  }
  const beEl = document.getElementById('kpi-breakeven');
  beEl.textContent = fmtPct(model.breakeven * 100, 2);
}

// ---------- Basket table ----------
function renderTable(model) {
  const tbody = document.querySelector('#basket-table tbody');
  // Show every other year if horizon > 12 to keep compact
  const step = state.years > 12 ? 2 : 1;
  const rows = [];
  for (let idx = 0; idx < model.series.length; idx++) {
    if (idx === 0 || idx === model.series.length - 1 || idx % step === 0) {
      rows.push(model.series[idx]);
    }
  }
  tbody.innerHTML = rows
    .map((row) => {
      const fiatUnits = row.fiatNominal / row.basket;
      const btcUnits = row.btcNominal / row.basket;
      return `<tr>
        <td>Year ${row.t}</td>
        <td>${fmtUSD(row.basket, { full: true, decimals: 0 })}</td>
        <td>${fmtUSD(row.fiatReal, { full: row.fiatReal < 1e6 })}</td>
        <td>${fiatUnits.toFixed(2)}</td>
        <td>${fmtUSD(row.btcReal)}</td>
        <td>${btcUnits.toFixed(2)}</td>
      </tr>`;
    })
    .join('');
}

// ---------- Canvas chart ----------
const canvas = document.getElementById('chart');
const ctx = canvas.getContext('2d');
const tooltipEl = document.getElementById('tooltip');

let lastModel = null;
let chartGeom = null;

function cssVar(name) {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

function setupCanvas() {
  const dpr = window.devicePixelRatio || 1;
  const rect = canvas.getBoundingClientRect();
  canvas.width = rect.width * dpr;
  canvas.height = rect.height * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { w: rect.width, h: rect.height };
}

function niceTicks(min, max, count = 6) {
  const range = max - min;
  if (range <= 0) return [min];
  const rough = range / count;
  const pow = Math.pow(10, Math.floor(Math.log10(rough)));
  const norm = rough / pow;
  let step;
  if (norm < 1.5) step = 1 * pow;
  else if (norm < 3) step = 2 * pow;
  else if (norm < 7) step = 5 * pow;
  else step = 10 * pow;
  const start = Math.floor(min / step) * step;
  const ticks = [];
  for (let v = start; v <= max + step / 2; v += step) ticks.push(v);
  return ticks;
}

function logTicks(min, max) {
  const ticks = [];
  const start = Math.floor(Math.log10(Math.max(min, 1)));
  const end = Math.ceil(Math.log10(max));
  for (let p = start; p <= end; p++) ticks.push(Math.pow(10, p));
  return ticks;
}

function drawSeries(g, points, color, opts = {}) {
  ctx.lineWidth = opts.width ?? 2.5;
  ctx.strokeStyle = color;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  if (opts.dash) ctx.setLineDash(opts.dash);
  ctx.beginPath();
  points.forEach((p, i) => {
    if (i === 0) ctx.moveTo(p.x, p.y);
    else ctx.lineTo(p.x, p.y);
  });
  ctx.stroke();
  ctx.setLineDash([]);

  // Endpoint dot + halo
  if (opts.endLabel) {
    const last = points[points.length - 1];
    ctx.beginPath();
    ctx.fillStyle = color + '33';
    ctx.arc(last.x, last.y, 8, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.fillStyle = color;
    ctx.arc(last.x, last.y, 4, 0, Math.PI * 2);
    ctx.fill();
  }
}

function draw() {
  if (!lastModel) return;
  const { w, h } = setupCanvas();
  const padL = 64, padR = 132, padT = 24, padB = 36;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;

  ctx.clearRect(0, 0, w, h);

  const series = lastModel.series;
  const xMax = state.years;

  const allVals = [];
  series.forEach((s) => {
    allVals.push(s.fiatReal, s.btcReal, s.basket * 100); // scale basket so visible
  });
  // Use raw fiat & btc & contributed for y range
  const yVals = series.flatMap((s) => [s.fiatReal, s.btcReal, s.contributed]);
  let yMin = Math.min(...yVals);
  let yMax = Math.max(...yVals);

  if (chartScale === 'log') {
    yMin = Math.max(yMin, 100);
    // Round bounds to powers of 10 for nicer log axis
    yMin = Math.pow(10, Math.floor(Math.log10(yMin)));
    yMax = Math.pow(10, Math.ceil(Math.log10(yMax)));
  } else {
    // Pad linear scale a bit
    const span = yMax - yMin;
    yMax = yMax + span * 0.08;
    yMin = Math.max(0, yMin - span * 0.04);
  }

  const xToPx = (x) => padL + (x / xMax) * plotW;
  const yToPx = (y) => {
    if (chartScale === 'log') {
      const ly = Math.log10(Math.max(y, yMin));
      const lMin = Math.log10(yMin), lMax = Math.log10(yMax);
      return padT + plotH - ((ly - lMin) / (lMax - lMin)) * plotH;
    }
    return padT + plotH - ((y - yMin) / (yMax - yMin)) * plotH;
  };

  // Grid
  const gridColor = cssVar('--color-divider');
  const textColor = cssVar('--color-text-muted');
  const faintColor = cssVar('--color-text-faint');

  ctx.strokeStyle = gridColor;
  ctx.lineWidth = 1;
  ctx.font = '11px JetBrains Mono, monospace';
  ctx.fillStyle = textColor;

  const yTicks = chartScale === 'log' ? logTicks(yMin, yMax) : niceTicks(yMin, yMax, 5);
  yTicks.forEach((t) => {
    if (t < yMin || t > yMax) return;
    const y = yToPx(t);
    ctx.beginPath();
    ctx.moveTo(padL, y);
    ctx.lineTo(w - padR, y);
    ctx.strokeStyle = gridColor;
    ctx.globalAlpha = 0.6;
    ctx.stroke();
    ctx.globalAlpha = 1;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = textColor;
    ctx.fillText(fmtUSD(t), padL - 10, y);
  });

  // X axis ticks
  const xTickStep = state.years > 14 ? 2 : 1;
  for (let x = 0; x <= state.years; x += xTickStep) {
    const px = xToPx(x);
    ctx.beginPath();
    ctx.strokeStyle = gridColor;
    ctx.globalAlpha = 0.4;
    ctx.moveTo(px, padT);
    ctx.lineTo(px, padT + plotH);
    ctx.stroke();
    ctx.globalAlpha = 1;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillStyle = textColor;
    ctx.fillText(`Y${x}`, px, padT + plotH + 8);
  }

  // Total contributed reference line (sloping up if monthly > 0)
  const contribPts = series.map((s) => ({ x: xToPx(s.t), y: yToPx(Math.max(s.contributed, yMin)) }));
  ctx.strokeStyle = faintColor;
  ctx.globalAlpha = 0.85;
  ctx.setLineDash([2, 4]);
  ctx.lineWidth = 1.25;
  ctx.beginPath();
  contribPts.forEach((p, idx) => {
    if (idx === 0) ctx.moveTo(p.x, p.y);
    else ctx.lineTo(p.x, p.y);
  });
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.globalAlpha = 1;
  // Label at midpoint of the contributed line
  const midIdx = Math.floor(contribPts.length / 2);
  const midPt = contribPts[midIdx];
  if (midPt) {
    ctx.font = '10px JetBrains Mono, monospace';
    ctx.fillStyle = faintColor;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'bottom';
    ctx.fillText('total contributed', midPt.x + 6, midPt.y - 5);
    ctx.font = '11px JetBrains Mono, monospace';
    ctx.textBaseline = 'middle';
  }

  // Series
  const fiatPts = series.map((s) => ({ x: xToPx(s.t), y: yToPx(s.fiatReal) }));
  const btcPts = series.map((s) => ({ x: xToPx(s.t), y: yToPx(s.btcReal) }));

  drawSeries(null, fiatPts, cssVar('--color-fiat'), { width: 2.5, endLabel: true });
  drawSeries(null, btcPts, cssVar('--color-btc'), { width: 3, endLabel: true });

  // End-of-line labels (two lines: name + value)
  const last = series[series.length - 1];
  const drawEndLabel = (label, value, color, anchorY, offsetY = 0) => {
    const lx = xToPx(last.t) + 14;
    const ly = anchorY + offsetY;
    ctx.fillStyle = color;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.font = '600 11px JetBrains Mono, monospace';
    ctx.fillText(label, lx, ly - 7);
    ctx.font = '600 13px JetBrains Mono, monospace';
    ctx.fillText(value, lx, ly + 7);
  };
  let fiatY = yToPx(last.fiatReal);
  let btcY = yToPx(last.btcReal);
  // Push apart if labels would overlap (each block ~24px tall)
  if (Math.abs(btcY - fiatY) < 28) {
    if (btcY < fiatY) { btcY -= 14; fiatY += 14; } else { btcY += 14; fiatY -= 14; }
  }
  drawEndLabel('Fiat', fmtUSD(last.fiatReal, { full: last.fiatReal < 1e6 }), cssVar('--color-fiat'), fiatY);
  drawEndLabel('BTC', fmtUSD(last.btcReal), cssVar('--color-btc'), btcY);

  // Save geometry for hover
  chartGeom = { w, h, padL, padR, padT, padB, plotW, plotH, xToPx, yToPx, xMax };
}

// ---------- Tooltip / hover ----------
function onPointerMove(e) {
  if (!chartGeom || !lastModel) return;
  const rect = canvas.getBoundingClientRect();
  const x = e.clientX - rect.left;
  const y = e.clientY - rect.top;
  if (x < chartGeom.padL || x > chartGeom.w - chartGeom.padR) {
    return hideTooltip();
  }
  const tFrac = (x - chartGeom.padL) / chartGeom.plotW;
  const tIdx = Math.round(tFrac * chartGeom.xMax);
  const point = lastModel.series[Math.max(0, Math.min(lastModel.series.length - 1, tIdx))];
  if (!point) return hideTooltip();

  // Redraw, then overlay hover guide
  draw();
  const px = chartGeom.xToPx(point.t);
  ctx.strokeStyle = cssVar('--color-text-faint');
  ctx.setLineDash([3, 4]);
  ctx.beginPath();
  ctx.moveTo(px, chartGeom.padT);
  ctx.lineTo(px, chartGeom.padT + chartGeom.plotH);
  ctx.stroke();
  ctx.setLineDash([]);
  // Crosshair dots
  [
    { y: point.fiatReal, color: cssVar('--color-fiat') },
    { y: point.btcReal, color: cssVar('--color-btc') },
  ].forEach((s) => {
    const py = chartGeom.yToPx(s.y);
    ctx.beginPath();
    ctx.fillStyle = cssVar('--color-bg');
    ctx.arc(px, py, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.fillStyle = s.color;
    ctx.arc(px, py, 3.5, 0, Math.PI * 2);
    ctx.fill();
  });

  tooltipEl.hidden = false;
  tooltipEl.innerHTML = `
    <h4>Year ${point.t}</h4>
    <ul>
      <li><span><span class="dot" style="display:inline-block;width:8px;height:8px;border-radius:50%;background:${cssVar('--color-fiat')}"></span>Fiat real</span><b>${fmtUSD(point.fiatReal, { full: point.fiatReal < 1e6 })}</b></li>
      <li><span><span class="dot" style="display:inline-block;width:8px;height:8px;border-radius:50%;background:${cssVar('--color-btc')}"></span>BTC real</span><b>${fmtUSD(point.btcReal)}</b></li>
      <li><span><span class="dot" style="display:inline-block;width:8px;height:8px;border-radius:50%;background:${cssVar('--color-text-faint')}"></span>Contributed</span><b>${fmtUSD(point.contributed, { full: point.contributed < 1e6 })}</b></li>
      <li><span><span class="dot" style="display:inline-block;width:8px;height:8px;border-radius:50%;background:${cssVar('--color-goods')}"></span>Basket</span><b>${fmtUSD(point.basket, { full: true })}</b></li>
    </ul>
  `;

  // Position tooltip
  const wrap = tooltipEl.parentElement.getBoundingClientRect();
  const tipW = tooltipEl.offsetWidth;
  const tipH = tooltipEl.offsetHeight;
  let left = px + 14;
  if (left + tipW > chartGeom.w - 8) left = px - tipW - 14;
  let top = Math.min(point.fiatReal > point.btcReal ? chartGeom.yToPx(point.btcReal) : chartGeom.yToPx(point.fiatReal), chartGeom.h - tipH - 8) - tipH / 2;
  top = Math.max(8, top);
  tooltipEl.style.left = left + 'px';
  tooltipEl.style.top = top + 'px';
}
function hideTooltip() {
  tooltipEl.hidden = true;
  draw();
}

canvas.addEventListener('pointermove', onPointerMove);
canvas.addEventListener('pointerleave', hideTooltip);

// ---------- Wiring ----------
function update() {
  syncFromInputs();
  lastModel = compute();
  renderKpis(lastModel);
  renderTable(lastModel);
  draw();
}

Object.values(inputs).forEach((el) => {
  el.addEventListener('input', update);
});

document.querySelectorAll('.chart-toggle button').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.chart-toggle button').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    chartScale = btn.dataset.scale;
    draw();
  });
});

document.getElementById('reset-btn').addEventListener('click', () => {
  Object.entries(baseline).forEach(([k, val]) => {
    const map = { btcCagr: 'btc-cagr', btcVol: 'btc-vol' };
    const id = map[k] || k;
    const el = document.getElementById(id);
    if (el) el.value = val;
  });
  update();
});

window.addEventListener('resize', () => draw());

// Initial render
update();

// ============================================================
// M2 vs GDP chart (1985–2025, indexed to 1985 = 100)
// ============================================================
// Approximate annual values from FRED (M2SL, GDP). Indexed to 1985 = 100.
// Source values rounded for clarity; this is a directional picture.
const m2gdpData = {
  // year: [m2_index, gdp_index]
  1985: [100, 100],
  1990: [127, 137],
  1995: [144, 173],
  2000: [180, 224],
  2005: [231, 286],
  2008: [276, 329],
  2010: [314, 327],
  2012: [355, 362],
  2015: [415, 408],
  2018: [482, 472],
  2020: [590, 510],
  2021: [705, 565],
  2022: [726, 615],
  2023: [722, 654],
  2024: [738, 695],
  2025: [768, 720],
};

const m2gdpCanvas = document.getElementById('m2gdp-chart');
if (m2gdpCanvas) {
  const ctx2 = m2gdpCanvas.getContext('2d');

  function drawM2GDP() {
    const dpr = window.devicePixelRatio || 1;
    const rect = m2gdpCanvas.getBoundingClientRect();
    m2gdpCanvas.width = rect.width * dpr;
    m2gdpCanvas.height = rect.height * dpr;
    ctx2.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx2.clearRect(0, 0, rect.width, rect.height);

    const isNarrowEarly = rect.width < 520;
    const padL = 48, padR = isNarrowEarly ? 44 : 56, padT = 18, padB = 36;
    const w = rect.width, h = rect.height;
    const innerW = w - padL - padR;
    const innerH = h - padT - padB;

    const years = Object.keys(m2gdpData).map(Number).sort((a, b) => a - b);
    const yMin = 1985, yMax = 2025;
    const allVals = years.flatMap((yr) => m2gdpData[yr]);
    const vMin = 100;
    const vMax = Math.max(...allVals) * 1.05;

    const xToPx = (yr) => padL + ((yr - yMin) / (yMax - yMin)) * innerW;
    const yToPx = (v) => padT + (1 - (v - vMin) / (vMax - vMin)) * innerH;

    const cssVar = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    const colDivider = cssVar('--color-divider');
    const colMuted = cssVar('--color-text-muted');
    const colFaint = cssVar('--color-text-faint');
    const colBtc = cssVar('--color-btc');
    const colFiat = cssVar('--color-fiat');
    const colPrimary = cssVar('--color-primary');

    // Y-grid (every 200)
    ctx2.strokeStyle = colDivider;
    ctx2.lineWidth = 1;
    ctx2.font = '11px JetBrains Mono, monospace';
    ctx2.fillStyle = colFaint;
    ctx2.textAlign = 'right';
    ctx2.textBaseline = 'middle';
    for (let v = 100; v <= vMax; v += 200) {
      const y = yToPx(v);
      ctx2.beginPath();
      ctx2.moveTo(padL, y);
      ctx2.lineTo(w - padR, y);
      ctx2.stroke();
      ctx2.fillText(v.toString(), padL - 8, y);
    }

    // X-axis labels
    ctx2.textAlign = 'center';
    ctx2.textBaseline = 'top';
    [1985, 1995, 2005, 2015, 2025].forEach((yr) => {
      ctx2.fillText(yr.toString(), xToPx(yr), h - padB + 10);
    });

    // GDP line (gold/primary)
    ctx2.strokeStyle = colPrimary;
    ctx2.lineWidth = 2;
    ctx2.beginPath();
    years.forEach((yr, i) => {
      const x = xToPx(yr);
      const y = yToPx(m2gdpData[yr][1]);
      if (i === 0) ctx2.moveTo(x, y);
      else ctx2.lineTo(x, y);
    });
    ctx2.stroke();

    // M2 line (fiat teal) - drawn on top
    ctx2.strokeStyle = colFiat;
    ctx2.lineWidth = 2.5;
    ctx2.beginPath();
    years.forEach((yr, i) => {
      const x = xToPx(yr);
      const y = yToPx(m2gdpData[yr][0]);
      if (i === 0) ctx2.moveTo(x, y);
      else ctx2.lineTo(x, y);
    });
    ctx2.stroke();

    const isNarrow = isNarrowEarly;

    // 2008 marker (skip on narrow)
    if (!isNarrow) {
      const x2008 = xToPx(2008);
      ctx2.strokeStyle = colFaint;
      ctx2.setLineDash([3, 4]);
      ctx2.lineWidth = 1;
      ctx2.beginPath();
      ctx2.moveTo(x2008, padT);
      ctx2.lineTo(x2008, h - padB);
      ctx2.stroke();
      ctx2.setLineDash([]);
      ctx2.fillStyle = colMuted;
      ctx2.textAlign = 'left';
      ctx2.textBaseline = 'top';
      ctx2.fillText('2008 GFC', x2008 + 6, padT + 4);
    }

    // 2020 marker — always, but only label on wider screens
    const x2020 = xToPx(2020);
    ctx2.strokeStyle = colFaint;
    ctx2.setLineDash([3, 4]);
    ctx2.beginPath();
    ctx2.moveTo(x2020, padT);
    ctx2.lineTo(x2020, h - padB);
    ctx2.stroke();
    ctx2.setLineDash([]);
    if (!isNarrow) {
      ctx2.fillStyle = colMuted;
      ctx2.textAlign = 'left';
      ctx2.textBaseline = 'top';
      ctx2.fillText('COVID', x2020 + 6, padT + 4);
    }

    // End-of-line labels — placed to the LEFT of the final point to avoid clipping
    const lastYr = years[years.length - 1];
    const m2End = m2gdpData[lastYr][0];
    const gdpEnd = m2gdpData[lastYr][1];
    const xEnd = xToPx(lastYr);

    // Draw small terminal dots
    ctx2.fillStyle = colFiat;
    ctx2.beginPath(); ctx2.arc(xEnd, yToPx(m2End), 3, 0, Math.PI * 2); ctx2.fill();
    ctx2.fillStyle = colPrimary;
    ctx2.beginPath(); ctx2.arc(xEnd, yToPx(gdpEnd), 3, 0, Math.PI * 2); ctx2.fill();

    ctx2.font = '600 11px JetBrains Mono, monospace';
    ctx2.textAlign = 'left';
    ctx2.textBaseline = 'middle';
    // Position labels to the right of the endpoint
    let m2LabelY = yToPx(m2End);
    let gdpLabelY = yToPx(gdpEnd);
    // Ensure at least 14px gap between them
    if (gdpLabelY - m2LabelY < 14) {
      const mid = (m2LabelY + gdpLabelY) / 2;
      m2LabelY = mid - 7;
      gdpLabelY = mid + 7;
    }
    m2LabelY = Math.max(padT + 6, m2LabelY);
    gdpLabelY = Math.min(h - padB - 4, gdpLabelY);
    ctx2.fillStyle = colFiat;
    ctx2.fillText('M2', xEnd + 6, m2LabelY);
    ctx2.fillStyle = colPrimary;
    ctx2.fillText('GDP', xEnd + 6, gdpLabelY);
  }

  drawM2GDP();
  window.addEventListener('resize', drawM2GDP);

  // Re-draw when theme toggles (colors change)
  const observer = new MutationObserver(() => drawM2GDP());
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
}
