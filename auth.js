/* 가입·로그인 도우미
 * - 시작 화면에서 고른 방식(로그인 없이 / 로그인하고)을 이 탭에서만 기억합니다(sessionStorage).
 * - 가입자 정보와 기록은 브라우저가 아니라 서버(server/server.ps1)의 JSON 파일에 저장됩니다.
 * - 비밀번호는 서버로만 보내고 이 파일은 저장하지 않습니다. 서버는 되돌릴 수 없는 해시로만 저장합니다.
 * - 화면에 <script src="auth.js" data-gate></script> 로 넣으면 고르지 않은 사람을 시작 화면으로 보내고, 왼쪽 아래에 현재 방식을 보여 줍니다.
 */
(function () {
  var cfg = (window.JEJU_CONFIG && window.JEJU_CONFIG.auth) || {};
  var KEY = "jeju-oreum-auth";
  var ERR = {
    bad_id: "아이디는 영문 소문자, 숫자, 밑줄로 4~20자 만들어 주세요.",
    bad_pw: "비밀번호는 8자 이상 64자 이하로 만들어 주세요.",
    same: "아이디와 같은 비밀번호는 쓸 수 없어요.",
    taken: "이미 있는 아이디예요. 다른 아이디를 써 주세요.",
    bad_login: "아이디나 비밀번호가 맞지 않아요.",
    locked: "여러 번 틀려서 잠시 막았어요. 1분 뒤에 다시 해 주세요.",
    unauthorized: "로그인이 풀렸어요. 다시 로그인해 주세요.",
    network: "서버에 연결하지 못했어요.",
    unavailable: "이 주소에서는 가입·로그인을 쓸 수 없어요."
  };

  function load() { try { return JSON.parse(sessionStorage.getItem(KEY) || "null"); } catch (e) { return null; } }
  function save(s) { try { if (s) sessionStorage.setItem(KEY, JSON.stringify(s)); else sessionStorage.removeItem(KEY); } catch (e) {} }

  function api(path, method, body) {
    if (cfg.mode !== "server") return Promise.resolve({ ok: false, error: "unavailable" });
    var s = load(), h = { "Content-Type": "application/json" };
    if (s && s.token) h.Authorization = "Bearer " + s.token;
    return fetch((cfg.endpoint || "") + path, { method: method || "GET", headers: h, body: body ? JSON.stringify(body) : undefined })
      .then(function (r) { return r.json().catch(function () { return { ok: false, error: "bad_request" }; }); })
      .catch(function () { return { ok: false, error: "network" }; });
  }
  // 사람이 바뀔 때 오름 도우미 대화(이 탭에 남아 있는 것)도 함께 지워서 다음 사람에게 보이지 않게 합니다.
  function clearChat() { try { sessionStorage.removeItem("jeju-oreum-chat"); } catch (e) {} }
  function enter(res) { if (res && res.ok && res.token) { clearChat(); save({ mode: "user", id: res.id, token: res.token }); } return res; }

  var A = {
    available: cfg.mode === "server",
    mode: function () { var s = load(); return s && s.mode || null; },
    id: function () { var s = load(); return s && s.id || null; },
    message: function (code) { return ERR[code] || "처리하지 못했어요. 잠시 뒤에 다시 해 주세요."; },
    startGuest: function () { clearChat(); save({ mode: "guest" }); },
    signup: function (id, pw) { return api("/api/signup", "POST", { id: id, password: pw }).then(enter); },
    login: function (id, pw) { return api("/api/login", "POST", { id: id, password: pw }).then(enter); },
    logout: function () { return api("/api/logout", "POST").then(function () { clearChat(); save(null); }); },
    reset: function () { clearChat(); save(null); },
    // 로그인한 사람만 서버에 기록합니다. 로그인 없이 쓰면 아무것도 보내지 않습니다.
    saveRecord: function (rec) {
      if (A.mode() !== "user") return Promise.resolve({ ok: false, error: "guest" });
      return api("/api/records", "POST", rec).then(function (r) { if (!r.ok && r.error === "unauthorized") save(null); return r; });
    },
    records: function () { return api("/api/records", "GET"); },
    record: function (rid) { return api("/api/records/" + encodeURIComponent(rid), "GET"); },
    deleteRecord: function (rid) { return api("/api/records/" + encodeURIComponent(rid), "DELETE"); },
    safeNext: function (n) { return /^[a-z]+\.html$/.test(n || "") ? n : "taste.html"; }
  };
  window.JejuAuth = A;

  var me = document.currentScript;
  if (me && me.hasAttribute("data-gate")) {
    if (!A.mode()) {
      var page = (location.pathname.split("/").pop() || "index.html");
      location.replace("start.html?next=" + encodeURIComponent(page));
      return;
    }
    var css = ".ja-pill{position:fixed;left:10px;bottom:10px;z-index:2147482000;display:flex;align-items:center;gap:8px;max-width:calc(100vw - 90px);padding:6px 6px 6px 12px;background:#fff;border:1px solid #d5dde0;border-radius:20px;box-shadow:0 2px 8px rgba(31,41,51,.14);font:600 .8rem/1.3 'Apple SD Gothic Neo','Malgun Gothic','Noto Sans KR',sans-serif;color:#1F2933}" +
      ".ja-pill a,.ja-pill button{min-height:32px;padding:0 10px;border:1px solid #1F7A8C;border-radius:16px;background:#fff;color:#14506b;font:inherit;cursor:pointer;text-decoration:none;display:inline-flex;align-items:center;white-space:nowrap}" +
      ".ja-pill a:hover,.ja-pill button:hover{background:#e3f1f4}";
    var st = document.createElement("style"); st.textContent = css; document.head.appendChild(st);
    var pill = document.createElement("div"); pill.className = "ja-pill";
    pill.setAttribute("role", "region"); pill.setAttribute("aria-label", "사용 방식");
    function esc(t) { return String(t).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
    if (A.mode() === "user") {
      pill.innerHTML = "<span>" + esc(A.id()) + "님</span><a href=\"history.html\">내 추천 기록</a><button type=\"button\" id=\"ja-out\">로그아웃</button>";
    } else {
      pill.innerHTML = "<span>로그인 없이 쓰는 중 · 기록 안 남김</span><button type=\"button\" id=\"ja-out\">처음으로</button>";
    }
    var mount = function () {
      document.body.appendChild(pill);
      document.getElementById("ja-out").addEventListener("click", function () {
        A.logout().then(function () { location.href = "start.html"; });
      });
    };
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", mount); else mount();
  }
})();
