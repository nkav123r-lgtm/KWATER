/*
 * STEP 1. 전국 법정동 트리(시도 → 시군구 → 읍면동) 및 읍면동별 공동주택 단지 목록 수집
 * - 출처: K-apt 공동주택관리정보시스템 공개 조회 화면 (인증키 불필요)
 * - 결과: data/raw/kapt/bjd_tree.json, data/raw/kapt/kapt_list_raw.jsonl
 * - 재개: data/raw/kapt/bjd_done.txt 에 완료된 법정동코드를 기록 → 중단 지점부터 재개
 */
const path = require("path");
const fs = require("fs");
const { KaptClient, sleep, ensureDir, readJson, readJsonl, appendJsonl } = require("./lib/kapt_client");

const ROOT = path.resolve(__dirname, "..");
const RAW = path.join(ROOT, "data", "raw", "kapt");
ensureDir(RAW);
const TREE_FILE = path.join(RAW, "bjd_tree.json");
const LIST_FILE = path.join(RAW, "kapt_list_raw.jsonl");
const DONE_FILE = path.join(RAW, "bjd_done.txt");
const LOG_FILE = path.join(RAW, "collect_list.log");
const SEARCH_DATE = process.env.KAPT_SEARCH_DATE || "202612";

const client = new KaptClient({ minDelay: +(process.env.KAPT_DELAY_MS || 350), logFile: LOG_FILE });

function loadDone() {
  const s = new Set();
  if (fs.existsSync(DONE_FILE)) {
    for (const l of fs.readFileSync(DONE_FILE, "utf8").split(/\r?\n/)) { const t = l.trim(); if (t) s.add(t); }
  }
  return s;
}
function markDone(code) { fs.appendFileSync(DONE_FILE, code + "\n"); }

async function withRetry(fn, label, tries = 4) {
  let lastErr;
  for (let t = 1; t <= tries; t++) {
    try { return await fn(); }
    catch (e) {
      lastErr = e;
      client.log("ERR " + label + " try " + t + " : " + String(e.message).slice(0, 160));
      if (e.code === "SESSION") {
        client.log("세션 만료/보안문자 응답 → 세션 재발급 후 재시도");
        await sleep(2000);
        try { await client.init({ quiet: true }); } catch (e2) { await sleep(5000); }
      } else {
        await sleep(1500 * t);
      }
    }
  }
  throw lastErr;
}

async function buildTree() {
  const prev = readJson(TREE_FILE, { builtAt: null, sido: [] });
  if (prev.sido && prev.sido.length && prev.complete) return prev;
  const tree = { builtAt: null, complete: false, sido: [] };
  await client.init();
  const sidoRes = await withRetry(() => client.bjdList("", "SIDO"), "SIDO");
  const sidos = (sidoRes.resultList || []).map((s) => ({ code: s.code, name: s.codeValue, sgg: [] }));
  for (const s of sidos) {
    const sggRes = await withRetry(() => client.bjdList(s.code, "SGG"), "SGG " + s.code);
    s.sgg = (sggRes.resultList || []).map((g) => ({ code: g.code, name: g.codeValue, full: s.code + g.code, emd: [] }));
    client.log("SIDO " + s.code + " " + s.name + " → SGG " + s.sgg.length);
    for (const g of s.sgg) {
      const emdRes = await withRetry(() => client.bjdList(g.full, "EMD"), "EMD " + g.full);
      g.emd = (emdRes.resultList || []).map((e) => ({ code: e.code, name: e.codeValue, full: g.full + e.code }));
    }
    tree.builtAt = tree.builtAt || new Date().toISOString();
    fs.writeFileSync(TREE_FILE, JSON.stringify(tree, null, 1), "utf8");
  }
  tree.builtAt = new Date().toISOString();
  tree.sido = sidos;
  tree.complete = true;
  fs.writeFileSync(TREE_FILE, JSON.stringify(tree, null, 1), "utf8");
  return tree;
}

(async () => {
  const tree = await buildTree();
  if (!client.csrf) await client.init();
  const emds = [];
  const seenBjd = new Set();
  for (const s of tree.sido) for (const g of s.sgg) for (const e of g.emd) {
    // K-apt 법정동 목록에는 읍면동 하위 "리"가 같은 코드로 반복 포함됨 → 읍면동 단위(공백 없는 이름)만, 코드 기준 중복 제거
    if (e.name.trim().indexOf(" ") >= 0) continue;
    if (seenBjd.has(e.full)) continue;
    seenBjd.add(e.full);
    emds.push({ sido: s.name, sidoCode: s.code, sgg: g.name, sggCode: g.full, emd: e.name.trim(), bjdCode: e.full });
  }
  client.log("총 읍면동 " + emds.length + "개 수집 시작 (date=" + SEARCH_DATE + ", delay=" + client.minDelay + "ms)");

  const done = loadDone();
  let added = 0, okCount = 0, failCount = 0, i = 0;
  for (const e of emds) {
    i++;
    if (done.has(e.bjdCode)) continue;
    try {
      const res = await withRetry(() => client.kaptList(e.bjdCode, SEARCH_DATE), "KAPT " + e.bjdCode);
      const list = res.resultList || [];
      for (const k of list) {
        appendJsonl(LIST_FILE, Object.assign({ _bjd: e.bjdCode, _sido: e.sido, _sgg: e.sgg, _emd: e.emd, _collectedAt: new Date().toISOString() }, k));
        added++;
      }
      markDone(e.bjdCode);
      okCount++;
    } catch (err) {
      failCount++;
      client.log("FAIL bjd=" + e.bjdCode + " " + e.emd + " : " + err.message);
      // 실패한 법정동은 done에 기록하지 않아 다음 실행에서 재시도
    }
    if (i % 100 === 0) client.log("progress " + i + "/" + emds.length + " ok=" + okCount + " fail=" + failCount + " rows=" + added + " req=" + client.requestCount);
  }
  const all = readJsonl(LIST_FILE);
  const uniq = new Map();
  for (const r of all) if (r.kaptCode) uniq.set(r.kaptCode, r);
  client.log("DONE. rows=" + all.length + " uniqueKapt=" + uniq.size + " okBjd=" + okCount + " failBjd=" + failCount + " req=" + client.requestCount);
})().catch((e) => { console.error("FATAL", e); process.exit(1); });
