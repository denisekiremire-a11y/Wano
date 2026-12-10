import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE, verifySession } from "@/lib/session";
import {
  FOCUS_HIDDEN_ADMIN_PREFIXES,
  FOCUS_HIDDEN_PREFIXES,
  FOCUS_HIDDEN_VENDOR_PREFIXES,
  FOCUS_MODE,
  isFocusHidden,
} from "@/lib/feature-flags";

// "/social" itself is deliberately absent — the feed is public and
// indexable per the milestone brief, while its club sub-pages stay
// member-gated (also enforced independently at the page level, and never
// reached by this middleware at all per the matcher below). "/passport"
// and "/saved" are also deliberately absent — both are public now too
// (a signed-out visitor sees a "create your Wano Passport" sign-up card
// instead of the real tabs, soft-gated at the page level in
// passport/page.tsx rather than a hard redirect here).
const MEMBER_PREFIXES = ["/dashboard", "/social/clubs", "/onboarding"];

const roleForPrefix = (pathname: string): "traveller" | "vendor" | "admin" | null => {
  if (MEMBER_PREFIXES.some((prefix) => pathname.startsWith(prefix))) return "traveller";
  if (pathname.startsWith("/vendor/dashboard")) return "vendor";
  if (pathname.startsWith("/admin")) return "admin";
  return null;
};

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // Focus mode: hidden features send people somewhere useful instead of
  // showing a page that is no longer part of the app.
  if (FOCUS_MODE) {
    if (isFocusHidden(pathname, FOCUS_HIDDEN_PREFIXES)) {
      return NextResponse.redirect(new URL("/explore", request.url));
    }
    if (isFocusHidden(pathname, FOCUS_HIDDEN_VENDOR_PREFIXES)) {
      return NextResponse.redirect(new URL("/vendor/dashboard", request.url));
    }
    if (isFocusHidden(pathname, FOCUS_HIDDEN_ADMIN_PREFIXES)) {
      return NextResponse.redirect(new URL("/admin", request.url));
    }
  }

  const requiredRole = roleForPrefix(pathname);
  const token = request.cookies.get(SESSION_COOKIE)?.value;
  const session = token ? await verifySession(token) : null;

  if (requiredRole) {
    if (!session) {
      const loginUrl = new URL("/login", request.url);
      loginUrl.searchParams.set("next", pathname);
      return NextResponse.redirect(loginUrl);
    }
    if (session.role !== requiredRole) {
      return NextResponse.redirect(new URL("/", request.url));
    }
  }

  if ((pathname === "/login" || pathname === "/signup") && session) {
    const dest =
      session.role === "vendor" ? "/vendor/dashboard" : session.role === "admin" ? "/admin" : "/explore";
    return NextResponse.redirect(new URL(dest, request.url));
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    "/dashboard/:path*",
    "/social/clubs/:path*",
    "/onboarding/:path*",
    "/vendor/dashboard/:path*",
    "/admin/:path*",
    "/login",
    "/signup",
    // Focus-mode hidden routes (see FOCUS_HIDDEN_PREFIXES) — the matcher
    // must be static, so these are listed here; they pass straight
    // through when focus mode is off.
    "/social/:path*",
    "/messages/:path*",
    "/crew/:path*",
    "/plans/:path*",
    "/creator/:path*",
    "/lists/:path*",
    "/journeys/:path*",
    "/journal/:path*",
    "/discover/:path*",
    "/verified/:path*",
    "/how-it-works/:path*",
    "/profile/:path*",
    "/afcon/:path*",
  ],
};
