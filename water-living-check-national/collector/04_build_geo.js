/*
 * STEP 4. 대한민국 시도/시군구 경계(GeoJSON) → 오프라인 SVG 지도용 데이터 생성
 * - 입력: data/raw/geo/TL_SCCO_CTPRVN.js, TL_SCCO_SIG.js (K-apt 공개 화면이 사용하는 행정구역 경계, 공공 행정구역 경계 기반)
 * - 처리: 등장방형 투영(위도 보정) + Douglas-Peucker 단순화 + 좌표 반올림
 * - 출력: app/data/map_kr.js  (window.WLC_MAP = { w, h, sido:[...], sig:[...] })
 */
const fs = require("fs");
const path = require("path");
const ROOT = path.resolve(__dirname, "..");
const GEO = path.join(ROOT, "data", "raw", "geo");
const OUT = path.join(ROOT, "app", "data");
fs.mkdirSync(OUT, { recursive: true });

function loadJsVar(file) {
  let c = fs.readFileSync(file, "utf8");
  c = c.replace(/^\s*var\s+\w+\s*=\s*/, "").replace(/;\s*$/, "");
  return JSON.parse(c);
}
// 투영: x = (lon - LON0) * cos(LAT0) * K, y = (LAT1 - lat) * K
const LON0 = 124.4, LAT1 = 38.7, LAT0 = 36.0, K = 1000;
const COS = Math.cos(LAT0 * Math.PI / 180);
function proj(lon, lat) { return [(lon - LON0) * COS * K, (LAT1 - lat) * K]; }

function sqSegDist(p, a, b) {
  let x = a[0], y = a[1], dx = b[0] - x, dy = b[1] - y;
  if (dx !== 0 || dy !== 0) {
    const t = ((p[0] - x) * dx + (p[1] - y) * dy) / (dx * dx + dy * dy);
    if (t > 1) { x = b[0]; y = b[1]; } else if (t > 0) { x += dx * t; y += dy * t; }
  }
  dx = p[0] - x; dy = p[1] - y;
  return dx * dx + dy * dy;
}
function simplifyDP(points, sqTol) {
  if (points.length <= 2) return points;
  const first = 0, last = points.length - 1;
  const keep = new Uint8Array(points.length);
  keep[first] = keep[last] = 1;
  const stack = [[first, last]];
  while (stack.length) {
    const [a, b] = stack.pop();
    let maxD = 0, idx = -1;
    for (let i = a + 1; i < b; i++) {
      const d = sqSegDist(points[i], points[a], points[b]);
      if (d > maxD) { maxD = d; idx = i; }
    }
    if (maxD > sqTol) { keep[idx] = 1; stack.push([a, idx], [idx, b]); }
  }
  const out = [];
  for (let i = 0; i < points.length; i++) if (keep[i]) out.push(points[i]);
  return out;
}
function ringArea(ring) {
  let s = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) s += ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1];
  return Math.abs(s) / 2;
}
function encodePolygons(geometry, tol) {
  const polys = geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates;
  const parts = [];
  for (const poly of polys) {
    for (let ri = 0; ri < poly.length; ri++) {
      const ring = poly[ri];
      // 구멍(ri>0)이 너무 작으면 생략
      const pts = ring.map((c) => proj(c[0], c[1]));
      const sqTol = tol * tol;
      const simp = simplifyDP(pts, sqTol);
      if (simp.length < 4 && ri > 0) continue;
      if (ringArea(simp) < (ri > 0 ? tol * tol * 6 : 0)) continue;
      parts.push(simp.map((p) => Math.round(p[0]) + "," + Math.round(p[1])).join(" "));
    }
  }
  return parts;
}

const sig = loadJsVar(path.join(GEO, "TL_SCCO_SIG.js"));
const ctp = loadJsVar(path.join(GEO, "TL_SCCO_CTPRVN.js"));
const SIDO_NAME = {};
for (const f of ctp.features) SIDO_NAME[f.properties.CTPRVN_CD] = f.properties.CTP_KOR_NM;
// CTPRVN 원본에 대구(27) 시도 폴리곤이 빠져 있어 SIG 코드 기준으로 보완(시도명은 공식 명칭 사용)
const SIDO_NAME_FALLBACK = { "27": "대구광역시", "12": "전라남도" };
for (const k of Object.keys(SIDO_NAME_FALLBACK)) if (!SIDO_NAME[k]) SIDO_NAME[k] = SIDO_NAME_FALLBACK[k];

const outSig = [], outCtp = [];
let maxX = 0, maxY = 0;
for (const f of sig.features) {
  const code = f.properties.SIG_CD;
  const rings = encodePolygons(f.geometry, 2.2); // 약 2.2km 단순화
  for (const r of rings) {
    for (const pair of r.split(" ")) { const [x, y] = pair.split(",").map(Number); if (x > maxX) maxX = x; if (y > maxY) maxY = y; }
  }
  outSig.push({ code, name: f.properties.SIG_KOR_NM, sido: code.slice(0, 2), sidoName: SIDO_NAME[code.slice(0, 2)] || "", d: rings.join("|") });
}
for (const f of ctp.features) {
  const code = f.properties.CTPRVN_CD;
  const rings = encodePolygons(f.geometry, 1.2);
  outCtp.push({ code, name: f.properties.CTP_KOR_NM, d: rings.join("|") });
}
// 원본 CTPRVN에 없는 시도(대구)는 해당 시군구 경계를 모아 시도 레이어에 보완
const ctpCodes = new Set(outCtp.map((x) => x.code));
const byPref = {};
for (const f of sig.features) {
  const pref = f.properties.SIG_CD.slice(0, 2);
  if (ctpCodes.has(pref)) continue;
  (byPref[pref] = byPref[pref] || []).push(f);
}
for (const pref of Object.keys(byPref)) {
  const ds = [];
  for (const f of byPref[pref]) ds.push(...encodePolygons(f.geometry, 1.2));
  outCtp.push({ code: pref, name: SIDO_NAME[pref] || "", d: ds.join("|"), derivedFromSig: true });
}
const W = Math.round(maxX + 20), H = Math.round(maxY + 20);
const payload = { generatedAt: new Date().toISOString(), source: "K-apt 공개 행정구역 경계(TL_SCCO_SIG / TL_SCCO_CTPRVN)", proj: { lon0: LON0, lat1: LAT1, lat0: LAT0, k: K }, w: W, h: H, sido: outCtp, sig: outSig };
fs.writeFileSync(path.join(OUT, "map_kr.js"), "window.WLC_MAP=" + JSON.stringify(payload) + ";\n", "utf8");
const sz = fs.statSync(path.join(OUT, "map_kr.js")).size;
console.log("map_kr.js", (sz / 1024).toFixed(0) + "KB", "sig", outSig.length, "sido", outCtp.length, "w", W, "h", H);
