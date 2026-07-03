import type { RankTier } from "@/types";
import {
  RANK_MMR_THRESHOLDS,
  RANK_TIERS,
  UNIFIED_RANK_TIERS,
  UNIFIED_MMR_THRESHOLDS,
  UNIFIED_RANK_TEXT_COLORS,
  UNIFIED_RANK_BORDER_COLORS,
} from "@/lib/constants";
import type { UnifiedRankTier } from "@/lib/constants";

// ─── Legacy rank system (kept for backward compat) ────────────────────────────

export function mmrToRank(mmr: number): RankTier {
  const reversed = [...RANK_TIERS].reverse();
  for (const tier of reversed) {
    if (mmr >= RANK_MMR_THRESHOLDS[tier]) return tier;
  }
  return "bronze";
}

export function rankProgressPercent(mmr: number): number {
  const rank = mmrToRank(mmr);
  const rankIndex = RANK_TIERS.indexOf(rank);
  const nextTier = RANK_TIERS[rankIndex + 1];
  if (!nextTier) return 100;
  const current = RANK_MMR_THRESHOLDS[rank];
  const next = RANK_MMR_THRESHOLDS[nextTier];
  return Math.round(((mmr - current) / (next - current)) * 100);
}

export function mmrToNextRank(mmr: number): number {
  const rank = mmrToRank(mmr);
  const rankIndex = RANK_TIERS.indexOf(rank);
  const nextTier = RANK_TIERS[rankIndex + 1];
  if (!nextTier) return 0;
  return RANK_MMR_THRESHOLDS[nextTier] - mmr;
}

// ─── Realm rank system ────────────────────────────────────────────────────────

export interface DebateRankInfo {
  mode: "debate";
  tier: UnifiedRankTier;
  title: string;
  fullName: string;
  icon: "⚖️";
  description: string;
  textClass: string;
  borderClass: string;
  minMmr: number;
  maxMmr: number | null;
  realmType: "論道境界";
}

export interface BanterRankInfo {
  mode: "banter";
  tier: UnifiedRankTier;
  title: string;
  fullName: string;
  icon: "🔥";
  description: string;
  textClass: string;
  borderClass: string;
  minMmr: number;
  maxMmr: number | null;
  realmType: "修嘴境界";
}

// ─── Rank definitions ─────────────────────────────────────────────────────────

interface DebateRankDef { title: string; description: string }
interface BanterRankDef { title: string; description: string }

const DEBATE_RANK_DEF: Record<UnifiedRankTier, DebateRankDef> = {
  qi_refining:           { title: "人仙",     description: "初入論道，能提出基本觀點。" },
  foundation:            { title: "地仙",     description: "立論漸穩，能守住自己的主張。" },
  golden_core:           { title: "天仙",     description: "論證清晰，攻防開始有章法。" },
  nascent_soul:          { title: "金仙",     description: "邏輯成型，能精準拆解對方漏洞。" },
  spirit_transformation: { title: "太乙金仙", description: "攻守兼備，能用結構壓制戰局。" },
  void_refining:         { title: "大羅金仙", description: "宏觀控場，能重塑整場辯論方向。" },
  integration:           { title: "準聖",     description: "近乎無懈可擊，論點與反駁皆成體系。" },
  tribulation:           { title: "聖人",     description: "一言定乾坤，論道已臻化境。" },
};

const BANTER_RANK_DEF: Record<UnifiedRankTier, BanterRankDef> = {
  qi_refining:           { title: "練氣", description: "初入嘴道，氣勢有餘，傷害不足。" },
  foundation:            { title: "筑基", description: "嘴力初成，開始懂得抓語病。" },
  golden_core:           { title: "金丹", description: "一語成丹，酸中帶刺，輸出穩定。" },
  nascent_soul:          { title: "元嬰", description: "嘴魂出竅，反應極快，句句追擊。" },
  spirit_transformation: { title: "化神", description: "已能化梗為刃，讓對手無從招架。" },
  void_refining:         { title: "煉虛", description: "虛實交錯，真假反諷難以分辨。" },
  integration:           { title: "合體", description: "人梗合一，攻防一體，幾乎沒有破綻。" },
  tribulation:           { title: "渡劫", description: "天雷嘴劫，不帶髒字也能讓人破防。" },
};

