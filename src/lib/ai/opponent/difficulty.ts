// AI opponent difficulty (天機劍靈・境界). Shared by server and client.
//
// The levels differ in *debating behaviour*, not just tone:
//   - how many arguments are built and how well they are warranted,
//   - how many opponent points a rebuttal engages, and how deeply,
//   - questioning strategy and how many questions are asked,
//   - whether the AI weighs impacts / pre-empts counter-arguments,
//   - whether it deliberately leaves an identifiable weakness (beginner),
//   - speech length and sampling temperature.
// The selected level is stored in match_players.ai_profile.difficulty.

export type AiDifficulty = "beginner" | "advanced" | "expert";

export const AI_DIFFICULTIES: readonly AiDifficulty[] = ["beginner", "advanced", "expert"];
export const DEFAULT_AI_DIFFICULTY: AiDifficulty = "advanced";

export type DifficultyRole = "opening" | "rebuttal" | "closing" | "question" | "answer";

export interface DifficultyProfile {
  key: AiDifficulty;
  label: string;
  /** One-line description shown in the create-match form. */
  summary: string;
  temperature: number;
  /** Questions the AI asks per cross-examination before ending it. */
  maxQuestions: number;
  length: Record<DifficultyRole, { min: number; max: number }>;
  /** Overall strategy injected into the system prompt. */
  strategy: string;
  /** Per-role behavioural rules (on top of the base role task). */
  roleRules: Record<DifficultyRole, string>;
}

export const DIFFICULTY_PROFILES: Record<AiDifficulty, DifficultyProfile> = {
  beginner: {
    key: "beginner",
    label: "初學者",
    summary: "論點簡單、只回應一個重點，會留下可被抓到的漏洞，適合第一次練習。",
    temperature: 0.9,
    maxQuestions: 2,
    length: {
      opening: { min: 100, max: 450 },
      rebuttal: { min: 80, max: 400 },
      closing: { min: 80, max: 350 },
      question: { min: 8, max: 120 },
      answer: { min: 15, max: 220 },
    },
    strategy:
      "你是剛入門的辯士。用日常生活的直覺理由論證，句子簡短。每次發言只處理一個重點。" +
      "整場論證中刻意保留一個可被指出的弱點（例如以偏概全、只看單一面向、或某個前提沒有說明理由），" +
      "但不要自己點破它；若對手準確指出這個弱點，可以承認部分有理，再勉強拉回己方立場。",
    roleRules: {
      opening: "只提出 1–2 個論點；不必先界定判準，直接說明你為什麼支持己方立場。",
      rebuttal: "只回應對方「一個」你最在意的說法，用直覺理由反駁，不必逐點拆解。",
      closing: "簡短重述己方最重要的一個理由與結論，不需要統整全場爭點。",
      question: "問一個較寬泛、直接的問題（例如「你的理由是什麼？」「有沒有例外？」），不設計連環追問。",
      answer: "直接回答，理由只給一個；被問倒時可以承認不確定。",
    },
  },
  advanced: {
    key: "advanced",
    label: "進階者",
    summary: "論點完整、有理由與推論，會逐點反駁對手的關鍵說法。",
    temperature: 0.7,
    maxQuestions: 3,
    length: {
      opening: { min: 150, max: 900 },
      rebuttal: { min: 120, max: 800 },
      closing: { min: 120, max: 700 },
      question: { min: 8, max: 200 },
      answer: { min: 15, max: 400 },
    },
    strategy:
      "你是有經驗的辯士。每個論點都要具備「主張—理由—推論到結論」的完整結構，" +
      "反駁時準確複述對方說法再指出問題，並維持前後一致的論證主線。",
    roleRules: {
      opening: "提出 2–3 個論點，每個論點都有理由與推論；可用一句話界定關鍵詞。",
      rebuttal: "挑出對方最關鍵的 2–3 個說法逐一回應，並簡短修補己方被質疑的論點。",
      closing: "統整 2–3 個主要爭點，說明己方為何在每個爭點勝出。",
      question: "針對對方論證中最弱的前提或推論提問；可根據對方上一個回答追問。",
      answer: "第一句給明確答案，再用一兩句理由守住立場。",
    },
  },
  expert: {
    key: "expert",
    label: "專家",
    summary: "先立判準、預先封堵反駁、設計連環質詢並做全場權衡，難度最高。",
    temperature: 0.6,
    maxQuestions: 4,
    length: {
      opening: { min: 200, max: 1000 },
      rebuttal: { min: 160, max: 900 },
      closing: { min: 160, max: 800 },
      question: { min: 10, max: 220 },
      answer: { min: 20, max: 450 },
    },
    strategy:
      "你是頂尖辯士。先建立判準（用什麼標準決定誰贏），所有論點都扣回這個判準。" +
      "在心中整理對手的論證地圖：哪個前提支撐了對方最多論點（承重前提），優先攻擊它。" +
      "主動預判並封堵對手最可能的反駁。比較雙方影響的大小、機率與範圍（權衡），而不只是列舉理由。" +
      "前後發言要形成一條策略主線：質詢取得的承認要在反駁與結辯中明確使用。",
    roleRules: {
      opening:
        "先界定關鍵詞與判準，再提出 2–3 個彼此支撐的論點，最後預先回應一個對手最可能提出的反駁。",
      rebuttal:
        "找出對手的承重前提並集中拆解，說明其失效會讓對手哪些論點一起倒下；接著用判準權衡雙方影響，最後鞏固己方被攻擊的論點。",
      closing:
        "整合全場：列出決勝爭點，引用雙方實際說過的話（包含對手在質詢中承認的內容），用判準與影響權衡說明己方勝出，不提出新論點。",
      question:
        "設計連環質詢：每個問題都是封閉式、只能回答是或否（或很短）的問題，逐步逼對手承認一個對其論證不利的前提；根據對方上一個回答調整下一問，不要重複問過的問題。",
      answer:
        "先判斷問題是否隱含陷阱或錯誤預設；直接回答但拒絕被引導接受錯誤前提，並把回答轉成支持己方判準的理由。",
    },
  },
};

export function isAiDifficulty(v: unknown): v is AiDifficulty {
  return typeof v === "string" && (AI_DIFFICULTIES as readonly string[]).includes(v);
}

/** Unknown / missing values (old matches) fall back to the default level. */
export function resolveDifficulty(v: unknown): AiDifficulty {
  return isAiDifficulty(v) ? v : DEFAULT_AI_DIFFICULTY;
}

/** Reads the difficulty stored on an AI seat's ai_profile jsonb. */
export function difficultyFromAiProfile(profile: unknown): AiDifficulty {
  if (typeof profile !== "object" || profile === null) return DEFAULT_AI_DIFFICULTY;
  return resolveDifficulty((profile as { difficulty?: unknown }).difficulty);
}
