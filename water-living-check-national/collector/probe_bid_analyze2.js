const fs = require("fs");
const path = require("path");
const dir = path.resolve(__dirname, "..", "data", "raw", "kapt");
const out = [];
for (const f of ["get_bidList.html", "get_privateContractList.html", "get_bidResultList.html"]) {
  const c = fs.readFileSync(path.join(dir, f), "utf8");
  out.push("===== " + f + " len " + c.length);
  const forms = c.match(/<form[\s\S]*?<\/form>/g) || [];
  for (const fm of forms) {
    const act = (fm.match(/action="([^"]*)"/) || [])[1];
    const id = (fm.match(/id="([^"]*)"/) || [])[1];
    const names = [...fm.matchAll(/name="([^"]+)"/g)].map((m) => m[1]);
    if (names.length) out.push("  FORM id=" + id + " action=" + act + " fields=" + [...new Set(names)].join(","));
  }
  const inputs = [...c.matchAll(/<(?:input|select|textarea)[^>]*name="([^"]+)"[^>]*>/g)].map((m) => m[1]);
  out.push("  inputs: " + [...new Set(inputs)].join(","));
  const tables = c.match(/<table[\s\S]*?<\/table>/g) || [];
  tables.forEach((t, i) => {
    const cls = (t.match(/class="([^"]*)"/) || [])[1];
    const ths = [...t.matchAll(/<th[^>]*>([\s\S]*?)<\/th>/g)].map((m) => m[1].replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim()).slice(0, 20);
    const rows = (t.match(/<tr/g) || []).length;
    if (rows > 1) out.push("  TABLE#" + i + " class=" + cls + " rows=" + rows + " th=" + ths.join(" | "));
  });
  // first data row text
  const trs = c.match(/<tr[\s\S]*?<\/tr>/g) || [];
  for (const tr of trs) {
    const tds = [...tr.matchAll(/<td[\s\S]*?<\/td>/g)].map((m) => m[0].replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim());
    if (tds.length >= 4) { out.push("  SAMPLE ROW: " + tds.join(" ‖ ").slice(0, 700)); break; }
  }
  // pagination & ajax urls
  const urls = new Set();
  for (const m of c.matchAll(/["'](\/[A-Za-z0-9_\/.\-]+\.(?:do|json))["'?]/g)) urls.add(m[1]);
  out.push("  urls(bid/contract): " + [...urls].filter((u) => /bid|contract/i.test(u)).join(" "));
  const fns = new Set();
  for (const m of c.matchAll(/function\s+([A-Za-z0-9_]+)\s*\(/g)) if (/bid|contract|search|page|list|excel|down/i.test(m[1])) fns.add(m[1]);
  out.push("  fns: " + [...fns].join(","));
}
fs.writeFileSync(path.join(dir, "probe_bid_summary2.txt"), out.join("\n"), "utf8");
console.log(out.join("\n"));
