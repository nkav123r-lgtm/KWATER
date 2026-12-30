# 우리 동네 수돗물 리포트 — DESIGN

이 문서는 함께 제공하는 기준 화면(`수돗물-대시보드-REFERENCE.jpg`)을 글로 옮긴 것이다.
모든 크기와 색은 기준 화면을 가로 1280px · 세로 720px로 놓고 실제로 잰 값이다.
기준 화면 이미지는 그 두 배인 2560 × 1440px이다. 이미지에서 잰 길이는 2로 나누면 이 문서의 값이 된다.

---

## 1. Design Overview

이 화면은 시민이 우리 동네 정수장의 수돗물 검사 결과를 한눈에 확인하는 단일 페이지 대시보드다.

전체 인상은 밝고 차분한 공공 서비스 화면이다. 장식보다 "기준 이내인가"라는 한 가지 질문에 빨리 답하는 것이 중심이다. 시선은 위에서 아래로 다음 순서로 흐른다.

```text
어느 정수장, 언제 검사했나  →  결론 한 줄  →  핵심 숫자 네 개  →  1년 변화  →  나머지 항목  →  출처
```

화면에는 사이드바와 상단 메뉴가 없다. 한 화면에 모두 들어가고 스크롤이 없다.

화면의 기본 구성은 다음 순서를 가진다.

```text
Header                (제목 · 채수일 · 정수장 선택)
Verdict Banner        (결론 한 줄)
Metric Cards × 4      (pH · 탁도 · 잔류염소 · 대장균)
Trend Chart  |  Other Items
Footer                (자료와 기준의 출처)
```

---

## 2. Canvas

전체 배경은 아주 옅은 푸른빛이 도는 흰색이다.

```text
Background: #F8FAFD
```

```text
Reference size: 1280 × 720px (16:9), 스크롤 없음
Maximum content width: 1280px
Horizontal padding: 30px
Top / bottom padding: 25px
Gap between sections: 17.5px
Content width: 1220px
```

콘텐츠는 세로로 쌓인 다섯 구역이다. Header · Verdict Banner · Metric Cards · Footer는 내용 높이만큼만 차지하고, Trend Chart · Other Items 줄이 남는 높이를 모두 채운다.

기준 화면은 1280 × 720 한 화면만 정해 두었다. 더 좁은 화면의 배치는 이 문서에 없다.

기준 화면은 기본 글자 크기(1rem)가 20px인 상태로 그렸다. 이 문서의 px 값은 모두 그 상태에서 잰 것이다.
(예: 17.5px = 0.875rem, 25px = 1.25rem, 카드 좌우 여백 25px = 1.25rem)

---

## 3. Typography

```text
Primary font:
"Pretendard Variable", "Geist Variable", sans-serif
```

한글은 Pretendard로 표시된다. 숫자는 자릿수가 달라져도 폭이 흔들리지 않게 고정폭 숫자(tabular-nums)를 쓴다.

### Text Colors

```text
Primary text:     #0A0A0A
Secondary text:   #737373
On primary:       #FAFAFA
Positive title:   #004F3B
Positive body:    #006045
Positive badge:   #007A55
```

### Type Scale

```text
Page title
Font size: 25px
Line height: 31px
Font weight: 700
Color: #0A0A0A

Page subtitle
Font size: 17.5px
Line height: 25px
Font weight: 400
Color: #737373

Verdict title
Font size: 22px
Line height: 31px
Font weight: 700
Color: #004F3B

Verdict detail
Font size: 17.5px
Line height: 25px
Font weight: 400
Color: #006045

Card title (지표 이름 · 차트 제목)
Font size: 20px
Line height: 30px
Font weight: 500
Color: #0A0A0A

Card description (쉬운 말 설명 · 차트 설명)
Font size: 13px
Line height: 18.5px
Font weight: 400
Color: #737373

Metric value
Font size: 45px
Line height: 50px
Font weight: 700
Letter spacing: -1.125px
Color: #0A0A0A

Metric unit
Font size: 17.5px
Line height: 25px
Font weight: 400
Color: #737373

Badge
Font size: 15px
Line height: 20px
Font weight: 500

Gauge legend · footer · chart text
Font size: 15px
Line height: 20px
Font weight: 400
Color: #737373

Other item name
Font size: 17.5px
Font weight: 600
Color: #0A0A0A

Other item value
Font size: 15px
Font weight: 700
Color: #0A0A0A
```

