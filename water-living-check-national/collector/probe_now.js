const fs = require("fs");
const path = require("path");
const { KaptClient } = require("./lib/kapt_client");
const tmp = path.resolve(__dirname, "..", "data", "raw", "kapt");
(async () => {
  const c = new KaptClient({ minDelay: 1000 });
  await c.init();
  const r = await c.raw("https://www.k-apt.go.kr/kaptinfo/getKaptList.do", { method: "POST", body: new URLSearchParams({ bjdCode: "11140106", searchDate: "202612", kaptDuty: "ALL", kaptName: "", _csrf: c.csrf }).toString(), headers: { "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8" } });
  console.log("status", r.status, "len", r.text.length, "url", r.url);
  fs.writeFileSync(path.join(tmp, "probe_now.html"), r.text, "utf8");
  console.log(r.text.slice(0, 300));
})();
