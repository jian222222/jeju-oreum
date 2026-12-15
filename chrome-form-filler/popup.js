(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const TYPE_NAME = { radio: '객관식', checkbox: '체크박스', paragraph: '장문형', short: '단답형' };
  // 실제 편집 주소: /forms/d/ID/edit 또는 /forms/u/0/d/ID/edit (계정 번호 포함), 새 폼: /forms/create
  const EDIT_URL = /^https:\/\/docs\.google\.com\/forms\/(u\/\d+\/)?(d\/[^/]+\/edit|create)/;
  let plan = null;

  function setStatus(msg, kind) { const s = $('status'); s.textContent = msg || ''; s.className = 'status' + (kind ? ' ' + kind : ''); }
  function showFails(list) { $('fails').innerHTML = (list || []).map(f => `<li>${esc(f)}</li>`).join(''); }
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function render() {
    const has = plan && plan.questions.length > 0;
    $('summary').hidden = !plan; $('opts').hidden = !has;
    $('start').disabled = !has; $('diag').disabled = false;
    if (!plan) return;
    $('sumTitle').textContent = plan.title || '(제목 없음)';
    $('sumCount').textContent = `질문 ${plan.questions.length}개`;
    $('list').innerHTML = plan.questions.map(q =>
      `<li><span class="badge ${q.type}">${TYPE_NAME[q.type]}</span>${esc(q.title)}${q.options.length ? ` <span style="color:#6d7b85">(보기 ${q.options.length})</span>` : ''}</li>`).join('');
    $('warn').innerHTML = plan.warnings.map(w => `<li>${esc(w)}</li>`).join('');
  }

  async function loadFile(file) {
    if (!file) return;
    try {
      if (/\.xlsx$/i.test(file.name)) {
        plan = await window.parseSurveyXlsx(await file.arrayBuffer());
      } else if (/\.(md|markdown|txt)$/i.test(file.name)) {
        plan = window.parseSurveyMd(await file.text());
        plan.source = 'md';
      } else {
        throw new Error('엑셀(.xlsx) 또는 설문지.md 파일을 올려 주세요. (.xls 는 .xlsx 로 저장해 주세요)');
      }
      $('dropText').textContent = `📄 ${file.name}`;
      $('reqWrap').hidden = plan.source === 'xlsx'; // 엑셀은 ‘필수’ 칸을 그대로 따름
      setStatus(plan.questions.length ? '파일을 읽었습니다. 아래 내용이 맞는지 확인하세요.' : '질문을 찾지 못했습니다.', plan.questions.length ? 'ok' : 'err');
      showFails([]); render();
    } catch (e) {
      plan = null; render();
      setStatus(e.message || '파일을 읽지 못했습니다.', 'err');
    }
  }

  // 버전 표시, 엑셀 양식 다운로드
  try { $('ver').textContent = 'v' + chrome.runtime.getManifest().version; } catch (e) { /* 확장프로그램 밖에서 열었을 때 */ }
  $('dl').addEventListener('click', async () => {
    try {
      const bytes = await window.buildSurveyTemplate();
      const url = URL.createObjectURL(new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
      const a = document.createElement('a'); a.href = url; a.download = '설문지_양식.xlsx';
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
      setStatus('설문지_양식.xlsx 를 내려받았습니다. 작성한 뒤 아래에 올려 주세요.', 'ok');
    } catch (e) { setStatus('양식을 만들지 못했습니다: ' + e.message, 'err'); }
  });

  $('file').addEventListener('change', e => loadFile(e.target.files[0]));
  const drop = $('drop');
  ['dragenter', 'dragover'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.add('over'); }));
  ['dragleave', 'drop'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.remove('over'); }));
  drop.addEventListener('drop', e => loadFile(e.dataTransfer.files[0]));

  async function activeFormTab() {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab || !EDIT_URL.test(tab.url || '')) throw new Error('구글폼 편집 화면(docs.google.com/forms/…/edit)을 연 탭에서 사용해 주세요.');
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['content.js'] });
    return tab;
  }

  $('diag').addEventListener('click', async () => {
    try {
      setStatus('화면을 점검하는 중…'); showFails([]);
      const tab = await activeFormTab();
      const res = await chrome.tabs.sendMessage(tab.id, { type: 'FORM_FILL_DIAG' });
      const lines = Object.entries(res.info).filter(([k]) => k !== 'url').map(([k, v]) => `${k}: ${v === true ? '찾음' : v === false ? '못 찾음' : v}`);
      setStatus(res.ok ? '화면 구조가 예상과 같습니다.' : `못 찾은 항목: ${res.missing.join(', ')}`, res.ok ? 'ok' : 'err');
      showFails(res.ok ? [] : lines);
    } catch (e) { setStatus(e.message, 'err'); }
  });

  $('start').addEventListener('click', async () => {
    try {
      if (!plan || !plan.questions.length) return;
      setStatus('시작합니다… 구글폼 화면을 건드리지 말고 기다려 주세요.'); showFails([]);
      $('start').disabled = true;
      const tab = await activeFormTab();
      const opts = { delay: Number($('optSpeed').value), required: $('optRequired').checked, setHeader: $('optHeader').checked };
      await chrome.tabs.sendMessage(tab.id, { type: 'FORM_FILL_START', plan, opts });
    } catch (e) { setStatus(e.message, 'err'); $('start').disabled = false; }
  });

  chrome.runtime.onMessage.addListener(msg => {
    if (!msg || msg.type !== 'FORM_FILL_PROGRESS') return;
    if (msg.stage === 'working') setStatus(`입력 중… ${msg.index + 1} / ${msg.total}  ${msg.title.slice(0, 24)}`);
    if (msg.stage === 'done') {
      $('start').disabled = false;
      setStatus(msg.ok ? `완료! 질문 ${msg.total}개를 입력했습니다. 구글폼에서 내용을 확인해 주세요.` : `끝났지만 문제가 ${msg.failures.length}건 있습니다.`, msg.ok ? 'ok' : 'err');
      showFails(msg.failures);
    }
  });
})();
