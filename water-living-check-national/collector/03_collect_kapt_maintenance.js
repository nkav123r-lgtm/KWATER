/*
 * STEP 3. K-apt 공개 "사업자 선정(수의계약) 결과" / "전국 입찰공고" 에서 수도시설 관련 기록 수집
 * - 출처: https://www.k-apt.go.kr/bid/privateContractList.do (수의계약 결과 공개)
 *         https://www.k-apt.go.kr/bid/bidList.do (전국 입찰공고)
 * - 키워드로 공고명·계약명을 검색하고, 각 행의 단지코드(initList('A...'))를 함께 저장합니다.
 * - 단계 구분: 입찰공고(bid) / 수의계약 체결(private_contract) — 계약 체결 기록은 "공사 완료"가 아닙니다.
 * - 결과: data/raw/kapt/maintenance_raw.jsonl (재개 가능: data/raw/kapt/maint_done.txt)
 */
const fs = require("fs");
const path = require("path");
const { KaptClient, sleep, readJsonl, appendJsonl } = require("./lib/kapt_client");

const ROOT = path.resolve(__dirname, "..");
const RAW = path.join(ROOT, "data", "raw", "kapt");
const OUT = path.join(RAW, "maintenance_raw.jsonl");
const DONE = path.join(RAW, "maint_done.txt");
const LOG = path.join(RAW, "collect_maint.log");

const KEYWORDS = ["급수배관", "수도배관", "급수관", "노후관", "저수조", "물탱크", "고가수조", "지하저수조", "부스터펌프", "가압펌프", "급수펌프", "수도계량기", "동파", "보온", "누수", "녹물", "배관세척", "수질검사", "급수설비"];
const PERIODS = [
  ["2023-01-01", "2023-12-31"],
  ["2024-01-01", "2024-12-31"],
  ["2025-01-01", "2025-12-31"],
  ["2026-01-01", "2026-12-30"]
];
const PAGE_SIZE = 100;
const MAX_PAGES_PER_QUERY = +(process.env.MAINT_MAX_PAGES || 40);

const client = new KaptClient({ minDelay: +(process.env.MAINT_DELAY_MS || 700), logFile: LOG });

function strip(h) {
  return h.replace(/<br\s*\/?>/gi, " ").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/\s+/g, " ").trim();
}
function loadDone() {
  const s = new Set();
  if (fs.existsSync(DONE)) for (const l of fs.readFileSync(DONE, "utf8").split(/\r?\n/)) if (l.trim()) s.add(l.trim());
  return s;
}
function maxPage(html) {
  let mx = 1;
  const re = /goList\((\d+)\)/g; let m;
  while ((m = re.exec(html))) { const n = +m[1]; if (n > mx) mx = n; }
  return mx;
}
function parsePcRows(html) {
  const rows = [];
  const re = /<tr[^>]*class="notice-row"[^>]*dataId="([^"]+)"[^>]*>([\s\S]*?)<\/tr>/g;
  let m;
  while ((m = re.exec(html))) {
    const id = m[1], body = m[2];
    const kc = body.match(/initList\('([A-Za-z0-9]+)'\)/);
    const tds = [...body.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((x) => strip(x[1]));
    rows.push({
      record_type: "private_contract", record_id: id, kapt_code: kc ? kc[1] : "",
      seq: tds[0] || "", kapt_name: tds[1] || "", vendor: tds[2] || "", title: tds[3] || "",
      registered_date: tds[4] || "", contract_date: tds[5] || "", amount: tds[6] ? +tds[6].replace(/[^0-9]/g, "") || null : null,
      contract_period: tds[7] || "", views: tds[8] || ""
    });
  }
  return rows;
}
function parseBidRows(html) {
  const rows = [];
  const re = /<tr[^>]*class="notice-row"[^>]*dataId="([^"]+)"[^>]*>([\s\S]*?)<\/tr>/g;
  let m;
  while ((m = re.exec(html))) {
    const id = m[1], body = m[2];
    const kc = body.match(/initList\(\d+,\s*'([A-Za-z0-9]+)'\)/);
    const tds = [...body.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((x) => strip(x[1]));
    rows.push({
      record_type: "bid_notice", record_id: id, kapt_code: kc ? kc[1] : "",
      seq: tds[0] || "", channel: tds[1] || "", bid_method: tds[2] || "", title: tds[3] || "",
      bid_deadline: tds[4] || "", result_date: tds[5] || "", state: tds[6] || "", kapt_name: tds[7] || "", notice_date: tds[8] || ""
    });
  }
  return rows;
}

async function withRetry(fn, label) {
  for (let t = 1; t <= 4; t++) {
    try { return await fn(); }
    catch (e) {
      client.log("ERR " + label + " try " + t + " : " + String(e.message).slice(0, 160));
      if (e.code === "SESSION") { await sleep(2000); try { await client.init({ quiet: true }); await ensurePageToken(kindGlobal); } catch (e2) { await sleep(5000); } }
      else await sleep(1200 * t);
    }
  }
  throw new Error("retry failed " + label);
}

