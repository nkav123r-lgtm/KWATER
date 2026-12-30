// Water Trust — 정적 검증
// 실행: node water-trust/tools/verify.js
// 1) index.html 에 박힌 WT_DATA 를 다시 꺼내 원본 CSV 와 468행 × 전 항목 대조
// 2) 수치 검산(합계·비율·건수)
// 3) HTML 구조 점검(12개 메뉴·시민 화면·오프라인: 외부 script/link 없음)
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const HTML = path.join(__dirname, '..', 'index.html');
const CSV = path.join(ROOT, 'dashboard-materials', '한국수자원공사_법정수질검사결과_먹는물_정수장_2025년.csv');

const results = [];
function check(name, ok, detail) { results.push({ name, ok: !!ok, detail: detail || '' }); console.log((ok ? '[PASS] ' : '[FAIL] ') + name + (detail ? ' — ' + detail : '')); }

const html = fs.readFileSync(HTML, 'utf8');

// ---- 데이터 꺼내기 ----
const marker = 'window.WT_DATA = ';
const s = html.indexOf(marker);
const e = html.indexOf(';\n</script>', s);
let D = null;
try { D = JSON.parse(html.slice(s + marker.length, e)); } catch (err) { console.log('parse error', err.message); }
check('WT_DATA JSON 파싱', !!D && D.kwater && D.facts && D.map);
if (!D) process.exit(1);
const KW = D.kwater, F = D.facts;

