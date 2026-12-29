/*
 * verify.js — index.html을 실제 Chrome(headless)에서 열어
 *   1) 심어 둔 자료가 원본 CSV(한국수자원공사, 2025년)와 같은지
 *   2) 정수장 39곳을 실제 선택 상자 클릭으로 바꿀 때 화면 값이 CSV와 같은지
 *   3) 12개월 탁도 점의 좌표·툴팁(채수일·탁도)이 CSV와 같은지
 *   4) 빈칸(자료 없음)·기준 초과 같은 합성 자료에서 상태 표시가 맞는지
 *   5) 1280×720 배치와 작은 창에서의 동작이 맞는지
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

const FIELDS = ['ym', 'date', 'ph', 'turb', 'cl', 'coli1', 'coli2', 'bac', 'hard', 'odor', 'taste'];
const COLUMNS = ['검사연월', '채수일자', '수소이온농도', '탁도', '잔류염소', '총대장균군', '대장균_분원성대장균군', '일반세균', '경도', '냄새', '맛'];
const MISSING = '자료 없음';
const NODETECT = '불검출';
const GEO = { w: 757, h: 142, left: 34, right: 745, top: 22, bottom: 112, yMax: 0.6, ref: 0.5 };

function isBlank(v) { return v === null || v === undefined || String(v).trim() === ''; }
function toNumber(v) { if (isBlank(v)) return null; const n = Number(String(v).trim()); return Number.isFinite(n) ? n : null; }
function clamp(n, lo, hi) { return Math.min(hi, Math.max(lo, n)); }
function fmt(n) { return String(Math.round(n * 100) / 100); }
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
function yOf(v) { return GEO.bottom - (clamp(v, 0, GEO.yMax) / GEO.yMax) * (GEO.bottom - GEO.top); }
// 브라우저는 style.width의 "12.00%"를 "12%"로 정규화해 돌려준다 → 같은 표기로 맞춘다
function pct(s) { return s.replace(/(\.\d*?)0+%$/, '$1%').replace(/\.%$/, '%'); }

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
  return { totalRows: rows.length, columns: header.length, kwRows: kw.length, facilities };
}

function expectedView(fac) {
  const latest = fac.rows[fac.rows.length - 1];
  const ph = latest[2], turb = latest[3], cl = latest[4], coli1 = latest[5], coli2 = latest[6];
  const phS = judgeRange(ph, 5.8, 8.5), turbS = judgeRange(turb, 0, 0.5), clS = judgeRange(cl, 0, 4.0), coliS = judgeColi(coli1, coli2);
  const items = [phS, turbS, clS, coliS];
  const okCount = items.filter((s) => s === 'ok').length;
  const anyExceed = items.includes('exceed'), anyMissing = items.includes('missing');
  const parts = [ymLabel(latest[0]) + ' 검사', facilityLabel(fac.name)];
  if (!isBlank(fac.loc)) parts.push(fac.loc);
  parts.push(isBlank(fac.src) ? '수원 ' + MISSING : '수원 ' + fac.src);
  const phN = toNumber(ph), turbN = toNumber(turb), clN = toNumber(cl);
  const v = {
    selected: fac.name,
    label: facilityLabel(fac.name),
    date: dashDate(latest[1]),
    verdictTitle: okCount === 4 ? '검사한 4개 항목 모두 기준 이내입니다' : '4개 항목 중 ' + okCount + '개가 기준 이내입니다',
    verdictDetail: parts.join(' · '),
    verdictStatus: anyExceed ? 'exceed' : anyMissing ? 'missing' : 'ok',
    ph: { value: isBlank(ph) ? MISSING : ph, badge: statusText(phS), status: phS, dotLeft: phN === null ? '0%' : pct((clamp((phN - 5.8) / (8.5 - 5.8), 0, 1) * 100).toFixed(2) + '%'), dotHidden: phN === null },
    turb: { value: isBlank(turb) ? MISSING : turb, unitHidden: isBlank(turb), badge: statusText(turbS), status: turbS, fill: turbN === null ? '0%' : pct((clamp(turbN / 0.5, 0, 1) * 100).toFixed(2) + '%') },
    cl: { value: isBlank(cl) ? MISSING : cl, unitHidden: isBlank(cl), badge: statusText(clS), status: clS, fill: clN === null ? '0%' : pct((clamp(clN / 4.0, 0, 1) * 100).toFixed(2) + '%') },
    coli: { value: coliS === 'exceed' ? '검출' : coliS === 'ok' ? NODETECT : MISSING, badge: statusText(coliS), status: coliS },
    other: OTHER_DEFS.map((d) => {
      const raw = latest[d.idx];
      const s = d.judge(raw);
      return { name: d.name, value: isBlank(raw) ? MISSING : raw + (d.unit ? ' ' + d.unit : ''), status: s, raw: isBlank(raw) ? '' : raw, icon: 'other-check ' + (s === 'ok' ? 'is-ok' : s === 'exceed' ? 'is-exceed' : 'is-missing') };
    }),
    points: [], tips: [],
    chartDesc: '2025년 1월~12월 · 점선은 먹는물 수질기준 0.5 NTU',
    otherDesc: ymLabel(latest[0]) + ' 검사',
    chartFacility: fac.name
  };
  const n = fac.rows.length;
  fac.rows.forEach((r, i) => {
    const ym = r[0], date = r[1], raw = r[3];
    const num = toNumber(raw);
    const x = fmt(GEO.left + (GEO.right - GEO.left) * (n > 1 ? i / (n - 1) : 0));
    const y = num === null ? '' : fmt(yOf(num));
    const st = judgeRange(raw, 0, 0.5);
    v.points.push({ ym, date, turb: raw, x, y, cx: x, cy: num === null ? fmt(GEO.bottom) : y, aria: ym + ' 채수일 ' + (isBlank(date) ? MISSING : date) + ', 탁도 ' + (num === null ? MISSING : raw + ' NTU') + ', ' + statusText(st) });
    v.tips.push({ title: ymLabel(ym), k1: '채수일', v1: isBlank(date) ? MISSING : date, k2: '탁도', v2: num === null ? MISSING : raw + ' NTU' });
  });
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
      this.pending.set(id, { resolve, reject });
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

// ------------------------------------------------------------------
// 3. 페이지 안에서 실행할 코드
// ------------------------------------------------------------------
function pageSweep() {
  const rep = window.__report;
  const $ = (id) => document.getElementById(id);
  const trigger = $('facility-trigger');
  const options = Array.from(document.querySelectorAll('#facility-listbox [role=option]'));
  const optionLabels = options.map((o) => o.textContent);
  const rows = [];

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

  // 칸 밖으로 넘치는 글자·내용이 있는지(1280×720에서 잘림 없이 보여야 함)
  function overflow() {
    const out = [];
    // 1) 안쪽 요소가 카드·배너·헤더·푸터의 테두리 밖으로 나가는지(overflow:hidden에 잘리는지)
    for (const box of document.querySelectorAll('.header, .verdict, .card, .footer')) {
      const br = box.getBoundingClientRect();
      for (const el of box.querySelectorAll('*')) {
        if (el.closest('svg') || el.closest('#facility-select') || el.closest('#chart-tooltip')) continue;
        const r = el.getBoundingClientRect();
        if (r.width === 0 && r.height === 0) continue;
        if (r.right > br.right + 0.5 || r.left < br.left - 0.5 || r.bottom > br.bottom + 0.5 || r.top < br.top - 0.5) {
          out.push('outside:' + (el.className || el.id) + ' in ' + (box.className || box.id || box.tagName));
        }
      }
    }
    // 2) 한 줄 글자가 제 부모 칸 밖으로 삐져나가는지(줄바꿈 없음 규칙)
    for (const el of document.querySelectorAll('.card *, .header *, .verdict *, .footer *')) {
      if (el.children.length > 0 || !el.textContent.trim() || el.closest('svg') || el.closest('#chart-tooltip')) continue;
      const r = el.getBoundingClientRect(), p = el.parentElement.getBoundingClientRect();
      if (p.width > 0 && (r.right > p.right + 0.5 || r.left < p.left - 0.5)) out.push('clip:' + (el.className || el.id) + ' ' + el.textContent.trim().slice(0, 16));
    }
    return out;
  }

  function read() {
    const svg = $('chart');
    const pts = Array.from(svg.querySelectorAll('.chart-point')).map((g) => {
      const c = g.querySelector('circle');
      return { ym: g.getAttribute('data-ym'), date: g.getAttribute('data-date'), turb: g.getAttribute('data-turb'), x: g.getAttribute('data-x'), y: g.getAttribute('data-y'), cx: c.getAttribute('cx'), cy: c.getAttribute('cy'), aria: g.getAttribute('aria-label') };
    });
    const tips = pts.map((p, i) => readTip(i));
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
      chartDesc: $('chart-desc').textContent, otherDesc: $('other-desc').textContent,
      chartFacility: svg.getAttribute('data-facility'),
      chartAria: svg.getAttribute('aria-label'),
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

function pageLayout() {
  const r = (sel) => { const b = document.querySelector(sel).getBoundingClientRect(); return [b.left, b.top, b.width, b.height].map((n) => Math.round(n * 100) / 100); };
  return {
    inner: [window.innerWidth, window.innerHeight],
    scroll: [document.documentElement.scrollWidth, document.documentElement.scrollHeight, document.body.scrollWidth, document.body.scrollHeight],
    stageTransform: document.getElementById('stage').style.transform,
    header: r('.header'), verdict: r('.verdict'),
    cards: Array.from(document.querySelectorAll('.card.metric')).map((c) => { const b = c.getBoundingClientRect(); return [b.left, b.top, b.width, b.height].map((n) => Math.round(n * 100) / 100); }),
    chartCard: r('.chart-card'), otherCard: r('.other-card'), footer: r('.footer'),
    chartArea: r('.chart-area'), svg: r('#chart'),
    fontFamily: getComputedStyle(document.body).fontFamily,
    htmlFontSize: getComputedStyle(document.documentElement).fontSize
  };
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
  const snap = () => ({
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
    otherDesc: $('other-desc').textContent
  });

  const out = {};
  // A) 12개월 전체(빈칸 3개월 포함), 최근 달 = 12월(정상)
  T.renderFacility(fac);
  const svg = $('chart');
  const pts = Array.from(svg.querySelectorAll('.chart-point'));
  out.A = snap();
  out.A.chart = {
    points: pts.length,
    missingIndexes: pts.map((g, i) => (g.classList.contains('is-missing') ? i : -1)).filter((i) => i >= 0),
    missingFill: pts.filter((g) => g.classList.contains('is-missing')).map((g) => g.querySelector('circle').getAttribute('fill')),
    missingCy: pts.filter((g) => g.classList.contains('is-missing')).map((g) => g.querySelector('circle').getAttribute('cy')),
    missingY: pts.filter((g) => g.classList.contains('is-missing')).map((g) => g.getAttribute('data-y')),
    missingAria: pts.filter((g) => g.classList.contains('is-missing')).map((g) => g.getAttribute('aria-label')),
    linePaths: svg.querySelectorAll('.chart-line-path').length,
    areaPaths: svg.querySelectorAll('.chart-area-path').length,
    tip7: (function () { rep.showTip(6); const t = $('chart-tooltip'); const o = { hidden: t.hidden, title: t.querySelector('.tt-title').textContent, lines: Array.from(t.querySelectorAll('.tt-line')).map((l) => l.children[0].textContent + '=' + l.children[1].textContent) }; rep.hideTip(); return o; })()
  };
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
  // 복원
  rep.selectFacility('성남');
  return out;
}

function pageSmallWindow() {
  const $ = (id) => document.getElementById(id);
  const trigger = $('facility-trigger');
  const lb = $('facility-listbox');
  const vp = $('viewport').getBoundingClientRect();
  const key = (k) => trigger.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
  trigger.click();
  const opened = !lb.hidden;
  const lbRectOpen = lb.getBoundingClientRect();
  const inWindow = lbRectOpen.left >= 0 && lbRectOpen.top >= 0 && lbRectOpen.right <= window.innerWidth + 0.5 && lbRectOpen.bottom <= window.innerHeight + 0.5;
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
  window.__report.showTip(5);
  const t = $('chart-tooltip');
  const area = $('chart-area').getBoundingClientRect();
  const tr = t.getBoundingClientRect();
  const tipInside = !t.hidden && tr.left >= area.left - 1 && tr.right <= area.right + 1 && tr.top >= area.top - 1 && tr.bottom <= area.bottom + 1;
  const tipText = t.innerText.replace(/\s+/g, ' ').trim();
  window.__report.hideTip();
  window.__report.selectFacility('성남');
  return {
    inner: [window.innerWidth, window.innerHeight],
    viewportRect: [vp.left, vp.top, vp.width, vp.height].map((n) => Math.round(n * 100) / 100),
    stageTransform: $('stage').style.transform,
    scroll: [document.documentElement.scrollWidth, document.documentElement.scrollHeight],
    opened, inWindow, activeEnd, endVisible, closedAfterEsc, reopened, selected, label, tipInside, tipText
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

function main() {
  const report = [];
  const log = (s) => { report.push(s); console.log(s); };

  const expected = buildExpected();
  log('원본 CSV: ' + expected.totalRows + '줄 × ' + expected.columns + '열, 한국수자원공사 2025년 ' + expected.kwRows + '줄, 정수장 ' + expected.facilities.length + '곳');

  // --- 0) index.html에 심어 둔 자료와 CSV 대조 ---
  const html = fs.readFileSync(HTML_PATH, 'utf8');
  const m = /<script id="report-data" type="application\/json">([\s\S]*?)<\/script>/.exec(html);
  if (!m) throw new Error('index.html에서 report-data를 찾지 못했습니다.');
  const embedded = JSON.parse(m[1]);
  eq('embedded', '정수장 수', embedded.facilities.length, expected.facilities.length);
  eq('embedded', 'fields', embedded.fields, FIELDS);
  eq('embedded', '시설 순서(시설용량 내림차순)', embedded.facilities.map((f) => f.name), expected.facilities.map((f) => f.name));
  let embeddedRows = 0;
  embedded.facilities.forEach((f, i) => {
    const e = expected.facilities[i];
    eq('embedded', f.name + ' 시설명/용량/소재지/수원', [f.name, f.cap, f.loc, f.src], [e.name, e.cap, e.loc, e.src]);
    eq('embedded', f.name + ' 월 수', f.rows.length, e.rows.length);
    eq('embedded', f.name + ' 12개월 값 전체', f.rows, e.rows);
    embeddedRows += f.rows.length;
  });
  eq('embedded', '전체 행 수', embeddedRows, expected.kwRows);
  log('0) 심어 둔 자료: ' + embedded.facilities.length + '곳 × 12개월 = ' + embeddedRows + '행, CSV와 전부 일치 여부는 아래 실패 목록 참고');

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
    for (let i = 0; i < 60; i++) {
      if (await cdp.evaluate('!!(window.__report && window.__report.getSelected())')) break;
      await sleep(100);
    }

    // --- 1) 1280×720 배치 ---
    const layout = await cdp.evaluate('(' + pageLayout.toString() + ')()');
    log('1) 1280×720 레이아웃 (창 ' + layout.inner.join('×') + ', html 글자크기 ' + layout.htmlFontSize + ', stage ' + layout.stageTransform + ')');
    eq('layout', '가로 스크롤 없음(document scrollWidth)', layout.scroll[0], 1280);
    eq('layout', '세로 스크롤 없음(document scrollHeight)', layout.scroll[1], 720);
    eq('layout', 'body scroll', [layout.scroll[2], layout.scroll[3]], [1280, 720]);
    eq('layout', 'stage 배율', layout.stageTransform, 'scale(1)');
    const checkRect = (label, actual, exp) => { for (let i = 0; i < 4; i++) near('layout', label + '[' + ['x', 'y', 'w', 'h'][i] + ']', actual[i], exp[i], 1); };
    checkRect('Header', layout.header, [30, 25, 1220, 56]);
    checkRect('Verdict banner', layout.verdict, [30, 99, 1220, 75]);
    [[30, 191], [340, 191], [650, 191], [960, 191]].forEach((p, i) => checkRect('Metric card ' + (i + 1), layout.cards[i], [p[0], p[1], 290, 209]));
    checkRect('Trend chart card', layout.chartCard, [30, 417, 807, 240]);
    checkRect('Other items card', layout.otherCard, [857, 417, 393, 240]);
    checkRect('Footer', layout.footer, [30, 675, 1220, 20]);
    checkRect('Chart area', layout.chartArea, [55, 495.5, 757, 142]);

    // --- 2) 정수장 39곳 전환 + 그래프·툴팁 ---
    const sweep = await cdp.evaluate('(' + pageSweep.toString() + ')()');
    eq('sweep', '선택 상자 항목 수', sweep.count, 39);
    eq('sweep', '선택 상자 순서(표시 이름)', sweep.optionLabels, expected.facilities.map((f) => facilityLabel(f.name)));
    let tooltipChecks = 0, chartChecks = 0, uiChecks = 0;
    sweep.rows.forEach((r, i) => {
      const fac = expected.facilities[i];
      const v = expectedView(fac);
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
      eq(ctx, '차트 설명', r.chartDesc, v.chartDesc);
      eq(ctx, '함께 검사한 항목 설명', r.otherDesc, v.otherDesc);
      eq(ctx, '차트 data-facility', r.chartFacility, v.chartFacility);
      eq(ctx, '그래프 점 12개(월·채수일·탁도·좌표·설명)', r.points, v.points);
      eq(ctx, '툴팁 12개(월·채수일·탁도)', r.tips.map((t) => ({ title: t.title, lines: t.lines })), v.tips.map((t) => ({ title: t.title, lines: [[t.k1, t.v1], [t.k2, t.v2]] })));
      eq(ctx, '툴팁 보임·차트 안', r.tips.map((t) => [t.hidden, t.inside]), v.tips.map(() => [false, true]));
      eq(ctx, '넘침·잘림 없음', r.overflow, []);
      uiChecks += 18; chartChecks += 12; tooltipChecks += 12;
    });
    log('2) 정수장 전환: ' + sweep.count + '곳을 실제 선택 상자 클릭(버튼 → 항목)으로 바꾸며 화면 값 ' + uiChecks + '묶음 대조');
    log('   그래프 점: ' + chartChecks + '개(39곳 × 12개월) 좌표·채수일·탁도 대조, 툴팁 ' + tooltipChecks + '개 대조');

    // --- 3) 합성 자료(빈칸·기준 초과·경계값) ---
    const syn = await cdp.evaluate('(' + pageSynthetic.toString() + ')()');
    log('3) 합성 자료 상태 검사');
    // A: 12개월(빈칸 3개월)
    eq('synA', '최근 달(12월) 결론', [syn.A.verdictTitle, syn.A.verdictStatus], ['검사한 4개 항목 모두 기준 이내입니다', 'ok']);
    eq('synA', '빈칸 월 표시', syn.A.chart.missingIndexes, [0, 6, 7]);
    eq('synA', '빈칸 월 점(흰 원)', syn.A.chart.missingFill, ['#FFFFFF', '#FFFFFF', '#FFFFFF']);
    eq('synA', '빈칸 월 y좌표 없음', syn.A.chart.missingY, ['', '', '']);
    eq('synA', '빈칸 월 기준선 위치', syn.A.chart.missingCy, ['112', '112', '112']);
    eq('synA', '빈칸 월 점 설명', syn.A.chart.missingAria, [
      '2025-01 채수일 자료 없음, 탁도 자료 없음, 자료 없음',
      '2025-07 채수일 2025-07-05, 탁도 자료 없음, 자료 없음',
      '2025-08 채수일 2025-08-05, 탁도 자료 없음, 자료 없음']);
    eq('synA', '끊긴 선 구간 수', [syn.A.chart.linePaths, syn.A.chart.areaPaths], [2, 2]);
    eq('synA', '빈칸 달 툴팁', syn.A.chart.tip7, { hidden: false, title: '2025년 7월', lines: ['채수일=2025-07-05', '탁도=자료 없음'] });
    eq('synA', '차트 설명(1~12월)', syn.A.otherDesc, '2025년 12월 검사');
    // B: 빈칸 투성이 + 소재지 없음
    eq('synB', '채수일', syn.B.date, MISSING);
    eq('synB', 'pH 값/배지/상태/점숨김/카드', [syn.B.phValue, syn.B.phBadge, syn.B.phStatus, syn.B.phDotHidden, syn.B.phCardMissing], [MISSING, MISSING, 'missing', true, true]);
    eq('synB', '탁도 값/배지/단위숨김/막대0/빈막대', [syn.B.turbValue, syn.B.turbBadge, syn.B.turbUnitHidden, syn.B.turbFill, syn.B.turbFillEmpty], [MISSING, MISSING, true, '0%', true]);
    eq('synB', '잔류염소(값 있음)', [syn.B.clValue, syn.B.clBadge, syn.B.clFill], ['0.50', '기준 이내', '12.5%']);
    // (1월 줄의 잔류염소만 값이 있고 나머지는 빈칸: 0.50 mg/L → 4.0 기준의 12.5%)
    eq('synB', '대장균(불검출+빈칸 → 자료 없음)', [syn.B.coliValue, syn.B.coliBadge, syn.B.coliStatus], [MISSING, MISSING, 'missing']);
    eq('synB', '결론(4개 중 1개)', [syn.B.verdictTitle, syn.B.verdictStatus, syn.B.verdictClass.includes('is-missing')], ['4개 항목 중 1개가 기준 이내입니다', 'missing', true]);
    eq('synB', '결론 상세(소재지 생략)', syn.B.verdictDetail, '2025년 1월 검사 · 테스트 정수장 · 수원 호소수');
    eq('synB', '함께 검사한 항목 전부 자료 없음', syn.B.other.map((o) => [o.value, o.status, o.icon]), [
      [MISSING, 'missing', 'other-check is-missing'], [MISSING, 'missing', 'other-check is-missing'],
      [MISSING, 'missing', 'other-check is-missing'], [MISSING, 'missing', 'other-check is-missing']]);
    eq('synB', '함께 검사한 항목 설명', syn.B.otherDesc, '2025년 1월 검사');
    // C: 모두 기준 초과
    eq('synC', 'pH/탁도/잔류염소/대장균', [syn.C.phValue, syn.C.phBadge, syn.C.turbValue, syn.C.turbBadge, syn.C.clValue, syn.C.clBadge, syn.C.coliValue, syn.C.coliBadge], ['8.6', '기준 초과', '0.51', '기준 초과', '4.1', '기준 초과', '검출', '기준 초과']);
    eq('synC', '결론(0개)', [syn.C.verdictTitle, syn.C.verdictStatus, syn.C.verdictClass.includes('is-exceed')], ['4개 항목 중 0개가 기준 이내입니다', 'exceed', true]);
    eq('synC', '막대·점 100%', [syn.C.phDotLeft, syn.C.turbFill, syn.C.clFill], ['100%', '100%', '100%']);
    eq('synC', '함께 검사한 항목', syn.C.other.map((o) => [o.value, o.status, o.icon]), [
      ['101 CFU/mL', 'exceed', 'other-check is-exceed'], ['301 mg/L', 'exceed', 'other-check is-exceed'],
      ['부적합', 'exceed', 'other-check is-exceed'], ['적합', 'ok', 'other-check is-ok']]);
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

    // --- 4) 작은 창(960×600) ---
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 960, height: 600, deviceScaleFactor: 1, mobile: false });
    await cdp.evaluate('window.dispatchEvent(new Event("resize")); true');
    await sleep(150);
    const small = await cdp.evaluate('(' + pageSmallWindow.toString() + ')()');
    log('4) 작은 창 ' + small.inner.join('×') + ' → stage ' + small.stageTransform + ', viewport ' + small.viewportRect.join(', '));
    eq('small', 'stage 배율 0.75', small.stageTransform, 'scale(0.75)');
    eq('small', 'viewport 960×540', small.viewportRect, [0, 30, 960, 540]);
    eq('small', '스크롤 없음', small.scroll, [960, 600]);
    eq('small', '목록 열림', small.opened, true);
    eq('small', '목록이 창 안에 있음', small.inWindow, true);
    eq('small', 'End → 마지막 항목', small.activeEnd, '운문 정수장');
    eq('small', '마지막 항목 보임', small.endVisible, true);
    eq('small', 'Escape → 닫힘', small.closedAfterEsc, true);
    eq('small', 'ArrowDown → 다시 열림', small.reopened, true);
    eq('small', 'Home + Enter → 첫 항목 선택', [small.selected, small.label], ['수지', '수지 정수장']);
    eq('small', '작은 창 툴팁 차트 안', small.tipInside, true);
    eq('small', '작은 창 툴팁 내용(수지 6월)', small.tipText.replace(/\s+/g, ' '), '2025년 6월 채수일 2025-06-09 탁도 0.08 NTU');

    // --- 5) 네트워크·콘솔 ---
    const external = requests.filter((u) => !u.startsWith('file:///') && !u.startsWith('data:') && u !== 'about:blank');
    log('5) 네트워크 요청 ' + requests.length + '건(외부 ' + external.length + '건), 콘솔 오류 ' + consoleErrors.length + '건');
    eq('net', '외부 요청 없음', external, []);
    eq('net', '페이지 파일만 요청', requests.filter((u) => u.startsWith('file:///')).map((u) => decodeURIComponent(u).split('/').pop()), ['index.html']);
    eq('console', '오류 없음', consoleErrors, []);

    // --- 6) 최종 스크린샷(1280×720, 2배 해상도) ---
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 2, mobile: false });
    await cdp.evaluate('window.dispatchEvent(new Event("resize")); window.__report.selectFacility("성남"); true');
    await sleep(250);
    const shot = await cdp.send('Page.captureScreenshot', { format: 'png', fromSurface: true });
    fs.writeFileSync(SHOT_PATH, Buffer.from(shot.data, 'base64'));
    log('6) 스크린샷 저장: ' + SHOT_PATH);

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