---

## 4. Color System

회색 계열을 바탕으로 하고, 색은 세 군데에만 쓴다: 파랑(물 · 측정값), 초록(기준 이내), 빨강(기준선 · 기준 초과).

### Neutral

```text
Canvas background:   #F8FAFD
Surface (card):      #FFFFFF
Border:              #E5E5E5
Muted (gauge track): #F5F5F5
Primary text:        #0A0A0A
Secondary text:      #737373
```

### Primary (물 · 측정값)

```text
Primary:             #006DBD   (로고 상자, 게이지 막대와 점)
On primary:          #FAFAFA
Chart line / area:   #0089D0
```

### Status

```text
기준 이내 (positive)
Background: #ECFDF5
Icon:       #009966
Title:      #004F3B
Body:       #006045
Badge text: #007A55

기준 초과 (negative)
Background: #FEF2F2
Text / icon: #C10007  (기준 화면에는 나타나지 않는다. 값이 기준을 넘을 때만 쓴다)

기준선 (chart reference line)
Stroke: #E7000B
```

지표 카드는 색만으로 상태를 전하지 않는다. 배지에 항상 "기준 이내" 또는 "기준 초과"라는 글자가 있다. 함께 검사한 항목의 아이콘은 모양이 같고 색만 바뀐다(초록 → 빨강).

---

## 5. Spacing System

기본 단위는 5px이다.

```text
Section gap (구역 사이):          17.5px
Card grid gap (카드 사이):        20px
Card vertical padding:            20px   (결론 배너는 15px)
Card horizontal padding:          25px
Card header → content gap:        10px   (아래 줄 두 카드는 5px)
Inside metric content:            12.5px
Header icon → title gap:          15px
Header right controls gap:        10px
Banner icon → text gap:           20px
```

---

## 6. Radius · Border · Shadow

```text
Card radius:          17.5px
Logo box radius:      17.5px
Select radius:        12.5px
Badge radius:         완전한 알약 모양(높이의 절반 이상)
Gauge radius:         완전한 알약 모양

Card outline:         1px, #0A0A0A 10% 불투명도 (테두리가 아니라 바깥 1px 링)
Select / date badge:  1px solid #E5E5E5
Card shadow:          없음
```

카드는 그림자 없이 흰 바탕과 옅은 1px 링만으로 배경과 구분된다.

---

# 7. Header

높이 56px. 왼쪽에 로고 상자와 제목, 오른쪽에 채수일과 정수장 선택이 있다. 좌우 양 끝 정렬, 세로 가운데 정렬.

### 왼쪽

```text
Logo box
Size: 50 × 50px
Radius: 17.5px
Background: #006DBD
Icon: 물방울 두 개(Droplets), 25 × 25px, #FAFAFA, 가운데

Title
"우리 동네 수돗물 리포트"
25px / 700 / #0A0A0A

Subtitle
"한국수자원공사 정수장 · 먹는물 법정 수질검사 결과"
17.5px / 400 / #737373
```

로고 상자와 글 사이 간격은 15px이다. 제목과 부제는 두 줄로 붙어 있다.

### 오른쪽

```text
Date badge (채수일)
Text: "채수일 2025.12.03"   (채수일자의 '-'를 '.'로 바꿔 표시)
Height: 45px
Padding: 0 15px
Border: 1px solid #E5E5E5
Radius: 알약 모양
Background: 없음
Font: 17.5px / 500 / #0A0A0A

Facility select (정수장 선택)
Text: "성남 정수장"   (시설명 뒤에 ' 정수장'을 붙여 표시)
Size: 240 × 40px
Padding: 10px 10px 10px 12.5px
Border: 1px solid #E5E5E5
Radius: 12.5px
Background: #FFFFFF
Font: 17.5px / 400 / #0A0A0A
Chevron: 아래 화살표 20 × 20px, #737373, 오른쪽 끝
```

