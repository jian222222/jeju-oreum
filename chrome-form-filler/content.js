/*
 * 구글폼 편집 화면에 질문을 자동으로 입력하는 스크립트
 *
 * ※ 구글폼은 화면 구조를 예고 없이 바꿀 수 있습니다.
 *    동작하지 않으면 아래 LABELS(화면에 보이는 이름)부터 확인하세요.
 *    한국어·영어 화면을 모두 지원합니다.
 */
(() => {
  'use strict';
  if (window.__jejuFormFiller) return;

  /* ===== 화면 요소를 찾는 이름 (aria-label) — 구글폼이 바뀌면 여기를 고칩니다 ===== */
  const LABELS = {
    addQuestion: ['질문 추가', 'Add question'],
    formTitle: ['양식 제목', '설문지 제목', 'Form title'],
    formDesc: ['양식 설명', '설문지 설명', 'Form description'],
    questionTitle: ['질문', 'Question', '제목 없는 질문', 'Untitled Question'],
    addOption: ['옵션 추가', 'Add option'],
    required: ['필수', 'Required']
  };
  const OPTION_INPUT_RE = /^(옵션|Option)\s*\d+/i;
  const OTHER_ADD_RE = /기타\s*추가|"기타"\s*추가|'기타'\s*추가|Add\s*"?Other"?/i;
  const TYPE_RE = {
    radio: /객관식|Multiple choice/i,
    checkbox: /체크박스|Checkboxes/i,
    paragraph: /장문형|Paragraph/i,
    short: /단답형|Short answer/i
  };

  /* ===== 도구 함수 ===== */
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const visible = el => !!(el && (el.offsetParent !== null || (el.getClientRects && el.getClientRects().length)));
  const TEXT_SEL = 'input[type="text"],input:not([type]),textarea,[contenteditable="true"],[role="textbox"]';
  const isTextLike = el => !!el && el.matches && el.matches(TEXT_SEL);

  async function waitFor(fn, timeout = 5000, step = 80) {
    const t0 = Date.now();
    for (;;) {
      let v = null;
      try { v = fn(); } catch (e) { /* 다시 시도 */ }
      if (v) return v;
      if (Date.now() - t0 > timeout) return null;
      await sleep(step);
    }
  }

  const labelOf = el => (el.getAttribute('aria-label') || '').trim();
  function findAll(root, labels, mode = 'eq') {
    return [...root.querySelectorAll('[aria-label]')].filter(el => {
      const a = labelOf(el);
      return visible(el) && labels.some(l => (mode === 'eq' ? a === l : a.startsWith(l)));
    });
  }

  function realClick(el) {
    el.scrollIntoView({ block: 'center' });
    const r = el.getBoundingClientRect();
    const o = { bubbles: true, cancelable: true, view: window, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, button: 0 };
    ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click'].forEach(t => {
      el.dispatchEvent(t.startsWith('pointer') ? new PointerEvent(t, { ...o, pointerType: 'mouse', isPrimary: true }) : new MouseEvent(t, o));
    });
  }

  function currentText(el) { return el.isContentEditable ? el.textContent : el.value; }
  function setText(el, text) {
    el.focus();
    if (el.isContentEditable) {
      const sel = window.getSelection(), rg = document.createRange();
      rg.selectNodeContents(el); sel.removeAllRanges(); sel.addRange(rg);
    } else if (typeof el.select === 'function') {
      el.select();
    }
    let ok = false;
    try { ok = document.execCommand('insertText', false, text); } catch (e) { ok = false; }
    if (!ok || currentText(el).trim() !== text.trim()) {
      // execCommand가 막힌 경우의 대비책
      if (el.isContentEditable) el.textContent = text;
      else {
        const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
        Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, text);
      }
      el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    }
  }

  /* ===== 구글폼 화면 구조 찾기 ===== */
  const formTitleEl = () => findAll(document, LABELS.formTitle).find(isTextLike);
  const formDescEl = () => findAll(document, LABELS.formDesc).find(isTextLike);
  const hasHeader = el => !!(formTitleEl() && el.contains(formTitleEl()));
  const getCards = () => [...document.querySelectorAll('[role="listitem"]')].filter(c => visible(c) && !hasHeader(c));
  const textFields = card => [...card.querySelectorAll(TEXT_SEL)].filter(visible)
    .sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top);
  const optionInputs = card => [...card.querySelectorAll('[aria-label]')]
    .filter(el => isTextLike(el) && visible(el) && OPTION_INPUT_RE.test(labelOf(el)));
  function titleField(card) {
    return findAll(card, LABELS.questionTitle).find(isTextLike) || textFields(card)[0] || null;
  }
  const isEmptyCard = card => { const t = titleField(card); return !!t && !currentText(t).trim(); };
  const activeCard = () => (document.activeElement && document.activeElement.closest) ? document.activeElement.closest('[role="listitem"]') : null;

  /* ===== 한 단계씩 하는 일 ===== */
  async function setType(card, type, delay) {
    if (type === 'radio') return card; // 새 질문의 기본값이 객관식
    const lb = card.querySelector('[role="listbox"]');
    if (!lb) throw new Error('질문 유형 선택칸을 찾지 못했습니다');
    realClick(lb);
    await sleep(delay);
    const item = await waitFor(() => [...document.querySelectorAll('[role="option"]')]
      .filter(visible).find(el => TYPE_RE[type].test(el.textContent || '')));
    if (!item) throw new Error(`질문 유형 "${type}" 항목을 찾지 못했습니다`);
    realClick(item);
    await sleep(delay);
    return card.isConnected ? card : (activeCard() || card);
  }

  async function fillOptions(card, q, delay) {
    const normal = q.options.filter(o => !o.other);
    const other = q.options.find(o => o.other);

    for (let i = 0; i < normal.length; i++) {
      if (i === 0) {
        const first = await waitFor(() => optionInputs(card)[0]);
        if (!first) throw new Error('첫 번째 보기 입력칸을 찾지 못했습니다');
        setText(first, normal[0].label);
      } else {
        const before = optionInputs(card).length;
        const add = await waitFor(() => findAll(card, LABELS.addOption, 'starts')[0]);
        if (!add) throw new Error('"옵션 추가"를 찾지 못했습니다');
        realClick(add);
        const target = await waitFor(() => { const n = optionInputs(card); return n.length > before ? n[n.length - 1] : null; });
        if (!target) throw new Error(`보기 "${normal[i].label}" 입력칸이 생기지 않았습니다`);
        setText(target, normal[i].label);
      }
      await sleep(Math.max(120, delay / 2));
    }

    if (other) {
      const btn = [...card.querySelectorAll('[role="button"],button,a,span,div')]
        .filter(el => visible(el) && OTHER_ADD_RE.test(el.textContent || ''))
        .sort((a, b) => a.textContent.length - b.textContent.length)[0];
      if (btn) { realClick(btn); await sleep(delay); }
      else {
        // '기타' 추가 버튼이 없으면 일반 보기로 넣습니다
        const before = optionInputs(card).length;
        const add = findAll(card, LABELS.addOption, 'starts')[0];
        if (add) {
          realClick(add);
          const target = await waitFor(() => { const n = optionInputs(card); return n.length > before ? n[n.length - 1] : null; });
          if (target) setText(target, '기타');
        }
      }
    }
  }

  async function setRequired(card, delay) {
    const sw = findAll(card, LABELS.required).find(el => el.getAttribute('role') === 'switch' || el.querySelector('[role="switch"]'));
    if (!sw) return false;
    const node = sw.getAttribute('role') === 'switch' ? sw : sw.querySelector('[role="switch"]');
    if (node.getAttribute('aria-checked') !== 'true') { realClick(node); await sleep(delay); }
    return true;
  }

  /* ===== 진행 표시 ===== */
  let toastEl = null;
  function toast(msg, kind) {
    if (!toastEl) {
      toastEl = document.createElement('div');
      toastEl.style.cssText = 'position:fixed;top:16px;right:16px;z-index:2147483647;max-width:320px;padding:12px 16px;border-radius:12px;font:600 13px/1.5 system-ui,"Malgun Gothic",sans-serif;color:#fff;box-shadow:0 8px 24px rgba(0,0,0,.25);';
      document.documentElement.appendChild(toastEl);
    }
    toastEl.style.background = kind === 'error' ? '#c0392b' : kind === 'done' ? '#1a8f5a' : '#10202a';
    toastEl.textContent = msg;
  }
  function report(payload) {
    try {
      if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.sendMessage) {
        const p = chrome.runtime.sendMessage({ type: 'FORM_FILL_PROGRESS', ...payload });
        if (p && p.catch) p.catch(() => {});
      }
    } catch (e) { /* 팝업이 닫혀 있어도 괜찮습니다 */ }
  }

  /* ===== 진단 ===== */
  function diagnose() {
    const cards = getCards();
    const info = {
      url: location.href,
      양식제목칸: !!formTitleEl(),
      양식설명칸: !!formDescEl(),
      질문추가버튼: findAll(document, LABELS.addQuestion).length,
      질문카드수: cards.length,
      질문제목칸: cards.length ? !!titleField(cards[cards.length - 1]) : null,
      유형선택칸: document.querySelectorAll('[role="listbox"]').length,
      보기입력칸: cards.length ? optionInputs(cards[cards.length - 1]).length : null
    };
    const missing = Object.entries(info).filter(([k, v]) => v === false || v === 0).map(([k]) => k);
    return { info, missing, ok: missing.length === 0 || (missing.length === 1 && missing[0] === '보기입력칸') };
  }

  /* ===== 메인 ===== */
  let running = false;
  async function run(plan, opts) {
    if (running) return { ok: false, failures: ['이미 입력 중입니다'] };
    running = true;
    const o = Object.assign({ delay: 350, required: false, setHeader: true }, opts || {});
    const failures = [];
    const total = plan.questions.length;
    try {
      if (o.setHeader && plan.title) {
        const t = formTitleEl();
        if (t) { setText(t, plan.title); await sleep(o.delay); } else failures.push('양식 제목칸을 찾지 못했습니다');
        if (plan.description) {
          const d = formDescEl();
          if (d) { setText(d, plan.description); await sleep(o.delay); } else failures.push('양식 설명칸을 찾지 못했습니다');
        }
      }

      for (let i = 0; i < total; i++) {
        const q = plan.questions[i];
        toast(`입력 중… ${i + 1} / ${total}\n${q.title.slice(0, 40)}`);
        report({ stage: 'working', index: i, total, title: q.title });
        try {
          let card;
          const cs = getCards();
          if (i === 0 && cs.length === 1 && isEmptyCard(cs[0])) {
            card = cs[0]; // 새 폼에 처음부터 있는 빈 질문을 재사용
          } else {
            const before = cs.length;
            const btn = await waitFor(() => findAll(document, LABELS.addQuestion)[0]);
            if (!btn) throw new Error('"질문 추가" 버튼을 찾지 못했습니다');
            realClick(btn);
            card = await waitFor(() => {
              const now = getCards();
              return now.length > before ? (activeCard() || now[now.length - 1]) : null;
            }, 6000);
            if (!card) throw new Error('새 질문 카드가 생기지 않았습니다');
          }
          await sleep(o.delay);

          const tf = await waitFor(() => titleField(card));
          if (!tf) throw new Error('질문 제목칸을 찾지 못했습니다');
          setText(tf, q.title);
          await sleep(o.delay);

          card = await setType(card, q.type, o.delay);
          if (q.type === 'radio' || q.type === 'checkbox') await fillOptions(card, q, o.delay);
          if (o.required && !q.optional) {
            const ok = await setRequired(card, o.delay);
            if (!ok) failures.push(`Q${q.no}: 필수 스위치를 찾지 못했습니다`);
          }
          await sleep(o.delay);
        } catch (e) {
          failures.push(`Q${q.no}: ${e.message}`);
        }
      }
    } finally {
      running = false;
    }
    const ok = failures.length === 0;
    toast(ok ? `완료! 질문 ${total}개를 입력했습니다.` : `끝났지만 문제 ${failures.length}건이 있습니다. 팝업을 확인하세요.`, ok ? 'done' : 'error');
    report({ stage: 'done', total, failures, ok });
    setTimeout(() => { if (toastEl) { toastEl.remove(); toastEl = null; } }, 9000);
    return { ok, failures };
  }

  window.__jejuFormFiller = { run, diagnose, util: { setText, realClick, findAll, getCards, titleField, optionInputs } };

  if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.onMessage) {
    chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
      if (msg && msg.type === 'FORM_FILL_START') {
        run(msg.plan, msg.opts);
        sendResponse({ started: true });
      } else if (msg && msg.type === 'FORM_FILL_DIAG') {
        sendResponse(diagnose());
      }
      return false;
    });
  }
})();
