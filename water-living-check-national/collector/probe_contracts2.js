const fs = require("fs");
const path = require("path");
const { KaptClient } = require("./lib/kapt_client");
const tmp = path.resolve(__dirname, "..", "data", "raw", "kapt");
function strip(h) { return h.replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim(); }
function uni(s) { return Buffer.from(s, "latin1").toString("utf8"); }
(async () => {
  const c = new KaptClient({ minDelay: 800 });
  await c.init();
  const page = await c.raw("https://www.k-apt.go.kr/bid/privateContractList.do", { headers: { "Accept": "text/html,*/*", "X-Requested-With": "" } });
  const tok = (page.text.match(/name="_csrf"\s+value="([^"]+)"/) || [])[1] || c.csrf;
  const base = {
    pageSelect: "15", searchBidGb: "", pcTitle: "", aptName: "", searchDateGb: "", dateStart: "2025-01-01", dateEnd: "2026-12-30",
    dateArea: "", codeClassifyType1: "", codeClassifyType2: "", codeClassifyType3: "", pageNo: "1", pcState: "", pcNum: "", area: "", kaptName: "",
    kapt_duty: "", kaptCode: "", mainKaptCode: "", exceptCond: "", _csrf: tok
  };
  const variants = [
    { name: "pcNum=급수", patch: { pcNum: "급수" } },
    { name: "pcTitle=급수", patch: { pcTitle: "급수" } },
    { name: "pcNum=저수조", patch: { pcNum: "저수조" } }
  ];
  const out = [];
  for (const v of variants) {
    const body = new URLSearchParams(Object.assign({}, base, v.patch)).toString();
    const r = await c.raw("https://www.k-apt.go.kr/bid/privateContractListAjax.do", { method: "POST", body, headers: { "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8", "Accept": "text/html,*/*" } });
    const txt = r.text;
    const area = strip((txt.match(/id="areaCount"[\s\S]*?<\/ul>/) || [""])[0]);
    const rows = txt.match(/<tr[\s\S]*?<\/tr>/g) || [];
    out.push("##### " + v.name + " status=" + r.status + " len=" + txt.length);
    out.push("AREA: " + area.slice(0, 200));
    rows.slice(0, 4).forEach((tr) => out.push("  " + strip(tr).slice(0, 300)));
    fs.writeFileSync(path.join(tmp, "probe_pc_" + encodeURIComponent(v.name) + ".html"), txt, "utf8");
  }
  fs.writeFileSync(path.join(tmp, "probe_pc_variants.txt"), out.join("\n"), "utf8");
  console.log(out.join("\n"));
})();
