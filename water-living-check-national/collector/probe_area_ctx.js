const fs = require("fs");
const path = require("path");
const dir = path.resolve(__dirname, "..", "data", "raw", "kapt");
const c = fs.readFileSync(path.join(dir, "get_bidList.html"), "utf8");
const out = [];
for (const kw of ["bidArea", "areaCount", "searchBidGb", "codeClassifyType1"]) {
  let i = -1, n = 0;
  out.push("===== " + kw);
  while ((i = c.indexOf(kw, i + 1)) >= 0 && n < 5) {
    out.push("  ... " + c.slice(Math.max(0, i - 250), i + 350).replace(/\s+/g, " "));
    n++;
  }
}
fs.writeFileSync(path.join(dir, "ctx_bid_area.txt"), out.join("\n"), "utf8");
console.log("ok");
