"use client";

import { useEffect, useRef, useState, useCallback } from "react";
import type { FormEvent, KeyboardEvent as ReactKeyboardEvent, ReactNode } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import type { DbMatch, DbMatchMessage, DbMatchTypingStatus } from "@/types";
import TypingIndicator from "@/components/match/TypingIndicator";
import SpeechInputButton from "@/components/match/SpeechInputButton";
import PlayerInfoModal from "@/components/match/PlayerInfoModal";
import PlayerSidePanel from "@/components/match/PlayerSidePanel";
import BattleConversationPanel from "@/components/match/BattleConversationPanel";
import DuelActionSeals, { DUEL_ACTION_PLACEHOLDERS, type DuelActionKey } from "@/components/match/DuelActionSeals";
import AiJudgementPanel from "@/components/match/AiJudgementPanel";
import MatchLifecycleModal from "@/components/match/MatchLifecycleModal";
import type { PublicModerationStatus } from "@/lib/moderation-display";
import UserAvatar from "@/components/user/UserAvatar";
import { useUserStatusRealtime, type StatusMap } from "@/hooks/useUserStatusRealtime";
import { GRACE_PERIOD_SECONDS } from "@/lib/match-rules";
import type { UserMatchResultKey } from "@/lib/match-display";
import DebateTimerPanel from "@/components/match/DebateTimerPanel";
import { DEBATE_PHASE_COUNT } from "@/lib/debate-phases";
import { ACTION_TO_MESSAGE_TYPE } from "@/lib/message-types";
import type { PublicAdminBadge } from "@/lib/admin-public";
import { useSpeechRecognitionInput } from "@/hooks/useSpeechRecognitionInput";
import RankIcon from "@/components/brand/RankIcon";
import { getRankFromMmr } from "@/lib/rank";

// ─── Prop types ──────────────────────────────────────────────────────────────

interface PlayerInfo {
  user_id: string;
  nickname: string | null;
  disconnected_at: string | null;
  forfeit_deadline_at: string | null;
  avatar_url: string | null;
  bio: string | null;
  wins: number;
  losses: number;
  debate_mmr: number;
  banter_mmr: number;
}

interface MatchRoomProps {
  match: Pick<
    DbMatch,
    | "id" | "title" | "mode" | "status" | "topic" | "pro_position" | "con_position"
    | "started_at" | "ended_at" | "ended_reason" | "winner_side" | "is_rated"
    | "current_phase" | "current_turn_side" | "phase_index" | "phase_started_at" | "phase_deadline_at"
  >;
  proPlayer: PlayerInfo | null;
  conPlayer: PlayerInfo | null;
  proRecentResults: UserMatchResultKey[];
  conRecentResults: UserMatchResultKey[];
  proModerationStatus?: PublicModerationStatus;
  conModerationStatus?: PublicModerationStatus;
  initialStatuses: StatusMap;
  adminBadges: Record<string, PublicAdminBadge>;
  messages: (Pick<DbMatchMessage, "id" | "user_id" | "side" | "content" | "round" | "phase" | "message_type" | "created_at" | "nickname"> & { avatarUrl: string | null })[];
  currentUserId: string | null;
}

// ─── Module-level helpers ─────────────────────────────────────────────────────

async function postStatusHeartbeat(
  status: "online" | "in_match",
  matchId: string | null = null
) {
  try {
    await fetch("/api/status/heartbeat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status, matchId }),
    });
  } catch {
    // silently ignore
  }
}

// ─── Constants & helpers ──────────────────────────────────────────────────────

const STATUS_LABELS: Record<string, string> = {
  waiting: "等待對手",
  active: "對戰中",
  finished: "已結束",
  cancelled: "已取消",
};

const TYPING_THROTTLE_MS = 1000;
const TYPING_IDLE_MS = 2500;
const TYPING_STALE_MS = 5000;
const TYPING_POLL_MS = 2000;
const TIMEOUT_CHECK_MS = 10000;
const PHASE_ADVANCE_POLL_MS = 2500;
const PHASE_TICK_MS = 250;
const MATCH_PRESENCE_HEARTBEAT_MS = 20_000;
const SPECTATOR_POLL_MS = 10_000;
const PUSH_TO_TALK_KEY = "bianbattle_push_to_talk_enabled";


function endedBannerText(
  status: string,
  endedReason: string | null,
  winnerSide: string | null
): string | null {
  if (status !== "finished" && status !== "cancelled") return null;
  const winner = winnerSide === "pro" ? "正方" : winnerSide === "con" ? "反方" : null;
  const loser = winnerSide === "pro" ? "反方" : winnerSide === "con" ? "正方" : null;
  switch (endedReason) {
    case "debate_finished":
      return "辯論已收卷，等待天機裁決。";
    case "grace_surrender":
      return "比賽已取消：開局 15 秒內認輸，不計入戰績";
    case "grace_leave":
      return "比賽已取消：開局 15 秒內離開，不計入戰績";
    case "surrender":
      return winner && loser ? `戰局已定：${winner}獲勝（${loser}認輸）。` : "戰局已定，對手認輸。";
    case "timeout":
      return winner && loser ? `${loser}逾時未歸，判定棄戰：${winner}獲勝。` : "對手逾時未歸，判定棄戰。";
    case "cancelled":
      return "戰帖已撤。";
    default:
      return status === "cancelled" ? "戰帖已撤。" : "戰局已收卷。";
  }
}

interface SpectatorInfo {
  userId: string;
  nickname: string | null;
  avatarUrl: string | null;
  mmr: number;
  rankName: string;
  rankIconUrl: string;
  lastSeenAt: string;
}

function SpectatorRoster({
  compact = false,
  mode,
  spectators,
  count,
  loading,
}: {
  compact?: boolean;
  mode: "debate" | "banter";
  spectators: SpectatorInfo[];
  count: number;
  loading: boolean;
}) {
  const visible = spectators.slice(0, 12);
  const body = (
    <>
      <div className="flex items-center justify-between gap-3">
        <div>
          <p className="serif-display text-sm font-bold text-amber-50">觀戰名冊</p>
          <p className="mt-0.5 text-xs text-slate-500">
            {loading ? "校準中" : `${count} 人`}
          </p>
        </div>
        <button
          type="button"
          disabled
          className="rounded-lg border border-amber-100/10 px-2.5 py-1 text-xs text-slate-600"
        >
          查看全部
        </button>
      </div>
      {visible.length > 0 ? (
        <div className="mt-3 max-h-48 space-y-2 overflow-y-auto pr-1 lg:max-h-44">
          {visible.map((spectator) => (
            <div
              key={spectator.userId}
              className="flex min-w-0 items-center gap-2 rounded-xl border border-amber-100/10 bg-[#07101f]/70 px-2.5 py-2"
            >
              <UserAvatar
                avatarUrl={spectator.avatarUrl}
                nickname={spectator.nickname}
                size="sm"
              />
              <div className="min-w-0 flex-1">
                <p className="flex min-w-0 items-center gap-1.5">
                  <span className="truncate text-xs font-semibold text-amber-50">
                    {spectator.nickname ?? spectator.userId.slice(0, 8)}
                  </span>
                  <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-400 shadow-[0_0_6px_rgba(52,211,153,0.75)]" />
                </p>
                <p className="mt-0.5 flex min-w-0 items-center gap-1 text-[10px] text-slate-500">
                  <RankIcon
                    mode={mode}
                    rankTitle={spectator.rankName}
                    size="sm"
                    className="!h-5 !w-5 !p-0.5"
                  />
                  <span className="truncate">
                    {spectator.rankName}・{spectator.mmr.toLocaleString()}
                  </span>
                </p>
              </div>
            </div>
          ))}
          {count > visible.length && (
            <p className="text-center text-[11px] text-slate-500">另有 {count - visible.length} 位道友觀戰中</p>
          )}
        </div>
      ) : (
        <div className="mt-3 rounded-xl border border-dashed border-amber-100/15 px-3 py-5 text-center">
          <p className="text-xs text-slate-500">{loading ? "正在巡查觀戰席…" : "暫無觀戰修士"}</p>
        </div>
      )}
    </>
  );

  if (compact) {
    return (
      <details className="scroll-card mt-3 rounded-2xl p-4 lg:hidden">
        <summary className="cursor-pointer list-none text-sm font-semibold text-amber-100">
          觀戰名冊 <span className="text-slate-500">{loading ? "校準中" : `${count} 人`}</span>
        </summary>
        <div className="mt-3">{body}</div>
      </details>
    );
  }

  return (
    <section className="scroll-card shrink-0 rounded-2xl p-4">
      {body}
    </section>
  );
}

