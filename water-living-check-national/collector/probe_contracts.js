const fs = require("fs");
const path = require("path");
const { KaptClient } = require("./lib/kapt_client");
const tmp = path.resolve(__dirname, "..", "data", "raw", "kapt");
function strip(h) { return h.replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim(); }
(async () => {
  const c = new KaptClient({ minDelay: 800 });
  await c.init();
  const page = await c.raw("https://www.k-apt.go.kr/bid/privateContractList.do", { headers: { "Accept": "text/html,*/*", "X-Requested-With": "" } });
  const tok = (page.text.match(/name="_csrf"\s+value="([^"]+)"/) || [])[1] || c.csrf;
  console.log("page", page.status, page.text.length, "tok", tok === c.csrf ? "same" : "diff");
  // 개인 계약 ajax 호출
  const params = {
    pageSelect: "15", searchBidGb: "", pcTitle: "급수", aptName: "", searchDateGb: "", dateStart: "2024-01-01", dateEnd: "2026-12-30",
    dateArea: "", codeClassifyType1: "", codeClassifyType2: "", codeClassifyType3: "", pageNo: "1", pcState: "", pcNum: "", area: "", kaptName: "",
    kapt_duty: "", kaptCode: "", mainKaptCode: "", exceptCond: "", _csrf: tok
  };
  const body = new URLSearchParams(params).toString();
  const r = await c.raw("https://www.k-apt.go.kr/bid/privateContractListAjax.do", { method: "POST", body, headers: { "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8", "Accept": "text/html,*/*" } });
  fs.writeFileSync(path.join(tmp, "probe_pc_ajax.html"), r.text, "utf8");
  console.log("ajax status", r.status, "len", r.text.length);
  const rows = r.text.match(/<tr[\s\S]*?<\/tr>/g) || [];
  console.log("tr count", rows.length);
  const out = [];
  rows.slice(0, 6).forEach((tr) => out.push(strip(tr).slice(0, 400)));
  // paging info
  const pg = r.text.match(/pageInfo[\s\S]{0,300}/);
  out.push("AREA: " + (strip((r.text.match(/id="areaCount"[\s\S]*?<\/ul>/) || [""])[0])).slice(0, 500));
  // find onclick attr with pcNum
  const nums = [...r.text.matchAll(/goView\('?([0-9]+)'?\)/g)].map((m) => m[1]);
  out.push("pcNums: " + nums.slice(0, 20).join(","));
  const totalM = r.text.match(/(총|전체)[^<]{0,30}<[^>]*>\s*([0-9,]+)/);
  out.push("totalMatch: " + (totalM ? totalM[0] : "none"));
  fs.writeFileSync(path.join(tmp, "probe_pc_ajax.txt"), out.join("\n----\n"), "utf8");
  console.log(out.join("\n----\n"));
})();
