import Link from "next/link";
import { getSession } from "@/lib/session";
import { getTravellerBookings, getTravellerProfileByUserId } from "@/lib/data/traveller";
import { getReviewableBookings } from "@/lib/data/reviews";
import { BookingsTab } from "@/components/traveller-bookings-list";

// The Bookings tab (focus mode): every booking with its status, a link to
// its page (QR code, chat with the venue, cancel), and a review form once
// it's completed. Same list that used to sit under Rewards > Bookings.
export default async function BookingsPage() {
  const session = await getSession();

  if (!session || session.role !== "traveller") {
    return (
      <main className="font-editorial-body bg-paper mx-auto flex max-w-4xl flex-col items-center justify-center px-4 py-16 text-center md:px-6">
        <Link
          href="/signup"
          className="flex w-full max-w-md flex-col items-center gap-3 border border-dashed border-ink/20 bg-white p-8 transition-colors hover:bg-ink/5"
        >
          <p className="eyebrow text-ember">Wano Bookings</p>
          <p className="font-serif-editorial text-2xl text-ink">Join free to book</p>
          <p className="text-sm text-ink/60">
            Book stays, tours, spas, transport and events, pay at the venue, and earn Wano Points every
            time.
          </p>
        </Link>
      </main>
    );
  }

  const travellerProfile = await getTravellerProfileByUserId(session.userId);
  if (!travellerProfile) return null;

  const [bookingRows, reviewableRows] = await Promise.all([
    getTravellerBookings(travellerProfile.id),
    getReviewableBookings(travellerProfile.id),
  ]);
  const reviewableBookingIds = new Set(reviewableRows.map((r) => r.booking.id));

  return (
    <main className="font-editorial-body bg-paper mx-auto max-w-4xl px-4 py-8 md:px-6">
      <h1 className="sr-only">Bookings</h1>
      <BookingsTab bookingRows={bookingRows} reviewableBookingIds={reviewableBookingIds} />
    </main>
  );
}
