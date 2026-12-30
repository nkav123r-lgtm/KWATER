// Water Trust — 단일 HTML 빌드 (오프라인 실행 가능)
// 실행: node water-trust/tools/build.js
const fs = require('fs');
const path = require('path');
const SRC = path.join(__dirname, '..', 'src', 'template.html');
const REF = path.join(__dirname, '..', 'data', 'refined');
const OUT = path.join(__dirname, '..', 'index.html');

const kwater = JSON.parse(fs.readFileSync(path.join(REF, 'kwater_plants_2025.json'), 'utf8'));
const facts = JSON.parse(fs.readFileSync(path.join(REF, 'verified_facts.json'), 'utf8'));
const map = JSON.parse(fs.readFileSync(path.join(REF, 'map_data.json'), 'utf8'));
const data = { kwater, facts, map };
// </script> 이 데이터 안에 들어가지 않도록 escape
const json = JSON.stringify(data).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
const tpl = fs.readFileSync(SRC, 'utf8');
if (!tpl.includes('/*__WT_DATA__*/')) throw new Error('placeholder not found');
const html = tpl.replace('/*__WT_DATA__*/', () => 'window.WT_DATA = ' + json + ';');
fs.writeFileSync(OUT, html, 'utf8');
console.log('built', OUT, (Buffer.byteLength(html, 'utf8') / 1024).toFixed(1) + ' KB');
console.log('embedded: plants', kwater.plants.length, '| checks', kwater.plants.reduce((a, p) => a + p.rows.length, 0), '| facts.cases', facts.cases.length, '| checklist', facts.checklist.length);
