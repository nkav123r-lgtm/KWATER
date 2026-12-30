#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
data.go.kr OpenAPI 수집 스크립트 (공공데이터포털 인증키 필요)

이 프로젝트에서 자동 수집에 성공한 것은 K-apt 공개 웹(인증키 불필요)뿐이며,
아래 서비스들은 모두 공공데이터포털 활용신청(인증키)이 있어야 동작합니다.
이 파일은 인증키를 받은 뒤 바로 사용할 수 있도록 "수집 구조"를 구현해 둔 것이며,
이 저장소를 만든 환경에서는 실행/검증하지 못했습니다(Python 미설치).

사용법
  1) pip install -r python/requirements.txt
  2) 환경변수 DATA_GO_KR_KEY 에 인증키 설정 (일반 인증키 Decoding 키)
  3) python python/collect_public_api.py --list
     python python/collect_public_api.py --service molit_apt_basis --limit 50
     python python/collect_public_api.py --service all --limit 100

수집 결과: data/raw/api/<service>.jsonl  (한 줄 = {"_page":..,"item":{...}})
재개:      data/raw/api/<service>.done   (by_kapt: 처리한 kaptCode, paged: 처리한 pageNo)

주의
  - SERVICES 의 endpoint/파라미터 이름은 data.go.kr 활용신청 화면의 문서 기준으로
    반드시 확인하세요(포털에서 서비스 버전이 올라가면 경로가 바뀝니다).
    verified=False 로 표시된 항목은 "문서 확인 필요"를 뜻합니다.
  - 승인 직후 호출 한도(개발계정: 보통 일 1,000회)가 있으므로 --limit 으로 조절하세요.
  - 개인정보(관리사무소 담당자 개인 연락처, 계약업체 담당자 등)는 저장하지 않습니다.