두 요소 사이 간격은 10px이다. 선택 상자를 열면 정수장 39곳이 시설용량이 큰 순서로 나온다. 정수장을 바꾸면 화면의 모든 값이 그 정수장의 값으로 바뀐다.

---

# 8. Verdict Banner

화면에서 가장 먼저 읽히는 결론 한 줄이다.

```text
Size: 1220 × 75px
Background: #ECFDF5
Radius: 17.5px
Outline: 1px 링 (6장과 같음)
Padding: 15px 25px
```

```text
Icon
동그라미 안의 체크(CircleCheck), 45 × 45px, #009966, 왼쪽

Title (아이콘 오른쪽 20px)
"검사한 4개 항목 모두 기준 이내입니다"
22px / 700 / #004F3B

Detail (오른쪽 끝 정렬, 제목과 글자 밑선 맞춤)
"2025년 12월 검사 · 성남 정수장 · 경기도 성남시 수정구 사송동 · 수원 호소수"
17.5px / 400 / #006045
```

Detail은 `검사 연월 · 시설명 정수장 · 소재지 · 수원` 순서다. 소재지가 비어 있는 정수장은 소재지 부분을 통째로 뺀다.

네 항목 중 기준을 넘는 것이 있으면 제목은 "4개 항목 중 N개가 기준 이내입니다"로 바뀐다(N은 기준 이내인 항목 수).

---

# 9. Metric Cards

핵심 지표 네 개를 같은 폭의 카드 네 장으로 나란히 둔다.

```text
Grid: 4 columns, gap 20px
Card size: 290 × 209px
Background: #FFFFFF
Radius: 17.5px
Outline: 1px 링
Padding: 20px 25px
```

### 카드 안의 순서 (위에서 아래로)

```text
1. 쉬운 말 설명     13px / 400 / #737373
2. 지표 이름        20px / 500 / #0A0A0A        (1과 5px 간격)
3. 값 + 단위 | 배지 (2와 10px 간격)
4. 게이지           (3과 12.5px 간격)
5. 게이지 범례      (4와 12.5px 간격)
```

### 값 줄

```text
Value: 45px / 700 / #0A0A0A, letter-spacing -1.125px, 왼쪽
Unit:  17.5px / 400 / #737373, 값 오른쪽 7.5px, 글자 밑선 맞춤
Badge: 오른쪽 끝, 값의 아래쪽에 맞춤
```

### Badge

```text
기준 이내
Text: "기준 이내"
Height: 25px
Padding: 0 10px
Radius: 알약 모양
Background: #ECFDF5
Color: #007A55
Font: 15px / 500

기준 초과
Text: "기준 초과"
Background: #FEF2F2
Color: #C10007
```

### Gauge

```text
Track
Size: 240 × 10px  (카드 안쪽 폭 전체)
Background: #F5F5F5
Radius: 알약 모양
```

게이지는 두 종류다.

```text
상한 기준 (탁도 · 잔류염소) — 채운 막대
Fill: #006DBD, 왼쪽에서 시작, 높이 10px, 알약 모양
Width: (값 ÷ 기준 상한) × 100%   (0%~100%로 자름, 최소 6px)

범위 기준 (pH) — 점
Dot: 지름 17.5px, #006DBD, 2px #F8FAFD 테두리, 옅은 그림자
Position: (값 − 하한) ÷ (상한 − 하한) × 100%   (0%~100%로 자름)
점의 가운데가 그 위치에 오도록 놓는다
```

### 게이지 범례

게이지 아래 한 줄, 15px / 400 / #737373. 왼쪽 끝 · 가운데 · 오른쪽 끝 세 칸으로 나뉜다.

```text
왼쪽: 시작값      가운데: "기준 …"      오른쪽: 끝값
```

### 네 카드의 내용

