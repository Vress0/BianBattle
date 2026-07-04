"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import AdminBadge from "@/components/admin/AdminBadge";

// ─── Types ────────────────────────────────────────────────────────────────────

interface Stats {
  totalUsers: number;
  newUsersToday: number;
  matchesToday: number;
  dmsToday: number;
  onlineNow: number;
  suspendedUsers: number;
  bannedUsers: number;
}

interface UserRow {
  id: string;
  nickname: string | null;
  wins: number;
  losses: number;
  debate_mmr: number;
  banter_mmr: number;
  created_at: string;
  admin_role: string | null;
  admin_title: string | null;
  moderation: { status: string; reason: string | null; banned_until: string | null } | null;
  last_seen_at: string | null;
}

interface MatchRow {
  id: string;
  mode: string;
  topic: string | null;
  status: string;
  winner_side: string | null;
  is_rated: boolean;
  created_at: string;
  started_at: string | null;
  ended_at: string | null;
  players: { user_id: string; nickname: string | null; side: string }[];
}

interface LogRow {
  id: string;
  actor_id: string | null;
  actorNickname: string | null;
  action: string;
  target_user_id: string | null;
  targetUserNickname: string | null;
  target_match_id: string | null;
  details: Record<string, unknown> | null;
  created_at: string;
}

interface ModForm {
  userId: string;
  nickname: string;
  action: "suspend" | "ban" | "unban";
  reason: string;
  bannedUntil: string;
}

type Tab = "overview" | "users" | "matches" | "logs";

// ─── Helpers ──────────────────────────────────────────────────────────────────

function fmtDate(iso: string) {
  return new Date(iso).toLocaleString("zh-TW", { hour12: false }).replace(",", "");
}

function statusBadge(status: string) {
  if (status === "suspended") return <span className="rounded-full bg-yellow-900/50 px-2 py-0.5 text-xs text-yellow-400">停權</span>;
  if (status === "banned")    return <span className="rounded-full bg-red-900/50 px-2 py-0.5 text-xs text-red-400">封鎖</span>;
  return <span className="rounded-full bg-green-900/40 px-2 py-0.5 text-xs text-green-400">正常</span>;
}

function actionLabel(action: string) {
  const map: Record<string, string> = {
    ban_user:     "永久封鎖使用者",
    suspend_user: "暫停使用者",
    unban_user:   "解除停權",
    assign_role:  "指定管理員",
    remove_role:  "移除管理員",
    assign_admin_member: "冊封諸侯",
    remove_admin_member: "移除諸侯",
    update_admin_member_title: "修改管理稱號",
    moderate_user: "修改停權狀態",
  };
  return map[action] ?? action;
}

// ─── Component ────────────────────────────────────────────────────────────────

