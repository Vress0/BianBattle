"use client";

import { useEffect, useRef, useState, useCallback } from "react";
import type { ReactNode } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import AdminBadge from "@/components/admin/AdminBadge";
import type { DbMatch, DbMatchMessage, DbMatchTypingStatus } from "@/types";
import TypingIndicator from "@/components/match/TypingIndicator";
import SpeechInputButton from "@/components/match/SpeechInputButton";
import PlayerInfoModal from "@/components/match/PlayerInfoModal";
import CultivatorDuelStage from "@/components/match/CultivatorDuelStage";
import DuelActionSeals, { DUEL_ACTION_PLACEHOLDERS, type DuelActionKey } from "@/components/match/DuelActionSeals";
import DuelInsightPanel from "@/components/match/DuelInsightPanel";
import AiJudgementPanel from "@/components/match/AiJudgementPanel";
import MatchLifecycleModal from "@/components/match/MatchLifecycleModal";
import type { PublicModerationStatus } from "@/lib/moderation-display";
import UserAvatar from "@/components/user/UserAvatar";
import { useUserStatusRealtime, type StatusMap } from "@/hooks/useUserStatusRealtime";
import { GRACE_PERIOD_SECONDS } from "@/lib/match-rules";
import { formatShortTime } from "@/lib/match-display";
import type { UserMatchResultKey } from "@/lib/match-display";
import DebateTimerPanel from "@/components/match/DebateTimerPanel";
import { DEBATE_PHASE_COUNT, getPhaseLabel } from "@/lib/debate-phases";
import { ACTION_TO_MESSAGE_TYPE, messageTypeLabel } from "@/lib/message-types";
import type { PublicAdminBadge } from "@/lib/admin-public";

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

const SIDE_LABELS: Record<string, string> = { pro: "正方", con: "反方" };

const TYPING_THROTTLE_MS = 1000;
const TYPING_IDLE_MS = 2500;
const TYPING_STALE_MS = 5000;
const TYPING_POLL_MS = 2000;
const TIMEOUT_CHECK_MS = 10000;
const PHASE_ADVANCE_POLL_MS = 2500;
const PHASE_TICK_MS = 250;

