/*
 * STEP 2. K-apt 단지별 "우리단지 기본정보" 상세 수집 (병렬 워커 + 재개 지원)
 * - 입력: data/raw/kapt/kapt_list_raw.jsonl (STEP 1 결과, kaptCode 기준 중복 제거)
 * - 호출: POST /cmmn/selectKapt.do (K-apt 공개 화면이 단지 선택 시 사용하는 요청)
 * - 수집: 단지명, 단지분류, 법정동주소, 도로명주소, 분양형태, 관리방식, 난방방식, 복도유형,
 *         연면적, 사용승인일, 동수, 세대수, 주거전용면적, 관리사무소 연락처/FAX, K-apt 가입일,
 *         면적별 세대현황, 시공사/시행사
 * - 재개: data/raw/kapt/kapt_detail_raw.jsonl 에 이미 있는 kaptCode는 건너뜀
 * - 워커: DETAIL_WORKERS(기본 3)개의 독립 세션으로 나누어 요청. 세션은 약 35초마다 자동 재발급.
 */
const fs = require("fs");
const path = require("path");
const { KaptClient, sleep, readJsonl, appendJsonl } = require("./lib/kapt_client");
const { parseKaptDetail } = require("./lib/parse_kapt_detail");

const ROOT = path.resolve(__dirname, "..");
const RAW = path.join(ROOT, "data", "raw", "kapt");
const LIST = path.join(RAW, "kapt_list_raw.jsonl");
const OUT = path.join(RAW, "kapt_detail_raw.jsonl");
const ERR = path.join(RAW, "kapt_detail_errors.jsonl");
const LOG = path.join(RAW, "collect_detail.log");
const SEARCH_DATE = process.env.KAPT_SEARCH_DATE || "202612";
const WORKERS = +(process.env.DETAIL_WORKERS || 3);
const DELAY = +(process.env.DETAIL_DELAY_MS || 300);

function log(msg) {
  const line = "[" + new Date().toISOString() + "] " + msg;
  console.log(line);
  try { fs.appendFileSync(LOG, line + "\n"); } catch (e) {}
}

async function runWorker(workerId, todo) {
  const client = new KaptClient({ minDelay: DELAY });
  let ok = 0, fail = 0, i = 0;
  await client.init({ quiet: true });
  for (const t of todo) {
    i++;
    let done = false;
    for (let attempt = 1; attempt <= 5 && !done; attempt++) {
      try {
        const r = await client.kaptDetail({
          go_url: "/kaptinfo/openkaptinfo.do", bjd_code: t.bjdCode || "", kapt_code: t.kaptCode,
          search_date: SEARCH_DATE, kapt_usedate: t.kaptUsedate || "", kapt_name: "", kaptDuty: "ALL"
        });
        if (r.text.indexOf("caption>기본정보") < 0) { const e = new Error("DETAIL_PAGE_MISSING"); e.code = "SESSION"; throw e; }
        const parsed = parseKaptDetail(r.text, t.kaptCode);
        if (!parsed.kaptName) {
          appendJsonl(ERR, { kaptCode: t.kaptCode, reason: "EMPTY_PARSE", len: r.text.length, at: new Date().toISOString() });
          fail++;
        } else {
          parsed._collectedAt = new Date().toISOString();
          parsed._list = { kaptName: t.kaptName, bjdCode: t.bjdCode, bjdName: t.bjdName, x: t.x, y: t.y, kaptUsedate: t.kaptUsedate, occuFirstDate: t.occuFirstDate, addr: t.addr, _sido: t._sido, _sgg: t._sgg, _emd: t._emd };
          appendJsonl(OUT, parsed);
          ok++;
        }
        done = true;
      } catch (e) {
        if (e.code === "SESSION") { await sleep(1500); try { await client.init({ quiet: true }); } catch (e2) { await sleep(4000); } }
        else await sleep(800 * attempt);
        if (attempt === 5) { fail++; appendJsonl(ERR, { kaptCode: t.kaptCode, reason: String(e.message).slice(0, 200), at: new Date().toISOString() }); }
      }
    }
    if (i % 100 === 0) log("worker" + workerId + " " + i + "/" + todo.length + " ok=" + ok + " fail=" + fail + " req=" + client.requestCount);
  }
  log("worker" + workerId + " DONE ok=" + ok + " fail=" + fail + " req=" + client.requestCount);
  return { ok, fail };
}

(async () => {
  const list = readJsonl(LIST);
  const uniq = new Map();
  for (const r of list) if (r.kaptCode && !uniq.has(r.kaptCode)) uniq.set(r.kaptCode, r);
  const targets = [...uniq.values()];
  const done = new Set(readJsonl(OUT).map((r) => r.kaptCode));
  const todo = targets.filter((t) => !done.has(t.kaptCode));
  log("detail targets=" + targets.length + " done=" + done.size + " todo=" + todo.length + " workers=" + WORKERS + " delay=" + DELAY + "ms");
  if (!todo.length) { log("DONE (nothing to do)"); return; }
  const shards = [];
  for (let w = 0; w < WORKERS; w++) shards.push(todo.filter((_, i) => i % WORKERS === w));
  const res = await Promise.all(shards.map((sh, w) => runWorker(w, sh).catch((e) => { log("worker" + w + " FATAL " + e.message); return { ok: 0, fail: sh.length }; })));
  log("ALL DONE ok=" + res.reduce((s, r) => s + r.ok, 0) + " fail=" + res.reduce((s, r) => s + r.fail, 0));
})().catch((e) => { console.error("FATAL", e); process.exit(1); });
