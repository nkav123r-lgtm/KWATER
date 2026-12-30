# Water Living Check — 전국 아파트 물관리 공개데이터 대시보드

K-apt(공동주택관리정보시스템) 공개 자료와 K-water 정수장 수질 자료를 **실제로 수집·정제**해 만든 전국 아파트 물관리 정보 대시보드입니다.
가상 단지·임의 수치는 없습니다. 자료가 없는 항목은 **"미확인 / 미확보"**로 표시합니다.

| 요약 (2026-12-30 기준) | 값 |
|---|---|
| 수집 단지 (K-apt `kaptCode` 중복 제거) | **22,671개** (시도 16 / 시군구 코드 255) |
| 단지 상세 확보 | 22,670 (99.9%) |
| 좌표(WGS84) / 주소 / 사용승인일 / 세대수 | 99.2% / 100% / 100% / 99.7% (세대수 합 12,664,479세대) |
| 급수방식 | 0% (K-apt 미제공 → 인증키 필요) |
| 수도시설 공개 기록(계약·입찰 키워드) | **105,849건** · 연결 단지 16,296개 (71.8%) · 미매칭 5,013건 |
| 정수장 수질 | K-water 정수장 39곳 · 2025년 · 8개 시도 (단지 수질 아님) |
| 지역 단수·동파 | 미확보 (인증/로그인 필요) |

> 자세한 수치·한계는 [`docs/데이터_확보율_품질_보고서.md`](docs/데이터_확보율_품질_보고서.md), 출처·기준연도는 [`docs/데이터_출처_목록.md`](docs/데이터_출처_목록.md)를 보세요.

---

## 1. 바로 실행하기 (인터넷 연결 불필요)

### 방법 A — 파일을 그냥 연다 (가장 간단)
`app/index.html` 을 더블클릭해 브라우저로 엽니다. 데이터는 `app/data/*.js` 로 함께 들어 있어 **오프라인에서도 그대로 동작**합니다.

### 방법 B — 로컬 서버 + 검색 API (선택)
```powershell
cd water-living-check-national
node app/server.js            # Node 22.5 이상 (node:sqlite 내장). 기본 포트 8080
# 브라우저에서 http://localhost:8080
```
- `GET /api/search?q=래미안&sido=서울특별시&limit=20&offset=0` — SQLite FTS5 접두 검색
- `GET /api/apartment/<kaptCode>` — 단지 상세 + 유지관리 기록
- `GET /api/coverage` — 확보율 JSON
- `PORT` 환경변수로 포트 변경 가능.

### 대시보드 사용법
- 상단 탭(또는 키보드 `1`~`6`)으로 **① 단지탐색(검색·지도) ② 지역분석 ③ 단지비교 ④ 정책지원 ⑤ 출처·확보율 ⑥ AI 추론·3D** 이동.
- **단지탐색**: 검색어(단지명·지역명·주소) + 시도/시군구/연식/분양형태 필터. 지도는 마우스 휠·`＋/－` 버튼 확대, 드래그 이동, 숫자 원(클러스터) 클릭 시 지도는 그대로 둔 채 왼쪽 목록을 그 구역 단지로만 필터(다시 클릭·`해제 ✕` 버튼·필터 변경 시 해제). 레이어 4종(단지 수 / 세대수 / 공개기록 보유 / 정수장 탁도(시도)).
- 단지 카드 클릭 → 오른쪽/아래 상세 패널(기본정보, 주소, 공개 기록, 지역 참고, **입주 전 맞춤 확인사항 체크리스트**).
- ♥ 관심단지, `비교함 담기`(최대 3개) → **단지비교**에서 항목별 비교·인쇄(PDF 저장).
- **정책지원**: 예산·단지당 비용 슬라이더로 점검 가능 단지 수 시뮬레이션(가정 기반 계산임을 화면에 명시) + 규칙 기반 우선 점검 후보.
- **출처·확보율**: 단지 수, 상세·주소·좌표·급수방식 확보율, 공개기록 보유 단지, 미매칭 수, 시도별 현황, 정수장 수질, 출처 목록·미확보 목록.
- **AI 추론·3D**(키보드 `6`): **단지를 선택하고 우리 집 층수만 고르면 → 물이 잘 나오는지(상대)** 를 바로 보여줍니다(관측 조건 입력 불필요).
  - **① 물 나오는 모습 3D**: 각 층 수도꼭지로 물이 나오는 모습(물줄기 굵기·물방울 = √(H층/H1층) 상대 세기, 가상 시각화) + "내 단지 · 우리 집 층 물 나오는지 확인" 카드(결과 배지·상대 세기 %·적용한 가상 조건·거칠기 ε, 연식 반영(가상) 토글). 최고층·급수방식·관경·동시사용·펌프 등은 `고급: 가상 조건 직접 바꾸기`로 접어 둠.
  - **② 수압 추론 도식(2D·선택)**: 국내 조사사례 CASE01~06의 IF/THEN 규칙(R1~R6)으로 원인 후보 추론. 관측 조건 입력은 **선택 항목**이며 미확인은 자동 "판단 보류".
  - **③ 샤워기 물줄기 체험**, **④ 수질 경로(7구간) 3D**, **⑤ 단지 비교 3D**(최대 3개 단지 나란히 — 물줄기(가상) + 시도 정수장 평균 수질(공식) + K-apt 공개 기록), **⑥ 사례·검증** 대시보드.
  - 급수방식·최고층은 공개 DB에 없으므로 **보라색 "가상 설정"** 이 기본이고, 공급압력을 "실측 입력"한 경우에만 절대 수압을 표시합니다. 단지별 수질 측정값은 **미확보**이며 수질 비교는 시도 정수장 평균만 가능합니다. 독립 검증은 수행하지 않아 검증 지표는 **"미산출"** 입니다.
