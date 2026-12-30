const fs = require("fs");
const path = require("path");
const dir = path.resolve(__dirname, "..", "data", "raw", "kapt");
const f = fs.readdirSync(dir).filter((x) => x.startsWith("probe_pc_pcTitle"));
console.log(f);
const c = fs.readFileSync(path.join(dir, f[0]), "utf8");
// output first data row html and surrounding table structure
const i = c.indexOf("<tbody");
const snip = c.slice(i, i + 4000);
fs.writeFileSync(path.join(dir, "probe_pc_row_snip.txt"), snip, "utf8");
const j = c.indexOf("pageSelect");
console.log("pageSelect ctx:", c.slice(Math.max(0, j - 300), j + 800).replace(/\s+/g, " "));
const k = c.indexOf("paging");
console.log("paging ctx:", k >= 0 ? c.slice(k, k + 900).replace(/\s+/g, " ") : "none");
