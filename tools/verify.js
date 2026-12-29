/*
 * verify.js — index.html을 실제 Chrome(headless)에서 열어
 *   1) 심어 둔 자료가 원본 CSV(한국수자원공사, 2025년)와 같은지, 좌표가 facility-coords.json과 같은지
 *   2) 정수장 39곳을 선택 상자 클릭으로 바꿀 때 화면 값이 CSV와 같은지
 *   3) 12개월 탁도 점의 좌표·툴팁(채수일·탁도)이 CSV와 같은지
 *   4) 아래 지도: 점 39곳(본토 30 + 수도권 확대 9)의 위치·색·설명, 실제 마우스 클릭으로 정수장 바꾸기, 호버 툴팁, 키보드 이동·선택
 *   5) 빈칸(자료 없음)·기준 초과 같은 합성 자료에서 상태 표시가 맞는지
 *   6) 1280px 배치(지도 카드는 아래에 붙고 세로 스크롤 허용)와 작은 창(960×600)에서의 동작
 * 를 확인한다. 외부 패키지 없이 Node.js 기본 모듈과 설치된 Chrome만 쓴다.
 *
 * 사용법:  node tools/verify.js
 */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const { pathToFileURL } = require('url');

const ROOT = path.resolve(__dirname, '..');
const CSV_PATH = path.join(ROOT, 'dashboard-materials', '한국수자원공사_법정수질검사결과_먹는물_정수장_2025년.csv');
const COORDS_PATH = path.join(__dirname, 'facility-coords.json');
const OUTLINE_PATH = path.join(__dirname, 'map-outline.json');
const HTML_PATH = path.join(ROOT, 'index.html');
const SHOT_PATH = path.join(__dirname, 'verify-screenshot.png');
const PORT = 9333;
const CHROME_CANDIDATES = [
  process.env.CHROME_PATH,
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe'
].filter(Boolean);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ------------------------------------------------------------------
// 1. 원본 CSV → 기대값 (화면 코드와 별개로 DESIGN.md·PDF 기준을 다시 구현)
// ------------------------------------------------------------------
function parseCsv(text) {
  if (text.charCodeAt(0) === 0xFEFF) text = text.slice(1);
  const records = [];
  let record = [], field = '', inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"') { if (text[i + 1] === '"') { field += '"'; i++; } else inQuotes = false; }
      else field += c;
    } else if (c === '"') inQuotes = true;
    else if (c === ',') { record.push(field); field = ''; }
    else if (c === '\n') { record.push(field); field = ''; records.push(record); record = []; }
    else if (c !== '\r') field += c;
  }
  if (field.length > 0 || record.length > 0) { record.push(field); records.push(record); }
  return records.filter((r) => r.length > 1 || (r.length === 1 && r[0] !== ''));
}

const FIELDS = ['ym', 'date', 'ph', 'turb', 'cl', 'coli1', 'coli2', 'bac', 'hard', 'odor', 'taste', 'thm'];
const COLUMNS = ['검사연월', '채수일자', '수소이온농도', '탁도', '잔류염소', '총대장균군', '대장균_분원성대장균군', '일반세균', '경도', '냄새', '맛', '총트리할로메탄'];
const MISSING = '자료 없음';
const NODETECT = '불검출';
const NO_RESULT = '결과 없음';
const GEO = { w: 757, h: 150, left: 48, right: 745, top: 18, bottom: 120 };
// 비교 항목 5개(화면 코드와 같은 값): CSV 열 이름·행 인덱스·화면 이름·단위·소수 자릿수·먹는물 기준
const COMPARE_ITEMS = [
  { col: '탁도', idx: 3, name: '탁도', unit: 'NTU', digits: 2, limit: '0.5 NTU 이하', fixed: null },
  { col: '총트리할로메탄', idx: 11, name: '총트리할로메탄', unit: 'mg/L', digits: 3, limit: '0.1 mg/L 이하', fixed: null },
  { col: '잔류염소', idx: 4, name: '잔류염소', unit: 'mg/L', digits: 2, limit: '4.0 mg/L 이하', fixed: null },
  { col: '수소이온농도', idx: 2, name: 'pH', unit: '', digits: 1, limit: '5.8~8.5', fixed: { min: 5.8, max: 8.5, ticks: [6.0, 6.5, 7.0, 7.5, 8.0, 8.5] } },
  { col: '경도', idx: 8, name: '경도', unit: 'mg/L', digits: 0, limit: '300 mg/L 이하', fixed: null }
];
const CHART_COLORS = { a: '#416CB7', b: '#D9772B', median: '#8A94A6' };
const CHART_MEDIAN_LABEL = '39곳 중앙값';
// 지도 설정(화면 코드 MAPS와 같은 값). 원통도법: x=(경도-lonMin)*kx, y=(latMax-위도)*ky
const MAP_CFG = {
  main: { lonMin: 125.48, latMax: 38.95, kx: 58.1, ky: 72.1, w: 270, h: 440 },
  metro: { lonMin: 126.7414, latMax: 37.70, kx: 667.57, ky: 840, w: 372, h: 420 }
};
const MAP_SPREAD = { dist: 11, radius: 9 };
const STATUS_COLOR = { ok: '#009966', exceed: '#E7000B', missing: '#A3A3A3' };
const STATUS_CSS = { ok: 'rgb(0, 153, 102)', exceed: 'rgb(231, 0, 11)', missing: 'rgb(163, 163, 163)' };

function isBlank(v) { return v === null || v === undefined || String(v).trim() === ''; }
function toNumber(v) { if (isBlank(v)) return null; const n = Number(String(v).trim()); return Number.isFinite(n) ? n : null; }
function clamp(n, lo, hi) { return Math.min(hi, Math.max(lo, n)); }
function fmt(n) { return String(Math.round(n * 100) / 100); }
// 브라우저는 style.width의 "12.00%"를 "12%"로 정규화해 돌려준다 → 같은 표기로 맞춘다
function pct(s) { return s.replace(/(\.\d*?)0+%$/, '$1%').replace(/\.%$/, '%'); }
function facilityLabel(name) { return /정수장$/.test(name) ? name : name + ' 정수장'; }
function dashDate(d) { return isBlank(d) ? MISSING : String(d).replace(/-/g, '.'); }
function ymLabel(ym) { const m = /^(\d{4})-(\d{2})$/.exec(String(ym || '')); return m ? m[1] + '년 ' + parseInt(m[2], 10) + '월' : MISSING; }
function monthLabel(ym) { const m = /^(\d{4})-(\d{2})$/.exec(String(ym || '')); return m ? parseInt(m[2], 10) + '월' : MISSING; }
function statusText(s) { return s === 'ok' ? '기준 이내' : s === 'exceed' ? '기준 초과' : MISSING; }
function judgeRange(v, min, max) { const n = toNumber(v); if (n === null) return 'missing'; if (min !== null && n < min) return 'exceed'; if (max !== null && n > max) return 'exceed'; return 'ok'; }
function judgeEquals(v, expected) { if (isBlank(v)) return 'missing'; return String(v).trim() === expected ? 'ok' : 'exceed'; }
function judgeColi(a, b) {
  const aMissing = isBlank(a), bMissing = isBlank(b);
  if ((!aMissing && String(a).trim() !== NODETECT) || (!bMissing && String(b).trim() !== NODETECT)) return 'exceed';
  if (!aMissing && !bMissing) return 'ok';
  return 'missing';
}
// ---- 비교·차트 기대값(화면 코드와 독립으로 같은 규칙을 다시 구현) ----
let EXPECTED = null;
function medianExp(month, item) {
  const vals = [];
  EXPECTED.facilities.forEach((f) => f.rows.forEach((r) => {
    if (r[0] === month) { const v = toNumber(r[item.idx]); if (v !== null) vals.push(v); }
  }));
  if (!vals.length) return null;
  vals.sort((a, b) => a - b);
  const mid = Math.floor(vals.length / 2);
  return vals.length % 2 ? vals[mid] : (vals[mid - 1] + vals[mid]) / 2;
}
function roundToExp(n, digits) { return Number(Number(n).toFixed(digits)); }
function diffTextExp(value, median, digits) {
  const v = toNumber(value), m = toNumber(median);
  if (v === null || m === null) return NO_RESULT;
  const d = roundToExp(roundToExp(v, digits) - roundToExp(m, digits), digits);
  if (d === 0) return '중앙값과 같음';
  return Math.abs(d).toFixed(digits) + (d > 0 ? ' 높음' : ' 낮음');
}
function compareLineExp(value, median, digits) {
  const m = toNumber(median);
  if (m === null) return '수자원공사 39곳 중앙값 ' + NO_RESULT;
  const mText = m.toFixed(digits);
  const d = diffTextExp(value, m, digits);
  if (d === NO_RESULT) return '수자원공사 39곳 중앙값 ' + mText + ' · ' + NO_RESULT;
  if (d === '중앙값과 같음') return '수자원공사 39곳 중앙값 ' + mText + '과 같음';
  return '수자원공사 39곳 중앙값 ' + mText + '보다 ' + d;
}
function valueTextExp(v, item) {
  if (v === null || v === undefined) return NO_RESULT;
  return Number(v).toFixed(item.digits) + (item.unit ? ' ' + item.unit : '');
}
function tableRowsExp(fac, bFac) {
  const ym = fac.rows[fac.rows.length - 1][0];
  const bRow = bFac ? (bFac.rows.find((r) => r[0] === ym) || null) : null;
  return COMPARE_ITEMS.map((it) => {
    const cell = (v) => (v === null ? NO_RESULT : Number(v).toFixed(it.digits) + (it.unit ? ' ' + it.unit : ''));
    const row = [it.name, cell(toNumber(fac.rows[fac.rows.length - 1][it.idx]))];
    if (bFac) row.push(cell(bRow ? toNumber(bRow[it.idx]) : null));
    row.push(cell(medianExp(ym, it)));
    row.push(it.limit);
    return row;
  });
}
function decimalsOfExp(x) {
  const s = String(x);
  if (s.indexOf('e') >= 0) { const m = /e-(\d+)$/.exec(s); return m ? parseInt(m[1], 10) : 0; }
  const i = s.indexOf('.');
  return i < 0 ? 0 : s.length - i - 1;
}
function niceStepExp(yMax, digits) {
  const raw = yMax / 5;
  if (!(raw > 0)) return null;
  const mag = Math.pow(10, Math.floor(Math.log(raw) / Math.LN10 + 1e-9));
  const mults = [1, 2, 2.5, 5, 10];
  let best = null;
  for (let k = 0; k < mults.length; k++) {
    const cand = Number((mults[k] * mag).toPrecision(12));
    if (decimalsOfExp(cand) > digits) continue;
    const count = Math.floor(yMax / cand + 1e-9) + 1;
    if (count < 3 || count > 6) continue;
    const score = Math.abs(count - 5);
    if (!best || score < best.score) best = { step: cand, score };
  }
  return best ? best.step : null;
}
function chartScaleExp(item, values) {
  if (item.fixed) return { min: item.fixed.min, max: item.fixed.max, ticks: item.fixed.ticks.slice() };
  let max = null;
  for (const v of values) if (v !== null && (max === null || v > max)) max = v;
  const yMax = max === null || !(max > 0) ? 1 : max * 1.25;
  const step = niceStepExp(yMax, item.digits);
  let ticks = [];
  if (step) for (let k = 0; k * step <= yMax + 1e-9 && ticks.length < 10; k++) ticks.push(Number((k * step).toPrecision(12)));
  else ticks = [0, Number((yMax / 2).toFixed(item.digits)), Number(yMax.toFixed(item.digits))];
  return { min: 0, max: yMax, ticks };
}
function yAtExp(v, scale) {
  const t = (clamp(v, scale.min, scale.max) - scale.min) / (scale.max - scale.min);
  return GEO.bottom - t * (GEO.bottom - GEO.top);
}
function tickLabelExp(t, item) { return item.fixed ? t.toFixed(1) : String(Number(t.toFixed(item.digits))); }

// 차트 한 벌의 기대값(월별 값·y좌표·눈금·범례·점·툴팁·설명문). bFac이 null이면 B 선 없음.
function chartModel(fac, item, bFac) {
  const n = fac.rows.length;
  const step = n > 1 ? (GEO.right - GEO.left) / (n - 1) : 0;
  const months = fac.rows.map((r, i) => {
    const bRow = bFac ? (bFac.rows.find((x) => x[0] === r[0]) || null) : null;
    return { i, ym: r[0], date: r[1], month: monthLabel(r[0]), x: GEO.left + step * i, a: toNumber(r[item.idx]), b: bRow ? toNumber(bRow[item.idx]) : null, median: medianExp(r[0], item) };
  });
  const visible = [];
  months.forEach((m) => { [m.a, m.b, m.median].forEach((v) => { if (v !== null) visible.push(v); }); });
  const scale = chartScaleExp(item, visible);
  months.forEach((m) => {
    m.ys = { a: m.a === null ? null : yAtExp(m.a, scale), b: m.b === null ? null : yAtExp(m.b, scale), median: m.median === null ? null : yAtExp(m.median, scale) };
    const ys = [m.ys.a, m.ys.b, m.ys.median].filter((y) => y !== null);
    m.topY = ys.length ? Math.min.apply(null, ys) : null;
  });
  const series = [{ id: 'a', name: facilityLabel(fac.name), color: CHART_COLORS.a, dashed: false }];
  if (bFac) series.push({ id: 'b', name: facilityLabel(bFac.name), color: CHART_COLORS.b, dashed: false });
  series.push({ id: 'median', name: CHART_MEDIAN_LABEL, color: CHART_COLORS.median, dashed: true });
  const drawOrder = series.slice().reverse(); // 그리는 순서(뒤 → 앞)
  const ticks = scale.ticks.map((t) => tickLabelExp(t, item));
  const desc = (function () { const a = fac.rows[0][0], b = fac.rows[n - 1][0]; return (a.slice(0, 4) === b.slice(0, 4) ? a.slice(0, 4) + '년 ' + monthLabel(a) + '~' + monthLabel(b) : ymLabel(a) + '~' + ymLabel(b)) + ' · 먹는물 기준 ' + item.limit; })();
  const aria = item.name + ' 12개월 변화 그래프. ' + series.map((s) => s.name).join(', ') + '의 ' + item.name + ' 월별 값, ' + months[0].ym + '부터 ' + months[n - 1].ym + '까지.';
  const points = months.map((m) => ({
    ym: m.ym, date: m.date, x: fmt(m.x),
    aria: [ymLabel(m.ym)].concat(series.map((s) => s.name + ' ' + item.name + ' ' + (m[s.id] === null ? NO_RESULT : valueTextExp(m[s.id], item)))).join(', '),
    dots: drawOrder.filter((s) => m.ys[s.id] !== null).map((s) => ({ series: s.id, cx: fmt(m.x), cy: fmt(m.ys[s.id]), fill: s.color, r: '3', stroke: '#FFFFFF', sw: '1' }))
  }));
  const tips = months.map((m) => ({
    title: ymLabel(m.ym),
    lines: [['채수일', isBlank(m.date) ? MISSING : String(m.date)]].concat(series.map((s) => [s.name, valueTextExp(m[s.id], item)]))
  }));
  const segments = {};
  drawOrder.forEach((s) => {
    let cur = 0; const runs = [];
    months.forEach((m) => { if (m.ys[s.id] === null) { if (cur) runs.push(cur); cur = 0; } else cur++; });
    if (cur) runs.push(cur);
    segments[s.id] = { runs, drawn: runs.filter((c) => c >= 2).length };
  });
  return { months, scale, series, drawOrder, ticks, desc, aria, points, tips, segments, step };
}
function compareItemExp(colOrName) { return COMPARE_ITEMS.find((it) => it.col === colOrName || it.name === colOrName) || null; }
// 화면의 차트 선 목록(그리는 순서: 뒤 → 앞)과 채운 영역(A만) 기대값
function expectChartPaths(cm) {
  const out = [];
  cm.drawOrder.forEach((s) => { for (let i = 0; i < cm.segments[s.id].drawn; i++) out.push({ series: s.id, stroke: s.color, w: '2', dash: s.dashed ? '6 4' : null }); });
  return out;
}
function expectChartAreas(cm) {
  const out = [];
  for (let i = 0; i < cm.segments.a.drawn; i++) out.push({ fill: CHART_COLORS.a, opacity: '0.1', stroke: 'none' });
  return out;
}
// 차트 항목 버튼 5개의 aria-pressed 상태
function tabsExp(active) {
  return COMPARE_ITEMS.map((it) => it.col + '=' + (it.col === active ? 'true' : 'false'));
}
// "비교할 정수장" 목록: 첫 항목 "비교 안 함", 나머지는 A를 뺀 정수장 이름 가나다순
function compareOptionsExp(facName) {
  return [{ value: '', label: '비교 안 함' }].concat(
    EXPECTED.facilities.map((f) => f.name).filter((n) => n !== facName).sort((a, b) => a.localeCompare(b, 'ko')).map((n) => ({ value: n, label: facilityLabel(n) }))
  );
}
// 합성 자료(빈칸·기준 초과·경계값) 행: pageSynthetic 안에서 만드는 것과 같은 값(12개월 × 11칸 → 총트리할로메탄 없음)
function syntheticRowsExp() {
  const mk = (o) => {
    const row = ['2025-01', '2025-01-06', '7.1', '0.07', '0.80', '불검출', '불검출', '0', '60', '적합', '적합'];
    for (const k in o) row[Number(k)] = o[k];
    return row;
  };
  const rows = [];
  for (let m = 1; m <= 12; m++) {
    const ym = '2025-' + String(m).padStart(2, '0');
    rows.push(mk({ 0: ym, 1: ym + '-05' }));
  }
  rows[0] = ['2025-01', '', '', '', '0.50', '불검출', '', '', '', '', ''];
  rows[1] = ['2025-02', '2025-02-05', '8.6', '0.51', '4.1', '검출', '불검출', '101', '301', '부적합', '적합'];
  rows[2] = ['2025-03', '2025-03-05', '5.8', '0.5', '4.0', '불검출', '불검출', '100', '300', '적합', '적합'];
  rows[3] = ['2025-04', '2025-04-05', '5.79', '0.00', '0.00', '불검출', '불검출', '0', '0', '적합', '적합'];
  rows[6] = ['2025-07', '2025-07-05', '7.1', '', '0.80', '불검출', '불검출', '0', '60', '적합', '적합'];
  rows[7] = ['2025-08', '2025-08-05', '7.1', '', '0.80', '불검출', '불검출', '0', '60', '적합', '적합'];
  return rows;
}
function inMetroExp(f) {
  const m = MAP_CFG.metro;
  return f.lon >= m.lonMin && f.lon <= m.lonMin + m.w / m.kx && f.lat <= m.latMax && f.lat >= m.latMax - m.h / m.ky;
}
function projectExp(cfg, lon, lat) { return { x: (lon - cfg.lonMin) * cfg.kx, y: (cfg.latMax - lat) * cfg.ky }; }

