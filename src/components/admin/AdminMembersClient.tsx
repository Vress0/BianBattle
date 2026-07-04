"use client";

import { useCallback, useEffect, useState } from "react";
import AdminBadge from "@/components/admin/AdminBadge";

interface AdminMemberRow {
  user_id: string;
  nickname: string | null;
  role: "founder" | "admin";
  title: "太祖" | "始皇" | "諸侯";
  created_at: string;
  created_by: string | null;
}

function formatDate(iso: string) {
  return new Date(iso).toLocaleString("zh-TW", { hour12: false }).replace(",", "");
}

export default function AdminMembersClient() {
  const [members, setMembers] = useState<AdminMemberRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionMessage, setActionMessage] = useState<string | null>(null);
  const [newNickname, setNewNickname] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const fetchMembers = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/members", { cache: "no-store" });
      const data = (await res.json()) as { members?: AdminMemberRow[]; error?: string };
      if (!res.ok) {
        setError(data.error ?? "載入名冊失敗");
        return;
      }
      setMembers(data.members ?? []);
    } catch {
      setError("載入名冊失敗");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    fetchMembers();
  }, [fetchMembers]);

  async function appointAdmin() {
    const nickname = newNickname.trim();
    if (!nickname) {
      setError("請輸入使用者名字");
      return;
    }

    setSubmitting(true);
    setError(null);
    setActionMessage(null);
    try {
      const res = await fetch("/api/admin/members", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ nickname, role: "admin", title: "諸侯" }),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !data.ok) {
        setError(data.error ?? "冊封失敗");
        return;
      }
      setNewNickname("");
      setActionMessage("已冊封諸侯");
      await fetchMembers();
    } catch {
      setError("冊封失敗");
    } finally {
      setSubmitting(false);
    }
  }

  async function removeAdmin(member: AdminMemberRow) {
    const name = member.nickname ?? member.user_id.slice(0, 8);
    if (!window.confirm(`確定要移除 ${name} 的諸侯身分？`)) {
      return;
    }

    setError(null);
    setActionMessage(null);
    try {
      const res = await fetch(`/api/admin/members/${member.user_id}`, { method: "DELETE" });
      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !data.ok) {
        setError(data.error ?? "移除失敗");
        return;
      }
      setActionMessage("已移除諸侯");
      await fetchMembers();
    } catch {
      setError("移除失敗");
    }
  }

  async function resetTitle(member: AdminMemberRow) {
    setError(null);
    setActionMessage(null);
    try {
      const res = await fetch(`/api/admin/members/${member.user_id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: "諸侯" }),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !data.ok) {
        setError(data.error ?? "更新失敗");
        return;
      }
      setActionMessage("稱號已更新");
      await fetchMembers();
    } catch {
      setError("更新失敗");
    }
  }

  return (
    <div className="space-y-6">
      {error && (
        <div className="rounded-xl border border-red-500/30 bg-red-950/30 px-4 py-3 text-sm text-red-300">
          {error}
        </div>
      )}
      {actionMessage && (
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-950/30 px-4 py-3 text-sm text-emerald-300">
          {actionMessage}
        </div>
      )}

      <section className="rounded-2xl border border-amber-100/12 bg-slate-950/70 p-5">
        <h2 className="text-lg font-bold text-amber-50">冊封諸侯</h2>
        <p className="mt-1 text-sm text-slate-400">
          太祖輸入使用者名字即可冊封諸侯，不允許透過 API 建立第二位太祖。
        </p>
        <div className="mt-4 flex flex-col gap-3 sm:flex-row">
          <input
            value={newNickname}
            onChange={(event) => setNewNickname(event.target.value)}
            placeholder="使用者名字，例如 vress0"
            className="min-w-0 flex-1 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white placeholder-slate-500 outline-none focus:border-amber-300/50"
          />
          <button
            type="button"
            onClick={appointAdmin}
            disabled={submitting}
            className="rounded-xl border border-amber-200/30 bg-amber-500/15 px-4 py-2 text-sm font-semibold text-amber-100 transition-colors hover:bg-amber-500/25 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {submitting ? "冊封中…" : "冊封諸侯"}
          </button>
        </div>
      </section>

      <section className="rounded-2xl border border-amber-100/12 bg-slate-950/70">
        <div className="border-b border-amber-100/10 px-5 py-4">
          <h2 className="text-lg font-bold text-amber-50">管理員名冊</h2>
          <p className="mt-1 text-sm text-slate-400">太祖不可透過 API 移除；諸侯可由太祖移除。</p>
        </div>

        {loading ? (
          <p className="px-5 py-6 text-sm text-slate-500">載入中…</p>
        ) : members.length === 0 ? (
          <p className="px-5 py-6 text-sm text-slate-500">尚無管理員資料。</p>
        ) : (
          <div className="divide-y divide-amber-100/10">
            {members.map((member) => {
              const name = member.nickname ?? member.user_id.slice(0, 8);
              const isFounder = member.role === "founder";
              return (
                <div key={member.user_id} className="flex flex-wrap items-center gap-3 px-5 py-4">
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-amber-100/20 bg-amber-100/[0.06] text-lg font-black text-amber-100">
                    {isFounder ? "太" : "侯"}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-semibold text-white">{name}</p>
                      <AdminBadge role={member.role} title={member.title} size="sm" />
                    </div>
                    <p className="mt-0.5 break-all text-xs text-slate-500">
                      {member.user_id} · 冊封於 {formatDate(member.created_at)}
                    </p>
                  </div>

                  {!isFounder && (
                    <div className="flex shrink-0 flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => resetTitle(member)}
                        className="rounded-lg border border-amber-200/25 px-3 py-1.5 text-xs text-amber-200 transition-colors hover:bg-amber-500/10"
                      >
                        重設稱號
                      </button>
                      <button
                        type="button"
                        onClick={() => removeAdmin(member)}
                        className="rounded-lg border border-red-500/30 px-3 py-1.5 text-xs text-red-300 transition-colors hover:bg-red-950/30"
                      >
                        移除諸侯
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