- 딥링크: `index.html?q=래미안`, `index.html?layer=wq`, `index.html#region`, `index.html#apt/A13593908`, `index.html#compare/A10027446,A10020645,A10025094`, `index.html#sim3d/A36784101` (`#sim3d/<kaptCode>/<탭>` — 탭 `build|infer|shower|quality|compare|case`, 뒤에 옵션 `/preset`(울산 프리셋 가상) `/dry`(직결 15층 공급 불가) `/zoom`(선택 층 확대) `/with=코드,코드`(compare에서 함께 비교할 단지) 예: `#sim3d/A36784101/build/preset/zoom`, `#sim3d/A46377908/compare/with=A36784101,A50013011`)
- **미리보기 런처**: `app/demo_water_3d.html` — 수정한 화면(① 물 나오는 모습 3D + 물 잘 나오는지 확인, ② 2D 추론 도식, ⑤ 단지 비교 3D 등)으로 바로 이동하는 링크 모음(안내용)
- `발표 모드`(전체 화면), 인쇄용 CSS 포함.

---

## 2. 폴더 구조

```
water-living-check-national/
├─ app/
│  ├─ index.html            대시보드 (단일 HTML + app/data/*.js, 6탭)
│  ├─ sim3d.js              AI 추론 규칙 엔진(R1~R6) + Three.js 3D 뷰 4개(build·shower·quality·compare) + 2D 추론 도식
│  ├─ vendor/three.min.js   Three.js r149 UMD (오프라인용, 전역 THREE)
│  ├─ server.js             (선택) 로컬 정적 서버 + SQLite 검색 API
│  └─ data/                 대시보드용 데이터 (file:// 실행용 전역 변수)
│     ├─ apartments.js  history.js  water_quality.js  meta.js  map_kr.js
│     └─ cases.js           국내 사례 DB(CASE01~06 + 검증 후보 3건)
├─ collector/               실제로 실행한 수집·정제 코드 (Node.js)
│  ├─ 01_collect_kapt_list.js        전국 법정동 5,067개 → 단지 목록 22,671
│  ├─ 02_collect_kapt_detail.js      단지 상세(4워커, 재개)
│  ├─ 03_collect_kapt_maintenance.js 수의계약·입찰공고 키워드 검색
│  ├─ 04_build_geo.js                행정구역 경계 → 오프라인 SVG 지도 데이터
│  ├─ 05_build_dataset.js            통합 DB / CSV / 대시보드 데이터 / 확보율
│  ├─ 06_build_cases.js              사례 DB → app/data/cases.js (+ SQLite)
│  └─ lib/ (kapt_client.js, coords.js, parse_kapt_detail.js)
├─ data/
│  ├─ raw/kapt/             수집 원본 JSONL(로그, 진행 마커 포함)
│  ├─ raw/geo/              행정구역 경계 원본
│  └─ refined/              apartments.csv·json, maintenance_history.csv,
│                           coverage.json, data_sources.json, water_quality_plants_2025.json,
│                           domestic_cases.json(국내 사례·원문 대조 메모)
├─ blender/build_water_model.py   Blender(bpy) 파라메트릭 모델 스크립트 (실행 미검증)
├─ db/water_living_check.sqlite    통합 DB (약 58MB)
├─ python/                  인증키 필요 데이터용 OpenAPI 수집·외부파일(CSV/XLSX/JSON) 적재 코드
├─ docs/                    보고서·사전·출처·API 연동 설명서, AI_추론_3D_시뮬레이션.md (+ 스크린샷)
└─ package.json             의존성: proj4 (좌표 변환)만 사용 (3D는 vendor에 포함)
```

