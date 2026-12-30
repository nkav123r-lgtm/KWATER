/*
 * K-apt 공동주택관리정보시스템 공개 페이지 클라이언트 (인증키 불필요)
 * - 공개 웹페이지가 사용하는 내부 JSON 엔드포인트를 그대로 이용합니다.
 * - 세션(쿠키) + CSRF 토큰을 유지하고, 요청 간 최소 간격을 두어 서버 부하를 줄입니다.
 * - 과도한 호출 시 서버가 보안문자 페이지로 전환할 수 있으므로 captcha 감지 시 중단/재개합니다.
 */
const fs = require("fs");
const path = require("path");

const BASE = "https://www.k-apt.go.kr";
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

class KaptClient {
  constructor(opts = {}) {
    this.cookies = {};
    this.csrf = "";
    this.minDelay = opts.minDelay || 350;
    this.lastCall = 0;
    this.requestCount = 0;
    this.logFile = opts.logFile || null;
    this.sessionInitAt = 0;
    // K-apt 세션은 약 1분 내외로 만료되어(만료 시 JSON 대신 HTML 반환) 주기적으로 재발급합니다.
    this.autoRefreshMs = opts.autoRefreshMs || 35000;
  }
  log(msg) {
    const line = "[" + new Date().toISOString() + "] " + msg;
    console.log(line);
    if (this.logFile) fs.appendFileSync(this.logFile, line + "\n");
  }
  cookieHeader() {
    return Object.entries(this.cookies).map(([k, v]) => k + "=" + v).join("; ");
  }
  storeCookies(res) {
    const sc = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
    for (const c of sc) {
      const [kv] = c.split(";");
      const i = kv.indexOf("=");
      if (i > 0) this.cookies[kv.slice(0, i)] = kv.slice(i + 1);
    }
  }
  async raw(url, opts = {}) {
    // throttle
    const now = Date.now();
    const wait = Math.max(0, this.lastCall + this.minDelay - now);
    if (wait > 0) await sleep(wait);
    this.lastCall = Date.now();
    this.requestCount++;
    const headers = Object.assign({
      "User-Agent": UA,
      "Accept": "application/json, text/javascript, */*; q=0.01",
      "Accept-Language": "ko-KR,ko;q=0.9",
      "X-Requested-With": "XMLHttpRequest",
      "Referer": BASE + "/kaptinfo/openkaptinfo.do",
      "Cookie": this.cookieHeader()
    }, opts.headers || {});
    const res = await fetch(url, { method: opts.method || "GET", headers, body: opts.body, redirect: "follow" });
    this.storeCookies(res);
    const text = await res.text();
    return { status: res.status, text, url: res.url };
  }
  async init(opts = {}) {
    const res = await fetch(BASE + "/web/main/index.do", { headers: { "User-Agent": UA, "Accept-Language": "ko-KR,ko;q=0.9" } });
    this.storeCookies(res);
    const html = await res.text();
    let m = html.match(/name="_csrf"\s+value="([^"]+)"/);
    this.csrf = m ? m[1] : "";
    const body = new URLSearchParams({ go_url: "/kaptinfo/openkaptinfo.do", _csrf: this.csrf }).toString();
    const r2 = await this.raw(BASE + "/cmmn/knewMapView.do", {
      method: "POST", body,
      headers: { "Content-Type": "application/x-www-form-urlencoded", "Accept": "text/html,*/*", "Referer": BASE + "/web/main/index.do" }
    });
    const m2 = r2.text.match(/name="_csrf"\s+value="([^"]+)"/);
    if (m2) this.csrf = m2[1];
    this.sessionInitAt = Date.now();
    if (opts.quiet !== true) this.log("session init: csrf=" + (this.csrf ? "ok" : "missing") + " ctxLen=" + r2.text.length);
    return this.csrf;
  }
  async ensureFreshSession() {
    if (!this.csrf || Date.now() - this.sessionInitAt > this.autoRefreshMs) {
      await this.init({ quiet: true });
    }
  }
  isCaptcha(text) {
    return /chptcha_area|captcha/i.test(text) && !/resultList/.test(text);
  }
  async postJson(pathname, params) {
    await this.ensureFreshSession();
    const body = new URLSearchParams(Object.assign({ _csrf: this.csrf }, params)).toString();
    const r = await this.raw(BASE + pathname, {
      method: "POST", body,
      headers: { "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8" }
    });
    try { return JSON.parse(r.text); }
    catch (e) {
      const err = new Error("SESSION_EXPIRED_OR_HTML_RESPONSE: " + r.text.replace(/\s+/g, " ").slice(0, 120));
      err.code = "SESSION";
      throw err;
    }
  }
  async postHtml(pathname, params) {
    await this.ensureFreshSession();
    const body = new URLSearchParams(Object.assign({ _csrf: this.csrf }, params)).toString();
    const r = await this.raw(BASE + pathname, {
      method: "POST", body,
      headers: { "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8", "Accept": "text/html,*/*" }
    });
    if (this.isCaptcha(r.text)) {
      const err = new Error("CAPTCHA_REQUIRED");
      err.code = "SESSION";
      throw err;
    }
    return r;
  }
  bjdList(bjdCode, bjdGbn) { return this.postJson("/cmmn/bjd/getBjdList.do", { bjdCode, bjdGbn }); }
  kaptList(bjdCode, searchDate, kaptDuty = "ALL", kaptName = "") {
    return this.postJson("/kaptinfo/getKaptList.do", { bjdCode, searchDate, kaptDuty, kaptName });
  }
  kaptDetail(params) { return this.postHtml("/cmmn/selectKapt.do", params); }
}

function ensureDir(p) { fs.mkdirSync(p, { recursive: true }); }
function readJson(p, fallback) { try { return JSON.parse(fs.readFileSync(p, "utf8")); } catch (e) { return fallback; } }
function readJsonl(p) {
  if (!fs.existsSync(p)) return [];
  const out = [];
  for (const line of fs.readFileSync(p, "utf8").split(/\r?\n/)) {
    if (!line.trim()) continue;
    try { out.push(JSON.parse(line)); } catch (e) {}
  }
  return out;
}
function appendJsonl(p, obj) { fs.appendFileSync(p, JSON.stringify(obj) + "\n"); }

module.exports = { KaptClient, sleep, ensureDir, readJson, readJsonl, appendJsonl, BASE };
