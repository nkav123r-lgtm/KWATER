const fs = require("fs");
const path = require("path");
const dir = path.resolve(__dirname, "..", "data", "raw", "kapt");
function ctx(file, kws, before, after, outName) {
  const c = fs.readFileSync(path.join(dir, file), "utf8");
  const chunks = [];
  for (const kw of kws) {
    let i = -1, n = 0;
    while ((i = c.indexOf(kw, i + 1)) >= 0 && n < 3) {
      chunks.push("===== [" + kw + "] =====");
      chunks.push(c.slice(Math.max(0, i - before), i + after));
      n++;
    }
  }
  fs.writeFileSync(path.join(dir, outName), chunks.join("\n"), "utf8");
  console.log(outName, chunks.length);
}
ctx("get_bidList.html", ["bidListAjax.do", "function reloadBidListArea", "function goList"], 1800, 1800, "ctx_bid.txt");
ctx("get_privateContractList.html", ["privateContractListAjax.do", "function reloadPcListArea"], 1800, 1800, "ctx_pc.txt");
ctxx();
function ctxx() {
  ctx("get_bidResultList.html", ["bidResultListAjax.do", "goExcel"], 1200, 1500, "ctx_result.txt");
}
