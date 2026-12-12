"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import UserAvatar from "@/components/user/UserAvatar";
import AdminBadge from "@/components/admin/AdminBadge";
import { formatShortTime } from "@/lib/match-display";
import { getPhaseLabel } from "@/lib/debate-phases";
import { messageTypeLabel } from "@/lib/message-types";
import { replySnippet } from "@/lib/message-replies";
import type { PublicAdminBadge } from "@/lib/admin-public";

// 論戰書簡 — the conversation is the hero of the match room. Tall scroll
// area, side-tinted slips, auto-scroll to the newest strike. Slips sit on the
// same side as their player's panel (正方 left, 反方 right) for everyone, so
// your avatar in the log is on the same side as your seat.
//
// 回覆 (banter): a line can quote the line it answers. Tapping the quote
// scrolls to that line. 天機劍靈 links every comeback to the player line it
// answers; that quote is only shown when the line is not right above it.

export interface ConversationMessage {
  id: string;
  /** null for AI speeches */
  user_id: string | null;
  is_ai?: boolean;
  ai_provider?: string | null;
  side: string;
  content: string;
  phase: string | null;
  message_type: string | null;
  /** The earlier line this one answers (回覆), if any. */
  reply_to_id?: string | null;
  created_at: string;
  nickname: string | null;
  avatarUrl: string | null;
}

interface BattleConversationPanelProps {
  messages: ConversationMessage[];
  currentUserId: string | null;
  adminBadges: Record<string, PublicAdminBadge>;
  lastMsgId: string | null;
  urgent: boolean;
  emptyText: string;
  /** Typing indicator slot, rendered under the list inside the card */
  children?: ReactNode;
  /** Shows a 回覆 button on each line (banter, while the viewer can speak). */
  onReply?: (msg: ConversationMessage) => void;
  /** The line currently picked in the composer, highlighted in the log. */
  replyingToId?: string | null;
}

const SIDE_LABELS: Record<string, string> = { pro: "正方", con: "反方" };