// ─── Component ───────────────────────────────────────────────────────────────

export default function MatchRoom({
  match,
  proPlayer,
  conPlayer,
  proRecentResults,
  conRecentResults,
  proModerationStatus = "active",
  conModerationStatus = "active",
  initialStatuses,
  adminBadges,
  messages,
  currentUserId,
}: MatchRoomProps) {
  const router = useRouter();

  // Message input
  const [content, setContent] = useState("");
  // 行動印章 — local visual categorisation; only swaps the placeholder
  const [selectedAction, setSelectedAction] = useState<DuelActionKey>("argument");
  const [interimTranscript, setInterimTranscript] = useState("");
  const [speechListening, setSpeechListening] = useState(false);
  const [pushToTalkEnabled, setPushToTalkEnabled] = useState(false);
  const [pushToTalkHolding, setPushToTalkHolding] = useState(false);
  const [pushToTalkNotice, setPushToTalkNotice] = useState<string | null>(null);
  const [isComposingMessage, setIsComposingMessage] = useState(false);
  const [actionLoading, setActionLoading] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pushToTalkSpeech = useSpeechRecognitionInput();
  const {
    mounted: pushToTalkMounted,
    supported: pushToTalkSupported,
    isListening: pushToTalkListening,
    transcript: pushToTalkTranscript,
    error: pushToTalkError,
    startListening: startPushToTalkListening,
    stopListening: stopPushToTalkListening,
    abortListening: abortPushToTalkListening,
    resetTranscript: resetPushToTalkTranscript,
  } = pushToTalkSpeech;

  // Typing
  const [typingStatuses, setTypingStatuses] = useState<DbMatchTypingStatus[]>([]);
  const typingThrottleRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const typingIdleRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastTypingSentRef = useRef<number>(0);
  const contentRef = useRef("");
  const canSpeakNowRef = useRef(false);
  const pushToTalkActiveRef = useRef(false);
  const pushToTalkSubmitRef = useRef(false);

  // Grace period countdown — null until useEffect measures it (avoids server/client mismatch)
  const [graceLeft, setGraceLeft] = useState<number | null>(null);

  // Debate phase countdown — null until first tick (hydration-safe)
  const [debateSecondsLeft, setDebateSecondsLeft] = useState<number | null>(null);
  const [isAdvancing, setIsAdvancing] = useState(false);
  const advanceInFlightRef = useRef(false);
  const lastAdvanceAtRef = useRef(0);

  // Opponent forfeit countdown (seconds left until deadline, or null)
  const [forfeitLeft, setForfeitLeft] = useState<number | null>(null);

  // Copy-link button — only touches navigator.clipboard after mount (hydration-safe)
  const [mounted, setMounted] = useState(false);
  const [copyStatus, setCopyStatus] = useState<"idle" | "copied" | "error">("idle");

  // Player info modal
  const [playerInfoModal, setPlayerInfoModal] = useState<{ userId: string; side: string } | null>(null);

  // 戰局判令 modals — one visible at a time (result > confirm > opp-dc > return)
  const [confirmModal, setConfirmModal] = useState<"surrender" | "leave" | null>(null);
  const [showResultModal, setShowResultModal] = useState(false);
  const [oppDcAck, setOppDcAck] = useState(false);
  const [showReturnNotice, setShowReturnNotice] = useState(false);
  const [oppReturnedToast, setOppReturnedToast] = useState(false);
  const [spectators, setSpectators] = useState<SpectatorInfo[]>([]);
  const [spectatorCount, setSpectatorCount] = useState(0);
  const [spectatorsLoading, setSpectatorsLoading] = useState(false);

  const messageInputRef = useRef<HTMLTextAreaElement | null>(null);

  // ─── Derived state ──────────────────────────────────────────────────────────

  const currentSide =
    proPlayer?.user_id === currentUserId
      ? "pro"
      : conPlayer?.user_id === currentUserId
        ? "con"
        : null;
  const isParticipant = currentSide !== null;
  const isWaiting = match.status === "waiting";
  const isActive = match.status === "active";
  const isOngoing = isWaiting || isActive;
  const isEnded = match.status === "finished" || match.status === "cancelled";
  const autoJudgeEligible =
    match.status === "finished" &&
    match.ended_reason === "debate_finished" &&
    match.mode === "debate";
  const inGracePeriod = isActive && graceLeft !== null && graceLeft > 0;

  const fetchSpectators = useCallback(async () => {
    if (!currentUserId) {
      setSpectators([]);
      setSpectatorCount(0);
      return;
    }
    setSpectatorsLoading(true);
    try {
      const res = await fetch(`/api/matches/${match.id}/spectators`);
      if (!res.ok) return;
      const json = (await res.json()) as { spectators?: SpectatorInfo[]; count?: number };
      setSpectators(json.spectators ?? []);
      setSpectatorCount(json.count ?? 0);
    } catch {
      // Spectator roster is best-effort; never disturb the match room.
    } finally {
      setSpectatorsLoading(false);
    }
  }, [currentUserId, match.id]);

  const opponentPlayer = currentSide === "pro" ? conPlayer : currentSide === "con" ? proPlayer : null;
  // Extracted to a plain variable so the forfeit-countdown effect dep array is never optional-chained
  const opponentDeadline = opponentPlayer?.forfeit_deadline_at ?? null;

  const opponentDisconnected =
    match.status === "active" &&
    match.ended_at === null &&
    match.ended_reason === null &&
    opponentPlayer?.disconnected_at != null;

  // Status → result-modal transition (state adjustment during render)
  const [prevStatus, setPrevStatus] = useState(match.status);
  if (prevStatus !== match.status) {
    setPrevStatus(match.status);
    if ((match.status === "finished" || match.status === "cancelled") && !autoJudgeEligible) {
      setShowResultModal(true);
    }
  }

  // Opponent reconnect: reset the ack + fire a toast
  const [prevOppDc, setPrevOppDc] = useState(opponentDisconnected);
  if (prevOppDc !== opponentDisconnected) {
    setPrevOppDc(opponentDisconnected);
    if (!opponentDisconnected) {
      setOppDcAck(false);
      if (isActive) setOppReturnedToast(true);
    }
  }

  const modeLabel = match.mode === "debate" ? "辯論" : "嘴砲";
  const modeHref = match.mode === "debate" ? "/rooms/debate" : "/rooms/banter";

  // ─── Debate turn state ──────────────────────────────────────────────────────
  // Matches activated before the phase migration have current_phase=null and
  // remain free-form — same as banter (mirrors the server-side carve-out).
  const isDebate = match.mode === "debate" && match.current_phase !== null;
  const isMyTurn = !isDebate || (currentSide !== null && match.current_turn_side === currentSide);
  const phaseExpired = isDebate && debateSecondsLeft !== null && debateSecondsLeft <= 0;
  // The one gate for input / voice / typing-status. Banter stays free-for-all.
  const canSpeakNow = isActive && isParticipant && (!isDebate || (isMyTurn && !phaseExpired));
  const blockingComposerModalOpen =
    playerInfoModal !== null ||
    confirmModal !== null ||
    showResultModal ||
    (opponentDisconnected && isActive && !isEnded && isParticipant && !oppDcAck) ||
    (showReturnNotice && isActive);
  const anySpeechListening = speechListening || pushToTalkListening;
  const shouldFocusComposer =
    canSpeakNow && !actionLoading && !anySpeechListening && !blockingComposerModalOpen;

  // Live status for both players
  const playerIds = [proPlayer?.user_id, conPlayer?.user_id].filter(Boolean) as string[];
  const statusMap = useUserStatusRealtime(playerIds, initialStatuses);

  const focusComposerSoon = useCallback(
    (delay = 0) => {
      if (!canSpeakNow || anySpeechListening || blockingComposerModalOpen) return;
      const timer = window.setTimeout(() => {
        window.requestAnimationFrame(() => {
          if (!canSpeakNow || anySpeechListening || blockingComposerModalOpen) return;
          if (messageInputRef.current && !messageInputRef.current.disabled) {
            messageInputRef.current.focus({ preventScroll: true });
          }
        });
      }, delay);
      return () => window.clearTimeout(timer);
    },
    [anySpeechListening, blockingComposerModalOpen, canSpeakNow]
  );

  useEffect(() => {
    if (!currentUserId) return;

    const postPresence = () => {
      fetch(`/api/matches/${match.id}/presence`, { method: "POST" }).catch(() => {});
    };

    postPresence();
    const id = window.setInterval(postPresence, MATCH_PRESENCE_HEARTBEAT_MS);
    return () => window.clearInterval(id);
  }, [currentUserId, match.id]);

  useEffect(() => {
    if (!currentUserId) return;

    const firstFetch = window.setTimeout(() => {
      void fetchSpectators();
    }, 0);
    const id = window.setInterval(() => {
      void fetchSpectators();
    }, SPECTATOR_POLL_MS);
    return () => {
      window.clearTimeout(firstFetch);
      window.clearInterval(id);
    };
  }, [currentUserId, fetchSpectators]);


  // ─── Speech helpers ─────────────────────────────────────────────────────────

  useEffect(() => {
    contentRef.current = content;
  }, [content]);

  useEffect(() => {
    canSpeakNowRef.current = canSpeakNow;
  }, [canSpeakNow]);

  useEffect(() => {
    const id = window.setTimeout(() => {
      try {
        setPushToTalkEnabled(window.localStorage.getItem(PUSH_TO_TALK_KEY) === "true");
      } catch {
        // localStorage can be unavailable; keep the default off.
      }
    }, 0);
    return () => window.clearTimeout(id);
  }, []);

  useEffect(() => {
    if (!pushToTalkNotice) return;
    const id = window.setTimeout(() => setPushToTalkNotice(null), 3000);
    return () => window.clearTimeout(id);
  }, [pushToTalkNotice]);

  // Appends only the NEW final speech fragment using functional update — never
  // reads stale `content` closure, so earlier typed text is never overwritten.
  const appendTranscript = useCallback((text: string) => {
    const cleanedNext = text.trim();
    if (!cleanedNext) return;
    setContent((prev) => {
      const cleanedPrev = prev.trim();
      return cleanedPrev ? `${cleanedPrev} ${cleanedNext}` : cleanedNext;
    });
  }, []);

  // ─── Typing helpers ─────────────────────────────────────────────────────────

  const setTypingInDb = useCallback(
    async (isTyping: boolean) => {
      if (!currentUserId || !currentSide) return;
      const supabase = createClient();
      await supabase.from("match_typing_status").upsert(
        {
          match_id: match.id,
          user_id: currentUserId,
          side: currentSide,
          is_typing: isTyping,
          last_typed_at: new Date().toISOString(),
        },
        { onConflict: "match_id,user_id" }
      );
    },
    [match.id, currentUserId, currentSide]
  );

  // ─── Effects ────────────────────────────────────────────────────────────────

  // Poll opponent typing status
  useEffect(() => {
    if (!isOngoing) return;
    async function fetchTyping() {
      const supabase = createClient();
      const { data } = await supabase
        .from("match_typing_status")
        .select("match_id, user_id, side, is_typing, last_typed_at")
        .eq("match_id", match.id)
        .eq("is_typing", true);
      if (data) {
        const cutoff = new Date(Date.now() - TYPING_STALE_MS).toISOString();
        setTypingStatuses(data.filter((s: DbMatchTypingStatus) => s.last_typed_at > cutoff));
      }
    }
    fetchTyping();
    const pollId = setInterval(fetchTyping, TYPING_POLL_MS);
    return () => clearInterval(pollId);
  }, [isOngoing, match.id]);

  // Clear typing on unmount
  useEffect(() => {
    return () => {
      if (currentUserId && currentSide) {
        const supabase = createClient();
        supabase
          .from("match_typing_status")
          .upsert(
            {
              match_id: match.id,
              user_id: currentUserId,
              side: currentSide,
              is_typing: false,
              last_typed_at: new Date().toISOString(),
            },
            { onConflict: "match_id,user_id" }
          )
          .then(() => {});
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Keep the composer ready when it is our turn, but never steal focus from
  // spectators, modals, speech input, or ended matches.
  useEffect(() => {
    if (!isParticipant || isEnded || !canSpeakNow) {
      messageInputRef.current?.blur();
      return;
    }
    if (!shouldFocusComposer) return;
    return focusComposerSoon(120);
  }, [
    canSpeakNow,
    currentSide,
    focusComposerSoon,
    isEnded,
    isParticipant,
    match.current_turn_side,
    match.status,
    shouldFocusComposer,
  ]);

  // Auto-refresh every 5 s while ongoing
  useEffect(() => {
    if (!isOngoing) return;
    const id = setInterval(() => router.refresh(), 5000);
    return () => clearInterval(id);
  }, [isOngoing, router]);

  // Grace period countdown
  useEffect(() => {
    if (match.status !== "active" || !match.started_at) return;
    const startedMs = new Date(match.started_at).getTime();
    const id = setInterval(() => {
      const elapsed = (Date.now() - startedMs) / 1000;
      setGraceLeft(Math.max(0, Math.ceil(GRACE_PERIOD_SECONDS - elapsed)));
    }, 300);
    return () => clearInterval(id);
  }, [match.status, match.started_at]);

  // ─── Debate phase timer ─────────────────────────────────────────────────────

  // Server-decided phase advance. Guarded so overlapping ticks/polls can't
  // stack requests; server no-ops unless the DB deadline has truly passed.
  const triggerAdvancePhase = useCallback(async () => {
    if (advanceInFlightRef.current) return;
    if (Date.now() - lastAdvanceAtRef.current < 1500) return;
    advanceInFlightRef.current = true;
    lastAdvanceAtRef.current = Date.now();
    setIsAdvancing(true);
    try {
      const res = await fetch(`/api/matches/${match.id}/advance-phase`, { method: "POST" });
      if (res.ok) {
        const data = (await res.json()) as { changed?: boolean };
        if (data.changed) router.refresh();
      }
    } catch {
      // network hiccup — next poll retries
    } finally {
      advanceInFlightRef.current = false;
      setIsAdvancing(false);
    }
  }, [match.id, router]);

  // Local 1s-resolution countdown from the server-set deadline; fires an
  // immediate advance the moment it crosses zero.
  useEffect(() => {
    if (!isDebate || !isActive || !match.phase_deadline_at) return;
    const deadlineMs = new Date(match.phase_deadline_at).getTime();
    let firedExpiry = false;
    const tick = () => {
      const left = Math.ceil((deadlineMs - Date.now()) / 1000);
      setDebateSecondsLeft(left > 0 ? left : 0);
      if (left <= 0 && !firedExpiry) {
        firedExpiry = true;
        triggerAdvancePhase();
      }
    };
    const id = setInterval(tick, PHASE_TICK_MS);
    return () => clearInterval(id);
  }, [isDebate, isActive, match.phase_deadline_at, triggerAdvancePhase]);

  // Backstop poll — catches the case where every client slept through expiry.
  useEffect(() => {
    if (!isDebate || !isActive || !match.phase_deadline_at) return;
    const deadlineMs = new Date(match.phase_deadline_at).getTime();
    const id = setInterval(() => {
      if (Date.now() >= deadlineMs) triggerAdvancePhase();
    }, PHASE_ADVANCE_POLL_MS);
    return () => clearInterval(id);
  }, [isDebate, isActive, match.phase_deadline_at, triggerAdvancePhase]);

  // When the turn moves away from us (or expires), stop reporting "typing" so
  // the opponent never sees a ghost indicator during their own round.
  useEffect(() => {
    if (!isParticipant || canSpeakNow) return;
    if (typingThrottleRef.current) clearTimeout(typingThrottleRef.current);
    if (typingIdleRef.current) clearTimeout(typingIdleRef.current);
    setTypingInDb(false);
  }, [canSpeakNow, isParticipant, setTypingInDb]);

  // Opponent forfeit countdown — deps array is always exactly 4 items, never conditional
  useEffect(() => {
    if (!opponentDeadline || !isActive || match.ended_at !== null || match.ended_reason !== null) return;
    const deadlineMs = new Date(opponentDeadline).getTime();
    const id = setInterval(() => {
      setForfeitLeft(Math.max(0, Math.ceil((deadlineMs - Date.now()) / 1000)));
    }, 500);
    return () => clearInterval(id);
  }, [opponentDeadline, isActive, match.ended_at, match.ended_reason]);

  // Detect mount before allowing clipboard access (hydration-safe)
  useEffect(() => {
    const id = setTimeout(() => setMounted(true), 0);
    return () => clearTimeout(id);
  }, []);

  // Arriving shortly after the match ended → show the verdict once
  useEffect(() => {
    if (autoJudgeEligible) return;
    if (!isEnded || !isParticipant || !match.ended_at) return;
    if (Date.now() - new Date(match.ended_at).getTime() > 10 * 60_000) return;
    const id = setTimeout(() => setShowResultModal(true), 0);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 你已重返擂台 — our own seat was flagged disconnected when we came back
  useEffect(() => {
    const me = currentSide === "pro" ? proPlayer : currentSide === "con" ? conPlayer : null;
    if (!isActive || !me?.disconnected_at) return;
    const id = setTimeout(() => setShowReturnNotice(true), 0);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Auto-hide the opponent-returned toast
  useEffect(() => {
    if (!oppReturnedToast) return;
    const id = setTimeout(() => setOppReturnedToast(false), 4000);
    return () => clearTimeout(id);
  }, [oppReturnedToast]);

  // Poll check-timeout when active
  useEffect(() => {
    if (!isActive) return;
    const id = setInterval(async () => {
      const res = await fetch(`/api/matches/${match.id}/check-timeout`, { method: "POST" });
      if (res.ok) {
        const data = (await res.json()) as { changed?: boolean };
        if (data.changed) router.refresh();
      }
    }, TIMEOUT_CHECK_MS);
    return () => clearInterval(id);
  }, [isActive, match.id, router]);

  // Public status heartbeat — in_match while participant, online when match ends
  useEffect(() => {
    if (!isParticipant || !currentUserId) return;

    // Match ended — revert to online and stop heartbeat
    if (isEnded) {
      postStatusHeartbeat("online").catch(() => {});
      return;
    }

    postStatusHeartbeat("in_match", match.id).catch(() => {});
    const id = setInterval(() => postStatusHeartbeat("in_match", match.id), 30_000);

    function handleVisibility() {
      if (document.visibilityState === "visible") {
        postStatusHeartbeat("in_match", match.id).catch(() => {});
      }
    }
    document.addEventListener("visibilitychange", handleVisibility);

    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", handleVisibility);
      // Fire-and-forget online signal when leaving the page
      fetch("/api/status/heartbeat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: "online", matchId: null }),
        keepalive: true,
      }).catch(() => {});
    };
  }, [isParticipant, currentUserId, isEnded, match.id]);

  // ─── Handlers ───────────────────────────────────────────────────────────────

  function handleContentChange(value: string) {
    setContent(value);
    if (!currentUserId || !currentSide) return;
    // Not our turn (debate) → never report is_typing
    if (!canSpeakNow) return;
    if (typingIdleRef.current) clearTimeout(typingIdleRef.current);
    const now = Date.now();
    const timeSinceLast = now - lastTypingSentRef.current;
    if (timeSinceLast > TYPING_THROTTLE_MS) {
      lastTypingSentRef.current = now;
      setTypingInDb(true);
    } else {
      if (typingThrottleRef.current) clearTimeout(typingThrottleRef.current);
      typingThrottleRef.current = setTimeout(() => {
        lastTypingSentRef.current = Date.now();
        setTypingInDb(true);
      }, TYPING_THROTTLE_MS - timeSinceLast);
    }
    typingIdleRef.current = setTimeout(() => setTypingInDb(false), TYPING_IDLE_MS);
  }

  const sendMessageText = useCallback(
    async (messageText: string) => {
      const cleaned = messageText.trim();
      if (!cleaned || !isParticipant || !currentUserId) return false;
      if (actionLoading) return false;
      if (!canSpeakNow) return false;
      setActionLoading(true);
      setError(null);
      let sentSuccessfully = false;
      if (typingThrottleRef.current) clearTimeout(typingThrottleRef.current);
      if (typingIdleRef.current) clearTimeout(typingIdleRef.current);
      setTypingInDb(false);
      try {
        const res = await fetch(`/api/matches/${match.id}/messages`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ content: cleaned, messageType: ACTION_TO_MESSAGE_TYPE[selectedAction] }),
        });
        const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
        if (!res.ok || !data.ok) {
          setError(data.error ?? "發送失敗，請稍後再試。");
          router.refresh();
        } else {
          setContent("");
          contentRef.current = "";
          setInterimTranscript("");
          sentSuccessfully = true;
          router.refresh();
        }
      } catch {
        setError("發送失敗，請稍後再試。");
      }
      setActionLoading(false);
      if (sentSuccessfully) focusComposerSoon(0);
      return sentSuccessfully;
    },
    [actionLoading, canSpeakNow, currentUserId, focusComposerSoon, isParticipant, match.id, router, selectedAction, setTypingInDb]
  );

  function handleComposerKeyDown(e: ReactKeyboardEvent<HTMLTextAreaElement>) {
    if (e.key !== "Enter" || e.shiftKey) return;
    e.preventDefault();
    if (!content.trim() || !canSpeakNow || actionLoading) return;
    e.currentTarget.form?.requestSubmit();
  }

  async function handleJoin(side: "pro" | "con") {
    if (!currentUserId) return;
    setActionLoading(true);
    setError(null);
    const supabase = createClient();
    const { error: joinErr } = await supabase.from("match_players").insert({
      match_id: match.id,
      user_id: currentUserId,
      side,
    });
    if (joinErr) {
      setError(joinErr.code === "23505" ? "此位置已被佔用，請選擇另一方。" : "加入失敗，請稍後再試。");
    } else {
      // Immediately mark in_match before router.refresh() propagates
      postStatusHeartbeat("in_match", match.id).catch(() => {});
      router.refresh();
    }
    setActionLoading(false);
  }

  async function handleSendMessage(e: FormEvent) {
    e.preventDefault();
    await sendMessageText(content);
  }

  function setPushToTalkPreference(nextEnabled: boolean) {
    if (nextEnabled && pushToTalkMounted && !pushToTalkSupported) {
      setPushToTalkNotice("此瀏覽器不支援空白鍵語音發言");
      return;
    }
    setPushToTalkEnabled(nextEnabled);
    try {
      window.localStorage.setItem(PUSH_TO_TALK_KEY, nextEnabled ? "true" : "false");
    } catch {
      // localStorage is best-effort.
    }
    if (!nextEnabled) {
      pushToTalkActiveRef.current = false;
      setPushToTalkHolding(false);
      abortPushToTalkListening();
    }
  }

  function shouldIgnorePushToTalkTarget(target: EventTarget | null) {
    if (!(target instanceof HTMLElement)) return false;
    if (target.isContentEditable) return true;
    const tag = target.tagName;
    return tag === "INPUT" || tag === "SELECT" || tag === "BUTTON" || tag === "A";
  }

  function isPlainSpaceKey(e: globalThis.KeyboardEvent) {
    return (
      (e.code === "Space" || e.key === " " || e.key === "Spacebar") &&
      !e.shiftKey &&
      !e.ctrlKey &&
      !e.metaKey &&
      !e.altKey
    );
  }

  useEffect(() => {
    if (!pushToTalkEnabled) return;

    function canStartPushToTalk() {
      return (
        pushToTalkSupported &&
        isParticipant &&
        canSpeakNow &&
        !actionLoading &&
        !blockingComposerModalOpen &&
        !speechListening &&
        !isComposingMessage &&
        !pushToTalkSubmitRef.current
      );
    }

    function handlePushToTalkKeyDown(e: globalThis.KeyboardEvent) {
      if (!isPlainSpaceKey(e)) return;
      if (e.isComposing || isComposingMessage || shouldIgnorePushToTalkTarget(e.target)) return;
      if (!canStartPushToTalk()) return;

      e.preventDefault();
      if (e.repeat || pushToTalkActiveRef.current || pushToTalkListening) return;

      setError(null);
      setPushToTalkNotice(null);
      resetPushToTalkTranscript();
      const started = startPushToTalkListening();
      if (!started) {
        pushToTalkActiveRef.current = false;
        setPushToTalkHolding(false);
        setPushToTalkNotice(pushToTalkError ?? "語音辨識啟動失敗，請再試一次。");
        return;
      }

      pushToTalkActiveRef.current = true;
      setPushToTalkHolding(true);
    }

    async function handlePushToTalkKeyUp(e: globalThis.KeyboardEvent) {
      if (!isPlainSpaceKey(e) || !pushToTalkActiveRef.current) return;
      e.preventDefault();
      pushToTalkActiveRef.current = false;
      setPushToTalkHolding(false);

      const snapshot = await stopPushToTalkListening();
      const spokenText = snapshot.text.trim();
      if (!spokenText) {
        setPushToTalkNotice(pushToTalkError ?? "沒有辨識到內容");
        focusComposerSoon(0);
        return;
      }

      const draftText = contentRef.current.trim();
      const outgoingText = [draftText, spokenText].filter(Boolean).join(" ").trim();
      setContent(outgoingText);
      contentRef.current = outgoingText;
      resetPushToTalkTranscript();

      if (!canSpeakNowRef.current) {
        setPushToTalkNotice("回合已切換，聽寫內容已保留");
        focusComposerSoon(0);
        return;
      }

      if (pushToTalkSubmitRef.current) return;
      pushToTalkSubmitRef.current = true;
      try {
        await sendMessageText(outgoingText);
      } finally {
        pushToTalkSubmitRef.current = false;
      }
    }

    window.addEventListener("keydown", handlePushToTalkKeyDown);
    window.addEventListener("keyup", handlePushToTalkKeyUp);
    return () => {
      window.removeEventListener("keydown", handlePushToTalkKeyDown);
      window.removeEventListener("keyup", handlePushToTalkKeyUp);
    };
  }, [
    actionLoading,
    blockingComposerModalOpen,
    canSpeakNow,
    focusComposerSoon,
    isComposingMessage,
    isParticipant,
    pushToTalkEnabled,
    pushToTalkError,
    pushToTalkListening,
    pushToTalkSupported,
    resetPushToTalkTranscript,
    sendMessageText,
    speechListening,
    startPushToTalkListening,
    stopPushToTalkListening,
  ]);

  async function handleSurrender() {
    setConfirmModal(null);
    setActionLoading(true);
    setError(null);
    const res = await fetch(`/api/matches/${match.id}/surrender`, { method: "POST" });
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    if (res.ok) {
      router.refresh();
    } else {
      setError(data.error ?? "認輸失敗，請稍後再試。");
    }
    setActionLoading(false);
  }

  async function handleLeave() {
    setError(null);
    setLeaving(true);
    try {
      const res = await fetch(`/api/matches/${match.id}/leave`, { method: "POST" });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        redirectTo?: string;
        error?: string;
      };
      if (!res.ok || !data.ok) {
        setError(data.error ?? "離開房間失敗，請稍後再試");
        return;
      }
      router.push(data.redirectTo ?? modeHref);
    } catch {
      setError("離開房間失敗，請稍後再試");
    } finally {
      setLeaving(false);
    }
  }

  async function handleCopyLink() {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopyStatus("copied");
    } catch {
      setCopyStatus("error");
    }
    setTimeout(() => setCopyStatus("idle"), 2500);
  }

  // ─── Render ──────────────────────────────────────────────────────────────────

  const bannerText = endedBannerText(match.status, match.ended_reason, match.winner_side);
  const showInputForm = isActive && isParticipant;
  const headerTopic = match.topic ?? null;
  const headerRoomTitle =
    headerTopic && match.title === headerTopic
      ? match.mode === "debate"
        ? "自動配對・辯論"
        : "自動配對・嘴砲"
      : match.title;
  const headerMainTitle = headerTopic ?? match.title;

  const inputPlaceholder = !isDebate
    ? DUEL_ACTION_PLACEHOLDERS[selectedAction]
    : phaseExpired
      ? "回合切換中…"
      : !isMyTurn
        ? "等待對手出招中"
        : debateSecondsLeft !== null && debateSecondsLeft <= 5
          ? "最後幾秒，請盡快送出"
          : debateSecondsLeft !== null && debateSecondsLeft <= 10
            ? "剩餘時間不多，請準備收尾"
            : DUEL_ACTION_PLACEHOLDERS[selectedAction];

  // ─── Duel stage props ────────────────────────────────────────────────────
  const stageMode = (match.mode === "banter" ? "banter" : "debate") as "debate" | "banter";
  const buildDuelPlayer = (p: PlayerInfo | null) =>
    p
      ? {
          userId: p.user_id,
          nickname: p.nickname,
          avatarUrl: p.avatar_url,
          wins: p.wins,
          losses: p.losses,
          mmr: stageMode === "debate" ? p.debate_mmr : p.banter_mmr,
          disconnected: !!p.disconnected_at && !isEnded,
        }
      : null;
  const duelPro = buildDuelPlayer(proPlayer);
  const duelCon = buildDuelPlayer(conPlayer);
  const mobileProRank = duelPro ? getRankFromMmr(duelPro.mmr, stageMode) : null;
  const mobileConRank = duelCon ? getRankFromMmr(duelCon.mmr, stageMode) : null;
  const lastMsg = messages.length > 0 ? messages[messages.length - 1] : null;
  const stageUrgent = isDebate && isActive && debateSecondsLeft !== null && debateSecondsLeft <= 10;

  // Per-side strike tallies for the flanking player panels
  const sideMsgStats = (side: "pro" | "con") => {
    const list = messages.filter((m) => m.side === side);
    const types = { claim: 0, rebuttal: 0, question: 0, flaw: 0 };
    let chars = 0;
    for (const m of list) {
      chars += m.content.length;
      if (m.message_type && m.message_type in types) types[m.message_type as keyof typeof types] += 1;
    }
    return { count: list.length, chars, lastAt: list.length > 0 ? list[list.length - 1]!.created_at : null, types };
  };
  const proStats = sideMsgStats("pro");
  const conStats = sideMsgStats("con");
  const fmtMini = (sec: number) =>
    `${String(Math.floor(sec / 60)).padStart(2, "0")}:${String(sec % 60).padStart(2, "0")}`;

  return (
    <div className="flex w-full min-w-0 flex-col lg:h-full lg:min-h-0 lg:overflow-hidden">
      {/* Player info modal */}
      {playerInfoModal && (
        <PlayerInfoModal
          userId={playerInfoModal.userId}
          side={playerInfoModal.side}
          viewerId={currentUserId}
          onClose={() => setPlayerInfoModal(null)}
        />
      )}

      {/* 戰局判令 — priority: result > confirm > opponent-dc > return notice */}
      {(() => {
        if (showResultModal && isEnded) {
          const reason = match.ended_reason;
          const iWon = isParticipant && match.winner_side !== null && match.winner_side === currentSide;
          const iLost = isParticipant && match.winner_side !== null && match.winner_side !== currentSide;
          let tone: "danger" | "warning" | "victory" | "neutral" | "info" = "neutral";
          let sealChar = "收";
          let title = "戰局已收卷";
          let bodyText: ReactNode = "本場對戰已結束。";
          let secondaryBtn: { label: string; onClick: () => void } | undefined;
          if (reason === "grace_leave" || reason === "grace_surrender" || match.status === "cancelled") {
            sealChar = "撤";
            title = "戰帖已撤";
            bodyText = "本場於保護期內結束，未列入戰績。";
          } else if (reason === "surrender") {
            if (iWon) {
              tone = "victory"; sealChar = "勝"; title = "對方認輸";
              bodyText = "對方已交出戰帖，你取得本場勝利。";
              secondaryBtn = { label: "查看戰局", onClick: () => router.push(`/matches/${match.id}/result`) };
            } else if (iLost) {
              tone = "danger"; sealChar = "認"; title = "你已認輸"; bodyText = "本場戰局已收卷。";
            } else {
              title = "戰局已定";
              bodyText = `${match.winner_side === "pro" ? "反方認輸，正方獲勝" : "正方認輸，反方獲勝"}。`;
            }
          } else if (reason === "timeout" || reason === "timeout_forfeit") {
            if (iWon) {
              tone = "victory"; sealChar = "勝"; title = "對手棄戰";
              bodyText = "對手逾時未歸，天機判定你取得勝利。";
              secondaryBtn = { label: "查看戰局", onClick: () => router.push(`/matches/${match.id}/result`) };
            } else if (iLost) {
              tone = "danger"; sealChar = "棄"; title = "你已棄戰"; bodyText = "你逾時未歸，本場戰局判定對手勝利。";
            } else {
              title = "戰局已定"; bodyText = "一方逾時未歸，判定棄戰。";
            }
          } else if (reason === "debate_finished") {
            tone = "info"; sealChar = "收"; title = "辯論已收卷";
            bodyText = "本場辯論已完成，等待天機裁決。";
            secondaryBtn = { label: "留在戰局", onClick: () => setShowResultModal(false) };
          }
          return (
            <MatchLifecycleModal
              open
              tone={tone}
              seal={sealChar}
              title={title}
              body={bodyText}
              dismissible
              onClose={() => setShowResultModal(false)}
              primary={{ label: "返回大廳", onClick: () => router.push(modeHref), tone: "primary" }}
              secondary={secondaryBtn}
            />
          );
        }
        if (confirmModal === "surrender") {
          return inGracePeriod ? (
            <MatchLifecycleModal
              open tone="warning" seal="撤" title="撤回戰帖？"
              body="目前仍在保護期內，認輸將撤銷本場戰帖，不列入戰績。"
              dismissible={false} onClose={() => setConfirmModal(null)}
              secondary={{ label: "取消", onClick: () => setConfirmModal(null) }}
              primary={{ label: "確認撤回", onClick: handleSurrender, tone: "danger", disabled: actionLoading }}
            />
          ) : (
            <MatchLifecycleModal
              open tone="danger" seal="認" title="確定認輸？"
              body="認輸後將判定對手勝利，本場戰局將正式收卷。"
              dismissible={false} onClose={() => setConfirmModal(null)}
              secondary={{ label: "再戰一回", onClick: () => setConfirmModal(null) }}
              primary={{ label: "朱砂認輸", onClick: handleSurrender, tone: "danger", disabled: actionLoading }}
            />
          );
        }
        if (confirmModal === "leave") {
          return inGracePeriod ? (
            <MatchLifecycleModal
              open tone="warning" seal="離" title="離開戰局？"
              body="目前仍在保護期內，離開將撤銷戰帖，不列入戰績。"
              dismissible={false} onClose={() => setConfirmModal(null)}
              secondary={{ label: "留在擂台", onClick: () => setConfirmModal(null) }}
              primary={{ label: "確認離開", onClick: () => { setConfirmModal(null); handleLeave(); }, tone: "danger", disabled: leaving }}
            />
          ) : (
            <MatchLifecycleModal
              open tone="warning" seal="離" title="暫離戰局？"
              body={
                <>
                  離開後你有{" "}
                  <span className="cinnabar-seal rounded px-1.5 py-0.5 font-mono text-xs font-bold">90 秒</span>{" "}
                  可以回到戰局。若 90 秒內未歸，將判定棄戰。
                </>
              }
              dismissible={false} onClose={() => setConfirmModal(null)}
              secondary={{ label: "留在擂台", onClick: () => setConfirmModal(null) }}
              primary={{ label: "暫離戰局", onClick: () => { setConfirmModal(null); handleLeave(); }, tone: "danger", disabled: leaving }}
            />
          );
        }
        if (opponentDisconnected && isActive && !isEnded && isParticipant && !oppDcAck) {
          return (
            <MatchLifecycleModal
              open tone="warning" seal="離" title="對手暫離戰局"
              body={
                <>
                  對手已離開擂台。若 <span className="font-bold text-amber-200">90 秒</span>內未歸，將判定棄戰。
                </>
              }
              countdownText={
                forfeitLeft !== null
                  ? `剩餘 ${String(Math.floor(forfeitLeft / 60)).padStart(2, "0")}:${String(forfeitLeft % 60).padStart(2, "0")}`
                  : "等待判定計時…"
              }
              dismissible onClose={() => setOppDcAck(true)}
              primary={{ label: "我知道了", onClick: () => setOppDcAck(true), tone: "primary" }}
            />
          );
        }
        if (showReturnNotice && isActive) {
          return (
            <MatchLifecycleModal
              open tone="info" seal="歸" title="你已重返擂台"
              body="戰局繼續，請留意目前回合。"
              dismissible onClose={() => setShowReturnNotice(false)}
              primary={{ label: "繼續論戰", onClick: () => setShowReturnNotice(false), tone: "primary" }}
            />
          );
        }
        return null;
      })()}

      {/* 對手已返回 toast */}
      {oppReturnedToast && (
        <div className="fixed bottom-6 left-1/2 z-[80] -translate-x-1/2 rounded-full border border-emerald-400/40 bg-[#0a1020]/95 px-4 py-2 text-sm text-emerald-300 shadow-lg backdrop-blur">
          ✓ 對手已返回擂台
        </div>
      )}
      {/* Grace period banner */}
      {inGracePeriod && isParticipant && (
        <div className="mt-2 shrink-0 rounded-lg border border-yellow-700/50 bg-yellow-950/40 px-4 py-2.5 lg:px-3 lg:py-1.5">
          <p className="text-sm font-medium text-yellow-400">
            🛡️ 開局保護期：剩餘 {graceLeft ?? "…"} 秒，期間離開不計入戰績
          </p>
        </div>
      )}

      {/* Post-grace notice — only show once graceLeft is known, to avoid flash before first tick */}
      {isActive && graceLeft !== null && !inGracePeriod && isParticipant && (
        <div className="mt-2 shrink-0 rounded-lg border border-slate-700/50 bg-slate-900/60 px-4 py-2 lg:hidden">
          <p className="text-xs text-slate-500">
            正式對戰中，退出後 90 秒未回來將判定棄賽。
          </p>
        </div>
      )}

      {/* Ended banner */}
      {bannerText && (
        <div
          className={`mt-2 flex shrink-0 flex-wrap items-center justify-between gap-3 rounded-lg px-4 py-3 text-sm font-medium lg:px-3 lg:py-2 ${
            match.is_rated
              ? "border border-amber-200/25 bg-amber-100/[0.05] text-amber-100"
              : "border border-slate-700/50 bg-slate-900/60 text-slate-400"
          }`}
        >
          <span>{bannerText}</span>
          <button
            onClick={() => router.push(`/matches/${match.id}/result`)}
            className="shrink-0 rounded-lg bg-gradient-to-r from-cyan-600 to-indigo-600 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:brightness-110"
          >
            查看比賽結果
          </button>
        </div>
      )}

      {/* 天機裁決 */}
      {isEnded && (
        <div className="shrink-0">
          <AiJudgementPanel
            matchId={match.id}
            autoOpen={autoJudgeEligible}
            autoTrigger={autoJudgeEligible}
          />
        </div>
      )}

      {/* Opponent disconnected notice */}
      {opponentDisconnected && isParticipant && (
        <div className="mt-2 shrink-0 rounded-lg border border-orange-800/50 bg-orange-950/30 px-4 py-2.5 lg:px-3 lg:py-1.5">
          <p className="text-sm text-orange-400">
            ⚠️ 對手已離開對戰房
            {opponentPlayer?.forfeit_deadline_at && forfeitLeft !== null
              ? forfeitLeft > 0
                ? `，${forfeitLeft} 秒後若未回來將判定棄賽。`
                : "，等待棄賽判定中…"
              : "，等待對手回來（90 秒內未回來將判定棄賽）。"}
          </p>
        </div>
      )}

      {/* Error banner */}
      {error && (
        <div className="mt-2 shrink-0 rounded-lg bg-red-900/30 px-4 py-2 text-sm text-red-400 lg:px-3 lg:py-1.5">
          {error}
          <button onClick={() => setError(null)} className="ml-2 text-red-300 hover:text-white">
            ✕
          </button>
        </div>
      )}

      {/* 手機版雙方狀態列 — compact duel bar */}
      <div className="mt-4 flex items-center gap-2 lg:hidden">
        <div
          className={`flex min-w-0 flex-1 items-center gap-2 rounded-xl border px-2.5 py-2 ${
            isActive && (!isDebate || match.current_turn_side === "pro")
              ? "border-cyan-400/40 bg-cyan-950/30 shadow-[0_0_14px_-6px_rgba(56,189,248,0.6)]"
              : "border-slate-800 bg-[#0a1020]"
          }`}
        >
          <UserAvatar avatarUrl={proPlayer?.avatar_url ?? null} nickname={proPlayer?.nickname ?? null} size="sm" side="pro" />
          <div className="min-w-0">
            <span className="serif-display block truncate text-xs font-bold text-amber-50">
              {proPlayer ? (proPlayer.nickname ?? proPlayer.user_id.slice(0, 8)) : "空席"}
            </span>
            {mobileProRank && (
              <span className="mt-0.5 flex items-center gap-1 text-[10px] text-cyan-200">
                <RankIcon mode={stageMode} rankTitle={mobileProRank.title} size="sm" className="!h-5 !w-5 !p-0.5" />
                <span className="truncate">{mobileProRank.title}</span>
              </span>
            )}
          </div>
        </div>
        <div className="flex shrink-0 flex-col items-center px-1">
          <span className="serif-display text-base font-black text-amber-200/70">對</span>
          {isDebate && isActive && debateSecondsLeft !== null && (
            <span className={`font-mono text-[11px] font-bold tabular-nums ${stageUrgent ? "animate-pulse text-red-400" : "text-amber-100"}`}>
              {fmtMini(debateSecondsLeft)}
            </span>
          )}
        </div>
        <div
          className={`flex min-w-0 flex-1 items-center justify-end gap-2 rounded-xl border px-2.5 py-2 ${
            isActive && (!isDebate || match.current_turn_side === "con")
              ? "border-amber-400/40 bg-amber-950/25 shadow-[0_0_14px_-6px_rgba(251,146,60,0.6)]"
              : "border-slate-800 bg-[#0a1020]"
          }`}
        >
          <div className="min-w-0 text-right">
            <span className="serif-display block truncate text-xs font-bold text-amber-50">
              {conPlayer ? (conPlayer.nickname ?? conPlayer.user_id.slice(0, 8)) : "空席"}
            </span>
            {mobileConRank && (
              <span className="mt-0.5 flex items-center justify-end gap-1 text-[10px] text-amber-200">
                <span className="truncate">{mobileConRank.title}</span>
                <RankIcon mode={stageMode} rankTitle={mobileConRank.title} size="sm" className="!h-5 !w-5 !p-0.5" />
              </span>
            )}
          </div>
          <UserAvatar avatarUrl={conPlayer?.avatar_url ?? null} nickname={conPlayer?.nickname ?? null} size="sm" side="con" />
        </div>
      </div>

      {/* 三欄擂台 — 左正方 / 中對話 / 右反方 */}
      <div className="mt-4 grid w-full min-w-0 items-stretch gap-4 lg:mt-3 lg:min-h-0 lg:flex-1 lg:grid-cols-[minmax(240px,300px)_minmax(420px,1fr)_minmax(240px,300px)] lg:overflow-hidden xl:grid-cols-[minmax(300px,340px)_minmax(560px,1fr)_minmax(300px,340px)] 2xl:grid-cols-[minmax(340px,380px)_minmax(640px,1fr)_minmax(340px,380px)]">
        <PlayerSidePanel
          side="pro"
          mode={stageMode}
          matchStatus={match.status}
          currentTurnSide={match.current_turn_side}
          player={duelPro}
          status={proPlayer ? statusMap[proPlayer.user_id] : undefined}
          recentResults={proRecentResults}
          moderation={proModerationStatus}
          adminBadge={proPlayer ? adminBadges[proPlayer.user_id] ?? null : null}
          isCurrentUser={currentSide === "pro"}
          urgent={stageUrgent}
          stats={proStats}
          flashKey={lastMsg && lastMsg.side === "pro" ? lastMsg.id : null}
          isWaiting={isWaiting}
          loggedIn={!!currentUserId}
          isParticipant={isParticipant}
          actionLoading={actionLoading}
          onJoin={handleJoin}
          onViewProfile={(userId, side) => setPlayerInfoModal({ userId, side })}
        />

        {/* 中欄 — 對話為主角 */}
        <div className="flex min-w-0 flex-col gap-3 lg:h-full lg:min-h-0 lg:overflow-hidden lg:gap-2">
          {/* Top nav row */}
          <div className="flex shrink-0 items-center justify-between">
            {isParticipant ? (
              <button
                onClick={() => (isActive ? setConfirmModal("leave") : handleLeave())}
                disabled={leaving || actionLoading}
                className="inline-flex items-center gap-1 text-sm text-slate-400 transition-colors hover:text-white disabled:opacity-50"
              >
                {leaving ? "離開中…" : `← 離開${modeLabel}房`}
              </button>
            ) : (
              <Link
                href={modeHref}
                className="inline-flex items-center gap-1 text-sm text-slate-400 hover:text-white"
              >
                ← 返回{modeLabel}房
              </Link>
            )}

            <div className="flex items-center gap-2">
              {mounted && (
                <button
                  onClick={handleCopyLink}
                  className="rounded-lg border border-slate-700 px-3 py-1 text-xs text-slate-400 transition-colors hover:bg-slate-800 hover:text-white"
                >
                  {copyStatus === "copied"
                    ? "已複製"
                    : copyStatus === "error"
                      ? "複製失敗，請手動複製網址"
                      : "🔗 複製房間連結"}
                </button>
              )}

              {/* Surrender button */}
              {isActive && isParticipant && (
                <button
                  onClick={() => setConfirmModal("surrender")}
                  disabled={actionLoading}
                  className="cinnabar-seal rounded-lg px-3 py-1 text-xs transition-colors disabled:opacity-50"
                >
                  認輸
                </button>
              )}
            </div>
          </div>

          {/* Header card */}
          <div className="scroll-card shrink-0 rounded-2xl p-5 lg:rounded-xl lg:p-3">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <h1 className="serif-display text-xl font-bold text-amber-50 lg:text-lg">{headerMainTitle}</h1>
                {headerTopic ? (
                  <>
                    <p className="mt-1 text-xs text-slate-500 lg:mt-0.5">
                      房間：{headerRoomTitle}・房間編號：{match.id.slice(0, 8)}
                    </p>
                    <p className="mt-1 text-sm text-slate-400 lg:mt-0.5 lg:text-xs">辯題：{headerTopic}</p>
                    {(match.pro_position || match.con_position) && (
                      <p className="mt-0.5 text-xs text-slate-500 lg:text-[11px]">
                        {match.pro_position && <>正方立場：{match.pro_position}</>}
                        {match.pro_position && match.con_position && "　"}
                        {match.con_position && <>反方立場：{match.con_position}</>}
                      </p>
                    )}
                  </>
                ) : (
                  <p className="mt-1 text-sm text-slate-500">自由辯論</p>
                )}
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <span className="rounded-full border border-slate-700 px-2.5 py-0.5 text-xs text-slate-400">
                  {modeLabel} · 1v1
                </span>
                <span
                  className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                    isActive
                      ? "bg-green-900/50 text-green-400"
                      : isWaiting
                        ? "bg-yellow-900/50 text-yellow-400"
                        : "bg-slate-800 text-slate-400"
                  }`}
                >
                  {STATUS_LABELS[match.status] ?? match.status}
                </span>
              </div>
            </div>
          </div>

          {/* 回合 / 香篆倒數 */}
          {isDebate && isActive && (
            <DebateTimerPanel
              currentPhase={match.current_phase}
              currentTurnSide={match.current_turn_side}
              phaseIndex={match.phase_index}
              totalPhases={DEBATE_PHASE_COUNT}
              secondsLeft={debateSecondsLeft}
              currentUserSide={currentSide}
              isPlayer={isParticipant}
              isAdvancing={isAdvancing}
            />
          )}

          {/* 論戰書簡 — 主角 */}
          <BattleConversationPanel
            messages={messages}
            currentUserId={currentUserId}
            isParticipant={isParticipant}
            adminBadges={adminBadges}
            lastMsgId={lastMsg?.id ?? null}
            urgent={stageUrgent}
            emptyText={isActive ? "論戰開啟！雙方皆可出招。" : "靜候雙方入席，戰帖即啟。"}
          >
            <TypingIndicator
              typingStatuses={typingStatuses}
              currentUserId={currentUserId}
              proNickname={proPlayer?.nickname ?? null}
              conNickname={conPlayer?.nickname ?? null}
              proUserId={proPlayer?.user_id ?? null}
              conUserId={conPlayer?.user_id ?? null}
            />
          </BattleConversationPanel>

          {/* 行動印章 — 論點 / 反駁 / 追問 / 破綻 */}
          {isActive && (
            <DuelActionSeals
              selected={selectedAction}
              onSelect={(key) => {
                setSelectedAction(key);
                focusComposerSoon(0);
              }}
              enabled={canSpeakNow}
            />
          )}

          {/* Input area */}
          {showInputForm ? (
            <form onSubmit={handleSendMessage} className="flex shrink-0 flex-col gap-2 lg:gap-1.5">
              <div className="rounded-xl border border-amber-100/10 bg-[#0d1424]/80 px-3 py-2 lg:py-1.5">
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0">
                    <p className="flex flex-wrap items-center gap-2 text-xs font-semibold text-amber-50">
                      按住空白鍵發言
                      <span className={`rounded-full px-2 py-px text-[10px] ${
                        pushToTalkEnabled && pushToTalkSupported
                          ? "bg-cyan-400/10 text-cyan-200"
                          : "bg-slate-800 text-slate-500"
                      }`}>
                        {pushToTalkEnabled && pushToTalkSupported ? "開啟" : "關閉"}
                      </span>
                    </p>
                    <p className="mt-0.5 text-[11px] leading-relaxed text-slate-500 lg:hidden">
                      {pushToTalkMounted && !pushToTalkSupported
                        ? "此瀏覽器不支援空白鍵語音發言，仍可使用麥克風按鈕。"
                        : pushToTalkEnabled
                          ? "開啟後，空白鍵將用於語音發言；打字空白請先關閉此模式。"
                          : "主要支援桌機鍵盤；手機可使用旁邊的麥克風按鈕。"}
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={pushToTalkEnabled && pushToTalkSupported}
                    disabled={!pushToTalkMounted || !pushToTalkSupported}
                    onClick={() => setPushToTalkPreference(!(pushToTalkEnabled && pushToTalkSupported))}
                    className={`relative h-7 w-14 shrink-0 rounded-full border transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                      pushToTalkEnabled && pushToTalkSupported
                        ? "border-cyan-300/50 bg-cyan-500/25 shadow-[0_0_18px_-8px_rgba(34,211,238,0.9)]"
                        : "border-slate-700 bg-slate-950"
                    }`}
                  >
                    <span
                      className={`absolute left-0 top-1 h-5 w-5 rounded-full transition-transform ${
                        pushToTalkEnabled && pushToTalkSupported
                          ? "translate-x-7 bg-cyan-100"
                          : "translate-x-1 bg-slate-500"
                      }`}
                    />
                    <span className="sr-only">
                      {pushToTalkEnabled && pushToTalkSupported ? "關閉按住空白鍵發言" : "開啟按住空白鍵發言"}
                    </span>
                  </button>
                </div>
                {(pushToTalkHolding || pushToTalkListening) && (
                  <div className="mt-2 rounded-lg border border-cyan-300/25 bg-cyan-950/20 px-3 py-2 lg:mt-1.5 lg:px-2.5 lg:py-1.5">
                    <p className="text-xs font-semibold text-cyan-100">按住空白鍵發言中……放開即送出</p>
                    {pushToTalkTranscript && (
                      <p className="mt-1 break-words text-xs leading-relaxed text-cyan-100/75">
                        正在聽寫：{pushToTalkTranscript}
                      </p>
                    )}
                  </div>
                )}
                {pushToTalkNotice && <p className="mt-2 text-xs text-amber-300">{pushToTalkNotice}</p>}
                {pushToTalkEnabled && pushToTalkError && (
                  <p className="mt-2 text-xs text-rose-300">{pushToTalkError}</p>
                )}
              </div>
              <div className="flex gap-2">
                <textarea
                  ref={messageInputRef}
                  value={content}
                  onChange={(e) => handleContentChange(e.target.value)}
                  onKeyDown={handleComposerKeyDown}
                  onCompositionStart={() => setIsComposingMessage(true)}
                  onCompositionEnd={() => setIsComposingMessage(false)}
                  placeholder={inputPlaceholder}
                  maxLength={500}
                  required
                  rows={1}
                  disabled={!canSpeakNow || actionLoading}
                  className="min-h-10 min-w-0 flex-1 resize-none rounded-lg border border-amber-100/15 bg-[#0d1424] px-3 py-2 text-sm leading-6 text-amber-50 placeholder-slate-500 outline-none focus:border-cyan-500/60 focus:ring-1 focus:ring-cyan-500/40 disabled:cursor-not-allowed disabled:opacity-60 lg:min-h-9 lg:py-1.5"
                />
                <SpeechInputButton
                  onAppendTranscript={appendTranscript}
                  onInterimTranscriptChange={setInterimTranscript}
                  onListeningChange={setSpeechListening}
                  disabled={actionLoading || !canSpeakNow}
                />
                <button
                  type="submit"
                  disabled={actionLoading || !content.trim() || !canSpeakNow}
                  className="shrink-0 rounded-lg bg-gradient-to-r from-cyan-600 to-indigo-600 px-4 py-2 text-sm font-semibold text-white transition-colors hover:brightness-110 disabled:opacity-50 lg:px-3 lg:py-1.5"
                >
                  發送
                </button>
              </div>
              {interimTranscript && (
                <p className="text-xs text-slate-500">辨識中：{interimTranscript}</p>
              )}
            </form>
          ) : isWaiting && isParticipant ? (
            <p className="shrink-0 text-center text-sm text-slate-500">對手尚未入席，靜候開戰…</p>
          ) : isActive && !isParticipant ? (
            <p className="shrink-0 text-center text-sm text-slate-500">觀戰中——道友只可旁聽，不可插言。</p>
          ) : !isParticipant && !currentUserId ? (
            <p className="shrink-0 text-center text-sm text-slate-500">
              <Link href="/auth/login" className="text-cyan-300 hover:underline">登入</Link>
              {" "}後入席即可發言。
            </p>
          ) : null}
        </div>

        <div className="hidden min-w-0 flex-col gap-3 lg:flex lg:h-full lg:min-h-0 lg:overflow-hidden">
          <PlayerSidePanel
            side="con"
            mode={stageMode}
            matchStatus={match.status}
            currentTurnSide={match.current_turn_side}
            player={duelCon}
            status={conPlayer ? statusMap[conPlayer.user_id] : undefined}
            recentResults={conRecentResults}
            moderation={conModerationStatus}
            adminBadge={conPlayer ? adminBadges[conPlayer.user_id] ?? null : null}
            isCurrentUser={currentSide === "con"}
            urgent={stageUrgent}
            stats={conStats}
            flashKey={lastMsg && lastMsg.side === "con" ? lastMsg.id : null}
            isWaiting={isWaiting}
            loggedIn={!!currentUserId}
            isParticipant={isParticipant}
            actionLoading={actionLoading}
            className="lg:flex-1"
            onJoin={handleJoin}
            onViewProfile={(userId, side) => setPlayerInfoModal({ userId, side })}
          />
          <SpectatorRoster
            mode={stageMode}
            spectators={spectators}
            count={spectatorCount}
            loading={spectatorsLoading}
          />
        </div>
      </div>

      <SpectatorRoster
        compact
        mode={stageMode}
        spectators={spectators}
        count={spectatorCount}
        loading={spectatorsLoading}
      />
    </div>
  );
}
