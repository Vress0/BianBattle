import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { getCurrentUserSafe } from "@/lib/auth/get-current-user";
import { getUserModerationDetails } from "@/lib/moderation";

export const dynamic = "force-dynamic";

export async function GET() {
  const supabase = await createClient();
  const user = await getCurrentUserSafe(supabase);

  if (!user) {
    return NextResponse.json(
      { status: "active", reason: null, bannedUntil: null, isRestricted: false },
      { headers: { "Cache-Control": "no-store" } }
    );
  }

  const details = await getUserModerationDetails(user.id);
  const isRestricted = details.status === "suspended" || details.status === "banned";

  return NextResponse.json(
    {
      status: details.status,
      reason: details.reason,
      bannedUntil: details.bannedUntil,
      isRestricted,
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}