| 순서 | 쉬운 말 설명 | 지표 이름 | 값 (기준 화면) | 단위 | 게이지 | 범례 |
|---|---|---|---|---|---|---|
| 1 | 산성 · 알칼리성 정도 | 수소이온농도 (pH) | 7.1 | 없음 | 점 | 5.8 · 기준 5.8~8.5 · 8.5 |
| 2 | 물이 흐린 정도 | 탁도 | 0.08 | NTU | 막대 | 0 · 기준 0.5 이하 · 0.5 |
| 3 | 남아 있는 소독 성분 | 잔류염소 | 0.88 | mg/L | 막대 | 0 · 기준 4.0 이하 · 4.0 |
| 4 | 오염 여부를 알려 주는 세균 | 대장균 | 불검출 | 없음 | 없음 | 아래 참고 |

네 번째 카드(대장균)는 게이지가 없다. 값 자리에 "불검출"(둘 중 하나라도 검출되면 "검출")을 45px / 700으로 크게 쓰고, 게이지 자리에 다음 두 줄을 둔다.

```text
"총대장균군 · 대장균/분원성대장균군"     15px / 400 / #737373
"기준 100 mL에서 불검출"                 15px / 400 / #737373
```

---

# 10. Trend Chart

아래 줄의 왼쪽 2/3를 차지한다.

```text
Bottom row grid: 3 columns, gap 20px  (차트 2칸 + 나머지 항목 1칸)
Card size: 807 × 240px
Background: #FFFFFF
Radius: 17.5px
Outline: 1px 링
Padding: 20px 25px
```

```text
Title
"탁도 12개월 변화"
20px / 500 / #0A0A0A

Description (제목 아래 5px)
"2025년 1월~12월 · 점선은 먹는물 수질기준 0.5 NTU"
13px / 400 / #737373

Chart area (설명 아래 5px)
Size: 757 × 142px  (카드에 남는 높이를 모두 채움)
```

### 차트

```text
Type: 영역 차트(Area), 곡선(monotone)
Data: 선택한 정수장의 12개월 탁도 (점 12개)

X axis
Labels: "1월" ~ "12월", 15px, #737373
축 선과 눈금 선 없음, 글자와 차트 사이 8px

Y axis
Range: 0 ~ 0.6 (고정)
Ticks: 0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6  (자리가 좁으면 0 · 0.2 · 0.4 · 0.6만 보인다)
축 선과 눈금 선 없음, 폭 34px

Grid
가로선만, #E5E5E5 50% 불투명도

Line
Stroke: #0089D0, 2.5px
Dots: 반지름 3px, #0089D0, 달마다 하나

Area fill
#0089D0, 18% 불투명도

Reference line (기준선)
y = 0.5
Stroke: #E7000B, 1px, 점선 6px · 4px
Label: "기준 0.5 NTU", 12px, #E7000B, 선의 오른쪽 끝 바로 위

Margin: top 22px, right 12px, left 0, bottom 0
Animation: 없음
```

Y축을 0~0.6으로 고정한 것은 의도다. 측정값(0.04~0.08)이 기준선(0.5)보다 한참 아래에 있다는 것이 한눈에 보여야 한다. 축을 데이터에 맞춰 자동으로 늘리면 이 간격이 사라진다.

마우스를 올리면 그 달의 값이 작은 말풍선(Tooltip)으로 나온다.

---

# 11. Other Items Card

아래 줄의 오른쪽 1/3. 핵심 네 항목 외에 함께 검사한 항목을 한 줄씩 보여 준다.

```text
Card size: 393 × 240px
Background: #FFFFFF
Radius: 17.5px
Outline: 1px 링
Padding: 20px 25px
```

```text
Title
"함께 검사한 항목"
20px / 500 / #0A0A0A

Description (제목 아래 5px)
"2025년 12월 검사"
13px / 400 / #737373
```

### 줄 (4개)

```text
Row height: 36px
Row padding: 5px 0
Divider: 줄 아래 1px #E5E5E5, 마지막 줄에는 없음
네 줄은 카드에 남는 높이 안에서 고르게 퍼진다

왼쪽
Name:  17.5px / 600 / #0A0A0A
Limit: "기준 …", 15px / 400 / #737373, 이름 오른쪽 10px, 글자 밑선 맞춤

오른쪽
Value: 15px / 700 / #0A0A0A
Check: 동그라미 안의 체크 20 × 20px, #009966 (기준 초과면 #E7000B), 값 오른쪽 7.5px
```

