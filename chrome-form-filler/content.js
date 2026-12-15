/*
 * 구글폼 편집 화면에 질문을 자동으로 입력하는 스크립트
 * (2026-12 실제 구글폼 한국어 화면의 구조를 확인해서 작성)
 *
 * ※ 구글폼은 화면 구조를 예고 없이 바꿀 수 있습니다.
 *    동작하지 않으면 아래 SEL(화면 요소를 찾는 규칙)부터 확인하세요.
 */
(() => {
  'use strict';
  if (window.__jejuFormFiller) return;

  /* ===== 화면 요소를 찾는 규칙 — 구글폼이 바뀌면 여기를 고칩니다 ===== */
  const SEL = {
    card: '[data-item-id]',                       // 질문 카드 (id가 -1 인 바깥 틀은 제외)
    typeBox: ['질문 유형', 'Question type'],        // 유형 선택 상자 aria-label
    optionValue: ['옵션 값', 'Option value'],       // 이미 있는 보기 입력칸
    optionAdd: ['옵션 추가', 'Add option'],         // 새 보기를 만드는 입력칸
    otherAdd: ["'기타' 추가", "Add 'Other'", 'Add "Other"'],
    required: ['필수', 'Required'],
    addQuestion: ['질문 추가', 'Add question'],
    // 유형 목록의 data-value 값
    typeValue: { short: '0', paragraph: '1', radio: '2', checkbox: '4' }
  };

  /* ===== 도구 함수 ===== */
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const visible = el => !!(el && el.getClientRects().length && el.getBoundingClientRect().height > 0);
  const labelOf = el => (el.getAttribute('aria-label') || '').trim();
  // extra: 'input' 처럼 태그, 또는 '[role="listbox"]' 처럼 속성 선택자 (여러 개는 쉼표로)
  const byLabel = (root, labels, extra = '') => {
    const sel = extra ? extra.split(',').map(s => `${s.trim()}[aria-label]`).join(',') : '[aria-label]';
    return [...root.querySelectorAll(sel)].filter(el => labels.includes(labelOf(el)));
  };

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

  function realClick(el) {
    el.scrollIntoView({ block: 'center' });
    const r = el.getBoundingClientRect();
    const o = { bubbles: true, cancelable: true, view: window, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, button: 0 };
    ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click'].forEach(t => {
      el.dispatchEvent(t.startsWith('pointer') ? new PointerEvent(t, { ...o, pointerType: 'mouse', isPrimary: true }) : new MouseEvent(t, o));
    });
  }

  const currentText = el => (el.isContentEditable ? el.textContent : el.value) || '';
  function setText(el, text) {
    el.focus();
    if (el.isContentEditable) {
      const sel = window.getSelection(), rg = document.createRange();
      rg.selectNodeContents(el); sel.removeAllRanges(); sel.addRange(rg);
    } else if (typeof el.select === 'function') {
      el.select();
    }
    let ok = false;
    try {
      if (el.isContentEditable && text.includes('\n')) {
        // 여러 줄은 줄마다 나눠 넣어야 구글폼이 받아들입니다
        ok = true;
        text.split('\n').forEach((line, i) => {
          if (i) ok = document.execCommand('insertLineBreak') && ok;
          ok = document.execCommand('insertText', false, line) && ok;
        });
      } else {
        ok = document.execCommand('insertText', false, text);
      }
    } catch (e) { ok = false; }
    if (!ok && currentText(el).trim() !== text.trim()) {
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
  const textboxes = root => [...root.querySelectorAll('[role="textbox"][contenteditable="true"],[role="textbox"][contenteditable=""]')].filter(visible);
  const typeBoxOf = card => byLabel(card, SEL.typeBox, '[role="listbox"]')[0] || null;
  // 질문 카드: 유형 선택 상자가 들어 있는 data-item-id 요소 (바깥 틀 -1 제외)
  const getCards = () => [...document.querySelectorAll(SEL.card)]
    .filter(c => c.getAttribute('data-item-id') !== '-1' && typeBoxOf(c));
  const cardById = id => getCards().find(c => c.getAttribute('data-item-id') === id) || null;
  const idOf = card => card.getAttribute('data-item-id');
  const titleField = card => textboxes(card)[0] || null;
  // 새 질문의 기본 제목 "제목 없는 질문"도 빈 것으로 봅니다
  const isEmptyCard = card => { const t = titleField(card); return !!t && /^(|제목 없는 질문|Untitled Question)$/.test(currentText(t).trim()); };
  // 구글폼은 선택된(활성) 카드에서만 보기 추가·필수 스위치 같은 편집 줄을 보여 줍니다
  async function activate(card, delay) {
    const t = titleField(card);
    if (t) { realClick(t); t.focus(); await sleep(Math.max(150, delay / 2)); }
  }
  // 머리글(양식 제목·설명): 카드 밖에 있는 편집 상자 두 개
  const headerBoxes = () => { const cs = getCards(); return textboxes(document).filter(el => !cs.some(c => c.contains(el))); };
  const valueInputs = card => byLabel(card, SEL.optionValue, 'input').filter(visible);
  const addInput = card => byLabel(card, SEL.optionAdd, 'input').filter(visible)[0] || null;

  /* ===== 한 단계씩 하는 일 ===== */
  async function setType(card, type, delay) {
    const id = idOf(card);
    if (type === 'radio') return card; // 새 질문의 기본값이 객관식
    const box = typeBoxOf(card);
    if (!box) throw new Error('질문 유형 선택칸을 찾지 못했습니다');
    realClick(box);
    await sleep(delay);
    const want = SEL.typeValue[type];
    const item = await waitFor(() => [...document.querySelectorAll('[role="option"][data-value]')]
      .find(el => el.getAttribute('data-value') === want && visible(el) && el.getBoundingClientRect().top >= box.getBoundingClientRect().top - 5));
    if (!item) throw new Error(`질문 유형 "${type}" 항목을 찾지 못했습니다`);
    realClick(item);
    await sleep(delay);
    return cardById(id) || card;
  }

  // "옵션 추가" 칸에 글자를 넣으면, 그 글자를 가진 새 보기가 만들어집니다
  async function addOption(card, label, delay) {
    const id = idOf(card);
    const cur = () => cardById(id) || card;
    const before = valueInputs(cur()).length;
    let add = addInput(cur());
    if (!add) { await activate(cur(), delay); add = await waitFor(() => addInput(cur())); }
    if (!add) throw new Error('"옵션 추가" 칸을 찾지 못했습니다');
    setText(add, label);
    const grew = await waitFor(() => valueInputs(cur()).length > before, 3000);
    if (!grew) throw new Error(`보기 "${label}"가 만들어지지 않았습니다`);
  }

  async function fillOptions(card, q, delay) {
    const id = idOf(card);
    const cur = () => cardById(id) || card;
    const normal = q.options.filter(o => !o.other);
    const other = q.options.some(o => o.other);
    await activate(cur(), delay);
    await sleep(Math.max(400, delay)); // 카드가 펼쳐진 뒤에 입력합니다

    // 2번째 보기부터 "옵션 추가" 칸에 입력해서 만듭니다.
    // ※ 구글폼은 새 보기를 추가할 때 아직 확정되지 않은 첫 번째 보기를 기본값("옵션 1")으로
    //    되돌립니다. 그래서 첫 번째 보기는 맨 마지막에 입력합니다.
    for (let i = 1; i < normal.length; i++) {
      await addOption(cur(), normal[i].label, delay);
      await sleep(Math.max(120, delay / 2));
    }
    if (other) {
      const btn = byLabel(cur(), SEL.otherAdd).filter(visible)[0];
      if (btn) { realClick(btn); await sleep(delay); }
      else await addOption(cur(), '기타', delay); // 버튼이 없으면 일반 보기로 넣습니다
    }

    // 첫 번째 보기: 입력 후 값이 남아 있는지 확인하고, 사라졌으면 다시 입력합니다
    let done = false;
    for (let tries = 0; tries < 4 && !done; tries++) {
      const first = await waitFor(() => valueInputs(cur())[0]);
      if (!first) throw new Error('첫 번째 보기 입력칸을 찾지 못했습니다');
      setText(first, normal[0].label);
      await sleep(300);
      const again = valueInputs(cur())[0];
      done = !!again && again.value === normal[0].label;
    }
    if (!done) throw new Error(`첫 번째 보기 "${normal[0].label}"가 입력되지 않았습니다`);
  }

  async function setRequired(card, delay) {
    await activate(card, delay);
    const sw = byLabel(card, SEL.required, '[role="checkbox"],[role="switch"]').filter(visible)[0];
    if (!sw) return false;
    if (sw.getAttribute('aria-checked') !== 'true') { realClick(sw); await sleep(delay); }
    return true;
  }

  /* ===== 진행 표시 ===== */
  let toastEl = null;
  function toast(msg, kind) {
    if (!toastEl) {
      toastEl = document.createElement('div');
      toastEl.style.cssText = 'position:fixed;top:16px;right:16px;z-index:2147483647;max-width:320px;padding:12px 16px;border-radius:12px;font:600 13px/1.5 system-ui,"Malgun Gothic",sans-serif;color:#fff;box-shadow:0 8px 24px rgba(0,0,0,.25);white-space:pre-line;';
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
    const last = cards[cards.length - 1];
    const info = {
      url: location.href,
      양식제목칸: headerBoxes().length >= 1,
      양식설명칸: headerBoxes().length >= 2,
      질문추가버튼: byLabel(document, SEL.addQuestion).length,
      질문카드수: cards.length,
      질문제목칸: last ? !!titleField(last) : null,
      유형선택칸: last ? !!typeBoxOf(last) : null,
      보기입력칸: last ? valueInputs(last).length : null,
      필수스위치: last ? byLabel(last, SEL.required, '[role="checkbox"],[role="switch"]').length : null
    };
    const missing = Object.entries(info).filter(([k, v]) => v === false || v === 0).map(([k]) => k);
    const ignorable = ['보기입력칸']; // 단답형·장문형 카드에는 보기가 없음
    return { info, missing, ok: missing.every(m => ignorable.includes(m)) };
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
        // 구글폼은 칸을 클릭해서 활성화한 뒤에 입력해야 값을 받아들입니다
        const fillHeader = async (idx, text, name) => {
          const box = headerBoxes()[idx];
          if (!box) { failures.push(`${name}칸을 찾지 못했습니다`); return; }
          realClick(box); box.focus();
          await sleep(300);
          setText(box, text);
          await sleep(Math.max(400, o.delay));
        };
        await fillHeader(0, plan.title, '양식 제목');
        if (plan.description) await fillHeader(1, plan.description, '양식 설명');
      }

      for (let i = 0; i < total; i++) {
        const q = plan.questions[i];
        toast(`입력 중… ${i + 1} / ${total}\n${q.title.slice(0, 40)}`);
        report({ stage: 'working', index: i, total, title: q.title });
        try {
          let card;
          const cs = getCards();
          const last = cs[cs.length - 1];
          if (i === 0 && cs.length === 1 && isEmptyCard(last)) {
            card = last; // 새 폼에 처음부터 있는 빈 질문을 재사용
          } else {
            const known = new Set(cs.map(idOf));
            const btn = await waitFor(() => byLabel(document, SEL.addQuestion).filter(visible)[0]);
            if (!btn) throw new Error('"질문 추가" 버튼을 찾지 못했습니다');
            realClick(btn);
            card = await waitFor(() => getCards().find(c => !known.has(idOf(c))), 6000);
            if (!card) throw new Error('새 질문 카드가 생기지 않았습니다');
          }
          const id = idOf(card);
          await sleep(o.delay);

          const tf = await waitFor(() => titleField(cardById(id) || card));
          if (!tf) throw new Error('질문 제목칸을 찾지 못했습니다');
          setText(tf, q.title);
          await sleep(o.delay);

          card = await setType(cardById(id) || card, q.type, o.delay);
          if (q.type === 'radio' || q.type === 'checkbox') await fillOptions(card, q, o.delay);
          // 엑셀은 질문마다 q.required 를 가지고 있고, md 는 옵션(모두 필수)을 따릅니다
          const needRequired = typeof q.required === 'boolean' ? q.required : (o.required && !q.optional);
          if (needRequired) {
            const ok = await setRequired(cardById(id) || card, o.delay);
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

  window.__jejuFormFiller = { run, diagnose };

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