// ---- 원본 CSV 재파싱 ----
function parseLine(line) {
  const out = []; let cur = ''; let q = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (q) { if (ch === '"') { if (line[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += ch; }
    else if (ch === '"') q = true;
    else if (ch === ',') { out.push(cur); cur = ''; }
    else cur += ch;
  }
  out.push(cur); return out;
}
const lines = fs.readFileSync(CSV, 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/).filter(l => l.trim().length);
const head = parseLine(lines[0]);
const rows = lines.slice(1).map(parseLine);
const idx = n => head.indexOf(n);
const kw = rows.filter(r => r[idx('수도사업자')] === '한국수자원공사');
check('원본 CSV: K-water 468행', kw.length === 468, 'actual ' + kw.length);
check('앱 데이터: 정수장 39곳', KW.plants.length === 39, 'actual ' + KW.plants.length);
const appRows = KW.plants.reduce((a, p) => a + p.rows.length, 0);
check('앱 데이터: 468건', appRows === 468, 'actual ' + appRows);

// 원본 ↔ 앱 전 항목 대조
const rawMap = new Map();
for (const r of kw) rawMap.set(r[idx('시설명')] + '|' + r[idx('검사연월')], r);
let mismatches = 0, compared = 0;
for (const p of KW.plants) for (const rec of p.rows) {
  const raw = rawMap.get(p.name + '|' + rec.ym);
  if (!raw) { mismatches++; continue; }
  if (raw[idx('채수일자')] !== rec.date) mismatches++;
  for (const std of KW.standards) {
    compared++;
    if (String(raw[idx(std.csv)] ?? '') !== String(rec[std.key] ?? '')) { mismatches++; if (mismatches < 6) console.log('  mismatch', p.name, rec.ym, std.key, raw[idx(std.csv)], rec[std.key]); }
  }
}
check('원본 CSV ↔ 앱 데이터 값 일치', mismatches === 0, compared + '개 값 비교, 불일치 ' + mismatches);

// ---- 기준 판정 재계산 ----
function judge(st, v) {
  const x = String(v ?? '').trim();
  if (x === '') return 'none';
  if (st.type === 'nd') return x === '불검출' ? 'pass' : 'fail';
  if (st.type === 'okstr') return x === '적합' ? 'pass' : 'fail';
  const n = Number(x);
  if (st.type === 'range') return n >= st.min && n <= st.max ? 'pass' : 'fail';
  return n <= st.max ? 'pass' : 'fail';
}
let pass = 0, fail = 0, coreFail = 0;
for (const p of KW.plants) for (const rec of p.rows) {
  let allCore = true;
  for (const st of KW.standards) {
    const j = judge(st, rec[st.key]);
    if (j === 'fail') { fail++; if (!st.extra) allCore = false; }
  }
  if (allCore) pass++; else coreFail++;
}
check('주요 12항목 전부 기준 이내 (468/468)', pass === 468 && fail === 0, 'pass ' + pass + ', fail(all items) ' + fail + ', coreFail ' + coreFail);

// ---- 외부 수치 검산 ----
const f = (F.inspectionB.findings || []);
const sumFind = f.reduce((a, b) => a + b.count, 0);
check('지적사항 유형 합 = 245', sumFind === 245 && F.inspectionB.totalFindings === 245, `${f.map(x => x.count).join('+')}=${sumFind}`);
check('조치 완료 + 조치 중 = 245', F.inspectionB.done + F.inspectionB.doing === 245, F.inspectionB.done + '+' + F.inspectionB.doing);
check('조치 완료율 182/245 = 74.29%', Math.abs(F.inspectionB.done / F.inspectionB.totalFindings * 100 - 74.29) < 0.01);
const ck = F.checklist.reduce((a, c) => { a[c.status] = (a[c.status] || 0) + 1; return a; }, {});
check('필드 점검표 19개 (확보 4·부분 12·미확보 3)', F.checklist.length === 19 && ck['확보'] === 4 && ck['부분'] === 12 && ck['미확보'] === 3, JSON.stringify(ck));
const items = F.surveyA.items;
const g = id => items.find(i => i.id === id).value;
check('A1 54.5% / A2 53.3%', g('A1') === 54.5 && g('A2') === 53.3);
check('A3 78.7 / A4 76.7 / A5 80.1 / A6 78.3 / A7 78.3 / A8 77 / A9 52.1 / A10 80.2',
  g('A3') === 78.7 && g('A4') === 76.7 && g('A5') === 80.1 && g('A6') === 78.3 && g('A7') === 78.3 && g('A8') === 77 && g('A9') === 52.1 && g('A10') === 80.2);
const tr = F.surveyA.trend.map(t => t.value).join(',');
check('만족도 추이 77.4 → 79.9 → 80.2', tr === '77.4,79.9,80.2', tr);
const cr = F.surveyC.rows;
const c = label => cr.find(r => r.label.includes(label));
check('C 37.9 / 53.6 / 34.3 / 61.3 / 58.2', c('수돗물을 마시는').y2024 === 37.9 && c('정수기').y2024 === 53.6 && c('샘물').y2024 === 34.3 && c('믿을 수').y2024 === 61.3 && c('만족').y2024 === 58.2);
check('A7/A8 분모 표기 존재(약 138명·약 261명)', items.find(i => i.id === 'A7').base.includes('138') && items.find(i => i.id === 'A8').base.includes('261'));
check('사례 4건 존재', F.cases.length === 4);

// ---- HTML 구조 ----
check('12개 관리자 메뉴 정의', (html.match(/\['\d\d', '/g) || []).length >= 12, 'menus=' + (html.match(/\['\d\d', '/g) || []).length);
for (const [id, fn] of [['01', 'view01'], ['02', 'view02'], ['03', 'view03'], ['04', 'view04'], ['05', 'view05'], ['06', 'view06'], ['07', 'view07'], ['08', 'view08'], ['09', 'view09'], ['10', 'view10'], ['11', 'view11'], ['12', 'view12']]) {
  let ok = false; try { ok = new Function('return typeof ' + fn) && html.includes('function ' + fn + '()'); } catch (e) { }
  check('메뉴 ' + id + ' 렌더 함수 ' + fn, ok);
}
check('시민용 화면 렌더 함수', html.includes('function viewCitizen()'));
check('시뮬레이터 8개 시나리오', (html.match(/id: '(turbidity|ph|chlorine|comm|noinspection|stale|broken|winter)'/g) || []).length === 8);
check('오프라인 실행: 외부 <script src>/<link> 없음', !/<script[^>]+src=/i.test(html) && !/<link[^>]+href=/i.test(html));
check('공식 서비스 아님 문구 존재', html.includes('공식 서비스가 아닌') || html.includes('공식 서비스 아님'));
check('법정 검사 대체 아님 문구 존재', html.includes('법정 수질검사를 대체하지 않습니다'));
check('AI 최종 판정 아님 문구 존재', html.includes('최종 판정') && html.includes('규칙 기반'));
check('모의 데이터 배지 존재', html.includes('모의 데이터'));
check('안전 안내 금지 문구 존재', html.includes('안전하다고 안내하지 않습니다'));
check('절감액 미산출 문구 존재', html.includes('절감액은 산출하지 않습니다'));

const failed = results.filter(r => !r.ok);
console.log('\n==== ' + (failed.length ? 'FAILED ' + failed.length : 'ALL PASS') + ' (' + results.length + ' checks) ====');
fs.writeFileSync(path.join(__dirname, '..', 'docs', 'verify-report.txt'),
  results.map(r => (r.ok ? 'PASS ' : 'FAIL ') + r.name + (r.detail ? ' — ' + r.detail : '')).join('\r\n') + '\r\n\r\nTOTAL ' + results.length + ' / FAILED ' + failed.length + '\r\n', 'utf8');
process.exit(failed.length ? 1 : 0);
