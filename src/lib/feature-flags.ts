// AFCON 2027 returns as a club only once this is flipped on — see Milestone
// S section 4.1. Set NEXT_PUBLIC_AFCON_CLUB_ENABLED=true in the environment
// to enable it.
export const AFCON_CLUB_ENABLED = process.env.NEXT_PUBLIC_AFCON_CLUB_ENABLED === "true";

// Part B kill switch for the paid-bookings pilot — commission, points on
// paid bookings, and points-spend-on-booking all stay fully inert (same
// as before this pilot existed) unless this is true AND the specific
// vendor has opted in (vendorProfiles.paidBookingsPilot). Every booking
// stays request-to-book and pay-at-venue regardless of this flag — it
// only ever changes what happens once a booking is paid and completed,
// never whether a booking requires online payment.
export const PAID_BOOKINGS_ENABLED = process.env.NEXT_PUBLIC_PAID_BOOKINGS_ENABLED === "true";

/** The 4 launch club categories (interest keys) — everything else comes off
 * the grid per the milestone brief, replaced by the "Start a club"
 * application form. */
export const LAUNCH_CLUB_CATEGORY_KEYS = ["food", "adventure", "business", "art"] as const;

// Focus mode (Kire, 10 Dec 2026): the launch app does three things — find a
// place, book it, earn and spend Wano Points. Everything else (social feed,
// clubs, messages, crews, plans, journeys, creator lists, journal, trails…)
// is hidden: dropped from the nav, its pages redirected to /explore. Nothing
// is deleted. ON unless NEXT_PUBLIC_FOCUS_MODE is explicitly "false", so
// setting that env var to "false" brings every hidden feature back as it was.
export const FOCUS_MODE = process.env.NEXT_PUBLIC_FOCUS_MODE !== "false";

/** Traveller-facing route prefixes hidden in focus mode — each redirects to
 * /explore (see src/proxy.ts) so old links and shared posts still land
 * somewhere useful instead of a 404. */
export const FOCUS_HIDDEN_PREFIXES = [
  "/social",
  "/messages",
  "/crew",
  "/plans",
  "/creator",
  "/lists",
  "/journeys",
  "/journal",
  "/discover",
  "/verified",
  "/how-it-works",
  "/profile",
  "/dashboard/challenges",
  "/afcon",
] as const;

/** Vendor dashboard sections hidden in focus mode. */
export const FOCUS_HIDDEN_VENDOR_PREFIXES = [
  "/vendor/dashboard/posts",
  "/vendor/dashboard/clubs",
  "/vendor/dashboard/referrals",
] as const;

/** Admin sections hidden from the menu in focus mode (pages stay reachable
 * by URL for admins — this only declutters the menu). */
/** Admin seed pages (demo inventory loaders) — redirected to /admin in
 * focus mode so nobody reloads demo data into the live app. */
export const FOCUS_HIDDEN_ADMIN_PREFIXES = [
  "/admin/seed-demo-inventory",
  "/admin/seed-journeys-j1",
  "/admin/seed-milestone-s",
] as const;

export const FOCUS_HIDDEN_ADMIN_HREFS = [
  "/admin/clubs",
  "/admin/journal",
  "/admin/trails",
  "/admin/funzone",
  "/admin/match-day",
  "/admin/creators",
] as const;

export function isFocusHidden(pathname: string, prefixes: readonly string[]): boolean {
  return prefixes.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));
}

/** The yellow "Preview build — sample data" banner. Stays on until the demo
 * vendors are replaced by real signed vendors; then set
 * NEXT_PUBLIC_HIDE_PREVIEW_BANNER=true so real listings aren't labelled fake. */
export const SHOW_PREVIEW_BANNER = process.env.NEXT_PUBLIC_HIDE_PREVIEW_BANNER !== "true";