export default function AdminDashboardClient({ adminRole }: { adminRole: string }) {
  const isFounder = adminRole === "founder";
  const isFounderOrAdmin = adminRole === "founder" || adminRole === "admin";

  const [activeTab, setActiveTab]   = useState<Tab>("users");
  const [stats, setStats]           = useState<Stats | null>(null);
  const [statsErr, setStatsErr]     = useState<string | null>(null);
  const [users, setUsers]           = useState<UserRow[]>([]);
  const [usersLoading, setUsersLoading] = useState(false);
  const [usersErr, setUsersErr]     = useState<string | null>(null);
  const [userSearch, setUserSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [matches, setMatches]       = useState<MatchRow[]>([]);
  const [matchesLoading, setMatchesLoading] = useState(false);
  const [logs, setLogs]             = useState<LogRow[]>([]);
  const [logsLoading, setLogsLoading] = useState(false);
  const [modForm, setModForm]       = useState<ModForm | null>(null);
  const [modLoading, setModLoading] = useState(false);
  const [modError, setModError]     = useState<string | null>(null);
  const [actionMsg, setActionMsg]   = useState<string | null>(null);

  // ─── Fetch helpers ──────────────────────────────────────────────────────────

  const fetchStats = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/stats", { cache: "no-store" });
      if (!res.ok) throw new Error();
      setStats((await res.json()) as Stats);
      setStatsErr(null);
    } catch {
      setStatsErr("統計資料載入失敗");
    }
  }, []);

  const fetchUsers = useCallback(async (q: string, sf: string) => {
    setUsersLoading(true);
    setUsersErr(null);
    try {
      const params = new URLSearchParams({ limit: "50" });
      if (q)       params.set("q", q);
      if (sf !== "all") params.set("status", sf);
      const res = await fetch(`/api/admin/users?${params.toString()}`, { cache: "no-store" });
      if (!res.ok) throw new Error();
      const d = (await res.json()) as { users: UserRow[] };
      setUsers(d.users);
    } catch {
      setUsersErr("玩家列表載入失敗");
    } finally {
      setUsersLoading(false);
    }
  }, []);

  const fetchMatches = useCallback(async () => {
    setMatchesLoading(true);
    try {
      const res = await fetch("/api/admin/matches?limit=50", { cache: "no-store" });
      if (!res.ok) throw new Error();
      const d = (await res.json()) as { matches: MatchRow[] };
      setMatches(d.matches);
    } catch {} finally {
      setMatchesLoading(false);
    }
  }, []);

  const fetchLogs = useCallback(async () => {
    setLogsLoading(true);
    try {
      const res = await fetch("/api/admin/audit-logs", { cache: "no-store" });
      if (!res.ok) throw new Error();
      const d = (await res.json()) as { logs: LogRow[] };
      setLogs(d.logs);
    } catch {} finally {
      setLogsLoading(false);
    }
  }, []);

  // ─── Effects ────────────────────────────────────────────────────────────────

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    fetchStats();
  }, [fetchStats]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (activeTab === "users")   fetchUsers(userSearch, statusFilter);
    if (activeTab === "matches") fetchMatches();
    if (activeTab === "logs")    fetchLogs();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab]);

  // ─── Moderation submit ──────────────────────────────────────────────────────

  async function handleModSubmit() {
    if (!modForm) return;
    setModLoading(true);
    setModError(null);
    try {
      const statusMap = { suspend: "suspended", ban: "banned", unban: "active" } as const;
      const body: Record<string, unknown> = {
        status: statusMap[modForm.action],
        reason: modForm.reason,
      };
      if (modForm.action === "suspend" && modForm.bannedUntil) {
        body.bannedUntil = modForm.bannedUntil;
      }
      const res = await fetch(`/api/admin/users/${modForm.userId}/moderation`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const d = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !d.ok) {
        setModError(d.error ?? "操作失敗");
        return;
      }
      setModForm(null);
      setActionMsg(`已${modForm.action === "suspend" ? "暫停" : modForm.action === "ban" ? "封鎖" : "解除停權"} ${modForm.nickname}`);
      setTimeout(() => setActionMsg(null), 4000);
      await fetchUsers(userSearch, statusFilter);
      await fetchStats();
    } catch {
      setModError("操作失敗，請稍後再試");
    } finally {
      setModLoading(false);
    }
  }

  // ─── Default "banned until" = 7 days from now ──────────────────────────────
  function defaultBannedUntil() {
    const d = new Date();
    d.setDate(d.getDate() + 7);
    return d.toISOString().slice(0, 16); // datetime-local format
  }

  function openModForm(user: UserRow, action: "suspend" | "ban" | "unban") {
    setModError(null);
    setModForm({
      userId:   user.id,
      nickname: user.nickname ?? user.id.slice(0, 8),
      action,
      reason:   "",
      bannedUntil: defaultBannedUntil(),
    });
  }

  // ─── Tabs ────────────────────────────────────────────────────────────────────

  const TABS: { id: Tab; label: string }[] = [
    { id: "overview", label: "總覽" },
    { id: "users",    label: "玩家管理" },
    { id: "matches",  label: "對局管理" },
    ...(isFounder ? [{ id: "logs" as const, label: "系統紀錄" }] : []),
  ];

  // ─── Render ──────────────────────────────────────────────────────────────────

  return (
    <div>
      {/* Action message */}
      {actionMsg && (
        <div className="mb-4 rounded-lg border border-green-800/50 bg-green-950/30 px-4 py-3 text-sm text-green-400">
          {actionMsg}
        </div>
      )}

      {/* Moderation form modal */}
      {modForm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-700 bg-slate-900 p-6">
            <h2 className="mb-4 text-lg font-bold text-white">
              {modForm.action === "suspend" ? "暫停帳號" : modForm.action === "ban" ? "永久封鎖" : "解除停權"}
              {" — "}
              <span className="text-slate-400">{modForm.nickname}</span>
            </h2>

            {modError && (
              <div className="mb-4 rounded-lg bg-red-950/40 px-3 py-2 text-sm text-red-400">{modError}</div>
            )}

            {modForm.action !== "unban" && (
              <div className="mb-4">
                <label className="mb-1 block text-sm text-slate-300">
                  原因 <span className="text-red-400">*</span>
                </label>
                <textarea
                  value={modForm.reason}
                  onChange={(e) => setModForm((f) => f ? { ...f, reason: e.target.value } : f)}
                  rows={3}
                  className="w-full resize-none rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-sm text-white placeholder-slate-500 focus:border-indigo-500 focus:outline-none"
                  placeholder="請填寫停權原因…"
                />
              </div>
            )}

            {modForm.action === "suspend" && (
              <div className="mb-4">
                <label className="mb-1 block text-sm text-slate-300">停權到期時間（選填）</label>
                <input
                  type="datetime-local"
                  value={modForm.bannedUntil}
                  onChange={(e) => setModForm((f) => f ? { ...f, bannedUntil: e.target.value } : f)}
                  className="w-full rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-sm text-white focus:border-indigo-500 focus:outline-none"
                />
              </div>
            )}

            {modForm.action === "unban" && (
              <p className="mb-4 text-sm text-slate-400">確定要解除此帳號的停權嗎？</p>
            )}

            <div className="flex justify-end gap-3">
              <button
                onClick={() => { setModForm(null); setModError(null); }}
                className="rounded-lg border border-slate-600 px-4 py-2 text-sm text-slate-300 hover:bg-slate-800"
              >
                取消
              </button>
              <button
                onClick={handleModSubmit}
                disabled={modLoading || (modForm.action !== "unban" && !modForm.reason.trim())}
                className={`rounded-lg px-4 py-2 text-sm font-medium text-white transition-colors disabled:opacity-50 ${
                  modForm.action === "ban"
                    ? "bg-red-700 hover:bg-red-600"
                    : modForm.action === "suspend"
                      ? "bg-yellow-700 hover:bg-yellow-600"
                      : "bg-green-700 hover:bg-green-600"
                }`}
              >
                {modLoading ? "處理中…" : "確認"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Tab navigation */}
      <div className="mb-6 flex gap-1 rounded-xl border border-slate-800 bg-slate-900 p-1">
        {TABS.map((t) => (
          <button
            key={t.id}
            onClick={() => setActiveTab(t.id)}
            className={`flex-1 rounded-lg py-2 text-sm font-medium transition-colors ${
              activeTab === t.id
                ? "bg-indigo-700 text-white"
                : "text-slate-400 hover:bg-slate-800 hover:text-white"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Overview */}
      {activeTab === "overview" && (
        <div>
          {statsErr && <p className="text-sm text-red-400">{statsErr}</p>}
          {stats && (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {[
                { label: "總玩家數",   value: stats.totalUsers,    color: "text-indigo-400" },
                { label: "今日新增玩家", value: stats.newUsersToday, color: "text-green-400"  },
                { label: "今日對局數",  value: stats.matchesToday,  color: "text-amber-400"  },
                { label: "今日私訊數",  value: stats.dmsToday,      color: "text-blue-400"   },
                { label: "目前在線",    value: stats.onlineNow,     color: "text-emerald-400" },
                { label: "停權中",      value: stats.suspendedUsers, color: "text-yellow-400" },
                { label: "永久封鎖",    value: stats.bannedUsers,   color: "text-red-400"    },
              ].map((s) => (
                <div key={s.label} className="rounded-xl border border-slate-800 bg-slate-900 p-5">
                  <p className="text-xs text-slate-500">{s.label}</p>
                  <p className={`mt-1 text-3xl font-bold ${s.color}`}>{s.value}</p>
                </div>
              ))}
            </div>
          )}
          {!stats && !statsErr && (
            <p className="text-sm text-slate-500">載入中…</p>
          )}
        </div>
      )}

      {/* Users */}
      {activeTab === "users" && (
        <div>
          {/* Search bar */}
          <div className="mb-4 flex flex-wrap gap-3">
            <input
              type="text"
              value={userSearch}
              onChange={(e) => setUserSearch(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") fetchUsers(userSearch, statusFilter); }}
              placeholder="搜尋暱稱…"
              className="flex-1 rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-sm text-white placeholder-slate-500 focus:border-indigo-500 focus:outline-none"
            />
            <select
              value={statusFilter}
              onChange={(e) => { setStatusFilter(e.target.value); fetchUsers(userSearch, e.target.value); }}
              className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-sm text-white focus:border-indigo-500 focus:outline-none"
            >
              <option value="all">全部狀態</option>
              <option value="active">正常</option>
              <option value="suspended">停權</option>
              <option value="banned">封鎖</option>
            </select>
            <button
              onClick={() => fetchUsers(userSearch, statusFilter)}
              className="rounded-lg bg-indigo-700 px-4 py-2 text-sm text-white hover:bg-indigo-600"
            >
              搜尋
            </button>
          </div>

          {usersErr && <p className="mb-3 text-sm text-red-400">{usersErr}</p>}
          {usersLoading && <p className="text-sm text-slate-500">載入中…</p>}

          {!usersLoading && users.length === 0 && !usersErr && (
            <p className="text-sm text-slate-500">查無玩家</p>
          )}

          <div className="space-y-2">
            {users.map((u) => {
              const modStatus = u.moderation?.status ?? "active";
              const name = u.nickname ?? u.id.slice(0, 8);
              const isProtectedFounder = u.admin_role === "founder";
              const canModerateTarget = isFounder || !u.admin_role;
              return (
                <div
                  key={u.id}
                  className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-800 bg-slate-900 px-4 py-3"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-semibold text-white">{name}</p>
                      {u.admin_role && (
                        <AdminBadge
                          role={u.admin_role === "founder" ? "founder" : "admin"}
                          title={u.admin_title}
                          size="xs"
                        />
                      )}
                      {statusBadge(modStatus)}
                    </div>
                    <p className="mt-0.5 text-xs text-slate-500">
                      辯 {u.debate_mmr} MMR · 砲 {u.banter_mmr} MMR · {u.wins}勝/{u.losses}負
                      {" · 加入 "}{new Date(u.created_at).toLocaleDateString("zh-TW")}
                    </p>
                    {modStatus !== "active" && u.moderation?.reason && (
                      <p className="mt-0.5 text-xs text-yellow-500/80">原因：{u.moderation.reason}</p>
                    )}
                    {modStatus === "suspended" && u.moderation?.banned_until && (
                      <p className="text-xs text-yellow-500/60">
                        停權至 {fmtDate(u.moderation.banned_until)}
                      </p>
                    )}
                  </div>

                  {/* Action buttons — admins can moderate users; only founder can moderate admins. */}
                  {isFounderOrAdmin && !isProtectedFounder && canModerateTarget && (
                    <div className="flex shrink-0 flex-wrap gap-2">
                      {modStatus === "active" && (
                        <>
                          <button
                            onClick={() => openModForm(u, "suspend")}
                            className="rounded-lg border border-yellow-700/50 px-3 py-1.5 text-xs text-yellow-400 hover:bg-yellow-900/30"
                          >
                            暫停帳號
                          </button>
                          <button
                            onClick={() => openModForm(u, "ban")}
                            className="rounded-lg border border-red-700/50 px-3 py-1.5 text-xs text-red-400 hover:bg-red-900/30"
                          >
                            永久封鎖
                          </button>
                        </>
                      )}
                      {modStatus === "suspended" && (
                        <>
                          <button
                            onClick={() => openModForm(u, "unban")}
                            className="rounded-lg border border-green-700/50 px-3 py-1.5 text-xs text-green-400 hover:bg-green-900/30"
                          >
                            解除停權
                          </button>
                          <button
                            onClick={() => openModForm(u, "ban")}
                            className="rounded-lg border border-red-700/50 px-3 py-1.5 text-xs text-red-400 hover:bg-red-900/30"
                          >
                            永久封鎖
                          </button>
                        </>
                      )}
                      {modStatus === "banned" && (
                        <button
                          onClick={() => openModForm(u, "unban")}
                          className="rounded-lg border border-green-700/50 px-3 py-1.5 text-xs text-green-400 hover:bg-green-900/30"
                        >
                          解除封鎖
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Matches */}
      {activeTab === "matches" && (
        <div>
          {matchesLoading && <p className="text-sm text-slate-500">載入中…</p>}
          {!matchesLoading && matches.length === 0 && <p className="text-sm text-slate-500">暫無對局記錄</p>}
          <div className="space-y-2">
            {matches.map((m) => {
              const proPlayer = m.players.find((p) => p.side === "pro");
              const conPlayer = m.players.find((p) => p.side === "con");
              const proName = proPlayer?.nickname ?? proPlayer?.user_id.slice(0, 8) ?? "—";
              const conName = conPlayer?.nickname ?? conPlayer?.user_id.slice(0, 8) ?? "—";
              return (
                <div
                  key={m.id}
                  className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-800 bg-slate-900 px-4 py-3"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-medium text-white">
                        {proName} <span className="text-slate-500">vs</span> {conName}
                      </span>
                      <span className="rounded-full border border-slate-700 px-2 py-0.5 text-xs text-slate-400">
                        {m.mode === "debate" ? "辯論" : "嘴砲"}
                      </span>
                      <span className={`rounded-full px-2 py-0.5 text-xs ${
                        m.status === "active" ? "bg-green-900/40 text-green-400"
                          : m.status === "finished" ? "bg-slate-800 text-slate-400"
                          : "bg-red-900/40 text-red-400"
                      }`}>
                        {m.status === "active" ? "進行中" : m.status === "finished" ? "已結束" : m.status}
                      </span>
                    </div>
                    {m.topic && <p className="mt-0.5 text-xs text-slate-500">辯題：{m.topic}</p>}
                    <p className="text-xs text-slate-600">{fmtDate(m.created_at)}</p>
                  </div>
                  {(m.status === "finished" || m.status === "cancelled") && (
                    <Link
                      href={`/matches/${m.id}/result`}
                      className="shrink-0 text-xs text-indigo-400 hover:underline"
                    >
                      查看結果
                    </Link>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Audit logs */}
      {activeTab === "logs" && (
        <div>
          {logsLoading && <p className="text-sm text-slate-500">載入中…</p>}
          {!logsLoading && logs.length === 0 && <p className="text-sm text-slate-500">暫無操作紀錄</p>}
          <div className="space-y-2">
            {logs.map((log) => (
              <div
                key={log.id}
                className="rounded-xl border border-slate-800 bg-slate-900 px-4 py-3"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="text-sm font-medium text-white">{actionLabel(log.action)}</p>
                    <p className="mt-0.5 text-xs text-slate-400">
                      操作者：{log.actorNickname ?? log.actor_id?.slice(0, 8) ?? "系統"}
                      {log.targetUserNickname && (
                        <> · 對象：{log.targetUserNickname}</>
                      )}
                    </p>
                    {!!log.details?.reason && (
                      <p className="mt-0.5 text-xs text-slate-500">原因：{String(log.details.reason)}</p>
                    )}
                    {!!log.details?.role && (
                      <p className="mt-0.5 text-xs text-slate-500">角色：{String(log.details.role)}</p>
                    )}
                  </div>
                  <p className="shrink-0 text-xs text-slate-600">{fmtDate(log.created_at)}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
