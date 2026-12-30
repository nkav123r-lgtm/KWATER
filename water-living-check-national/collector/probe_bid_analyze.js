const fs = require("fs");
const path = require("path");
const dir = path.resolve(__dirname, "..", "data", "raw", "kapt");
for (const f of ["probe_bidList.html", "probe_privateContractList.html"]) {
  const c = fs.readFileSync(path.join(dir, f), "utf8");
  const title = (c.match(/<title>([\s\S]*?)<\/title>/) || [])[1];
  console.log("=====", f, c.length, "title:", (title || "").replace(/\s+/g, " ").trim());
  // forms
  const forms = c.match(/<form[\s\S]*?<\/form>/g) || [];
  for (const fm of forms) {
    const act = (fm.match(/action="([^"]*)"/) || [])[1];
    const id = (fm.match(/id="([^"]*)"/) || [])[1];
    const names = [...fm.matchAll(/name="([^"]+)"/g)].map((m) => m[1]);
    console.log("  FORM id=" + id + " action=" + act + " fields=" + [...new Set(names)].join(","));
  }
  // tables summary
  const tables = c.match(/<table[\s\S]*?<\/table>/g) || [];
  tables.forEach((t, i) => {
    const cls = (t.match(/class="([^"]*)"/) || [])[1];
    const ths = [...t.matchAll(/<th[^>]*>([\s\S]*?)<\/th>/g)].map((m) => m[1].replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim()).slice(0, 15);
    const rows = (t.match(/<tr/g) || []).length;
    if (rows > 1) console.log("  TABLE#" + i + " class=" + cls + " rows=" + rows + " th=" + ths.join(" | "));
  });
  // search-related ids/names
  const inputs = [...c.matchAll(/<(input|select)[^>]*name="([^"]+)"[^>]*>/g)].map((m) => m[2]);
  console.log("  inputs:", [...new Set(inputs)].join(","));
  // urls in scripts
  const urls = new Set();
  for (const m of c.matchAll(/["'](\/[A-Za-z0-9_\/.\-]+\.(?:do|json))["'?]/g)) urls.add(m[1]);
  console.log("  urls:", [...urls].filter((u) => /bid|contract|search|list/i.test(u)).join(" "));
}
