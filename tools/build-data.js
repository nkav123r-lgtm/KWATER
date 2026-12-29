/*
 * build-data.js — 원본 CSV에서 한국수자원공사 2025년 기록만 뽑아 index.html 안에 심는다.
 * 사용법:  node tools/build-data.js
 * 외부 패키지 없이 Node.js 기본 모듈만 쓴다.
 */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const CSV_PATH = path.join(ROOT, 'dashboard-materials', '한국수자원공사_법정수질검사결과_먹는물_정수장_2025년.csv');
const COORDS_PATH = path.join(__dirname, 'facility-coords.json');
const HTML_PATH = path.join(ROOT, 'index.html');

const OPERATOR = '한국수자원공사';
const YEAR = '2025';
const FIELDS = ['ym', 'date', 'ph', 'turb', 'cl', 'coli1', 'coli2', 'bac', 'hard', 'odor', 'taste', 'thm'];
const COLUMNS = ['검사연월', '채수일자', '수소이온농도', '탁도', '잔류염소', '총대장균군', '대장균_분원성대장균군', '일반세균', '경도', '냄새', '맛', '총트리할로메탄'];

function parseCsv(text) {
  if (text.charCodeAt(0) === 0xFEFF) text = text.slice(1);
  const records = [];
  let record = [], field = '', inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; } else inQuotes = false;
      } else field += c;
    } else if (c === '"') inQuotes = true;
    else if (c === ',') { record.push(field); field = ''; }
    else if (c === '\n') { record.push(field); field = ''; records.push(record); record = []; }
    else if (c !== '\r') field += c;
  }
  if (field.length > 0 || record.length > 0) { record.push(field); records.push(record); }
  return records.filter(r => r.length > 1 || (r.length === 1 && r[0] !== ''));
}

function main() {
  const text = fs.readFileSync(CSV_PATH, 'utf8');
  const records = parseCsv(text);
  const header = records[0];
  const rows = records.slice(1);
  const idx = {};
  header.forEach((h, i) => { idx[h] = i; });

  for (const col of ['검사연월', '수도사업자', '시설명', '소재지', '수원', '시설용량', ...COLUMNS]) {
    if (idx[col] === undefined) throw new Error('CSV에 필요한 열이 없습니다: ' + col);
  }

  const kwaterAll = rows.filter(r => r[idx['수도사업자']] === OPERATOR);
  const kwater2025 = kwaterAll.filter(r => r[idx['검사연월']].startsWith(YEAR + '-'));

  const byName = new Map();
  for (const r of kwater2025) {
    const name = r[idx['시설명']];
    if (!byName.has(name)) {
      byName.set(name, {
        name,
        cap: r[idx['시설용량']],
        loc: r[idx['소재지']],
        src: r[idx['수원']],
        rows: []
      });
    }
    const f = byName.get(name);
    f.rows.push(COLUMNS.map(c => r[idx[c]]));
  }

  const facilities = Array.from(byName.values());
  for (const f of facilities) {
    f.rows.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  }
  // 시설용량이 큰 순서. 같은 용량이면 이름 가나다순.
  facilities.sort((a, b) => (Number(b.cap) - Number(a.cap)) || a.name.localeCompare(b.name, 'ko'));

  // 지도 좌표(지도 카드에서만 사용). CSV에 좌표가 없어 tools/facility-coords.json에서 시설명으로 찾는다.
  const coords = JSON.parse(fs.readFileSync(COORDS_PATH, 'utf8'));
  const coordByName = new Map(coords.items.map(c => [c.name, c]));
  for (const f of facilities) {
    const c = coordByName.get(f.name);
    if (!c) throw new Error('좌표가 없는 시설: ' + f.name);
    f.lat = c.lat;
    f.lon = c.lon;
    f.coordRef = c.ref;
  }
  const extraCoords = coords.items.filter(c => !byName.has(c.name)).map(c => c.name);
  if (extraCoords.length) throw new Error('CSV에 없는 시설의 좌표: ' + extraCoords.join(', '));

  const payload = {
    meta: {
      sourceFile: '한국수자원공사_법정수질검사결과_먹는물_정수장_2025년.csv',
      source: '공공데이터포털 「한국수자원공사_법정수질검사결과_먹는물_정수장」',
      operator: OPERATOR,
      period: '2025-01 ~ 2025-12',
      csvTotalRows: rows.length,
      csvColumns: header.length,
      operatorRows: kwaterAll.length,
      usedRows: kwater2025.length,
      facilityCount: facilities.length,
      fields: FIELDS,
      columns: COLUMNS,
      coordsFile: 'tools/facility-coords.json',
      builtBy: 'tools/build-data.js'
    },
    fields: FIELDS,
    facilities
  };

  const json = JSON.stringify(payload);
  const html = fs.readFileSync(HTML_PATH, 'utf8');
  const re = /(<script id="report-data" type="application\/json">)([\s\S]*?)(<\/script>)/;
  if (!re.test(html)) throw new Error('index.html에서 report-data 스크립트 블록을 찾지 못했습니다.');
  const out = html.replace(re, (m, a, b, c) => a + json + c);
  fs.writeFileSync(HTML_PATH, out, 'utf8');

  console.log('CSV rows: ' + rows.length + ' / columns: ' + header.length);
  console.log('K-water rows (all): ' + kwaterAll.length + ' / 2025 rows: ' + kwater2025.length);
  console.log('Facilities: ' + facilities.length + ' / embedded JSON bytes: ' + Buffer.byteLength(json, 'utf8'));
  console.log('First 5: ' + facilities.slice(0, 5).map(f => f.name + '(' + f.cap + ')').join(', '));
  console.log('Wrote ' + HTML_PATH);
}

main();
