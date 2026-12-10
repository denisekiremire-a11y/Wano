import { FOCUS_MODE } from "@/lib/feature-flags";

const ALL_PASSPORT_TABS = [
  { key: "stamps", label: "Stamps" },
  { key: "saved", label: "Saved" },
  { key: "posts", label: "Posts" },
  // key stays "account" so existing ?tab=account links keep working —
  // only the displayed label changed (Saved + Settings folded in here
  // per the bottom-nav restructure).
  { key: "account", label: "Settings" },
] as const;

export type PassportTabKey = (typeof ALL_PASSPORT_TABS)[number]["key"];

// Focus mode hides the Posts tab (social posts are off at launch).
export const PASSPORT_TABS: readonly (typeof ALL_PASSPORT_TABS)[number][] = FOCUS_MODE
  ? ALL_PASSPORT_TABS.filter((t) => t.key !== "posts")
  : ALL_PASSPORT_TABS;
