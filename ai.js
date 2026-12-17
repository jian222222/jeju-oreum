// AI 추천 연결 모듈. 설정은 config.js, 고정 지시는 prompts/system-prompt.md에 있습니다.
// 요청·답의 형식은 docs/AI연결구조.md와 같아야 합니다.
(function () {
  const WALK_MAX = { short: 15, mid: 30, long: null };
  const TIME_MAX = { h1: 30, h2: 60, day: null };
  const LABEL = {
    walk: { short: "짧게", mid: "적당히", long: "오래도 괜찮아요" },
    time: { h1: "1시간 안쪽", h2: "2~3시간", day: "반나절 이상" },
    view: { sea: "바다가 보이는 곳", reed: "억새와 능선", forest: "숲길", sun: "일출이나 노을", any: "잘 모르겠어요" }
  };
  const VIEW_TAGS = { sea: ["바다 전망"], reed: ["억새", "능선"], forest: ["숲길"], sun: ["일출", "노을"], any: [] };

  const cfg = () => (window.JEJU_CONFIG && window.JEJU_CONFIG.ai) || { mode: "off" };

  // 체력·시간 중 더 짧은 쪽. 제한이 없으면 null
  function limitMinutes(ans) {
    const a = WALK_MAX[ans.walk], b = TIME_MAX[ans.time];
    const v = [a, b].filter(x => x !== null);
    return v.length ? Math.min(...v) : null;
  }

  // AI에게 보낼 요청 본문
  function buildRequest(ans, oreums, systemPrompt) {
    return {
      version: 1,
      model: cfg().model || undefined,
      system: systemPrompt,
      input: {
        answers: {
          who: ans.who,
          walk: ans.walk, walkLabel: LABEL.walk[ans.walk], walkMaxMinutes: WALK_MAX[ans.walk],
          time: ans.time, timeLabel: LABEL.time[ans.time], timeMaxMinutes: TIME_MAX[ans.time],
          view: ans.view, viewLabel: LABEL.view[ans.view], viewTags: VIEW_TAGS[ans.view],
          limitMinutes: limitMinutes(ans)
        },
        oreums: oreums.map(o => ({
          id: o.id, name: o.name, region: o.region, climbMinutes: o.climbMinutes, difficulty: o.difficulty,
          companions: o.companions, moodTags: o.moodTags, rainOk: o.rainyDay.ok, summary: o.summary,
          verify: o.verify ? o.verify.level : undefined
        }))
      }
    };
  }

  // AI의 답을 검사합니다. 하나라도 어긋나면 버리고 규칙 추천으로 넘어갑니다.
  function validate(data, oreums, ans) {
    if (!data || data.version !== 1 || !Array.isArray(data.recommendations)) return { ok: false, why: "format" };
    const recs = data.recommendations;
    if (recs.length !== 3) return { ok: false, why: "format" };
    const lim = limitMinutes(ans), seen = new Set(), items = [];
    for (const r of recs) {
      const o = oreums.find(x => x.id === r.id);
      if (!o || seen.has(r.id)) return { ok: false, why: "id" };
      if (typeof r.reason !== "string" || !r.reason.trim() || typeof r.course !== "string" || !r.course.trim()) return { ok: false, why: "format" };
      if (lim !== null && o.climbMinutes > lim) return { ok: false, why: "limit" };
      seen.add(r.id);
      items.push({ o, reason: r.reason.trim(), course: r.course.trim() });
    }
    return { ok: true, items, note: typeof data.note === "string" ? data.note.trim() : "" };
  }

  async function loadSystemPrompt() {
    const res = await fetch(cfg().systemPromptPath || "prompts/system-prompt.md");
    if (!res.ok) throw new Error("prompt");
    const t = (await res.text()).replace(/\r\n/g, "\n");
    const i = t.indexOf("\n---\n");              // 첫 --- 아래만 고정 지시입니다.
    return (i >= 0 ? t.slice(i + 5) : t).trim();
  }

  // 시험용 가짜 답(mock). 규칙 추천 결과(fallbackList)를 바탕으로 만듭니다.
  async function mockAnswer(fallbackList, behavior) {
    if (behavior === "slow") await new Promise(r => setTimeout(r, (cfg().timeoutMs || 15000) + 500));
    if (behavior === "error") throw Object.assign(new Error("http"), { kind: "http" });
    const picks = fallbackList.slice(0, 3);
    const recs = picks.map(r => ({
      id: behavior === "badId" ? 9999 : r.o.id,
      reason: `${r.o.name}은 고른 답에 잘 맞아요.`,
      course: `${r.o.region}쪽 오름이에요. 오르는 데 약 ${r.o.climbMinutes}분 걸려요.` + (r.o.verify ? " 가기 전에 시간과 탐방 가능 여부를 확인해 주세요." : "")
    }));
    if (behavior === "badFormat") return "이건 JSON이 아니에요";
    return { version: 1, recommendations: recs, note: "" };
  }

  // 반환: { ok:true, items, note } 또는 { ok:false, why }
  // why: off | config | timeout | network | http | prompt | format | id | limit
  async function ask(ans, oreums, fallbackList) {
    const c = cfg();
    if (c.mode === "off" || !c.mode) return { ok: false, why: "off" };
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), c.timeoutMs || 15000);
    try {
      let data;
      if (c.mode === "mock") {
        data = await Promise.race([
          mockAnswer(fallbackList, c.mockBehavior || "ok"),
          new Promise((_, rej) => ctl.signal.addEventListener("abort", () => rej(Object.assign(new Error("timeout"), { kind: "timeout" }))))
        ]);
      } else if (c.mode === "proxy") {
        if (!c.endpoint) return { ok: false, why: "config" };
        let system;
        try { system = await loadSystemPrompt(); } catch (e) { return { ok: false, why: "prompt" }; }
        const res = await fetch(c.endpoint, {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify(buildRequest(ans, oreums, system)), signal: ctl.signal
        });
        if (!res.ok) return { ok: false, why: "http" };
        data = await res.json();
      } else return { ok: false, why: "config" };
      if (typeof data === "string") { try { data = JSON.parse(data); } catch (e) { return { ok: false, why: "format" }; } }
      const v = validate(data, oreums, ans);
      return v.ok ? v : { ok: false, why: v.why };
    } catch (e) {
      if (e && (e.name === "AbortError" || e.kind === "timeout")) return { ok: false, why: "timeout" };
      if (e && e.kind === "http") return { ok: false, why: "http" };
      if (e instanceof SyntaxError) return { ok: false, why: "format" };
      return { ok: false, why: "network" };
    } finally { clearTimeout(timer); }
  }

  // 화면에 보여 줄 안내 문구(담이 말투)
  const MESSAGE = {
    off: "AI 추천은 아직 연결하지 않았어요. 지금은 규칙으로 고른 결과를 보여 드려요.",
    config: "AI 연결 설정이 비어 있어요. 규칙으로 고른 결과를 보여 드려요.",
    timeout: "AI 답이 늦어지고 있어요. 규칙으로 고른 결과를 보여 드려요.",
    network: "AI에 연결하지 못했어요. 규칙으로 고른 결과를 보여 드려요.",
    http: "AI가 답하지 못했어요. 규칙으로 고른 결과를 보여 드려요.",
    prompt: "AI에게 보낼 지시 파일을 읽지 못했어요. 규칙으로 고른 결과를 보여 드려요.",
    format: "AI 답을 읽지 못했어요. 규칙으로 고른 결과를 보여 드려요.",
    id: "AI가 목록에 없는 오름을 골라서 쓰지 않았어요. 규칙으로 고른 결과를 보여 드려요.",
    limit: "AI 답이 고른 걷기·시간 범위를 넘어서 쓰지 않았어요. 규칙으로 고른 결과를 보여 드려요."
  };

  window.JejuAI = { buildRequest, validate, ask, limitMinutes, MESSAGE, enabled: () => cfg().mode !== "off" && !!cfg().mode };
})();