async function ensurePageToken(kind) {
  // 세션/토큰은 목록 페이지에서 갱신
  const url = kind === "pc" ? "https://www.k-apt.go.kr/bid/privateContractList.do" : "https://www.k-apt.go.kr/bid/bidList.do";
  const r = await client.raw(url, { headers: { "Accept": "text/html,*/*", "X-Requested-With": "" } });
  const tok = (r.text.match(/name="_csrf"\s+value="([^"]+)"/) || [])[1];
  if (tok) client.csrf = tok;
  client.sessionInitAt = Date.now();
}
let kindGlobal = "pc";
async function ensurePageTokenSafe(kind) {
  try { await ensurePageToken(kind); }
  catch (e) { client.log("ensurePageToken err: " + e.message); }
}
async function postAjax(pathname, params) {
  // 목록 페이지를 먼저 열어 세션/토큰을 보장 (만료 시 재발급)
  if (!client.csrf || Date.now() - client.sessionInitAt > client.autoRefreshMs) {
    await sleep(1200);
    await ensurePageToken(kindGlobal);
  }
  const body = new URLSearchParams(Object.assign({}, params, { _csrf: client.csrf })).toString();
  const r = await client.raw("https://www.k-apt.go.kr" + pathname, { method: "POST", body, headers: { "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8", "Accept": "text/html,*/*" } });
  if (r.text.indexOf('id="pcListArea"') < 0 && r.text.indexOf('id="bidListArea"') < 0) {
    const e = new Error("AJAX_FRAGMENT_MISSING (세션 만료 추정): " + r.text.replace(/\s+/g, " ").slice(0, 100)); e.code = "SESSION"; throw e;
  }
  return r.text;
}

(async () => {
  await client.init();
  await ensurePageToken("pc");
  const done = loadDone();
  const existing = new Set(readJsonl(OUT).map((r) => r.record_type + "|" + r.record_id));
  client.log("수집 시작: 키워드 " + KEYWORDS.length + " × 기간 " + PERIODS.length + " × (수의계약+입찰공고), 기존 " + existing.size + "건");

  for (const kind of ["pc", "bid"]) {
    kindGlobal = kind;
    for (const kw of KEYWORDS) {
      for (const [d1, d2] of PERIODS) {
        const key = kind + "|" + kw + "|" + d1 + "|" + d2;
        if (done.has(key)) continue;
        let pageNo = 1, totalPages = 1, newRows = 0, totalSeq = 0;
        try {
          await ensurePageToken(kind);
          while (pageNo <= totalPages && pageNo <= MAX_PAGES_PER_QUERY) {
            const html = await withRetry(() => postAjax(kind === "pc" ? "/bid/privateContractListAjax.do" : "/bid/bidListAjax.do",
              kind === "pc" ? {
                pageSelect: String(PAGE_SIZE), searchBidGb: "", pcTitle: kw, aptName: "", searchDateGb: "", dateStart: d1, dateEnd: d2, dateArea: "",
                codeClassifyType1: "", codeClassifyType2: "", codeClassifyType3: "", pageNo: String(pageNo), pcState: "", pcNum: "", area: "", kaptName: "",
                kapt_duty: "", kaptCode: "", mainKaptCode: "", exceptCond: ""
              } : {
                pageSelect: String(PAGE_SIZE), searchBidGb: "bid_gb_1", bidTitle: kw, aptName: "", searchDateGb: "", dateStart: d1, dateEnd: d2, dateArea: "",
                bidState: "", codeAuth: "", codeWay: "", codeAuthSub: "", codeSucWay: "", codeClassifyType1: "", codeClassifyType2: "", codeClassifyType3: "",
                pageNo: String(pageNo), type: "4", bidArea: "", bidNum: "", bidNo: "", dTime: String(Date.now()), mainKaptCode: "", aptCode: ""
              }), kind + " " + kw + " " + d1 + " p" + pageNo);
            const rows = kind === "pc" ? parsePcRows(html) : parseBidRows(html);
            if (pageNo === 1) {
              totalPages = maxPage(html);
              totalSeq = rows.length ? (+String(rows[0].seq).replace(/[^0-9]/g, "") || 0) : 0;
              const est = totalSeq > 0 ? Math.ceil(totalSeq / PAGE_SIZE) : totalPages;
              if (est > totalPages) totalPages = est;
            }
            if (!rows.length) break;
            for (const r of rows) {
              r.keyword = kw; r.period = d1 + "~" + d2; r.collected_at = new Date().toISOString();
              const idk = r.record_type + "|" + r.record_id;
              if (existing.has(idk)) continue;
              existing.add(idk);
              appendJsonl(OUT, r);
              newRows++;
            }
            if (rows.length < PAGE_SIZE) break;
            pageNo++;
          }
          fs.appendFileSync(DONE, key + "\n");
          client.log("OK " + key + " pages=" + Math.min(pageNo, MAX_PAGES_PER_QUERY) + "/" + totalPages + " new=" + newRows + " seqMax=" + totalSeq);
        } catch (e) {
          client.log("FAIL " + key + " : " + e.message + " (중단 지점 저장, 다음 실행에서 재개)");
        }
      }
    }
  }
  const all = readJsonl(OUT);
  const byType = {};
  for (const r of all) byType[r.record_type] = (byType[r.record_type] || 0) + 1;
  client.log("DONE. total=" + all.length + " " + JSON.stringify(byType) + " req=" + client.requestCount);
})().catch((e) => { console.error("FATAL", e); process.exit(1); });
