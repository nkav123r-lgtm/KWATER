const fs = require("fs");
const path = require("path");
const { KaptClient } = require("./lib/kapt_client");
const tmp = path.resolve(__dirname, "..", "data", "raw", "kapt");
function strip(h) { return h.replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim(); }
(async () => {
  const c = new KaptClient({ minDelay: 900 });
  await c.init();
  const page = await c.raw("https://www.k-apt.go.kr/bid/bidList.do", { headers: { "Accept": "text/html,*/*", "X-Requested-With": "" } });
  const tok = (page.text.match(/name="_csrf"\s+value="([^"]+)"/) || [])[1] || c.csrf;
  const params = {
    pageSelect: "100", searchBidGb: "bid_gb_1", bidTitle: "급수", aptName: "", searchDateGb: "", dateStart: "2025-01-01", dateEnd: "2026-12-30",
    dateArea: "", bidState: "", codeAuth: "", codeWay: "", codeAuthSub: "", codeSucWay: "", codeClassifyType1: "", codeClassifyType2: "", codeClassifyType3: "",
    pageNo: "1", type: "4", bidArea: "", bidNum: "", bidNo: "", dTime: Date.now() + "", mainKaptCode: "", aptCode: "", _csrf: tok
  };
  const r = await c.raw("https://www.k-apt.go.kr/bid/bidListAjax.do", { method: "POST", body: new URLSearchParams(params).toString(), headers: { "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8", "Accept": "text/html,*/*" } });
  fs.writeFileSync(path.join(tmp, "probe_bid_ajax.html"), r.text, "utf8");
  console.log("status", r.status, "len", r.text.length);
  const rows = r.text.match(/<tr[\s\S]*?<\/tr>/g) || [];
  console.log("rows", rows.length);
  const out = [];
  rows.slice(0, 4).forEach((tr) => out.push(strip(tr).slice(0, 400)));
  out.push("HTML SAMPLE: " + (rows[1] || "").replace(/\s+/g, " ").slice(0, 1500));
  out.push("AREA: " + strip((r.text.match(/id="areaCount"[\s\S]*?<\/ul>/) || [""])[0]).slice(0, 400));
  fs.writeFileSync(path.join(tmp, "probe_bid_ajax.txt"), out.join("\n----\n"), "utf8");
})();
