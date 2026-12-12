// 修行紀錄 — personal debate growth statistics. Pure; computed only from the
// player's real finished matches and stored 天機判官 verdicts. Nothing is
// estimated or filled in: matches without a verdict count toward match
// totals but not toward score averages, and the UI says so.

import { RUBRIC, type DimensionKey } from "@/lib/ai/judge-schema";
import { DEBATE_TOPICS } from "@/lib/debate-topics";

export interface GrowthEntry {
  matchId: string;
  endedAt: string;
  topic: string | null;
  isAi: boolean;
  isRated: boolean;
  side: "pro" | "con";
  result: "win" | "loss" | "draw" | null;
  /** Present only when a completed verdict exists. */
  judged: { total: number; dims: Partial<Record<DimensionKey, number>>; weaknesses: string[] } | null;
}

export interface GroupStats {
  matches: number;
  wins: number;
  losses: number;
  draws: number;
  judged: number;
  /** Average total score (0–100) over judged matches; null when none. */
  avgScore: number | null;
  winRate: number | null;
}

export interface DimensionStat {
  key: DimensionKey;
  label: string;
  max: number;
  /** Average as % of the dimension maximum; null when no data. */
  avgPct: number | null;
  /** Recent-5 minus previous-5 average (% points); null when < 2 matches each side. */
  trend: number | null;
}

export interface GrowthReport {
  totals: { matches: number; aiPractice: number; human: number; ranked: number; judged: number };
  ai: GroupStats;
  human: GroupStats;
  dimensions: DimensionStat[];
  scoreTrend: { recentAvg: number | null; previousAvg: number | null; delta: number | null };
  recent: { matchId: string; endedAt: string; topic: string | null; isAi: boolean; result: GrowthEntry["result"]; score: number | null }[];
  commonWeaknesses: { label: string; count: number }[];
  weakestDimension: DimensionStat | null;
  recommendations: string[];
  byTopicTag: { tag: string; matches: number; avgScore: number | null; winRate: number | null }[];
}

const round1 = (n: number) => Math.round(n * 10) / 10;
const avg = (xs: number[]) => (xs.length === 0 ? null : round1(xs.reduce((a, b) => a + b, 0) / xs.length));

function group(entries: GrowthEntry[]): GroupStats {
  const decided = entries.filter((e) => e.result !== null);
  const wins = entries.filter((e) => e.result === "win").length;
  const scores = entries.flatMap((e) => (e.judged ? [e.judged.total] : []));
  return {
    matches: entries.length,
    wins,
    losses: entries.filter((e) => e.result === "loss").length,
    draws: entries.filter((e) => e.result === "draw").length,
    judged: scores.length,
    avgScore: avg(scores),
    winRate: decided.length === 0 ? null : round1((wins / decided.length) * 100),
  };
}

/** Weakness categories recognised in verdict text (judge prompt asks for these names). */
export const WEAKNESS_PATTERNS: { label: string; re: RegExp }[] = [
  { label: "以偏概全", re: /以偏概全|過度概括|一概而論/ },
  { label: "稻草人", re: /稻草人|曲解對方/ },
  { label: "偷換概念", re: /偷換概念|概念混淆|定義不一致/ },
  { label: "因果推論薄弱", re: /因果|相關不等於/ },
  { label: "滑坡謬誤", re: /滑坡/ },
  { label: "循環論證", re: /循環論證|丐題/ },
  { label: "訴諸情感", re: /訴諸情感|情緒化/ },
  { label: "未回應對方", re: /未回應|沒有回應|迴避|各說各話/ },
  { label: "證據不足", re: /證據不足|缺乏證據|缺少例證|沒有證據|缺乏支持/ },
  { label: "定義或判準不清", re: /定義不清|判準|界定/ },
  { label: "結構鬆散", re: /結構|條理|組織/ },
  { label: "重複論述", re: /重複/ },
];

/** Rule-based training advice per weakest dimension (not AI-generated). */
export const DIMENSION_ADVICE: Record<DimensionKey, string> = {
  argument_evidence: "立論時每個論點都用「主張—理由—例證—連結回辯題」四步完成，並在賽前列出需要查證的資料方向（可用備戰推演）。",
  rebuttal_clash: "反駁前先用一句話準確複述對方論點，再指出其前提、證據或推論中的一個具體問題；練習只打對方的承重論點。",
  cross_examination: "賽前針對對方最可能的論點寫 3 個只能回答是或否的封閉式問題；被質詢時第一句先給明確答案。",
  logic: "每次發言後檢查是否出現以偏概全、因果跳躍或偷換概念；可請天機教練逐則找出謬誤。",
  structure_delivery: "用「第一、第二、最後」組織發言，開頭先講結論；限時 90 秒練習同一段立論，刪掉重複句。",
  rules_conduct: "專注攻擊論點而非人；避免離題與洗版，結辯不提出新論點。",
};