export default function BattleConversationPanel({
  messages,
  currentUserId,
  adminBadges,
  lastMsgId,
  urgent,
  emptyText,
  children,
  onReply,
  replyingToId = null,
}: BattleConversationPanelProps) {
  const endRef = useRef<HTMLDivElement>(null);
  const [jumpedId, setJumpedId] = useState<string | null>(null);
  const jumpTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const indexById = useMemo(() => new Map(messages.map((m, i) => [m.id, i])), [messages]);

  useEffect(() => () => {
    if (jumpTimerRef.current) clearTimeout(jumpTimerRef.current);
  }, []);

  function displayName(msg: ConversationMessage): string {
    if (currentUserId && msg.user_id === currentUserId) return "你";
    return msg.nickname ?? msg.user_id?.slice(0, 8) ?? "—";
  }

  function jumpTo(id: string) {
    document.getElementById(`battle-msg-${id}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
    setJumpedId(id);
    if (jumpTimerRef.current) clearTimeout(jumpTimerRef.current);
    jumpTimerRef.current = setTimeout(() => setJumpedId(null), 1600);
  }

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length]);

  return (
    <div
      className={`flex min-w-0 flex-col rounded-2xl border bg-[#080d1a]/90 transition-shadow duration-500 lg:min-h-0 lg:flex-1 lg:overflow-hidden ${
        urgent
          ? "border-rose-500/40 shadow-[0_0_26px_-8px_rgba(225,29,72,0.5)]"
          : "border-amber-100/12 shadow-xl shadow-black/40"
      }`}
    >
      <div className="flex shrink-0 items-center justify-between border-b border-amber-100/10 px-4 py-2 lg:px-3 lg:py-1.5">
        <p className="text-[10px] font-semibold uppercase tracking-[0.3em] text-amber-200/70">
          論戰書簡・BATTLE LOG
        </p>
        <span className="serif-display text-xs text-amber-200/50">對</span>
      </div>

      {/* Messages */}
      <div className="h-[420px] overflow-y-auto p-4 md:h-[480px] lg:h-auto lg:min-h-0 lg:flex-1 lg:p-3 xl:h-auto">
        {messages.length === 0 ? (
          <p className="pt-10 text-center text-sm text-slate-500">{emptyText}</p>
        ) : (
          <div className="space-y-3">
            {messages.map((msg, i) => {
              const isOwn = !!currentUserId && msg.user_id === currentUserId;
              const alignRight = msg.side === "con";
              const sideLabel = SIDE_LABELS[msg.side] ?? "未知";
              const senderName = displayName(msg);
              const targetIndex = msg.reply_to_id ? indexById.get(msg.reply_to_id) : undefined;
              const target = targetIndex !== undefined ? messages[targetIndex] : null;
              // The AI links every comeback; a quote of the line right above is noise.
              const showQuote = !!target && !(msg.is_ai && targetIndex === i - 1);
              const highlighted = jumpedId === msg.id || replyingToId === msg.id;
              const badge = msg.user_id ? adminBadges[msg.user_id] : undefined;
              const strikeLabel = messageTypeLabel(msg.message_type) ?? getPhaseLabel(msg.phase);

              return (
                <div
                  key={msg.id}
                  id={`battle-msg-${msg.id}`}
                  className={`group flex items-end gap-1.5 ${alignRight ? "justify-end" : "justify-start"}`}
                >
                  {!alignRight && (
                    <UserAvatar
                      avatarUrl={msg.avatarUrl}
                      nickname={msg.nickname}
                      size="xs"
                      side={msg.side === "pro" ? "pro" : "con"}
                      className="mb-0.5"
                    />
                  )}
                  <div
                    className={`max-w-[78%] rounded-2xl px-3.5 py-2.5 sm:max-w-[72%] lg:px-3 lg:py-2 ${
                      msg.side === "pro"
                        ? "border border-cyan-400/20 bg-gradient-to-br from-cyan-950/55 to-[#0a1526]"
                        : "border border-amber-300/20 bg-gradient-to-br from-amber-950/40 to-[#160e0c]"
                    }${highlighted ? " ring-2 ring-amber-300/70" : isOwn ? " ring-1 ring-amber-100/15" : ""}${lastMsgId === msg.id ? " duel-bubble-flash" : ""} transition-shadow`}
                  >
                    <p className={`mb-1 flex flex-wrap items-center gap-1.5 text-xs text-slate-400 ${alignRight ? "justify-end text-right" : "justify-start text-left"}`}>
                      <span>{senderName}</span>
                      <AdminBadge role={badge?.role} title={badge?.title} size="xs" />
                      {msg.is_ai && (
                        <span
                          className={`rounded px-1 py-px text-[9px] font-bold ${
                            msg.ai_provider === "mock"
                              ? "border border-rose-300/50 bg-rose-500/15 text-rose-100"
                              : "border border-cyan-300/40 bg-cyan-500/10 text-cyan-100"
                          }`}
                          title={msg.ai_provider === "mock" ? "MOCK 測試發言，非真實 AI" : "AI 生成發言"}
                        >
                          {msg.ai_provider === "mock" ? "MOCK" : "AI"}
                        </span>
                      )}
                      <span>· {sideLabel} · {formatShortTime(msg.created_at)}</span>
                      {strikeLabel && <span className="text-amber-200/60"> · 「{strikeLabel}」</span>}
                      {onReply && (
                        <button
                          type="button"
                          onClick={() => onReply(msg)}
                          className="rounded px-1.5 py-px text-[11px] text-amber-200/80 transition hover:bg-amber-200/10 hover:text-amber-100 focus-visible:opacity-100 [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100"
                          aria-label={`回覆${senderName}的這句`}
                        >
                          ↩ 回覆
                        </button>
                      )}
                    </p>
                    {showQuote && target && (
                      <button
                        type="button"
                        onClick={() => jumpTo(target.id)}
                        className={`mb-1.5 block w-full rounded-lg border-l-2 bg-black/25 px-2 py-1 text-xs text-slate-300 transition hover:bg-black/40 ${
                          alignRight ? "text-right" : "text-left"
                        } ${target.side === "pro" ? "border-cyan-300/60" : "border-amber-300/60"}`}
                        title="跳到被回覆的那句"
                      >
                        <span className="font-medium text-slate-200">↩ {displayName(target)}</span>
                        <span className="text-slate-400">：{replySnippet(target.content)}</span>
                      </button>
                    )}
                    <p className="break-words text-sm leading-relaxed text-white sm:text-[15px] lg:text-sm">{msg.content}</p>
                  </div>
                  {alignRight && (
                    <UserAvatar
                      avatarUrl={msg.avatarUrl}
                      nickname={msg.nickname}
                      size="xs"
                      side={msg.side === "pro" ? "pro" : "con"}
                      className="mb-0.5"
                    />
                  )}
                </div>
              );
            })}
            <div ref={endRef} />
          </div>
        )}
      </div>

      {children && <div className="shrink-0 border-t border-amber-100/10 px-4 py-1.5 lg:px-3 lg:py-1">{children}</div>}
    </div>
  );
}
