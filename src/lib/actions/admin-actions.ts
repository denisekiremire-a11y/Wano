"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/db";
import {
  accreditationReviews,
  bookingGuests,
  bookings,
  listingImages,
  listings,
  stamps,
  travellerProfiles,
  users,
  vendorDocuments,
  vendorProfiles,
} from "@/db/schema";
import { ADMIN_MIN_LEVEL } from "@/lib/admin-permissions";
import { logAdminAction } from "@/lib/admin-action-log";
import { requireAdminLevel } from "@/lib/auth";
import { withRlsContext } from "@/lib/db-context";
import { generatePlaceAddedItemsForVendor } from "@/lib/feed-generators";
import { applyListingContent, applyVendorSocialLinks, listingContentSchema } from "@/lib/actions/listing-shared";
import { notifyTravellerOfBookingStatus } from "@/lib/booking-notifications";
import { awardReferralCreditOnFirstBooking } from "@/lib/data/traveller";
import { stampBookingGuests } from "@/lib/data/plans";
import { awardPoints } from "@/lib/data/points";
import { BOOKING_COMPLETION_XP, STAMP_XP } from "@/lib/rewards-config";
import { notifyUser } from "@/lib/notify";
import type { ActionState } from "@/lib/validation";

const MAX_LISTING_IMAGE_BYTES = 8 * 1024 * 1024;
const ALLOWED_LISTING_IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

export async function setAccreditationStatusAction(
  vendorProfileId: string,
  status: "trusted" | "rejected" | "pending",
  notes?: string,
) {
  const session = await requireAdminLevel(ADMIN_MIN_LEVEL["/admin/vendors"]);

  await db
    .update(vendorProfiles)
    .set({ accreditationStatus: status })
    .where(eq(vendorProfiles.id, vendorProfileId));

  await db.insert(accreditationReviews).values({
    vendorProfileId,
    reviewerUserId: session.userId,
    decision: status,
    notes: notes || null,
  });
  await logAdminAction(session.userId, "vendor.accreditation_set", `Set accreditation to "${status}"`, {
    type: "vendor_profile",
    id: vendorProfileId,
  });

  // Listings created before this vendor was trusted never got a
  // place_added feed item (the generator no-ops until accreditation
  // clears) — backfill them now that it has.
  if (status === "trusted") await generatePlaceAddedItemsForVendor(vendorProfileId);

  if (status === "trusted" || status === "rejected") {
    const [vendorRow] = await db
      .select({ businessName: vendorProfiles.businessName, email: users.email })
      .from(vendorProfiles)
      .innerJoin(users, eq(users.id, vendorProfiles.userId))
      .where(eq(vendorProfiles.id, vendorProfileId))
      .limit(1);
    if (vendorRow) {
      const message =
        status === "trusted"
          ? "You're Wano-verified — your listing is now live for travellers to find and book."
          : "Your accreditation was not approved this time.";
      await notifyUser(vendorRow.email, status === "trusted" ? "You're verified on Wano" : "Accreditation update", [
        `<strong>${vendorRow.businessName}</strong>: ${message}`,
        ...(notes ? [`Notes: ${notes}`] : []),
      ]);
    }
  }

  revalidatePath("/admin");
  revalidatePath("/admin/vendors");
  revalidatePath(`/admin/vendors/${vendorProfileId}`);
  revalidatePath("/journeys");
}

/** Admin-only "Best Price on Wano" toggle — never vendor-settable. Shows
 * a badge on this vendor's listings and nudges them ahead in
 * searchListings/getTrendingListings' ordering. */
export async function setBestPriceOnWanoAction(vendorProfileId: string, value: boolean) {
  const session = await requireAdminLevel(ADMIN_MIN_LEVEL["/admin/vendors"]);

  await db.update(vendorProfiles).set({ bestPriceOnWano: value }).where(eq(vendorProfiles.id, vendorProfileId));
  await logAdminAction(
    session.userId,
    "vendor.best_price_set",
    `Set Best Price on Wano to ${value ? "on" : "off"}`,
    { type: "vendor_profile", id: vendorProfileId },
  );

  revalidatePath("/admin/vendors");
  revalidatePath(`/admin/vendors/${vendorProfileId}`);
  revalidatePath("/explore");
  revalidatePath("/discover");
}

export async function reviewVendorDocumentAction(
  documentId: string,
  status: "approved" | "rejected",
) {
  const session = await requireAdminLevel(ADMIN_MIN_LEVEL["/admin/vendors"]);

  await withRlsContext({ userId: session.userId, role: "admin" }, async (tx) => {
    await tx
      .update(vendorDocuments)
      .set({ status, reviewedByUserId: session.userId, reviewedAt: new Date() })
      .where(eq(vendorDocuments.id, documentId));
  });
  await logAdminAction(session.userId, "vendor.document_reviewed", `Marked KYC document "${status}"`, {
    type: "vendor_document",
    id: documentId,
  });

  revalidatePath("/admin/vendors");
}

