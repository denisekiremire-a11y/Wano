"use server";

import { and, eq, gte } from "drizzle-orm";
import { redirect } from "next/navigation";
import { db } from "@/db";
import {
  challengeCompletions,
  challenges,
  loginAttempts,
  follows,
  referralCredits,
  travellerProfiles,
  users,
  vendorProfiles,
} from "@/db/schema";
import { hashPassword, verifyPassword } from "@/lib/auth";
import { logEvent } from "@/lib/analytics";
import { finalizeFunzoneClaim } from "@/lib/actions/funzone-actions";
import { sendVerificationEmail } from "@/lib/actions/email-verification-actions";
import { withRlsContext } from "@/lib/db-context";
import { awardPoints } from "@/lib/data/points";
import { CHALLENGE_XP } from "@/lib/rewards-config";
import { notifyAdmin } from "@/lib/notify";
import { generateReferralCode } from "@/lib/referral";
import { clearSessionCookie, createSessionCookie } from "@/lib/session";
import { uniqueUsername } from "@/lib/username";
import { loginSchema, signupSchema, type ActionState } from "@/lib/validation";
import { FOCUS_MODE } from "@/lib/feature-flags";

const MAX_FAILED_ATTEMPTS = 5;
const ATTEMPT_WINDOW_MINUTES = 15;
const APP_URL = process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000";
// Not a real account's hash — just a validly-formatted bcrypt hash to
// compare against when the email doesn't match any user, so a login
// attempt against a nonexistent email takes about as long as one against
// a real email with the wrong password. Skipping the compare entirely
// would still leave email enumeration open via response timing, even
// after unifying the two cases' error message below.
const DUMMY_PASSWORD_HASH = "$2b$10$CwTycUXWue0Thq9StjUM0uJ8Z7cXu1v5P8kKfxVOwRE5IWq8v1X3C";

async function recordLoginAttempt(email: string, success: boolean) {
  await db.insert(loginAttempts).values({ email: email.toLowerCase(), success });
}

async function isRateLimited(email: string) {
  const since = new Date(Date.now() - ATTEMPT_WINDOW_MINUTES * 60 * 1000);
  const recentFailures = await db
    .select()
    .from(loginAttempts)
    .where(
      and(
        eq(loginAttempts.email, email.toLowerCase()),
        eq(loginAttempts.success, false),
        gte(loginAttempts.createdAt, since),
      ),
    );
  return recentFailures.length >= MAX_FAILED_ATTEMPTS;
}

async function uniqueReferralCode() {
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = generateReferralCode();
    const [existing] = await db
      .select({ id: travellerProfiles.id })
      .from(travellerProfiles)
      .where(eq(travellerProfiles.referralCode, code))
      .limit(1);
    if (!existing) return code;
  }
  throw new Error("Could not generate a unique referral code.");
}

export async function loginAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const parsed = loginSchema.safeParse({
    email: formData.get("email"),
    password: formData.get("password"),
  });
  if (!parsed.success) return { error: "Enter a valid email and password." };

  if (await isRateLimited(parsed.data.email)) {
    return { error: "Too many failed attempts. Try again in 15 minutes." };
  }

  const [user] = await db.select().from(users).where(eq(users.email, parsed.data.email)).limit(1);
  // Same generic message whichever one is wrong, and the bcrypt compare
  // always runs (against a dummy hash when there's no matching user) —
  // distinct messages or a fast-path skip here would let this form be
  // used to enumerate which emails are registered, by response text or
  // by response timing respectively.
  const valid = await verifyPassword(parsed.data.password, user?.passwordHash ?? DUMMY_PASSWORD_HASH);
  await recordLoginAttempt(parsed.data.email, Boolean(user) && valid);
  if (!user || !valid) return { error: "Incorrect email or password." };

  if (user.suspendedAt) {
    return { error: "This account has been suspended. Contact support if you think this is a mistake." };
  }

  await createSessionCookie({
    userId: user.id,
    role: user.role,
    email: user.email,
    name: user.name,
    adminLevel: user.adminLevel,
  });

  // Skip notifying on the admin's own logins — the point is visibility into
  // other people using the app, not emailing yourself every time you do.
  if (user.role !== "admin") {
    await notifyAdmin("User login", [`<strong>${user.name}</strong> (${user.email}) logged in — ${user.role}.`]);
  }

  const next = formData.get("next");
  if (typeof next === "string" && next.startsWith("/") && !next.startsWith("//")) {
    redirect(next);
  }

  if (user.role === "vendor") redirect("/vendor/dashboard");
  if (user.role === "admin") redirect("/admin");
  redirect("/explore");
}