function tagsOf(topic: string | null): string[] {
  if (!topic) return ["自訂辯題"];
  const known = DEBATE_TOPICS.find((t) => t.title === topic);
  return known?.tags?.length ? known.tags : ["自訂辯題"];
}

export function computeGrowth(input: GrowthEntry[]): GrowthReport {
  const entries = [...input].sort((a, b) => b.endedAt.localeCompare(a.endedAt)); // newest first
  const judged = entries.filter((e) => e.judged);

  const dimensions: DimensionStat[] = RUBRIC.map((d) => {
    const pcts = judged.flatMap((e) => {
      const v = e.judged?.dims[d.key];
      return typeof v === "number" ? [(v / d.max) * 100] : [];
    });
    const recent = pcts.slice(0, 5);
    const previous = pcts.slice(5, 10);
    return {
      key: d.key,
      label: d.label,
      max: d.max,
      avgPct: avg(pcts),
      trend: recent.length >= 2 && previous.length >= 2 ? round1((avg(recent) as number) - (avg(previous) as number)) : null,
    };
  });

  const totals = judged.map((e) => (e.judged as { total: number }).total);
  const recentAvg = avg(totals.slice(0, 5));
  const previousAvg = avg(totals.slice(5, 10));

  const weaknessCounts = new Map<string, number>();
  for (const e of judged) {
    const seen = new Set<string>();
    for (const w of e.judged?.weaknesses ?? []) {
      for (const p of WEAKNESS_PATTERNS) if (p.re.test(w)) seen.add(p.label);
    }
    for (const label of seen) weaknessCounts.set(label, (weaknessCounts.get(label) ?? 0) + 1);
  }
  const commonWeaknesses = [...weaknessCounts.entries()]
    .map(([label, count]) => ({ label, count }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label))
    .slice(0, 5);

  const withData = dimensions.filter((d) => d.avgPct !== null);
  const weakestDimension = withData.length ? withData.reduce((a, b) => ((b.avgPct as number) < (a.avgPct as number) ? b : a)) : null;

  const recommendations: string[] = [];
  if (weakestDimension) recommendations.push(`【${weakestDimension.label}】${DIMENSION_ADVICE[weakestDimension.key]}`);
  const declining = dimensions.filter((d) => d.trend !== null && d.trend <= -10 && d.key !== weakestDimension?.key);
  for (const d of declining.slice(0, 1)) recommendations.push(`【${d.label}】最近 5 場比之前下降 ${Math.abs(d.trend as number)}%，${DIMENSION_ADVICE[d.key]}`);
  if (commonWeaknesses[0]) {
    recommendations.push(`判詞中最常出現的問題是「${commonWeaknesses[0].label}」（${commonWeaknesses[0].count} 場），下一場可請天機教練針對這一點分析。`);
  }

  const tagMap = new Map<string, GrowthEntry[]>();
  for (const e of entries) for (const t of tagsOf(e.topic)) tagMap.set(t, [...(tagMap.get(t) ?? []), e]);
  const byTopicTag = [...tagMap.entries()]
    .map(([tag, es]) => {
      const g = group(es);
      return { tag, matches: g.matches, avgScore: g.avgScore, winRate: g.winRate };
    })
    .sort((a, b) => b.matches - a.matches || a.tag.localeCompare(b.tag));

  return {
    totals: {
      matches: entries.length,
      aiPractice: entries.filter((e) => e.isAi).length,
      human: entries.filter((e) => !e.isAi).length,
      ranked: entries.filter((e) => !e.isAi && e.isRated).length,
      judged: judged.length,
    },
    ai: group(entries.filter((e) => e.isAi)),
    human: group(entries.filter((e) => !e.isAi)),
    dimensions,
    scoreTrend: {
      recentAvg,
      previousAvg,
      delta: recentAvg !== null && previousAvg !== null ? round1(recentAvg - previousAvg) : null,
    },
    recent: entries.slice(0, 10).map((e) => ({
      matchId: e.matchId,
      endedAt: e.endedAt,
      topic: e.topic,
      isAi: e.isAi,
      result: e.result,
      score: e.judged?.total ?? null,
    })),
    commonWeaknesses,
    weakestDimension,
    recommendations,
    byTopicTag,
  };
}
