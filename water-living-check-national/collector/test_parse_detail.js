const fs = require("fs");
const path = require("path");
const { parseKaptDetail } = require("./lib/parse_kapt_detail");
// 샘플 HTML 경로: 환경변수 KAPT_SAMPLE_HTML 또는 인자로 지정 (기본값은 OS 임시 폴더)
const tmp = process.argv[2] || process.env.KAPT_SAMPLE_HTML || path.join(require("os").tmpdir(), "kapt_detail_sample.html");
const html = fs.readFileSync(tmp, "utf8");
const r = parseKaptDetail(html, "");
const out = path.resolve(__dirname, "..", "data", "raw", "kapt", "probe_detail_parsed.json");
fs.writeFileSync(out, JSON.stringify(r, null, 1), "utf8");
console.log("parsed keys", Object.keys(r).length);
console.log("has name", !!r.kaptName, "hh", r.householdCount, "dong", r.dongCount, "usedate", r.useDate, "heat", !!r.heatType, "corridor", !!r.corridorType);
