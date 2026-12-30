// Water Trust — 정제 데이터 빌드
// 원본 CSV(정수장 2025) + 별표1 기준 + 검증된 외부 출처 사실을 data/refined/*.json 으로 생성한다.
// 실행: node water-trust/tools/build-data.js
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const OUT = path.join(__dirname, '..', 'data');
const RAW_OUT = path.join(OUT, 'raw');
const REF_OUT = path.join(OUT, 'refined');
fs.mkdirSync(RAW_OUT, { recursive: true });
fs.mkdirSync(REF_OUT, { recursive: true });

const csvName = '한국수자원공사_법정수질검사결과_먹는물_정수장_2025년.csv';
const csvPath = path.join(ROOT, 'dashboard-materials', csvName);
const pdfPath = path.join(ROOT, 'dashboard-materials', '먹는물_수질기준_별표1.pdf');

// ---------- CSV 파서 ----------
function parseLine(line) {
  const out = []; let cur = ''; let q = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (q) {
      if (ch === '"') { if (line[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += ch;
    } else if (ch === '"') q = true;
    else if (ch === ',') { out.push(cur); cur = ''; }
    else cur += ch;
  }
  out.push(cur);
  return out;
}
const rawText = fs.readFileSync(csvPath, 'utf8').replace(/^\uFEFF/, '');
const lines = rawText.split(/\r?\n/).filter(l => l.trim().length);
const head = parseLine(lines[0]);
const allRows = lines.slice(1).map(parseLine);
const idx = n => head.indexOf(n);
const col = (r, n) => (r[idx(n)] === undefined ? '' : r[idx(n)]);

// ---------- 기준 (먹는물 수질기준 별표1, 수돗물) ----------
const standards = [
  { key: 'ph', csv: '수소이온농도', name: '수소이온농도 (pH)', short: 'pH', easy: '산성·알칼리성 정도', unit: '', type: 'range', min: 5.8, max: 8.5, criterion: 'pH 5.8 이상 8.5 이하', legality: '별표1 5.라 (수돗물)' },
  { key: 'tb', csv: '탁도', name: '탁도', short: '탁도', easy: '물이 흐린 정도', unit: 'NTU', type: 'max', max: 0.5, criterion: '0.5 NTU 이하 (수돗물)', legality: '별표1 5.마 (수돗물)' },
  { key: 'cl', csv: '잔류염소', name: '잔류염소', short: '잔류염소', easy: '남아 있는 소독 성분', unit: 'mg/L', type: 'max', max: 4.0, criterion: '4.0 mg/L 이하', legality: '별표1 4.가 (소독제)' },
  { key: 'gb', csv: '일반세균', name: '일반세균', short: '일반세균', easy: '일반 세균 수', unit: 'CFU/mL', type: 'max', max: 100, criterion: '1 mL 중 100 CFU 이하', legality: '별표1 1.가' },
  { key: 'tc', csv: '총대장균군', name: '총대장균군', short: '총대장균군', easy: '오염 여부를 알려 주는 세균', unit: '', type: 'nd', criterion: '100 mL에서 불검출', legality: '별표1 1.나' },
  { key: 'ec', csv: '대장균_분원성대장균군', name: '대장균 / 분원성대장균군', short: '대장균', easy: '오염 여부를 알려 주는 세균', unit: '', type: 'nd', criterion: '100 mL에서 불검출', legality: '별표1 1.다' },
  { key: 'fe', csv: '철', name: '철', short: '철', easy: '녹슨 물 등에 영향을 주는 금속', unit: 'mg/L', type: 'max', max: 0.3, criterion: '0.3 mg/L 이하', legality: '별표1 5.카' },
  { key: 'cu', csv: '동', name: '동(구리)', short: '구리', easy: '배관에서 녹아 나올 수 있는 금속', unit: 'mg/L', type: 'max', max: 1.0, criterion: '1 mg/L 이하', legality: '별표1 건강상 유해영향 무기물질 (동)' },
  { key: 'pb', csv: '납', name: '납', short: '납', easy: '중금속', unit: 'mg/L', type: 'max', max: 0.01, criterion: '0.01 mg/L 이하', legality: '별표1 2.가' },
  { key: 'as', csv: '비소', name: '비소', short: '비소', easy: '중금속', unit: 'mg/L', type: 'max', max: 0.01, criterion: '0.01 mg/L 이하', legality: '별표1 2.다' },
  { key: 'hg', csv: '수은', name: '수은', short: '수은', easy: '중금속', unit: 'mg/L', type: 'max', max: 0.001, criterion: '0.001 mg/L 이하', legality: '별표1 2.마' },
  { key: 'no3', csv: '질산성질소', name: '질산성질소', short: '질산성질소', easy: '질소 화합물', unit: 'mg/L', type: 'max', max: 10, criterion: '10 mg/L 이하', legality: '별표1 2.자' },
  // 보조 항목(주요 12개 외, 참고 표시용)
  { key: 'hard', csv: '경도', name: '경도', short: '경도', easy: '물의 단단한 정도', unit: 'mg/L', type: 'max', max: 300, criterion: '300 mg/L 이하 (수돗물)', legality: '별표1 5.가 (수돗물)', extra: true },
  { key: 'odor', csv: '냄새', name: '냄새', short: '냄새', easy: '소독 외의 냄새', unit: '', type: 'okstr', criterion: '소독 외의 냄새가 없을 것', legality: '별표1 5.나', extra: true },
  { key: 'taste', csv: '맛', name: '맛', short: '맛', easy: '소독 외의 맛', unit: '', type: 'okstr', criterion: '소독 외의 맛이 없을 것', legality: '별표1 5.나', extra: true }
];

function judge(std, value) {
  const v = value === undefined || value === null ? '' : String(value).trim();
  if (v === '') return '자료 없음';
  if (std.type === 'nd') return v === '불검출' ? '기준 이내' : '검토 필요';
  if (std.type === 'okstr') return v === '적합' ? '기준 이내' : '검토 필요';
  const n = Number(v);
  if (Number.isNaN(n)) return '검토 필요';
  if (std.type === 'range') return n >= std.min && n <= std.max ? '기준 이내' : '기준 초과';
  return n <= std.max ? '기준 이내' : '기준 초과';
}

// ---------- K-water(한국수자원공사) 정수장만 ----------
const kw = allRows.filter(r => col(r, '수도사업자') === '한국수자원공사');
const facts = {
  source: '공공데이터포털 「한국수자원공사_법정수질검사결과_먹는물_정수장」(파일데이터, 2025년 1~12월)',
  sourceUrl: 'https://www.data.go.kr/data/15093930/fileData.do',
  totalRows: allRows.length,
  columns: head.length,
  kwaterRows: kw.length,
  note: '정수장 단위 월별 법정검사 결과. 개별 음수대·실시간 측정값이 아니다.'
};

// 시도 보완용 좌표/주소(기존 tools 산출물 재사용)
const coords = JSON.parse(fs.readFileSync(path.join(ROOT, 'tools', 'facility-coords.json'), 'utf8'));
const coordByName = {};
for (const it of coords.items) coordByName[it.name] = it;
const outline = JSON.parse(fs.readFileSync(path.join(ROOT, 'tools', 'map-outline.json'), 'utf8'));

function normalizeRegion(text) {
  const t = String(text || '');
  const alias = ['전북특별자치도', '전북', '전남광주통합특별시', '전남광주', '전남', '경상북도', '경북', '경상남도', '경남', '충청북도', '충북', '충청남도', '충남', '경기도', '경기', '강원특별자치도', '강원'];
  const hit = alias.find(a => t.includes(a));
  if (!hit) return '(미상)';
  if (hit.startsWith('전북')) return '전북특별자치도';
  if (hit.startsWith('전남')) return '전남광주통합특별시';
  if (hit.startsWith('경북')) return '경상북도';
  if (hit.startsWith('경남')) return '경상남도';
  if (hit.startsWith('충북')) return '충청북도';
  if (hit.startsWith('충남')) return '충청남도';
  if (hit.startsWith('경기')) return '경기도';
  if (hit.startsWith('강원')) return '강원특별자치도';
  return hit;
}

const byPlant = new Map();
for (const r of kw) {
  const name = col(r, '시설명');
  if (!byPlant.has(name)) byPlant.set(name, { name, loc: col(r, '소재지'), src: col(r, '수원'), cap: Number(col(r, '시설용량')) || null, rows: [] });
  const p = byPlant.get(name);
  const rec = { ym: col(r, '검사연월'), date: col(r, '채수일자') };
  for (const s of standards) rec[s.key] = col(r, s.csv);
  p.rows.push(rec);
}
const plants = [...byPlant.values()];
for (const p of plants) {
  p.rows.sort((a, b) => a.ym.localeCompare(b.ym));
  const c = coordByName[p.name];
  p.lat = c ? c.lat : null; p.lon = c ? c.lon : null;
  p.coordBasis = c ? c.basis : null;
  p.coordRef = c ? c.ref : null;
  p.region = normalizeRegion(p.loc || (c ? c.ref : ''));
  p.regionFromCoord = !p.loc && !!c;
}
plants.sort((a, b) => (b.cap || 0) - (a.cap || 0));

// ---------- 파생 통계(검증용) ----------
const core = standards.filter(s => !s.extra);
const stats = { checks: 0, coreChecks: 0, pass: 0, fail: 0, missing: 0, byItem: {}, fails: [] };
stats.checks = kw.length;
for (const s of standards) stats.byItem[s.key] = { pass: 0, fail: 0, missing: 0 };
for (const p of plants) for (const rec of p.rows) {
  let allCorePass = true;
  for (const s of standards) {
    const j = judge(s, rec[s.key]);
    if (j === '기준 이내') stats.byItem[s.key].pass++;
    else if (j === '자료 없음') stats.byItem[s.key].missing++;
    else { stats.byItem[s.key].fail++; stats.fails.push({ plant: p.name, ym: rec.ym, item: s.key, value: rec[s.key], judge: j }); }
    if (!s.extra && j !== '기준 이내') allCorePass = false;
  }
  stats.coreChecks++;
  if (allCorePass) stats.pass++;
}
stats.fail = stats.fails.length;

function rangeOf(key) {
  let min = Infinity, max = -Infinity, minAt = null, maxAt = null, n = 0;
  for (const p of plants) for (const rec of p.rows) {
    const v = Number(rec[key]); if (rec[key] === '' || Number.isNaN(v)) continue; n++;
    if (v < min) { min = v; minAt = { plant: p.name, ym: rec.ym }; }
    if (v > max) { max = v; maxAt = { plant: p.name, ym: rec.ym }; }
  }
  return { key, n, min, minAt, max, maxAt };
}
stats.ranges = ['ph', 'tb', 'cl', 'gb', 'fe', 'cu', 'pb', 'as', 'hg', 'no3'].map(rangeOf);
stats.regions = {};
for (const p of plants) stats.regions[p.region] = (stats.regions[p.region] || 0) + 1;
stats.blankLocPlants = plants.filter(p => !p.loc).map(p => p.name);

// 정수장 실데이터 규칙 점검(이동평균·급변·추세) — 시뮬레이션 아님
const ruleChecks = [];
for (const p of plants) {
  const tb = p.rows.map(r => Number(r.tb));
  const cl = p.rows.map(r => Number(r.cl));
  const flags = [];
  for (let i = 1; i < tb.length; i++) {
    const d = +(tb[i] - tb[i - 1]).toFixed(3);
    if (Math.abs(d) >= 0.05 || (tb[i - 1] > 0 && tb[i] / tb[i - 1] >= 1.6)) flags.push({ ym: p.rows[i].ym, type: '급격한 탁도 변화', detail: `${tb[i - 1]} → ${tb[i]} NTU (Δ${d > 0 ? '+' : ''}${d})` });
  }
  for (let i = 3; i < tb.length; i++) {
    const ma = (tb[i - 1] + tb[i - 2] + tb[i - 3]) / 3;
    if (Math.abs(tb[i] - ma) >= 0.05) flags.push({ ym: p.rows[i].ym, type: '이동평균(3개월) 이탈', detail: `${tb[i]} NTU vs 직전 3개월 평균 ${ma.toFixed(3)} NTU` });
  }
  for (let i = 1; i < cl.length; i++) {
    if (cl[i - 1] > 0 && (cl[i - 1] - cl[i]) / cl[i - 1] >= 0.3) flags.push({ ym: p.rows[i].ym, type: '잔류염소 급감(30% 이상)', detail: `${cl[i - 1]} → ${cl[i]} mg/L` });
  }
  if (flags.length) ruleChecks.push({ plant: p.name, flags });
}
stats.ruleChecks = { plantCount: ruleChecks.length, flagCount: ruleChecks.reduce((a, b) => a + b.flags.length, 0), plants: ruleChecks };
stats.repeatFlagPlants = ruleChecks.filter(p => p.flags.length >= 2).map(p => ({ plant: p.plant, count: p.flags.length }));

// ---------- 검증된 외부 출처 사실 (2026-12-30 직접 확인) ----------
const verified = {
  accessedAt: '2026-12-30',
  surveyA: {
    id: 'A', title: '2026년 서울시민 먹는 물 소비패턴 조사 (서울시 보도자료)', publisher: '서울특별시 / 조사: 한국리서치',
    published: '2026-11-06', period: '2026-08-13 ~ 2026-08-19', method: '온라인 설문', target: '서울 거주 만 18세 이상 시민 1,000명',
    url: 'https://arisu.seoul.go.kr/home/sub?dsn=1794901586-919-804&menukey=7205&mode=view',
    items: [
      { id: 'A1', label: '최근 1년간 야외 음수대 이용 경험', value: 54.5, category: '이용 경험', base: '전체 응답자 1,000명', note: '전년(53.3%)보다 증가' },
      { id: 'A2', label: '전년도 야외 음수대 이용 경험', value: 53.3, category: '이용 경험', base: '전년 조사 응답자', note: '2026년 보도자료에 인용된 전년 수치' },
      { id: 'A3', label: '음수대 주변 청결 관리 개선 시 이용 의향', value: 78.7, category: '이용 의향', base: '전체 응답자 1,000명', note: '' },
      { id: 'A4', label: '위생·편리성 개선 시 이용 의향', value: 76.7, category: '이용 의향', base: '전체 응답자 1,000명', note: '물이 나오는 방식 등' },
      { id: 'A5', label: '음수대가 누구나 무료로 이용하는 중요한 공공시설', value: 80.1, category: '인식', base: '전체 응답자 1,000명', note: '' },
      { id: 'A6', label: '음수대가 환경보호를 위해 필요', value: 78.3, category: '인식', base: '전체 응답자 1,000명', note: '' },
      { id: 'A7', label: '수질검사 경험 시민 중 수돗물 인식이 긍정적으로 변화', value: 78.3, category: '인식 변화', base: '수질검사 경험자 (전체의 13.8%, 약 138명)', note: '수질검사 경험자 비율: 2025년 9.7% → 2026년 13.8%' },
      { id: 'A8', label: '수돗물 관련 정보를 접한 시민 중 인식이 긍정적으로 변화', value: 77.0, category: '인식 변화', base: '정보를 접한 시민 (전체의 26.1%, 약 261명)', note: '정보 접한 비율: 2025년 22.1% → 2026년 26.1%' },
      { id: 'A9', label: '수돗물을 걱정 없이 마실 수 있다', value: 52.1, category: '신뢰', base: '전체 응답자 1,000명', note: '전년 48.3% → +3.8%p' },
      { id: 'A10', label: '수돗물 전반적 만족도 (2026년)', value: 80.2, category: '만족도', base: '전체 응답자 1,000명', note: '처음으로 80% 돌파' }
    ],
    trend: [{ year: 2024, value: 77.4 }, { year: 2025, value: 79.9 }, { year: 2026, value: 80.2 }],
    extra: [
      { label: '서울형 수돗물 먹는 비율', values: '2024년 69.6% → 2025년 75.0% → 2026년 75.5%', note: '가정 음용(53.9%) + 집 밖 음용(21.6%)을 합산한 서울시 자체 산정 지표' },
      { label: '최근 1년간 가정 밖 장소에서 수돗물 음용 경험', values: '2024년 51.6% → 2025년 53.1% → 2026년 56.5%', note: '야외 음수대 이용 경험(54.5%)과 다른 문항' },
      { label: '수돗물 사용하기에 안전하다', values: '2025년 70.4% → 2026년 72.4%', note: '' }
    ],
    caveats: [
      '이용 경험 · 이용 의향 · 만족도 · 인식 변화는 서로 다른 지표이므로 같은 의미로 해석하지 않는다.',
      'A7(78.3%)의 분모는 전체 응답자가 아니라 수질검사 경험자(13.8%, 약 138명), A8(77%)의 분모는 정보를 접한 시민(26.1%, 약 261명)이다. 약 N은 1,000명 기준 환산 추정치다.',
      'A2(53.3%)는 전년도 조사 결과로, 2026년 조사 보도자료에 인용된 값이다.'
    ]
  },
  surveyC: {
    id: 'C', title: '2024년 수돗물 먹는 실태조사 (환경부 보도자료, 2024-12-05)', publisher: '환경부',
    period: '2024-04-22 ~ 2024-06-30 (방문조사)', target: '전국 7,000가구',
    url: 'https://eiec.kdi.re.kr/policy/materialView.do?num=260621',
    rows: [
      { label: '수돗물을 마시는 비율(끓여서 포함)', y2024: 37.9, y2021: 36.0, delta: '+1.9%p', basis: '원문 제시' },
      { label: '정수기를 설치해서 먹는 비율', y2024: 53.6, y2021: 49.4, delta: '+4.2%p', basis: '2021년 값은 원문 증감폭(+4.2%p)으로 역산' },
      { label: '먹는 샘물을 구매해서 먹는 비율', y2024: 34.3, y2021: 32.9, delta: '+1.4%p', basis: '2021년 값은 원문 증감폭(+1.4%p)으로 역산' },
      { label: '수돗물 수질을 믿을 수 있다', y2024: 61.3, y2021: null, delta: '', basis: '2021년 값 미확인(원문에 없음)' },
      { label: '수돗물 전반적 만족 (만족)', y2024: 58.2, y2021: null, delta: '', basis: '매우 만족 6.8% + 약간 만족 51.4% / 2021년 값 미확인' }
    ],
    notes: [
      '가정에서 물을 마실 때 이용하는 방법은 중복응답이 가능하다. (응답 합계 2021년 119.6% → 2024년 130.5%)',
      '가정 내 음용 실태와 야외 음수대 이용 경험(서울시 조사)은 대상·문항·지역이 달라 직접 비교하지 않는다.'
    ]
  },
  inspectionB: {
    id: 'B', title: '서울시 공원 야외 음수대 일제점검 결과 (서울시의회 아리수본부 업무보고)', publisher: '서울특별시의회 제335회 임시회',
    url: 'https://ms.smc.seoul.kr/attach/record/SEOUL/appendix/a11/A0071536.pdf',
    period: '2026-02-24 ~ 2026-03-20 (24일간)', targetCount: 1777, targetLabel: '서울시 공원 야외 음수대 1,777대',
    qualityCheckItems: ['탁도', 'pH', '잔류염소', '철', '구리'],
    findings: [
      { label: '관리표 미부착', count: 114 },
      { label: '시설 파손', count: 55 },
      { label: '청소 상태 불량', count: 47 },
      { label: '기타(바닥·포장 불량 등)', count: 29 }
    ],
    totalFindings: 245, done: 182, doing: 63, asOf: '2026년 3월 말 기준',
    improvementItems: [
      '관리표 부착 · 청소 상태 · 시설 상태 점검·정비',
      '노후 음수대 정비 · 급수전 교체 등 시설 개선',
      '수질검사 주기 조정: 4분기 검사 후 다음 해 1분기까지 3~4개월 공백 → 4분기 검사 연중 실시로 개선',
      '관리주체(자치구)의 음수대 주변 환경정비·시설보수 요청, 관리체계 정립'
    ],
    caveats: [
      '245건은 지적사항 건수다. 245개 음수대에서 문제가 발생했다는 뜻이 아니며(한 시설에서 여러 문제 가능), 수질 부적합 건수와도 다르다.',
      '지적사항 유형별 합(114+55+47+29=245)은 전체 지적사항 245건과 일치한다.'
    ]
  },
  cases: [
    {
      id: 1, title: '인천 공원 음수대 수질 부적합',
      date: '2025년 인천광역시의회 행정사무감사 (제9회 2025년도 행정사무감사 2-2차 상수도사업본부)',
      region: '인천광역시', facilityType: '상수도 직결형 공원 음수대',
      scale: '공원 음수대 3개소 부적합 (요구자료 138쪽 공원 음수대 모니터링)',
      reason: '부적합 사유를 상수도사업본부장은 “공원이 야외에 있어 수도꼭지 관리가 어렵다”는 관리 문제로 답변. 구체적 부적합 항목은 회의록에 없음.',
      action: '해당 관리 지자체(구청)에 통보 → 조치사항 확인 → 계속 음수대로 사용할 수 없을 만큼 부적합 상태가 이어지면 구청과 협의해 폐지.',
      status: '조치·폐지 “검토/협의” 단계. 실제로 폐지됐는지는 확인되지 않음.',
      importance: '위원은 “시민에게 자신 있게 먹으라고 하는 음수대에서 3개소 부적합”이라며 부적합 게시가 시민 인식에 부정적일 수 있다고 지적하고, 교체·관리 매뉴얼 마련을 요구.',
      source: '인천광역시의회 회의록 뷰어', url: 'https://record.icouncil.go.kr/assem/viewer.do?cdCode=K106H20250H00002-2', verifiedVia: 'viewer.do 원문(인쇄용 페이지) 텍스트에서 발췌 확인'
    },
    {
      id: 2, title: '서울시 야외 음수대 동절기 운영 중단',
      date: '2026-11-15 ~ 2027-03-15', region: '서울 전역', facilityType: '아리수 야외 음수대',
      scale: '1,880대 운영 중단 (공공청사·도서관·체육시설 등 실내 음수대는 정상 운영)',
      reason: '동파 예방 목적의 운영 중단. 수질오염에 따른 폐쇄가 아님.',
      action: '급수 차단 후 잔수 배수, 시설 점검·노후 부품 교체 등 정비, 재가동 전 수질검사 실시. 2026년 25개 자치구 공원 음수대 25곳 171항목 정밀검사 모두 “적합”.',
      status: '계획된 동절기 중단. 현장 여건·시설 특성에 따라 중단 시기·세부 조치는 다를 수 있음.',
      importance: '동절기 중단과 수질 문제에 따른 폐쇄를 구분해야 한다.',
      source: '서울시 보도자료(2026-11-11) · 연합뉴스(2026-11-11)',
      url: 'https://www.seoul.go.kr/news/news_report.do?bbsNo=158&nttNo=470062', url2: 'https://www.yna.co.kr/amp/view/AKR20261110148800004', verifiedVia: '두 원문 모두 확인'
    },
    {
      id: 3, title: '청주 구룡산·매봉산 음수대 자외선 살균시설 설치 추진',
      date: '2012-10-21 보도 (12월 초까지 설치 계획)', region: '충북 청주시', facilityType: '등산로 음수대 (지하수 이용)',
      scale: '도비·시비 3,000만 원 투입, 구룡산·매봉산 등산로 음수대에 자외선 살균기 설치 추진. 청주지역 12곳 등산로 음수대, 연 6회 수질검사에서 매번 3~4곳이 대장균군 초과검출 등 음용 부적합.',
      reason: '수질 부적합 판정이 반복되고, 부적합 사실을 모르고 마시는 시민이 있었음.',
      action: '자외선 살균기 설치로 대장균군·기타 세균 차단 기대. 효과 확인 후 다른 등산로 음수대에도 확대 계획.',
      status: '과거 사례(2012년). 현재 시설 상태는 확인하지 못함 — 현재도 문제가 지속된다고 표현하지 않음.',
      importance: '지하수 음수대는 염소 소독이 없어 미생물에 취약 → 살균시설 같은 시설 개선 사례.',
      source: '뉴시스', url: 'https://mobile.newsis.com/view/NISX20121021_0011540464', verifiedVia: '원문 확인'
    },
    {
      id: 4, title: '광주 무등산 약수터 수질 부적합',
      date: '2024년 7~9월 검사 결과 → 2025-07-11 보도', region: '광주광역시', facilityType: '약수터(먹는물 공동시설, 지하수) — 상수도 직결형 음수대가 아님',
      scale: '광주시가 관리하는 먹는물 공동시설 6곳 중 무등산 국립공원 약수터 3곳 부적합. 시설당 6회 검사 중 청풍쉼터 6회, 산장광장 2회, 증심사입구 1회 부적합. 부적합 항목: 총대장균군·분원성대장균군.',
      reason: '염소계통 소독을 하지 않아 잔류 소독 효과가 없고, 여름철 미생물 번식·비로 인한 수질 급변.',
      action: '광주시는 여름철에는 끓인 물이나 먹는샘물을 휴대하고, 적합 판정을 받은 곳도 마시는 용도로는 가급적 자제하라고 당부.',
      status: '2025년 7월 보도 기준. 이후 조치·현재 상태는 확인하지 못함.',
      importance: '약수터(비소독 지하수)와 상수도 직결형 음수대는 관리 방식이 달라 직접 비교하지 않는다.',
      source: '국민일보(2025-07-11) · 브릿지경제(2025-07-11)',
      url: 'https://www.kmib.co.kr/article/20250711500330', url2: 'https://www.viva100.com/article/20250711500158', verifiedVia: '두 원문 모두 확인'
    }
  ],
  seoulPrecisionTest: {
    title: '수도꼭지 정밀검사 결과(연간) — 2026년도', publisher: '서울아리수본부',
    target: '25개 자치구 공원 아리수음수대', items: 171, result: '먹는물로서 적합', agency: '서울물연구원 (국제공인시험기관)',
    note: '자치구별 자료 다운로드가 제공되지만 이번 조사에서는 개별 시설 파일을 내려받지 못했다. 시 단위 공표 결과(적합)만 확인.',
    url: 'https://arisu.seoul.go.kr/home/sub?menukey=8330'
  },
  dataAcquisition: [
    { id: '1', name: '한국수자원공사 법정수질검사 결과 먹는물 정수장', url: 'https://www.data.go.kr/data/15093930/fileData.do', status: '확보', detail: '첨부 CSV(2025년, 5,200행 × 67열, 39개 K-water 정수장 × 12개월 = 468행 사용). 포털 메타데이터의 컬럼 정의와 일치 확인.' },
    { id: '2', name: '한국수자원공사 실시간 수도정보 수질 조회 (15057290)', url: 'https://www.data.go.kr/data/15057290/openapi.do', status: '미확보(키 필요)', detail: '구조 확인: 정수장(생활·공업)만 제공, 항목은 잔류염소·pH·탁도 1시간 단위. 음수대 실시간 API가 아님. 호출에는 인증키 필요 → 실제 호출 안 함.' },
    { id: '3', name: '한국수자원공사 상수도 법정수질정보 (15090339)', url: 'https://www.data.go.kr/data/15090339/openapi.do', status: '미확보(키 필요)', detail: '구조 확인: 지방/광역 수도사업자 월정수장·월호소·월하천복류수 법정수질정보. 검사기관명·채수일자·항목 필드 존재. 정수장 단위이며 음수대 단위 아님.' },
    { id: '4', name: '서울시 공원음수대 정보 조회 (OA-20884)', url: 'https://data.seoul.go.kr/dataList/OA-20884/S/1/datasetView.do', status: '미확보(파일 없음)', detail: '데이터셋 메타 확인: 공개일 2021-05-10, 갱신 2026-12-23, 갱신주기 매주, 제공부서 서울아리수본부 급수운영과, 내용 “공원음수대의 관리사업소·설치위치·주소”. 파일내려받기 목록은 “파일 없음” → 개별 행 확보 불가.' },
    { id: '5', name: '서울시 공원 음수대 정밀검사 결과 (arisu)', url: 'https://arisu.seoul.go.kr/home/sub?menukey=8330', status: '부분 확인', detail: '2026년도: 25개 자치구 공원 아리수음수대, 171항목, 서울물연구원, 판정 “적합”. 자치구별 파일 다운로드는 이번에 내려받지 못함.' },
    { id: '6', name: '국가상수도정보시스템', url: 'https://www.waternow.go.kr/', status: '미열람', detail: '이번 조사에서는 직접 열람하지 못함. 공공데이터포털 15093930 설명에 상세자료조회 URL로 언급됨.' },
    { id: '7', name: '아리수맵', url: 'https://arisu.seoul.go.kr/arisumap/', status: '부분 확인', detail: '아리수음수대 위치정보 페이지가 아리수맵(공원 음수대 지도)을 안내. 지도 페이지가 별도 지도 API를 호출하는 구조라 개별 음수대 목록은 이번 조사에서 확보하지 못함.' }
  ],
  specChecks: [
    { id: 1, name: '서울시 보도자료 — 2026년 서울시민 먹는물 소비패턴 조사', url: 'https://arisu.seoul.go.kr/home/sub?dsn=1794901586-919-804&menukey=7205&mode=view', status: '원문 확인', memo: '2026-11-06 보도일자, 조사 개요·수치 전부 확인.' },
    { id: 2, name: '서울시의회 제335회 임시회 아리수본부 업무보고 (PDF)', url: 'https://ms.smc.seoul.kr/attach/record/SEOUL/appendix/a11/A0071536.pdf', status: '원문 확인(PDF 본문)', memo: '공원·야외 음수대 일제점검 1,777대, 2026.2.24~3.20, 지적 245건(관리표 114·파손 55·청소 47·기타 29), 조치완료 182·조치중 63, 수질 5항목(탁도·pH·잔류염소·철·구리), 수질검사 주기 조정 내용 확인. PDF 텍스트 일부 깨짐이 있어 숫자·표제 중심 확인.' },
    { id: 3, name: 'KDI 경제교육·정보센터 — 2024 수돗물 먹는 실태조사 결과 공개 (환경부 보도자료 PDF)', url: 'https://eiec.kdi.re.kr/policy/materialView.do?num=260621', status: '원문 확인(PDF 본문)', memo: '2024-12-05, 전국 7,000가구, 2024.4.22~6.30. 37.9%(2021 36%), 정수기 53.6%(+4.2%p), 샘물 34.3%(+1.4%p), 수질 신뢰 61.3%, 만족 58.2%(매우 6.8+약간 51.4), 중복응답 합계 130.5%(2021 119.6%) 확인.' },
    { id: 4, name: '인천광역시의회 회의록 (2025년도 행정사무감사 2-2차 상수도사업본부)', url: 'https://record.icouncil.go.kr/assem/viewer.do?cdCode=K106H20250H00002-2', status: '원문 확인(회의록 텍스트)', memo: '위원 질의 “공원 음수대 모니터링 3군데 부적합”, 본부장 답변 “야외 수도꼭지 관리 문제, 구청 통보, 계속 부적합 시 폐지하도록 구청과 협의” 확인.' },
    { id: 5, name: '서울시 보도자료 — 아리수 야외 음수대 동절기 운영 중단 (2026-11-11)', url: 'https://www.seoul.go.kr/news/news_report.do?bbsNo=158&nttNo=470062', status: '원문 확인', memo: '1,880대, 2026-11-15~2027-03-15, 동파 예방, 실내 음수대 정상 운영, 25개 자치구 공원 음수대 25곳 171항목 적합.' },
    { id: 6, name: '연합뉴스 — 아리수 야외음수대 동절기 운영 중단 (2026-11-11)', url: 'https://www.yna.co.kr/amp/view/AKR20261110148800004', status: '원문 확인', memo: '1,880대·기간·동파 예방 목적·실내 정상 운영·25곳 171항목 적합 교차 확인.' },
    { id: 7, name: '뉴시스 — 청주 구룡산·매봉산 음수대 자외선 살균기 (2012-10-21)', url: 'https://mobile.newsis.com/view/NISX20121021_0011540464', status: '원문 확인', memo: '3,000만 원, 지하수 등산로 음수대, 연 6회 검사, 3~4곳 부적합 확인. 2012년 기사(최종수정 2016)임 확인.' },
    { id: 8, name: '국민일보 — 여름철 약수터 이용 조심 (2025-07-11)', url: 'https://www.kmib.co.kr/article/20250711500330', status: '원문 확인', memo: '무등산 약수터 3곳 부적합: 청풍쉼터 6회, 산장광장 2회, 증심사입구 1회. 항목 총대장균군·분원성대장균군.' },
    { id: 9, name: '브릿지경제 — 여름철 약수터 음용 (2025-07-11)', url: 'https://www.viva100.com/article/20250711500158', status: '원문 확인', memo: '국민일보 보도와 동일 수치 교차 확인.' },
    { id: 10, name: '서울아리수본부 — 수도꼭지 정밀검사 결과(연간) 2026년도', url: 'https://arisu.seoul.go.kr/home/sub?menukey=8330', status: '원문 확인', memo: '25개 자치구 공원 아리수음수대, 171항목, 서울물연구원, 판정 “적합”.' },
    { id: 11, name: '공공데이터포털 — K-water 법정수질검사 결과 먹는물 정수장', url: 'https://www.data.go.kr/data/15093930/fileData.do', status: '원문 확인(메타데이터)', memo: 'CSV 컬럼 67개 정의, 2025년 1~12월, 연간 갱신, 등록 2026-08-24.' },
    { id: 12, name: '공공데이터포털 — K-water 실시간 수도정보 수질(15057290)', url: 'https://www.data.go.kr/data/15057290/openapi.do', status: '원문 확인(메타데이터)', memo: '정수장(생활·공업)만, 잔류염소·pH·탁도, 1시간 단위, 인증키 필요.' },
    { id: 13, name: '공공데이터포털 — K-water 상수도 법정수질정보(15090339)', url: 'https://www.data.go.kr/data/15090339/openapi.do', status: '원문 확인(메타데이터)', memo: '지방/광역 수도사업자 정수장·호소수·하천복류수 월별 정보, 인증키 필요.' },
    { id: 14, name: '서울 열린데이터광장 — 서울시 공원음수대 정보 조회(OA-20884)', url: 'https://data.seoul.go.kr/dataList/OA-20884/S/1/datasetView.do', status: '원문 확인(메타데이터)', memo: '메타만 확인. 파일내려받기 “파일 없음”.' },
    { id: 'X1', name: '추가 사례 검색 (수질 부적합·위생·동파·고장으로 이용 제한)', url: '', status: '미수행', memo: '검색 도구가 호출 한도(429)로 막혀 추가 사례를 더 찾지 못함. 기존 4건 + 서울시 일제점검(자료 B) 외에 새로 검증한 사례 없음.' }
  ],
  checklist: [
    { field: '지역', status: '부분', detail: '정수장 소재지의 시도(CSV), 서울시 단위 공표자료만 확보. 음수대 단위 지역 없음.' },
    { field: '정수장명', status: '확보', detail: 'K-water 정수장 39곳 (2025년, 468건).' },
    { field: '음수대 식별번호', status: '미확보', detail: '서울시 공원음수대 데이터 OA-20884는 파일 미제공. 개별 시설 ID 없음.' },
    { field: '음수대 위치', status: '미확보', detail: '개별 음수대 위치 목록 미확보.' },
    { field: '주소 및 좌표', status: '부분', detail: '정수장 39곳 좌표(OSM 기반, 기존 도구 자료) 확보. 음수대 주소·좌표 미확보.' },
    { field: '관리기관', status: '부분', detail: '정수장 수도사업자(한국수자원공사) 확보. 서울시 공원음수대 메타(제공부서 서울아리수본부 급수운영과)만 확인.' },
    { field: '검사일', status: '부분', detail: '정수장: 검사연월 확보. 음수대: 기사·보고서 수준(날짜 범위).' },
    { field: '채수일', status: '부분', detail: '정수장: 채수일자 확보. 음수대 개별 채수일 미확보.' },
    { field: '검사기관', status: '부분', detail: '서울시 공원음수대 정밀검사: 서울물연구원 확인. 정수장 CSV에는 검사기관 컬럼 없음(15090339 API 필드에는 존재, 키 필요).' },
    { field: '수질검사 항목', status: '확보', detail: '정수장 CSV 67개 항목(주요 12개 포함).' },
    { field: '측정값', status: '부분', detail: '정수장 468건 확보. 음수대 개별 측정값 미확보.' },
    { field: '측정 단위', status: '확보', detail: '별표1(수돗물) 기준 단위로 정리.' },
    { field: '법정 기준값', status: '확보', detail: '첨부 PDF 별표1(수돗물) 기준 확인.' },
    { field: '검출한계', status: '미확보', detail: 'CSV에 검출한계 컬럼 없음. 정밀검사 파일도 미확보.' },
    { field: '공식 검사 판정', status: '부분', detail: '정수장 CSV에 판정 컬럼 없음 → 항목별 기준으로 시스템 재계산(공식 판정 아님). 서울시 공원음수대 정밀검사는 시 단위 “적합” 공표만 확인.' },
    { field: '청소 및 시설 점검일', status: '부분', detail: '개별 일자 미확보. 2026년 봄 일제점검 기간(2.24~3.20)과 지적 245건 집계만 확보.' },
    { field: '운영 상태', status: '부분', detail: '서울시 야외 음수대 1,880대 동절기 운영 중단(2026-11-15~2027-03-15) 정책 수준. 개별 시설 상태 미확보.' },
    { field: '사용 제한 사유', status: '부분', detail: '사례 기사·회의록 수준(부적합, 동파, 고장 등). 시설별 미확보.' },
    { field: '조치 결과', status: '부분', detail: '245건 중 조치완료 182·조치중 63(2026.3월말 기준). 음수대별 조치 이력 미확보.' }
  ]
};

const derive = {
  seq: [114 + 55 + 47 + 29, 245],
  sum: 245,
  doneRate: +(182 / 245 * 100).toFixed(2),
  checklistCounts: verified.checklist.reduce((a, c) => { a[c.status] = (a[c.status] || 0) + 1; return a; }, {}),
  checklistTotal: verified.checklist.length
};

// ---------- 파일 저장 ----------
fs.copyFileSync(csvPath, path.join(RAW_OUT, csvName));
fs.copyFileSync(pdfPath, path.join(RAW_OUT, '먹는물_수질기준_별표1.pdf'));

const kwaterJson = {
  meta: {
    ...facts,
    plants: plants.length, months: 12,
    generatedAt: new Date().toISOString().slice(0, 10),
    regionNote: '소재지가 빈칸인 정수장은 기존 좌표 자료의 주소(OSM 기반)에서 시도를 보완했다(regionFromCoord=true).'
  },
  standards,
  plants: plants.map(p => ({ name: p.name, loc: p.loc, region: p.region, regionFromCoord: p.regionFromCoord, src: p.src, cap: p.cap, lat: p.lat, lon: p.lon, coordBasis: p.coordBasis, coordRef: p.coordRef, rows: p.rows })),
  stats
};
fs.writeFileSync(path.join(REF_OUT, 'kwater_plants_2025.json'), JSON.stringify(kwaterJson, null, 1), 'utf8');
fs.writeFileSync(path.join(REF_OUT, 'verified_facts.json'), JSON.stringify({ ...verified, derive }, null, 1), 'utf8');
fs.writeFileSync(path.join(REF_OUT, 'standards.json'), JSON.stringify(standards, null, 1), 'utf8');
fs.writeFileSync(path.join(REF_OUT, 'map_data.json'), JSON.stringify({ outline, coords: coords.items }), 'utf8');

console.log('K-water rows:', plants.length, 'plants x', 12, 'months =', kw.length);
console.log('core pass:', stats.pass, '/', stats.coreChecks, '| fails:', stats.fails.length);
console.log('ranges:', stats.ranges.map(r => `${r.key} ${r.min}~${r.max}`).join(' | '));
console.log('regions:', JSON.stringify(stats.regions));
console.log('blankLoc plants:', stats.blankLocPlants.join(', '));
console.log('rule checks:', stats.ruleChecks.plantCount, 'plants,', stats.ruleChecks.flagCount, 'flags; repeat>=2:', JSON.stringify(stats.repeatFlagPlants));
console.log('derive:', JSON.stringify(derive));
console.log('outline points:', outline.polygons.reduce((a, p) => a + p.length, 0), 'coords:', coords.items.length);
