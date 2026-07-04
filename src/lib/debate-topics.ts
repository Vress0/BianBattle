import type { SupabaseClient } from "@supabase/supabase-js";

export type DebateTopicMode = "debate" | "banter";

export type DebateTopic = {
  title: string;
  mode: DebateTopicMode;
  tags?: string[];
  difficulty?: "easy" | "normal" | "hard";
};

export const DEBATE_TOPICS: DebateTopic[] = [
  { title: "AI 生成內容是否應該強制標示？", mode: "debate", tags: ["AI", "平台治理"], difficulty: "normal" },
  { title: "學生使用 AI 完成作業是否應視為作弊？", mode: "debate", tags: ["AI", "教育"], difficulty: "normal" },
  { title: "大學課程是否應全面導入 AI 輔助教學？", mode: "debate", tags: ["AI", "教育"], difficulty: "normal" },
  { title: "社群平台是否應限制匿名發言？", mode: "debate", tags: ["社群", "言論"], difficulty: "normal" },
  { title: "網路言論自由是否應優先於平台秩序？", mode: "debate", tags: ["言論", "平台治理"], difficulty: "hard" },
  { title: "AI 是否會削弱人類的獨立思考能力？", mode: "debate", tags: ["AI", "社會"], difficulty: "normal" },
  { title: "學校是否應禁止學生在課堂使用手機？", mode: "debate", tags: ["教育", "科技"], difficulty: "easy" },
  { title: "遠距上課是否能取代實體課堂？", mode: "debate", tags: ["教育", "科技"], difficulty: "normal" },
  { title: "網紅帶貨是否應受到更嚴格規範？", mode: "debate", tags: ["商業", "社群"], difficulty: "normal" },
  { title: "電競是否應被視為正式體育項目？", mode: "debate", tags: ["體育", "文化"], difficulty: "easy" },
  { title: "大學生是否應被要求參與公共服務？", mode: "debate", tags: ["教育", "公共政策"], difficulty: "normal" },
  { title: "企業是否應該公開使用 AI 的範圍？", mode: "debate", tags: ["AI", "職場"], difficulty: "normal" },
  { title: "自動駕駛事故責任應由車主還是廠商承擔？", mode: "debate", tags: ["科技", "法律"], difficulty: "hard" },
  { title: "平台演算法推薦是否應公開透明？", mode: "debate", tags: ["平台治理", "演算法"], difficulty: "hard" },
  { title: "AI 裁判是否能比人類裁判更公平？", mode: "debate", tags: ["AI", "公平"], difficulty: "normal" },
  { title: "學歷是否仍是職場能力的重要指標？", mode: "debate", tags: ["職場", "教育"], difficulty: "normal" },
  { title: "短影音是否弊大於利？", mode: "debate", tags: ["媒體", "社會"], difficulty: "easy" },
  { title: "匿名帳號是否讓網路討論品質下降？", mode: "debate", tags: ["社群", "言論"], difficulty: "normal" },
  { title: "公眾人物的私生活是否應受到更多檢視？", mode: "debate", tags: ["媒體", "倫理"], difficulty: "hard" },
  { title: "學校是否應以 AI 偵測學生作弊？", mode: "debate", tags: ["AI", "教育"], difficulty: "normal" },
  { title: "網路霸凌是否應提高法律責任？", mode: "debate", tags: ["法律", "社群"], difficulty: "normal" },
  { title: "社群媒體是否應限制未成年人使用時間？", mode: "debate", tags: ["社群", "未成年人"], difficulty: "normal" },
  { title: "大學是否應把 AI 素養列為必修？", mode: "debate", tags: ["AI", "教育"], difficulty: "normal" },
  { title: "工作場合使用 AI 是否應向雇主揭露？", mode: "debate", tags: ["AI", "職場"], difficulty: "normal" },
  { title: "AI 是否應擁有著作權？", mode: "debate", tags: ["AI", "法律"], difficulty: "hard" },
  { title: "生成式 AI 是否會降低創作價值？", mode: "debate", tags: ["AI", "創作"], difficulty: "normal" },
  { title: "考試是否應逐步改成開放 AI 工具？", mode: "debate", tags: ["AI", "教育"], difficulty: "hard" },
  { title: "平台是否應為演算法造成的社會影響負責？", mode: "debate", tags: ["平台治理", "演算法"], difficulty: "hard" },
  { title: "人類是否過度依賴推薦系統？", mode: "debate", tags: ["科技", "社會"], difficulty: "normal" },
  { title: "AI 時代，背誦知識是否仍然重要？", mode: "debate", tags: ["AI", "教育"], difficulty: "normal" },
  { title: "政府是否應補助全民 AI 工具使用權？", mode: "debate", tags: ["AI", "公共政策"], difficulty: "hard" },
  { title: "新聞媒體使用 AI 產製內容是否應受到更嚴格監管？", mode: "debate", tags: ["AI", "媒體"], difficulty: "hard" },
];