모든 글자는 줄바꿈 없이 한 줄이다.

| 순서 | 이름 | 기준 문구 | 값 (기준 화면) |
|---|---|---|---|
| 1 | 일반세균 | 기준 100 이하 | 0 CFU/mL |
| 2 | 경도 | 기준 300 이하 | 60 mg/L |
| 3 | 냄새 | 기준 이상한 냄새 없음 | 적합 |
| 4 | 맛 | 기준 이상한 맛 없음 | 적합 |

---

# 12. Footer

화면 맨 아래 한 줄. 자료와 기준의 출처를 밝힌다.

```text
"자료: 공공데이터포털 「한국수자원공사_법정수질검사결과_먹는물_정수장」(2025년 1~12월) · 기준: 먹는물 수질기준 및 검사 등에 관한 규칙 별표 1(수돗물)"
15px / 400 / #737373
왼쪽 정렬, 높이 20px
```

---

# 13. Data Mapping

### 원본

```text
파일: 한국수자원공사_법정수질검사결과_먹는물_정수장_2025년.csv (공공데이터포털)
크기: 5,200줄 × 67열 (UTF-8)
한 줄: 정수장 한 곳의 한 달 검사 결과
기간: 2025-01 ~ 2025-12
```

### 어떤 줄을 쓰나

```text
1. 수도사업자 = "한국수자원공사" 인 줄만 쓴다 (정수장 39곳 × 12개월 = 468줄)
2. 정수장은 (수도사업자, 시설명) 두 값으로 구분한다
   같은 시설명이 다른 수도사업자에도 있다 (예: '성남'은 한국수자원공사와 '전남광주통합특별시 진도군'에 모두 있다)
3. 선택 상자의 순서: 시설용량이 큰 순서
4. 처음 선택된 정수장: 성남
5. 화면 위쪽의 값: 선택한 정수장의 가장 최근 달(검사연월이 가장 큰 줄)
6. 차트: 선택한 정수장의 12개월 전체, 검사연월 순서
```

### 어떤 열이 어디에 가나

| CSV 열 | 화면 요소 |
|---|---|
| 시설명 | 정수장 선택, 결론 배너 |
| 채수일자 | 채수일 배지 |
| 검사연월 | 결론 배너의 "YYYY년 M월 검사", 차트 가로축 |
| 소재지 | 결론 배너 (비어 있으면 생략) |
| 수원 | 결론 배너의 "수원 …" |
| 수소이온농도 | 지표 카드 1 |
| 탁도 | 지표 카드 2, 12개월 차트 |
| 잔류염소 | 지표 카드 3 |
| 총대장균군, 대장균_분원성대장균군 | 지표 카드 4 |
| 일반세균 | 함께 검사한 항목 1 |
| 경도 | 함께 검사한 항목 2 |
| 냄새 | 함께 검사한 항목 3 |
| 맛 | 함께 검사한 항목 4 |
| 시설용량 | 선택 상자의 정렬 (화면에 숫자로 나오지는 않는다) |

### 기준값 (먹는물 수질기준 및 검사 등에 관한 규칙 별표 1, 수돗물)

| 항목 | 기준 | 판정 |
|---|---|---|
| 수소이온농도 | pH 5.8 이상 8.5 이하 | 5.8 ≤ 값 ≤ 8.5 |
| 탁도 | 0.5 NTU 이하 | 값 ≤ 0.5 |
| 잔류염소 | 4.0 mg/L 이하 | 값 ≤ 4.0 |
| 총대장균군 | 100 mL에서 불검출 | 값 = "불검출" |
| 대장균 · 분원성대장균군 | 100 mL에서 불검출 | 값 = "불검출" |
| 일반세균 | 1 mL 중 100 CFU 이하 | 값 ≤ 100 |
| 경도 | 300 mg/L 이하 | 값 ≤ 300 |
| 냄새 | 소독 외의 냄새가 없을 것 | 값 = "적합" |
| 맛 | 소독 외의 맛이 없을 것 | 값 = "적합" |

대장균 카드는 총대장균군과 대장균_분원성대장균군이 둘 다 "불검출"일 때만 "불검출 · 기준 이내"로 표시한다.

