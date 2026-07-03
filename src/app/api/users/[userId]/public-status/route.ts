import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getPublicModerationStatus } from "@/lib/moderation-display";

export const dynamic = "force-dynamic";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ userId: string }> }
) {
  const { userId } = await params;

  const admin = createAdminClient();
  const { data } = await admin
    .from("user_moderation_status")
    .select("status, banned_until")
    .eq("user_id", userId)
    .maybeSingle();

  const moderationStatus = getPublicModerationStatus(
    data as { status: string; banned_until: string | null } | null
  );

  return NextResponse.json({ moderationStatus });
}