---

## 3. 데이터 갱신 (재수집)

```powershell
cd water-living-check-national
npm install                                   # proj4

# 1) 전국 단지 목록 (법정동 5,067개 조회, 약 1시간)
$env:KAPT_DELAY_MS="100"; node collector/01_collect_kapt_list.js
# 2) 단지 상세 (약 22분, 4워커)
$env:DETAIL_WORKERS="4"; $env:DETAIL_DELAY_MS="200"; node collector/02_collect_kapt_detail.js
# 3) 공사이력 키워드 19개 × 2023~2026 × (수의계약+입찰공고) (약 25분)
$env:MAINT_DELAY_MS="700"; $env:MAINT_MAX_PAGES="200"; node collector/03_collect_kapt_maintenance.js
# 4) 지도 데이터, 5) 통합 빌드
node collector/04_build_geo.js
node collector/05_build_dataset.js
```

- 모든 단계는 **재개 가능**합니다(완료 마커 `bjd_done.txt`, `maint_done.txt`, 이미 수집한 kaptCode는 건너뜀). 중단 후 같은 명령을 다시 실행하면 이어서 받습니다.
- K-apt 세션(CSRF)은 약 1분 내외로 만료되어 클라이언트가 35초마다 재발급하고, 실패 시 백오프 재시도합니다.
- K-apt는 공개 화면이지만 운영 기관 서버입니다. `minDelay`를 낮추거나 워커를 4개 이상으로 늘리지 마세요.

---

## 4. 인증키가 필요한 데이터 (아직 미확보)

| 데이터 | 번호 | 필요한 것 |
|---|---|---|
| 국가상수도 단수·동파 / 동파분석 | 15118069 / 15117811 | 로그인 + 보안문자(파일 다운로드) |
| 공동주택 단지 기본정보(급수방식 등) | 15073271(파일) / 15058453(API) | 로그인 또는 인증키 |
| 공동주택 단지목록 API | 15057332 | 인증키 |
| 건축HUB 공동주택 기본정보 | 15134735 | 인증키 |
| 상수도 시설·법정수질·급수과정·수도꼭지 | 15089952 / 15090339 / 15093986 / 15093931 | 인증키·로그인 |
| 기상청, KOSIS, LH·SH·GH | — | 인증키·로그인 |

- **받으면 할 일**: data.go.kr 활용신청 → 일반 인증키(Decoding) → `$env:DATA_GO_KR_KEY="..."` → `python/collect_public_api.py` (OpenAPI) 또는 파일 다운로드 후 `python/import_external.py` (CSV/XLSX/JSON → SQLite) → `node collector/05_build_dataset.js`.
- 절차·서비스 목록·주의사항: [`docs/API_연동_설명서.md`](docs/API_연동_설명서.md), [`python/README.md`](python/README.md).
- **주의**: `python/` 코드는 Python 이 없는 환경에서 작성해 **실행 검증하지 못했습니다**(구조만 제공). `collect_public_api.py` 의 End Point 는 포털 문서로 확인해야 합니다(`verified: False`).
- 급수방식 컬럼(`water_facilities.supply_type`)과 지역 단수·동파·기상 테이블(`regional_outages`, `regional_freezing`, `weather`)은 스키마만 있고 **행은 비어 있습니다**. 대시보드 확보율 화면은 아직 이 테이블들을 읽지 않습니다(연동 시 `05_build_dataset.js` 의 `coverage` 계산 확장 필요).

---

## 5. 구현 / 미구현