결론 배너의 "4개 항목"은 지표 카드 네 장(pH · 탁도 · 잔류염소 · 대장균)을 말한다.

### 값을 읽을 때 주의할 점

```text
- "불검출"과 "적합"은 숫자가 아니라 글자다. 숫자로 바꾸지 않는다.
- 빈 칸은 0이 아니라 자료 없음이다. (예: 우라늄, 일부 정수장의 소재지)
- 숫자는 CSV에 적힌 자릿수 그대로 보여 준다. (7.1, 0.08, 0.88)
- 채수일자는 "2025-12-03" → "2025.12.03"으로만 바꾼다.
```

### 기준 화면의 값 (성남 정수장, 2025년 12월)

```text
채수일자: 2025-12-03      소재지: 경기도 성남시 수정구 사송동      수원: 호소수
수소이온농도: 7.1          탁도: 0.08          잔류염소: 0.88
총대장균군: 불검출          대장균_분원성대장균군: 불검출
일반세균: 0               경도: 60            냄새: 적합          맛: 적합

탁도 12개월 (1월 → 12월):
0.07, 0.07, 0.07, 0.07, 0.08, 0.07, 0.06, 0.08, 0.04, 0.05, 0.06, 0.08
```

---

# 14. States

```text
정수장을 바꾸면
헤더의 채수일, 결론 배너, 지표 카드 네 장, 차트, 함께 검사한 항목이 모두 그 정수장 값으로 바뀐다.

기준을 넘는 값이 있으면
- 그 카드의 배지가 "기준 초과"(#FEF2F2 바탕, #C10007 글자)로 바뀐다. 대장균 카드는 값도 "검출"로 바뀐다.
- 결론 배너의 제목이 "4개 항목 중 N개가 기준 이내입니다"로 바뀐다.
- 함께 검사한 항목의 체크 아이콘이 빨간색(#E7000B)으로 바뀐다.

소재지가 비어 있으면
결론 배너에서 소재지 부분을 빼고 "검사 연월 · 정수장 · 수원"만 보여 준다.
```

2025년 자료에서 한국수자원공사 정수장 39곳은 열두 달 모두 네 항목이 기준 이내다. 그래서 기준 화면에는 "기준 초과" 상태가 나타나지 않는다.

---

# 15. shadcn/ui Component Mapping

기준 화면은 shadcn/ui 부품으로 만들었다.

| 화면 요소 | 부품 |
|---|---|
| 결론 배너, 지표 카드, 차트 카드, 나머지 항목 카드 | Card (CardHeader · CardTitle · CardDescription · CardContent) |
| 채수일, "기준 이내" | Badge (채수일은 outline, 기준 이내는 secondary에 색을 입힘) |
| 정수장 선택 | Select (SelectTrigger · SelectValue · SelectContent · SelectItem) |
| 12개월 차트 | Chart (ChartContainer · ChartTooltip) + Recharts의 AreaChart · ReferenceLine |
| 아이콘 | lucide-react의 Droplets · CircleCheck |

게이지(막대와 점)는 따로 부품을 쓰지 않고 `div` 두 개로 만든다.

shadcn/ui 기본 테마(neutral)에서 바꾼 것은 다음이 전부다.

```text
색
--background: #F8FAFD   (oklch(0.985 0.004 240))
--primary:    #006DBD   (oklch(0.52 0.16 245))
--chart-1:    #0089D0   (oklch(0.6 0.15 240))

글꼴
--font-sans: "Pretendard Variable", "Geist Variable", sans-serif

기본 글자 크기
html { font-size: 20px; }
```

기본 글자 크기를 빼먹으면 안 된다. Tailwind의 크기는 rem 단위라서, 브라우저 기본값(16px)으로 만들면 글자 · 여백 · 카드가 모두 이 문서 값의 0.8배로 작아진다. 기준 화면과 같은 크기를 내려면 `html { font-size: 20px; }`를 넣는다.

---

# 16. Visual Reference — 1280 × 720

