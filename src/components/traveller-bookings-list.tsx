import Link from "next/link";
import type { getTravellerBookings } from "@/lib/data/traveller";
import { ReviewForm } from "@/components/review-form";

export function BookingsTab({
  bookingRows,
  reviewableBookingIds,
}: {
  bookingRows: Awaited<ReturnType<typeof getTravellerBookings>>;
  reviewableBookingIds: Set<string>;
}) {
  const upcoming = bookingRows.filter(
    (b) => b.booking.status === "pending" || b.booking.status === "confirmed",
  );
  const completed = bookingRows.filter((b) => b.booking.status === "completed");
  const cancelled = bookingRows.filter((b) => b.booking.status === "cancelled");

  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-serif-editorial text-2xl text-ink">Your bookings</h2>
        <p className="mt-1 text-sm text-ink/60">
          Each booking is a direct contract between you and the Wano-verified business.
        </p>
      </div>

      {bookingRows.length === 0 ? (
        <div className="border border-ink/10 bg-white p-6 text-center">
          <p className="text-sm text-ink/60">You haven&apos;t made a booking yet.</p>
          <Link
            href="/explore"
            className="mt-3 inline-flex rounded-full bg-ink px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-ink/85"
          >
            Explore places
          </Link>
        </div>
      ) : (
        <div className="space-y-8">
          <BookingGroup title="Upcoming" rows={upcoming} reviewableBookingIds={reviewableBookingIds} />
          <BookingGroup title="Completed" rows={completed} reviewableBookingIds={reviewableBookingIds} />
          <BookingGroup title="Cancelled" rows={cancelled} reviewableBookingIds={reviewableBookingIds} />
        </div>
      )}
    </div>
  );
}

function BookingGroup({
  title,
  rows,
  reviewableBookingIds,
}: {
  title: string;
  rows: Awaited<ReturnType<typeof getTravellerBookings>>;
  reviewableBookingIds: Set<string>;
}) {
  if (rows.length === 0) return null;
  return (
    <section>
      <h3 className="font-serif-editorial text-lg text-ink">{title}</h3>
      <div className="mt-3 border-t border-ink/10">
        {[...rows].reverse().map(({ booking, listing, event, journey }) => (
          <div key={booking.id} id={`booking-${booking.id}`} className="scroll-mt-20 border-b border-ink/10 py-4">
            <div className="flex items-center justify-between gap-4">
              <div>
                <p className="font-medium text-ink">{listing?.title ?? event?.title}</p>
                <p className="text-sm text-ink/60">
                  {journey ? `${journey.name} · ` : ""}
                  <Link href={`/bookings/${booking.bookingRef}`} className="hover:text-ember hover:underline">
                    ref {booking.bookingRef}
                  </Link>
                </p>
                {(booking.visitDate || booking.partySize) && (
                  <p className="text-xs text-ink/50">
                    {booking.visitDate ? `${booking.visitDate}${booking.visitTime ? ` at ${booking.visitTime}` : ""}` : ""}
                    {booking.visitDate && booking.partySize ? " · " : ""}
                    {booking.partySize ? `Party of ${booking.partySize}` : ""}
                  </p>
                )}
              </div>
              <span className="eyebrow flex-none capitalize text-ink/40">{booking.status}</span>
            </div>
            {listing && reviewableBookingIds.has(booking.id) && (
              <ReviewForm bookingId={booking.id} listingTitle={listing.title} />
            )}
          </div>
        ))}
      </div>
    </section>
  );
}
