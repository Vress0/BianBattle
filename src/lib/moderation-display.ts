// Pure display helpers — safe to import in Client Components.
// No DB calls, no admin client.

export type PublicModerationStatus = "active" | "suspended" | "banned";

interface ModerationRow {
  status: string;
  banned_until: string | null;
}

/** Resolves a raw DB row to a public-facing status, respecting expiry. */
export function getPublicModerationStatus(
  row: ModerationRow | null | undefined
): PublicModerationStatus {
  if (!row) return "active";
  const { status, banned_until } = row;
  if (status !== "suspended" && status !== "banned") return "active";
  if (banned_until && new Date(banned_until) < new Date()) return "active";
  return status as PublicModerationStatus;
}

export function isModerated(status: PublicModerationStatus): boolean {
  return status === "suspended" || status === "banned";
}

export function getPublicModerationLabel(status: PublicModerationStatus): string {
  if (status === "suspended") return "已停權";
  if (status === "banned") return "已封鎖";
  return "正常";
}

export function getPublicModerationIcon(status: PublicModerationStatus): string | null {
  if (status === "suspended") return "🚫";
  if (status === "banned") return "⛔";
  return null;
}

export function getPublicModerationBadgeClass(status: PublicModerationStatus): string {
  if (status === "suspended")
    return "inline-flex items-center gap-1 rounded-full border border-amber-800/60 bg-amber-950/40 px-2 py-0.5 text-xs text-amber-400";
  if (status === "banned")
    return "inline-flex items-center gap-1 rounded-full border border-red-800/60 bg-red-950/40 px-2 py-0.5 text-xs text-red-400";
  return "";
}