const OTHER_DEFS = [
  { idx: 7, name: '일반세균', unit: 'CFU/mL', judge: (v) => judgeRange(v, 0, 100) },
  { idx: 8, name: '경도', unit: 'mg/L', judge: (v) => judgeRange(v, 0, 300) },
  { idx: 9, name: '냄새', unit: '', judge: (v) => judgeEquals(v, '적합') },
  { idx: 10, name: '맛', unit: '', judge: (v) => judgeEquals(v, '적합') }
];

function buildExpected() {
  const records = parseCsv(fs.readFileSync(CSV_PATH, 'utf8'));
  const header = records[0];
  const idx = Object.fromEntries(header.map((h, i) => [h, i]));
  const rows = records.slice(1);
  const kw = rows.filter((r) => r[idx['수도사업자']] === '한국수자원공사' && r[idx['검사연월']].startsWith('2025-'));
  const map = new Map();
  for (const r of kw) {
    const name = r[idx['시설명']];
    if (!map.has(name)) map.set(name, { name, cap: r[idx['시설용량']], loc: r[idx['소재지']], src: r[idx['수원']], rows: [] });
    map.get(name).rows.push(COLUMNS.map((c) => r[idx[c]]));
  }
  const facilities = [...map.values()];
  facilities.forEach((f) => f.rows.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)));
  facilities.sort((a, b) => (Number(b.cap) - Number(a.cap)) || a.name.localeCompare(b.name, 'ko'));
  const coords = JSON.parse(fs.readFileSync(COORDS_PATH, 'utf8'));
  const coordByName = new Map(coords.items.map((c) => [c.name, c]));
  facilities.forEach((f) => { const c = coordByName.get(f.name); f.lat = c.lat; f.lon = c.lon; });
  return { totalRows: rows.length, columns: header.length, kwRows: kw.length, facilities };
}

function expectedView(fac) {
  const latest = fac.rows[fac.rows.length - 1];
  const ph = latest[2], turb = latest[3], cl = latest[4], coli1 = latest[5], coli2 = latest[6];
  const phS = judgeRange(ph, 5.8, 8.5), turbS = judgeRange(turb, 0, 0.5), clS = judgeRange(cl, 0, 4.0), coliS = judgeColi(coli1, coli2);
  const items = [phS, turbS, clS, coliS];
  const okCount = items.filter((s) => s === 'ok').length;
  const exceedCount = items.filter((s) => s === 'exceed').length;
  const missingCount = items.filter((s) => s === 'missing').length;
  const anyExceed = exceedCount > 0, anyMissing = missingCount > 0;
  const parts = [ymLabel(latest[0]) + ' 검사', facilityLabel(fac.name)];
  if (!isBlank(fac.loc)) parts.push(fac.loc);
  parts.push(isBlank(fac.src) ? '수원 ' + MISSING : '수원 ' + fac.src);
  const summaryText = '기준 이내 ' + okCount + '/4' + (exceedCount ? ' · 기준 초과 ' + exceedCount : '') + (missingCount ? ' · 자료 없음 ' + missingCount : '');
  const summaryStatus = anyExceed ? 'exceed' : anyMissing ? 'missing' : 'ok';
  const phN = toNumber(ph), turbN = toNumber(turb), clN = toNumber(cl);
  const v = {
    selected: fac.name,
    label: facilityLabel(fac.name),
    ym: latest[0],
    summary: { status: summaryStatus, text: summaryText },
    date: dashDate(latest[1]),
    verdictTitle: okCount === 4 ? '검사한 4개 항목 모두 기준 이내입니다' : '4개 항목 중 ' + okCount + '개가 기준 이내입니다',
    verdictDetail: parts.join(' · '),
    verdictStatus: summaryStatus,
    ph: { value: isBlank(ph) ? MISSING : ph, badge: statusText(phS), status: phS, dotLeft: phN === null ? '0%' : pct((clamp((phN - 5.8) / (8.5 - 5.8), 0, 1) * 100).toFixed(2) + '%'), dotHidden: phN === null },
    turb: { value: isBlank(turb) ? MISSING : turb, unitHidden: isBlank(turb), badge: statusText(turbS), status: turbS, fill: turbN === null ? '0%' : pct((clamp(turbN / 0.5, 0, 1) * 100).toFixed(2) + '%') },
    cl: { value: isBlank(cl) ? MISSING : cl, unitHidden: isBlank(cl), badge: statusText(clS), status: clS, fill: clN === null ? '0%' : pct((clamp(clN / 4.0, 0, 1) * 100).toFixed(2) + '%') },
    coli: { value: coliS === 'exceed' ? '검출' : coliS === 'ok' ? NODETECT : MISSING, badge: statusText(coliS), status: coliS },
    other: OTHER_DEFS.map((d) => {
      const raw = latest[d.idx];
      const s = d.judge(raw);
      return { name: d.name, value: isBlank(raw) ? MISSING : raw + (d.unit ? ' ' + d.unit : ''), status: s, raw: isBlank(raw) ? '' : raw, icon: 'other-check ' + (s === 'ok' ? 'is-ok' : s === 'exceed' ? 'is-exceed' : 'is-missing') };
    }),
    chartDesc: '2025년 1월~12월 · 먹는물 기준 0.5 NTU 이하',
    otherDesc: ymLabel(latest[0]) + ' 검사',
    chartFacility: fac.name,
    // 기존 카드 아래 비교 한 줄(수소이온농도·탁도·잔류염소)
    phLine: compareLineExp(ph, medianExp(latest[0], compareItemExp('수소이온농도')), 1),
    turbLine: compareLineExp(turb, medianExp(latest[0], compareItemExp('탁도')), 2),
    clLine: compareLineExp(cl, medianExp(latest[0], compareItemExp('잔류염소')), 2),
    compareHead: ['항목', facilityLabel(fac.name), '39곳 중앙값', '먹는물 기준'], // '비교 안 함'일 때(B 열 숨김)
    compareRows: tableRowsExp(fac, null),
    compareDesc: ymLabel(latest[0]) + ' 검사 · 한국수자원공사 정수장 39곳 중앙값과 나란히 비교합니다',
    legend: [facilityLabel(fac.name), CHART_MEDIAN_LABEL],
    // 지도 카드 왼쪽 '지금 보고 있는 정수장' 칸과 점 설명
    mapInfo: {
      name: facilityLabel(fac.name),
      loc: isBlank(fac.loc) ? '소재지 자료 없음' : '소재지 ' + fac.loc,
      src: isBlank(fac.src) ? '수원 자료 없음' : '수원 ' + fac.src,
      date: '최근 검사 ' + ymLabel(latest[0]),
      status: summaryText,
      dot: STATUS_CSS[summaryStatus]
    },
    markerLabel: facilityLabel(fac.name) + ', ' + ymLabel(latest[0]) + ' 검사, ' + summaryText,
    tip: { title: facilityLabel(fac.name), lines: [['최근 검사', ymLabel(latest[0])], ['판정', summaryText]] }
  };
  return v;
}

// ------------------------------------------------------------------
// 2. CDP (Chrome DevTools Protocol) 연결
// ------------------------------------------------------------------
class CDP {
  constructor(wsUrl) { this.wsUrl = wsUrl; this.id = 0; this.pending = new Map(); this.handlers = new Map(); }
  connect() {
    return new Promise((resolve, reject) => {
      this.ws = new WebSocket(this.wsUrl);
      this.ws.onopen = () => resolve();
      this.ws.onerror = () => reject(new Error('CDP WebSocket 연결 실패'));
      this.ws.onmessage = (ev) => {
        const msg = JSON.parse(ev.data);
        if (msg.id && this.pending.has(msg.id)) {
          const p = this.pending.get(msg.id); this.pending.delete(msg.id);
          if (msg.error) p.reject(new Error(msg.error.message)); else p.resolve(msg.result);
        } else if (msg.method) {
          (this.handlers.get(msg.method) || []).forEach((fn) => fn(msg.params));
        }
      };
    });
  }
  on(method, fn) { if (!this.handlers.has(method)) this.handlers.set(method, []); this.handlers.get(method).push(fn); }
  send(method, params = {}) {
    return new Promise((resolve, reject) => {
      const id = ++this.id;
      const timer = setTimeout(() => { if (this.pending.delete(id)) reject(new Error('CDP 응답 시간 초과: ' + method)); }, 30000);
      this.pending.set(id, { resolve: (v) => { clearTimeout(timer); resolve(v); }, reject: (e) => { clearTimeout(timer); reject(e); } });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async evaluate(expression) {
    const r = await this.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) {
      const d = r.exceptionDetails;
      throw new Error('페이지 예외: ' + ((d.exception && d.exception.description) || d.text));
    }
    return r.result.value;
  }
  close() { try { this.ws.close(); } catch (e) { /* ignore */ } }
}

async function launchChrome() {
  const chromePath = CHROME_CANDIDATES.find((p) => fs.existsSync(p));
  if (!chromePath) throw new Error('Chrome/Edge를 찾지 못했습니다. CHROME_PATH 환경변수로 지정하세요.');
  const profile = path.join(os.tmpdir(), 'seiax-verify-chrome-' + Date.now());
  const args = ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--no-default-browser-check', '--disable-extensions',
    '--remote-debugging-port=' + PORT, '--user-data-dir=' + profile, '--window-size=1280,720', 'about:blank'];
  const proc = spawn(chromePath, args, { stdio: 'ignore' });
  let version = null;
  for (let i = 0; i < 120; i++) {
    try { const r = await fetch('http://127.0.0.1:' + PORT + '/json/version'); if (r.ok) { version = await r.json(); break; } } catch (e) { /* not ready */ }
    await sleep(150);
  }
  if (!version) { try { proc.kill(); } catch (e) { /* ignore */ } throw new Error('Chrome DevTools 포트에 연결하지 못했습니다.'); }
  const list = await (await fetch('http://127.0.0.1:' + PORT + '/json/list')).json();
  const page = list.find((t) => t.type === 'page');
  return { proc, chromePath, wsUrl: page.webSocketDebuggerUrl, version: version.Browser };
}

// 실제 마우스·키보드 입력(CDP Input 도메인)
async function mouseMove(cdp, x, y) { await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'none', buttons: 0 }); }
async function mouseClick(cdp, x, y) {
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'none', buttons: 0 });
  await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', buttons: 1, clickCount: 1 });
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', buttons: 0, clickCount: 1 });
}
async function keyTap(cdp, key) {
  const VK = { ArrowDown: 40, ArrowUp: 38, ArrowLeft: 37, ArrowRight: 39, Enter: 13, Home: 36, End: 35, Escape: 27 };
  const vk = VK[key];
  await cdp.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk, key, code: key });
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk, key, code: key });
}

// ------------------------------------------------------------------
// 3. 페이지 안에서 실행할 코드
// ------------------------------------------------------------------
function pageLayout() {
  const r = (sel) => { const b = document.querySelector(sel).getBoundingClientRect(); return [b.left, b.top, b.width, b.height].map((n) => Math.round(n * 100) / 100); };
  return {
    inner: [window.innerWidth, window.innerHeight],
    cw: document.documentElement.clientWidth,
    scroll: [document.documentElement.scrollWidth, document.documentElement.scrollHeight, document.body.scrollWidth, document.body.scrollHeight],
    stageTransform: document.getElementById('stage').style.transform,
    stageH: document.getElementById('stage').offsetHeight,
    viewport: r('#viewport'),
    header: r('.header'), verdict: r('.verdict'),
    cards: Array.from(document.querySelectorAll('.card.metric')).map((c) => { const b = c.getBoundingClientRect(); return [b.left, b.top, b.width, b.height].map((n) => Math.round(n * 100) / 100); }),
    chartCard: r('.chart-card'), otherCard: r('.other-card'), footer: r('.footer'),
    compareCard: r('.compare-card'), compareHead: r('.compare-head'), comparePicker: r('.compare-picker'), compareTable: r('#compare-table'),
    compareOverflowX: getComputedStyle(document.querySelector('.compare-table-wrap')).overflowX,
    compareTableW: document.getElementById('compare-table').offsetWidth,
    bottom: r('.bottom'), chartHead: r('.chart-head'), chartTabs: r('.chart-tabs'), chartDesc: r('#chart-desc'), chartLegend: r('#chart-legend'), otherList: r('#other-list'),
    phLine: r('#ph-compare'), turbLine: r('#turb-compare'), clLine: r('#cl-compare'),
    chartArea: r('.chart-area'), svg: r('#chart'),
    mapCard: r('.map-card'), mapInfo: r('.map-info'), mapBody: r('.map-body'),
    mainCanvas: r('#main-canvas'), metroCanvas: r('#metro-canvas'), mainSvg: r('#main-map'), metroSvg: r('#metro-map'),
    mapHead: r('.map-head'), legend: r('.map-legend'),
    htmlFontSize: getComputedStyle(document.documentElement).fontSize,
    fontFamily: getComputedStyle(document.body).fontFamily
  };
}

function pageMapStatic() {
  const rep = window.__report;
  const $ = (id) => document.getElementById(id);
  const geo = JSON.parse($('map-geo').textContent);
  const info = rep.mapInfo;
  const countPoints = (d) => (d.match(/[ML]/g) || []).length;
  const aux = (key) => {
    const g = document.querySelector('#' + info.geometry[key].svgId + ' .map-aux');
    return { lines: g.querySelectorAll('.map-leader').length, anchors: g.querySelectorAll('.map-anchor').length };
  };
  const dom = (sel) => Array.from(document.querySelectorAll(sel + ' .map-marker')).map((g) => ({
    name: g.getAttribute('data-name'), region: g.getAttribute('data-region'),
    dx: +g.getAttribute('data-dx'), dy: +g.getAttribute('data-dy'), tx: +g.getAttribute('data-tx'), ty: +g.getAttribute('data-ty'),
    pressed: g.getAttribute('aria-pressed'), tab: g.getAttribute('tabindex'), label: g.getAttribute('aria-label'),
    fill: g.querySelector('.map-dot').getAttribute('fill'), status: g.querySelector('.map-dot').getAttribute('data-status'),
    haloOpacity: getComputedStyle(g.querySelector('.map-halo')).opacity,
    selected: g.classList.contains('is-selected'),
    hitR: +g.querySelector('.map-hit').getAttribute('r'), dotR: +g.querySelector('.map-dot').getAttribute('r'),
    haloR: +g.querySelector('.map-halo').getAttribute('r'), role: g.getAttribute('role')
  }));
  const shape = document.querySelector('#main-map .map-shape');
  const regionRect = document.querySelector('#main-map .map-region');
  const regionLabel = document.querySelector('#main-map .map-label');
  const seoul = document.querySelector('#metro-map .map-seoul');
  return {
    outline: { source: geo.source, polygons: geo.polygons, polygonsCount: geo.polygons.length },
    shapePoints: countPoints(shape.getAttribute('d')),
    shapeFill: getComputedStyle(shape).fill,
    viewBoxes: [$('main-map').getAttribute('viewBox'), $('metro-map').getAttribute('viewBox')],
    svgLabels: [$('main-map').getAttribute('aria-label'), $('metro-map').getAttribute('aria-label')],
    regionRect: regionRect ? [regionRect.getAttribute('x'), regionRect.getAttribute('y'), regionRect.getAttribute('width'), regionRect.getAttribute('height')] : null,
    regionLabel: regionLabel ? regionLabel.textContent : null,
    seoulLabel: seoul ? seoul.textContent : null,
    captions: [$('main-caption').textContent, $('zoom-caption').textContent],
    credit: document.querySelector('.map-credit').textContent,
    desc: $('map-desc').textContent,
    aux: { main: aux('main'), metro: aux('metro') },
    dom: { main: dom('#main-map'), metro: dom('#metro-map') },
    markers: info.markers(),
    infoPanel: info.info(),
    legend: Array.from(document.querySelectorAll('.map-legend li')).map((li) => li.textContent.trim()),
    legendColors: [getComputedStyle(document.querySelector('.lg-dot--ok')).backgroundColor, getComputedStyle(document.querySelector('.lg-dot--exceed')).backgroundColor, getComputedStyle(document.querySelector('.lg-dot--missing')).backgroundColor]
  };
}

