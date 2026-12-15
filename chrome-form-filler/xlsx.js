/*
 * 엑셀(.xlsx) 양식 만들기 + 읽기  (외부 라이브러리 없이 동작)
 *   window.buildSurveyTemplate()        → Promise<Uint8Array>   (내려받을 양식 파일)
 *   window.parseSurveyXlsx(arrayBuffer) → Promise<plan>          (올린 엑셀을 해석)
 *   window.__zip                        → 시험용 (zipWrite / zipRead)
 *
 * 엑셀 양식 구조 ("설문" 시트)
 *   1행  양식 제목 | (값)
 *   2행  양식 설명 | (값)
 *   4행  머리글: 번호 | 질문 | 유형 | 필수 | 보기1 … 보기10 | 기타
 *   5행~ 질문 한 줄에 하나
 */
(function (root) {
  'use strict';

  const TYPE_LABELS = ['객관식', '체크박스', '장문형', '단답형'];
  const MAX_OPTIONS = 10;
  const HEADERS = ['번호', '질문', '유형', '필수'].concat(Array.from({ length: MAX_OPTIONS }, (_, i) => `보기${i + 1}`), ['기타']);

  /* ===== ZIP (xlsx는 zip 파일입니다) ===== */
  const enc = new TextEncoder();
  const dec = new TextDecoder('utf-8');
  const CRC_TABLE = (() => {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
    return t;
  })();
  function crc32(buf) {
    let c = 0xFFFFFFFF;
    for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 255] ^ (c >>> 8);
    return (c ^ 0xFFFFFFFF) >>> 0;
  }
  async function streamBytes(bytes, Stream, format) {
    const s = new Blob([bytes]).stream().pipeThrough(new Stream(format));
    return new Uint8Array(await new Response(s).arrayBuffer());
  }

  // files: [{ name, data: Uint8Array }]   deflate=true 이면 압축해서 저장
  async function zipWrite(files, deflate) {
    const chunks = [], central = [];
    let offset = 0;
    for (const f of files) {
      const nameB = enc.encode(f.name);
      const crc = crc32(f.data), usize = f.data.length;
      const body = deflate ? await streamBytes(f.data, CompressionStream, 'deflate-raw') : f.data;
      const method = deflate ? 8 : 0, csize = body.length;
      const lh = new DataView(new ArrayBuffer(30));
      lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x0800, true);
      lh.setUint16(8, method, true); lh.setUint16(10, 0, true); lh.setUint16(12, 0x5C21, true);
      lh.setUint32(14, crc, true); lh.setUint32(18, csize, true); lh.setUint32(22, usize, true);
      lh.setUint16(26, nameB.length, true); lh.setUint16(28, 0, true);
      chunks.push(new Uint8Array(lh.buffer), nameB, body);

      const ch = new DataView(new ArrayBuffer(46));
      ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true); ch.setUint16(8, 0x0800, true);
      ch.setUint16(10, method, true); ch.setUint16(12, 0, true); ch.setUint16(14, 0x5C21, true);
      ch.setUint32(16, crc, true); ch.setUint32(20, csize, true); ch.setUint32(24, usize, true);
      ch.setUint16(28, nameB.length, true); ch.setUint32(42, offset, true);
      central.push(new Uint8Array(ch.buffer), nameB);
      offset += 30 + nameB.length + csize;
    }
    const cdSize = central.reduce((n, c) => n + c.length, 0);
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
    end.setUint32(12, cdSize, true); end.setUint32(16, offset, true);
    const all = [...chunks, ...central, new Uint8Array(end.buffer)];
    const out = new Uint8Array(all.reduce((n, c) => n + c.length, 0));
    let p = 0; for (const c of all) { out.set(c, p); p += c.length; }
    return out;
  }

  // 반환: { 파일이름: () => Promise<Uint8Array> }
  function zipRead(buffer) {
    const u8 = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
    const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    let eocd = -1;
    for (let i = u8.length - 22; i >= Math.max(0, u8.length - 65557); i--) { if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; } }
    if (eocd < 0) throw new Error('엑셀(.xlsx) 파일이 아닙니다. 양식을 내려받아 작성한 파일을 올려 주세요.');
    const count = dv.getUint16(eocd + 10, true);
    let p = dv.getUint32(eocd + 16, true);
    const entries = {};
    for (let i = 0; i < count; i++) {
      if (dv.getUint32(p, true) !== 0x02014b50) throw new Error('엑셀 파일 구조를 읽을 수 없습니다.');
      const method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true);
      const nLen = dv.getUint16(p + 28, true), eLen = dv.getUint16(p + 30, true), cLen = dv.getUint16(p + 32, true);
      const local = dv.getUint32(p + 42, true);
      const name = dec.decode(u8.subarray(p + 46, p + 46 + nLen));
      entries[name] = async () => {
        const start = local + 30 + dv.getUint16(local + 26, true) + dv.getUint16(local + 28, true);
        const data = u8.subarray(start, start + csize);
        if (method === 0) return data;
        if (method === 8) return streamBytes(data, DecompressionStream, 'deflate-raw');
        throw new Error('지원하지 않는 압축 방식입니다.');
      };
      p += 46 + nLen + eLen + cLen;
    }
    return entries;
  }

  /* ===== 양식 파일 만들기 ===== */
  const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const colName = i => { let s = '', n = i + 1; while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; };
  const XML_HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';

  function makeSheet(rows, sst, extra) {
    // rows: [ [ {v, s} | null, ... ], ... ]
    const sd = rows.map((cells, r) => {
      const cs = cells.map((c, ci) => {
        if (!c) return '';
        const ref = colName(ci) + (r + 1), s = c.s != null ? ` s="${c.s}"` : '';
        if (c.v == null || c.v === '') return `<c r="${ref}"${s}/>`;
        if (typeof c.v === 'number') return `<c r="${ref}"${s}><v>${c.v}</v></c>`;
        let idx = sst.map.get(c.v);
        if (idx === undefined) { idx = sst.list.length; sst.list.push(c.v); sst.map.set(c.v, idx); }
        return `<c r="${ref}"${s} t="s"><v>${idx}</v></c>`;
      }).join('');
      return `<row r="${r + 1}"${rows.heights && rows.heights[r] ? ` ht="${rows.heights[r]}" customHeight="1"` : ''}>${cs}</row>`;
    }).join('');
    return `${XML_HEAD}<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${extra.head || ''}<sheetData>${sd}</sheetData>${extra.tail || ''}</worksheet>`;
  }

  async function buildSurveyTemplate() {
    const sst = { list: [], map: new Map() };
    const HDR = 1, LABEL = 2, INPUT = 3, BODY = 4;
    const cell = (v, s) => ({ v, s });

    // --- 설문 시트 ---
    const sample = [
      { q: '연령대를 선택해 주세요.', t: '객관식', req: 'O', opts: ['10대', '20대', '30대', '40대', '50대', '60대 이상'], other: '' },
      { q: '이동하면서 불편했던 점이 있었다면 무엇인가요? (최대 2개 선택)', t: '체크박스', req: 'O', opts: ['대중교통 배차 간격이 김', '택시가 잘 잡히지 않음', '주차가 어려웠음', '불편했던 점이 없었음'], other: 'O' },
      { q: '불편하거나 아쉬웠던 순간을 자유롭게 적어 주세요. (없다면 비워 두셔도 됩니다)', t: '장문형', req: 'X', opts: [], other: '' }
    ];
    const rows = [];
    rows.push([cell('양식 제목', LABEL), cell('제주 여행 경험 설문지', INPUT)]);
    rows.push([cell('양식 설명', LABEL), cell('제주를 여행하면서 겪은 경험을 알아보기 위한 설문입니다.', INPUT)]);
    rows.push([]);
    rows.push(HEADERS.map(h => cell(h, HDR)));
    for (let i = 0; i < 60; i++) {
      const s = sample[i];
      const line = [];
      for (let c = 0; c < HEADERS.length; c++) {
        let v = null;
        if (s) {
          if (c === 0) v = i + 1; else if (c === 1) v = s.q; else if (c === 2) v = s.t; else if (c === 3) v = s.req;
          else if (c >= 4 && c < 4 + MAX_OPTIONS) v = s.opts[c - 4] || null; else if (c === 4 + MAX_OPTIONS) v = s.other || null;
        }
        line.push(cell(v, BODY));
      }
      rows.push(line);
    }
    rows.heights = { 3: 24 }; // 4행(머리글) 높이
    const widths = [8, 52, 12, 8].concat(Array.from({ length: MAX_OPTIONS }, () => 22), [10]);
    const cols = '<cols>' + widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('') + '</cols>';
    const dv = [['C5:C204', `"${TYPE_LABELS.join(',')}"`], ['D5:D204', '"O,X"'], [`${colName(4 + MAX_OPTIONS)}5:${colName(4 + MAX_OPTIONS)}204`, '"O"']]
      .map(([sq, f]) => `<dataValidation type="list" allowBlank="1" showErrorMessage="1" errorTitle="선택해 주세요" error="목록에 있는 값만 쓸 수 있습니다." sqref="${sq}"><formula1>${esc(f)}</formula1></dataValidation>`).join('');
    const sheet1 = makeSheet(rows, sst, {
      head: '<sheetViews><sheetView workbookViewId="0" tabSelected="1"><pane ySplit="4" topLeftCell="A5" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="B5" sqref="B5"/></sheetView></sheetViews><sheetFormatPr defaultRowHeight="18"/>' + cols,
      tail: `<dataValidations count="3">${dv}</dataValidations>`
    });

    // --- 작성 방법 시트 ---
    const guide = [
      '■ 작성 방법',
      '1. "설문" 시트의 노란 칸에 양식 제목과 설명을 씁니다. (설명은 비워도 됩니다)',
      '2. 5행부터 질문을 한 줄에 하나씩 씁니다. 예시 3줄은 지우거나 덮어써서 쓰세요.',
      '3. 유형: 객관식(하나만 선택) / 체크박스(여러 개 선택) / 장문형(긴 글) / 단답형(짧은 글) 중에서 고릅니다.',
      '4. 필수: O 이면 꼭 답해야 하는 질문, X 이면 선택 질문입니다.',
      '5. 보기1~보기10: 객관식·체크박스일 때 보기를 한 칸에 하나씩 씁니다. (최소 2개)',
      '6. 기타: O 를 쓰면 마지막에 "기타(직접 입력)" 보기가 추가됩니다.',
      '7. 장문형·단답형은 보기 칸을 비워 둡니다.',
      '8. 질문은 최대 60개까지 시험했습니다. 줄 사이에 빈 줄을 두어도 건너뛰고 읽습니다.',
      '9. 저장한 뒤 크롬 확장프로그램에서 이 파일을 올리면 구글폼에 자동으로 입력됩니다.',
      '',
      '※ 머리글(4행)의 이름은 바꾸지 마세요. 열 순서는 바뀌어도 이름으로 찾아 읽습니다.'
    ].map((t, i) => [cell(t, i === 0 ? LABEL : null)]);
    const sheet2 = makeSheet(guide, sst, { head: '<sheetFormatPr defaultRowHeight="20"/><cols><col min="1" max="1" width="110" customWidth="1"/></cols>' });

    const sstXml = `${XML_HEAD}<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="${sst.list.length}" uniqueCount="${sst.list.length}">${sst.list.map(t => `<si><t xml:space="preserve">${esc(t)}</t></si>`).join('')}</sst>`;
    const styles = `${XML_HEAD}<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<fonts count="3"><font><sz val="11"/><name val="맑은 고딕"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="맑은 고딕"/></font><font><b/><sz val="11"/><name val="맑은 고딕"/></font></fonts>
<fills count="4"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF19B3A6"/><bgColor indexed="64"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFFFF4D6"/><bgColor indexed="64"/></patternFill></fill></fills>
<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left style="thin"><color rgb="FFBBBBBB"/></left><right style="thin"><color rgb="FFBBBBBB"/></right><top style="thin"><color rgb="FFBBBBBB"/></top><bottom style="thin"><color rgb="FFBBBBBB"/></bottom><diagonal/></border></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="5"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
<xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>
<xf numFmtId="0" fontId="2" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1"/>
<xf numFmtId="0" fontId="0" fillId="3" borderId="1" xfId="0" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>
<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf></cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;
    const wb = `${XML_HEAD}<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><bookViews><workbookView/></bookViews><sheets><sheet name="설문" sheetId="1" r:id="rId1"/><sheet name="작성 방법" sheetId="2" r:id="rId2"/></sheets></workbook>`;
    const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
    const wbRels = `${XML_HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${R}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${R}/worksheet" Target="worksheets/sheet2.xml"/><Relationship Id="rId3" Type="${R}/styles" Target="styles.xml"/><Relationship Id="rId4" Type="${R}/sharedStrings" Target="sharedStrings.xml"/></Relationships>`;
    const rootRels = `${XML_HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${R}/officeDocument" Target="xl/workbook.xml"/></Relationships>`;
    const ct = `${XML_HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/><Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/></Types>`;

    const f = (name, text) => ({ name, data: enc.encode(text) });
    return zipWrite([
      f('[Content_Types].xml', ct), f('_rels/.rels', rootRels), f('xl/workbook.xml', wb), f('xl/_rels/workbook.xml.rels', wbRels),
      f('xl/styles.xml', styles), f('xl/sharedStrings.xml', sstXml), f('xl/worksheets/sheet1.xml', sheet1), f('xl/worksheets/sheet2.xml', sheet2)
    ], false);
  }

  /* ===== 올린 엑셀 읽기 ===== */
  const parseXml = text => {
    const doc = new DOMParser().parseFromString(text, 'application/xml');
    if (doc.getElementsByTagName('parsererror').length) throw new Error('엑셀 안의 내용을 읽을 수 없습니다.');
    return doc;
  };
  const textOf = el => [...el.getElementsByTagName('t')].map(t => t.textContent).join('');
  const colIndex = ref => { const m = /^([A-Z]+)/.exec(ref); let n = 0; for (const ch of m[1]) n = n * 26 + (ch.charCodeAt(0) - 64); return n - 1; };
  const norm = s => String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
  const YES = /^(o|ㅇ|y|yes|true|1|예|네|필수|✔|✓|v)$/i;

  async function parseSurveyXlsx(buffer) {
    const zip = zipRead(buffer);
    const get = async n => (zip[n] ? dec.decode(await zip[n]()) : null);
    const wbText = await get('xl/workbook.xml');
    if (!wbText) throw new Error('엑셀(.xlsx) 파일이 아닙니다. 양식을 내려받아 작성한 파일을 올려 주세요.');

    // 시트 찾기: 이름이 "설문"(또는 "설문지")인 시트, 없으면 첫 번째 시트
    const wb = parseXml(wbText);
    const rels = parseXml((await get('xl/_rels/workbook.xml.rels')) || '<Relationships/>');
    const relMap = {}; [...rels.getElementsByTagName('Relationship')].forEach(r => { relMap[r.getAttribute('Id')] = r.getAttribute('Target'); });
    const sheets = [...wb.getElementsByTagName('sheet')].map(s => ({ name: s.getAttribute('name'), rid: s.getAttribute('r:id') || s.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id') }));
    const pick = sheets.find(s => /^설문지?$/.test(norm(s.name))) || sheets[0];
    if (!pick) throw new Error('시트를 찾지 못했습니다.');
    let target = relMap[pick.rid] || 'worksheets/sheet1.xml';
    target = target.replace(/^\//, '').replace(/^xl\//, '');
    const sheetText = await get('xl/' + target);
    if (!sheetText) throw new Error(`"${pick.name}" 시트를 읽지 못했습니다.`);

    const sstText = await get('xl/sharedStrings.xml');
    const sst = sstText ? [...parseXml(sstText).getElementsByTagName('si')].map(textOf) : [];

    // 표를 2차원 배열로
    const grid = [];
    [...parseXml(sheetText).getElementsByTagName('row')].forEach(row => {
      const r = parseInt(row.getAttribute('r'), 10) - 1, line = [];
      [...row.getElementsByTagName('c')].forEach(c => {
        const ref = c.getAttribute('r'); if (!ref) return;
        const t = c.getAttribute('t'), vEl = c.getElementsByTagName('v')[0];
        let val = '';
        if (t === 's') val = vEl ? sst[parseInt(vEl.textContent, 10)] || '' : '';
        else if (t === 'inlineStr') val = textOf(c);
        else val = vEl ? vEl.textContent : '';
        line[colIndex(ref)] = norm(val);
      });
      grid[r] = line;
    });

    const plan = { title: '', description: '', questions: [], warnings: [], source: 'xlsx' };
    // 양식 제목·설명 (머리글 위쪽에서 찾기)
    let headerRow = -1;
    for (let r = 0; r < grid.length; r++) {
      const line = grid[r] || [];
      const a = norm(line[0]).replace(/\s/g, '');
      if (a === '양식제목') plan.title = norm(line[1]);
      else if (a === '양식설명') plan.description = String(line[1] || '');
      if (line.some(v => norm(v) === '질문') && line.some(v => norm(v) === '유형')) { headerRow = r; break; }
    }
    if (headerRow < 0) throw new Error('머리글(번호·질문·유형·필수·보기…)을 찾지 못했습니다. 내려받은 양식을 그대로 사용해 주세요.');

    const head = grid[headerRow]; const col = {}; const optCols = [];
    head.forEach((h, i) => {
      const n = norm(h).replace(/\s/g, '');
      if (n === '질문') col.q = i; else if (n === '유형') col.t = i; else if (n === '필수') col.req = i;
      else if (n === '기타') col.other = i; else if (/^보기\d+$/.test(n)) optCols.push({ i, k: parseInt(n.slice(2), 10) });
    });
    optCols.sort((a, b) => a.k - b.k);
    if (col.q == null) throw new Error('"질문" 열을 찾지 못했습니다.');

    for (let r = headerRow + 1; r < grid.length; r++) {
      const line = grid[r]; if (!line) continue;
      const title = norm(line[col.q]); if (!title) continue;
      const no = plan.questions.length + 1;
      const tRaw = norm(line[col.t]); const seen = new Set(); const options = [];
      optCols.forEach(({ i }) => { const v = norm(line[i]); if (v && !seen.has(v)) { seen.add(v); options.push({ label: v, other: false }); } });
      if (col.other != null && YES.test(norm(line[col.other]))) options.push({ label: '기타', other: true });

      let type;
      if (/체크|복수|다중|checkbox/i.test(tRaw)) type = 'checkbox';
      else if (/객관|라디오|단일|radio|choice/i.test(tRaw)) type = 'radio';
      else if (/장문|주관|서술|paragraph/i.test(tRaw)) type = 'paragraph';
      else if (/단답|short/i.test(tRaw)) type = 'short';
      else { type = options.length ? 'radio' : 'short'; plan.warnings.push(`질문 ${no}: 유형 "${tRaw || '(비어 있음)'}"을 알 수 없어 ${type === 'radio' ? '객관식' : '단답형'}으로 처리했습니다.`); }
      if ((type === 'paragraph' || type === 'short') && options.length) { plan.warnings.push(`질문 ${no}: ${type === 'paragraph' ? '장문형' : '단답형'}에는 보기를 쓰지 않아 무시했습니다.`); options.length = 0; }
      if ((type === 'radio' || type === 'checkbox') && options.length < 2) plan.warnings.push(`질문 ${no}: 보기가 2개 미만입니다.`);
      const required = col.req != null ? YES.test(norm(line[col.req])) : false;
      plan.questions.push({ no, title, type, options, required, optional: !required, section: '' });
    }
    if (!plan.questions.length) plan.warnings.push('질문을 찾지 못했습니다. 5행부터 "질문" 칸에 내용을 써 주세요.');
    return plan;
  }

  root.buildSurveyTemplate = buildSurveyTemplate;
  root.parseSurveyXlsx = parseSurveyXlsx;
  root.__zip = { zipWrite, zipRead, crc32 };
})(typeof window !== 'undefined' ? window : globalThis);