// ─── Helpers ──────────────────────────────────────────────────────────────────

function getUnifiedTier(mmr: number): UnifiedRankTier {
  const tiers = [...UNIFIED_RANK_TIERS].reverse();
  for (const t of tiers) {
    if (mmr >= UNIFIED_MMR_THRESHOLDS[t]) return t;
  }
  return "qi_refining";
}

export function getDebateRankFromMmr(mmr: number): DebateRankInfo {
  const tier = getUnifiedTier(mmr);
  const def = DEBATE_RANK_DEF[tier];
  const idx = UNIFIED_RANK_TIERS.indexOf(tier);
  const nextTier = (UNIFIED_RANK_TIERS[idx + 1] as UnifiedRankTier | undefined) ?? null;
  return {
    mode: "debate",
    tier,
    title: def.title,
    fullName: `⚖️ ${def.title}`,
    icon: "⚖️",
    description: def.description,
    textClass: UNIFIED_RANK_TEXT_COLORS[tier],
    borderClass: UNIFIED_RANK_BORDER_COLORS[tier],
    minMmr: UNIFIED_MMR_THRESHOLDS[tier],
    maxMmr: nextTier !== null ? UNIFIED_MMR_THRESHOLDS[nextTier] - 1 : null,
    realmType: "論道境界",
  };
}

export function getBanterRankFromMmr(mmr: number): BanterRankInfo {
  const tier = getUnifiedTier(mmr);
  const def = BANTER_RANK_DEF[tier];
  const idx = UNIFIED_RANK_TIERS.indexOf(tier);
  const nextTier = (UNIFIED_RANK_TIERS[idx + 1] as UnifiedRankTier | undefined) ?? null;
  return {
    mode: "banter",
    tier,
    title: def.title,
    fullName: `🔥 ${def.title}`,
    icon: "🔥",
    description: def.description,
    textClass: UNIFIED_RANK_TEXT_COLORS[tier],
    borderClass: UNIFIED_RANK_BORDER_COLORS[tier],
    minMmr: UNIFIED_MMR_THRESHOLDS[tier],
    maxMmr: nextTier !== null ? UNIFIED_MMR_THRESHOLDS[nextTier] - 1 : null,
    realmType: "修嘴境界",
  };
}

export function getRankFromMmr(
  mmr: number,
  mode: "debate" | "banter"
): DebateRankInfo | BanterRankInfo {
  return mode === "debate" ? getDebateRankFromMmr(mmr) : getBanterRankFromMmr(mmr);
}

export function unifiedRankProgressPercent(mmr: number): number {
  const tier = getUnifiedTier(mmr);
  const idx = UNIFIED_RANK_TIERS.indexOf(tier);
  const nextTier = (UNIFIED_RANK_TIERS[idx + 1] as UnifiedRankTier | undefined) ?? null;
  if (nextTier === null) return 100;
  const current = UNIFIED_MMR_THRESHOLDS[tier];
  const next = UNIFIED_MMR_THRESHOLDS[nextTier];
  return Math.round(((mmr - current) / (next - current)) * 100);
}

export function unifiedMmrToNextRank(mmr: number): number {
  const tier = getUnifiedTier(mmr);
  const idx = UNIFIED_RANK_TIERS.indexOf(tier);
  const nextTier = (UNIFIED_RANK_TIERS[idx + 1] as UnifiedRankTier | undefined) ?? null;
  if (nextTier === null) return 0;
  return UNIFIED_MMR_THRESHOLDS[nextTier] - mmr;
}

export const ALL_DEBATE_RANKS: DebateRankInfo[] = UNIFIED_RANK_TIERS.map((tier) =>
  getDebateRankFromMmr(UNIFIED_MMR_THRESHOLDS[tier])
);

export const ALL_BANTER_RANKS: BanterRankInfo[] = UNIFIED_RANK_TIERS.map((tier) =>
  getBanterRankFromMmr(UNIFIED_MMR_THRESHOLDS[tier])
);