function readTip(region) {
  const t = document.getElementById(region + '-tooltip');
  const c = document.getElementById(region + '-canvas').getBoundingClientRect();
  const r = t.getBoundingClientRect();
  const other = region === 'main' ? 'metro' : 'main';
  return {
    hidden: t.hidden, name: t.getAttribute('data-name'),
    title: (t.querySelector('.tt-title') || {}).textContent || '',
    lines: Array.from(t.querySelectorAll('.tt-line')).map((l) => [l.children[0].textContent, l.children[1].textContent]),
    inside: !t.hidden && r.left >= c.left - 1 && r.right <= c.right + 1 && r.top >= c.top - 1 && r.bottom <= c.bottom + 1,
    otherHidden: document.getElementById(other + '-tooltip').hidden
  };
}

function readState() {
  const $ = (id) => document.getElementById(id);
  const rep = window.__report;
  return {
    selected: rep.getSelected(), value: $('facility-value').textContent, date: $('date-value').textContent,
    verdictTitle: $('verdict-title').textContent, verdictDetail: $('verdict-detail').textContent, verdictStatus: $('verdict').getAttribute('data-status'),
    info: rep.mapInfo.info(),
    sel: Array.from(document.querySelectorAll('.map-marker.is-selected')).map((g) => g.getAttribute('data-region') + ':' + g.getAttribute('data-name')),
    pressed: Array.from(document.querySelectorAll('.map-marker[aria-pressed="true"]')).map((g) => g.getAttribute('data-name')),
    tab0: Array.from(document.querySelectorAll('.map-marker[tabindex="0"]')).map((g) => g.getAttribute('data-region') + ':' + g.getAttribute('data-name')),
    focusName: document.activeElement && document.activeElement.getAttribute ? document.activeElement.getAttribute('data-name') : null,
    scrollY: window.scrollY
  };
}

function pageSweep() {
  const rep = window.__report;
  const $ = (id) => document.getElementById(id);
  const trigger = $('facility-trigger');
  const options = Array.from(document.querySelectorAll('#facility-listbox [role=option]'));
  const optionLabels = options.map((o) => o.textContent);
  const rows = [];
  // 출발 상태 보장: 비교 안 함, 차트 항목 탁도
  rep.compare.selectCompare(null);
  rep.compare.selectItem('탁도');

  function readTip(i) {
    rep.showTip(i);
    const t = $('chart-tooltip');
    const area = $('chart-area').getBoundingClientRect();
    const r = t.getBoundingClientRect();
    const out = {
      hidden: t.hidden,
      title: (t.querySelector('.tt-title') || {}).textContent || '',
      lines: Array.from(t.querySelectorAll('.tt-line')).map((l) => [l.children[0].textContent, l.children[1].textContent]),
      inside: !t.hidden && r.left >= area.left - 1 && r.right <= area.right + 1 && r.top >= area.top - 1 && r.bottom <= area.bottom + 1
    };
    rep.hideTip();
    return out;
  }

  // 칸 밖으로 넘치는 글자·내용이 있는지(1280px에서 잘림 없이 보여야 함)
  function overflow() {
    const out = [];
    // 1) 안쪽 요소가 카드·배너·헤더·푸터의 테두리 밖으로 나가는지(overflow:hidden에 잘리는지)
    for (const box of document.querySelectorAll('.header, .verdict, .card, .footer')) {
      const br = box.getBoundingClientRect();
      for (const el of box.querySelectorAll('*')) {
        if (el.closest('svg') || el.closest('#facility-select') || el.closest('.map-tooltip')) continue;
        const r = el.getBoundingClientRect();
        if (r.width === 0 && r.height === 0) continue;
        if (r.right > br.right + 0.5 || r.left < br.left - 0.5 || r.bottom > br.bottom + 0.5 || r.top < br.top - 0.5) {
          out.push('outside:' + (el.className || el.id) + ' in ' + (box.className || box.id || box.tagName));
        }
      }
    }
    // 2) 한 줄 글자가 제 부모 칸 밖으로 삐져나가는지(줄바꿈 없음 규칙)
    for (const el of document.querySelectorAll('.card *, .header *, .verdict *, .footer *')) {
      if (el.children.length > 0 || !el.textContent.trim() || el.closest('svg') || el.closest('.map-tooltip')) continue;
      const r = el.getBoundingClientRect(), p = el.parentElement.getBoundingClientRect();
      if (p.width > 0 && (r.right > p.right + 0.5 || r.left < p.left - 0.5)) out.push('clip:' + (el.className || el.id) + ' ' + el.textContent.trim().slice(0, 16));
    }
    return out;
  }

  function read() {
    const svg = $('chart');
    const pts = Array.from(svg.querySelectorAll('.chart-point')).map((g) => ({
      ym: g.getAttribute('data-ym'), date: g.getAttribute('data-date'), x: g.getAttribute('data-x'), aria: g.getAttribute('aria-label'),
      dots: Array.from(g.querySelectorAll('circle')).map((c) => ({ series: c.getAttribute('data-series'), cx: c.getAttribute('cx'), cy: c.getAttribute('cy'), fill: c.getAttribute('fill'), r: c.getAttribute('r'), stroke: c.getAttribute('stroke'), sw: c.getAttribute('stroke-width') }))
    }));
    const tips = pts.map((p, i) => readTip(i));
    const chartTicks = Array.from(svg.querySelectorAll('.chart-grid text')).map((t) => t.textContent);
    const chartPaths = Array.from(svg.querySelectorAll('.chart-line-path')).map((p) => ({ series: p.getAttribute('data-series'), stroke: p.getAttribute('stroke'), w: p.getAttribute('stroke-width'), dash: p.getAttribute('stroke-dasharray') }));
    const chartAreas = Array.from(svg.querySelectorAll('.chart-area-path')).map((p) => ({ fill: p.getAttribute('fill'), opacity: p.getAttribute('fill-opacity'), stroke: p.getAttribute('stroke') }));
    return {
      selected: rep.getSelected(),
      label: $('facility-value').textContent,
      open: $('facility-select').__isOpen(),
      date: $('date-value').textContent,
      verdictTitle: $('verdict-title').textContent,
      verdictDetail: $('verdict-detail').textContent,
      verdictStatus: $('verdict').getAttribute('data-status'),
      verdictClass: $('verdict').className,
      ph: { value: $('ph-value').textContent, badge: $('ph-badge').textContent, status: $('ph-badge').getAttribute('data-status'), dotLeft: $('ph-dot').style.left, dotHidden: $('ph-dot').hidden, cardMissing: $('card-ph').classList.contains('is-missing') },
      turb: { value: $('turb-value').textContent, unitHidden: $('turb-unit').hidden, badge: $('turb-badge').textContent, status: $('turb-badge').getAttribute('data-status'), fill: $('turb-fill').style.width, fillEmpty: $('turb-fill').classList.contains('is-empty'), cardMissing: $('card-turb').classList.contains('is-missing') },
      cl: { value: $('cl-value').textContent, unitHidden: $('cl-unit').hidden, badge: $('cl-badge').textContent, status: $('cl-badge').getAttribute('data-status'), fill: $('cl-fill').style.width, fillEmpty: $('cl-fill').classList.contains('is-empty'), cardMissing: $('card-cl').classList.contains('is-missing') },
      coli: { value: $('coli-value').textContent, badge: $('coli-badge').textContent, status: $('coli-badge').getAttribute('data-status'), detail: $('card-coli').getAttribute('data-detail') },
      other: Array.from(document.querySelectorAll('.other-row')).map((r) => ({ name: r.getAttribute('data-item'), value: r.querySelector('.other-value').textContent, status: r.getAttribute('data-status'), raw: r.getAttribute('data-raw'), icon: r.querySelector('.other-check').className })),
      points: pts, tips,
      chartTitle: document.querySelector('.chart-card .card-title').textContent,
      chartTabs: Array.from(document.querySelectorAll('.chart-tab')).map((b) => b.getAttribute('data-col') + '=' + b.getAttribute('aria-pressed')),
      chartTicks, chartPaths, chartAreas,
      chartDesc: $('chart-desc').textContent, otherDesc: $('other-desc').textContent,
      chartFacility: svg.getAttribute('data-facility'), chartItem: svg.getAttribute('data-item'), chartCompare: svg.getAttribute('data-compare'),
      legend: Array.from(document.querySelectorAll('#chart-legend li')).map((li) => li.textContent),
      phCompare: $('ph-compare').textContent, turbCompare: $('turb-compare').textContent, clCompare: $('cl-compare').textContent,
      compare: {
        value: $('compare-value').textContent,
        desc: $('compare-desc').textContent,
        thead: Array.from(document.querySelectorAll('#compare-head th')).map((t) => t.textContent),
        rows: Array.from(document.querySelectorAll('#compare-body tr')).map((tr) => Array.from(tr.children).map((c) => c.textContent)),
        opts: Array.from(document.querySelectorAll('#compare-listbox [role="option"]')).map((o) => o.textContent),
        selectedOpt: (document.querySelector('#compare-listbox [aria-selected="true"]') || {}).textContent || null
      },
      mapInfo: rep.mapInfo.info(),
      mapSel: Array.from(document.querySelectorAll('.map-marker.is-selected')).map((g) => g.getAttribute('data-region') + ':' + g.getAttribute('data-name')),
      mapPressed: Array.from(document.querySelectorAll('.map-marker[aria-pressed="true"]')).map((g) => g.getAttribute('data-name')),
      mapTab0: Array.from(document.querySelectorAll('.map-marker[tabindex="0"]')).map((g) => g.getAttribute('data-region') + ':' + g.getAttribute('data-name')),
      overflow: overflow()
    };
  }

  // 실제 화면 조작과 같은 길: 선택 상자 버튼 클릭 → 목록 항목 클릭
  for (let i = 0; i < options.length; i++) {
    trigger.click();
    const opt = document.querySelectorAll('#facility-listbox [role=option]')[i];
    opt.click();
    rows.push(read());
  }
  rep.selectFacility('성남');
  return { count: options.length, optionLabels, rows };
}

function pageSynthetic() {
  const rep = window.__report;
  const T = rep.__test;
  const $ = (id) => document.getElementById(id);
  const mk = (o) => {
    const row = ['2025-01', '2025-01-06', '7.1', '0.07', '0.80', '불검출', '불검출', '0', '60', '적합', '적합'];
    for (const k in o) row[Number(k)] = o[k];
    return row;
  };
  const rows = [];
  for (let m = 1; m <= 12; m++) {
    const ym = '2025-' + String(m).padStart(2, '0');
    rows.push(mk({ 0: ym, 1: ym + '-05' }));
  }
  rows[0] = ['2025-01', '', '', '', '0.50', '불검출', '', '', '', '', ''];
  rows[1] = ['2025-02', '2025-02-05', '8.6', '0.51', '4.1', '검출', '불검출', '101', '301', '부적합', '적합'];
  rows[2] = ['2025-03', '2025-03-05', '5.8', '0.5', '4.0', '불검출', '불검출', '100', '300', '적합', '적합'];
  rows[3] = ['2025-04', '2025-04-05', '5.79', '0.00', '0.00', '불검출', '불검출', '0', '0', '적합', '적합'];
  rows[6] = ['2025-07', '2025-07-05', '7.1', '', '0.80', '불검출', '불검출', '0', '60', '적합', '적합'];
  rows[7] = ['2025-08', '2025-08-05', '7.1', '', '0.80', '불검출', '불검출', '0', '60', '적합', '적합'];

  const fac = { name: '테스트', cap: '0', loc: '', src: '호소수', rows };

  // 출발 상태 보장: 비교 안 함, 차트 항목 탁도
  rep.compare.selectCompare(null);
  rep.compare.selectItem('탁도');

  const snap = () => {
    const svg = $('chart');
    return {
      date: $('date-value').textContent,
      verdictTitle: $('verdict-title').textContent,
      verdictDetail: $('verdict-detail').textContent,
      verdictStatus: $('verdict').getAttribute('data-status'),
      verdictClass: $('verdict').className,
      phValue: $('ph-value').textContent, phBadge: $('ph-badge').textContent, phStatus: $('ph-badge').getAttribute('data-status'),
      phDotHidden: $('ph-dot').hidden, phDotLeft: $('ph-dot').style.left, phCardMissing: $('card-ph').classList.contains('is-missing'),
      turbValue: $('turb-value').textContent, turbBadge: $('turb-badge').textContent, turbStatus: $('turb-badge').getAttribute('data-status'),
      turbUnitHidden: $('turb-unit').hidden, turbFill: $('turb-fill').style.width, turbFillEmpty: $('turb-fill').classList.contains('is-empty'),
      clValue: $('cl-value').textContent, clBadge: $('cl-badge').textContent, clFill: $('cl-fill').style.width,
      coliValue: $('coli-value').textContent, coliBadge: $('coli-badge').textContent, coliStatus: $('coli-badge').getAttribute('data-status'),
      coliDetail: $('card-coli').getAttribute('data-detail'),
      other: Array.from(document.querySelectorAll('.other-row')).map((r) => ({ name: r.getAttribute('data-item'), value: r.querySelector('.other-value').textContent, status: r.getAttribute('data-status'), icon: r.querySelector('.other-check').className })),
      otherDesc: $('other-desc').textContent,
      phCompare: $('ph-compare').textContent, turbCompare: $('turb-compare').textContent, clCompare: $('cl-compare').textContent,
      compareHead: Array.from(document.querySelectorAll('#compare-head th')).map((t) => t.textContent),
      compareRows: Array.from(document.querySelectorAll('#compare-body tr')).map((tr) => Array.from(tr.children).map((c) => c.textContent)),
      compareDesc: $('compare-desc').textContent,
      compareValue: $('compare-value').textContent,
      legend: Array.from(document.querySelectorAll('#chart-legend li')).map((li) => li.textContent),
      chartDesc: $('chart-desc').textContent,
      chartAttrs: [svg.getAttribute('data-facility'), svg.getAttribute('data-item'), svg.getAttribute('data-compare')],
      mapInfo: rep.mapInfo.info()
    };
  };
  const chartSnap = () => {
    const svg = $('chart');
    const pts = Array.from(svg.querySelectorAll('.chart-point')).map((g) => ({
      ym: g.getAttribute('data-ym'), date: g.getAttribute('data-date'), x: g.getAttribute('data-x'), aria: g.getAttribute('aria-label'),
      dots: Array.from(g.querySelectorAll('circle')).map((c) => ({ series: c.getAttribute('data-series'), cx: c.getAttribute('cx'), cy: c.getAttribute('cy'), fill: c.getAttribute('fill'), r: c.getAttribute('r'), stroke: c.getAttribute('stroke'), sw: c.getAttribute('stroke-width') }))
    }));
    const tips = pts.map((p, i) => {
      rep.showTip(i);
      const t = $('chart-tooltip');
      const o = { hidden: t.hidden, title: t.querySelector('.tt-title').textContent, lines: Array.from(t.querySelectorAll('.tt-line')).map((l) => l.children[0].textContent + '=' + l.children[1].textContent) };
      rep.hideTip();
      return o;
    });
    return {
      points: pts, tips,
      ticks: Array.from(svg.querySelectorAll('.chart-grid text')).map((t) => t.textContent),
      paths: Array.from(svg.querySelectorAll('.chart-line-path')).map((p) => ({ series: p.getAttribute('data-series'), stroke: p.getAttribute('stroke'), w: p.getAttribute('stroke-width'), dash: p.getAttribute('stroke-dasharray') })),
      areas: Array.from(svg.querySelectorAll('.chart-area-path')).map((p) => ({ fill: p.getAttribute('fill'), opacity: p.getAttribute('fill-opacity'), stroke: p.getAttribute('stroke') })),
      model: rep.getChartPoints(), scale: rep.getChartScale(), item: rep.getChartItem()
    };
  };

  const out = {};
  // A) 12개월 전체(빈칸 3개월 포함), 최근 달 = 12월(정상)
  T.renderFacility(fac);
  out.A = snap();
  out.A.chart = chartSnap();
  // B) 1월만 남김 → 빈칸 투성이 + 소재지 없음
  T.renderFacility({ name: '테스트', cap: '0', loc: '', src: '호소수', rows: [rows[0]] });
  out.B = snap();
  // C) 2월만 남김 → 모두 기준 초과
  T.renderFacility({ name: '테스트', cap: '0', loc: '', src: '호소수', rows: [rows[1]] });
  out.C = snap();
  // D) 3월만 남김 → 경계값 모두 기준 이내
  T.renderFacility({ name: '테스트', cap: '0', loc: '', src: '호소수', rows: [rows[2]] });
  out.D = snap();
  // E) 4월만 남김 → pH만 미달
  T.renderFacility({ name: '테스트', cap: '0', loc: '', src: '호소수', rows: [rows[3]] });
  out.E = snap();
  // F) 대장균 하나만 검출, 다른 하나 빈칸 → 검출/초과
  T.renderFacility({ name: '테스트', cap: '0', loc: '', src: '호소수', rows: [mk({ 5: '검출', 6: '' })] });
  out.F = snap();
  // G) 대장균 하나만 불검출, 다른 하나 빈칸 → 자료 없음
  T.renderFacility({ name: '테스트', cap: '0', loc: '', src: '호소수', rows: [mk({ 5: '불검출', 6: '' })] });
  out.G = snap();
  // H) 비교 상대(천안 정수장)와 나란히: 합성 자료에는 총트리할로메탄 값이 없다 → "결과 없음"
  rep.compare.selectCompare('천안');
  T.renderFacility(fac);
  out.H = snap();
  out.H.chart = chartSnap();
  // I) 1개월만(값 대부분 빈칸) + 비교: 카드 아래 비교 줄에 "· 결과 없음"
  T.renderFacility({ name: '테스트', cap: '0', loc: '', src: '호소수', rows: [rows[0]] });
  out.I = snap();
  out.I.chart = chartSnap();
  // 복원
  rep.compare.selectCompare(null);
  rep.selectFacility('성남');
  return out;
}

