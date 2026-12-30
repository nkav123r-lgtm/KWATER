const fs = require("fs");
const path = require("path");
const { KaptClient } = require("./lib/kapt_client");
const tmp = path.resolve(__dirname, "..", "data", "raw", "kapt");
(async () => {
  const c = new KaptClient({ minDelay: 500 });
  await c.init();
  for (const p of ["/bid/bidList.do", "/bid/privateContractList.do"]) {
    const r = await c.postHtml("/cmmn/knewMapView.do", { go_url: p, _csrf: c.csrf });
    const name = p.split("/").pop().replace(".do", "");
    fs.writeFileSync(path.join(tmp, "probe_" + name + ".html"), r.text, "utf8");
    console.log(p, "->", r.status, r.text.length, "csrf", (r.text.match(/name="_csrf"\s+value="([^"]+)"/) || [])[1]);
  }
})();
