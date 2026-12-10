import { describe, expect, it } from "vitest";
import {
  FOCUS_HIDDEN_PREFIXES,
  FOCUS_HIDDEN_VENDOR_PREFIXES,
  FOCUS_MODE,
  isFocusHidden,
} from "@/lib/feature-flags";
import { adminNavGroupsFor, navItemsFor } from "@/lib/nav-items";
import { PASSPORT_TABS } from "@/lib/passport-tabs";

describe("focus mode (rewards + bookings launch)", () => {
  it("is on unless explicitly switched off", () => {
    expect(FOCUS_MODE).toBe(true);
  });

  it("gives travellers and guests 4 tabs: Explore, Bookings, Rewards, Me", () => {
    for (const role of ["traveller", "guest"] as const) {
      expect(navItemsFor(role).map((i) => i.label)).toEqual(["Explore", "Bookings", "Rewards", "Me"]);
    }
  });

  it("drops Posts, Clubs and Referrals from the vendor menu", () => {
    const labels = navItemsFor("vendor").map((i) => i.label);
    expect(labels).toEqual(["Overview", "Listings", "Bookings", "Rewards", "Redeem", "Documents"]);
  });

  it("hides clubs, journal, trails, fun zone, match day and creator lists from the admin menu", () => {
    const hrefs = adminNavGroupsFor("super").groups.flatMap((g) => g.items.map((i) => i.href));
    for (const hidden of ["/admin/clubs", "/admin/journal", "/admin/trails", "/admin/funzone", "/admin/match-day", "/admin/creators"]) {
      expect(hrefs).not.toContain(hidden);
    }
    expect(hrefs).toContain("/admin/drops");
    expect(hrefs).toContain("/admin/bookings");
  });

  it("matches hidden routes by whole path segment only", () => {
    expect(isFocusHidden("/social", FOCUS_HIDDEN_PREFIXES)).toBe(true);
    expect(isFocusHidden("/social/clubs/abc", FOCUS_HIDDEN_PREFIXES)).toBe(true);
    expect(isFocusHidden("/dashboard/challenges", FOCUS_HIDDEN_PREFIXES)).toBe(true);
    expect(isFocusHidden("/lists-of-things", FOCUS_HIDDEN_PREFIXES)).toBe(false);
    // Booking and rewards routes always stay reachable.
    for (const kept of ["/explore", "/explore/123", "/bookings", "/bookings/WAN-1", "/rewards", "/drops", "/events", "/events/9", "/passport"]) {
      expect(isFocusHidden(kept, FOCUS_HIDDEN_PREFIXES)).toBe(false);
    }
    expect(isFocusHidden("/vendor/dashboard/posts", FOCUS_HIDDEN_VENDOR_PREFIXES)).toBe(true);
    expect(isFocusHidden("/vendor/dashboard/redeem", FOCUS_HIDDEN_VENDOR_PREFIXES)).toBe(false);
  });

  it("removes the Posts tab from Me", () => {
    expect(PASSPORT_TABS.map((t) => t.key)).toEqual(["stamps", "saved", "account"]);
  });
});
