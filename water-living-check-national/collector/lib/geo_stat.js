const fs = require("fs");
const path = require("path");
const dir = path.resolve(__dirname, "..", "..", "data", "raw", "geo") + path.sep;
function loadJsVar(file, varname) {
  let c = fs.readFileSync(dir + file, "utf8");
  c = c.replace(/^\s*var\s+\w+\s*=\s*/, "").replace(/;\s*$/, "");
  return JSON.parse(c);
}
const ct = loadJsVar("TL_SCCO_CTPRVN.js");
const sg = loadJsVar("TL_SCCO_SIG.js");
console.log("ctprvn features", ct.features.length);
console.log(ct.features.map((f) => f.properties.CTPRVN_CD + ":" + f.properties.CTP_KOR_NM).join(" | "));
console.log("sig features", sg.features.length);
const prefixes = {};
for (const f of sg.features) { const p = f.properties.SIG_CD.slice(0, 2); prefixes[p] = (prefixes[p] || 0) + 1; }
console.log("sig prefixes", JSON.stringify(prefixes));
console.log("types", [...new Set(sg.features.map((f) => f.geometry.type))].join(","));
console.log("sample props", JSON.stringify(sg.features[0].properties), JSON.stringify(ct.features[0].properties));
