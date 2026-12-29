/*
 * build-map-outline.js — 지도 카드에 쓰는 대한민국 해안선 윤곽을 만들어 index.html 안에 심는다.
 * 사용법:  node tools/build-map-outline.js
 *
 * 자료: Natural Earth 1:10m Admin 0 – Countries (public domain, naturalearthdata.com)의 대한민국(KOR) 다각형.
 *   - 처음 실행할 때 GitHub의 natural-earth-vector 저장소에서 내려받아 OS 임시 폴더에 캐시한다(약 13MB).
 *   - 해안선을 Douglas–Peucker(허용 오차 0.002°)로 단순화하고, 아주 작은 섬은 뺀다.
 *   - 결과는 tools/map-outline.json 으로 저장하고, index.html의 <script id="map-geo"> 블록에 같은 내용을 심는다.
 * 외부 패키지 없이 Node.js 기본 모듈만 쓴다.
 */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const HTML_PATH = path.join(ROOT, 'index.html');
const OUT_JSON = path.join(__dirname, 'map-outline.json');
const CACHE = path.join(os.tmpdir(), 'seiax-ne_10m_admin_0_countries.geojson');
const URL = 'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_10m_admin_0_countries.geojson';

const EPS = 0.002;        // 단순화 허용 오차(도, 약 200m)
const MIN_AREA = 0.0012;  // 이보다 작은 섬(제곱도)은 뺀다

function sqSegDist(p, a, b) {
  let x = a[0], y = a[1];
  let dx = b[0] - x, dy = b[1] - y;
  if (dx !== 0 || dy !== 0) {
    const t = ((p[0] - x) * dx + (p[1] - y) * dy) / (dx * dx + dy * dy);
    if (t > 1) { x = b[0]; y = b[1]; }
    else if (t > 0) { x += dx * t; y += dy * t; }
  }
  dx = p[0] - x; dy = p[1] - y;
  return dx * dx + dy * dy;
}
function simplifyOpen(pts, eps) {
  if (pts.length <= 2) return pts.slice();
  const sq = eps * eps;
  const keep = new Uint8Array(pts.length);
  keep[0] = 1; keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [first, last] = stack.pop();
    let maxD = 0, index = -1;
    for (let i = first + 1; i < last; i++) {
      const d = sqSegDist(pts[i], pts[first], pts[last]);
      if (d > maxD) { maxD = d; index = i; }
    }
    if (maxD > sq) { keep[index] = 1; stack.push([first, index], [index, last]); }
  }
  return pts.filter((_, i) => keep[i]);
}
function ringArea(ring) {
  let a = 0;
  for (let i = 0; i < ring.length - 1; i++) a += ring[i][0] * ring[i + 1][1] - ring[i + 1][0] * ring[i][1];
  return Math.abs(a / 2);
}
function round3(n) { return Math.round(n * 1000) / 1000; }

async function loadGeo() {
  if (!fs.existsSync(CACHE)) {
    console.log('내려받는 중: ' + URL);
    const r = await fetch(URL);
    if (!r.ok) throw new Error('Natural Earth 자료를 받지 못했습니다: HTTP ' + r.status);
    fs.writeFileSync(CACHE, Buffer.from(await r.arrayBuffer()));
  }
  return JSON.parse(fs.readFileSync(CACHE, 'utf8'));
}

async function main() {
  const geo = await loadGeo();
  const feat = geo.features.find(f => f.properties && f.properties.ADM0_A3 === 'KOR');
  if (!feat) throw new Error('Natural Earth 자료에서 대한민국(KOR)을 찾지 못했습니다.');

  const polygons = [];
  let before = 0, after = 0;
  for (const poly of feat.geometry.coordinates) {
    const ring = poly[0];
    before += ring.length;
    let simple = simplifyOpen(ring, EPS);
    // 닫힌 고리 유지 + 반올림 후 이웃한 같은 점 제거
    const clean = [];
    for (const c of simple) {
      const p = [round3(c[0]), round3(c[1])];
      const prev = clean[clean.length - 1];
      if (!prev || prev[0] !== p[0] || prev[1] !== p[1]) clean.push(p);
    }
    if (clean.length < 4) continue;
    if (ringArea(clean) < MIN_AREA) continue;
    polygons.push(clean);
    after += clean.length;
  }
  // 큰 덩어리(본토)부터
  polygons.sort((a, b) => ringArea(b) - ringArea(a));

  const payload = {
    source: 'Natural Earth 1:10m Admin 0 – Countries (public domain, naturalearthdata.com)',
    note: '대한민국(KOR) 다각형의 바깥 고리. [경도, 위도] 순서, 소수 셋째 자리. Douglas–Peucker ' + EPS + '°, 면적 ' + MIN_AREA + ' 제곱도 미만 섬 제외.',
    polygons
  };
  const json = JSON.stringify(payload);
  fs.writeFileSync(OUT_JSON, json, 'utf8');
  console.log('다각형 ' + polygons.length + '개, 점 ' + before + ' → ' + after + ', JSON ' + Buffer.byteLength(json, 'utf8') + '바이트');

  const html = fs.readFileSync(HTML_PATH, 'utf8');
  const block = '<script id="map-geo" type="application/json">' + json + '</script>\n';
  const existing = /<script id="map-geo" type="application\/json">[\s\S]*?<\/script>\n?/;
  let out;
  if (existing.test(html)) {
    out = html.replace(existing, () => block);
  } else {
    const anchor = '<script id="report-data" type="application/json">';
    if (html.indexOf(anchor) < 0) throw new Error('index.html에서 report-data 블록을 찾지 못했습니다.');
    out = html.replace(anchor, () => block + anchor);
  }
  fs.writeFileSync(HTML_PATH, out, 'utf8');
  console.log('심음: ' + HTML_PATH);
}

main().catch(err => { console.error(err && err.stack || err); process.exitCode = 1; });