**구현 (실데이터로 동작 확인)**
- 전국 22,671단지 수집·정제·SQLite 적재, CSV/JSON 산출
- 단지 검색(이름·지역·주소), 필터(시도/시군구/연식/분양형태), 페이지네이션(30개씩 756페이지)
- 실제 좌표 기반 오프라인 SVG 지도(시군구 채색 4레이어, 마커·클러스터·호버 툴팁·확대/이동)
- 단지 상세 패널, 규칙 기반 입주 전 체크리스트, 관심단지·비교함(localStorage), 최대 3개 비교표·인쇄
- 지역별 분석(시도/시군구), 정책 시뮬레이션(가정 기반), 출처·확보율 대시보드
- 수집 코드 6단계(재개·재시도·세션 갱신), 로컬 서버 + FTS5 검색 API
- AI 추론·3D 탭: 국내 사례 CASE01~06 기반 규칙 엔진(3값 논리), 결과 8항목, Three.js 3D 4종(급수구조·추론 도식·샤워기·수질 경로), 샤워기 실측/가상 모드, 검증 대시보드(미산출 표기), 데이터 4분류 색상 배지

**미구현 / 제한**
- 급수방식, 지역 단수·동파, 기상, KOSIS, LH/SH/GH, 건축HUB, 급수과정·수도꼭지 수질 → **인증키·로그인 필요(미확보)**
- 대시보드 내 CSV/XLSX/JSON 직접 가져오기 UI → Python 도구(`python/import_external.py`)로만 제공(미검증)
- 단지별 수질(세대·수도꼭지) → 확보하지 못함(정수장 수질만)
- 2026년 신설 시군구 12개 코드(1,128단지)는 지도 경계 미반영(채색 누락, 통계에는 포함)
- Python 코드 미실행, Blender 스크립트(`blender/build_water_model.py`) 미실행
- AI 추론 **독립 검증 0건** → 판단가능률·원인구간 일치율·판단 보류율·오판율은 "미산출"(수치 임의 생성 안 함). 3D는 headless Chrome(SwiftShader) 정적 스크린샷으로만 검증(실제 GPU·모바일 터치·사람 클릭 흐름 미검증)

---

## 6. 해석할 때 꼭 알아둘 것

1. **모집단은 "K-apt 공개 조회에서 나온 단지" 22,671개**입니다. 전국 모든 공동주택 단지 수가 아니며(K-apt 미등록 소규모 단지, 오피스텔 등 제외), 확보율 100%는 이 모집단 기준입니다.
2. **"공개 기록 없음" ≠ "공사·점검 없음"**. K-apt 입찰공고·수의계약 제목에서 19개 키워드로 검색된 기록만 있습니다. 기록이 많은 단지가 더 위험하다는 뜻도 아닙니다.
3. **수의계약 기록은 계약 체결 단계**이며 공사 완료가 아닙니다. 입찰공고는 공고 단계입니다.
4. **정수장 수질은 단지·세대 수질이 아니며**, 시도 평균은 그 단지에 공급하는 정수장의 수질도 아닙니다(같은 시도 단지는 같은 값).
5. **지역 단수·동파는 미확보**이므로 단지 동파 이력처럼 보여주지 않습니다.

---

## 7. 문서

| 문서 | 내용 |
|---|---|
| [`docs/데이터_확보율_품질_보고서.md`](docs/데이터_확보율_품질_보고서.md) | 실제 확보 단지·지역 수, 확보율 표, 시도별 현황, 품질 이슈·한계 |
| [`docs/데이터_출처_목록.md`](docs/데이터_출처_목록.md) | 출처·URL·수집 방법·기준연도·라이선스 |
| [`docs/데이터_사전.md`](docs/데이터_사전.md) | 원본 JSONL·정제 CSV·SQLite 스키마·대시보드 데이터 구조·확보율 정의 |
| [`docs/API_연동_설명서.md`](docs/API_연동_설명서.md) | K-apt 공개 요청 절차, 인증키 발급, OpenAPI·파일 반입, 재수집, 서버 API |
| [`docs/AI_추론_3D_시뮬레이션.md`](docs/AI_추론_3D_시뮬레이션.md) | AI 추론 규칙(R1~R6)·국내 사례 원본 대조·데이터 4분류·수리식·3D 뷰·검증 대시보드·한계 |
| [`python/README.md`](python/README.md) | Python 수집·적재 도구 사용법(미검증 안내) |
| `docs/screenshots/` | 대시보드 화면 캡처 (`08~17_sim3d_*.png` = AI 추론·3D 탭, 16 = 물 잘 나오는지 확인 카드, 17 = 단지 비교 3D) |
