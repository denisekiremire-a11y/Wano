import { relations } from "drizzle-orm";
import {
  boolean,
  type AnyPgColumn,
  customType,
  date,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  text,
  time,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";

const bytea = customType<{ data: Buffer }>({
  dataType() {
    return "bytea";
  },
});

export const userRoleEnum = pgEnum("user_role", ["traveller", "vendor", "admin"]);
// Only meaningful when role = "admin" — null for travellers/vendors.
// support ⊂ ops ⊂ super, enforced as an ordinal rank (see
// src/lib/admin-permissions.ts), not just three unrelated buckets.
export const adminLevelEnum = pgEnum("admin_level", ["support", "ops", "super"]);
export const accreditationStatusEnum = pgEnum("accreditation_status", [
  "pending",
  "trusted",
  "rejected",
]);
export const bookingStatusEnum = pgEnum("booking_status", [
  "pending",
  "held",
  "confirmed",
  "completed",
  "cancelled",
  "expired",
]);
// Whether a listing's bookings are confirmed instantly against real slot
// capacity (see slots below) or go through the old vendor-approval flow —
// "request" is for private hire / large groups / custom experiences,
// still resolved by respondToBookingAction. Existing listings are moved to
// "request" by the migration (they have no slots configured yet); new
// listings default to "instant" per this column default, but only take
// effect once a vendor actually creates slots for them.
export const bookingModeEnum = pgEnum("booking_mode", ["instant", "request"]);
export const challengeCompletionStatusEnum = pgEnum("challenge_completion_status", [
  "pending",
  "verified",
]);
export const listingTypeEnum = pgEnum("listing_type", [
  "hotel",
  "restaurant",
  "experience",
  "transport",
  "spa_salon",
  "attraction",
  "event",
  "rental",
  // A charity/community organisation's profile page — see charityDetails.
  // Doesn't book the normal way (no BookingForm case): events, volunteer
  // opportunities and donations are how a traveller interacts with one.
  "charity",
]);
export const vendorDocTypeEnum = pgEnum("vendor_doc_type", [
  "business_registration",
  "owner_id",
  "tax_certificate",
  "other",
  "charity_registration_certificate",
  "charity_annual_report",
]);
export const documentStatusEnum = pgEnum("document_status", [
  "pending",
  "approved",
  "rejected",
]);
export const eventAttendanceStatusEnum = pgEnum("event_attendance_status", [
  "going",
  "interested",
  "maybe",
]);
export const travellerPersonaEnum = pgEnum("traveller_persona", ["newcomer", "tourist", "local"]);
export const journalStatusEnum = pgEnum("journal_status", ["draft", "scheduled", "published"]);
export const postStatusEnum = pgEnum("post_status", ["visible", "pending_review", "hidden", "removed"]);
export const postContextTypeEnum = pgEnum("post_context_type", [
  "listing",
  "event",
  "club",
  "journey",
  "perk",
  "journal_post",
]);
export const postAuthorTypeEnum = pgEnum("post_author_type", ["traveller", "vendor"]);
export const submissionEntityTypeEnum = pgEnum("submission_entity_type", ["listing", "reward"]);
export const submissionStatusEnum = pgEnum("submission_status", ["pending", "approved", "rejected"]);
export const reportTargetTypeEnum = pgEnum("report_target_type", ["post", "comment", "user", "review"]);
export const reportReasonEnum = pgEnum("report_reason", [
  "spam",
  "harassment",
  "inappropriate",
  "fake",
  "other",
]);
export const reportStatusEnum = pgEnum("report_status", ["open", "dismissed", "actioned"]);
export const moderationActionEnum = pgEnum("moderation_action", [
  "dismiss",
  "hide",
  "remove",
  "warn",
  "suspend",
]);
export const journeyKindEnum = pgEnum("journey_kind", ["editorial", "user", "creator"]);
export const journeyStatusEnum = pgEnum("journey_status", [
  "draft",
  "in_review",
  "published",
  "unlisted",
  "rejected",
]);
export const budgetBandEnum = pgEnum("budget_band", ["budget", "mid", "premium"]);
export const journeyStopTypeEnum = pgEnum("journey_stop_type", ["stay", "do", "eat", "move", "rest"]);
export const supplyLeadStatusEnum = pgEnum("supply_lead_status", [
  "open",
  "contacted",
  "listed",
  "dismissed",
]);

export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  email: text("email").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  name: text("name").notNull(),
  role: userRoleEnum("role").notNull(),
  adminLevel: adminLevelEnum("admin_level"),
  username: text("username").unique(),
  bio: text("bio"),
  avatarUrl: text("avatar_url"),
  location: text("location"),
  // Set by a moderation "suspend" action — blocks login while set. Null =
  // not suspended.
  suspendedAt: timestamp("suspended_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  // Null = unverified. An unverified traveller can browse but not send a
  // booking request or earn referral/welcome points (see
  // requireVerifiedEmail in src/lib/auth.ts and
  // awardReferralCreditOnFirstBooking in data/traveller.ts). Set once by
  // verifyEmailAction; nothing ever clears it back to null.
  emailVerifiedAt: timestamp("email_verified_at", { withTimezone: true }),
});

