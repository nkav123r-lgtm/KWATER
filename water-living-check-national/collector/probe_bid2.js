const fs = require("fs");
const path = require("path");
const { KaptClient } = require("./lib/kapt_client");
const tmp = path.resolve(__dirname, "..", "data", "raw", "kapt");
(async () => {
  const c = new KaptClient({ minDelay: 600 });
  await c.init();
  for (const p of ["/bid/bidList.do", "/bid/privateContractList.do", "/bid/bidResultList.do"]) {
    const r = await c.raw("https://www.k-apt.go.kr" + p, { headers: { "Accept": "text/html,*/*", "X-Requested-With": "" } });
    const name = p.split("/").pop().replace(".do", "");
    fs.writeFileSync(path.join(tmp, "get_" + name + ".html"), r.text, "utf8");
    console.log(p, r.status, r.text.length, "hasTable=" + /<table/i.test(r.text), "login?=" + /로그인/.test(r.text.slice(0, 20000)));
  }
})();