export async function signupAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const role = formData.get("role");
  const referredByCode = formData.get("ref");
  const claimCode = formData.get("claim");

  const raw =
    role === "vendor"
      ? {
          role: "vendor" as const,
          name: formData.get("name"),
          email: formData.get("email"),
          password: formData.get("password"),
          businessName: formData.get("businessName"),
          location: formData.get("location"),
          description: formData.get("description"),
        }
      : {
          role: "traveller" as const,
          name: formData.get("name"),
          email: formData.get("email"),
          password: formData.get("password"),
        };

  if (formData.get("acceptTerms") !== "on") {
    return { error: "Please agree to the Terms of Service and Privacy Policy to create an account." };
  }

  const parsed = signupSchema.safeParse(raw);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Please check your details and try again." };
  }

  const [existing] = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.email, parsed.data.email))
    .limit(1);
  if (existing) return { error: "An account with that email already exists." };

  const passwordHash = await hashPassword(parsed.data.password);

  const [user] = await db
    .insert(users)
    .values({
      email: parsed.data.email,
      passwordHash,
      name: parsed.data.name,
      role: parsed.data.role,
      username: await uniqueUsername(parsed.data.name),
    })
    .returning();

  await sendVerificationEmail(user.id, user.email);

  if (parsed.data.role === "traveller") {
    let referrer = null;
    if (typeof referredByCode === "string" && referredByCode.trim()) {
      const [row] = await db
        .select()
        .from(travellerProfiles)
        .where(eq(travellerProfiles.referralCode, referredByCode.trim().toUpperCase()))
        .limit(1);
      referrer = row ?? null;
    }

    const newProfile = await withRlsContext({ userId: user.id, role: "traveller" }, async (tx) => {
      const [row] = await tx
        .insert(travellerProfiles)
        .values({
          userId: user.id,
          displayName: parsed.data.name,
          referralCode: await uniqueReferralCode(),
          referredByTravellerId: referrer?.id ?? null,
          referredAt: referrer ? new Date() : null,
        })
        .returning();
      return row;
    });

    if (typeof claimCode === "string" && claimCode.trim()) {
      await finalizeFunzoneClaim(claimCode.trim(), newProfile.id);
    }

    if (referrer) {
      // The 150-point referral bonus doesn't land yet — see
      // awardReferralCreditOnFirstBooking, called once this referee's
      // first booking is confirmed. Until then it just sits here as
      // "pending" so the referrer can see it's on its way.
      await db.insert(referralCredits).values({
        referrerId: referrer.id,
        refereeId: newProfile.id,
      });

      // Joining from a friend's invite makes them friends straight away,
      // so the new member's home shows where that friend is going.
      await db
        .insert(follows)
        .values([
          { followerId: newProfile.id, followingId: referrer.id },
          { followerId: referrer.id, followingId: newProfile.id },
        ])
        .onConflictDoNothing();

      const [referChallenge] = await db
        .select()
        .from(challenges)
        .where(eq(challenges.key, "refer-a-friend"))
        .limit(1);

      if (referChallenge) {
        const [alreadyCompleted] = await db
          .select()
          .from(challengeCompletions)
          .where(
            and(
              eq(challengeCompletions.travellerId, referrer.id),
              eq(challengeCompletions.challengeId, referChallenge.id),
            ),
          )
          .limit(1);

        if (!alreadyCompleted) {
          const [completion] = await db
            .insert(challengeCompletions)
            .values({
              travellerId: referrer.id,
              challengeId: referChallenge.id,
              status: "verified",
              completedAt: new Date(),
            })
            .returning({ id: challengeCompletions.id });
          await awardPoints({
            travellerId: referrer.id,
            delta: CHALLENGE_XP,
            sourceType: "challenge",
            sourceId: completion.id,
            reason: "Challenge completed",
          });
        }
      }
      await logEvent("referral_converted", { userId: user.id, role: "traveller" });
    }
  } else {
    await db.insert(vendorProfiles).values({
      userId: user.id,
      businessName: parsed.data.businessName,
      location: parsed.data.location,
      description: parsed.data.description,
      accreditationStatus: "pending",
    });
  }

  if (parsed.data.role === "vendor") {
    await notifyAdmin("New partner signup", [
      `<strong>${parsed.data.businessName}</strong> just signed up as a partner.`,
      `Contact: ${parsed.data.name} — ${parsed.data.email}`,
      `Location: ${parsed.data.location}`,
      `Review in <a href="${APP_URL}/admin/vendors">/admin/vendors</a>.`,
    ]);
  } else {
    await notifyAdmin("New user signup", [
      `<strong>${parsed.data.name}</strong> just signed up — ${parsed.data.email}`,
    ]);
  }

  await createSessionCookie({
    userId: user.id,
    role: user.role,
    email: user.email,
    name: user.name,
    // Signup never creates admin accounts (see requireAdminLevel).
    adminLevel: null,
  });

  // Focus mode: travellers skip the 3-step onboarding and land on Explore.
  redirect(parsed.data.role === "vendor" ? "/vendor/dashboard" : FOCUS_MODE ? "/explore" : "/onboarding");
}

export async function logoutAction() {
  await clearSessionCookie();
  redirect("/");
}