// 비교 기능: 실제 클릭(비교할 정수장 목록·차트 항목 버튼·정수장 목록)으로 상태를 바꿔 가며 화면을 읽는다.
function pageCompare() {
  const rep = window.__report;
  const $ = (id) => document.getElementById(id);
  const svgEl = () => $('chart');

  function readTip(i) {
    rep.showTip(i);
    const t = $('chart-tooltip');
    const area = $('chart-area').getBoundingClientRect();
    const r = t.getBoundingClientRect();
    const out = {
      hidden: t.hidden,
      title: (t.querySelector('.tt-title') || {}).textContent || '',
      lines: Array.from(t.querySelectorAll('.tt-line')).map((l) => [l.children[0].textContent, l.children[1].textContent]),
      inside: !t.hidden && r.left >= area.left - 1 && r.right <= area.right + 1 && r.top >= area.top - 1 && r.bottom <= area.bottom + 1
    };
    rep.hideTip();
    return out;
  }
  function snap() {
    const s = svgEl();
    const pts = Array.from(s.querySelectorAll('.chart-point')).map((g) => ({
      ym: g.getAttribute('data-ym'), date: g.getAttribute('data-date'), x: g.getAttribute('data-x'), aria: g.getAttribute('aria-label'),
      dots: Array.from(g.querySelectorAll('circle')).map((c) => ({ series: c.getAttribute('data-series'), cx: c.getAttribute('cx'), cy: c.getAttribute('cy'), fill: c.getAttribute('fill'), r: c.getAttribute('r'), stroke: c.getAttribute('stroke'), sw: c.getAttribute('stroke-width') }))
    }));
    const tips = pts.map((p, i) => readTip(i));
    const selOpt = document.querySelector('#compare-listbox [aria-selected="true"]');
    return {
      selected: rep.getSelected(),
      facilityValue: $('facility-value').textContent,
      compare: rep.compare.getCompare(),
      compareValue: $('compare-value').textContent,
      thead: Array.from(document.querySelectorAll('#compare-head th')).map((t) => t.textContent),
      rows: Array.from(document.querySelectorAll('#compare-body tr')).map((tr) => Array.from(tr.children).map((c) => c.textContent)),
      compareDesc: $('compare-desc').textContent,
      opts: Array.from(document.querySelectorAll('#compare-listbox [role="option"]')).map((o) => [o.getAttribute('data-value'), o.textContent]),
      selOpt: selOpt ? selOpt.textContent : null,
      legend: Array.from(document.querySelectorAll('#chart-legend li')).map((li) => li.textContent),
      desc: $('chart-desc').textContent,
      svgAttrs: [s.getAttribute('data-facility'), s.getAttribute('data-item'), s.getAttribute('data-compare')],
      aria: s.getAttribute('aria-label'),
      ticks: Array.from(s.querySelectorAll('.chart-grid text')).map((t) => t.textContent),
      points: pts, tips,
      paths: Array.from(s.querySelectorAll('.chart-line-path')).map((p) => ({ series: p.getAttribute('data-series'), stroke: p.getAttribute('stroke'), w: p.getAttribute('stroke-width'), dash: p.getAttribute('stroke-dasharray') })),
      areas: Array.from(s.querySelectorAll('.chart-area-path')).map((p) => ({ fill: p.getAttribute('fill'), opacity: p.getAttribute('fill-opacity'), stroke: p.getAttribute('stroke') })),
      tabs: Array.from(document.querySelectorAll('.chart-tab')).map((b) => b.getAttribute('data-col') + '=' + b.getAttribute('aria-pressed')),
      phLine: $('ph-compare').textContent, turbLine: $('turb-compare').textContent, clLine: $('cl-compare').textContent,
      model: rep.getChartPoints(),
      scale: rep.getChartScale(),
      item: rep.getChartItem(),
      listboxHidden: $('compare-listbox').hidden,
      expanded: $('compare-trigger').getAttribute('aria-expanded'),
      forbidden: /좋음|나쁨|더 안전함|순위/.test($('compare-card').textContent + document.querySelector('.chart-card').textContent + document.querySelector('.metrics').textContent)
    };
  }
  function clickCompareOption(value) {
    $('compare-trigger').click();
    const opt = Array.from(document.querySelectorAll('#compare-listbox [role="option"]')).find((o) => o.getAttribute('data-value') === value);
    if (!opt) return false;
    opt.click();
    return true;
  }
  function clickFacilityOption(name) {
    $('facility-trigger').click();
    const opt = Array.from(document.querySelectorAll('#facility-listbox [role="option"]')).find((o) => o.getAttribute('data-value') === name);
    if (!opt) return false;
    opt.click();
    return true;
  }
  function clickTab(col) { document.querySelector('.chart-tab[data-col="' + col + '"]').click(); }

  const out = { steps: {}, units: {} };

  // 출발: A = 청주(생활), 비교 안 함, 차트 항목 탁도
  rep.selectFacility('청주(생활)');
  rep.compare.selectCompare(null);
  rep.compare.selectItem('탁도');
  // 비교 선택 상자 열기: 첫 항목 "비교 안 함", 지금 선택된 항목이 활성
  const ct = $('compare-trigger');
  ct.click();
  out.open = {
    opened: !$('compare-listbox').hidden,
    expanded: ct.getAttribute('aria-expanded'),
    active: (document.querySelector('#compare-listbox [data-active="true"]') || {}).textContent || null,
    optCount: document.querySelectorAll('#compare-listbox [role="option"]').length
  };
  ct.click();
  out.open.closedAfter = $('compare-listbox').hidden && ct.getAttribute('aria-expanded') === 'false';
  out.steps.setup = snap();

  // "천안" 항목 클릭 → 비교 시작
  out.clickedB = clickCompareOption('천안');
  out.steps.b = snap();

  // 차트 항목 버튼 클릭
  clickTab('총트리할로메탄'); out.steps.thm = snap();
  clickTab('잔류염소'); out.steps.cl = snap();
  clickTab('수소이온농도'); out.steps.ph = snap();
  clickTab('경도'); out.steps.hard = snap();
  clickTab('탁도'); out.steps.tabBack = snap();

  // "비교 안 함" 항목 클릭 → B 열·주황 선 사라짐
  out.clickedNone = clickCompareOption('');
  out.steps.none = snap();

  // 다시 천안을 고른 뒤, 위쪽 드롭다운에서 A를 천안으로 바꾸면 비교가 "비교 안 함"으로 되돌려진다
  out.clickedBAgain = clickCompareOption('천안');
  out.beforeAeqB = rep.compare.getCompare();
  out.clickedAeqB = clickFacilityOption('천안');
  out.steps.aeqb = snap();

  // A 자신·없는 정수장은 B로 거부
  out.rejectSelf = { ret: rep.compare.selectCompare('천안'), compare: rep.compare.getCompare() };
  out.rejectMissing = { ret: rep.compare.selectCompare('없는 정수장'), compare: rep.compare.getCompare() };

  // A를 수지로 바꾼 뒤 천안 비교
  out.clickedSuji = clickFacilityOption('수지');
  out.sujiCompareNull = rep.compare.getCompare();
  out.clickedSujiB = clickCompareOption('천안');
  out.steps.suji = snap();

  // A를 청주(생활)로 바꿔도 B(천안)는 유지
  out.clickedBack = clickFacilityOption('청주(생활)');
  out.steps.kept = snap();
  out.selfWhileCompared = { ret: rep.compare.selectCompare('청주(생활)'), compare: rep.compare.getCompare() };
  out.clearedByFn = rep.compare.selectCompare(null);
  out.steps.cleared = snap();

  // 단위 검사: 차이 문구
  const d = rep.compare.diffText;
  out.units.diff = [
    d('0.09', 0.06, 2), d('0.06', 0.06, 2), d('0.04', 0.06, 2), d('', 0.06, 2), d('0.09', null, 2), d(null, 0.06, 2),
    d('7.7', 7.3, 1), d('0.029', 0.02, 3), d('0.014', 0.02, 3), d('0.064', 0.06, 2), d('0.066', 0.06, 2), d('54', 53, 0), d('53', 54, 0), d('53', 53, 0), d('0.5', '0.5', 2)
  ];
  // 중앙값: 12개월 × 5항목, 이름으로도 찾기
  out.units.medians = rep.compare.items.map((it) => ({
    col: it.col,
    vals: Array.from({ length: 12 }, (_, k) => rep.compare.getMedian('2025-' + String(k + 1).padStart(2, '0'), it.col))
  }));
  out.units.byName = [rep.compare.getMedian('2025-12', 'pH'), rep.compare.getMedian('2025-12', '총트리할로메탄'), rep.compare.getMedian('2025-12', '탁도')];
  out.units.items = rep.compare.items.map((it) => [it.col, it.name, it.unit, it.digits, it.limit]);

  // 복원(기본 상태)
  rep.compare.selectItem('탁도');
  rep.compare.selectCompare(null);
  rep.selectFacility('성남');
  return out;
}

// 768px 이하: 비교표 가로 스크롤
function pageNarrow() {
  const wrap = document.getElementById('compare-table-wrap');
  const table = document.getElementById('compare-table');
  const cs = getComputedStyle(wrap);
  const before = wrap.scrollLeft;
  wrap.scrollLeft = 40;
  const after = wrap.scrollLeft;
  const stage = document.getElementById('stage');
  return {
    inner: [window.innerWidth, window.innerHeight],
    cw: document.documentElement.clientWidth,
    overflowX: cs.overflowX,
    wrapClient: wrap.clientWidth, wrapScroll: wrap.scrollWidth, tableW: table.offsetWidth,
    before, after,
    stageTransform: stage.style.transform,
    scroll: [document.documentElement.scrollWidth, document.documentElement.scrollHeight]
  };
}

function pageSmallWindow() {
  const $ = (id) => document.getElementById(id);
  const trigger = $('facility-trigger');
  const lb = $('facility-listbox');
  const stage = $('stage');
  const vp = $('viewport').getBoundingClientRect();
  const key = (k) => trigger.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
  trigger.click();
  const opened = !lb.hidden;
  const lbRectOpen = lb.getBoundingClientRect();
  const inWindow = lbRectOpen.left >= 0 && lbRectOpen.top >= 0 && lbRectOpen.right <= document.documentElement.clientWidth + 0.5 && lbRectOpen.bottom <= window.innerHeight + 0.5;
  key('End');
  const act = lb.querySelector('[data-active=true]');
  const actRect = act.getBoundingClientRect();
  const activeEnd = act.textContent;
  const endVisible = actRect.top >= lbRectOpen.top - 0.5 && actRect.bottom <= lbRectOpen.bottom + 0.5;
  key('Escape');
  const closedAfterEsc = lb.hidden;
  key('ArrowDown');
  const reopened = !lb.hidden;
  key('Home');
  key('Enter');
  const selected = window.__report.getSelected();
  const label = $('facility-value').textContent;
  return {
    inner: [window.innerWidth, window.innerHeight],
    cw: document.documentElement.clientWidth,
    stageTransform: stage.style.transform,
    stageH: stage.offsetHeight,
    viewportRect: [vp.left, vp.top, vp.width, vp.height].map((n) => Math.round(n * 100) / 100),
    scroll: [document.documentElement.scrollWidth, document.documentElement.scrollHeight],
    opened, inWindow, activeEnd, endVisible, closedAfterEsc, reopened, selected, label
  };
}

// ------------------------------------------------------------------
// 4. 비교
// ------------------------------------------------------------------
const failures = [];
let checks = 0;
function eq(ctx, label, actual, expected) {
  checks++;
  const a = JSON.stringify(actual), e = JSON.stringify(expected);
  if (a !== e) failures.push(ctx + ' :: ' + label + '\n      실제=' + a + '\n      기대=' + e);
}
function near(ctx, label, actual, expected, tol) {
  checks++;
  if (!(Math.abs(actual - expected) <= tol)) failures.push(ctx + ' :: ' + label + ' 실제=' + actual + ' 기대=' + expected + ' (허용 ' + tol + ')');
}
function checkRect(ctx, label, actual, exp, tol) {
  for (let i = 0; i < 4; i++) near(ctx, label + '[' + ['x', 'y', 'w', 'h'][i] + ']', actual[i], exp[i], tol === undefined ? 1 : tol);
}

// 지도 점 방향 이동(화면 코드 onMapKeydown과 같은 규칙)
function pickDirection(list, fromName, dir) {
  const cur = list.find((m) => m.name === fromName);
  let best = null, bestScore = Infinity;
  for (const m of list) {
    if (m.name === fromName) continue;
    const dx = m.dx - cur.dx, dy = m.dy - cur.dy;
    const primary = dir === 'ArrowRight' ? dx : dir === 'ArrowLeft' ? -dx : dir === 'ArrowDown' ? dy : -dy;
    const secondary = (dir === 'ArrowRight' || dir === 'ArrowLeft') ? Math.abs(dy) : Math.abs(dx);
    if (primary <= 1) continue;
    const score = primary + secondary * 2;
    if (score < bestScore) { bestScore = score; best = m; }
  }
  return best ? best.name : null;
}
function dispDist(a, b) { return Math.sqrt(Math.pow(a.dx - b.dx, 2) + Math.pow(a.dy - b.dy, 2)); }