export const BANTER_TOPICS: DebateTopic[] = [
  { title: "熬夜的人比較有靈魂嗎？", mode: "banter", tags: ["生活"], difficulty: "easy" },
  { title: "奶茶到底能不能算正餐？", mode: "banter", tags: ["飲食"], difficulty: "easy" },
  { title: "貓派是否比狗派更理性？", mode: "banter", tags: ["寵物"], difficulty: "easy" },
  { title: "早八是不是大學生最大的敵人？", mode: "banter", tags: ["校園"], difficulty: "easy" },
  { title: "火鍋到底要不要加芋頭？", mode: "banter", tags: ["飲食"], difficulty: "easy" },
  { title: "已讀不回是不是一種藝術？", mode: "banter", tags: ["社交"], difficulty: "easy" },
  { title: "手機沒電是否比肚子餓更可怕？", mode: "banter", tags: ["生活"], difficulty: "easy" },
  { title: "期末前才讀書是不是人類本能？", mode: "banter", tags: ["校園"], difficulty: "easy" },
  { title: "咖啡是否是現代人的續命丹？", mode: "banter", tags: ["生活"], difficulty: "easy" },
  { title: "外送費是否是懶惰稅？", mode: "banter", tags: ["生活"], difficulty: "easy" },
  { title: "早餐店阿姨記得你的口味是否等於社交成功？", mode: "banter", tags: ["生活"], difficulty: "easy" },
  { title: "洗澡時突然想到的點子是否最有價值？", mode: "banter", tags: ["生活"], difficulty: "easy" },
  { title: "披薩邊到底是不是披薩的一部分？", mode: "banter", tags: ["飲食"], difficulty: "easy" },
  { title: "訊息只回貼圖算不算有效溝通？", mode: "banter", tags: ["社交"], difficulty: "easy" },
  { title: "週一是否應該被重新命名為渡劫日？", mode: "banter", tags: ["生活"], difficulty: "easy" },
  { title: "排隊買限量商品是否是一種修行？", mode: "banter", tags: ["生活"], difficulty: "easy" },
  { title: "冰箱裡最後一口飲料到底歸誰？", mode: "banter", tags: ["生活"], difficulty: "easy" },
  { title: "出門忘帶耳機是否足以毀掉一天？", mode: "banter", tags: ["生活"], difficulty: "easy" },
  { title: "晚餐不知道吃什麼是否是人生最大難題？", mode: "banter", tags: ["飲食"], difficulty: "easy" },
  { title: "打字加句號是不是看起來比較兇？", mode: "banter", tags: ["社交"], difficulty: "easy" },
  { title: "手搖飲去冰是否失去靈魂？", mode: "banter", tags: ["飲食"], difficulty: "easy" },
  { title: "買書不看是否也算精神投資？", mode: "banter", tags: ["生活"], difficulty: "easy" },
];

export function pickRandomTopic(mode: DebateTopicMode): DebateTopic {
  const topics = mode === "banter" ? BANTER_TOPICS : DEBATE_TOPICS;
  return topics[Math.floor(Math.random() * topics.length)] ?? DEBATE_TOPICS[0];
}

export async function applyRandomTopicToAutoMatch(
  admin: SupabaseClient,
  matchId: string,
  mode: DebateTopicMode
): Promise<DebateTopic | null> {
  const { data: match } = await admin
    .from("matches")
    .select("id, topic")
    .eq("id", matchId)
    .maybeSingle();

  if (!match || match.topic) return null;

  const topic = pickRandomTopic(mode);
  const { error } = await admin
    .from("matches")
    .update({
      title: topic.title,
      topic: topic.title,
    })
    .eq("id", matchId)
    .is("topic", null);

  if (error) {
    console.warn("[AutoTopic] failed to apply topic:", error.message);
    return null;
  }

  return topic;
}
