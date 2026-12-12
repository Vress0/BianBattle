import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

const SUSPENDED_PAGE = "/account/suspended";

// Pages a suspended/banned user must not access.
// Mirrors WATCHED_PREFIXES in ModerationWatcher.tsx.
function isProtectedPath(pathname: string): boolean {
  // /matches/[id] is the live match room — blocked.
  // /matches/[id]/result is a public result page — allowed.
  if (/^\/matches\/[^/]/.test(pathname)) {
    return !/^\/matches\/[^/]+\/result/.test(pathname);
  }
  const blocked = [
    "/profile",
    "/friends",
    "/messages",
    "/notifications",
    "/admin",
    "/ranked",
    "/rooms",
    "/practice",
  ];
  return blocked.some((p) => pathname === p || pathname.startsWith(p + "/"));
}

export async function middleware(request: NextRequest) {
  let supabaseResponse = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) =>
            request.cookies.set(name, value)
          );
          supabaseResponse = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, options)
          );
        },
      },
    }
  );

  // Refresh session — do not remove this.
  let userId: string | null = null;
  try {
    const {
      data: { user },
    } = await supabase.auth.getUser();
    userId = user?.id ?? null;
  } catch {
    // Session refresh failed — treat as unauthenticated.
  }

  const { pathname } = request.nextUrl;

  // Check moderation status for authenticated users on protected paths.
  if (userId && isProtectedPath(pathname)) {
    try {
      const { data: modRow } = await supabase
        .from("user_moderation_status")
        .select("status, banned_until")
        .eq("user_id", userId)
        .maybeSingle();

      if (modRow) {
        const status = modRow.status as string;
        const bannedUntil = (modRow.banned_until as string | null) ?? null;
        const isExpired = bannedUntil !== null && new Date(bannedUntil) < new Date();
        const isRestricted =
          (status === "suspended" || status === "banned") && !isExpired;

        if (isRestricted) {
          return NextResponse.redirect(new URL(SUSPENDED_PAGE, request.url));
        }
      }
    } catch {
      // DB unavailable — fail open, let the request through.
      // API routes still guard individual actions via assertUserCanInteract.
    }
  }

  return supabaseResponse;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