// The actual bytes behind users.avatarUrl — same bytea-in-Postgres approach
// as postImages/listingImages, kept out of the users row itself so the
// (potentially large) blob never rides along on the ordinary `select()`
// every page does for the logged-in user. One row per user (upserted on
// re-upload, same row/id/URL reused rather than creating a new one each
// time), unlike postImages/listingImages which are genuinely one-of-many.
// No RLS — avatars are meant to be publicly visible wherever a user's
// identity appears, same reasoning as post/listing photos.
export const userPhotos = pgTable("user_photos", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id")
    .notNull()
    .unique()
    .references(() => users.id, { onDelete: "cascade" }),
  data: bytea("data").notNull(),
  mimeType: text("mime_type").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

// One-time emailed links, same shape/reasoning as the newsletter confirm
// flow (see newsletter-actions.ts) generalised into a real table instead
// of a bespoke column on the target row. usedAt set (not deleted) once
// consumed, so a re-click of an already-used link can say so rather than
// 404ing.
export const emailVerificationTokens = pgTable("email_verification_tokens", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  token: text("token").notNull().unique(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  usedAt: timestamp("used_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const travellerProfiles = pgTable(
  "traveller_profiles",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .unique()
      .references(() => users.id, { onDelete: "cascade" }),
    displayName: text("display_name").notNull(),
    // Month/day is what matters for birthday perks; year is optional context.
    dateOfBirth: date("date_of_birth"),
    // Set during onboarding (see /onboarding) — drives Home feed personalization.
    persona: travellerPersonaEnum("persona"),
    city: text("city"),
    // Used for Fun Zone voucher issuance/lookup (see funzoneClaims) — not
    // collected at signup, only when a traveller supplies it themselves.
    phone: text("phone"),
    grandPrizeEntered: boolean("grand_prize_entered").notNull().default(false),
    // Settings > "Show my activity in the public feed" — suppresses this
    // traveller's review_posted / RSVP-derived feed items when off. Never
    // affects bookings, redemptions, saves, or search — those are never
    // surfaced regardless of this setting.
    showActivityInFeed: boolean("show_activity_in_feed").notNull().default(true),
    referralCode: text("referral_code").notNull().unique(),
    referredByTravellerId: uuid("referred_by_traveller_id").references(
      (): AnyPgColumn => travellerProfiles.id,
    ),
    referredAt: timestamp("referred_at", { withTimezone: true }),
    // Admin-settable manual boost added on top of the real follows-table
    // count everywhere followers are shown (see getFollowCounts) — lets
    // admin demo/test influencer status without needing thousands of real
    // follow rows. Zero for every real account.
    bonusFollowers: integer("bonus_followers").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    // Part B: SMS/WhatsApp OTP via whatsapp.ts. Null = unverified. Only
    // matters while PAID_BOOKINGS_ENABLED is on — referral/welcome points
    // (already gated on email verification) become spendable only once
    // this is also set, per the plan.
    phoneVerifiedAt: timestamp("phone_verified_at", { withTimezone: true }),
    // Set by an admin when a member joins the creator programme (Wano
    // Discovery Makers). Shows the creator badge and unlocks creator lists,
    // which an admin still reviews before they go public.
    creatorApprovedAt: timestamp("creator_approved_at", { withTimezone: true }),
    // Set once (never cleared) the first time this traveller's Wano Points
    // balance reaches POINTS_UNLOCK_THRESHOLD (src/lib/data/points.ts) — a
    // permanent, lifetime gate on spending points, separate from Tier
    // (which is a rolling trailing-12-months figure and can go back down).
    pointsUnlockedAt: timestamp("points_unlocked_at", { withTimezone: true }),
  },
  (table) => [index("traveller_profiles_referred_by_idx").on(table.referredByTravellerId)],
);

// A journey is the atomic shareable/bookable unit — an ordered trip, not a
// single listing (see journeyStops). editorial ones are Wano's own 5
// campaign journeys; user/creator kinds (Milestone J phases 2-3) reuse the
// exact same shape, differing only in authorId, review gate, and byline.
export const journeys = pgTable("journeys", {
  id: uuid("id").primaryKey().defaultRandom(),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  tagline: text("tagline").notNull(),
  description: text("description").notNull(),
  location: text("location").notNull(),
  targetAudience: text("target_audience").notNull(),
  heroImage: text("hero_image").notNull(),
  sortOrder: integer("sort_order").notNull().default(0),
  kind: journeyKindEnum("kind").notNull().default("editorial"),
  // Null for editorial journeys — set for a user's auto-drafted recap or a
  // creator's published journey (both post-launch phases).
  authorId: uuid("author_id").references(() => travellerProfiles.id, { onDelete: "set null" }),
  // Free-text on purpose (not a fixed enum) — Uganda-only today, ready to
  // cover the wider East Africa region without a schema change later.
  region: text("region"),
  city: text("city"),
  durationDays: integer("duration_days"),
  budgetBand: budgetBandEnum("budget_band"),
  // "What does this actually cost" — a journey can't publish without both
  // of these set (enforced in the admin action, not the DB, so a draft can
  // still be saved incomplete).
  estCostMinMinor: integer("est_cost_min_minor"),
  estCostMaxMinor: integer("est_cost_max_minor"),
  currency: text("currency").notNull().default("UGX"),
  bestSeason: text("best_season"),
  difficulty: text("difficulty"),
  status: journeyStatusEnum("status").notNull().default("draft"),
  publishedAt: timestamp("published_at", { withTimezone: true }),
  viewCount: integer("view_count").notNull().default(0),
  bookingCount: integer("booking_count").notNull().default(0),
  isFeatured: boolean("is_featured").notNull().default(false),
});

// One ordered stop in a journey's itinerary. A stop with listingId/eventId
// renders a real booking CTA; a custom stop (customName set, no listing/
// event) is information-only and generates a supplyLeads row — a real
// place someone travelled to that Wano doesn't list yet.
export const journeyStops = pgTable("journey_stops", {
  id: uuid("id").primaryKey().defaultRandom(),
  journeyId: uuid("journey_id")
    .notNull()
    .references(() => journeys.id, { onDelete: "cascade" }),
  dayNumber: integer("day_number").notNull(),
  orderIndex: integer("order_index").notNull().default(0),
  listingId: uuid("listing_id").references(() => listings.id, { onDelete: "set null" }),
  eventId: uuid("event_id").references((): AnyPgColumn => events.id, { onDelete: "set null" }),
  customName: text("custom_name"),
  customAddress: text("custom_address"),
  customLat: numeric("custom_lat", { precision: 9, scale: 6 }),
  customLng: numeric("custom_lng", { precision: 9, scale: 6 }),
  note: text("note"),
  durationMinutes: integer("duration_minutes"),
  estCostMinor: integer("est_cost_minor"),
  stopType: journeyStopTypeEnum("stop_type").notNull().default("do"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const journeySaves = pgTable(
  "journey_saves",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    journeyId: uuid("journey_id")
      .notNull()
      .references(() => journeys.id, { onDelete: "cascade" }),
    travellerId: uuid("traveller_id")
      .notNull()
      .references(() => travellerProfiles.id, { onDelete: "cascade" }),
    savedAt: timestamp("saved_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [unique().on(table.journeyId, table.travellerId)],
);

export const journeyMedia = pgTable("journey_media", {
  id: uuid("id").primaryKey().defaultRandom(),
  journeyId: uuid("journey_id")
    .notNull()
    .references(() => journeys.id, { onDelete: "cascade" }),
  storageRef: text("storage_ref").notNull(),
  caption: text("caption"),
  orderIndex: integer("order_index").notNull().default(0),
  credit: text("credit"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

// A real place a traveller (or an admin curating a journey) referenced that
// Wano doesn't list yet — one of the better provider-acquisition channels:
// ops works this queue to recruit the vendor onto the platform.
export const supplyLeads = pgTable("supply_leads", {
  id: uuid("id").primaryKey().defaultRandom(),
  journeyStopId: uuid("journey_stop_id")
    .notNull()
    .references(() => journeyStops.id, { onDelete: "cascade" }),
  customName: text("custom_name").notNull(),
  customAddress: text("custom_address"),
  city: text("city"),
  status: supplyLeadStatusEnum("status").notNull().default("open"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

// A vendor's category now comes from what they list, not the account itself —
// a partner can operate a hotel, restaurant, experience, or transport service,
// and their listing(s) can tag zero or more of the 5 campaign journeys.
export const vendorProfiles = pgTable("vendor_profiles", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id")
    .notNull()
    .unique()
    .references(() => users.id, { onDelete: "cascade" }),
  businessName: text("business_name").notNull(),
  accreditationStatus: accreditationStatusEnum("accreditation_status")
    .notNull()
    .default("pending"),
  location: text("location").notNull(),
  contactPhone: text("contact_phone"),
  description: text("description").notNull(),
  instagramUrl: text("instagram_url"),
  facebookUrl: text("facebook_url"),
  tiktokUrl: text("tiktok_url"),
  websiteUrl: text("website_url"),
  // A vendor's listing(s) double as its "venue" for reward redemption — no
  // separate venues table. The PIN gates the redeem action at the counter
  // so staff never need the vendor's login password; hashed, never stored
  // in plain text.
  staffPinHash: text("staff_pin_hash"),
  pinRotatedAt: timestamp("pin_rotated_at", { withTimezone: true }),
  // Incremented every time vendorCancelConfirmedBookingAction cancels one
  // of this vendor's already-confirmed bookings — surfaced on the admin
  // dashboard so support can spot a vendor who's cancelling a lot.
  vendorCancellationCount: integer("vendor_cancellation_count").notNull().default(0),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  // Admin-set "Best Price on Wano" flag — never vendor-settable. Shown as
  // a badge on this vendor's listings and nudges them ahead in
  // searchListings/getTrendingListings' ordering (see journeys.ts,
  // discover.ts).
  bestPriceOnWano: boolean("best_price_on_wano").notNull().default(false),
  // Part B pilot opt-in (5-10 vendors), admin-set only — commission and
  // points only apply to this vendor's paid bookings when this is true
  // AND NEXT_PUBLIC_PAID_BOOKINGS_ENABLED is also on. False for every
  // other vendor, same reasoning as accreditationStatus's default-safe
  // "pending" gate.
  paidBookingsPilot: boolean("paid_bookings_pilot").notNull().default(false),
});

export const listings = pgTable("listings", {
  id: uuid("id").primaryKey().defaultRandom(),
  vendorProfileId: uuid("vendor_profile_id")
    .notNull()
    .references(() => vendorProfiles.id, { onDelete: "cascade" }),
  type: listingTypeEnum("type").notNull().default("experience"),
  title: text("title").notNull(),
  description: text("description").notNull(),
  // Price is structured, not a free-text string — no currency symbols or
  // floats stored. priceLabel is the lead phrase ("From", "Mains from");
  // priceUnit the trailing one ("/night", "/person", ""). The display
  // formatter (formatListingPrice) is the one place these combine into text.
  priceLabel: text("price_label").notNull().default("From"),
  priceMinor: integer("price_minor"),
  currency: text("currency").notNull().default("UGX"),
  priceUnit: text("price_unit"),
  // Set for a listing whose booking happens on the partner's own platform
  // (e.g. a ride-hailing partner) rather than through Wano — the booking
  // CTA becomes an outbound link to this URL instead of the internal
  // booking form. Null for every normal directly-bookable listing.
  externalBookingUrl: text("external_booking_url"),
  latitude: numeric("latitude", { precision: 9, scale: 6 }),
  longitude: numeric("longitude", { precision: 9, scale: 6 }),
  active: boolean("active").notNull().default(true),
  // Instant (slot capacity, no vendor approval) vs request (old
  // pending/vendor-approves flow) — see bookingModeEnum above.
  bookingMode: bookingModeEnum("booking_mode").notNull().default("instant"),
  // Platform-level publish gate, separate from the vendor's own active
  // toggle — see listingMeetsPublishBar. Defaults true; a listing missing
  // real content (description/price/location) is filtered out regardless
  // of this flag, and a deliberately incomplete one (see supply leads,
  // Milestone J) can be set false explicitly.
  isPublished: boolean("is_published").notNull().default(true),
  viewCount: integer("view_count").notNull().default(0),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  // Free-text perks the vendor or admin wants to call out (late checkout,
  // airport pickup) — shown on the listing page and booking confirmation.
  wanoOnlyExtras: jsonb("wano_only_extras").$type<string[]>(),
});

// One bookable time window for an instant-mode listing — a vendor (or
// admin acting for them) creates these ahead of time, either as one-off
// rows or a batch expanded from a "every Saturday 10am/12pm/2pm" recurring
// request (see createRecurringSlotsAction). bookedCount is capacity spent
// by held+confirmed bookings against this slot — reserveSlotHold is the
// only place that increments it, always inside a pg_advisory_xact_lock on
// this row's id, so two travellers can never both take the last spot (see
// src/lib/slot-booking.ts). isBlocked hides it from travellers without
// deleting it (a vendor closing one Saturday, not cancelling the series).
export const slots = pgTable(
  "slots",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    vendorId: uuid("vendor_id")
      .notNull()
      .references(() => vendorProfiles.id, { onDelete: "cascade" }),
    listingId: uuid("listing_id")
      .notNull()
      .references(() => listings.id, { onDelete: "cascade" }),
    date: date("date").notNull(),
    startTime: time("start_time").notNull(),
    endTime: time("end_time").notNull(),
    capacity: integer("capacity").notNull(),
    bookedCount: integer("booked_count").notNull().default(0),
    isBlocked: boolean("is_blocked").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("slots_listing_date_idx").on(table.listingId, table.date),
    index("slots_vendor_idx").on(table.vendorId),
  ],
);

// A listing's photos — same bytea-in-Postgres approach as postImages, kept
// consistent rather than introducing a separate blob-storage dependency.
// sortOrder's first image (0) is the cover shown on cards/grids.
export const listingImages = pgTable("listing_images", {
  id: uuid("id").primaryKey().defaultRandom(),
  listingId: uuid("listing_id")
    .notNull()
    .references(() => listings.id, { onDelete: "cascade" }),
  data: bytea("data").notNull(),
  mimeType: text("mime_type").notNull(),
  sortOrder: integer("sort_order").notNull().default(0),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

// A single sellable/selectable thing under a listing — a menu dish, a salon
// service, a room type, a vehicle, an activity package, or a ticket tier.
// One flexible table serves every listing type rather than five near-
// duplicate ones, matching bookings' own one-table-for-every-type shape.
// sectionLabel groups items on the listing page (e.g. "Starters", "Main
// Courses", "Standard Package") — null renders ungrouped.
export const listingItems = pgTable("listing_items", {
  id: uuid("id").primaryKey().defaultRandom(),
  // Exactly one of listingId/eventId is set — a menu/service/room/vehicle
  // belongs to a listing, a ticket tier belongs to a standalone event.
  // Enforced in app code (parseItemFields callers), not a DB constraint.
  listingId: uuid("listing_id").references(() => listings.id, { onDelete: "cascade" }),
  eventId: uuid("event_id").references(() => events.id, { onDelete: "cascade" }),
  sectionLabel: text("section_label"),
  name: text("name").notNull(),
  description: text("description"),
  priceMinor: integer("price_minor"),
  priceUnit: text("price_unit"),
  durationText: text("duration_text"),
  capacityText: text("capacity_text"),
  sortOrder: integer("sort_order").notNull().default(0),
  active: boolean("active").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

// Same bytea-in-Postgres pattern as listingImages, one level down.
export const listingItemImages = pgTable("listing_item_images", {
  id: uuid("id").primaryKey().defaultRandom(),
  itemId: uuid("item_id")
    .notNull()
    .references(() => listingItems.id, { onDelete: "cascade" }),
  data: bytea("data").notNull(),
  mimeType: text("mime_type").notNull(),
  sortOrder: integer("sort_order").notNull().default(0),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

// Many-to-many: a listing can tag any number of the 5 campaign journeys (or
// none at all, if it's a general discovery-only place with no journey tie-in).
export const listingJourneys = pgTable(
  "listing_journeys",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    listingId: uuid("listing_id")
      .notNull()
      .references(() => listings.id, { onDelete: "cascade" }),
    journeyId: uuid("journey_id")
      .notNull()
      .references(() => journeys.id, { onDelete: "cascade" }),
  },
  (table) => [unique().on(table.listingId, table.journeyId)],
);

// A named set of listings that earns bonus XP once a traveller has a
// qualifying (confirmed/completed) booking at every listing in the set.
// Lighter-weight than journeys — no itinerary content, just a completion
// target. Admin-authored only; see trail_listings/trail_completions below.
export const trails = pgTable("trails", {
  id: uuid("id").primaryKey().defaultRandom(),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  description: text("description"),
  bonusXp: integer("bonus_xp").notNull().default(0),
  active: boolean("active").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const trailListings = pgTable(
  "trail_listings",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    trailId: uuid("trail_id")
      .notNull()
      .references(() => trails.id, { onDelete: "cascade" }),
    listingId: uuid("listing_id")
      .notNull()
      .references(() => listings.id, { onDelete: "cascade" }),
  },
  (table) => [unique().on(table.trailId, table.listingId)],
);

// One row per traveller per completed trail — written once, by the
// booking-completion cron, the moment every trail_listings member has a
// qualifying booking. The unique constraint is the idempotency backstop.
export const trailCompletions = pgTable(
  "trail_completions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    trailId: uuid("trail_id")
      .notNull()
      .references(() => trails.id, { onDelete: "cascade" }),
    travellerId: uuid("traveller_id")
      .notNull()
      .references(() => travellerProfiles.id, { onDelete: "cascade" }),
    completedAt: timestamp("completed_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [unique().on(table.trailId, table.travellerId)],
);

export const hotelDetails = pgTable("hotel_details", {
  id: uuid("id").primaryKey().defaultRandom(),
  listingId: uuid("listing_id")
    .notNull()
    .unique()
    .references(() => listings.id, { onDelete: "cascade" }),
  roomTypes: text("room_types"),
  amenities: text("amenities"),
  checkInTime: text("check_in_time"),
  checkOutTime: text("check_out_time"),
});

export const restaurantDetails = pgTable("restaurant_details", {
  id: uuid("id").primaryKey().defaultRandom(),
  listingId: uuid("listing_id")
    .notNull()
    .unique()
    .references(() => listings.id, { onDelete: "cascade" }),
  cuisine: text("cuisine"),
  priceRange: text("price_range"),
  hours: text("hours"),
  reservationsRequired: boolean("reservations_required").notNull().default(false),
  // Gates whether the booking form offers a menu pre-order step at all —
  // some restaurants want the menu (listingItems) shown as informational
  // only, not something bookable ahead of the visit.
  allowsPreorder: boolean("allows_preorder").notNull().default(false),
});

// Everything specific to a charity/community organisation's registration
// — listing_type "charity" shares the listings table's generic fields
// (title, description, photos via listingImages, location) the same way
// every other type does; this is just what's extra. org_type and
// focus_area are free text, not their own Postgres enums, same reasoning
// as events.category ("not worth a DB enum") — a short, app-validated
// closed-ish list that might still need a new value without a migration.
export const charityDetails = pgTable("charity_details", {
  id: uuid("id").primaryKey().defaultRandom(),
  listingId: uuid("listing_id")
    .notNull()
    .unique()
    .references(() => listings.id, { onDelete: "cascade" }),
  legalName: text("legal_name").notNull(),
  orgType: text("org_type").notNull(), // "ngo" | "cbo" | "social_enterprise"
  registrationNumber: text("registration_number").notNull(),
  contactPersonName: text("contact_person_name").notNull(),
  contactPersonRole: text("contact_person_role").notNull(),
  contactPersonPhone: text("contact_person_phone").notNull(),
  missionStatement: text("mission_statement").notNull(),
  focusArea: text("focus_area").notNull(), // "education" | "environment" | "health" | "youth" | "other"
  // How a donor actually sends money today (no payment gateway yet — see
  // donations below): a mobile money number or merchant code, shown
  // directly on the Donate flow. payoutMethod is a free-text label kept
  // deliberately open ("mobile_money" now, "pesapal" expected once that
  // integration lands) rather than an enum, so adding a method later is
  // an app-layer change, not a migration.
  payoutMethod: text("payout_method").notNull().default("mobile_money"),
  payoutAccountDetail: text("payout_account_detail").notNull(),
  // Charity vendor agreement acceptance — checkbox + stored timestamp and
  // version at sign-up, same reasoning as any other dated consent record
  // in this codebase (e.g. accreditationReviews below).
  agreementAcceptedAt: timestamp("agreement_accepted_at", { withTimezone: true }).notNull(),
  agreementVersion: text("agreement_version").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const experienceDetails = pgTable("experience_details", {
  id: uuid("id").primaryKey().defaultRandom(),
  listingId: uuid("listing_id")
    .notNull()
    .unique()
    .references(() => listings.id, { onDelete: "cascade" }),
  durationText: text("duration_text"),
  groupSizeText: text("group_size_text"),
  whatsIncluded: text("whats_included"),
});

export const offers = pgTable("offers", {
  id: uuid("id").primaryKey().defaultRandom(),
  listingId: uuid("listing_id")
    .notNull()
    .unique()
    .references(() => listings.id, { onDelete: "cascade" }),
  discountText: text("discount_text").notNull(),
  freebieText: text("freebie_text"),
  active: boolean("active").notNull().default(true),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

// KYC document submitted by a vendor during onboarding. A vendor can submit
// several (business registration, owner ID, tax certificate, ...); admin
// reviews each independently. Either an uploaded file (fileData + friends) or
// an external documentUrl is set — direct upload is the primary path, the
// link stays supported for anything already hosted elsewhere.
export const vendorDocuments = pgTable("vendor_documents", {
  id: uuid("id").primaryKey().defaultRandom(),
  vendorProfileId: uuid("vendor_profile_id")
    .notNull()
    .references(() => vendorProfiles.id, { onDelete: "cascade" }),
  docType: vendorDocTypeEnum("doc_type").notNull(),
  documentUrl: text("document_url"),
  fileName: text("file_name"),
  fileMimeType: text("file_mime_type"),
  fileSize: integer("file_size"),
  fileData: bytea("file_data"),
  status: documentStatusEnum("status").notNull().default("pending"),
  notes: text("notes"),
  uploadedAt: timestamp("uploaded_at", { withTimezone: true }).notNull().defaultNow(),
  reviewedByUserId: uuid("reviewed_by_user_id").references(() => users.id),
  reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
});

// Append-only audit trail of every accreditation decision — vendorProfiles's
// own accreditationStatus only holds the *current* state.
export const accreditationReviews = pgTable("accreditation_reviews", {
  id: uuid("id").primaryKey().defaultRandom(),
  vendorProfileId: uuid("vendor_profile_id")
    .notNull()
    .references(() => vendorProfiles.id, { onDelete: "cascade" }),
  reviewerUserId: uuid("reviewer_user_id")
    .notNull()
    .references(() => users.id),
  decision: accreditationStatusEnum("decision").notNull(),
  notes: text("notes"),
  decidedAt: timestamp("decided_at", { withTimezone: true }).notNull().defaultNow(),
});

// General append-only audit trail across every admin-gated mutating
// action (Stage 1.3) — accreditationReviews above stays as its own
// richer, domain-specific record for accreditation decisions
// specifically; this is the cross-cutting "who did what, when" feed that
// covers everything else too (including accreditation, for one unified
// view at /admin/action-log). `action` is a short free-text slug
// ("booking.status_set", "admin.level_changed", ...) rather than a
// pgEnum — the set of admin actions only ever grows, and an enum would
// need a migration for every new one. targetType/targetId are the same
// polymorphic-reference pattern as rewards/reports elsewhere; both null
// for an action with no single target row (e.g. a seed/backfill run).
export const adminActionLog = pgTable(
  "admin_action_log",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    actorUserId: uuid("actor_user_id")
      .notNull()
      .references(() => users.id),
    action: text("action").notNull(),
    targetType: text("target_type"),
    targetId: uuid("target_id"),
    summary: text("summary").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("admin_action_log_created_idx").on(table.createdAt),
    index("admin_action_log_actor_idx").on(table.actorUserId),
  ],
);

// Admin-managed perk independent of any single partner's own offer — either
// platform-wide (journeyId null) or scoped to travellers who hold one
// journey's stamp.
export const promoCodes = pgTable("promo_codes", {
  id: uuid("id").primaryKey().defaultRandom(),
  code: text("code").notNull().unique(),
  title: text("title").notNull(),
  discountText: text("discount_text").notNull(),
  freebieText: text("freebie_text"),
  // Exactly one of journeyId/listingId set scopes the promo to that journey
  // or that specific place; both null means platform-wide (all members).
  journeyId: uuid("journey_id").references(() => journeys.id),
  listingId: uuid("listing_id").references(() => listings.id, { onDelete: "cascade" }),
  active: boolean("active").notNull().default(true),
  // 5 days before this, the perk gets a perk_expiring feed item. Null means
  // it doesn't expire, so it never generates one.
  expiresAt: timestamp("expires_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

// A Wano event: a concert, watch party, festival, workshop, etc. Members can
// mark attendance (Going / Interested / Maybe) via eventAttendance below.
export const events = pgTable("events", {
  id: uuid("id").primaryKey().defaultRandom(),
  title: text("title").notNull(),
  description: text("description").notNull(),
  category: text("category").notNull(),
  startAt: timestamp("start_at", { withTimezone: true }).notNull(),
  endAt: timestamp("end_at", { withTimezone: true }),
  location: text("location").notNull(),
  organizerVendorProfileId: uuid("organizer_vendor_profile_id").references(
    () => vendorProfiles.id,
    { onDelete: "set null" },
  ),
  priceHint: text("price_hint"),
  capacity: integer("capacity"),
  active: boolean("active").notNull().default(true),
  // Set when this event *is* a club's recurring meetup rather than a
  // standalone event — clubs are not a parallel system, a meetup is just an
  // event with this set.
  clubId: uuid("club_id").references((): AnyPgColumn => clubs.id, { onDelete: "set null" }),
  // Set for a Wano XP match (category "match") at one of Uganda's two AFCON
  // venues — app-typed as StadiumAnchorId ("namboole" | "hoima"), same
  // reasoning as fixtures.venueId: only ever those two values, not worth a
  // DB enum. Null for every non-match event and any event elsewhere.
  venueId: text("venue_id"),
  // Shared by every occurrence of a weekly regular (quiz night, live band,
  // Sunday brunch). Each week is still its own event row, so every existing
  // query, RSVP and ticket works unchanged; the series id only lets admin
  // see and end the whole run at once. Null for one-off events.
  seriesId: uuid("series_id"),
  // For the home filters: the cheapest way in, in UGX (0 = free; null =
  // not given), and whether it happens indoors (null = not given).
  priceFromMinor: integer("price_from_minor"),
  indoors: boolean("indoors"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const bookings = pgTable(
  "bookings",
  {
  id: uuid("id").primaryKey().defaultRandom(),
  travellerId: uuid("traveller_id")
    .notNull()
    .references(() => travellerProfiles.id, { onDelete: "cascade" }),
  // Exactly one of listingId/eventId is set (enforced in app code) — a
  // reservation against a place, or a ticket purchase against a standalone
  // event. Both nullable for that reason.
  listingId: uuid("listing_id").references(() => listings.id),
  // Null when the listing wasn't booked in the context of any of the 5
  // journeys (e.g. a general nearby restaurant) — no stamp is awarded then.
  journeyId: uuid("journey_id").references(() => journeys.id),
  eventId: uuid("event_id").references(() => events.id, { onDelete: "cascade" }),
  // Optional context a traveller can attach when requesting a booking — used
  // to check eligibility for a listing's birthday perk (see birthdayPerks).
  visitDate: date("visit_date"),
  // "HH:MM", 24h — kept separate from visitDate (a plain date string) so
  // the birthday-perk month/day comparison in checkBirthdayEligibility
  // doesn't need to change.
  visitTime: text("visit_time"),
  partySize: integer("party_size"),
  // Who the reservation is under — defaults to the traveller's own name in
  // the booking form, but editable (booking on behalf of someone else, a
  // company name, etc).
  bookingName: text("booking_name"),
  notes: text("notes"),
  // A voucher the traveller chose to apply at booking time — attached here
  // so the vendor sees it coming, but this doesn't consume it: the
  // discount is only actually taken when the voucher is scanned/entered
  // and PIN-confirmed at the venue (see markRewardRedeemedAction). There's
  // no in-app payment to deduct a price from at booking time.
  appliedUserRewardId: uuid("applied_user_reward_id").references((): AnyPgColumn => userRewards.id),
  status: bookingStatusEnum("status").notNull().default("pending"),
  bookingRef: text("booking_ref").notNull().unique(),
  estimatedCommission: numeric("estimated_commission", { precision: 10, scale: 2 })
    .notNull()
    .default("0"),
  // Hotel checkout / experience end date / rental return date — visitDate
  // is the start (check-in / pickup / from-date) in all of those cases.
  endDate: date("end_date"),
  pickupLocation: text("pickup_location"),
  dropoffLocation: text("dropoff_location"),
  // partySize doubles as "adults" once a booking has children too.
  childrenCount: integer("children_count"),
  // Persisted at booking time so the confirmation/summary always matches
  // what the traveller agreed to, even if item prices change later.
  subtotalMinor: integer("subtotal_minor"),
  totalMinor: integer("total_minor"),
  // Catch-all for the long tail of one-off per-type fields that don't
  // earn their own column: seatingPreference, occasion, transferType,
  // flightNumber, meetingPoint, language, roomsCount, luggage, returnTime,
  // pickupOption.
  details: jsonb("details").$type<Record<string, string>>(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  // Set when a vendor scans/enters this booking's ticket at the door —
  // separate from status (confirmed/completed/cancelled), since a ticket
  // can be checked in well before its auto-complete date passes.
  checkedInAt: timestamp("checked_in_at", { withTimezone: true }),
  // Set only for an instant-mode booking against a real slot (see slots
  // above) — null for request-mode and every pre-existing booking.
  slotId: uuid("slot_id").references(() => slots.id, { onDelete: "set null" }),
  // status="held" only: reserveSlotHold sets this ~10 minutes out:
  // confirmBookingPayment (payment success) or expireStaleHolds (cron +
  // lazy check) resolve it one way or the other. Null once resolved.
  heldUntil: timestamp("held_until", { withTimezone: true }),
  // status="pending" (request mode) only: respondToBookingAction (vendor
  // accept/decline) or expirePendingRequests resolve it. Null once
  // resolved or for any instant-mode booking.
  requestExpiresAt: timestamp("request_expires_at", { withTimezone: true }),
  // Flutterwave transaction reference — same role as xpBookings.paymentRef.
  // Only set for instant-mode bookings that actually went through
  // checkout; null for request-mode (no in-app payment) and local-dev's
  // no-Flutterwave-configured fallback.
  paymentRef: text("payment_ref"),
  // Set when a vendor cancels a booking that was already confirmed —
  // surfaces it in the admin dashboard's support queue (see
  // vendorCancelConfirmedBookingAction). Never set for a traveller's own
  // cancellation, which needs no follow-up.
  flaggedForSupport: boolean("flagged_for_support").notNull().default(false),
  // Part B only — how much of totalMinor this booking paid for with
  // points rather than cash (see spendPointsOnBooking). Null/0 for every
  // booking today. "Cash paid" for earn-rate purposes is always
  // totalMinor minus this, never the full total.
  pointsAppliedMinor: integer("points_applied_minor"),
  },
  (table) => [
    // Traveller's own booking history/dashboard, newest first.
    index("bookings_traveller_idx").on(table.travellerId, table.createdAt),
    // Vendor/admin listing-booking views, usually filtered by status too.
    index("bookings_listing_idx").on(table.listingId, table.status),
    // Event ticket views and the capacity check in buyEventTicketsAction.
    index("bookings_event_idx").on(table.eventId, table.status),
    // recomputeSlotCapacity's per-slot capacity scan.
    index("bookings_slot_idx").on(table.slotId, table.status),
    // The held/pending expiry cron sweeps (expireStaleHolds,
    // expirePendingRequests) scan by status first, then filter on
    // heldUntil/requestExpiresAt — this index serves both.
    index("bookings_status_idx").on(table.status),
  ],
);

// A line item actually selected for one booking — a chosen room, vehicle,
// service, package tier, or (for a restaurant pre-order) one of several
// dishes with a quantity. One shape handles both single-select and
// multi-select-with-quantity types uniformly. Name/price are snapshotted
// at booking time so a later vendor edit to the source listingItem doesn't
// retroactively change a past booking's summary.
export const bookingItems = pgTable("booking_items", {
  id: uuid("id").primaryKey().defaultRandom(),
  bookingId: uuid("booking_id")
    .notNull()
    .references(() => bookings.id, { onDelete: "cascade" }),
  listingItemId: uuid("listing_item_id").references(() => listingItems.id, { onDelete: "set null" }),
  nameAtBooking: text("name_at_booking").notNull(),
  priceMinorAtBooking: integer("price_minor_at_booking"),
  quantity: integer("quantity").notNull().default(1),
});

// A booking's own message thread — the traveller who made it, the vendor
// who owns the listing, and any admin can all post here. No separate
// thread table: a booking IS the thread, one per booking, identified by
// bookingId. senderUserId points at users directly (not travellerProfiles/
// vendorProfiles) since a sender could be any of the three roles.
export const bookingMessages = pgTable("booking_messages", {
  id: uuid("id").primaryKey().defaultRandom(),
  bookingId: uuid("booking_id")
    .notNull()
    .references(() => bookings.id, { onDelete: "cascade" }),
  senderUserId: uuid("sender_user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  content: text("content").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const stamps = pgTable(
  "stamps",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    travellerId: uuid("traveller_id")
      .notNull()
      .references(() => travellerProfiles.id, { onDelete: "cascade" }),
    journeyId: uuid("journey_id")
      .notNull()
      .references(() => journeys.id),
    bookingId: uuid("booking_id")
      .notNull()
      .references(() => bookings.id, { onDelete: "cascade" }),
    earnedAt: timestamp("earned_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [unique().on(table.travellerId, table.journeyId)],
);

// Points earned from stamps/challenges/reviews/referrals are computed live
// (see getRewardsSummary in src/lib/data/rewards.ts) — never a stored
// balance. Rewards are a separate concept: discount vouchers attached to a
// specific bookable thing (a listing or an event), sourced from Fun Zone
// wins, XP draws, referral bonuses, or a manual admin campaign, redeemed
// in person via a QR code the venue scans. Polymorphic target — same
// pattern as reports.targetType/targetId — so one table covers both
// listings and events without two near-identical tables (and without the
// "rewards only join against listings" bug this replaces).
export const rewardTargetTypeEnum = pgEnum("reward_target_type", ["listing", "event"]);
// spend_perk and points were added by manual_rewards_v2.sql, after the
// original percent/fixed/freebie set. spend_perk = unlocked once the bill
// hits rewards.minBillMinor, discountValue is the percent off applied to
// that bill (restaurants/bars/eateries use this exclusively — no points at
// launch). points = redeeming the voucher grants points instead of a
// monetary discount; discountValue is the point amount granted.
export const rewardDiscountTypeEnum = pgEnum("reward_discount_type", [
  "percent",
  "fixed",
  "freebie",
  "spend_perk",
  "points",
]);
export const rewardSourceEnum = pgEnum("reward_source", [
  "funzone",
  "xp_draw",
  "referral",
  "campaign",
  "manual",
  "points_shop",
  // Wano Collabs — a completed booking at the trigger vendor unlocks this
  // reward at a partner (the reward's own targetType/targetId). See
  // collabTriggerVendorProfileId below.
  "collab",
  // One Daily Drop (see dailyDrops). Never self-claimable through the
  // generic claim path — only claimDropAction issues these.
  "drop",
]);
// draft = not yet visible/claimable. active = live. paused = temporarily
// off (manual, or automatic — see the monthly Wano-funded budget cap in
// src/lib/data/budget.ts). expired = past endsAt, or manually retired.
// `active` (below) is kept in sync with this going forward (status="active"
// <=> active=true) since funzone-actions.ts/xp-actions.ts still read the
// boolean directly — added alongside rather than replacing it.
export const rewardStatusEnum = pgEnum("reward_status", ["draft", "active", "paused", "expired"]);

export const rewards = pgTable("rewards", {
  id: uuid("id").primaryKey().defaultRandom(),
  title: text("title").notNull(),
  description: text("description"),
  targetType: rewardTargetTypeEnum("target_type").notNull(),
  targetId: uuid("target_id").notNull(),
  discountType: rewardDiscountTypeEnum("discount_type").notNull(),
  // 27 for 27%, an amount in UGX for "fixed", a point amount for "points",
  // the percent off the bill for "spend_perk", null for "freebie".
  discountValue: numeric("discount_value", { precision: 10, scale: 2 }),
  source: rewardSourceEnum("source").notNull().default("manual"),
  // wano | venue | split — an unresolved commercial decision. Left
  // nullable and unenforced everywhere; nothing should assume a value.
  fundedBy: text("funded_by"),
  defaultValidityDays: integer("default_validity_days").notNull().default(30),
  active: boolean("active").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  // Only set when source="points_shop" — the price in points a
  // traveller spends to redeem this reward (see redeemPointsRewardAction
  // in reward-actions.ts and the point_redemptions ledger table below).
  pointsCost: integer("points_cost"),
  // Only meaningful for discountType="spend_perk" — the minimum bill
  // (integer UGX, no subdivision) that unlocks the perk.
  minBillMinor: integer("min_bill_minor"),
  // 0-100, nullable. The launch default is a 50/50 split, but this is
  // stored per reward (not a global constant) so the split can change
  // later without touching past vouchers. Null = not a discount Wano
  // co-funds (e.g. a "points" reward, or a venue-only deal) — never
  // counted against the monthly Wano-funded budget.
  wanoSharePct: integer("wano_share_pct"),
  // Null = unlimited. Enforced at mint time only (see mintUserReward) —
  // once a voucher exists, redeeming it never fails because a cap filled
  // up after the fact.
  totalCap: integer("total_cap"),
  perUserCap: integer("per_user_cap").notNull().default(1),
  // Null startsAt = claimable/redeemable immediately. Null endsAt = no
  // fixed end (event-targeted rewards still expire individual vouchers at
  // the event's end via resolveExpiryFor, independent of this).
  startsAt: timestamp("starts_at", { withTimezone: true }),
  endsAt: timestamp("ends_at", { withTimezone: true }),
  status: rewardStatusEnum("status").notNull().default("active"),
  // Only set when source="collab" — the vendor whose completed booking
  // triggers this reward being minted for the traveller (the reward's own
  // targetType/targetId is the partner vendor/listing it's redeemed at).
  collabTriggerVendorProfileId: uuid("collab_trigger_vendor_profile_id").references(
    () => vendorProfiles.id,
    { onDelete: "cascade" },
  ),
});

// The Daily Drop: one vendor-funded perk per Kampala date, announced at
// 17:00 the day before for the first N people, redeemed at the venue on
// the day. The perk itself is an ordinary reward row (source "drop":
// startsAt = claims open, endsAt = redeem window end, totalCap = N,
// perUserCap = 1), so vouchers, QR scanning and redemption all reuse the
// existing rewards system. This row only adds the date and the redeem
// window, which a plain reward can't express.
export const dailyDrops = pgTable("daily_drops", {
  id: uuid("id").primaryKey().defaultRandom(),
  dropDate: date("drop_date").notNull().unique(),
  rewardId: uuid("reward_id")
    .notNull()
    .unique()
    .references(() => rewards.id, { onDelete: "cascade" }),
  claimsOpenAt: timestamp("claims_open_at", { withTimezone: true }).notNull(),
  redeemFrom: timestamp("redeem_from", { withTimezone: true }).notNull(),
  redeemUntil: timestamp("redeem_until", { withTimezone: true }).notNull(),
  createdByUserId: uuid("created_by_user_id").references(() => users.id),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

// A verified visit: a venue scanned the member's personal QR, or typed
// their 6-digit backup code. At most one per member, venue and Kampala day.
// Weekly challenges, neighbourhood stamps, streaks and the "weekly goers"
// number all count these, never anything the member taps themselves.
export const venueCheckIns = pgTable(
  "venue_check_ins",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    travellerId: uuid("traveller_id")
      .notNull()
      .references(() => travellerProfiles.id, { onDelete: "cascade" }),
    vendorProfileId: uuid("vendor_profile_id")
      .notNull()
      .references(() => vendorProfiles.id, { onDelete: "cascade" }),
    kampalaDate: date("kampala_date").notNull(),
    // Neighbourhood at the time of the visit (see src/lib/areas.ts).
    area: text("area"),
    source: text("source").notNull(), // "qr" | "code"
    checkedInAt: timestamp("checked_in_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique().on(table.travellerId, table.vendorProfileId, table.kampalaDate),
    index("venue_check_ins_traveller_idx").on(table.travellerId, table.checkedInAt),
  ],
);

// Short-lived 6-digit code shown under a member's QR, for when a scan
// fails. Valid 10 minutes; staff type it on the vendor Redeem page.
export const visitorCodes = pgTable("visitor_codes", {
  id: uuid("id").primaryKey().defaultRandom(),
  travellerId: uuid("traveller_id")
    .notNull()
    .references(() => travellerProfiles.id, { onDelete: "cascade" }),
  code: text("code").notNull().unique(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
});

// Wrong backup codes typed at a venue. Six digits are guessable, so a venue
// that types too many wrong codes is paused for a while.
export const visitorCodeFailures = pgTable(
  "visitor_code_failures",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    vendorProfileId: uuid("vendor_profile_id")
      .notNull()
      .references(() => vendorProfiles.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("visitor_code_failures_vendor_idx").on(t.vendorProfileId, t.createdAt)],
);

// This week's three Passport challenges (see src/lib/weekly-challenges.ts).
// Created on first use each week from the default templates.
export const weeklyChallenges = pgTable(
  "weekly_challenges",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    weekStart: date("week_start").notNull(),
    slot: text("slot").notNull(), // "easy" | "explore" | "theme"
    title: text("title").notNull(),
    description: text("description").notNull(),
    rule: jsonb("rule").notNull(),
    xp: integer("xp").notNull(),
  },
  (table) => [unique().on(table.weekStart, table.slot)],
);

export const weeklyChallengeCompletions = pgTable(
  "weekly_challenge_completions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    travellerId: uuid("traveller_id")
      .notNull()
      .references(() => travellerProfiles.id, { onDelete: "cascade" }),
    weeklyChallengeId: uuid("weekly_challenge_id")
      .notNull()
      .references(() => weeklyChallenges.id, { onDelete: "cascade" }),
    completedAt: timestamp("completed_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [unique().on(table.travellerId, table.weeklyChallengeId)],
);

// A partner's 30-second "tonight" line ("Live band from 8, 2-for-1
// cocktails till 9"). One per venue per Kampala day; shown on the home page
// for that day only.
export const vendorTonightUpdates = pgTable(
  "vendor_tonight_updates",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    vendorProfileId: uuid("vendor_profile_id")
      .notNull()
      .references(() => vendorProfiles.id, { onDelete: "cascade" }),
    kampalaDate: date("kampala_date").notNull(),
    text: text("text").notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique().on(t.vendorProfileId, t.kampalaDate), index("vendor_tonight_updates_date_idx").on(t.kampalaDate)],
);

// A plan: "let's go here, then". One member makes it for a place or an
// event and a time, shares the invite link, and friends answer going /
// maybe / no. A plan never holds seats; the maker can book for the group
// (see bookingGuests).
export const plans = pgTable(
  "plans",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    creatorId: uuid("creator_id")
      .notNull()
      .references(() => travellerProfiles.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    listingId: uuid("listing_id").references(() => listings.id, { onDelete: "set null" }),
    eventId: uuid("event_id").references(() => events.id, { onDelete: "set null" }),
    startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
    note: text("note"),
    inviteToken: text("invite_token").notNull().unique(),
    bookingId: uuid("booking_id").references(() => bookings.id, { onDelete: "set null" }),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("plans_creator_idx").on(t.creatorId)],
);

export const planMembers = pgTable(
  "plan_members",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    planId: uuid("plan_id")
      .notNull()
      .references(() => plans.id, { onDelete: "cascade" }),
    travellerId: uuid("traveller_id")
      .notNull()
      .references(() => travellerProfiles.id, { onDelete: "cascade" }),
    status: text("status").notNull(), // "going" | "maybe" | "no"
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique().on(t.planId, t.travellerId), index("plan_members_traveller_idx").on(t.travellerId)],
);

// Friends a group booking was made for. The booker holds the booking and
// everyone pays at the venue; guests get the same completed-booking XP and
// Journey stamp as the booker.
export const bookingGuests = pgTable(
  "booking_guests",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    bookingId: uuid("booking_id")
      .notNull()
      .references(() => bookings.id, { onDelete: "cascade" }),
    travellerId: uuid("traveller_id")
      .notNull()
      .references(() => travellerProfiles.id, { onDelete: "cascade" }),
    planId: uuid("plan_id").references(() => plans.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique().on(t.bookingId, t.travellerId), index("booking_guests_traveller_idx").on(t.travellerId)],
);

// A crew: up to 12 friends sharing one Passport view (combined XP, stamps
// and weekly challenge progress). One crew per person, enforced by the
// unique travellerId on crewMembers. Crews add no XP of their own.
export const crews = pgTable("crews", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  inviteToken: text("invite_token").notNull().unique(),
  createdById: uuid("created_by_id").references(() => travellerProfiles.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const crewMembers = pgTable(
  "crew_members",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    crewId: uuid("crew_id")
      .notNull()
      .references(() => crews.id, { onDelete: "cascade" }),
    travellerId: uuid("traveller_id")
      .notNull()
      .unique()
      .references(() => travellerProfiles.id, { onDelete: "cascade" }),
    // "owner" can rename the crew and remove members; everyone else "member".
    role: text("role").notNull().default("member"),
    joinedAt: timestamp("joined_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("crew_members_crew_idx").on(t.crewId)],
);

// A creator list: an approved creator's short list of Wano places or
// events ("5 rooftops for a Friday"). Only published lists are public;
// every list is reviewed by an admin first. Kept apart from journeys so
// lists never count towards Passport journey stamps.
export const creatorLists = pgTable(
  "creator_lists",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    authorId: uuid("author_id")
      .notNull()
      .references(() => travellerProfiles.id, { onDelete: "cascade" }),
    slug: text("slug").notNull().unique(),
    title: text("title").notNull(),
    intro: text("intro").notNull().default(""),
    area: text("area"),
    // draft -> in_review -> published | rejected (back to draft on edit)
    status: text("status").notNull().default("draft"),
    reviewNote: text("review_note"),
    submittedAt: timestamp("submitted_at", { withTimezone: true }),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("creator_lists_author_idx").on(t.authorId), index("creator_lists_status_idx").on(t.status)],
);

export const creatorListItems = pgTable(
  "creator_list_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    listId: uuid("list_id")
      .notNull()
      .references(() => creatorLists.id, { onDelete: "cascade" }),
    listingId: uuid("listing_id").references(() => listings.id, { onDelete: "cascade" }),
    eventId: uuid("event_id").references(() => events.id, { onDelete: "cascade" }),
    note: text("note"),
    position: integer("position").notNull().default(0),
  },
  (t) => [index("creator_list_items_list_idx").on(t.listId)],
);

export const userRewardStatusEnum = pgEnum("user_reward_status", [
  "claimed",
  "redeemed",
  "expired",
  "void",
]);

// A traveller's claimed voucher. targetType/targetId are denormalised from
// rewards at claim time so a target's page can query "what do I have here"
// without joining through rewards first.
export const userRewards = pgTable(
  "user_rewards",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    travellerId: uuid("traveller_id")
      .notNull()
      .references(() => travellerProfiles.id, { onDelete: "cascade" }),
    rewardId: uuid("reward_id")
      .notNull()
      .references(() => rewards.id, { onDelete: "cascade" }),
    targetType: rewardTargetTypeEnum("target_type").notNull(),
    targetId: uuid("target_id").notNull(),
    // Short, human-readable fallback for when a scan fails — manual entry
    // still requires the venue PIN (see redeemUserRewardAction).
    redemptionCode: text("redemption_code").notNull().unique(),
    status: userRewardStatusEnum("status").notNull().default("claimed"),
    claimedAt: timestamp("claimed_at", { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    redeemedAt: timestamp("redeemed_at", { withTimezone: true }),
    redeemedByVendorProfileId: uuid("redeemed_by_vendor_profile_id").references(
      () => vendorProfiles.id,
    ),
    // Set at redemption time — only meaningful when the reward's
    // discountType is "spend_perk" or "percent" (percent needs a bill to
    // compute an actual amount; "fixed"/"freebie" don't need one).
    billAmountMinor: integer("bill_amount_minor"),
    // The actual amount discounted, computed and stored at redemption time
    // (see markRewardRedeemedAction) — this, not rewards.discountValue, is
    // what the budget dashboard and weekly settlement report sum. Null
    // until redeemed, and for "points"-type vouchers (no monetary discount).
    discountAmountMinor: integer("discount_amount_minor"),
    // Required whenever an admin voids a voucher (status="void") — null
    // for every other status.
    voidReason: text("void_reason"),
    voidedByUserId: uuid("voided_by_user_id").references(() => users.id),
  },
  (table) => [
    index("user_rewards_traveller_status_idx").on(table.travellerId, table.status),
    index("user_rewards_target_idx").on(table.targetType, table.targetId, table.travellerId),
  ],
);

// Append-only points ledger (Rewards points — see the block comment above
// `rewards` for why this is deliberately a *second*, separate points
// concept from the live-computed Passport points in getRewardsSummary).
// Balance = SUM(delta) for a traveller; a correction is a new reversing
// row, never an edit or delete of a past one. sourceType/sourceId are the
// same polymorphic-reference pattern as adminActionLog's targetType/
// targetId — "referral_credit" | "reward_redemption" | "manual_adjustment".
// createdByUserId is null for a system-issued entry (referral award,
// points-type redemption) and set to the acting admin for a manual
// adjustment.
export const pointsLedger = pgTable(
  "points_ledger",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    travellerId: uuid("traveller_id")
      .notNull()
      .references(() => travellerProfiles.id, { onDelete: "cascade" }),
    delta: integer("delta").notNull(),
    reason: text("reason").notNull(),
    sourceType: text("source_type").notNull(),
    sourceId: uuid("source_id"),
    createdByUserId: uuid("created_by_user_id").references(() => users.id),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("points_ledger_traveller_created_idx").on(table.travellerId, table.createdAt)],
);

// The points-shop spend-side ledger — one row per redemption, so a
// traveller's available balance can stay live-computed (totalPoints
// earned minus SUM(pointsCost) here) just like earning already is,
// rather than needing a mutable stored balance. userRewardId is set
// right after mintUserReward runs (see redeemPointsRewardAction).
export const pointRedemptions = pgTable("point_redemptions", {
  id: uuid("id").primaryKey().defaultRandom(),
  travellerId: uuid("traveller_id")
    .notNull()
    .references(() => travellerProfiles.id, { onDelete: "cascade" }),
  rewardId: uuid("reward_id")
    .notNull()
    .references(() => rewards.id, { onDelete: "cascade" }),
  pointsCost: integer("points_cost").notNull(),
  userRewardId: uuid("user_reward_id").references(() => userRewards.id),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const priceMatchStatusEnum = pgEnum("price_match_status", ["pending", "reviewed"]);

// Part B: a traveller reports finding a cheaper direct price for a booking
// they made. Admin reviews the evidence in `details` and, if it holds up,
// credits the difference as points via the existing
// addManualPointsAdjustment — no new crediting logic needed, this table
// only tracks the report itself.
export const priceMatchReports = pgTable("price_match_reports", {
  id: uuid("id").primaryKey().defaultRandom(),
  bookingId: uuid("booking_id")
    .notNull()
    .references(() => bookings.id, { onDelete: "cascade" }),
  travellerId: uuid("traveller_id")
    .notNull()
    .references(() => travellerProfiles.id, { onDelete: "cascade" }),
  details: text("details").notNull(),
  status: priceMatchStatusEnum("status").notNull().default("pending"),
  // Set once reviewed, whether or not a credit was actually given — null
  // creditedPoints + status="reviewed" means "reviewed, declined".
  creditedPoints: integer("credited_points"),
  reviewedByUserId: uuid("reviewed_by_user_id").references(() => users.id),
  reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

// Part B: short-lived WhatsApp OTP codes for travellerProfiles.
// phoneVerifiedAt — same "admin-only, the real access control is the raw
// value itself" reasoning as emailVerificationTokens, except the value
// here is a guessable 6-digit code rather than an unguessable random
// token, so it's also short-lived (10 minutes) and single-use (usedAt).
export const phoneVerificationCodes = pgTable("phone_verification_codes", {
  id: uuid("id").primaryKey().defaultRandom(),
  travellerId: uuid("traveller_id")
    .notNull()
    .references(() => travellerProfiles.id, { onDelete: "cascade" }),
  code: text("code").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  usedAt: timestamp("used_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const referralCreditStatusEnum = pgEnum("referral_credit_status", [
  "pending",
  "awarded",
  "void",
]);

// One row per successful referral signup. Stays "pending" — visible to the
// referrer, but not counted in their live points total (see
// getReferralStats) — until the referee's first booking is confirmed,
// at which point it flips to "awarded". This is the source of truth for
// referral points; travellerProfiles.referredByTravellerId is just the
// signup-time link.
export const referralCredits = pgTable("referral_credits", {
  id: uuid("id").primaryKey().defaultRandom(),
  referrerId: uuid("referrer_id")
    .notNull()
    .references(() => travellerProfiles.id, { onDelete: "cascade" }),
  refereeId: uuid("referee_id")
    .notNull()
    .unique()
    .references(() => travellerProfiles.id, { onDelete: "cascade" }),
  points: integer("points").notNull().default(150),
  status: referralCreditStatusEnum("status").notNull().default("pending"),
  awardedAt: timestamp("awarded_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

// Fun Zone: a staff-operated, in-person win, issued to a phone number
// rather than a logged-in session. No SMS/WhatsApp gateway is integrated,
// so staff share the generated claim link directly; claiming still
// requires signing in or up (see /claim/[code]) before the voucher mints,
// which is what keeps this an acquisition loop rather than a giveaway.
export const funzoneClaimStatusEnum = pgEnum("funzone_claim_status", ["pending", "claimed", "void"]);

export const funzoneClaims = pgTable("funzone_claims", {
  id: uuid("id").primaryKey().defaultRandom(),
  phone: text("phone").notNull(),
  rewardId: uuid("reward_id")
    .notNull()
    .references(() => rewards.id, { onDelete: "cascade" }),
  claimCode: text("claim_code").notNull().unique(),
  status: funzoneClaimStatusEnum("status").notNull().default("pending"),
  travellerId: uuid("traveller_id").references(() => travellerProfiles.id, { onDelete: "set null" }),
  issuedByUserId: uuid("issued_by_user_id")
    .notNull()
    .references(() => users.id),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  claimedAt: timestamp("claimed_at", { withTimezone: true }),
});

// Wano XP: paid match-day seats. Deliberately its own table rather than
// reusing bookings (which requires a listingId) or eventAttendance (which
// has no seats/payment) — a match-day seat is neither.
export const xpBookingStatusEnum = pgEnum("xp_booking_status", [
  "pending",
  "confirmed",
  "cancelled",
  "refunded",
]);

export const xpBookings = pgTable("xp_bookings", {
  id: uuid("id").primaryKey().defaultRandom(),
  travellerId: uuid("traveller_id")
    .notNull()
    .references(() => travellerProfiles.id, { onDelete: "cascade" }),
  matchId: uuid("match_id")
    .notNull()
    .references(() => events.id, { onDelete: "cascade" }),
  seats: integer("seats").notNull().default(1),
  amountUgx: integer("amount_ugx").notNull(),
  // Flutterwave reference — unused for now (payment is stubbed; see
  // confirmXpBookingAction), kept so wiring in real payment later doesn't
  // need a schema change.
  paymentRef: text("payment_ref"),
  status: xpBookingStatusEnum("status").notNull().default("pending"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const xpDraws = pgTable("xp_draws", {
  id: uuid("id").primaryKey().defaultRandom(),
  matchId: uuid("match_id")
    .notNull()
    .unique()
    .references(() => events.id, { onDelete: "cascade" }),
  prizeTitle: text("prize_title").notNull(),
  drawnAt: timestamp("drawn_at", { withTimezone: true }),
  winnerTravellerId: uuid("winner_traveller_id").references(() => travellerProfiles.id),
});

export const challenges = pgTable("challenges", {
  id: uuid("id").primaryKey().defaultRandom(),
  key: text("key").notNull().unique(),
  title: text("title").notNull(),
  description: text("description").notNull(),
  rewardText: text("reward_text").notNull(),
  sortOrder: integer("sort_order").notNull().default(0),
});

export const challengeCompletions = pgTable(
  "challenge_completions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    travellerId: uuid("traveller_id")
      .notNull()
      .references(() => travellerProfiles.id, { onDelete: "cascade" }),
    challengeId: uuid("challenge_id")
      .notNull()
      .references(() => challenges.id, { onDelete: "cascade" }),
    status: challengeCompletionStatusEnum("status").notNull().default("pending"),
    completedAt: timestamp("completed_at", { withTimezone: true }),
  },
  (table) => [unique().on(table.travellerId, table.challengeId)],
);

// A traveller can review a listing once they've actually completed a
// booking there — one review per booking, not per traveller-listing pair,
// so re-booking the same place lets them leave a fresh review.
export const reviews = pgTable("reviews", {
  id: uuid("id").primaryKey().defaultRandom(),
  listingId: uuid("listing_id")
    .notNull()
    .references(() => listings.id, { onDelete: "cascade" }),
  travellerId: uuid("traveller_id")
    .notNull()
    .references(() => travellerProfiles.id, { onDelete: "cascade" }),
  bookingId: uuid("booking_id")
    .notNull()
    .unique()
    .references(() => bookings.id, { onDelete: "cascade" }),
  // Overall rating — kept independent of the category breakdown below so a
  // review always has a single headline score, even from before the
  // breakdown existed (those rows have null category ratings).
  rating: integer("rating").notNull(),
  safetyRating: integer("safety_rating"),
  reliabilityRating: integer("reliability_rating"),
  valueRating: integer("value_rating"),
  communicationRating: integer("communication_rating"),
  comment: text("comment"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const savedListings = pgTable(
  "saved_listings",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    travellerId: uuid("traveller_id")
      .notNull()
      .references(() => travellerProfiles.id, { onDelete: "cascade" }),
    listingId: uuid("listing_id")
      .notNull()
      .references(() => listings.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [unique().on(table.travellerId, table.listingId)],
);

// In-app notification, shown via a bell icon. Stands in for real email
// delivery until an email provider is wired up.
export const notifications = pgTable("notifications", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  message: text("message").notNull(),
  link: text("link"),
  read: boolean("read").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

// Tracks login attempts (by email) so repeated failures can be throttled.
export const loginAttempts = pgTable("login_attempts", {
  id: uuid("id").primaryKey().defaultRandom(),
  email: text("email").notNull(),
  success: boolean("success").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const passwordResetTokens = pgTable("password_reset_tokens", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  token: text("token").notNull().unique(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  usedAt: timestamp("used_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

// Who Going/Interested/Maybe on an event — the "Who's Going?" feature.
export const eventAttendance = pgTable(
  "event_attendance",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    eventId: uuid("event_id")
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    travellerId: uuid("traveller_id")
      .notNull()
      .references(() => travellerProfiles.id, { onDelete: "cascade" }),
    status: eventAttendanceStatusEnum("status").notNull(),
    visible: boolean("visible").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [unique().on(table.eventId, table.travellerId)],
);

// Interest taxonomy used for onboarding + personalization (Home/Explore).
export const interests = pgTable("interests", {
  id: uuid("id").primaryKey().defaultRandom(),
  key: text("key").notNull().unique(),
  label: text("label").notNull(),
  sortOrder: integer("sort_order").notNull().default(0),
});

export const travellerInterests = pgTable(
  "traveller_interests",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    travellerId: uuid("traveller_id")
      .notNull()
      .references(() => travellerProfiles.id, { onDelete: "cascade" }),
    interestId: uuid("interest_id")
      .notNull()
      .references(() => interests.id, { onDelete: "cascade" }),
  },
  (table) => [unique().on(table.travellerId, table.interestId)],
);

// Social graph — one row per follower→following relationship.
export const follows = pgTable(
  "follows",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    followerId: uuid("follower_id")
      .notNull()
      .references(() => travellerProfiles.id, { onDelete: "cascade" }),
    followingId: uuid("following_id")
      .notNull()
      .references(() => travellerProfiles.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [unique().on(table.followerId, table.followingId)],
);

// A social post — optionally about something (contextType/contextId, a
// polymorphic pointer resolved by type: listing/event/club/journey/perk/
// journal_post) and optionally addressed to a club instead of the public
// feed (audienceClubId). Context is "what it's about"; audience is "where
// it went" — a post can be about a club without being restricted to it, or
// restricted to a club without a topic tag at all.
export const posts = pgTable(
  "posts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    // Exactly one of travellerId/vendorProfileId is set, per authorType — a
    // vendor's own event/update posts (unlike their listings and rewards)
    // publish immediately with no approval step, so this is the one piece
    // of vendor content that goes straight from vendorProfileId to public.
    authorType: postAuthorTypeEnum("author_type").notNull().default("traveller"),
    travellerId: uuid("traveller_id").references(() => travellerProfiles.id, { onDelete: "cascade" }),
    vendorProfileId: uuid("vendor_profile_id").references(() => vendorProfiles.id, { onDelete: "cascade" }),
    content: text("content").notNull(),
    // Legacy — posts created before the real-upload composer stored an
    // externally-hosted URL here. New posts use postImages (bytea) instead.
    imageUrl: text("image_url"),
    contextType: postContextTypeEnum("context_type"),
    contextId: uuid("context_id"),
    // Null = public (the global feed). Set = visible only on that club's
    // page and in its members' feeds, never the global feed.
    audienceClubId: uuid("audience_club_id").references(() => clubs.id, { onDelete: "set null" }),
    // visible by default — createPostAction rejects profanity outright
    // rather than queuing it, so nothing sets pending_review anymore (the
    // value stays valid for old rows and the admin review UI, just unused
    // going forward). hidden = auto-hidden by report threshold; removed =
    // an admin took it down.
    status: postStatusEnum("status").notNull().default("visible"),
    // Admin-settable manual boost added on top of the real postLikes count
    // everywhere likes are shown (see getEngagementCounts) — same reasoning
    // as travellerProfiles.bonusFollowers. Zero for every real post.
    bonusLikes: integer("bonus_likes").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("posts_context_idx").on(table.contextType, table.contextId)],
);

export const postImages = pgTable("post_images", {
  id: uuid("id").primaryKey().defaultRandom(),
  postId: uuid("post_id")
    .notNull()
    .references(() => posts.id, { onDelete: "cascade" }),
  data: bytea("data").notNull(),
  mimeType: text("mime_type").notNull(),
  sortOrder: integer("sort_order").notNull().default(0),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

// 24h-expiring stories — one photo each, same bytea-in-Postgres approach as
// postImages/listingImages. expiresAt is set at creation (createdAt + 24h)
// rather than computed on read, so every query just filters
// `expiresAt > now()` instead of doing date math per row.
export const stories = pgTable(
  "stories",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    travellerId: uuid("traveller_id")
      .notNull()
      .references(() => travellerProfiles.id, { onDelete: "cascade" }),
    data: bytea("data").notNull(),
    mimeType: text("mime_type").notNull(),
    caption: text("caption"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  },
  (table) => [
    index("stories_traveller_id_expires_at_idx").on(table.travellerId, table.expiresAt),
    index("stories_expires_at_idx").on(table.expiresAt),
  ],
);

// Who has seen which story — drives the seen/unseen ring on the story
// avatar. One row per (story, viewer); re-viewing is a no-op (see
// markStoryViewedAction's onConflictDoNothing).
export const storyViews = pgTable(
  "story_views",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    storyId: uuid("story_id")
      .notNull()
      .references(() => stories.id, { onDelete: "cascade" }),
    viewerTravellerId: uuid("viewer_traveller_id")
      .notNull()
      .references(() => travellerProfiles.id, { onDelete: "cascade" }),
    viewedAt: timestamp("viewed_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [unique().on(table.storyId, table.viewerTravellerId)],
);

export const postLikes = pgTable(
  "post_likes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    postId: uuid("post_id")
      .notNull()
      .references(() => posts.id, { onDelete: "cascade" }),
    travellerId: uuid("traveller_id")
      .notNull()
      .references(() => travellerProfiles.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [unique().on(table.postId, table.travellerId)],
);

export const postComments = pgTable("post_comments", {
  id: uuid("id").primaryKey().defaultRandom(),
  postId: uuid("post_id")
    .notNull()
    .references(() => posts.id, { onDelete: "cascade" }),
  travellerId: uuid("traveller_id")
    .notNull()
    .references(() => travellerProfiles.id, { onDelete: "cascade" }),
  content: text("content").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

// Bookmarking a post — same shape as savedListings, for the Social feed's
// bookmark icon.
export const savedPosts = pgTable(
  "saved_posts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    travellerId: uuid("traveller_id")
      .notNull()
      .references(() => travellerProfiles.id, { onDelete: "cascade" }),
    postId: uuid("post_id")
      .notNull()
      .references(() => posts.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [unique().on(table.travellerId, table.postId)],
);

// A member claiming a Wano Deal (promo code) — powers "My Deals".
export const dealClaims = pgTable(
  "deal_claims",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    travellerId: uuid("traveller_id")
      .notNull()
      .references(() => travellerProfiles.id, { onDelete: "cascade" }),
    promoCodeId: uuid("promo_code_id")
      .notNull()
      .references(() => promoCodes.id, { onDelete: "cascade" }),
    claimedAt: timestamp("claimed_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [unique().on(table.travellerId, table.promoCodeId)],
);

// A venue-specific birthday perk — e.g. "10% off + a cake for a table of 2+
// on your birthday". Optionally tied to a specific recurring event (like a
// brunch series) rather than any visit. Eligibility is computed at booking
// time from the traveller's stored date of birth + the visitDate/partySize
// they entered on the booking; the venue grants it when they confirm.
export const birthdayPerks = pgTable("birthday_perks", {
  id: uuid("id").primaryKey().defaultRandom(),
  listingId: uuid("listing_id")
    .notNull()
    .references(() => listings.id, { onDelete: "cascade" }),
  eventId: uuid("event_id").references(() => events.id, { onDelete: "set null" }),
  title: text("title").notNull(),
  minPartySize: integer("min_party_size").notNull().default(1),
  discountText: text("discount_text"),
  freebieText: text("freebie_text"),
  active: boolean("active").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const usersRelations = relations(users, ({ one }) => ({
  travellerProfile: one(travellerProfiles, {
    fields: [users.id],
    references: [travellerProfiles.userId],
  }),
  vendorProfile: one(vendorProfiles, {
    fields: [users.id],
    references: [vendorProfiles.userId],
  }),
}));

export const travellerProfilesRelations = relations(travellerProfiles, ({ one, many }) => ({
  user: one(users, { fields: [travellerProfiles.userId], references: [users.id] }),
  bookings: many(bookings),
  stamps: many(stamps),
  challengeCompletions: many(challengeCompletions),
  reviews: many(reviews),
  savedListings: many(savedListings),
  savedPosts: many(savedPosts),
  referredBy: one(travellerProfiles, {
    fields: [travellerProfiles.referredByTravellerId],
    references: [travellerProfiles.id],
  }),
  interests: many(travellerInterests),
  posts: many(posts),
  eventAttendance: many(eventAttendance),
  dealClaims: many(dealClaims),
  clubMemberships: many(clubMemberships),
}));

export const eventsRelations = relations(events, ({ one, many }) => ({
  organizer: one(vendorProfiles, {
    fields: [events.organizerVendorProfileId],
    references: [vendorProfiles.id],
  }),
  attendance: many(eventAttendance),
  bookings: many(bookings),
  posts: many(posts),
  items: many(listingItems),
}));

export const eventAttendanceRelations = relations(eventAttendance, ({ one }) => ({
  event: one(events, { fields: [eventAttendance.eventId], references: [events.id] }),
  traveller: one(travellerProfiles, {
    fields: [eventAttendance.travellerId],
    references: [travellerProfiles.id],
  }),
}));

export const interestsRelations = relations(interests, ({ many }) => ({
  travellerInterests: many(travellerInterests),
  clubs: many(clubs),
}));

export const travellerInterestsRelations = relations(travellerInterests, ({ one }) => ({
  traveller: one(travellerProfiles, {
    fields: [travellerInterests.travellerId],
    references: [travellerProfiles.id],
  }),
  interest: one(interests, { fields: [travellerInterests.interestId], references: [interests.id] }),
}));

export const clubStatusEnum = pgEnum("club_status", ["pending", "approved", "rejected"]);

// Wano Clubs — a member-joinable community group, tagged to one interest
// category (so a category like "Food & Dining" can hold many distinct
// clubs, not just one). A vendor can submit a club from their dashboard
// (status starts "pending"); admin reviews it, or can create a club
// directly (status "approved" immediately). vendorProfileId is the
// optional "run by" partner — a club doesn't need to belong to any vendor.
export const clubs = pgTable("clubs", {
  id: uuid("id").primaryKey().defaultRandom(),
  slug: text("slug").notNull().unique(),
  interestId: uuid("interest_id")
    .notNull()
    .references(() => interests.id, { onDelete: "restrict" }),
  vendorProfileId: uuid("vendor_profile_id").references(() => vendorProfiles.id, {
    onDelete: "set null",
  }),
  name: text("name").notNull(),
  description: text("description").notNull(),
  // The named human running the club — required before a club can be
  // published (status "approved"). Nullable because an application
  // submitted through the "Start a club" form may not name an existing
  // Wano user yet.
  hostUserId: uuid("host_user_id").references(() => users.id, { onDelete: "set null" }),
  coverImage: text("cover_image"),
  city: text("city"),
  cadence: text("cadence"),
  whatsappInviteUrl: text("whatsapp_invite_url"),
  // Free-text contact info collected on the "Start a club" application
  // form, for when the applicant isn't (yet) a Wano host account.
  applicantContact: text("applicant_contact"),
  status: clubStatusEnum("status").notNull().default("pending"),
  createdByUserId: uuid("created_by_user_id")
    .notNull()
    .references(() => users.id),
  reviewedByUserId: uuid("reviewed_by_user_id").references(() => users.id),
  reviewNotes: text("review_notes"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

// Separate from travellerInterests (personalization signal set at
// onboarding) since joining a club is an explicit action that shouldn't
// silently change Home feed personalization.
export const clubMemberships = pgTable(
  "club_memberships",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    travellerId: uuid("traveller_id")
      .notNull()
      .references(() => travellerProfiles.id, { onDelete: "cascade" }),
    clubId: uuid("club_id")
      .notNull()
      .references(() => clubs.id, { onDelete: "cascade" }),
    joinedAt: timestamp("joined_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [unique().on(table.travellerId, table.clubId)],
);

export const clubsRelations = relations(clubs, ({ one, many }) => ({
  interest: one(interests, { fields: [clubs.interestId], references: [interests.id] }),
  vendorProfile: one(vendorProfiles, { fields: [clubs.vendorProfileId], references: [vendorProfiles.id] }),
  createdBy: one(users, { fields: [clubs.createdByUserId], references: [users.id] }),
  reviewedBy: one(users, { fields: [clubs.reviewedByUserId], references: [users.id] }),
  memberships: many(clubMemberships),
  posts: many(posts),
}));

export const clubMembershipsRelations = relations(clubMemberships, ({ one }) => ({
  traveller: one(travellerProfiles, {
    fields: [clubMemberships.travellerId],
    references: [travellerProfiles.id],
  }),
  club: one(clubs, { fields: [clubMemberships.clubId], references: [clubs.id] }),
}));

export const followsRelations = relations(follows, ({ one }) => ({
  follower: one(travellerProfiles, {
    fields: [follows.followerId],
    references: [travellerProfiles.id],
  }),
  following: one(travellerProfiles, {
    fields: [follows.followingId],
    references: [travellerProfiles.id],
  }),
}));

export const postsRelations = relations(posts, ({ one, many }) => ({
  traveller: one(travellerProfiles, { fields: [posts.travellerId], references: [travellerProfiles.id] }),
  vendor: one(vendorProfiles, { fields: [posts.vendorProfileId], references: [vendorProfiles.id] }),
  audienceClub: one(clubs, { fields: [posts.audienceClubId], references: [clubs.id] }),
  likes: many(postLikes),
  comments: many(postComments),
  saves: many(savedPosts),
}));

export const savedPostsRelations = relations(savedPosts, ({ one }) => ({
  traveller: one(travellerProfiles, { fields: [savedPosts.travellerId], references: [travellerProfiles.id] }),
  post: one(posts, { fields: [savedPosts.postId], references: [posts.id] }),
}));

export const storiesRelations = relations(stories, ({ one, many }) => ({
  traveller: one(travellerProfiles, { fields: [stories.travellerId], references: [travellerProfiles.id] }),
  views: many(storyViews),
}));

export const storyViewsRelations = relations(storyViews, ({ one }) => ({
  story: one(stories, { fields: [storyViews.storyId], references: [stories.id] }),
  viewer: one(travellerProfiles, { fields: [storyViews.viewerTravellerId], references: [travellerProfiles.id] }),
}));

// A vendor-proposed listing or reward, created or edited, waiting for admin
// review before it takes effect. entityId is null for a brand-new
// listing/reward being proposed; set for an edit to an existing one — in
// the edit case the live row keeps showing its last-approved content
// publicly until this submission is approved (approving it applies payload
// onto the live row; nothing changes if rejected). payload mirrors the
// same form-field shape the admin's own direct-edit form uses, so both
// paths can share one "apply" function.
export const vendorSubmissions = pgTable("vendor_submissions", {
  id: uuid("id").primaryKey().defaultRandom(),
  vendorProfileId: uuid("vendor_profile_id")
    .notNull()
    .references(() => vendorProfiles.id, { onDelete: "cascade" }),
  entityType: submissionEntityTypeEnum("entity_type").notNull(),
  entityId: uuid("entity_id"),
  payload: jsonb("payload").$type<Record<string, unknown>>().notNull(),
  status: submissionStatusEnum("status").notNull().default("pending"),
  reviewNotes: text("review_notes"),
  reviewedByUserId: uuid("reviewed_by_user_id").references(() => users.id),
  reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const vendorSubmissionsRelations = relations(vendorSubmissions, ({ one }) => ({
  vendor: one(vendorProfiles, { fields: [vendorSubmissions.vendorProfileId], references: [vendorProfiles.id] }),
  reviewedBy: one(users, { fields: [vendorSubmissions.reviewedByUserId], references: [users.id] }),
}));

export const postLikesRelations = relations(postLikes, ({ one }) => ({
  post: one(posts, { fields: [postLikes.postId], references: [posts.id] }),
  traveller: one(travellerProfiles, { fields: [postLikes.travellerId], references: [travellerProfiles.id] }),
}));

export const postCommentsRelations = relations(postComments, ({ one }) => ({
  post: one(posts, { fields: [postComments.postId], references: [posts.id] }),
  traveller: one(travellerProfiles, {
    fields: [postComments.travellerId],
    references: [travellerProfiles.id],
  }),
}));

export const dealClaimsRelations = relations(dealClaims, ({ one }) => ({
  traveller: one(travellerProfiles, { fields: [dealClaims.travellerId], references: [travellerProfiles.id] }),
  promoCode: one(promoCodes, { fields: [dealClaims.promoCodeId], references: [promoCodes.id] }),
}));

// Lightweight product-analytics log — deliberately just a table, not a
// third-party SDK, consistent with this app's no-external-services default.
// userId/role are nullable since some events (search, listing_viewed) can
// fire for signed-out visitors.
export const analyticsEvents = pgTable("analytics_events", {
  id: uuid("id").primaryKey().defaultRandom(),
  eventName: text("event_name").notNull(),
  userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
  role: text("role"),
  metadata: text("metadata"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const birthdayPerksRelations = relations(birthdayPerks, ({ one }) => ({
  listing: one(listings, { fields: [birthdayPerks.listingId], references: [listings.id] }),
  event: one(events, { fields: [birthdayPerks.eventId], references: [events.id] }),
}));

export const reviewsRelations = relations(reviews, ({ one }) => ({
  listing: one(listings, { fields: [reviews.listingId], references: [listings.id] }),
  traveller: one(travellerProfiles, { fields: [reviews.travellerId], references: [travellerProfiles.id] }),
  booking: one(bookings, { fields: [reviews.bookingId], references: [bookings.id] }),
}));

export const savedListingsRelations = relations(savedListings, ({ one }) => ({
  traveller: one(travellerProfiles, {
    fields: [savedListings.travellerId],
    references: [travellerProfiles.id],
  }),
  listing: one(listings, { fields: [savedListings.listingId], references: [listings.id] }),
}));

export const notificationsRelations = relations(notifications, ({ one }) => ({
  user: one(users, { fields: [notifications.userId], references: [users.id] }),
}));

export const passwordResetTokensRelations = relations(passwordResetTokens, ({ one }) => ({
  user: one(users, { fields: [passwordResetTokens.userId], references: [users.id] }),
}));

export const vendorProfilesRelations = relations(vendorProfiles, ({ one, many }) => ({
  user: one(users, { fields: [vendorProfiles.userId], references: [users.id] }),
  listings: many(listings),
  documents: many(vendorDocuments),
  accreditationReviews: many(accreditationReviews),
  clubs: many(clubs),
}));

export const journeysRelations = relations(journeys, ({ many }) => ({
  listingJourneys: many(listingJourneys),
  bookings: many(bookings),
  stamps: many(stamps),
  promoCodes: many(promoCodes),
  stops: many(journeyStops),
  saves: many(journeySaves),
  media: many(journeyMedia),
}));

export const journeyStopsRelations = relations(journeyStops, ({ one, many }) => ({
  journey: one(journeys, { fields: [journeyStops.journeyId], references: [journeys.id] }),
  listing: one(listings, { fields: [journeyStops.listingId], references: [listings.id] }),
  supplyLeads: many(supplyLeads),
}));

export const journeySavesRelations = relations(journeySaves, ({ one }) => ({
  journey: one(journeys, { fields: [journeySaves.journeyId], references: [journeys.id] }),
  traveller: one(travellerProfiles, { fields: [journeySaves.travellerId], references: [travellerProfiles.id] }),
}));

export const supplyLeadsRelations = relations(supplyLeads, ({ one }) => ({
  journeyStop: one(journeyStops, { fields: [supplyLeads.journeyStopId], references: [journeyStops.id] }),
}));

export const listingsRelations = relations(listings, ({ one, many }) => ({
  vendorProfile: one(vendorProfiles, {
    fields: [listings.vendorProfileId],
    references: [vendorProfiles.id],
  }),
  journeyTags: many(listingJourneys),
  offer: one(offers, { fields: [listings.id], references: [offers.listingId] }),
  hotelDetails: one(hotelDetails, { fields: [listings.id], references: [hotelDetails.listingId] }),
  restaurantDetails: one(restaurantDetails, {
    fields: [listings.id],
    references: [restaurantDetails.listingId],
  }),
  experienceDetails: one(experienceDetails, {
    fields: [listings.id],
    references: [experienceDetails.listingId],
  }),
  birthdayPerks: many(birthdayPerks),
  items: many(listingItems),
}));

export const listingItemsRelations = relations(listingItems, ({ one, many }) => ({
  listing: one(listings, { fields: [listingItems.listingId], references: [listings.id] }),
  event: one(events, { fields: [listingItems.eventId], references: [events.id] }),
  images: many(listingItemImages),
}));

export const listingItemImagesRelations = relations(listingItemImages, ({ one }) => ({
  item: one(listingItems, { fields: [listingItemImages.itemId], references: [listingItems.id] }),
}));

export const bookingItemsRelations = relations(bookingItems, ({ one }) => ({
  booking: one(bookings, { fields: [bookingItems.bookingId], references: [bookings.id] }),
  listingItem: one(listingItems, { fields: [bookingItems.listingItemId], references: [listingItems.id] }),
}));

export const listingJourneysRelations = relations(listingJourneys, ({ one }) => ({
  listing: one(listings, { fields: [listingJourneys.listingId], references: [listings.id] }),
  journey: one(journeys, { fields: [listingJourneys.journeyId], references: [journeys.id] }),
}));

export const hotelDetailsRelations = relations(hotelDetails, ({ one }) => ({
  listing: one(listings, { fields: [hotelDetails.listingId], references: [listings.id] }),
}));

export const restaurantDetailsRelations = relations(restaurantDetails, ({ one }) => ({
  listing: one(listings, { fields: [restaurantDetails.listingId], references: [listings.id] }),
}));

export const experienceDetailsRelations = relations(experienceDetails, ({ one }) => ({
  listing: one(listings, { fields: [experienceDetails.listingId], references: [listings.id] }),
}));

export const charityDetailsRelations = relations(charityDetails, ({ one }) => ({
  listing: one(listings, { fields: [charityDetails.listingId], references: [listings.id] }),
}));

export const offersRelations = relations(offers, ({ one }) => ({
  listing: one(listings, { fields: [offers.listingId], references: [listings.id] }),
}));

// Audit trail for every fetch of a vendor's sensitive KYC document bytes —
// who (or "anonymous" if the request had no session, which the route
// rejects before it gets here, so this is really always a real user) viewed
// which document and when. Written by the /api/vendor-documents/[id] route.
export const documentAccessLogs = pgTable("document_access_logs", {
  id: uuid("id").primaryKey().defaultRandom(),
  documentId: uuid("document_id")
    .notNull()
    .references(() => vendorDocuments.id, { onDelete: "cascade" }),
  accessedByUserId: uuid("accessed_by_user_id")
    .notNull()
    .references(() => users.id),
  accessedAt: timestamp("accessed_at", { withTimezone: true }).notNull().defaultNow(),
});

export const vendorDocumentsRelations = relations(vendorDocuments, ({ one }) => ({
  vendorProfile: one(vendorProfiles, {
    fields: [vendorDocuments.vendorProfileId],
    references: [vendorProfiles.id],
  }),
  reviewedBy: one(users, { fields: [vendorDocuments.reviewedByUserId], references: [users.id] }),
}));

export const accreditationReviewsRelations = relations(accreditationReviews, ({ one }) => ({
  vendorProfile: one(vendorProfiles, {
    fields: [accreditationReviews.vendorProfileId],
    references: [vendorProfiles.id],
  }),
  reviewer: one(users, { fields: [accreditationReviews.reviewerUserId], references: [users.id] }),
}));

export const promoCodesRelations = relations(promoCodes, ({ one }) => ({
  journey: one(journeys, { fields: [promoCodes.journeyId], references: [journeys.id] }),
  listing: one(listings, { fields: [promoCodes.listingId], references: [listings.id] }),
}));

export const bookingsRelations = relations(bookings, ({ one, many }) => ({
  traveller: one(travellerProfiles, {
    fields: [bookings.travellerId],
    references: [travellerProfiles.id],
  }),
  listing: one(listings, { fields: [bookings.listingId], references: [listings.id] }),
  journey: one(journeys, { fields: [bookings.journeyId], references: [journeys.id] }),
  event: one(events, { fields: [bookings.eventId], references: [events.id] }),
  slot: one(slots, { fields: [bookings.slotId], references: [slots.id] }),
  items: many(bookingItems),
}));

export const slotsRelations = relations(slots, ({ one }) => ({
  vendor: one(vendorProfiles, { fields: [slots.vendorId], references: [vendorProfiles.id] }),
  listing: one(listings, { fields: [slots.listingId], references: [listings.id] }),
}));

export const stampsRelations = relations(stamps, ({ one }) => ({
  traveller: one(travellerProfiles, {
    fields: [stamps.travellerId],
    references: [travellerProfiles.id],
  }),
  journey: one(journeys, { fields: [stamps.journeyId], references: [journeys.id] }),
  booking: one(bookings, { fields: [stamps.bookingId], references: [bookings.id] }),
}));

export const challengesRelations = relations(challenges, ({ many }) => ({
  completions: many(challengeCompletions),
}));

export const challengeCompletionsRelations = relations(challengeCompletions, ({ one }) => ({
  traveller: one(travellerProfiles, {
    fields: [challengeCompletions.travellerId],
    references: [travellerProfiles.id],
  }),
  challenge: one(challenges, {
    fields: [challengeCompletions.challengeId],
    references: [challenges.id],
  }),
}));

export const feedItemTypeEnum = pgEnum("feed_item_type", [
  "place_added",
  "review_posted",
  "event_upcoming",
  "event_momentum",
  "perk_added",
  "perk_expiring",
  "journal_published",
  "club_meetup",
  "user_post",
]);

// The Social feed is generated, not authored — most rows here come from a
// server action at write time (place_added, review_posted, perk_added,
// user_post) or the /api/cron/feed job for time-crossing conditions
// (event_upcoming, event_momentum, perk_expiring). dedupeKey makes both
// paths idempotent: "type:entityId" for one-shot items, "type:entityId:n"
// for the RSVP-threshold flavor of event_momentum.
//
// payload is a denormalized display snapshot (title/subtitle/image/href)
// taken at generation time — the feed renders from it directly rather than
// joining back to the source row on every read. It can go stale if the
// source is edited after the fact; that's an accepted v1 tradeoff.
export const feedItems = pgTable("feed_items", {
  id: uuid("id").primaryKey().defaultRandom(),
  type: feedItemTypeEnum("type").notNull(),
  dedupeKey: text("dedupe_key").notNull().unique(),
  payload: jsonb("payload").$type<Record<string, unknown>>().notNull(),
  // The traveller whose action generated this item, if any — used to apply
  // the "show my activity in the public feed" suppression and the
  // "authored by someone I follow" affinity boost. Null for
  // platform-generated items (place_added, event_upcoming, perk_added, ...).
  subjectTravellerId: uuid("subject_traveller_id").references(() => travellerProfiles.id, {
    onDelete: "cascade",
  }),
  listingId: uuid("listing_id").references(() => listings.id, { onDelete: "cascade" }),
  eventId: uuid("event_id").references(() => events.id, { onDelete: "cascade" }),
  clubId: uuid("club_id").references(() => clubs.id, { onDelete: "cascade" }),
  // user_post items only — a real FK (not just payload.postId) so a
  // deleted post's feed item is cleaned up automatically instead of
  // lingering as a dead row filtered out on every read forever.
  postId: uuid("post_id").references(() => posts.id, { onDelete: "cascade" }),
  // journal_published items only — same reasoning as postId above.
  journalPostId: uuid("journal_post_id").references((): AnyPgColumn => journalPosts.id, {
    onDelete: "cascade",
  }),
  // Denormalized from the vendor/event location at generation time, for the
  // "same city" affinity boost without a join.
  city: text("city"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const feedItemsRelations = relations(feedItems, ({ one }) => ({
  subjectTraveller: one(travellerProfiles, {
    fields: [feedItems.subjectTravellerId],
    references: [travellerProfiles.id],
  }),
  listing: one(listings, { fields: [feedItems.listingId], references: [listings.id] }),
  event: one(events, { fields: [feedItems.eventId], references: [events.id] }),
  club: one(clubs, { fields: [feedItems.clubId], references: [clubs.id] }),
  post: one(posts, { fields: [feedItems.postId], references: [posts.id] }),
}));

// The Journal — Wano's blog. Public and indexed; the primary organic
// acquisition channel. Authored entirely through the admin console
// (markdown body, no MDX files in the repo) so publishing never needs a
// deploy.
export const journalPosts = pgTable("journal_posts", {
  id: uuid("id").primaryKey().defaultRandom(),
  title: text("title").notNull(),
  slug: text("slug").notNull().unique(),
  excerpt: text("excerpt").notNull(),
  body: text("body").notNull(),
  coverImage: text("cover_image"),
  authorUserId: uuid("author_user_id")
    .notNull()
    .references(() => users.id),
  category: text("category").notNull(),
  tags: text("tags").array().notNull().default([]),
  status: journalStatusEnum("status").notNull().default("draft"),
  publishedAt: timestamp("published_at", { withTimezone: true }),
  seoTitle: text("seo_title"),
  seoDescription: text("seo_description"),
  ogImage: text("og_image"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

// Newsletter capture — double opt-in. A signup is unconfirmed until the
// confirm link (sent via sendEmail, currently a console-logging stub — see
// src/lib/email.ts) is clicked.
export const subscribers = pgTable("subscribers", {
  id: uuid("id").primaryKey().defaultRandom(),
  email: text("email").notNull().unique(),
  name: text("name"),
  source: text("source").notNull(),
  confirmed: boolean("confirmed").notNull().default(false),
  confirmToken: text("confirm_token").notNull().unique(),
  unsubscribeToken: text("unsubscribe_token").notNull().unique(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  confirmedAt: timestamp("confirmed_at", { withTimezone: true }),
  unsubscribedAt: timestamp("unsubscribed_at", { withTimezone: true }),
});

// target_id is polymorphic (a post/comment/user/review id depending on
// target_type) so it's deliberately not a foreign key — the same pattern
// moderation_actions below uses.
export const reports = pgTable("reports", {
  id: uuid("id").primaryKey().defaultRandom(),
  reporterId: uuid("reporter_id")
    .notNull()
    .references(() => travellerProfiles.id, { onDelete: "cascade" }),
  targetType: reportTargetTypeEnum("target_type").notNull(),
  targetId: uuid("target_id").notNull(),
  reason: reportReasonEnum("reason").notNull(),
  note: text("note"),
  status: reportStatusEnum("status").notNull().default("open"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  resolvedByUserId: uuid("resolved_by_user_id").references(() => users.id),
  resolvedAt: timestamp("resolved_at", { withTimezone: true }),
});

export const blocks = pgTable(
  "blocks",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    blockerId: uuid("blocker_id")
      .notNull()
      .references(() => travellerProfiles.id, { onDelete: "cascade" }),
    blockedId: uuid("blocked_id")
      .notNull()
      .references(() => travellerProfiles.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [unique().on(table.blockerId, table.blockedId)],
);

// A private 1:1 thread between two travellers. travellerOneId is always
// whichever of the pair's UUIDs sorts first (enforced by the app, not the
// db) — that canonical ordering lets the unique index dedupe a
// conversation regardless of who messaged first, with no separate
// participants table.
export const conversations = pgTable(
  "conversations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    travellerOneId: uuid("traveller_one_id")
      .notNull()
      .references(() => travellerProfiles.id, { onDelete: "cascade" }),
    travellerTwoId: uuid("traveller_two_id")
      .notNull()
      .references(() => travellerProfiles.id, { onDelete: "cascade" }),
    lastMessageAt: timestamp("last_message_at", { withTimezone: true }).notNull().defaultNow(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [unique().on(table.travellerOneId, table.travellerTwoId)],
);

export const messages = pgTable("messages", {
  id: uuid("id").primaryKey().defaultRandom(),
  conversationId: uuid("conversation_id")
    .notNull()
    .references(() => conversations.id, { onDelete: "cascade" }),
  senderTravellerId: uuid("sender_traveller_id")
    .notNull()
    .references(() => travellerProfiles.id, { onDelete: "cascade" }),
  content: text("content").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

// AFCON 2027 season skin — one row per tournament fixture. CAF hasn't made
// the draw yet, so this stays empty in practice for now; the app falls back
// to clearly-labelled placeholder fixtures (see src/lib/data/fixtures.ts)
// until real rows land here, at which point no component changes.
// venueId is app-typed as StadiumAnchorId ("namboole" | "hoima") rather than
// a DB enum — only fixtures at Uganda's own two venues are ever relevant
// here, so there's nothing to gain from a stricter column type.
export const fixtures = pgTable("fixtures", {
  id: uuid("id").primaryKey().defaultRandom(),
  home: text("home").notNull(),
  away: text("away").notNull(),
  kickoff: timestamp("kickoff", { withTimezone: true }).notNull(),
  venueId: text("venue_id").notNull(),
  venue: text("venue").notNull(),
  stage: text("stage").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

// Append-only audit log of every moderation decision.
export const moderationActions = pgTable("moderation_actions", {
  id: uuid("id").primaryKey().defaultRandom(),
  reportId: uuid("report_id").references(() => reports.id, { onDelete: "set null" }),
  targetType: reportTargetTypeEnum("target_type").notNull(),
  targetId: uuid("target_id").notNull(),
  action: moderationActionEnum("action").notNull(),
  reason: text("reason"),
  performedByUserId: uuid("performed_by_user_id")
    .notNull()
    .references(() => users.id),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});
