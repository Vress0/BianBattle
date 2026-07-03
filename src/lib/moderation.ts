// Server-only — never import this file in a Client Component.
import { createAdminClient } from "@/lib/supabase/admin";

export type ModerationStatus = "active" | "suspended" | "banned";

export interface ModerationDetails {
  status: ModerationStatus;
  reason: string | null;
  bannedUntil: string | null;
}

export async function getUserModerationDetails(userId: string): Promise<ModerationDetails> {
  const admin = createAdminClient();
  const { data } = await admin
    .from("user_moderation_status")
    .select("status, reason, banned_until")
    .eq("user_id", userId)
    .maybeSingle();

  if (!data) return { status: "active", reason: null, bannedUntil: null };

  const status = data.status as string;
  if (status !== "suspended" && status !== "banned") {
    return { status: "active", reason: null, bannedUntil: null };
  }

  const bannedUntil = (data.banned_until as string | null) ?? null;
  if (bannedUntil && new Date(bannedUntil) < new Date()) {
    admin
      .from("user_moderation_status")
      .update({ status: "active", updated_at: new Date().toISOString() })
      .eq("user_id", userId)
      .then(() => {});
    return { status: "active", reason: null, bannedUntil: null };
  }

  return {
    status: status as ModerationStatus,
    reason: (data.reason as string | null) ?? null,
    bannedUntil,
  };
}

export async function getUserModerationStatus(userId: string): Promise<ModerationStatus> {
  const admin = createAdminClient();
  const { data } = await admin
    .from("user_moderation_status")
    .select("status, banned_until")
    .eq("user_id", userId)
    .maybeSingle();

  if (!data) return "active";

  const status = data.status as string;
  if (status !== "suspended" && status !== "banned") return "active";

  // Treat as active if the suspension period has passed
  if (data.banned_until && new Date(data.banned_until as string) < new Date()) {
    // Auto-expire best-effort (don't await — can't block the caller on this)
    admin
      .from("user_moderation_status")
      .update({ status: "active", updated_at: new Date().toISOString() })
      .eq("user_id", userId)
      .then(() => {});
    return "active";
  }

  return status as ModerationStatus;
}

type CanInteract = { ok: true } | { ok: false; error: string };

export async function assertUserCanInteract(userId: string): Promise<CanInteract> {
  const status = await getUserModerationStatus(userId);
  if (status === "suspended") {
    return { ok: false, error: "你的帳號目前已被停權，無法使用此功能。" };
  }
  if (status === "banned") {
    return { ok: false, error: "你的帳號目前已被封鎖，無法使用此功能。" };
  }
  return { ok: true };
}
