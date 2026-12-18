// AI 연결 설정: 여기 한 곳에서만 바꿉니다.
// 주의: 이 저장소는 공개입니다. API 키·비밀번호를 이 파일에 절대 적지 마세요.
//       AI 서비스 키는 중간 서버(프록시)에만 두고, 여기에는 그 서버의 주소만 적습니다.
window.JEJU_CONFIG = {
  ai: {
    // "off"   : 연결 안 함(지금 상태). 규칙 추천만 보여 줍니다.
    // "proxy" : 아래 endpoint 주소로 요청을 보냅니다.
    // "mock"  : 시험용 가짜 답. 화면과 실패 처리를 확인할 때만 씁니다.
    mode: "off",

    // 요청을 받아 AI에 전달하고 답을 돌려주는 중간 서버 주소. 예: "https://example.com/api/recommend"
    endpoint: "",

    // 매번 똑같이 보내는 고정 지시 파일(시스템 프롬프트)
    systemPromptPath: "prompts/system-prompt.md",

    // 이 시간(밀리초) 안에 답이 없으면 규칙 추천으로 넘어갑니다.
    timeoutMs: 15000,

    // 모델 이름은 중간 서버가 정해도 됩니다. 비워 두면 서버 기본값을 씁니다.
    model: "",

    // mock 모드에서만 씁니다: "ok" | "error" | "badFormat" | "badId" | "slow"
    mockBehavior: "ok"
  },

  // 가입·로그인 설정. 서버(server/server.ps1)가 있어야 켜집니다.
  // "off"    : 연결 안 함(지금 상태, GitHub Pages 등). '로그인하고 쓰기'는 막히고 '로그인 없이 쓰기'만 됩니다.
  // "server" : 같은 주소의 /api 로 가입·로그인·기록을 보냅니다. 내 컴퓨터 테스트 서버가 이 값을 덮어씁니다.
  auth: {
    mode: "off",
    // 서버가 다른 주소에 있으면 여기에 적습니다. 같은 주소면 비워 둡니다.
    endpoint: ""
  },

  // '오름 도우미' 대화창(챗봇) 연결 설정. 저장된 오름 정보(oreums.json)만으로 답합니다.
  chat: {
    // "off"   : 연결 안 함(지금 상태). 대화창은 열리지만 "연결되어 있지 않아요"라고만 답합니다.
    // "proxy" : 아래 endpoint 주소로 질문을 보냅니다.
    mode: "off",

    // 질문을 받아 챗봇에 전달하고 답을 돌려주는 중간 서버 주소. 예: "https://example.com/api/chat"
    endpoint: "",

    // 매번 똑같이 보내는 고정 지시 파일(가로줄 아래만 보냄)
    systemPromptPath: "prompts/chat-system-prompt.md",

    // 이 시간(밀리초) 안에 답이 없으면 안내 문구를 보여 줍니다.
    timeoutMs: 20000
  }
};
