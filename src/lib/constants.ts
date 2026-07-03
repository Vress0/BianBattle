import type { RankTier } from "@/types";

export const RANK_TIERS: RankTier[] = [
  "bronze",
  "silver",
  "gold",
  "platinum",
  "diamond",
  "master",
  "grandmaster",
];

export const RANK_LABELS: Record<RankTier, string> = {
  bronze: "青銅",
  silver: "白銀",
  gold: "黃金",
  platinum: "鉑金",
  diamond: "鑽石",
  master: "大師",
  grandmaster: "王者",
};

export const RANK_ICONS: Record<RankTier, string> = {
  bronze: "🥉",
  silver: "🥈",
  gold: "🥇",
  platinum: "💎",
  diamond: "🔷",
  master: "👑",
  grandmaster: "🏆",
};

export const RANK_TEXT_COLORS: Record<RankTier, string> = {
  bronze: "text-orange-400",
  silver: "text-slate-300",
  gold: "text-yellow-400",
  platinum: "text-cyan-300",
  diamond: "text-blue-400",
  master: "text-purple-400",
  grandmaster: "text-red-400",
};

export const RANK_BORDER_COLORS: Record<RankTier, string> = {
  bronze: "border-orange-700/60",
  silver: "border-slate-500/60",
  gold: "border-yellow-700/60",
  platinum: "border-cyan-700/60",
  diamond: "border-blue-700/60",
  master: "border-purple-700/60",
  grandmaster: "border-red-700/60",
};

export const RANK_MMR_THRESHOLDS: Record<RankTier, number> = {
  bronze: 0,
  silver: 500,
  gold: 1000,
  platinum: 1500,
  diamond: 2000,
  master: 2500,
  grandmaster: 3000,
};

// ─── Realm rank system (debate: 論道境界 / banter: 修嘴境界) ─────────────────

export const UNIFIED_RANK_TIERS = [
  "qi_refining",
  "foundation",
  "golden_core",
  "nascent_soul",
  "spirit_transformation",
  "void_refining",
  "integration",
  "tribulation",
] as const;

export type UnifiedRankTier = (typeof UNIFIED_RANK_TIERS)[number];

export const UNIFIED_MMR_THRESHOLDS: Record<UnifiedRankTier, number> = {
  qi_refining:           0,
  foundation:            800,
  golden_core:           1000,
  nascent_soul:          1200,
  spirit_transformation: 1400,
  void_refining:         1600,
  integration:           1800,
  tribulation:           2000,
};

// Icons are mode-specific (⚖️ debate / 🔥 banter), not per-tier.
// UNIFIED_RANK_ICONS kept for legacy consumers — maps each tier to an empty string.
export const UNIFIED_RANK_ICONS: Record<UnifiedRankTier, string> = {
  qi_refining:           "",
  foundation:            "",
  golden_core:           "",
  nascent_soul:          "",
  spirit_transformation: "",
  void_refining:         "",
  integration:           "",
  tribulation:           "",
};

export const UNIFIED_RANK_TEXT_COLORS: Record<UnifiedRankTier, string> = {
  qi_refining:           "text-slate-400",
  foundation:            "text-green-400",
  golden_core:           "text-amber-400",
  nascent_soul:          "text-cyan-300",
  spirit_transformation: "text-blue-400",
  void_refining:         "text-violet-400",
  integration:           "text-indigo-300",
  tribulation:           "text-red-400",
};

export const UNIFIED_RANK_BORDER_COLORS: Record<UnifiedRankTier, string> = {
  qi_refining:           "border-slate-600/60",
  foundation:            "border-green-700/60",
  golden_core:           "border-amber-700/60",
  nascent_soul:          "border-cyan-700/60",
  spirit_transformation: "border-blue-700/60",
  void_refining:         "border-violet-700/60",
  integration:           "border-indigo-700/60",
  tribulation:           "border-red-800/60",
};

export const MATCH_MODES = ["1v1", "3v3", "5v5"] as const;

export const PRESET_TOPICS: string[] = [
  "人工智慧是否應該擁有投票權？",
  "死刑是否應該被廢除？",
  "社群媒體對青少年的影響利大於弊？",
  "核能是否是解決能源危機的最佳方案？",
  "遠距工作是否應該成為企業常態？",
  "動物實驗是否應該全面禁止？",
  "全民基本收入是否能有效解決貧富差距？",
  "網路言論是否應該採取實名制？",
  "基因編輯技術是否應該用於人類胚胎？",
  "學校是否應該全面禁止學生使用手機？",
];
