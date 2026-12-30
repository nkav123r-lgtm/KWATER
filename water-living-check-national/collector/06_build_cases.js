// 06_build_cases.js — 국내 실증사례 JSON → 대시보드 데이터(app/data/cases.js) + SQLite(domestic_cases 테이블)
// 실행: node collector/06_build_cases.js
const fs = require("fs");
const path = require("path");
const ROOT = path.resolve(__dirname, "..");

function main() {
  const src = path.join(ROOT, "data", "refined", "domestic_cases.json");
  const raw = JSON.parse(fs.readFileSync(src, "utf8"));
  if (!raw || !Array.isArray(raw.cases) || raw.cases.length === 0) throw new Error("domestic_cases.json: cases 없음");

  // 필수 필드 검증
  const need = ["id", "title", "category", "role", "region", "period", "source", "observed", "investigation", "rule", "outcomeSegment"];
  raw.cases.forEach((c) => {
    need.forEach((k) => { if (c[k] === undefined || c[k] === null) throw new Error(c.id + ": 필수 필드 누락 " + k); });
    if (!c.source || !c.source.url || c.source.originalChecked !== true) throw new Error(c.id + ": 원본 확인 정보 누락");
    if (!Array.isArray(c.rule.if) || c.rule.if.length === 0 || !c.rule.then) throw new Error(c.id + ": rule 형식 오류");
    c.outcomeSegment = c.outcomeSegment;
  });
  // 규칙 개발 사례와 검증 후보가 겹치지 않는지 확인
  const devIds = new Set(raw.cases.map((c) => c.id));
  (raw.candidates || []).forEach((c) => { if (devIds.has(c.id)) throw new Error("개발 사례와 검증 후보 중복: " + c.id); });

  const out = {
    meta: Object.assign({}, raw.meta, { caseCount: raw.cases.length, candidateCount: (raw.candidates || []).length }),
    cases: raw.cases,
    candidates: raw.candidates || []
  };
  const jsPath = path.join(ROOT, "app", "data", "cases.js");
  fs.writeFileSync(jsPath, "window.WLC_CASES=" + JSON.stringify(out) + ";\n", "utf8");

  // SQLite 적재 (node:sqlite 내장, Node 22.5+)
  let dbNote = "skipped";
  try {
    const { DatabaseSync } = require("node:sqlite");
    const dbPath = path.join(ROOT, "db", "water_living_check.sqlite");
    if (fs.existsSync(dbPath)) {
      const db = new DatabaseSync(dbPath);
      db.exec("CREATE TABLE IF NOT EXISTS domestic_cases (id TEXT PRIMARY KEY, title TEXT, category TEXT, role TEXT, region TEXT, period TEXT, building_type TEXT, observed_json TEXT, investigation_json TEXT, rule_id TEXT, rule_if_json TEXT, rule_then TEXT, outcome_segment TEXT, source_org TEXT, source_doc TEXT, source_url TEXT, retrieved TEXT, original_checked INTEGER, corrections_json TEXT)");
      db.exec("DELETE FROM domestic_cases");
      const ins = db.prepare("INSERT INTO domestic_cases (id,title,category,role,region,period,building_type,observed_json,investigation_json,rule_id,rule_if_json,rule_then,outcome_segment,source_org,source_doc,source_url,retrieved,original_checked,corrections_json) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)");
      let n = 0;
      for (const c of raw.cases) {
        ins.run(c.id, c.title, c.category, c.role, c.region, c.period, c.buildingType || "", JSON.stringify(c.observed || []), JSON.stringify(c.investigation || []), c.rule.id, JSON.stringify(c.rule.if), c.rule.then, c.outcomeSegment, c.source.org || "", c.source.doc || "", c.source.url || "", c.source.retrieved || "", c.source.originalChecked ? 1 : 0, JSON.stringify(c.corrections || []));
        n++;
      }
      for (const c of raw.candidates || []) {
        ins.run(c.id, c.title, "검증 후보", c.role, c.region || "", c.period || "", "", JSON.stringify(c.observed || []), JSON.stringify(c.investigation || []), "", JSON.stringify([]), "", "", (c.source && c.source.doc) || "", (c.source && c.source.doc) || "", (c.source && c.source.url) || "", "2026-12-30", c.source && c.source.originalChecked ? 1 : 0, JSON.stringify([c.ruleLink || ""]));
        n++;
      }
      db.close();
      dbNote = "sqlite rows=" + n;
    }
  } catch (e) { dbNote = "sqlite skipped: " + e.message; }

  console.log("cases=" + raw.cases.length + " candidates=" + (raw.candidates || []).length + " -> " + path.relative(ROOT, jsPath) + " (" + fs.statSync(jsPath).size + " bytes), " + dbNote);
}
main();