const adminListingSchema = listingContentSchema.extend({
  vendorProfileId: z.string().uuid(),
  listingId: z.string().uuid().optional().or(z.literal("")),
  isPublished: z.boolean(),
});

export async function upsertVendorListingAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const session = await requireAdminLevel(ADMIN_MIN_LEVEL["/admin/vendors"]);

  const parsed = adminListingSchema.safeParse({
    vendorProfileId: formData.get("vendorProfileId"),
    listingId: formData.get("listingId") ?? "",
    type: formData.get("type"),
    title: formData.get("title"),
    description: formData.get("description"),
    priceLabel: formData.get("priceLabel") ?? "",
    priceMinor: formData.get("priceMinor"),
    currency: formData.get("currency") ?? "",
    priceUnit: formData.get("priceUnit") ?? "",
    isPublished: formData.get("isPublished") === "on",
    externalBookingUrl: formData.get("externalBookingUrl") ?? "",
    latitude: formData.get("latitude") ?? "",
    longitude: formData.get("longitude") ?? "",
    journeyIds: formData.getAll("journeyIds"),
    discountText: formData.get("discountText") ?? "",
    freebieText: formData.get("freebieText") ?? "",
    hotelRoomTypes: formData.get("hotelRoomTypes") ?? "",
    hotelAmenities: formData.get("hotelAmenities") ?? "",
    hotelCheckIn: formData.get("hotelCheckIn") ?? "",
    hotelCheckOut: formData.get("hotelCheckOut") ?? "",
    restaurantCuisine: formData.get("restaurantCuisine") ?? "",
    restaurantPriceRange: formData.get("restaurantPriceRange") ?? "",
    restaurantHours: formData.get("restaurantHours") ?? "",
    restaurantAllowsPreorder: formData.get("restaurantAllowsPreorder") === "on",
    experienceDuration: formData.get("experienceDuration") ?? "",
    experienceGroupSize: formData.get("experienceGroupSize") ?? "",
    experienceIncluded: formData.get("experienceIncluded") ?? "",
    instagramUrl: formData.get("instagramUrl") ?? "",
    facebookUrl: formData.get("facebookUrl") ?? "",
    tiktokUrl: formData.get("tiktokUrl") ?? "",
    websiteUrl: formData.get("websiteUrl") ?? "",
    charityLegalName: formData.get("charityLegalName") ?? "",
    charityOrgType: formData.get("charityOrgType") ?? "",
    charityRegistrationNumber: formData.get("charityRegistrationNumber") ?? "",
    charityContactName: formData.get("charityContactName") ?? "",
    charityContactRole: formData.get("charityContactRole") ?? "",
    charityContactPhone: formData.get("charityContactPhone") ?? "",
    charityMissionStatement: formData.get("charityMissionStatement") ?? "",
    charityFocusArea: formData.get("charityFocusArea") ?? "",
    charityPayoutAccountDetail: formData.get("charityPayoutAccountDetail") ?? "",
    charityAgreementAccepted: formData.get("charityAgreementAccepted") === "on",
  });

  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Please check the listing fields." };
  }
  const d = parsed.data;

  const images = formData.getAll("images").filter((f): f is File => f instanceof File && f.size > 0);
  for (const file of images) {
    if (file.size > MAX_LISTING_IMAGE_BYTES) return { error: "Each photo must be under 8MB." };
    if (!ALLOWED_LISTING_IMAGE_TYPES.has(file.type)) return { error: "Photos must be JPG, PNG, or WebP." };
  }

  const listingId = await withRlsContext({ userId: session.userId, role: "admin" }, async (tx) => {
    await applyVendorSocialLinks(tx, d.vendorProfileId, d);
    const id = await applyListingContent(tx, d.listingId || null, d.vendorProfileId, d);
    await tx.update(listings).set({ isPublished: d.isPublished }).where(eq(listings.id, id));
    return id;
  });

  if (images.length > 0) {
    const existing = await db
      .select({ id: listingImages.id })
      .from(listingImages)
      .where(eq(listingImages.listingId, listingId));
    for (let i = 0; i < images.length; i++) {
      const buffer = Buffer.from(await images[i].arrayBuffer());
      await db.insert(listingImages).values({
        listingId,
        data: buffer,
        mimeType: images[i].type,
        sortOrder: existing.length + i,
      });
    }
  }

  await logAdminAction(session.userId, "vendor.listing_upserted", `${d.listingId ? "Edited" : "Created"} listing "${d.title}"`, {
    type: "listing",
    id: listingId,
  });

  revalidatePath("/admin/vendors");
  revalidatePath(`/admin/vendors/${d.vendorProfileId}`);
  revalidatePath("/journeys");
  revalidatePath("/explore");
  revalidatePath(`/explore/${listingId}`);
  revalidatePath("/");
  revalidatePath("/partners");

  return {};
}

