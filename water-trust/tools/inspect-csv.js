// CSV 구조 점검: node inspect-csv.js
const fs = require('fs');
const path = require('path');
const csvPath = path.join(__dirname, '..', '..', 'dashboard-materials', '한국수자원공사_법정수질검사결과_먹는물_정수장_2025년.csv');
const raw = fs.readFileSync(csvPath, 'utf8').replace(/^\uFEFF/, '');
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
const lines = raw.split(/\r?\n/).filter(l => l.trim().length);
const head = parseLine(lines[0]);
const rows = lines.slice(1).map(parseLine);
console.log('total lines(data):', rows.length, 'columns:', head.length);
console.log('columns:', head.map((h, i) => i + ':' + h).join(' | '));
const idx = name => head.indexOf(name);
const kwater = rows.filter(r => r[idx('수도사업자')] === '한국수자원공사');
console.log('kwater rows:', kwater.length);
const plants = [...new Set(kwater.map(r => r[idx('시설명')]))];
console.log('kwater plants:', plants.length, plants.join(', '));
const months = [...new Set(kwater.map(r => r[idx('검사연월')]))].sort();
console.log('months:', months.join(', '));
const show = ['검사연월','채수일자','시설명','소재지','수원','시설용량','수소이온농도','탁도','잔류염소','일반세균','총대장균군','대장균_분원성대장균군','철','동','납','비소','수은','질산성질소','냄새','맛','경도'];
console.log('\n[성남 2025-12]');
const seong = kwater.find(r => r[idx('시설명')] === '성남' && r[idx('검사연월')] === '2025-12');
for (const c of show) console.log(' ', c, '=', JSON.stringify(seong[idx(c)]));
// distinct non-numeric tokens for key items
const keyItems = ['수소이온농도','탁도','잔류염소','일반세균','총대장균군','대장균_분원성대장균군','철','동','납','비소','수은','질산성질소'];
for (const k of keyItems) {
  const vals = kwater.map(r => r[idx(k)]);
  const blanks = vals.filter(v => v === '' || v === undefined).length;
  const nonNum = [...new Set(vals.filter(v => v !== '' && isNaN(Number(v))))];
  const nums = vals.filter(v => v !== '' && !isNaN(Number(v))).map(Number);
  console.log(k, '| blank:', blanks, '| nonNumeric:', JSON.stringify(nonNum), '| min:', nums.length ? Math.min(...nums) : '-', '| max:', nums.length ? Math.max(...nums) : '-');
}
// distinct 소재지 prefixes (시도)
const sido = {};
for (const r of kwater) { const s = (r[idx('소재지')] || '').split(' ')[0] || '(없음)'; sido[s] = (sido[s] || 0) + 1; }
console.log('\nsido row counts:', JSON.stringify(sido));
// unique facilities with capacity
const caps = {}; for (const r of kwater) caps[r[idx('시설명')]] = r[idx('시설용량')];
console.log('capacities sample:', JSON.stringify(Object.fromEntries(Object.entries(caps).slice(0, 5))));