function main() {
  const report = [];
  const log = (s) => { report.push(s); console.log(s); };

  const expected = buildExpected();
  EXPECTED = expected;
  log('원본 CSV: ' + expected.totalRows + '줄 × ' + expected.columns + '열, 한국수자원공사 2025년 ' + expected.kwRows + '줄, 정수장 ' + expected.facilities.length + '곳');

  const metroFacs = expected.facilities.filter(inMetroExp);
  const mainFacs = expected.facilities.filter((f) => !inMetroExp(f));
  log('지도: 본토 ' + mainFacs.length + '곳 + 수도권 확대 ' + metroFacs.length + '곳(' + metroFacs.map((f) => f.name).join(', ') + ')');

  // --- 0) index.html에 심어 둔 자료와 CSV·좌표 파일 대조 ---
  const html = fs.readFileSync(HTML_PATH, 'utf8');
  const m = /<script id="report-data" type="application\/json">([\s\S]*?)<\/script>/.exec(html);
  if (!m) throw new Error('index.html에서 report-data를 찾지 못했습니다.');
  const embedded = JSON.parse(m[1]);
  const mg = /<script id="map-geo" type="application\/json">([\s\S]*?)<\/script>/.exec(html);
  if (!mg) throw new Error('index.html에서 map-geo를 찾지 못했습니다.');
  const embeddedGeo = JSON.parse(mg[1]);
  const fileGeo = JSON.parse(fs.readFileSync(OUTLINE_PATH, 'utf8'));
  eq('embedded', '정수장 수', embedded.facilities.length, expected.facilities.length);
  eq('embedded', 'fields', embedded.fields, FIELDS);
  eq('embedded', '시설 순서(시설용량 내림차순)', embedded.facilities.map((f) => f.name), expected.facilities.map((f) => f.name));
  let embeddedRows = 0;
  embedded.facilities.forEach((f, i) => {
    const e = expected.facilities[i];
    eq('embedded', f.name + ' 시설명/용량/소재지/수원', [f.name, f.cap, f.loc, f.src], [e.name, e.cap, e.loc, e.src]);
    eq('embedded', f.name + ' 월 수', f.rows.length, e.rows.length);
    eq('embedded', f.name + ' 12개월 값 전체', f.rows, e.rows);
    eq('embedded', f.name + ' 좌표', [f.lat, f.lon], [e.lat, e.lon]);
    embeddedRows += f.rows.length;
  });
  eq('embedded', '전체 행 수', embeddedRows, expected.kwRows);
  eq('embedded', '지도 윤곽(map-geo) = tools/map-outline.json', embeddedGeo, fileGeo);
  log('0) 심어 둔 자료: ' + embedded.facilities.length + '곳 × 12개월 = ' + embeddedRows + '행 + 좌표 39쌍, 지도 윤곽 ' + embeddedGeo.polygons.length + '개 고리');

  // --- 브라우저 실행 ---
  return launchChrome().then(async (chrome) => {
    const cdp = new CDP(chrome.wsUrl);
    await cdp.connect();
    const requests = [], consoleErrors = [];
    cdp.on('Network.requestWillBeSent', (p) => requests.push(p.request.url));
    cdp.on('Runtime.exceptionThrown', (p) => consoleErrors.push('exception: ' + ((p.exceptionDetails.exception && p.exceptionDetails.exception.description) || p.exceptionDetails.text)));
    cdp.on('Runtime.consoleAPICalled', (p) => { if (p.type === 'error') consoleErrors.push('console.error: ' + p.args.map((a) => a.value || a.description).join(' ')); });

    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Network.enable');
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
    const loaded = new Promise((res) => cdp.on('Page.loadEventFired', res));
    await cdp.send('Page.navigate', { url: pathToFileURL(HTML_PATH).href });
    await loaded;
    for (let i = 0; i < 80; i++) {
      try { if (await cdp.evaluate('!!(window.__report && window.__report.getSelected() && window.__report.mapInfo.markers().length === 39)')) break; } catch (e) { /* not ready */ }
      await sleep(100);
    }
    await sleep(200);

    // --- 1) 1280px 배치(4개 카드 → 비교 카드 → 차트·함께 카드 → 지도 카드 순) ---
    const layout = await cdp.evaluate('(' + pageLayout.toString() + ')()');
    log('1) 1280px 레이아웃 (창 ' + layout.inner.join('×') + ', html 글자크기 ' + layout.htmlFontSize + ', stage ' + layout.stageTransform + ', 높이 ' + layout.stageH + ')');
    eq('layout', '가로 스크롤 없음(document scrollWidth)', layout.scroll[0], 1280);
    eq('layout', 'body 가로 폭', layout.scroll[2], 1280);
    near('layout', '문서 높이 = 무대 높이', layout.scroll[1], layout.stageH, 1);
    near('layout', 'stage 높이(비교 카드 포함)', layout.stageH, 1690, 1);
    eq('layout', 'stage 배율', layout.stageTransform, 'scale(1)');
    checkRect('layout', 'viewport', layout.viewport, [0, 0, 1280, layout.stageH], 1);
    checkRect('layout', 'Header', layout.header, [30, 25, 1220, 56]);
    checkRect('layout', 'Verdict banner', layout.verdict, [30, 99, 1220, 75]);
    [[30, 191], [340, 191], [650, 191], [960, 191]].forEach((p, i) => checkRect('layout', 'Metric card ' + (i + 1), layout.cards[i], [p[0], p[1], 290, 232]));
    checkRect('layout', '카드 아래 비교 줄 pH', layout.phLine, [55, 385.5, 240, 17]);
    checkRect('layout', '카드 아래 비교 줄 탁도', layout.turbLine, [365, 385.5, 240, 17]);
    checkRect('layout', '카드 아래 비교 줄 잔류염소', layout.clLine, [675, 385.5, 240, 17]);
    // 비교 카드: 4개 카드 아래·차트 위, 가로 전체 폭(1220)
    checkRect('layout', 'Compare card', layout.compareCard, [30, 440.5, 1220, 307.5]);
    near('layout', '비교 카드는 4개 카드 아래 17.5px', layout.compareCard[1] - (layout.cards[0][1] + layout.cards[0][3]), 17.5, 1);
    checkRect('layout', 'Compare card head', layout.compareHead, [55, 460.5, 1170, 53.5]);
    checkRect('layout', 'Compare picker', layout.comparePicker, [889.25, 460.5, 335.75, 40]);
    checkRect('layout', 'Compare table', layout.compareTable, [55, 524, 1170, 204]);
    eq('layout', '1280px에서 비교표는 가로 스크롤 상자가 아님', layout.compareOverflowX, 'visible');
    eq('layout', '1280px에서 비교표 폭', layout.compareTableW, 1170);
    near('layout', '차트·함께 카드는 비교 카드 아래 17.5px', layout.bottom[1] - (layout.compareCard[1] + layout.compareCard[3]), 17.5, 1);
    checkRect('layout', 'Bottom row', layout.bottom, [30, 765.5, 1220, 277]);
    checkRect('layout', '12개월 변화 카드', layout.chartCard, [30, 765.5, 806.66, 277]);
    checkRect('layout', 'Other items card', layout.otherCard, [856.66, 765.5, 393.34, 277]);
    checkRect('layout', '차트 머리글(제목+항목 버튼)', layout.chartHead, [55, 785.5, 756.66, 30]);
    checkRect('layout', '차트 항목 버튼 묶음', layout.chartTabs, [465.42, 786.5, 346.23, 28]);
    checkRect('layout', '차트 아래 문구', layout.chartDesc, [55, 820.5, 756.66, 18.5]);
    checkRect('layout', '차트 범례', layout.chartLegend, [55, 846, 756.66, 20]);
    checkRect('layout', 'Chart area', layout.chartArea, [55, 872, 756.66, 150]);
    checkRect('layout', '함께 검사한 항목 목록', layout.otherList, [881.66, 844, 343.34, 143]);
    checkRect('layout', 'Map card', layout.mapCard, [30, 1060, 1220, 567.5]);
    checkRect('layout', 'Map info panel', layout.mapInfo, [55, 1145.5, 285, 462]);
    checkRect('layout', 'Main map canvas', layout.mainCanvas, [360, 1167.5, 473, 440]);
    checkRect('layout', 'Metro map canvas', layout.metroCanvas, [853, 1167.5, 372, 420]);
    checkRect('layout', 'Footer', layout.footer, [30, 1645, 1220, 20]);

    // --- 2) 지도 정적 상태(윤곽·점·색·설명·초기 선택) ---
    const ms = await cdp.evaluate('(' + pageMapStatic.toString() + ')()');
    eq('map', '윤곽 자료 출처', /Natural Earth/.test(ms.outline.source), true);
    eq('map', '윤곽 고리 수', ms.outline.polygonsCount, embeddedGeo.polygons.length);
    eq('map', '그린 윤곽 점 수 = 자료 점 수', ms.shapePoints, embeddedGeo.polygons.reduce((s, r) => s + r.length, 0));
    eq('map', '지도 viewBox', ms.viewBoxes, ['0 0 270 440', '0 0 372 420']);
    eq('map', '지도 설명문', ms.svgLabels, [
      '정수장 위치 지도. 점 30곳. 화살표 키로 점 사이를 옮겨 다니고 Enter로 선택합니다.',
      '수도권 확대 지도. 점 9곳. 화살표 키로 점 사이를 옮겨 다니고 Enter로 선택합니다.']);
    eq('map', '캡션', ms.captions, ['대한민국 · 정수장 30곳', '수도권 확대 · 정수장 9곳']);
    eq('map', '카드 설명', ms.desc, '지도에서 정수장 점을 클릭하면 위 리포트가 그 정수장으로 바뀝니다 · 39곳');
    eq('map', '출처 표기', /Natural Earth/.test(ms.credit) && /소재지 리·동 중심/.test(ms.credit), true);
    eq('map', '범례', ms.legend, ['기준 이내', '기준 초과', '자료 없음', '지금 보고 있는 정수장']);
    eq('map', '범례 색', ms.legendColors, [STATUS_CSS.ok, STATUS_CSS.exceed, STATUS_CSS.missing]);
    eq('map', '서울 표기', ms.seoulLabel, '서울');
    eq('map', '본토 지도의 수도권 안내', ms.regionLabel, '수도권 9곳 →');
    // 수도권 확대 상자(본토 지도) = metro 영역을 본토 지도 좌표로 옮긴 값
    {
      const r0 = projectExp(MAP_CFG.main, MAP_CFG.metro.lonMin, MAP_CFG.metro.latMax);
      const r1 = projectExp(MAP_CFG.main, MAP_CFG.metro.lonMin + MAP_CFG.metro.w / MAP_CFG.metro.kx, MAP_CFG.metro.latMax - MAP_CFG.metro.h / MAP_CFG.metro.ky);
      eq('map', '수도권 확대 상자', ms.regionRect, [fmt(r0.x), fmt(r0.y), fmt(r1.x - r0.x), fmt(r1.y - r0.y)]);
    }
    // 점 39곳: 이름·지역·색·설명문·반지름·역할
    eq('map', '점 전체 수', ms.markers.length, 39);
    eq('map', '본토 지도 점 이름(CSV 순서)', ms.dom.main.map((x) => x.name), mainFacs.map((f) => f.name));
    eq('map', '수도권 확대 점 이름(CSV 순서)', ms.dom.metro.map((x) => x.name), metroFacs.map((f) => f.name));
    const expByName = {};
    expected.facilities.forEach((f) => { expByName[f.name] = { fac: f, v: expectedView(f) }; });
    ['main', 'metro'].forEach((key) => {
      const cfg = MAP_CFG[key];
      const list = ms.dom[key];
      list.forEach((d) => {
        const e = expByName[d.name];
        const ctx = 'map[' + key + '] ' + d.name;
        eq(ctx, '지역 배정', inMetroExp(e.fac), key === 'metro');
        eq(ctx, '실제 좌표(투영)', [d.tx, d.ty], [Number(fmt(projectExp(cfg, e.fac.lon, e.fac.lat).x)), Number(fmt(projectExp(cfg, e.fac.lon, e.fac.lat).y))]);
        eq(ctx, '점 설명문', d.label, e.v.markerLabel);
        eq(ctx, '점 색', d.fill, STATUS_COLOR[e.v.summary.status]);
        eq(ctx, '점 상태', d.status, e.v.summary.status);
        eq(ctx, '역할/반지름', [d.role, d.dotR, d.hitR, d.haloR], ['button', 5.5, 9, 12]);
        eq(ctx, '점이 캔버스 안', d.dx >= 6 && d.dx <= cfg.w - 6 && d.dy >= 6 && d.dy <= cfg.h - 6, true);
      });
      // 겹침 풀기: 실제 거리가 11px 미만인 쌍은 둘 다 펼쳐지고(spread), 11px 안에 이웃이 있는 점만 펼친다
      const mks = ms.markers.filter((x) => x.region === key);
      const trueDist = (a, b) => Math.sqrt(Math.pow(a.x - b.x, 2) + Math.pow(a.y - b.y, 2));
      for (let i = 0; i < mks.length; i++) {
        for (let j = i + 1; j < mks.length; j++) {
          if (trueDist(mks[i], mks[j]) < MAP_SPREAD.dist) eq('map[' + key + '] ' + mks[i].name + '+' + mks[j].name, '가까운 쌍은 둘 다 펼침', [mks[i].spread, mks[j].spread], [true, true]);
        }
      }
      mks.forEach((m, i) => {
        const hasNeighbor = mks.some((o, j) => j !== i && trueDist(m, o) < MAP_SPREAD.dist);
        eq('map[' + key + '] ' + m.name, '펼침 여부(11px 안에 이웃이 있으면 펼침)', m.spread, hasNeighbor);
      });
      const spreadCount = mks.filter((x) => x.spread).length;
      eq('map[' + key + ']', '보조선 수 = 펼친 점 수', [ms.aux[key].lines, ms.aux[key].anchors], [spreadCount, spreadCount]);
      // 화면에 찍힌 점끼리 최소 간격
      let minD = Infinity, minPair = '';
      for (let i = 0; i < mks.length; i++) for (let j = i + 1; j < mks.length; j++) { const d = Math.sqrt(Math.pow(mks[i].dx - mks[j].dx, 2) + Math.pow(mks[i].dy - mks[j].dy, 2)); if (d < minD) { minD = d; minPair = mks[i].name + '+' + mks[j].name; } }
      eq('map[' + key + ']', '화면 점 최소 간격 ≥ 13px (' + minPair + ', ' + minD.toFixed(1) + 'px)', minD >= 13, true);
      // 펼친 점은 11px 안에 이웃이 있는 점끼리 묶은 무리(연결 요소)의 중심에서 정확히 9px 원 위에 있고,
      // 펼치지 않은 점은 투영한 실제 위치 그대로에 찍힌다
      {
        const parent = mks.map((_, i) => i);
        const find = (i) => { while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; } return i; };
        for (let i = 0; i < mks.length; i++) for (let j = i + 1; j < mks.length; j++) if (trueDist(mks[i], mks[j]) < MAP_SPREAD.dist) { const a = find(i), b = find(j); if (a !== b) parent[a] = b; }
        const groups = new Map();
        mks.forEach((m, i) => { const r = find(i); if (!groups.has(r)) groups.set(r, []); groups.get(r).push(m); });
        groups.forEach((g) => {
          const cx = g.reduce((s, m) => s + m.x, 0) / g.length, cy = g.reduce((s, m) => s + m.y, 0) / g.length;
          g.forEach((m) => {
            const ctx = 'map[' + key + '] ' + m.name;
            if (g.length === 1) {
              near(ctx, '안 펼친 점은 실제 위치 그대로', Math.sqrt(Math.pow(m.dx - m.x, 2) + Math.pow(m.dy - m.y, 2)), 0, 0.001);
            } else {
              near(ctx, '펼친 반지름(무리 중심에서 9px)', Math.sqrt(Math.pow(m.dx - cx, 2) + Math.pow(m.dy - cy, 2)), MAP_SPREAD.radius, 0.02);
              eq(ctx, '펼친 점은 실제 위치에서 옮겨 찍음', Math.sqrt(Math.pow(m.dx - m.x, 2) + Math.pow(m.dy - m.y, 2)) > 0.5, true);
            }
          });
        });
      }
    });
    // 초기 선택: 기본 정수장은 수도권 지도(성남)에서만 선택 표시, 본토 지도는 첫 점이 Tab 정지점
    eq('map', '초기 선택 점', [ms.dom.main.filter((d) => d.selected).length, ms.dom.metro.filter((d) => d.selected).map((d) => d.name)], [0, ['성남']]);
    eq('map', '선택 점만 고리 보임', [ms.dom.metro.find((d) => d.selected).haloOpacity, ms.dom.metro.filter((d) => !d.selected).every((d) => d.haloOpacity === '0' || d.haloOpacity === 0), ms.dom.main.every((d) => d.haloOpacity === '0' || d.haloOpacity === 0)], ['1', true, true]);
    eq('map', 'Tab 정지점(지역마다 하나)', [ms.dom.main.filter((d) => d.tab === '0').map((d) => d.name), ms.dom.metro.filter((d) => d.tab === '0').map((d) => d.name)], [[mainFacs[0].name], ['성남']]);
    eq('map', 'aria-pressed', [ms.markers.filter((x) => x.pressed === 'true').map((x) => x.name)], [['성남']]);
    eq('map', '지도 안내 칸(초기)', ms.infoPanel, expectedView(expected.facilities.find((f) => f.name === '성남')).mapInfo);
    log('   지도 점: 39곳(본토 30 + 수도권 9), 겹침 펼침 ' + ms.markers.filter((x) => x.spread).map((x) => x.region + ':' + x.name).join(', '));

    // --- 3) 정수장 39곳 전환(선택 상자) + 그래프·툴팁 ---
    const sweep = await cdp.evaluate('(' + pageSweep.toString() + ')()');
    eq('sweep', '선택 상자 항목 수', sweep.count, 39);
    eq('sweep', '선택 상자 순서(표시 이름)', sweep.optionLabels, expected.facilities.map((f) => facilityLabel(f.name)));
    let tooltipChecks = 0, chartChecks = 0, uiChecks = 0, mapSyncChecks = 0;
    sweep.rows.forEach((r, i) => {
      const fac = expected.facilities[i];
      const v = expectedView(fac);
      const cm = chartModel(fac, COMPARE_ITEMS[0], null);
      const ctx = '[' + (i + 1) + '] ' + fac.name;
      eq(ctx, '선택 후 닫힘', r.open, false);
      eq(ctx, '선택 상자 표시', r.label, v.label);
      eq(ctx, '채수일 배지', r.date, v.date);
      eq(ctx, '결론 제목', r.verdictTitle, v.verdictTitle);
      eq(ctx, '결론 상세', r.verdictDetail, v.verdictDetail);
      eq(ctx, '결론 상태', r.verdictStatus, v.verdictStatus);
      eq(ctx, 'pH 값/배지/상태', [r.ph.value, r.ph.badge, r.ph.status, r.ph.dotHidden], [v.ph.value, v.ph.badge, v.ph.status, v.ph.dotHidden]);
      eq(ctx, 'pH 점 위치', r.ph.dotLeft, v.ph.dotLeft);
      eq(ctx, '탁도 값/단위/배지/상태', [r.turb.value, r.turb.unitHidden, r.turb.badge, r.turb.status], [v.turb.value, v.turb.unitHidden, v.turb.badge, v.turb.status]);
      eq(ctx, '탁도 막대 너비', r.turb.fill, v.turb.fill);
      eq(ctx, '잔류염소 값/단위/배지/상태', [r.cl.value, r.cl.unitHidden, r.cl.badge, r.cl.status], [v.cl.value, v.cl.unitHidden, v.cl.badge, v.cl.status]);
      eq(ctx, '잔류염소 막대 너비', r.cl.fill, v.cl.fill);
      eq(ctx, '대장균 값/배지/상태', [r.coli.value, r.coli.badge, r.coli.status], [v.coli.value, v.coli.badge, v.coli.status]);
      eq(ctx, '함께 검사한 항목 4줄', r.other, v.other);
      eq(ctx, '카드 아래 비교 줄(pH·탁도·잔류염소)', [r.phCompare, r.turbCompare, r.clCompare], [v.phLine, v.turbLine, v.clLine]);
      eq(ctx, '차트 제목', r.chartTitle, '12개월 변화');
      eq(ctx, '차트 항목 버튼 상태', r.chartTabs, tabsExp('탁도'));
      eq(ctx, '차트 아래 문구(기준)', r.chartDesc, cm.desc);
      eq(ctx, '차트 범례', r.legend, v.legend);
      eq(ctx, '차트 data 속성(시설·항목·비교)', [r.chartFacility, r.chartItem, r.chartCompare], [v.chartFacility, '탁도', '']);
      eq(ctx, '차트 눈금(0~보이는 값 최댓값×1.25)', r.chartTicks, cm.ticks);
      eq(ctx, '그래프 점 12개(월·좌표·값·설명·점)', r.points, cm.points);
      eq(ctx, '차트 선(그리는 순서·색·굵기·점선)', r.chartPaths, expectChartPaths(cm));
      eq(ctx, '채운 영역(A만)', r.chartAreas, expectChartAreas(cm));
      eq(ctx, '툴팁 12개(월·채수일·A·39곳 중앙값)', r.tips.map((t) => ({ title: t.title, lines: t.lines })), cm.tips);
      eq(ctx, '툴팁 보임·차트 안', r.tips.map((t) => [t.hidden, t.inside]), cm.tips.map(() => [false, true]));
      eq(ctx, '비교 카드 설명', r.compare.desc, v.compareDesc);
      eq(ctx, '비교 카드 머리글(B 없음)', r.compare.thead, v.compareHead);
      eq(ctx, '비교 카드 값 5행(B 없음)', r.compare.rows, v.compareRows);
      eq(ctx, '비교 선택 상자 표시', r.compare.value, '비교 안 함');
      eq(ctx, '비교 선택 상자 선택 항목', r.compare.selectedOpt, '비교 안 함');
      eq(ctx, '비교 선택 상자 목록(첫 항목 + A 제외 38곳 가나다순)', r.compare.opts, compareOptionsExp(fac.name).map((o) => o.label));
      eq(ctx, '함께 검사한 항목 설명', r.otherDesc, v.otherDesc);
      eq(ctx, '넘침·잘림 없음', r.overflow, []);
      // 지도 동기화: 선택한 정수장 점만 눌림·링, 지도 안내 칸도 같은 내용
      const region = inMetroExp(fac) ? 'metro' : 'main';
      const otherRegion = region === 'metro' ? 'main' : 'metro';
      const otherList = region === 'metro' ? mainFacs : metroFacs;
      eq(ctx, '지도 선택 점', [r.mapSel, r.mapPressed], [[region + ':' + fac.name], [fac.name]]);
      eq(ctx, '지도 Tab 정지점', r.mapTab0.slice().sort(), [region + ':' + fac.name, otherRegion + ':' + otherList[0].name].sort());
      eq(ctx, '지도 안내 칸', r.mapInfo, v.mapInfo);
      uiChecks += 18; chartChecks += 12; tooltipChecks += 12; mapSyncChecks += 3;
    });
    log('3) 정수장 전환(선택 상자): ' + sweep.count + '곳, 화면 값 ' + uiChecks + '묶음 대조');
    log('   그래프 점 ' + chartChecks + '개(39곳 × 12개월) 좌표·값·A 점 대조, 툴팁 ' + tooltipChecks + '개 대조');
    log('   비교 카드(5행·카드 아래 비교 줄·목록 39항목)·차트 눈금/선·지도 동기화 ' + mapSyncChecks + '묶음 대조');

    // --- 3b) 비교 기능: 실제 클릭으로 비교 상대 선택·항목 전환·해제·A=B 되돌림 ---
    const facOf = (n) => expected.facilities.find((f) => f.name === n);
    const checkCmpCard = (ctx, r, facName, bName) => {
      const fac = facOf(facName), bFac = bName ? facOf(bName) : null, v = expectedView(fac);
      eq(ctx, '비교 선택 표시', [r.compare, r.compareValue], [bName || null, bFac ? facilityLabel(bName) : '비교 안 함']);
      eq(ctx, '비교 카드 머리글', r.thead, ['항목', facilityLabel(facName)].concat(bFac ? [facilityLabel(bName)] : []).concat(['39곳 중앙값', '먹는물 기준']));
      eq(ctx, '비교 카드 값', r.rows, tableRowsExp(fac, bFac));
      eq(ctx, '비교 카드 설명', r.compareDesc, v.compareDesc);
      eq(ctx, '카드 아래 비교 줄(pH·탁도·잔류염소)', [r.phLine, r.turbLine, r.clLine], [v.phLine, v.turbLine, v.clLine]);
      eq(ctx, '비교 선택 상자 목록', r.opts, compareOptionsExp(facName).map((o) => [o.value, o.label]));
      eq(ctx, '비교 선택 상자 선택 항목', r.selOpt, bFac ? facilityLabel(bName) : '비교 안 함');
      eq(ctx, '금지 문구 없음(좋음/나쁨/더 안전함/순위)', r.forbidden, false);
    };
    const checkChartStep = (ctx, r, facName, itemCol, bName) => {
      const fac = facOf(facName), item = compareItemExp(itemCol), bFac = bName ? facOf(bName) : null;
      const cm = chartModel(fac, item, bFac);
      eq(ctx, '차트 항목 상태', r.item, item.col);
      eq(ctx, '차트 항목 버튼', r.tabs, tabsExp(item.col));
      eq(ctx, '차트 data 속성(시설·항목·비교)', r.svgAttrs, [facName, item.col, bName || '']);
      eq(ctx, '차트 설명문(aria)', r.aria, cm.aria);
      eq(ctx, '차트 눈금', r.ticks, cm.ticks);
      eq(ctx, '차트 점 12개(월·좌표·값·설명·점)', r.points, cm.points);
      eq(ctx, '차트 선(그리는 순서·색·굵기·점선)', r.paths, expectChartPaths(cm));
      eq(ctx, '채운 영역(A만)', r.areas, expectChartAreas(cm));
      eq(ctx, '툴팁 12개(월·채수일·각 선 값)', r.tips.map((t) => ({ title: t.title, lines: t.lines })), cm.tips);
      eq(ctx, '툴팁 보임·차트 안', r.tips.map((t) => [t.hidden, t.inside]), cm.tips.map(() => [false, true]));
      eq(ctx, '범례', r.legend, cm.series.map((s) => s.name));
      eq(ctx, '차트 아래 문구(기준)', r.desc, cm.desc);
      eq(ctx, '차트 y축(최소·최대·눈금)', r.scale, { min: cm.scale.min, max: cm.scale.max, ticks: cm.scale.ticks });
      eq(ctx, '차트 점별 값·y좌표', r.model, cm.months.map((m) => ({ ym: m.ym, date: m.date, x: m.x, a: m.a, b: m.b, median: m.median, ya: m.ys.a, yb: m.ys.b, yMedian: m.ys.median })));
    };
    const cmp = await cdp.evaluate('(' + pageCompare.toString() + ')()');
    log('3b) 비교 기능: 비교할 정수장 목록·차트 항목 버튼·정수장 목록을 실제 클릭');
    eq('cmp', '비교할 정수장 목록 열기(첫 항목 "비교 안 함" 활성, 39항목)', [cmp.open.opened, cmp.open.expanded, cmp.open.active, cmp.open.optCount, cmp.open.closedAfter], [true, 'true', '비교 안 함', 39, true]);
    eq('cmp', '항목 클릭 성공', [cmp.clickedB, cmp.clickedNone, cmp.clickedBAgain, cmp.clickedAeqB, cmp.clickedSuji, cmp.clickedSujiB, cmp.clickedBack], [true, true, true, true, true, true, true]);

    // (1) 출발: A = 청주(생활), 비교 안 함
    checkCmpCard('cmp[setup]', cmp.steps.setup, '청주(생활)', null);
    checkChartStep('cmp[setup]', cmp.steps.setup, '청주(생활)', '탁도', null);

    // (2) "천안" 클릭 → 표·카드 줄·차트(선 3개) 모두 바뀜
    checkCmpCard('cmp[천안]', cmp.steps.b, '청주(생활)', '천안');
    checkChartStep('cmp[천안]', cmp.steps.b, '청주(생활)', '탁도', '천안');
    eq('cmp[천안]', '선택 후 상자 닫힘', [cmp.steps.b.listboxHidden, cmp.steps.b.expanded], [true, 'false']);
    eq('cmp[천안]', '정답: 표 5행(청주(생활)·천안·39곳 중앙값)', cmp.steps.b.rows, [
      ['탁도', '0.09 NTU', '0.06 NTU', '0.06 NTU', '0.5 NTU 이하'],
      ['총트리할로메탄', '0.029 mg/L', '0.014 mg/L', '0.020 mg/L', '0.1 mg/L 이하'],
      ['잔류염소', '0.88 mg/L', '0.83 mg/L', '0.85 mg/L', '4.0 mg/L 이하'],
      ['pH', '7.7', '7.5', '7.3', '5.8~8.5'],
      ['경도', '53 mg/L', '54 mg/L', '53 mg/L', '300 mg/L 이하']]);
    eq('cmp[천안]', '정답: 카드 아래 비교 줄', [cmp.steps.b.phLine, cmp.steps.b.turbLine, cmp.steps.b.clLine], [
      '수자원공사 39곳 중앙값 7.3보다 0.4 높음', '수자원공사 39곳 중앙값 0.06보다 0.03 높음', '수자원공사 39곳 중앙값 0.85보다 0.03 높음']);
    eq('cmp[천안]', '선 3개(그리는 순서: 중앙값 점선 → B → A)', cmp.steps.b.paths.map((p) => [p.series, p.stroke, p.w, p.dash]), [
      ['median', '#8A94A6', '2', '6 4'], ['b', '#D9772B', '2', null], ['a', '#416CB7', '2', null]]);
    eq('cmp[천안]', '범례 3개', cmp.steps.b.legend, ['청주(생활) 정수장', '천안 정수장', '39곳 중앙값']);
    eq('cmp[천안]', 'A만 채운 영역', cmp.steps.b.areas, [{ fill: '#416CB7', opacity: '0.1', stroke: 'none' }]);

    // (3) 항목 버튼 클릭: 총트리할로메탄(정답: 2025년 8월 0.036/0.034/0.033) · 잔류염소 · pH · 경도
    checkChartStep('cmp[THM]', cmp.steps.thm, '청주(생활)', '총트리할로메탄', '천안');
    checkChartStep('cmp[잔류염소]', cmp.steps.cl, '청주(생활)', '잔류염소', '천안');
    checkChartStep('cmp[pH]', cmp.steps.ph, '청주(생활)', '수소이온농도', '천안');
    checkChartStep('cmp[경도]', cmp.steps.hard, '청주(생활)', '경도', '천안');
    eq('cmp[항목]', '차트 아래 기준 문구(항목마다)', [cmp.steps.thm.desc, cmp.steps.cl.desc, cmp.steps.ph.desc, cmp.steps.hard.desc], [
      '2025년 1월~12월 · 먹는물 기준 0.1 mg/L 이하', '2025년 1월~12월 · 먹는물 기준 4.0 mg/L 이하', '2025년 1월~12월 · 먹는물 기준 5.8~8.5', '2025년 1월~12월 · 먹는물 기준 300 mg/L 이하']);
    eq('cmp[THM]', '정답: 2025년 8월 청주/천안/39곳 중앙값', [cmp.steps.thm.model[7].a, cmp.steps.thm.model[7].b, cmp.steps.thm.model[7].median], [0.036, 0.034, 0.033]);
    near('cmp[THM]', '2025년 8월 점 y(청주)', cmp.steps.thm.model[7].ya, 38.4, 0.01);
    near('cmp[THM]', '2025년 8월 점 y(천안)', cmp.steps.thm.model[7].yb, 42.93, 0.01);
    near('cmp[THM]', '2025년 8월 점 y(중앙값)', cmp.steps.thm.model[7].yMedian, 45.2, 0.01);
    eq('cmp[THM]', '2025년 8월 점(선 그리는 순서: 중앙값→B→A)', cmp.steps.thm.points[7].dots.map((d) => [d.series, d.cy, d.fill]), [
      ['median', '45.2', '#8A94A6'], ['b', '42.93', '#D9772B'], ['a', '38.4', '#416CB7']]);
    eq('cmp[THM]', '2025년 8월 툴팁', cmp.steps.thm.tips[7], { hidden: false, title: '2025년 8월', lines: [['채수일', '2025-08-05'], ['청주(생활) 정수장', '0.036 mg/L'], ['천안 정수장', '0.034 mg/L'], ['39곳 중앙값', '0.033 mg/L']], inside: true });
    eq('cmp[pH]', 'pH 세로축 5.8~8.5 고정', cmp.steps.ph.scale, { min: 5.8, max: 8.5, ticks: [6.0, 6.5, 7.0, 7.5, 8.0, 8.5] });
    eq('cmp[pH]', 'pH 눈금 글자', cmp.steps.ph.ticks, ['6.0', '6.5', '7.0', '7.5', '8.0', '8.5']);
    [['탁도', cmp.steps.b], ['총트리할로메탄', cmp.steps.thm], ['잔류염소', cmp.steps.cl], ['경도', cmp.steps.hard]].forEach((pair) => {
      const cm = chartModel(facOf('청주(생활)'), compareItemExp(pair[0]), facOf('천안'));
      const vals = [];
      cm.months.forEach((m) => [m.a, m.b, m.median].forEach((v) => { if (v !== null) vals.push(v); }));
      const max = Math.max.apply(null, vals);
      near('cmp[' + pair[0] + ']', '세로축 최소 0', pair[1].scale.min, 0, 1e-9);
      near('cmp[' + pair[0] + ']', '세로축 최대 = 보이는 값 최댓값 × 1.25 (' + max + ' × 1.25)', pair[1].scale.max, max * 1.25, 1e-9);
    });

    // (4) 탁도 버튼으로 되돌리면 그대로 3개 선
    checkChartStep('cmp[탁도로]', cmp.steps.tabBack, '청주(생활)', '탁도', '천안');

    // (5) "비교 안 함" 클릭 → B 열·주황 선이 함께 사라짐
    checkCmpCard('cmp[비교안함]', cmp.steps.none, '청주(생활)', null);
    checkChartStep('cmp[비교안함]', cmp.steps.none, '청주(생활)', '탁도', null);
    eq('cmp[비교안함]', 'B 열·B 선·B 범례 없음', [
      cmp.steps.none.thead.indexOf('천안 정수장'), cmp.steps.none.thead.length, cmp.steps.none.paths.filter((p) => p.series === 'b').length,
      cmp.steps.none.legend, cmp.steps.none.thead], [-1, 4, 0, ['청주(생활) 정수장', '39곳 중앙값'], ['항목', '청주(생활) 정수장', '39곳 중앙값', '먹는물 기준']]);
    eq('cmp[비교안함]', 'B 값(천안)·점 없음', [cmp.steps.none.rows.some((row) => row.length !== 4), cmp.steps.none.points.some((p) => p.dots.some((d) => d.series === 'b'))], [false, false]);

    // (6) A를 B(천안)와 같은 정수장으로 바꾸면 비교를 "비교 안 함"으로 되돌림
    eq('cmp[A=B]', 'A=B가 되기 전 B는 천안', cmp.beforeAeqB, '천안');
    eq('cmp[A=B]', '위쪽 목록에서 천안 선택', [cmp.steps.aeqb.selected, cmp.steps.aeqb.facilityValue, cmp.steps.aeqb.compare], ['천안', '천안 정수장', null]);
    checkCmpCard('cmp[A=B]', cmp.steps.aeqb, '천안', null);
    checkChartStep('cmp[A=B]', cmp.steps.aeqb, '천안', '탁도', null);
    eq('cmp[A=B]', 'B 열·주황 선 사라짐', [cmp.steps.aeqb.thead, cmp.steps.aeqb.paths.filter((p) => p.series === 'b').length, cmp.steps.aeqb.legend], [['항목', '천안 정수장', '39곳 중앙값', '먹는물 기준'], 0, ['천안 정수장', '39곳 중앙값']]);
    eq('cmp[A=B]', '목록에서 A(천안) 제외(첫 항목 + 38곳)', [cmp.steps.aeqb.opts.length, cmp.steps.aeqb.opts.some((o) => o[0] === '천안'), cmp.steps.aeqb.opts[0]], [39, false, ['', '비교 안 함']]);

    // (7) A 자신·없는 정수장은 B로 거부
    eq('cmp[거부]', 'A 자신을 B로 선택 거부', cmp.rejectSelf, { ret: false, compare: null });
    eq('cmp[거부]', '없는 정수장 거부', cmp.rejectMissing, { ret: false, compare: null });

    // (8) A를 수지로 바꾼 뒤 천안을 비교하면 표·차트가 모두 새 값
    eq('cmp[수지]', 'A 변경 후 비교', [cmp.clickedSuji, cmp.sujiCompareNull, cmp.clickedSujiB], [true, null, true]);
    checkCmpCard('cmp[수지 vs 천안]', cmp.steps.suji, '수지', '천안');
    checkChartStep('cmp[수지 vs 천안]', cmp.steps.suji, '수지', '탁도', '천안');
    eq('cmp[수지]', 'A를 바꾸면 카드·표·차트가 모두 바뀜', [
      cmp.steps.suji.rows.map((row) => row[1]).join('|') !== cmp.steps.aeqb.rows.map((row) => row[1]).join('|'),
      cmp.steps.suji.thead[1] !== cmp.steps.aeqb.thead[1],
      cmp.steps.suji.points.map((p) => p.dots.map((d) => d.cy).join(',')).join('|') !== cmp.steps.aeqb.points.map((p) => p.dots.map((d) => d.cy).join(',')).join('|'),
      cmp.steps.suji.phLine !== cmp.steps.aeqb.phLine
    ], [true, true, true, true]);

    // (9) A를 청주(생활)로 바꿔도 B(천안) 유지, A 자신은 거부, 함수로 비교 해제
    eq('cmp[유지]', 'A를 바꿔도 B 유지', [cmp.clickedBack, cmp.steps.kept.selected, cmp.steps.kept.compare, cmp.steps.kept.thead], [true, '청주(생활)', '천안', ['항목', '청주(생활) 정수장', '천안 정수장', '39곳 중앙값', '먹는물 기준']]);
    checkCmpCard('cmp[유지]', cmp.steps.kept, '청주(생활)', '천안');
    checkChartStep('cmp[유지]', cmp.steps.kept, '청주(생활)', '탁도', '천안');
    eq('cmp[유지]', '비교 중 A 자신은 거부', cmp.selfWhileCompared, { ret: false, compare: '천안' });
    eq('cmp[유지]', '함수로 비교 해제', [cmp.clearedByFn, cmp.steps.cleared.compare, cmp.steps.cleared.thead.length], [true, null, 4]);
    checkCmpCard('cmp[해제]', cmp.steps.cleared, '청주(생활)', null);
    checkChartStep('cmp[해제]', cmp.steps.cleared, '청주(생활)', '탁도', null);

    // (10) 함수 단위 검사: diffText · getMedian · 항목 정의
    eq('cmp[단위]', 'diffText 15개', cmp.units.diff, [
      '0.03 높음', '중앙값과 같음', '0.02 낮음', '결과 없음', '결과 없음', '결과 없음',
      '0.4 높음', '0.009 높음', '0.006 낮음', '중앙값과 같음', '0.01 높음', '1 높음', '1 낮음', '중앙값과 같음', '중앙값과 같음']);
    eq('cmp[단위]', 'getMedian 12개월 × 5항목 = CSV에서 직접 구한 중앙값', cmp.units.medians, COMPARE_ITEMS.map((it) => ({
      col: it.col, vals: Array.from({ length: 12 }, (_, k) => medianExp('2025-' + String(k + 1).padStart(2, '0'), it))
    })));
    eq('cmp[단위]', 'getMedian 2025-12 값(이름으로도 찾음)', cmp.units.byName, [7.3, 0.02, 0.06]);
    eq('cmp[단위]', '비교 항목 정의 5개', cmp.units.items, [
      ['탁도', '탁도', 'NTU', 2, '0.5 NTU 이하'],
      ['총트리할로메탄', '총트리할로메탄', 'mg/L', 3, '0.1 mg/L 이하'],
      ['잔류염소', '잔류염소', 'mg/L', 2, '4.0 mg/L 이하'],
      ['수소이온농도', 'pH', '', 1, '5.8~8.5'],
      ['경도', '경도', 'mg/L', 0, '300 mg/L 이하']]);
    log('   비교 상대 선택·해제, A=B 되돌림, 항목 5개 전환, 카드 줄·표·차트(선·점·툴팁·눈금·범례) 대조');

    // --- 4) 지도: 실제 마우스 호버·클릭으로 39곳 모두 바꿔 보기 ---
    await cdp.evaluate('window.__report.selectFacility("성남"); window.scrollTo(0, 0); true');
    const baseMarkers = await cdp.evaluate('window.__report.mapInfo.markers()');
    let clickChecks = 0, hoverChecks = 0;
    for (let i = 0; i < expected.facilities.length; i++) {
      const fac = expected.facilities[i];
      const v = expectedView(fac);
      const region = inMetroExp(fac) ? 'metro' : 'main';
      const svgId = region === 'metro' ? 'metro-map' : 'main-map';
      const ctx = '지도클릭[' + (i + 1) + '] ' + fac.name;
      await cdp.evaluate('document.querySelector(' + JSON.stringify('#' + svgId + ' .map-marker[data-name="' + fac.name + '"]') + ').scrollIntoView({ block: "center", inline: "nearest" }); true');
      await sleep(50);
      const p = await cdp.evaluate('(function () { var m = window.__report.mapInfo.markers().filter(function (x) { return x.name === ' + JSON.stringify(fac.name) + '; })[0]; return [m.clientX, m.clientY]; })()');
      const hit = await cdp.evaluate('(function () { var el = document.elementFromPoint(' + p[0] + ', ' + p[1] + '); var g = el && el.closest ? el.closest(".map-marker") : null; return g ? g.getAttribute("data-name") : null; })()');
      eq(ctx, '그 자리에 그 점이 있음', hit, fac.name);
      await mouseMove(cdp, p[0], p[1]);
      await sleep(40);
      const tip = await cdp.evaluate('(' + readTip.toString() + ')(' + JSON.stringify(region) + ')');
      eq(ctx, '호버 툴팁', [tip.hidden, tip.name, tip.title, tip.lines, tip.inside, tip.otherHidden], [false, fac.name, v.tip.title, v.tip.lines, true, true]);
      await mouseClick(cdp, p[0], p[1]);
      await sleep(40);
      const st = await cdp.evaluate('(' + readState.toString() + ')()');
      eq(ctx, '클릭 후 선택', [st.selected, st.value, st.date], [fac.name, v.label, v.date]);
      eq(ctx, '클릭 후 배너', [st.verdictTitle, st.verdictDetail, st.verdictStatus], [v.verdictTitle, v.verdictDetail, v.verdictStatus]);
      eq(ctx, '클릭 후 지도 안내 칸', st.info, v.mapInfo);
      const otherList = region === 'metro' ? mainFacs : metroFacs;
      eq(ctx, '클릭 후 점 상태', [st.sel, st.pressed, st.tab0.slice().sort()], [[region + ':' + fac.name], [fac.name], [region + ':' + fac.name, (region === 'metro' ? 'main' : 'metro') + ':' + otherList[0].name].sort()]);
      clickChecks += 5; hoverChecks += 1;
    }
    // 마우스를 지도 밖으로 옮기면 툴팁이 사라진다
    await mouseMove(cdp, 5, 5);
    await sleep(60);
    const tipGone = await cdp.evaluate('[' + readTip.toString() + '("main").hidden, ' + readTip.toString() + '("metro").hidden]');
    eq('map', '지도 밖으로 나가면 툴팁 숨김', tipGone, [true, true]);
    log('4) 지도 마우스: 39곳 실제 포인터 호버(' + hoverChecks + '개 툴팁) → 클릭(' + clickChecks + '묶음 대조)으로 정수장 전환');

    // --- 5) 지도: 키보드 이동·선택 ---
    await cdp.evaluate('window.__report.selectFacility("성남"); true');
    const clickMetroSungnam = await cdp.evaluate('(function () { var g = document.querySelector("#metro-map .map-marker.is-selected"); g.scrollIntoView({ block: "center", inline: "nearest" }); g.focus(); return document.activeElement === g; })()');
    eq('map-kbd', '수도권 지도 선택 점에 포커스', clickMetroSungnam, true);
    const curM = baseMarkers.filter((x) => x.region === 'metro');
    const curMain = baseMarkers.filter((x) => x.region === 'main');
    const downFromSungnam = pickDirection(curM, '성남', 'ArrowDown');
    await keyTap(cdp, 'ArrowDown');
    await sleep(40);
    let st = await cdp.evaluate('(' + readState.toString() + ')()');
    eq('map-kbd', 'ArrowDown → 가장 가까운 아래 점(' + downFromSungnam + ')', st.focusName, downFromSungnam);
    const tipK = await cdp.evaluate('(' + readTip.toString() + ')("metro")');
    eq('map-kbd', '포커스 이동 시 툴팁', [tipK.hidden, tipK.name], [false, downFromSungnam]);
    await keyTap(cdp, 'Enter');
    await sleep(40);
    st = await cdp.evaluate('(' + readState.toString() + ')()');
    eq('map-kbd', 'Enter → 그 정수장 선택', [st.selected, st.value, st.sel, st.focusName], [downFromSungnam, facilityLabel(downFromSungnam), ['metro:' + downFromSungnam], downFromSungnam]);
    // End → 수도권 지도 마지막 점(CSV 순서)
    const lastMetro = metroFacs[metroFacs.length - 1].name;
    await keyTap(cdp, 'End');
    await sleep(40);
    const focusEnd = await cdp.evaluate('document.activeElement.getAttribute("data-name")');
    eq('map-kbd', 'End → 마지막 점', focusEnd, lastMetro);
    await keyTap(cdp, 'Enter');
    await sleep(40);
    st = await cdp.evaluate('(' + readState.toString() + ')()');
    eq('map-kbd', 'Enter → 마지막 점 선택', [st.selected, st.sel, st.tab0.slice().sort()], [lastMetro, ['metro:' + lastMetro], ['main:' + mainFacs[0].name, 'metro:' + lastMetro].sort()]);
    // 본토 지도: 선택된 점이 없으므로 첫 점이 Tab 정지점 → End 는 본토 마지막 점, 그다음 ArrowLeft 는 왼쪽 점
    const firstMain = mainFacs[0].name, lastMain = mainFacs[mainFacs.length - 1].name;
    const focusMainFirst = await cdp.evaluate('(function () { var g = document.querySelector("#main-map .map-marker[tabindex=\\"0\\"]"); g.scrollIntoView({ block: "center", inline: "nearest" }); g.focus(); return g.getAttribute("data-name"); })()');
    eq('map-kbd', '본토 지도 Tab 정지점은 첫 점', focusMainFirst, firstMain);
    await keyTap(cdp, 'End');
    await sleep(40);
    eq('map-kbd', '본토 End → 마지막 점', await cdp.evaluate('document.activeElement.getAttribute("data-name")'), lastMain);
    const leftFromLast = pickDirection(curMain, lastMain, 'ArrowLeft');
    await keyTap(cdp, 'ArrowLeft');
    await sleep(40);
    eq('map-kbd', 'ArrowLeft → 왼쪽 점(' + leftFromLast + ')', await cdp.evaluate('document.activeElement.getAttribute("data-name")'), leftFromLast);
    await keyTap(cdp, 'Enter');
    await sleep(40);
    st = await cdp.evaluate('(' + readState.toString() + ')()');
    eq('map-kbd', '본토 Enter → 선택', [st.selected, st.sel, st.focusName], [leftFromLast, ['main:' + leftFromLast], leftFromLast]);
    await keyTap(cdp, 'Escape');
    await sleep(40);
    eq('map-kbd', 'Escape → 툴팁 숨김', (await cdp.evaluate('(' + readTip.toString() + ')("main").hidden')), true);
    log('5) 지도 키보드: 포커스 이동·Enter 선택·Home/End·Escape 확인');

    // --- 6) '맨 위 리포트로 이동' 버튼 ---
    await cdp.evaluate('document.getElementById("map-top-btn").scrollIntoView({ block: "center" }); true');
    await sleep(80);
    const btnPos = await cdp.evaluate('(function () { var b = document.getElementById("map-top-btn").getBoundingClientRect(); return [b.left + b.width / 2, b.top + b.height / 2]; })()');
    const yBefore = await cdp.evaluate('window.scrollY');
    await mouseClick(cdp, btnPos[0], btnPos[1]);
    let scrolledTop = false;
    for (let i = 0; i < 40; i++) { await sleep(50); if ((await cdp.evaluate('window.scrollY')) === 0) { scrolledTop = true; break; } }
    eq('map', '아래로 스크롤된 상태였다', yBefore > 100, true);
    eq('map', '맨 위로 버튼 → scrollY 0', scrolledTop, true);
    await cdp.evaluate('window.__report.selectFacility("성남"); true');

    // --- 7) 합성 자료(빈칸·기준 초과·경계값) ---
    const syn = await cdp.evaluate('(' + pageSynthetic.toString() + ')()');
    log('7) 합성 자료 상태 검사(빈칸 달은 선을 끊고 점을 찍지 않음 · 비교표 "결과 없음")');
    const synRows = syntheticRowsExp();
    const synFac = { name: '테스트', cap: '0', loc: '', src: '호소수', rows: synRows };
    const synV = expectedView(synFac);
    const synCm = chartModel(synFac, COMPARE_ITEMS[0], null);
    const monthModel = (cm) => cm.months.map((m) => ({ ym: m.ym, date: m.date, x: m.x, a: m.a, b: m.b, median: m.median, ya: m.ys.a, yb: m.ys.b, yMedian: m.ys.median }));
    const tipLines = (cm) => cm.tips.map((t) => ({ hidden: false, title: t.title, lines: t.lines.map((l) => l[0] + '=' + l[1]) }));
    // A: 12개월(빈칸 3개월)
    eq('synA', '최근 달(12월) 결론', [syn.A.verdictTitle, syn.A.verdictStatus], ['검사한 4개 항목 모두 기준 이내입니다', 'ok']);
    eq('synA', '차트 data 속성', syn.A.chartAttrs, ['테스트', '탁도', '']);
    eq('synA', '빈칸 월(1·7·8월) A 값 없음', synCm.months.map((m, i) => (m.a === null ? i : -1)).filter((i) => i >= 0), [0, 6, 7]);
    eq('synA', '차트 점 12개(빈칸 달은 A 점 없이 중앙값 점만)', syn.A.chart.points, synCm.points);
    eq('synA', '빈칸 달 점 구성(0으로 그리지 않음)', [0, 6, 7].map((i) => syn.A.chart.points[i].dots.map((d) => d.series)), [['median'], ['median'], ['median']]);
    eq('synA', '빈칸 달 설명문', syn.A.chart.points[6].aria, '2025년 7월, 테스트 정수장 탁도 결과 없음, 39곳 중앙값 탁도 ' + valueTextExp(synCm.months[6].median, COMPARE_ITEMS[0]));
    eq('synA', '모든 점 흰 테두리·반지름 3', syn.A.chart.points.every((p) => p.dots.length >= 1 && p.dots.every((d) => d.stroke === '#FFFFFF' && d.r === '3')), true);
    eq('synA', '선 끊김: 중앙값 1줄 + A 2줄(2~6월·9~12월 구간)', [syn.A.chart.paths.length, syn.A.chart.areas.length, synCm.segments.a.drawn, synCm.segments.median.drawn, synCm.segments.a.runs], [3, 2, 2, 1, [5, 4]]);
    eq('synA', '차트 선(색·굵기·점선)', syn.A.chart.paths, expectChartPaths(synCm));
    eq('synA', '채운 영역(A 구간 2개)', syn.A.chart.areas, expectChartAreas(synCm));
    eq('synA', '차트 눈금(0~보이는 값 최댓값×1.25)', syn.A.chart.ticks, synCm.ticks);
    eq('synA', '차트 점별 값·y좌표(빈칸 달 A는 null)', syn.A.chart.model, monthModel(synCm));
    eq('synA', '툴팁 12개(빈칸 달은 결과 없음)', syn.A.chart.tips, tipLines(synCm));
    eq('synA', '빈칸 달 툴팁(7월)', syn.A.chart.tips[6], { hidden: false, title: '2025년 7월', lines: ['채수일=2025-07-05', '테스트 정수장=결과 없음', '39곳 중앙값=' + valueTextExp(synCm.months[6].median, COMPARE_ITEMS[0])] });
    eq('synA', '차트 아래 문구(1~12월)', syn.A.chartDesc, synCm.desc);
    eq('synA', '범례(A + 39곳 중앙값)', syn.A.legend, ['테스트 정수장', '39곳 중앙값']);
    eq('synA', '카드 아래 비교 줄', [syn.A.phCompare, syn.A.turbCompare, syn.A.clCompare], [synV.phLine, synV.turbLine, synV.clLine]);
    eq('synA', '비교 카드(B 없음, THM 빈칸 → 결과 없음)', [syn.A.compareHead, syn.A.compareRows, syn.A.compareValue], [['항목', '테스트 정수장', '39곳 중앙값', '먹는물 기준'], tableRowsExp(synFac, null), '비교 안 함']);
    eq('synA', '차트 설명(1~12월)', syn.A.otherDesc, '2025년 12월 검사');
    // B: 빈칸 투성이 + 소재지 없음
    eq('synB', '채수일', syn.B.date, MISSING);
    eq('synB', 'pH 값/배지/상태/점숨김/카드', [syn.B.phValue, syn.B.phBadge, syn.B.phStatus, syn.B.phDotHidden, syn.B.phCardMissing], [MISSING, MISSING, 'missing', true, true]);
    eq('synB', '탁도 값/배지/단위숨김/막대0/빈막대', [syn.B.turbValue, syn.B.turbBadge, syn.B.turbUnitHidden, syn.B.turbFill, syn.B.turbFillEmpty], [MISSING, MISSING, true, '0%', true]);
    eq('synB', '잔류염소(값 있음)', [syn.B.clValue, syn.B.clBadge, syn.B.clFill], ['0.50', '기준 이내', '12.5%']);
    eq('synB', '대장균(불검출+빈칸 → 자료 없음)', [syn.B.coliValue, syn.B.coliBadge, syn.B.coliStatus], [MISSING, MISSING, 'missing']);
    eq('synB', '결론(4개 중 1개)', [syn.B.verdictTitle, syn.B.verdictStatus, syn.B.verdictClass.includes('is-missing')], ['4개 항목 중 1개가 기준 이내입니다', 'missing', true]);
    eq('synB', '결론 상세(소재지 생략)', syn.B.verdictDetail, '2025년 1월 검사 · 테스트 정수장 · 수원 호소수');
    eq('synB', '함께 검사한 항목 전부 자료 없음', syn.B.other.map((o) => [o.value, o.status, o.icon]), [
      [MISSING, 'missing', 'other-check is-missing'], [MISSING, 'missing', 'other-check is-missing'],
      [MISSING, 'missing', 'other-check is-missing'], [MISSING, 'missing', 'other-check is-missing']]);
    eq('synB', '함께 검사한 항목 설명', syn.B.otherDesc, '2025년 1월 검사');
    eq('synB', '지도 안내 칸(합성: 소재지 없음·자료 없음)', syn.B.mapInfo, { name: '테스트 정수장', loc: '소재지 자료 없음', src: '수원 호소수', date: '최근 검사 2025년 1월', status: '기준 이내 1/4 · 자료 없음 3', dot: STATUS_CSS.missing });
    // C: 모두 기준 초과
    eq('synC', 'pH/탁도/잔류염소/대장균', [syn.C.phValue, syn.C.phBadge, syn.C.turbValue, syn.C.turbBadge, syn.C.clValue, syn.C.clBadge, syn.C.coliValue, syn.C.coliBadge], ['8.6', '기준 초과', '0.51', '기준 초과', '4.1', '기준 초과', '검출', '기준 초과']);
    eq('synC', '결론(0개)', [syn.C.verdictTitle, syn.C.verdictStatus, syn.C.verdictClass.includes('is-exceed')], ['4개 항목 중 0개가 기준 이내입니다', 'exceed', true]);
    eq('synC', '막대·점 100%', [syn.C.phDotLeft, syn.C.turbFill, syn.C.clFill], ['100%', '100%', '100%']);
    eq('synC', '함께 검사한 항목', syn.C.other.map((o) => [o.value, o.status, o.icon]), [
      ['101 CFU/mL', 'exceed', 'other-check is-exceed'], ['301 mg/L', 'exceed', 'other-check is-exceed'],
      ['부적합', 'exceed', 'other-check is-exceed'], ['적합', 'ok', 'other-check is-ok']]);
    eq('synC', '지도 안내 칸(전부 초과)', syn.C.mapInfo, { name: '테스트 정수장', loc: '소재지 자료 없음', src: '수원 호소수', date: '최근 검사 2025년 2월', status: '기준 이내 0/4 · 기준 초과 4', dot: STATUS_CSS.exceed });
    // D: 경계값
    eq('synD', 'pH 5.8 / 탁도 0.5 / 잔류염소 4.0', [syn.D.phValue, syn.D.phBadge, syn.D.turbValue, syn.D.turbBadge, syn.D.clValue, syn.D.clBadge, syn.D.coliValue, syn.D.coliBadge], ['5.8', '기준 이내', '0.5', '기준 이내', '4.0', '기준 이내', '불검출', '기준 이내']);
    eq('synD', '결론', [syn.D.verdictTitle, syn.D.verdictStatus], ['검사한 4개 항목 모두 기준 이내입니다', 'ok']);
    eq('synD', 'pH 점 0%, 막대 100%', [syn.D.phDotLeft, syn.D.turbFill, syn.D.clFill], ['0%', '100%', '100%']);
    eq('synD', '일반세균 100·경도 300 이내', syn.D.other.map((o) => [o.value, o.status]), [['100 CFU/mL', 'ok'], ['300 mg/L', 'ok'], ['적합', 'ok'], ['적합', 'ok']]);
    // E: pH만 미달
    eq('synE', 'pH 5.79 초과', [syn.E.phValue, syn.E.phBadge, syn.E.phDotLeft], ['5.79', '기준 초과', '0%']);
    eq('synE', '탁도 0.00 이내, 막대 0%', [syn.E.turbValue, syn.E.turbBadge, syn.E.turbFill, syn.E.turbFillEmpty], ['0.00', '기준 이내', '0%', false]);
    eq('synE', '결론(4개 중 3개)', [syn.E.verdictTitle, syn.E.verdictStatus], ['4개 항목 중 3개가 기준 이내입니다', 'exceed']);
    // F: 대장균 검출 + 빈칸
    eq('synF', '대장균 검출', [syn.F.coliValue, syn.F.coliBadge, syn.F.coliStatus], ['검출', '기준 초과', 'exceed']);
    eq('synF', '결론(4개 중 3개)', [syn.F.verdictTitle, syn.F.verdictStatus], ['4개 항목 중 3개가 기준 이내입니다', 'exceed']);
    // G: 대장균 불검출 + 빈칸
    eq('synG', '대장균 자료 없음', [syn.G.coliValue, syn.G.coliBadge, syn.G.coliStatus], [MISSING, MISSING, 'missing']);
    eq('synG', '결론(4개 중 3개, missing)', [syn.G.verdictTitle, syn.G.verdictStatus], ['4개 항목 중 3개가 기준 이내입니다', 'missing']);
    // H: 비교 상대(천안 정수장)와 나란히 + 합성 자료에는 총트리할로메탄 값이 없음
    const synCmH = chartModel(synFac, COMPARE_ITEMS[0], facOf('천안'));
    eq('synH', 'B(천안) 열 포함 머리글', syn.H.compareHead, ['항목', '테스트 정수장', '천안 정수장', '39곳 중앙값', '먹는물 기준']);
    eq('synH', '표 값 5행(천안 12월 값과 39곳 중앙값)', syn.H.compareRows, tableRowsExp(synFac, facOf('천안')));
    eq('synH', '총트리할로메탄 행: A 결과 없음 / 천안 / 중앙값', syn.H.compareRows[1], ['총트리할로메탄', '결과 없음', '0.014 mg/L', '0.020 mg/L', '0.1 mg/L 이하']);
    eq('synH', '카드 아래 비교 줄', [syn.H.phCompare, syn.H.turbCompare, syn.H.clCompare], [synV.phLine, synV.turbLine, synV.clLine]);
    eq('synH', '차트(탁도, 천안 비교) 점 12개', syn.H.chart.points, synCmH.points);
    eq('synH', '차트 선·영역', [syn.H.chart.paths, syn.H.chart.areas], [expectChartPaths(synCmH), expectChartAreas(synCmH)]);
    eq('synH', '차트 범례 3개', syn.H.legend, ['테스트 정수장', '천안 정수장', '39곳 중앙값']);
    eq('synH', '툴팁: 빈칸 달 A는 결과 없음, B·중앙값은 값', syn.H.chart.tips[6], tipLines(synCmH)[6]);
    // I: 1개월만(값 대부분 빈칸) + 비교
    const synOne = { name: '테스트', cap: '0', loc: '', src: '호소수', rows: [synRows[0]] };
    eq('synI', '표 값(1월: A 대부분 결과 없음)', syn.I.compareRows, tableRowsExp(synOne, facOf('천안')));
    eq('synI', '카드 아래 비교 줄(값 없으면 "· 결과 없음")', [syn.I.phCompare, syn.I.turbCompare], [
      compareLineExp(null, medianExp('2025-01', compareItemExp('수소이온농도')), 1), compareLineExp(null, medianExp('2025-01', compareItemExp('탁도')), 2)]);
    eq('synI', '잔류염소 줄은 값 있음', syn.I.clCompare, compareLineExp('0.50', medianExp('2025-01', compareItemExp('잔류염소')), 2));

    // --- 8) 작은 창(960×600): 폭에 맞춰 0.75배, 세로는 스크롤 ---
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 960, height: 600, deviceScaleFactor: 1, mobile: false });
    await cdp.evaluate('window.scrollTo(0, 0); window.dispatchEvent(new Event("resize")); true');
    await sleep(200);
    const small = await cdp.evaluate('(' + pageSmallWindow.toString() + ')()');
    log('8) 작은 창 ' + small.inner.join('×') + ' → stage ' + small.stageTransform + ', viewport ' + small.viewportRect.join(', ') + ', 문서 ' + small.scroll.join('×'));
    eq('small', 'clientWidth 960', small.cw, 960);
    eq('small', 'stage 배율 0.75', small.stageTransform, 'scale(0.75)');
    checkRect('small', 'viewport(0.75배)', small.viewportRect, [0, 0, 960, 1690 * 0.75], 1);
    eq('small', '가로 스크롤 없음', small.scroll[0], 960);
    eq('small', '세로는 스크롤(문서 높이 = 0.75 × 무대)', Math.round(small.scroll[1]), Math.round(1690 * 0.75));
    eq('small', '목록 열림', small.opened, true);
    eq('small', '목록이 창 안에 있음', small.inWindow, true);
    eq('small', 'End → 마지막 항목', small.activeEnd, '운문 정수장');
    eq('small', '마지막 항목 보임', small.endVisible, true);
    eq('small', 'Escape → 닫힘', small.closedAfterEsc, true);
    eq('small', 'ArrowDown → 다시 열림', small.reopened, true);
    eq('small', 'Home + Enter → 첫 항목 선택', [small.selected, small.label], ['수지', '수지 정수장']);
    // 작은 창에서 지도 점 클릭·툴팁
    await cdp.evaluate('window.__report.selectFacility("성남"); document.querySelector("#main-map .map-marker[data-name=\\"부안\\"]").scrollIntoView({ block: "center", inline: "nearest" }); true');
    await sleep(80);
    const sp = await cdp.evaluate('(function () { var m = window.__report.mapInfo.markers().filter(function (x) { return x.name === "부안"; })[0]; return [m.clientX, m.clientY]; })()');
    const sHit = await cdp.evaluate('(function () { var el = document.elementFromPoint(' + sp[0] + ', ' + sp[1] + '); var g = el && el.closest ? el.closest(".map-marker") : null; return g ? g.getAttribute("data-name") : null; })()');
    await mouseMove(cdp, sp[0], sp[1]);
    await sleep(60);
    const sTip = await cdp.evaluate('(' + readTip.toString() + ')("main")');
    await mouseClick(cdp, sp[0], sp[1]);
    await sleep(60);
    const stS = await cdp.evaluate('(' + readState.toString() + ')()');
    const vBuan = expectedView(expected.facilities.find((f) => f.name === '부안'));
    eq('small', '작은 창 지도: 그 자리에 부안 점', sHit, '부안');
    eq('small', '작은 창 지도 툴팁', [sTip.hidden, sTip.name, sTip.title, sTip.lines, sTip.inside], [false, '부안', vBuan.tip.title, vBuan.tip.lines, true]);
    eq('small', '작은 창 지도 클릭 → 부안 선택', [stS.selected, stS.value, stS.date, stS.sel], ['부안', '부안 정수장', vBuan.date, ['main:부안']]);

    // --- 8b) 768px 이하: 비교표만 가로 스크롤(무대는 1280 폭 그대로 축소) ---
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 720, height: 900, deviceScaleFactor: 1, mobile: false });
    await cdp.evaluate('window.scrollTo(0, 0); window.dispatchEvent(new Event("resize")); true');
    await sleep(200);
    const narrow = await cdp.evaluate('(' + pageNarrow.toString() + ')()');
    log('8b) 768px 이하(창 ' + narrow.inner.join('×') + '): 비교표 상자 overflow-x ' + narrow.overflowX + ', 보이는 폭 ' + narrow.wrapClient + ' / 내용 ' + narrow.wrapScroll + ' (표 ' + narrow.tableW + '), scrollLeft ' + narrow.before + ' → ' + narrow.after);
    eq('narrow', '창 폭 720(768 이하)', [narrow.inner[0], narrow.cw], [720, 720]);
    eq('narrow', 'stage 배율 0.5625(1280 기준 축소)', narrow.stageTransform, 'scale(0.5625)');
    eq('narrow', '비교표 상자 가로 스크롤 가능', narrow.overflowX, 'auto');
    eq('narrow', '비교표 상자: 보이는 폭 < 내용 폭', [narrow.wrapClient, narrow.wrapScroll, narrow.wrapScroll > narrow.wrapClient], [1170, 1240, true]);
    eq('narrow', '비교표 최소 폭 1240', narrow.tableW, 1240);
    eq('narrow', '가로로 실제 스크롤됨(scrollLeft)', [narrow.before, narrow.after], [0, 40]);
    eq('narrow', '문서 전체는 가로 스크롤 없음', narrow.scroll[0], 720);
    eq('narrow', '문서 높이 = 0.5625 × 1690', Math.round(narrow.scroll[1]), Math.round(1690 * 0.5625));

    // --- 9) 네트워크·콘솔 ---
    const external = requests.filter((u) => !u.startsWith('file:///') && !u.startsWith('data:') && u !== 'about:blank');
    log('9) 네트워크 요청 ' + requests.length + '건(외부 ' + external.length + '건), 콘솔 오류 ' + consoleErrors.length + '건');
    eq('net', '외부 요청 없음', external, []);
    eq('net', '페이지 파일만 요청', requests.filter((u) => u.startsWith('file:///')).map((u) => decodeURIComponent(u).split('/').pop()), ['index.html']);
    eq('console', '오류 없음', consoleErrors, []);

    // --- 10) 최종 스크린샷(1280px 폭, 2배 해상도, 페이지 전체) ---
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 2, mobile: false });
    await cdp.evaluate('window.scrollTo(0, 0); window.dispatchEvent(new Event("resize")); window.__report.selectFacility("성남"); true');
    await sleep(300);
    const shotH = await cdp.evaluate('document.getElementById("stage").offsetHeight');
    const shot = await cdp.send('Page.captureScreenshot', { format: 'png', fromSurface: true, captureBeyondViewport: true, clip: { x: 0, y: 0, width: 1280, height: shotH, scale: 1 } });
    fs.writeFileSync(SHOT_PATH, Buffer.from(shot.data, 'base64'));
    log('10) 스크린샷 저장: ' + SHOT_PATH + ' (1280×' + shotH + ' @2x)');

    cdp.close();
    try { chrome.proc.kill(); } catch (e) { /* ignore */ }

    // --- 요약 ---
    log('');
    log('총 검사 항목(비교 단위): ' + checks + '개, 실패: ' + failures.length + '개');
    if (failures.length) {
      log('--- 실패 목록 ---');
      failures.slice(0, 80).forEach((f) => log('  ✗ ' + f));
      if (failures.length > 80) log('  ... 외 ' + (failures.length - 80) + '개');
      process.exitCode = 1;
    } else {
      log('모든 검사를 통과했습니다.');
    }
  }).catch((err) => {
    console.error('검증 실행 오류: ' + (err && err.stack || err));
    process.exitCode = 2;
  });
}

main();