const fmtTime = formatShortTime;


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
  const [actionLoading, setActionLoading] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Typing
  const [typingStatuses, setTypingStatuses] = useState<DbMatchTypingStatus[]>([]);
  const typingThrottleRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const typingIdleRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastTypingSentRef = useRef<number>(0);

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

  const messagesEndRef = useRef<HTMLDivElement>(null);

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
  const inGracePeriod = isActive && graceLeft !== null && graceLeft > 0;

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
    if (match.status === "finished" || match.status === "cancelled") setShowResultModal(true);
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

  // Live status for both players
  const playerIds = [proPlayer?.user_id, conPlayer?.user_id].filter(Boolean) as string[];
  const statusMap = useUserStatusRealtime(playerIds, initialStatuses);


  // ─── Speech helpers ─────────────────────────────────────────────────────────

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

  // Auto-scroll messages
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length]);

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

  async function handleSendMessage(e: React.FormEvent) {
    e.preventDefault();
    if (!content.trim() || !isParticipant || !currentUserId) return;
    if (!canSpeakNow) return;
    setActionLoading(true);
    setError(null);
    if (typingThrottleRef.current) clearTimeout(typingThrottleRef.current);
    if (typingIdleRef.current) clearTimeout(typingIdleRef.current);
    setTypingInDb(false);
    try {
      const res = await fetch(`/api/matches/${match.id}/messages`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content: content.trim(), messageType: ACTION_TO_MESSAGE_TYPE[selectedAction] }),
      });
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !data.ok) {
        setError(data.error ?? "發送失敗，請稍後再試。");
        // Turn/phase may have moved on the server — resync
        router.refresh();
      } else {
        setContent("");
        setInterimTranscript("");
        router.refresh();
      }
    } catch {
      setError("發送失敗，請稍後再試。");
    }
    setActionLoading(false);
  }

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
  const lastMsg = messages.length > 0 ? messages[messages.length - 1] : null;
  // 左右論述側欄 — participant: mine vs opponent; spectator: pro vs con
  const leftLogSide = currentSide ?? "pro";
  const rightLogSide = leftLogSide === "pro" ? "con" : "pro";
  const leftLogMsgs = messages.filter((m) => m.side === leftLogSide);
  const rightLogMsgs = messages.filter((m) => m.side === rightLogSide);
  const leftLogTitle = isParticipant ? "我的論述" : "正方論述";
  const rightLogTitle = isParticipant ? "對方論述" : "反方論述";
  const stageUrgent = isDebate && isActive && debateSecondsLeft !== null && debateSecondsLeft <= 10;
  const stagePhaseLabel = isDebate && isActive ? getPhaseLabel(match.current_phase) : null;

  return (
    <div>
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
      {/* Top nav row */}
      <div className="mb-4 flex items-center justify-between">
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
      <div className="scroll-card rounded-2xl p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 className="serif-display text-xl font-bold text-amber-50">{match.title}</h1>
            {match.topic ? (
              <>
                <p className="mt-1 text-sm text-slate-400">辯題：{match.topic}</p>
                {(match.pro_position || match.con_position) && (
                  <p className="mt-0.5 text-xs text-slate-500">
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

      {/* Grace period banner */}
      {inGracePeriod && isParticipant && (
        <div className="mt-3 rounded-lg border border-yellow-700/50 bg-yellow-950/40 px-4 py-2.5">
          <p className="text-sm font-medium text-yellow-400">
            🛡️ 開局保護期：剩餘 {graceLeft ?? "…"} 秒，期間離開不計入戰績
          </p>
        </div>
      )}

      {/* Post-grace notice — only show once graceLeft is known, to avoid flash before first tick */}
      {isActive && graceLeft !== null && !inGracePeriod && isParticipant && (
        <div className="mt-3 rounded-lg border border-slate-700/50 bg-slate-900/60 px-4 py-2">
          <p className="text-xs text-slate-500">
            正式對戰中，退出後 90 秒未回來將判定棄賽。
          </p>
        </div>
      )}

      {/* Ended banner */}
      {bannerText && (
        <div
          className={`mt-3 flex flex-wrap items-center justify-between gap-3 rounded-lg px-4 py-3 text-sm font-medium ${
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
      {isEnded && <AiJudgementPanel matchId={match.id} />}

      {/* Opponent disconnected notice */}
      {opponentDisconnected && isParticipant && (
        <div className="mt-3 rounded-lg border border-orange-800/50 bg-orange-950/30 px-4 py-2.5">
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
        <div className="mt-3 rounded-lg bg-red-900/30 px-4 py-2 text-sm text-red-400">
          {error}
          <button onClick={() => setError(null)} className="ml-2 text-red-300 hover:text-white">
            ✕
          </button>
        </div>
      )}

      {/* Cultivator duel stage — 修仙者對決舞台 */}
      <CultivatorDuelStage
        mode={stageMode}
        matchStatus={match.status}
        topic={match.topic}
        title={match.title}
        phaseLabel={stagePhaseLabel}
        currentTurnSide={match.current_turn_side}
        urgent={stageUrgent}
        secondsLeft={isDebate && isActive ? debateSecondsLeft : null}
        roundText={isDebate && isActive ? `第 ${match.phase_index + 1} 回合` : null}
        pro={duelPro}
        con={duelCon}
        proStatus={proPlayer ? statusMap[proPlayer.user_id] : undefined}
        conStatus={conPlayer ? statusMap[conPlayer.user_id] : undefined}
        proRecentResults={proRecentResults}
        conRecentResults={conRecentResults}
        proModeration={proModerationStatus}
        conModeration={conModerationStatus}
        proAdminBadge={proPlayer ? adminBadges[proPlayer.user_id] ?? null : null}
        conAdminBadge={conPlayer ? adminBadges[conPlayer.user_id] ?? null : null}
        currentSide={currentSide as "pro" | "con" | null}
        loggedIn={!!currentUserId}
        actionLoading={actionLoading}
        onJoin={handleJoin}
        onViewProfile={(userId, side) => setPlayerInfoModal({ userId, side })}
        lastStrike={lastMsg ? { side: lastMsg.side, key: lastMsg.id } : null}
      />

      {/* Debate timer panel */}
      {isDebate && isActive && (
        <div className="mt-4">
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
        </div>
      )}

      {/* 行動印章 — 論點 / 反駁 / 追問 / 破綻 */}
      {isActive && (
        <DuelActionSeals
          selected={selectedAction}
          onSelect={setSelectedAction}
          enabled={canSpeakNow}
        />
      )}

      {/* Messages + insight side panels */}
      <div className="mt-4 grid items-start gap-4 lg:grid-cols-[minmax(0,250px)_minmax(0,1fr)_minmax(0,250px)]">
        <DuelInsightPanel
          title={leftLogTitle}
          accent={leftLogSide === "pro" ? "jade" : "ember"}
          messages={leftLogMsgs}
          adminBadges={adminBadges}
        />

      {/* Messages + input — 論戰書簡 */}
      <div className="flex min-w-0 flex-col gap-2">
          {/* Messages list */}
          <div className="h-80 overflow-y-auto rounded-xl border border-amber-100/10 bg-[#0a1020] p-4 sm:h-96">
            {messages.length === 0 ? (
              <p className="text-center text-sm text-slate-500">
                {isActive ? "論戰開啟！雙方皆可出招。" : "靜候雙方入席，戰帖即啟。"}
              </p>
            ) : (
              <div className="space-y-3">
                {messages.map((msg) => {
                  const isOwn = !!currentUserId && msg.user_id === currentUserId;
                  const alignRight = isParticipant ? isOwn : msg.side === "con";
                  const sideLabel = SIDE_LABELS[msg.side] ?? "未知";
                  const senderName = isOwn ? "你" : (msg.nickname ?? msg.user_id.slice(0, 8));
                  const strikeLabel = messageTypeLabel(msg.message_type) ?? getPhaseLabel(msg.phase);

                  return (
                    <div
                      key={msg.id}
                      className={`flex items-end gap-1.5 ${alignRight ? "justify-end" : "justify-start"}`}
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
                        className={`max-w-[80%] rounded-2xl px-3 py-2 ${
                          msg.side === "pro"
                            ? "border border-cyan-400/20 bg-gradient-to-br from-cyan-950/55 to-[#0a1526]"
                            : "border border-amber-300/20 bg-gradient-to-br from-amber-950/40 to-[#160e0c]"
                        }${isOwn ? " ring-1 ring-amber-100/15" : ""}${lastMsg && lastMsg.id === msg.id ? " duel-bubble-flash" : ""}`}
                      >
                        <p className={`mb-1 flex flex-wrap items-center gap-1.5 text-xs text-slate-400 ${alignRight ? "justify-end text-right" : "justify-start text-left"}`}>
                          <span>{senderName}</span>
                          <AdminBadge
                            role={adminBadges[msg.user_id]?.role}
                            title={adminBadges[msg.user_id]?.title}
                            size="xs"
                          />
                          <span>· {sideLabel} · {fmtTime(msg.created_at)}</span>
                          {strikeLabel && <span className="text-amber-200/60"> · 「{strikeLabel}」</span>}
                        </p>
                        <p className="break-words text-sm text-white">{msg.content}</p>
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
                <div ref={messagesEndRef} />
              </div>
            )}
          </div>

          {/* Typing indicator */}
          <TypingIndicator
            typingStatuses={typingStatuses}
            currentUserId={currentUserId}
            proNickname={proPlayer?.nickname ?? null}
            conNickname={conPlayer?.nickname ?? null}
            proUserId={proPlayer?.user_id ?? null}
            conUserId={conPlayer?.user_id ?? null}
          />

          {/* Input area */}
          {showInputForm ? (
            <form onSubmit={handleSendMessage} className="flex flex-col gap-2">
              <div className="flex gap-2">
                <input
                  type="text"
                  value={content}
                  onChange={(e) => handleContentChange(e.target.value)}
                  placeholder={inputPlaceholder}
                  maxLength={500}
                  required
                  disabled={!canSpeakNow || actionLoading}
                  className="flex-1 rounded-lg border border-amber-100/15 bg-[#0d1424] px-3 py-2 text-sm text-amber-50 placeholder-slate-500 outline-none focus:border-cyan-500/60 focus:ring-1 focus:ring-cyan-500/40 disabled:cursor-not-allowed disabled:opacity-60"
                />
                <SpeechInputButton
                  onAppendTranscript={appendTranscript}
                  onInterimTranscriptChange={setInterimTranscript}
                  disabled={actionLoading || !canSpeakNow}
                />
                <button
                  type="submit"
                  disabled={actionLoading || !content.trim() || !canSpeakNow}
                  className="rounded-lg bg-gradient-to-r from-cyan-600 to-indigo-600 px-4 py-2 text-sm font-semibold text-white transition-colors hover:brightness-110 disabled:opacity-50"
                >
                  發送
                </button>
              </div>
              {interimTranscript && (
                <p className="text-xs text-slate-500">辨識中：{interimTranscript}</p>
              )}
            </form>
          ) : isWaiting && isParticipant ? (
            <p className="text-center text-sm text-slate-500">對手尚未入席，靜候開戰…</p>
          ) : isActive && !isParticipant ? (
            <p className="text-center text-sm text-slate-500">觀戰中——道友只可旁聽，不可插言。</p>
          ) : !isParticipant && !currentUserId ? (
            <p className="text-center text-sm text-slate-500">
              <Link href="/auth/login" className="text-indigo-400 hover:underline">登入</Link>
              {" "}後入席即可發言。
            </p>
          ) : null}
      </div>

        <DuelInsightPanel
          title={rightLogTitle}
          accent={rightLogSide === "pro" ? "jade" : "ember"}
          messages={rightLogMsgs}
          adminBadges={adminBadges}
        />
      </div>
    </div>
  );
}
