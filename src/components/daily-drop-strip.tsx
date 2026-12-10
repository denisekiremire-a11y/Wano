import Link from "next/link";
import type { DropView, XpDropView } from "@/lib/data/drops";
import { formatKampalaTime } from "@/lib/kampala-time";

/** The Daily Drop, above the "today" cards: today's (to use tonight) and
 * tomorrow's once announced at 5 pm (to claim now). Hidden when neither. */
export function DailyDropStrip({
  today,
  tomorrow,
  xpToday,
  xpTomorrow,
}: {
  today: DropView | null;
  tomorrow: DropView | null;
  xpToday: XpDropView | null;
  xpTomorrow: XpDropView | null;
}) {
  const items = [
    today && { drop: today, label: `Today's Drop · until ${formatKampalaTime(today.redeemUntil)}` },
    tomorrow && { drop: tomorrow, label: "Tomorrow's Drop · claim now" },
  ].filter((x): x is { drop: DropView; label: string } => Boolean(x));
  const xpItems = [
    xpToday && { drop: xpToday, label: "Today's Points Drop" },
    xpTomorrow && { drop: xpTomorrow, label: "Tomorrow's Points Drop" },
  ].filter((x): x is { drop: XpDropView; label: string } => Boolean(x));
  if (items.length === 0 && xpItems.length === 0) return null;

  return (
    <div className="mt-8 grid gap-4 sm:grid-cols-2">
      {xpItems.map(({ drop, label }) => (
        <Link
          key={drop.date}
          href="/drops"
          className="group border-2 border-ember bg-white p-6 transition-colors duration-200 hover:bg-ember/5"
        >
          <p className="eyebrow text-ember">{label}</p>
          <h3 className="font-serif-editorial mt-3 text-xl text-ink">
            +{drop.xp} points for a visit in {drop.area}
          </h3>
          <p className="mt-2 text-sm text-ink/55">Any Wano partner there · show your QR</p>
        </Link>
      ))}
      {items.map(({ drop, label }) => {
        const left = Math.max(0, drop.cap - drop.claimed);
        return (
          <Link
            key={drop.dropId}
            href="/drops"
            className="group border-2 border-ember bg-white p-6 transition-colors duration-200 hover:bg-ember/5"
          >
            <p className="eyebrow text-ember">{label}</p>
            <h3 className="font-serif-editorial mt-3 text-xl text-ink">{drop.title}</h3>
            <p className="mt-2 text-sm text-ink/55">{drop.vendorName}</p>
            <p className="font-mono-data mt-3 text-[11px] uppercase tracking-wide text-ink/50">
              {left > 0 ? `${left} of ${drop.cap} left` : "All gone"}
            </p>
          </Link>
        );
      })}
    </div>
  );
}