"""
from __future__ import annotations

import argparse
import json
import os
import sys
import time
import urllib.parse
import xml.etree.ElementTree as ET
from datetime import datetime, timezone
from pathlib import Path

try:
    import requests
except ImportError:  # pragma: no cover
    print("requests 가 없습니다.  pip install -r python/requirements.txt")
    sys.exit(1)

ROOT = Path(__file__).resolve().parent.parent
RAW_API = ROOT / "data" / "raw" / "api"
DB_FILE = ROOT / "db" / "water_living_check.sqlite"
RAW_API.mkdir(parents=True, exist_ok=True)

# ---------------------------------------------------------------------------
# 서비스 정의
#   mode = "paged"    : pageNo/numOfRows 로 전체 목록을 페이지 순회
#   mode = "by_kapt"  : DB의 apartments.kapt_code 를 하나씩 넣어 단지별 호출
#   mode = "by_code"  : codes 목록(지역 시군구 코드 등)을 하나씩 넣어 호출
# ---------------------------------------------------------------------------
SERVICES = {
    "molit_apt_basis": {
        "label": "국토교통부 공동주택 기본정보 (급수방식·건물구조·최고층 등)",
        "endpoint": "https://apis.data.go.kr/1613000/AptBasisInfoServiceV4/getAphusBassInfoV4",
        "verified": False,
        "mode": "by_kapt",
        "params": {"kaptCode": "{kaptCode}"},
        "item_path": ["response", "body", "items", "item"],
        "target_table": "water_facilities / apartments 확장",
        "doc": "data.go.kr 검색: 국토교통부_공동주택 기본 정보 제공 서비스",
    },
    "kwater_freeze_api": {
        "label": "K-water 상수도 동파·단수 관련 OpenAPI (파일데이터 15118069/15117811의 API 버전이 있는 경우)",
        "endpoint": "",  # 활용신청 후 문서의 End Point 를 채워 넣으세요
        "verified": False,
        "mode": "paged",
        "params": {"pageNo": "{pageNo}", "numOfRows": "{numOfRows}"},
        "item_path": ["response", "body", "items", "item"],
        "total_path": ["response", "body", "totalCount"],
        "target_table": "regional_outages / regional_freezing",
        "doc": "data.go.kr 15118069(파일), 15117811(파일). API 제공 여부는 포털에서 확인 필요",
    },
    "kwater_quality": {
        "label": "K-water 상수도 법정수질 정보 (정수장/급수과정/수도꼭지)",
        "endpoint": "https://apis.data.go.kr/1480523/WaterQualityService/getWaterQualityList",
        "verified": False,
        "mode": "paged",
        "params": {"pageNo": "{pageNo}", "numOfRows": "{numOfRows}"},
        "item_path": ["response", "body", "items", "item"],
        "total_path": ["response", "body", "totalCount"],
        "target_table": "water_quality (검사지점 단위 — 단지/세대 수질 아님)",
        "doc": "data.go.kr 검색: K-water 수돗물 수질검사 결과 / 15090339·15093986·15093931",
    },
    "bldrgst_apt": {
        "label": "국토교통부 건축HUB 공동주택 기본정보 (표제부)",
        "endpoint": "https://apis.data.go.kr/1613000/BldRgstHubService/getBrTitleInfo",
        "verified": False,
        "mode": "paged",
        "params": {"sigunguCd": "{sigunguCd}", "pageNo": "{pageNo}", "numOfRows": "{numOfRows}"},
        "item_path": ["response", "body", "items", "item"],
        "total_path": ["response", "body", "totalCount"],
        "target_table": "apartments 확장(층수·건물구조 보강)",
        "doc": "data.go.kr 15134735 건축HUB 공동주택 기본 정보. 시군구코드 5자리 순회 필요",
    },
    "kma_vilage_fcst": {
        "label": "기상청 단기예보 (시군구 격자 기준 최저기온 → 동파 위험 참고)",
        "endpoint": "https://apis.data.go.kr/1360000/VilageFcstInfoService_2.0/getVilageFcst",
        "verified": False,
        "mode": "by_code",
        "params": {"base_date": "{baseDate}", "base_time": "{baseTime}", "nx": "{code0}", "ny": "{code1}", "pageNo": 1, "numOfRows": 1000},
        "item_path": ["response", "body", "items", "item"],
        "target_table": "weather (지역 격자 단위 — 단지 단위 아님)",
        "doc": "data.go.kr 15084084 단기예보 조회서비스. 격자 nx/ny 는 기상청 격자 변환표 사용",
    },
    "kosis": {
        "label": "KOSIS 국가통계포털 (시군구 인구·가구·주택)",
        "endpoint": "https://kosis.kr/openapi/Param/statisticsParameterData.do",
        "verified": False,
        "mode": "paged",
        "params": {"method": "getList", "format": "json", "jsonVD": "07", "pageNo": "{pageNo}", "numOfRows": "{numOfRows}"},
        "item_path": [],
        "target_table": "지역 통계 보강(현재 DB 테이블 없음)",
        "doc": "kosis.kr/openapi — orgId/tblId/itmId/objL1 등 통계표별 파라미터 필요",
    },
}


def load_key() -> str:
    key = os.environ.get("DATA_GO_KR_KEY", "").strip()
    if not key:
        print("환경변수 DATA_GO_KR_KEY 가 비어 있습니다. data.go.kr 에서 발급받은 인증키를 설정하세요.")
        print("  PowerShell:  $env:DATA_GO_KR_KEY = '발급키'")
        sys.exit(2)
    return key


def dig(obj, path, default=None):
    cur = obj
    for p in path:
        if isinstance(cur, dict) and p in cur:
            cur = cur[p]
        else:
            return default
    return cur


def parse_items(resp) -> tuple[list, int | None]:
    """JSON/XML 응답에서 item 목록과 totalCount 추출"""
    ct = (resp.headers.get("Content-Type") or "").lower()
    text = resp.text.strip()
    if "json" in ct or text.startswith("{"):
        data = resp.json()
        items = dig(data, ["response", "body", "items"], None)
        if isinstance(items, dict):
            items = items.get("item", [])
        if isinstance(items, dict):
            items = [items]
        total = dig(data, ["response", "body", "totalCount"], None)
        # KOSIS 처럼 최상위 배열인 경우
        if isinstance(data, list):
            return data, len(data)
        return (items or []), (int(total) if total not in (None, "") else None)
    root = ET.fromstring(text)
    out = []
    for it in root.iter("item"):
        row = {c.tag: (c.text or "").strip() for c in it}
        if row:
            out.append(row)
    total_el = root.find(".//totalCount")
    total = int(total_el.text) if total_el is not None and total_el.text and total_el.text.isdigit() else None
    return out, total


def call_api(session, endpoint, key, params, retries=4, timeout=30):
    p = dict(params)
    p["serviceKey"] = urllib.parse.unquote(key) if "%" in key else key
    last = None
    for attempt in range(retries):
        try:
            r = session.get(endpoint, params=p, timeout=timeout)
            if r.status_code == 200:
                if "SERVICE_KEY_IS_NOT_REGISTERED" in r.text or "INVALID_REQUEST_PARAMETER_ERROR" in r.text:
                    raise RuntimeError("인증키/파라미터 오류: " + r.text[:200])
                return r
            last = f"HTTP {r.status_code}"
        except Exception as e:  # noqa: BLE001
            last = str(e)
        time.sleep(min(30, 2 ** attempt))
    raise RuntimeError(f"호출 실패({last})")


def load_done(path: Path) -> set:
    if path.exists():
        return set(x.strip() for x in path.read_text("utf-8").splitlines() if x.strip())
    return set()


def append_done(path: Path, mark: str):
    with path.open("a", encoding="utf-8") as f:
        f.write(mark + "\n")


def kapt_codes(limit: int | None):
    if not DB_FILE.exists():
        print("DB 없음:", DB_FILE, "→ collector/05_build_dataset.js 를 먼저 실행하세요.")
        return []
    import sqlite3
    con = sqlite3.connect(str(DB_FILE))
    rows = [r[0] for r in con.execute("SELECT kapt_code FROM apartments ORDER BY kapt_code")]
    con.close()
    return rows[:limit] if limit else rows


def run_service(name: str, args):
    svc = SERVICES[name]
    if not svc.get("endpoint"):
        print(f"[{name}] endpoint 가 비어 있습니다. data.go.kr 활용신청 후 python/collect_public_api.py 의 endpoint 를 채우세요.")
        return
    key = load_key()
    out_file = RAW_API / f"{name}.jsonl"
    done_file = RAW_API / f"{name}.done"
    done = load_done(done_file)
    session = requests.Session()
    session.headers["User-Agent"] = "WaterLivingCheck-Collector/1.0 (public data study)"
    n_new = 0
    delay = float(os.environ.get("API_DELAY_MS", "150")) / 1000.0

    with out_file.open("a", encoding="utf-8") as out:
        if svc["mode"] == "paged":
            page = 1
            while True:
                if str(page) in done:
                    page += 1
                    continue
                params = {k: (v.format(pageNo=page, numOfRows=args.rows) if isinstance(v, str) else v) for k, v in svc["params"].items()}
                r = call_api(session, svc["endpoint"], key, params)
                items, total = parse_items(r)
                for it in items:
                    out.write(json.dumps({"page": page, "item": it}, ensure_ascii=False) + "\n")
                out.flush()
                n_new += len(items)
                append_done(done_file, str(page))
                print(f"  page {page} items={len(items)} total={total} new_total={n_new}")
                if args.max_pages and page >= args.max_pages:
                    break
                if not items or (total is not None and page * args.rows >= total):
                    break
                page += 1
                time.sleep(delay)
        elif svc["mode"] == "by_kapt":
            codes = kapt_codes(args.limit)
            for code in codes:
                if code in done:
                    continue
                params = {}
                for k, v in svc["params"].items():
                    params[k] = v.format(kaptCode=code) if isinstance(v, str) else v
                params.setdefault("_type", "json")
                try:
                    r = call_api(session, svc["endpoint"], key, params)
                    items, _ = parse_items(r)
                except Exception as e:  # noqa: BLE001
                    print(f"  {code} 실패: {e}")
                    continue
                for it in items:
                    if isinstance(it, dict) and "kaptCode" not in it:
                        it = dict(it, kaptCode=code)
                    out.write(json.dumps({"key": code, "item": it}, ensure_ascii=False) + "\n")
                out.flush()
                append_done(done_file, code)
                n_new += len(items)
                if n_new and n_new % 500 == 0:
                    print(f"  {code} 누적 {n_new}건")
                time.sleep(delay)
        elif svc["mode"] == "by_code":
            print(f"[{name}] by_code 모드는 codes 목록(기상청 격자 nx,ny 등)을 프로젝트에 맞게 채워서 사용하세요.")
            return
    print(f"[{name}] 완료: 신규 {n_new}건 → {out_file.relative_to(ROOT)}  ({datetime.now(timezone.utc).isoformat(timespec='seconds')})")


def main():
    ap = argparse.ArgumentParser(description="data.go.kr OpenAPI 수집 (인증키 필요)")
    ap.add_argument("--list", action="store_true", help="정의된 서비스 목록 출력")
    ap.add_argument("--service", default="", help="서비스 키 또는 all")
    ap.add_argument("--limit", type=int, default=100, help="by_kapt: 처리할 단지 수 상한")
    ap.add_argument("--rows", type=int, default=100, help="paged: 페이지당 행 수")
    ap.add_argument("--max-pages", type=int, default=5, help="paged: 이번 실행에서 최대 페이지 수")
    args = ap.parse_args()
    if args.list or not args.service:
        print("data.go.kr OpenAPI 서비스 정의 (모두 인증키 필요):")
        for k, v in SERVICES.items():
            mark = "endpoint확인됨" if v.get("verified") else "문서확인필요"
            print(f"  - {k:20s} {mark} | {v['label']} | 대상: {v['target_table']}")
        print("사용: python python/collect_public_api.py --service <키|all> [--limit 100] [--max-pages 5]")
        return
    names = list(SERVICES) if args.service == "all" else [args.service]
    for n in names:
        if n not in SERVICES:
            print("알 수 없는 서비스:", n)
            continue
        print(f"== {n}: {SERVICES[n]['label']}")
        run_service(n, args)


if __name__ == "__main__":
    main()
