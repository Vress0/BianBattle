"use client";

import AdminBadge from "@/components/admin/AdminBadge";
import { getPhaseLabel } from "@/lib/debate-phases";
import { formatShortTime } from "@/lib/match-display";
import type { PublicAdminBadge } from "@/lib/admin-public";

// 論述紀錄 + 天機評估側欄。Stats are plain message tallies (count / length /
// last strike time) — deliberately NOT presented as AI judge scores; real
// scoring stays 「待天機裁決」 until the judge feature ships.

export interface InsightMessage {
  id: string;
  user_id: string;
  nickname: string | null;
  content: string;
  phase: string | null;
  created_at: string;
}

interface DuelInsightPanelProps {
  title: string;
  accent: "jade" | "ember";
  messages: InsightMessage[];
  adminBadges?: Record<string, PublicAdminBadge>;
}

export default function DuelInsightPanel({ title, accent, messages, adminBadges = {} }: DuelInsightPanelProps) {
  const isJade = accent === "jade";
  const accentText = isJade ? "text-cyan-300" : "text-amber-300";
  const sealCls = isJade
    ? "border-cyan-700/50 bg-cyan-950/40 text-cyan-200"
    : "border-amber-700/50 bg-amber-950/40 text-amber-200";

  const recent = [...messages].slice(-3).reverse();
  const totalChars = messages.reduce((sum, m) => sum + m.content.length, 0);
  const lastAt = messages.length > 0 ? messages[messages.length - 1]!.created_at : null;

  return (
    <aside className="scroll-card hidden min-w-0 flex-col gap-3 rounded-2xl p-4 lg:flex">
      <p className={`text-[10px] font-semibold uppercase tracking-[0.25em] ${accentText}`}>{title}</p>

      {/* Recent strikes */}
      <div className="space-y-2">
        {recent.length === 0 ? (
          <p className="rounded-lg border border-dashed border-slate-700/60 px-3 py-4 text-center text-xs text-slate-600">
            尚未出招
          </p>
        ) : (
          recent.map((m) => {
            const phaseLabel = getPhaseLabel(m.phase);
            return (
              <div key={m.id} className="rounded-lg border border-slate-800/80 bg-[#0a1020] px-3 py-2">
                <p className="flex items-center gap-1.5 text-[10px] text-slate-500">
                  <span className="truncate text-slate-400">{m.nickname ?? m.user_id.slice(0, 8)}</span>
                  <AdminBadge
                    role={adminBadges[m.user_id]?.role}
                    title={adminBadges[m.user_id]?.title}
                    size="xs"
                    showIcon={false}
                  />
                  {phaseLabel && (
                    <span className={`rounded border px-1 py-px text-[9px] ${sealCls}`}>{phaseLabel}</span>
                  )}
                  <span>{formatShortTime(m.created_at)}</span>
                </p>
                <p className="mt-1 break-words text-xs leading-relaxed text-slate-300 [display:-webkit-box] [-webkit-box-orient:vertical] [-webkit-line-clamp:2] overflow-hidden">
                  {m.content}
                </p>
              </div>
            );
          })
        )}
      </div>

      <div className="gold-divider" />

      {/* 天機評估 — honest tallies only, no fake scores */}
      <div>
        <p className="serif-display text-xs font-bold text-amber-50">天機評估</p>
        <dl className="mt-2 space-y-1 text-[11px] text-slate-400">
          <div className="flex justify-between">
            <dt>出招數</dt>
            <dd className="font-mono text-slate-300">{messages.length}</dd>
          </div>
          <div className="flex justify-between">
            <dt>總字數</dt>
            <dd className="font-mono text-slate-300">{totalChars}</dd>
          </div>
          <div className="flex justify-between">
            <dt>最近出招</dt>
            <dd className="font-mono text-slate-300">{lastAt ? formatShortTime(lastAt) : "—"}</dd>
          </div>
        </dl>
        <p className="mt-2 text-[10px] text-slate-600">詳細評分・待天機裁決</p>
      </div>
    </aside>
  );
}