export async function deleteListingImageAction(imageId: string, vendorProfileId: string) {
  const session = await requireAdminLevel(ADMIN_MIN_LEVEL["/admin/vendors"]);
  await db.delete(listingImages).where(eq(listingImages.id, imageId));
  await logAdminAction(session.userId, "vendor.listing_image_deleted", "Deleted a listing photo", {
    type: "listing_image",
    id: imageId,
  });

  revalidatePath(`/admin/vendors/${vendorProfileId}`);
  revalidatePath("/explore");
  revalidatePath("/journeys");
  revalidatePath("/");
  revalidatePath("/partners");
}

export async function adminSetBookingStatusAction(
  bookingId: string,
  status: "pending" | "confirmed" | "completed" | "cancelled",
) {
  const session = await requireAdminLevel(ADMIN_MIN_LEVEL["/admin/bookings"]);

  const booking = await withRlsContext({ userId: session.userId, role: "admin" }, async (tx) => {
    const [row] = await tx.select().from(bookings).where(eq(bookings.id, bookingId)).limit(1);
    if (!row) throw new Error("Booking not found.");

    await tx.update(bookings).set({ status }).where(eq(bookings.id, bookingId));

    if (status === "confirmed" && row.journeyId) {
      const [existingStamp] = await tx
        .select()
        .from(stamps)
        .where(and(eq(stamps.travellerId, row.travellerId), eq(stamps.journeyId, row.journeyId)))
        .limit(1);

      if (!existingStamp) {
        const [stamp] = await tx
          .insert(stamps)
          .values({
            travellerId: row.travellerId,
            journeyId: row.journeyId,
            bookingId: row.id,
          })
          .returning({ id: stamps.id });
        await awardPoints(
          { travellerId: row.travellerId, delta: STAMP_XP, sourceType: "stamp", sourceId: stamp.id, reason: "Passport stamp" },
          tx,
        );
      }
      await stampBookingGuests(tx, row);
    }

    // Booking-completion XP, for both the booker and any group-booking
    // guests — guarded on the previous status so re-saving "completed"
    // (the dropdown defaulting to its current value) never double-awards.
    if (status === "completed" && row.status !== "completed") {
      await awardPoints(
        { travellerId: row.travellerId, delta: BOOKING_COMPLETION_XP, sourceType: "booking_completion_xp", sourceId: row.id, reason: "Booking completed" },
        tx,
      );
      const guests = await tx.select({ travellerId: bookingGuests.travellerId }).from(bookingGuests).where(eq(bookingGuests.bookingId, row.id));
      for (const guest of guests) {
        await awardPoints(
          { travellerId: guest.travellerId, delta: BOOKING_COMPLETION_XP, sourceType: "group_outing", sourceId: row.id, reason: "Group outing completed" },
          tx,
        );
      }
    }

    return row;
  });

  await logAdminAction(session.userId, "booking.status_set", `Set booking status to "${status}"`, {
    type: "booking",
    id: bookingId,
  });

  if (status === "confirmed") {
    await awardReferralCreditOnFirstBooking(booking.travellerId);
  }

  if (status !== booking.status) await notifyTravellerOfBookingStatus(bookingId, status);

  revalidatePath("/admin/bookings");
  revalidatePath("/admin");
  revalidatePath("/dashboard");
  revalidatePath("/dashboard/passport");
  revalidatePath("/dashboard/discounts");
  revalidatePath("/dashboard/bookings");
  revalidatePath("/vendor/dashboard/bookings");
  revalidatePath("/vendor/dashboard/referrals");
}

/** Admin renaming a traveller — keeps travellerProfiles.displayName (shown
 * on profile/social/feed) and users.name (shown in admin lists and emails)
 * in sync, since nothing else updates both together. */
export async function updateTravellerNameAction(travellerId: string, name: string) {
  const session = await requireAdminLevel(ADMIN_MIN_LEVEL["travellers:write"]);
  const trimmed = name.trim();
  if (!trimmed) throw new Error("Name can't be empty.");

  await withRlsContext({ userId: session.userId, role: "admin" }, async (tx) => {
    const [traveller] = await tx.select().from(travellerProfiles).where(eq(travellerProfiles.id, travellerId)).limit(1);
    if (!traveller) throw new Error("Traveller not found.");

    await Promise.all([
      tx.update(travellerProfiles).set({ displayName: trimmed }).where(eq(travellerProfiles.id, travellerId)),
      tx.update(users).set({ name: trimmed }).where(eq(users.id, traveller.userId)),
    ]);
  });
  await logAdminAction(session.userId, "traveller.renamed", `Renamed a traveller to "${trimmed}"`, {
    type: "traveller_profile",
    id: travellerId,
  });

  revalidatePath("/admin/travellers");
  revalidatePath("/social");
}
