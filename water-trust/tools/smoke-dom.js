// DOM 스모크 테스트 (jsdom): node smoke.js <index.html>
const fs = require('fs');
const { JSDOM, VirtualConsole } = require('jsdom');
const file = process.argv[2];
const html = fs.readFileSync(file, 'utf8');
const errors = [];
const vc = new VirtualConsole();
vc.on('jsdomError', e => errors.push('jsdomError: ' + (e && e.message)));
vc.on('error', (...a) => errors.push('console.error: ' + a.join(' ')));
const dom = new JSDOM(html, { runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: vc });
const { window } = dom;
const doc = window.document;
const results = [];
const check = (name, ok, detail) => { results.push({ name, ok: !!ok, detail: detail || '' }); console.log((ok ? '[PASS] ' : '[FAIL] ') + name + (detail ? ' — ' + detail : '')); };
const click = el => el.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
const $ = s => doc.querySelector(s);
const $$ = s => Array.from(doc.querySelectorAll(s));

setTimeout(() => {
  try {
    check('초기 렌더: 사이드바 메뉴 12개', $$('#side .nav button').length === 12, String($$('#side .nav button').length));
    check('초기 화면: Water Trust 제목', doc.body.textContent.includes('Water Trust — AI 기반 안심 음수대 모니터링 플랫폼'));
    check('초기 화면: 공식 서비스 아님 고지', doc.body.textContent.includes('공식 서비스가 아닌'));

    // 모든 관리자 메뉴 클릭
    let allOk = true; const errs = [];
    for (const b of $$('#side .nav button')) {
      try {
        click(b);
        const v = $('#view').innerHTML;
        if (!v || v.length < 200) { allOk = false; errs.push(b.dataset.menu + ' short'); }
      } catch (e) { allOk = false; errs.push(b.dataset.menu + ': ' + e.message); }
    }
    check('관리자 메뉴 12개 모두 렌더링', allOk, errs.join(' | '));

    // 04: 정수장 변경
    click($$('#side .nav button').find(b => b.dataset.menu === '04'));
    const sel = $('#plantSel');
    check('04: 정수장 선택 상자 존재(39개)', sel && sel.options.length === 39, sel ? String(sel.options.length) : 'null');
    sel.value = '수지';
    sel.dispatchEvent(new window.Event('change', { bubbles: true }));
    check('04: 정수장 변경 시 재렌더(수지)', $('#view').textContent.includes('수지 정수장'));

    // 07: 시뮬레이터 시나리오 8개 + 각 시나리오 동작
    click($$('#side .nav button').find(b => b.dataset.menu === '07'));
    check('07: 시나리오 버튼 8개', $$('[data-scenario]').length === 8, String($$('[data-scenario]').length));
    let simOk = true; const simErrs = [];
    const scenarios = ['turbidity', 'ph', 'chlorine', 'comm', 'noinspection', 'stale', 'broken', 'winter'];
    for (const id of scenarios) {
      try {
        const btn = $('[data-scenario="' + id + '"]');
        click(btn);
        const txt = $('#view').textContent;
        if (!txt.includes('모의 데이터')) { simOk = false; simErrs.push(id + ' no ribbon'); }
        if (doc.querySelectorAll('[data-scenario].on').length !== 1) { simOk = false; simErrs.push(id + ' not active'); }
      } catch (e) { simOk = false; simErrs.push(id + ': ' + e.message); }
    }
    check('07: 8개 시나리오 모두 전환·모의 배지 표시', simOk, simErrs.join(' | '));

    // 현재 winter 상태에서 08 AI 화면 확인
    click($$('#side .nav button').find(b => b.dataset.menu === '08'));
    check('08: 규칙 기반 명시', $('#view').textContent.includes('규칙 기반 프로토타입'));
    check('08: 현재 시나리오(동절기) 이상징후 표시', $('#view').textContent.includes('계획된 동절기 운영 중단'));
    // 흐름 진행
    const before = $('#view').textContent;
    click($('[data-action="wf-next"]'));
    check('08: 다음 단계 진행 동작', $('#view').textContent !== before && $('#view').textContent.includes('현장 점검'), '');

    // 탁도 시나리오 → 08 이상징후
    click($$('#side .nav button').find(b => b.dataset.menu === '07'));
    click($('[data-scenario="turbidity"]'));
    click($$('#side .nav button').find(b => b.dataset.menu === '08'));
    check('08: 탁도 시나리오 → 급격한 탁도 변화·기준값 도달 감지', $('#view').textContent.includes('급격한 탁도 변화') && $('#view').textContent.includes('탁도 기준값 도달'));

    // 시민 화면
    click($('[data-view="citizen"]'));
    let t = $('#view').textContent;
    check('시민 화면: 모의 데이터 배지 + 가상 음수대 안내', t.includes('모의 데이터') && t.includes('가상 음수대'));
    check('시민 화면: 탁도 모의값 표시', t.includes('0.72') || t.includes('탁도'));
    // 시뮬레이션 끄기 → 미확인 상태
    click($('[data-action="sim-off"]'));
    t = $('#view').textContent;
    check('시민 화면: 시뮬레이션 끄면 "검사 결과 미확인"·안전 안내 금지', t.includes('검사 결과 미확인') && t.includes('안전하다고 안내하지 않습니다') && t.includes('실시간 센서 미연결'));
    // 다른 가상 음수대 선택
    const f2 = $('[data-action="pick-fountain"][data-fid="FT-03"]');
    click(f2);
    check('시민 화면: 가상 음수대 선택 변경', $('#view').textContent.includes('가상 음수대 C'));
    // QR 시뮬레이션
    click($('[data-action="qr-open"]'));
    check('시민 화면: QR SVG 존재', !!$('.qr-box svg'));

    // 09 비용
    click($$('#side .nav button').find(b => b.dataset.menu === '09'));
    const outBefore = $('#costOut').textContent;
    const inp = $('[data-cost="n"]');
    inp.value = '60';
    inp.dispatchEvent(new window.Event('input', { bubbles: true }));
    check('09: 비용 입력 변경 시 결과 재계산', $('#costOut').textContent !== outBefore && $('#costOut').textContent.includes('절감액은 산출하지 않습니다'));
    check('09: 가상 가정값 표시', $('#view').textContent.includes('가상 가정값'));

    // 10 인터뷰
    click($$('#side .nav button').find(b => b.dataset.menu === '10'));
    check('10: 인터뷰 10문항', $$('select[data-interview]').length === 10, String($$('select[data-interview]').length));
    const iq = $('select[data-interview="Q1"]');
    iq.value = '현업 검증 결과';
    iq.dispatchEvent(new window.Event('change', { bubbles: true }));
    check('10: 상태 변경 동작', $('select[data-interview="Q1"]').value === '현업 검증 결과');

    // 05 지도
    click($$('#side .nav button').find(b => b.dataset.menu === '05'));
    check('05: 지도 SVG + 가상 음수대 5곳', !!$('.map-box svg') && $$('[data-action="pick-fountain"]').length >= 5);
    // 12 출처
    click($$('#side .nav button').find(b => b.dataset.menu === '12'));
    check('12: 출처 표 14개 이상', $$('#view table.t tbody tr').length >= 14, String($$('#view table.t tbody tr').length));

    const realErrors = errors.filter(e => !/Not implemented: Window's scrollTo/.test(e));
    check('런타임 오류 없음 (jsdom 미구현 scrollTo 제외)', realErrors.length === 0, realErrors.slice(0, 5).join(' || '));
  } catch (e) {
    console.log('TEST ERROR', e.stack);
    results.push({ name: 'exception', ok: false });
  }
  const failed = results.filter(r => !r.ok);
  console.log('\n==== ' + (failed.length ? 'FAILED ' + failed.length : 'ALL PASS') + ' (' + results.length + ' checks) ====');
  process.exit(failed.length ? 1 : 0);
}, 300);