```text
┌────────────────────────────────────────────────────────────────────────────────┐
│ [💧] 우리 동네 수돗물 리포트                    (채수일 2025.12.03) [성남 정수장 ▾] │  y 25–81
│      한국수자원공사 정수장 · 먹는물 법정 수질검사 결과                              │
├────────────────────────────────────────────────────────────────────────────────┤
│ (✓) 검사한 4개 항목 모두 기준 이내입니다      2025년 12월 검사 · 성남 정수장 · …  │  y 99–174
├───────────────────┬───────────────────┬───────────────────┬────────────────────┤
│ 산성 · 알칼리성 정도 │ 물이 흐린 정도      │ 남아 있는 소독 성분  │ 오염 여부를 알려…   │  y 191–400
│ 수소이온농도 (pH)   │ 탁도               │ 잔류염소            │ 대장균              │
│ 7.1     [기준 이내] │ 0.08 NTU [기준 이내]│ 0.88 mg/L [기준 이내]│ 불검출   [기준 이내] │
│ ────●───────────  │ ██──────────────  │ ███─────────────  │ 총대장균군 · 대장균… │
│ 5.8 기준 5.8~8.5 8.5│ 0  기준 0.5 이하 0.5│ 0  기준 4.0 이하 4.0│ 기준 100 mL에서 불검출│
├───────────────────┴───────────────────┴─────────┬─────────┴────────────────────┤
│ 탁도 12개월 변화                                  │ 함께 검사한 항목               │  y 417–657
│ 2025년 1월~12월 · 점선은 먹는물 수질기준 0.5 NTU   │ 2025년 12월 검사               │
│ 0.6 ┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄ 기준 0.5 NTU   │ 일반세균 기준 100 이하  0 CFU/mL ✓│
│ 0.4                                             │ 경도 기준 300 이하      60 mg/L ✓│
│ 0.2                                             │ 냄새 기준 이상한 냄새 없음  적합 ✓│
│ 0   ●──●──●──●──●──●──●──●──●──●──●──●          │ 맛 기준 이상한 맛 없음      적합 ✓│
│     1월 2월 3월 4월 5월 6월 7월 8월 9월 10월 11월 12월│                               │
├─────────────────────────────────────────────────┴──────────────────────────────┤
│ 자료: 공공데이터포털 「…」(2025년 1~12월) · 기준: 먹는물 수질기준 … 별표 1(수돗물)   │  y 675–695
└────────────────────────────────────────────────────────────────────────────────┘
   x 30                                                                    x 1250
```

각 구역의 위치와 크기 (x, y, 폭 × 높이):

```text
Header:          30,  25   1220 × 56
Verdict banner:  30,  99   1220 × 75
Metric card 1:   30, 191    290 × 209
Metric card 2:  340, 191    290 × 209
Metric card 3:  650, 191    290 × 209
Metric card 4:  960, 191    290 × 209
Trend chart:     30, 417    807 × 240
Other items:    857, 417    393 × 240
Footer:          30, 675   1220 × 20
```

---

# 17. Visual Character

```text
- 결론이 먼저다. 가장 큰 글자는 지표 값(45px)이고, 가장 먼저 읽히는 것은 초록 배너의 한 줄이다.
- 모든 값 옆에는 기준이 있다. 숫자만 혼자 두지 않는다.
- 전문 용어 위에는 쉬운 말 설명이 한 줄 있다. (탁도 → "물이 흐린 정도")
- 색은 뜻이 있을 때만 쓴다. 파랑은 측정값, 초록은 기준 이내, 빨강은 기준선과 기준 초과.
- 카드는 그림자 없이 평평하다. 흰 바탕과 옅은 1px 링으로만 구분한다.
- 출처와 채수일은 항상 화면에 보인다.
```

### 하지 않는 것

```text
- 사이드바, 상단 메뉴, 로그인 영역을 넣지 않는다.
- 그라데이션, 큰 그림자, 움직이는 장식을 쓰지 않는다.
- 차트의 세로축을 데이터에 맞춰 자동으로 늘리지 않는다. (10장 참고)
- "안전합니다", "마셔도 됩니다" 같은 말을 쓰지 않는다. 화면은 "기준 이내"까지만 말한다.
- CSV에 없는 값을 지어내지 않는다. 빈 칸은 빈 칸으로 둔다.
```
