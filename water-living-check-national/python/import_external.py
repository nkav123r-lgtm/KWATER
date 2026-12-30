#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
외부에서 받은 CSV / XLSX / JSON 파일을 통합 DB(SQLite) 테이블에 적재하는 도구.

인증이 필요한 공공데이터(예: K-water 단수·동파 파일 15118069, 동파분석 15117811)를
data.go.kr 에서 직접 내려받은 뒤, 이 스크립트로 DB에 넣으면 됩니다.
(이 파일은 Python 이 없는 환경에서 작성되어 실행 검증은 하지 못했습니다.)

예시)
  # 1) 어떤 테이블/컬럼이 있는지 확인
  python python/import_external.py --schema

  # 2) 컬럼 이름이 DB와 다르면 --map 으로 연결 (원본컬럼=DB컬럼)
  python python/import_external.py --table regional_freezing --file incoming/freezing_2023_2025.csv \
      --map "시도=sido,연도=year,동파계량기수=frozen_meters,동파급수관수=frozen_pipes" \
      --set "source=K-water 15117811 (2023-2025)" --set "status=확보" --replace

  # 3) 컬럼 이름이 같으면 --map 생략 가능
  python python/import_external.py --table weather --file incoming/weather.xlsx --sheet Sheet1

동작
  - CSV: utf-8-sig → cp949 순서로 시도
  - XLSX: openpyxl (첫 행 = 헤더)
  - JSON: [ {...}, ... ] 또는 {"items": [...]} / {"data": [...]}
  - --replace: 같은 source 값을 가진 기존 행을 지우고 새로 넣음(재수집 시 중복 방지)
  - 테이블에 없는 컬럼은 무시하고 경고
"""
from __future__ import annotations

import argparse
import csv
import json
import sqlite3
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DB_FILE = ROOT / "db" / "water_living_check.sqlite"


def read_rows(path: Path, sheet: str | None):
    ext = path.suffix.lower()
    if ext == ".csv":
        for enc in ("utf-8-sig", "cp949", "utf-8"):
            try:
                with path.open("r", encoding=enc, newline="") as f:
                    return [dict(r) for r in csv.DictReader(f)]
            except UnicodeDecodeError:
                continue
        raise RuntimeError("CSV 인코딩을 읽지 못했습니다(utf-8-sig/cp949 시도).")
    if ext in (".xlsx", ".xlsm"):
        try:
            from openpyxl import load_workbook
        except ImportError:
            raise RuntimeError("openpyxl 이 필요합니다: pip install -r python/requirements.txt")
        wb = load_workbook(path, read_only=True, data_only=True)
        ws = wb[sheet] if sheet else wb[wb.sheetnames[0]]
        it = ws.iter_rows(values_only=True)
        header = [str(h).strip() if h is not None else "" for h in next(it)]
        out = []
        for row in it:
            if all(v is None for v in row):
                continue
            out.append({header[i]: row[i] for i in range(len(header)) if header[i]})
        return out
    if ext == ".json":
        data = json.loads(path.read_text("utf-8"))
        if isinstance(data, dict):
            for k in ("items", "data", "rows", "results"):
                if isinstance(data.get(k), list):
                    data = data[k]
                    break
        if not isinstance(data, list):
            raise RuntimeError("JSON 은 객체 배열이어야 합니다.")
        return data
    raise RuntimeError("지원하지 않는 확장자: " + ext)


def table_columns(con, table):
    return [r[1] for r in con.execute(f"PRAGMA table_info({table})")]


def main():
    ap = argparse.ArgumentParser(description="CSV/XLSX/JSON → SQLite 적재")
    ap.add_argument("--schema", action="store_true", help="테이블·컬럼 목록 출력")
    ap.add_argument("--table", default="")
    ap.add_argument("--file", default="")
    ap.add_argument("--sheet", default=None)
    ap.add_argument("--map", default="", help="원본컬럼=DB컬럼,원본컬럼=DB컬럼")
    ap.add_argument("--set", action="append", default=[], help="모든 행에 고정할 값: 컬럼=값 (반복 가능)")
    ap.add_argument("--replace", action="store_true", help="같은 source 값의 기존 행 삭제 후 적재")
    args = ap.parse_args()

    if not DB_FILE.exists():
        print("DB 없음:", DB_FILE)
        sys.exit(1)
    con = sqlite3.connect(str(DB_FILE))
    if args.schema or not args.table:
        for (name, sql) in con.execute("SELECT name, sql FROM sqlite_master WHERE type IN ('table','view') AND name NOT LIKE 'sqlite_%' ORDER BY name"):
            cols = table_columns(con, name)
            print(f"- {name}: {', '.join(cols)}")
        return

    cols = table_columns(con, args.table)
    if not cols:
        print("테이블이 없습니다:", args.table)
        sys.exit(1)
    mapping = {}
    for pair in [p.strip() for p in args.map.split(",") if p.strip()]:
        a, b = pair.split("=", 1)
        mapping[a.strip()] = b.strip()
    fixed = {}
    for kv in args.set:
        k, v = kv.split("=", 1)
        fixed[k.strip()] = v.strip()

    rows = read_rows(Path(args.file), args.sheet)
    if not rows:
        print("행이 없습니다.")
        return
    keys = [k for k in rows[0].keys()]
    renamed = [mapping.get(k, k) for k in keys]
    target = [c for c in renamed if c in cols]
    ignored = [c for c in renamed if c not in cols]
    if ignored:
        print("DB에 없어 무시한 컬럼:", ignored)
    if not target:
        print("적재할 컬럼이 없습니다. --map 으로 원본 컬럼을 DB 컬럼에 연결하세요.")
        print("DB 컬럼:", cols)
        return

    if args.replace and "source" in fixed and "source" in cols:
        cur = con.execute(f"DELETE FROM {args.table} WHERE source = ?", (fixed["source"],))
        print(f"기존 행 삭제(source={fixed['source']}): {cur.rowcount}")
    if args.replace and "source" not in fixed and "source" in cols:
        print("경고: --replace 를 쓰려면 --set \"source=...\" 로 출처 값을 지정하세요. 전체 삭제는 하지 않았습니다.")

    ins_cols = target + [k for k in fixed if k in cols and k not in target]
    sql = f"INSERT INTO {args.table} ({','.join(ins_cols)}) VALUES ({','.join(['?'] * len(ins_cols))})"
    n = 0
    for r in rows:
        vals = []
        for k in keys:
            c = mapping.get(k, k)
            if c in target:
                v = r.get(k)
                vals.append(v if v not in ("", None) else None)
        for k in ins_cols[len(target):]:
            vals.append(fixed[k])
        con.execute(sql, vals)
        n += 1
    con.commit()
    print(f"{args.table} 에 {n}행 적재 완료 → {DB_FILE}")
    print("다음 단계: node collector/05_build_dataset.js 를 재실행하면 대시보드 데이터가 갱신됩니다.")
    print("(단, 대시보드의 확보율 화면은 regional_outages/regional_freezing/weather 를 아직 읽지 않습니다. docs/README 참고)")


if __name__ == "__main__":
    main()
