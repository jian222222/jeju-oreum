/*
 * 설문지.md 해석기
 * 입력: 마크다운 문자열 → 출력: { title, description, questions[], warnings[] }
 *
 * 지원하는 모양 (docs/설문지.md 형식)
 *   # 제목                       → 양식 제목
 *   (제목 아래 ~ 첫 --- 또는 ## 사이의 글) → 양식 설명
 *   ## 1부. ...                  → 구역 이름 (문항 정보에만 기록)
 *   **Q1. 질문 내용**            → 질문 (### Q1. 형식, Q1. 형식도 인식)
 *   - [ ] 보기                   → 보기 (- 보기 도 인식)
 *   ``` (자유 작성) ```           → 주관식(장문형)
 */
(function (root) {
  'use strict';

  const MULTI_RE = /복수|여러\s*개|모두\s*선택|최대\s*\d+\s*개|다중|중복/;
  const SINGLE_RE = /1\s*개\s*선택|하나만|단일/;
  const OPTIONAL_RE = /비워\s*두|선택\s*사항|\(\s*선택\s*\)/;
  const FREE_RE = /자유\s*(작성|입력|기재|의견)|주관식|서술/;

  const clean = s => String(s).replace(/\*\*(.+?)\*\*/g, '$1').replace(/`/g, '').replace(/\s+/g, ' ').trim();
  const stripNo = s => s.replace(/^\s*Q\s*\d+\s*[.)．:]\s*/i, '').replace(/^\s*\d+\s*[.)]\s+/, '').trim();

  function cleanOption(raw) {
    let label = clean(raw);
    // "기타 (직접 적기: ____)" → 구글폼의 '기타' 옵션으로 처리
    if (/^기타/.test(label)) return { label: '기타', other: true };
    label = label.replace(/_{2,}/g, '').replace(/\(\s*\)/g, '').trim();
    return { label, other: false };
  }

  function finalize(q) {
    const seen = new Set();
    q.options = q.options.filter(o => { const k = o.label; if (!k || seen.has(k)) return false; seen.add(k); return true; });
    q.optional = OPTIONAL_RE.test(q.title);
    if (q.options.length === 0) {
      q.type = q.freeText ? 'paragraph' : 'short';
    } else {
      q.type = (MULTI_RE.test(q.title) && !SINGLE_RE.test(q.title)) ? 'checkbox' : 'radio';
    }
    delete q.freeText;
    return q;
  }

  function parseSurveyMd(text) {
    const lines = String(text || '').replace(/^﻿/, '').replace(/\r\n?/g, '\n').split('\n');
    const result = { title: '', description: '', questions: [], warnings: [] };
    const desc = [];
    let section = '', cur = null, inCode = false, descOpen = true;

    const startQuestion = rawTitle => {
      pushCur();
      cur = { no: result.questions.length + 1, title: stripNo(clean(rawTitle)), section, options: [], freeText: false };
      descOpen = false;
    };
    function pushCur() { if (cur) { result.questions.push(finalize(cur)); cur = null; } }

    for (const raw of lines) {
      const line = raw.trim();

      if (line.startsWith('```')) {
        if (inCode && cur && cur.options.length === 0) cur.freeText = true; // 코드 블록이 닫힐 때
        inCode = !inCode;
        continue;
      }
      if (inCode) { if (cur && FREE_RE.test(line)) cur.freeText = true; continue; }
      if (!line) continue;

      let m;
      if ((m = line.match(/^#\s+(.+)$/))) { if (!result.title) result.title = clean(m[1]); continue; }
      if ((m = line.match(/^##\s+(.+)$/))) { pushCur(); section = clean(m[1]); descOpen = false; continue; }
      if ((m = line.match(/^###\s+(.+)$/))) { startQuestion(m[1]); continue; }
      if (/^[-*_]{3,}$/.test(line)) { pushCur(); descOpen = false; continue; }
      if ((m = line.match(/^\*\*(.+)\*\*$/))) { startQuestion(m[1]); continue; }
      if ((m = line.match(/^Q\s*\d+\s*[.)．:]\s*(.+)$/i))) { startQuestion(line); continue; }

      if ((m = line.match(/^[-*+]\s+(?:\[[ xX]\]\s*)?(.+)$/))) {
        if (cur) cur.options.push(cleanOption(m[1]));
        continue;
      }

      if (cur) { if (FREE_RE.test(line)) cur.freeText = true; continue; }
      if (descOpen && result.title) desc.push(clean(line));
    }
    pushCur();

    result.description = desc.join('\n');
    if (!result.questions.length) result.warnings.push('질문을 찾지 못했습니다. **Q1. 질문** 형식인지 확인해 주세요.');
    result.questions.forEach(q => {
      if (!q.title) result.warnings.push(`Q${q.no}: 질문 내용이 비어 있습니다.`);
      if ((q.type === 'radio' || q.type === 'checkbox') && q.options.length < 2) result.warnings.push(`Q${q.no}: 보기가 2개 미만입니다.`);
    });
    return result;
  }

  root.parseSurveyMd = parseSurveyMd;
  if (typeof module !== 'undefined' && module.exports) module.exports = { parseSurveyMd };
})(typeof window !== 'undefined' ? window : globalThis);
