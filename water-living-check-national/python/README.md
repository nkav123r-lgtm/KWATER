# Python 수집·정제 코드 (인증키 필요 데이터용)

> **중요**: 이 폴더의 스크립트는 Python 이 설치되지 않은 환경에서 작성되어 **실행 검증을 하지 못했습니다.**
> 메인 수집 파이프라인(Node.js, `collector/`)은 실제로 실행해 전국 데이터를 확보했고, 이 Python 코드는
> 공공데이터포털 **인증키를 받은 뒤** OpenAPI·파일데이터를 받아 통합 DB에 넣기 위한 구조입니다.

## 파일

| 파일 | 역할 |
|---|---|
| `collect_public_api.py` | data.go.kr OpenAPI 수집(인증키 `DATA_GO_KR_KEY`). 페이지/단지코드 단위 순회, 재시도, 재개(`*.done`), JSON/XML 파싱 |
| `import_external.py` | 내려받은 CSV / XLSX / JSON 파일을 SQLite 테이블에 적재 (`--map`, `--set`, `--replace`) |
| `requirements.txt` | `requests`, `openpyxl` |

## 설치·실행

```powershell
cd water-living-check-national
pip install -r python/requirements.txt
$env:DATA_GO_KR_KEY = "공공데이터포털 일반 인증키(Decoding)"

python python/collect_public_api.py --list
python python/collect_public_api.py --service molit_apt_basis --limit 50
python python/collect_public_api.py --service all --limit 100 --max-pages 5

python python/import_external.py --schema
python python/import_external.py --table regional_freezing --file incoming/freezing.csv `
    --map "시도=sido,연도=year,동파계량기수=frozen_meters,동파급수관수=frozen_pipes" `
    --set "source=K-water 15117811" --set "status=확보" --replace

node collector/05_build_dataset.js
```

## 수집 결과 위치

- `data/raw/api/<service>.jsonl` — 한 줄 `{"page": n, "item": {...}}` 또는 `{"key": "A...", "item": {...}}`
- `data/raw/api/<service>.done` — 처리한 페이지/단지코드 (재개용)

## 반드시 확인할 것

1. `collect_public_api.py` 의 `SERVICES[*].endpoint` 와 파라미터 이름은 **공공데이터포털 활용신청 문서 기준으로 확인**해야 합니다(`verified: False`).
   포털에서 서비스 버전이 올라가면 경로가 바뀝니다(예: `AptBasisInfoServiceV4`).
2. `kwater_freeze_api` 는 `endpoint` 가 비어 있습니다. 15118069 / 15117811 은 **파일데이터**이므로
   로그인 후 내려받아 `import_external.py` 로 적재하는 경로를 권장합니다.
3. 현재 대시보드의 확보율 화면(`coverage`)은 `regional_outages`, `regional_freezing`, `weather` 를 아직 읽지 않습니다.
   적재 후 `collector/05_build_dataset.js` 의 `coverage`/`covRows` 계산을 확장하면 화면에 반영됩니다.
4. 개인정보(담당자 이름·휴대폰 등)는 수집·저장하지 않도록 컬럼을 고르세요.
