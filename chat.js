/* 오름 도우미 대화창 (챗봇)
 * - 모든 화면에서 오른쪽 아래에 동그란 대화 버튼을 띄웁니다. 화면을 옮겨도 대화와 열림 상태가 이어집니다.
 * - 설정은 config.js의 chat 한 곳에서만 바꿉니다. (키·비밀번호는 절대 적지 않습니다.)
 * - 요청 형식: { version:1, system, history:[{role,content}], question }  /  답 형식: { version:1, answer }
 */
(function () {
  if (window.__ocLoaded) return;
  window.__ocLoaded = true;

  var cfg = (window.JEJU_CONFIG && window.JEJU_CONFIG.chat) || {};
  var mode = cfg.mode || "off";
  var KEY = "jeju-oreum-chat";
  var GREETING = "안녕하세요, 오름 도우미예요. 궁금한 오름을 물어보세요.";
  var MSG = {
    off: "지금은 대화가 연결되어 있지 않아요.",
    fail: "지금은 답을 가져오지 못했어요. 잠시 뒤에 다시 물어봐 주세요.",
    timeout: "답이 너무 늦어져서 멈췄어요. 잠시 뒤에 다시 물어봐 주세요.",
    bad: "답을 읽지 못했어요. 잠시 뒤에 다시 물어봐 주세요."
  };

  // ---- 저장된 상태(같은 탭에서 화면을 옮겨도 유지) ----
  var state = { open: false, msgs: [] };
  try { var s = JSON.parse(sessionStorage.getItem(KEY) || "null"); if (s && Array.isArray(s.msgs)) state = s; } catch (e) {}
  function save() { try { sessionStorage.setItem(KEY, JSON.stringify(state)); } catch (e) {} }

  // ---- 화면 ----
  var css = [
    "#oc-fab{position:fixed;right:16px;bottom:16px;width:56px;height:56px;border-radius:50%;border:0;background:#1F7A8C;color:#fff;cursor:pointer;z-index:2147483000;display:flex;align-items:center;justify-content:center;box-shadow:0 6px 18px rgba(31,41,51,.28);padding:0}",
    "#oc-fab:hover{background:#14506b}",
    "#oc-fab svg{width:28px;height:28px}",
    "#oc-panel{position:fixed;right:16px;bottom:84px;width:344px;height:min(500px,calc(100vh - 110px));background:#fff;border:1px solid #d5dde0;border-radius:18px;box-shadow:0 14px 40px rgba(31,41,51,.24);z-index:2147483000;display:flex;flex-direction:column;overflow:hidden;font-family:'Apple SD Gothic Neo','Malgun Gothic','Noto Sans KR',sans-serif;color:#1F2933;line-height:1.55;word-break:keep-all}",
    "#oc-panel[hidden]{display:none}",
    "#oc-panel header{display:flex;align-items:center;justify-content:space-between;padding:10px 12px 10px 14px;background:#1F7A8C;color:#fff}",
    "#oc-panel .oc-t{display:flex;align-items:center;gap:8px;font-weight:700;font-size:1rem}",
    "#oc-panel .oc-t svg{width:30px;height:28px;background:#fff;border-radius:50%;padding:2px}",
    "#oc-close{width:44px;height:44px;margin:-6px -4px -6px 0;border:0;background:none;color:#fff;cursor:pointer;display:flex;align-items:center;justify-content:center;border-radius:10px}",
    "#oc-close:hover{background:rgba(255,255,255,.16)}",
    "#oc-close svg{width:20px;height:20px}",
    "#oc-log{flex:1;overflow-y:auto;padding:14px 12px;background:#F4F7F8;display:flex;flex-direction:column;gap:10px}",
    ".oc-b{max-width:84%;padding:9px 13px;border-radius:16px;font-size:.96rem;white-space:pre-wrap;overflow-wrap:anywhere}",
    ".oc-b.bot{align-self:flex-start;background:#fff;border:1px solid #d5dde0;border-bottom-left-radius:5px}",
    ".oc-b.me{align-self:flex-end;background:#1F7A8C;color:#fff;border-bottom-right-radius:5px}",
    ".oc-b.wait{color:#52606d}",
    ".oc-b.wait i{display:inline-block;width:4px;height:4px;margin-left:3px;border-radius:50%;background:#1F7A8C;animation:oc-bl 1.2s infinite}",
    ".oc-b.wait i:nth-child(2){animation-delay:.2s}.oc-b.wait i:nth-child(3){animation-delay:.4s}",
    "@keyframes oc-bl{0%,100%{opacity:.25}50%{opacity:1}}",
    "@media (prefers-reduced-motion:reduce){.oc-b.wait i{animation:none;opacity:.7}}",
    ".oc-course{align-self:stretch;display:flex;flex-direction:column;gap:8px}",
    ".oc-sum{font-size:.88rem;color:#14506b;background:#e3f1f4;border-radius:10px;padding:7px 10px;font-weight:700}",
    ".oc-card{display:flex;gap:10px;background:#fff;border:1px solid #d5dde0;border-left:4px solid #1F7A8C;border-radius:12px;padding:10px 12px}",
    ".oc-n{flex:none;width:26px;height:26px;border-radius:50%;background:#1F7A8C;color:#fff;font-weight:700;display:flex;align-items:center;justify-content:center;font-size:.9rem}",
    ".oc-cb strong{font-size:1rem}.oc-meta{font-size:.85rem;color:#52606d;margin-top:2px}.oc-why{font-size:.92rem;margin-top:4px}",
    ".oc-src{font-size:.8rem;color:#52606d}",
    ".oc-opts{display:flex;flex-wrap:wrap;gap:8px}",
    ".oc-opt{min-height:44px;padding:0 16px;border-radius:22px;border:2px solid #1F7A8C;background:#fff;color:#14506b;font:inherit;font-weight:700;cursor:pointer}",
    ".oc-opt:hover:not(:disabled){background:#e3f1f4}.oc-opt.on{background:#1F7A8C;color:#fff}.oc-opt:disabled:not(.on){opacity:.45;cursor:default}",
    ".oc-act{display:flex;gap:8px}.oc-act button{flex:1;min-height:44px;border-radius:12px;font:inherit;font-weight:700;cursor:pointer}",
    ".oc-ok{border:0;background:#E07A1F;color:#1F2933}.oc-ch{border:2px solid #1F7A8C;background:#fff;color:#14506b}",
    ".oc-done{flex:1;text-align:center;padding:10px;border-radius:12px;background:#e3f1f4;color:#14506b;font-weight:700}",
    "#oc-form{display:flex;gap:8px;padding:10px;border-top:1px solid #d5dde0;background:#fff}",
    "#oc-input{flex:1;min-width:0;min-height:46px;padding:0 12px;border:2px solid #d5dde0;border-radius:12px;font:inherit;font-size:1rem;color:#1F2933}",
    "#oc-input:focus{outline:none;border-color:#1F7A8C}",
    "#oc-send{min-height:46px;padding:0 16px;border:0;border-radius:12px;background:#1F7A8C;color:#fff;font:inherit;font-weight:700;cursor:pointer}",
    "#oc-send:disabled{background:#aebcc2;cursor:not-allowed}",
    "#oc-fab:focus-visible,#oc-close:focus-visible,#oc-send:focus-visible{outline:3px solid #E07A1F;outline-offset:2px}",
    "@media (max-width:600px){#oc-panel{left:8px;right:8px;top:8px;bottom:80px;width:auto;height:auto;border-radius:16px}}"
  ].join("\n");
  var st = document.createElement("style"); st.textContent = css; document.head.appendChild(st);

  var ICON_CHAT = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20.5l1.5-4.6A8 8 0 1 1 21 12Z"/><circle cx="8.5" cy="12" r=".6" fill="currentColor"/><circle cx="12" cy="12" r=".6" fill="currentColor"/><circle cx="15.5" cy="12" r=".6" fill="currentColor"/></svg>';
  var ICON_X = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M5 5l14 14M19 5L5 19"/></svg>';
  var DAMI = '<svg viewBox="-5 0 130 110" aria-hidden="true"><path d="M12 74 C8 40 34 14 62 16 C92 18 114 42 108 76 C104 96 84 104 60 104 C36 104 16 96 12 74Z" fill="#8a949c"/><path d="M60 16 C58 4 70 0 80 4 C78 14 70 18 60 16Z" fill="#1F7A8C"/><ellipse cx="42" cy="62" rx="9" ry="10.5" fill="#1F2933"/><ellipse cx="80" cy="62" rx="9" ry="10.5" fill="#1F2933"/><circle cx="45" cy="58" r="3.4" fill="#fff"/><circle cx="83" cy="58" r="3.4" fill="#fff"/><path d="M52 78 Q61 86 70 78" stroke="#1F2933" stroke-width="3.5" fill="none" stroke-linecap="round"/></svg>';

  var fab = document.createElement("button");
  fab.id = "oc-fab"; fab.type = "button"; fab.innerHTML = ICON_CHAT;
  fab.setAttribute("aria-label", "오름 도우미 열기"); fab.setAttribute("aria-expanded", "false"); fab.setAttribute("aria-controls", "oc-panel");

  var panel = document.createElement("section");
  panel.id = "oc-panel"; panel.hidden = true; panel.setAttribute("role", "dialog"); panel.setAttribute("aria-label", "오름 도우미");
  panel.innerHTML =
    '<header><div class="oc-t">' + DAMI + '<span>오름 도우미</span></div><button id="oc-close" type="button" aria-label="대화창 닫기">' + ICON_X + '</button></header>' +
    '<div id="oc-log" role="log" aria-live="polite" aria-label="대화 내용"></div>' +
    '<form id="oc-form" autocomplete="off"><input id="oc-input" type="text" maxlength="200" placeholder="궁금한 오름을 물어보세요" aria-label="질문 입력"><button id="oc-send" type="submit">보내기</button></form>';

  document.body.appendChild(panel);
  document.body.appendChild(fab);
  // 화면 아래 내용이 버튼에 가리지 않게 여백을 둡니다(.app이 있는 화면은 자체 여백을 가집니다).
  if (!document.querySelector(".app")) document.body.style.paddingBottom = "80px";

  var log = panel.querySelector("#oc-log"), form = panel.querySelector("#oc-form"),
      input = panel.querySelector("#oc-input"), send = panel.querySelector("#oc-send"),
      closeBtn = panel.querySelector("#oc-close");
  var busy = false;

  function bubble(role, text, extraClass) {
    var d = document.createElement("div");
    d.className = "oc-b " + (role === "me" ? "me" : "bot") + (extraClass ? " " + extraClass : "");
    d.textContent = text;
    log.appendChild(d); log.scrollTop = log.scrollHeight;
    return d;
  }
  function addMsg(role, text, greet, course, extra) {
    var m = { role: role, text: text, greet: !!greet };
    if (course) m.course = course;
    if (extra) for (var k in extra) m[k] = extra[k];
    state.msgs.push(m);
    if (state.msgs.length > 40) state.msgs.splice(0, state.msgs.length - 40);
    save(); return show(m);
  }

  // ---- 코스 카드 ----
  var dataP = null;
  function loadData() {
    if (dataP) return dataP;
    dataP = fetch(cfg.dataPath || "oreums.json", { cache: "no-store" }).then(function (r) { return r.json(); })
      .then(function (j) { return j.oreums || []; }).catch(function () { dataP = null; return []; });
    return dataP;
  }
  // AI가 준 코스를 저장된 오름 정보로 다시 확인해서 카드로 만듭니다. 시간·난이도는 AI가 아니라 저장된 값을 쓰고, '확인 필요' 값은 값 대신 '확인 필요'라고 적습니다.
  function buildCourse(raw, list, source) {
    if (!raw || !Array.isArray(raw.stops)) return null;
    var stops = [];
    raw.stops.slice(0, 3).forEach(function (s) {
      var o = list.filter(function (x) { return s && x.name === s.name; })[0];
      if (!o) return;
      var f = (o.verify && o.verify.fields) || [];
      stops.push({
        order: stops.length + 1, name: o.name,
        minutes: f.indexOf("climbMinutes") >= 0 ? null : o.climbMinutes,
        difficulty: f.indexOf("difficulty") >= 0 ? null : o.difficulty,
        reason: String(s.reason || "").slice(0, 80)
      });
    });
    if (!stops.length) return null;
    var rc = raw.conditions || {}, cond = {};
    ["mode", "time", "who"].forEach(function (k) { if (typeof rc[k] === "string" && rc[k].trim()) cond[k] = rc[k].trim().slice(0, 20); });
    return { summary: String(raw.summary || "").slice(0, 60), conditions: cond, stops: stops, source: source || "ai" };
  }
  function lastCourseMsg() {
    for (var i = state.msgs.length - 1; i >= 0; i--) if (state.msgs[i].course) return state.msgs[i];
    return null;
  }
  function courseEl(m) {
    var c = m.course, w = document.createElement("div");
    w.className = "oc-course";
    if (c.summary) { var s = document.createElement("div"); s.className = "oc-sum"; s.textContent = "내 조건: " + c.summary; w.appendChild(s); }
    var sr = document.createElement("div"); sr.className = "oc-src";
    sr.textContent = c.source === "rule" ? "규칙으로 고른 코스 (AI 연결 없이)" : "AI가 고른 코스";
    w.appendChild(sr);
    c.stops.forEach(function (p) {
      var d = document.createElement("div"); d.className = "oc-card";
      var n = document.createElement("span"); n.className = "oc-n"; n.textContent = p.order;
      var b = document.createElement("div"); b.className = "oc-cb";
      var t = document.createElement("strong"); t.textContent = p.name;
      var meta = document.createElement("div"); meta.className = "oc-meta";
      meta.textContent = "오르는 시간 " + (p.minutes == null ? "확인 필요" : "약 " + p.minutes + "분") + " · 난이도 " + (p.difficulty == null ? "확인 필요" : p.difficulty);
      var r = document.createElement("div"); r.className = "oc-why"; r.textContent = p.reason;
      b.appendChild(t); b.appendChild(meta); b.appendChild(r);
      d.appendChild(n); d.appendChild(b); w.appendChild(d);
    });
    var act = document.createElement("div"); act.className = "oc-act";
    if (m.done) { act.innerHTML = '<span class="oc-done">이 코스로 정했어요</span>'; }
    else if (lastCourseMsg() === m) {
      var ok = document.createElement("button"); ok.type = "button"; ok.className = "oc-ok"; ok.textContent = "이 코스로 정하기";
      var ch = document.createElement("button"); ch.type = "button"; ch.className = "oc-ch"; ch.textContent = "조건 바꾸기";
      ok.addEventListener("click", function () {
        m.done = true; save();
        act.innerHTML = '<span class="oc-done">이 코스로 정했어요</span>';
        addMsg("bot", "이 코스로 정했어요. 순서대로 걸어 보세요.");
      });
      ch.addEventListener("click", function () {
        if (c.source === "rule" || !aiOn()) { addMsg("me", "조건 바꾸기", false, null, { flow: true }); startFlow(); }
        else sendQuestion("조건을 바꾸고 싶어요");
      });
      act.appendChild(ok); act.appendChild(ch);
    } else return w;
    w.appendChild(act);
    return w;
  }
  // 코스 카드가 나올 때만, 로그인한 사람의 기록으로 서버에 저장합니다. 로그인 없이 쓰면 아무것도 보내지 않습니다.
  function saveCourse(c) {
    if (!window.JejuAuth || JejuAuth.mode() !== "user" || !c || !c.stops) return;
    JejuAuth.saveRecord({
      source: c.source === "rule" ? "helper-rule" : "helper-ai",
      conditions: c.conditions || {},
      picks: c.stops.map(function (s) { return { order: s.order, name: s.name, reason: s.reason }; })
    });
  }
  function aiOn() { return mode === "proxy" && !!cfg.endpoint; }

  // ---- AI가 없거나 답하지 못할 때: 버튼으로 묻는 규칙 대화 ----
  var FLOW = {
    mode: { q: "어떻게 이동하세요?", opts: ["렌터카", "버스·택시"] },
    time: { q: "오름에 쓸 수 있는 시간은 얼마나 되나요?", opts: ["1시간 안쪽", "반나절", "하루"] },
    who: { q: "누구와 함께 가세요?", opts: ["혼자", "둘이서", "가족", "친구"] }
  };
  var STEPS = ["mode", "time", "who"];
  var NEAR = { "동": ["북", "남"], "서": ["남", "북", "중산간"], "남": ["서", "동", "중산간"], "북": ["동", "서", "중산간"], "중산간": ["북", "남", "동", "서"] };
  function flowAsk(key, pre) {
    addMsg("bot", (pre ? pre + " " : "") + FLOW[key].q, false, null, { flow: true, choices: { key: key, opts: FLOW[key].opts } });
  }
  function startFlow(pre) { state.flow = {}; save(); flowAsk("mode", pre); }
  function flowPick(m, label) {
    m.choices.picked = label; save();
    state.flow = state.flow || {}; state.flow[m.choices.key] = label;
    addMsg("me", label, false, null, { flow: true });
    var nx = STEPS.filter(function (k) { return !state.flow[k]; })[0];
    if (nx) flowAsk(nx); else finishFlow();
  }
  function ruleCourse(f, list) {
    var n = f.time === "1시간 안쪽" ? 1 : f.time === "반나절" ? 2 : 3;
    var who = f.who === "둘이서" ? "커플" : f.who;
    var scored = [];
    list.forEach(function (o, i) {
      var ci = (o.companions || []).indexOf(who);
      if (ci < 0) return;
      var s = 4 - ci;
      if (who === "가족" && o.difficulty === "쉬움") s += 2;
      if (n < 3) s += (30 - Math.min(o.climbMinutes || 30, 30)) / 30;
      scored.push({ o: o, s: s, i: i });
    });
    scored.sort(function (a, b) { return b.s - a.s || a.i - b.i; });
    if (!scored.length) return { stops: [], note: "" };
    var seed = scored[0], reg = seed.o.region, picked = [seed], rest = scored.slice(1);
    var rank = function (r) { if (r === reg) return 0; var k = NEAR[reg] ? NEAR[reg].indexOf(r) : -1; return k < 0 ? 9 : k + 1; };
    if (f.mode !== "렌터카") rest = rest.filter(function (x) { return x.o.region === reg; });
    rest.sort(function (a, b) { return rank(a.o.region) - rank(b.o.region) || b.s - a.s || a.i - b.i; });
    picked = picked.concat(rest.slice(0, n - 1));
    var note = "조건에 맞춰 규칙으로 " + picked.length + "곳을 골랐어요. 시간·난이도는 아직 확인 전이라 고를 때만 참고했어요.";
    if (picked.length < n) note = "같은 지역에는 맞는 곳이 " + picked.length + "곳뿐이라 " + picked.length + "곳만 골랐어요. 렌터카라면 다른 지역까지 넓힐 수 있어요.";
    return {
      note: note,
      raw: { summary: f.mode + " · " + f.time + " · " + f.who, conditions: { mode: f.mode, time: f.time, who: f.who }, stops: picked.map(function (x) { return { name: x.o.name, reason: String(x.o.summary || "").slice(0, 60) }; }) }
    };
  }
  function finishFlow() {
    var f = state.flow; state.flow = null; save();
    loadData().then(function (list) {
      var r = list.length ? ruleCourse(f, list) : { stops: [] };
      var c = r.raw ? buildCourse(r.raw, list, "rule") : null;
      if (!c) { addMsg("bot", "저장된 오름 중에 맞는 곳을 찾지 못했어요. 조건을 바꿔 다시 골라 보시겠어요?", false, null, { flow: true, choices: { key: "start", opts: ["코스 추천 받기"], sticky: true } }); return; }
      addMsg("bot", r.note, false, c, { flow: true });
      saveCourse(c);
    });
  }
  function choicesEl(m) {
    var w = document.createElement("div"); w.className = "oc-opts";
    m.choices.opts.forEach(function (lab) {
      var b = document.createElement("button"); b.type = "button"; b.className = "oc-opt"; b.textContent = lab;
      if (m.choices.picked === lab) b.classList.add("on");
      if (m.choices.picked && !m.choices.sticky) b.disabled = true;
      b.addEventListener("click", function () {
        if (m.choices.sticky) { addMsg("me", lab, false, null, { flow: true }); startFlow(); return; }
        if (m.choices.picked) return;
        [].forEach.call(w.querySelectorAll("button"), function (x) { x.disabled = true; });
        b.classList.add("on"); flowPick(m, lab);
      });
      w.appendChild(b);
    });
    return w;
  }
  function show(m) {
    var el = bubble(m.role, m.text);
    if (m.choices) { log.appendChild(choicesEl(m)); log.scrollTop = log.scrollHeight; }
    if (m.course) {
      // 새 코스가 나오면 이전 코스의 버튼은 지웁니다.
      [].forEach.call(log.querySelectorAll(".oc-act"), function (a) { a.remove(); });
      log.appendChild(courseEl(m)); log.scrollTop = log.scrollHeight;
    }
    return el;
  }

  function setOpen(open, focus) {
    state.open = open; save();
    panel.hidden = !open;
    fab.setAttribute("aria-expanded", String(open));
    fab.setAttribute("aria-label", open ? "오름 도우미 닫기" : "오름 도우미 열기");
    if (open) {
      if (!state.msgs.length) addMsg("bot", GREETING, true, null, { choices: { key: "start", opts: ["코스 추천 받기"], sticky: true } });
      log.scrollTop = log.scrollHeight;
      if (focus) input.focus();
    } else if (focus) fab.focus();
  }

  // ---- 고정 지시 불러오기(가로줄 아래만 보냄) ----
  var sysPromise = null;
  function loadSystem() {
    if (sysPromise) return sysPromise;
    sysPromise = fetch(cfg.systemPromptPath || "prompts/chat-system-prompt.md", { cache: "no-store" })
      .then(function (r) { if (!r.ok) throw new Error("prompt"); return r.text(); })
      .then(function (t) { t = t.replace(/\r/g, ""); var i = t.indexOf("\n---\n"); return (i >= 0 ? t.slice(i + 5) : t).trim(); })
      .catch(function (e) { sysPromise = null; throw e; });
    return sysPromise;
  }

  function ask(question) {
    if (mode !== "proxy" || !cfg.endpoint) return Promise.resolve({ ok: false, text: MSG.off });
    var hist = state.msgs.filter(function (m) { return !m.greet && !m.flow; }).slice(0, -1).slice(-8)
      .map(function (m) { return { role: m.role === "me" ? "user" : "assistant", content: m.text }; });
    var ctl = new AbortController(), timer = setTimeout(function () { ctl.abort(); }, cfg.timeoutMs || 20000);
    return loadSystem().then(function (system) {
      return fetch(cfg.endpoint, { method: "POST", headers: { "Content-Type": "application/json" }, signal: ctl.signal,
        body: JSON.stringify({ version: 1, system: system, history: hist, question: question }) });
    }).then(function (r) {
      if (!r.ok) throw new Error("http");
      return r.json();
    }).then(function (j) {
      if (!j || typeof j.answer !== "string" || !j.answer.trim()) return { ok: false, text: MSG.bad };
      var res = { ok: true, text: j.answer.trim().slice(0, 800) };
      if (!j.course) return res;
      return loadData().then(function (list) { res.course = buildCourse(j.course, list, "ai"); return res; });
    }).catch(function (e) {
      return { ok: false, text: e && e.name === "AbortError" ? MSG.timeout : MSG.fail };
    }).then(function (res) { clearTimeout(timer); return res; });
  }

  form.addEventListener("submit", function (ev) {
    ev.preventDefault();
    var q = input.value.trim();
    input.value = "";
    sendQuestion(q);
  });
  function sendQuestion(q) {
    if (!q || busy) return;
    // 규칙 대화 중이고 AI가 없으면 버튼으로 고르도록 안내합니다. AI가 있으면 흐름을 끝내고 AI에게 묻습니다.
    if (state.flow && !aiOn()) { addMsg("me", q, false, null, { flow: true }); addMsg("bot", "아래 버튼으로 골라 주세요.", false, null, { flow: true }); return; }
    state.flow = null;
    addMsg("me", q);
    busy = true; send.disabled = true;
    var w = document.createElement("div");
    w.className = "oc-b bot wait"; w.setAttribute("role", "status");
    w.innerHTML = "생각하는 중…<i></i><i></i><i></i>";
    log.appendChild(w); log.scrollTop = log.scrollHeight;
    ask(q).then(function (res) {
      w.remove();
      busy = false; send.disabled = false;
      if (res.ok) { addMsg("bot", res.text, false, res.course); if (res.course) saveCourse(res.course); input.focus(); return; }
      // AI가 없거나 답하지 못함 → 규칙 대화로 이어 갑니다.
      if (/코스|일정|짜 ?줘|추천/.test(q)) { addMsg("bot", res.text); startFlow("대신 버튼으로 골라 볼게요."); }
      else addMsg("bot", res.text + " 코스는 버튼으로 도와 드릴 수 있어요.", false, null, { flow: true, choices: { key: "start", opts: ["코스 추천 받기"], sticky: true } });
    });
  }

  fab.addEventListener("click", function () { setOpen(!state.open, true); });
  closeBtn.addEventListener("click", function () { setOpen(false, true); });
  document.addEventListener("keydown", function (e) { if (e.key === "Escape" && state.open) setOpen(false, true); });

  // 이전 화면에서 열어 두었다면 그대로 이어서 보여 줍니다.
  state.msgs.forEach(function (m) { show(m); });
  if (state.open) setOpen(true, false);
})();
