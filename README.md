# KWATER — Water Living Check (K-water AI 체험형 인턴 해커톤)

전국 공동주택(K-apt 공개데이터 22,671단지) 물관리 정보 대시보드 + **국내 실증사례 기반 AI 수압 추론 · Three.js 3D 시뮬레이션**(작업 중) 저장소입니다.

## 바로 실행 (어떤 PC에서든, 설치·인터넷 불필요)

1. 저장소를 받습니다(클론 또는 Code → Download ZIP).
2. `water-living-check-national/app/index.html` 을 더블클릭합니다. → 2D 대시보드(단지탐색·지역분석·단지비교·정책지원·출처·확보율)가 `file://`에서 그대로 동작합니다.
3. (선택) 로컬 서버 + 검색 API: `cd water-living-check-national && node app/server.js` → http://localhost:8080 (Node 22.5+, `db/*.sqlite` 는 저장소에 없으므로 `node collector/05_build_dataset.js` 로 재빌드)
4. (선택) 오프라인 배포 zip: `powershell -ExecutionPolicy Bypass -File scripts/make_offline_zip.ps1` → `dist/water-living-check-national-offline.zip`

> `AI 추론·3D` 탭: ① **단지 선택 → 우리 집 층수 → 물이 잘 나오는지(상대) 3D**(관측 조건 입력 불필요) · ② 수압 추론 도식(2D·선택) · ③ 샤워기 체험 · ④ 수질 경로 3D · ⑤ **단지 비교 3D**(최대 3개) · ⑥ 사례·검증 — 현황과 다음 할 일은 [`진행상황.md`](진행상황.md) 참고.

## 문서

| 문서 | 내용 |
|---|---|
| [`진행상황.md`](진행상황.md) | **현재 상태 보드**(팀별 완료/진행/미착수, 이슈, 다음 할 일) |
| [`인수인계.md`](인수인계.md) | 다른 PC·다른 팀이 이어받을 때 필요한 실행법·원칙·사례 원문 대조·다음 단계 |
| [`팀_협업_가이드.md`](팀_협업_가이드.md) | 3개 팀 동시 작업 규칙(trunk 기반, 체크포인트 스크립트, 담당 범위, 충돌 해결) |
| [`훅_및_배포_가이드.md`](훅_및_배포_가이드.md) | **충돌·덮어쓰기 방지 git 훅**(`.githooks/`), 전역 설치 절차, push 시 GitHub Pages 자동 배포 |
| [`water-living-check-national/README.md`](water-living-check-national/README.md) | 대시보드 상세 사용법·데이터 갱신·한계 |
| [`water-living-check-national/docs/`](water-living-check-national/docs) | 확보율·품질 보고서, 데이터 출처·기준연도, 데이터 사전, API 연동 설명서, 스크린샷 |

## 팀 협업 (3팀 동시 작업)

```powershell
# 최초 1회 (PC마다)
powershell -ExecutionPolicy Bypass -File scripts/setup_repo.ps1 -Name "담당자" -Email "you@example.com"
# 작업 시작
powershell -ExecutionPolicy Bypass -File scripts/sync.ps1
# 체크포인트(작업 30분마다 권장) — WIP 커밋 → rebase → push(자동 재시도)
powershell -ExecutionPolicy Bypass -File scripts/checkpoint.ps1 -Team C -Message "3D 탭 index.html 연결"
```

- macOS/Linux: `bash scripts/sync.sh`, `bash scripts/checkpoint.sh C "메시지"`
- 팀 A=데이터·수집·DB / 팀 B=대시보드 UI·서버·패키징 / 팀 C=AI 추론·3D·검증 (자세한 소유 범위는 [`팀_협업_가이드.md`](팀_협업_가이드.md))
- push 시 GitHub Actions(`.github/workflows/repo-check.yml`)가 협업 파일·JS 문법·JSON·필수 데이터를 자동 검사합니다.

## 폴더 안내

```
water-living-check-national/   전국 대시보드 프로젝트 (app/, collector/, data/, docs/, python/, db/)
Water_Living_Check_*.md|html   이전 단계 기획·기안·발표 자료
tools/, water-trust/, freeze-guard/, dashboard-materials/, 자료/   이전 산출물·수집 자료
scripts/                       팀 협업 스크립트 (sync / checkpoint / setup_repo / make_offline_zip)
진행상황.md · 인수인계.md · 팀_협업_가이드.md   협업 기준 파일
```
