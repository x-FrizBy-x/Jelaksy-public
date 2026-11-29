import type { UserPlan } from "@/app/generated/prisma/client";
import { PLAN_LIMITS } from "@/lib/plans";
import { prisma } from "@/lib/prisma";

// Base (Basic plan) limits; other plans scale both by their chatMultiplier.
export const CHAT_TOKEN_BUDGET = 200_000;
export const CHAT_WINDOW_SECONDS = 6 * 60 * 60;
// Loose backstop so zero-token or failing calls can't be retried forever.
export const CHAT_MAX_REQUESTS = 100;
// Charged up front and replaced with the real usage once the call finishes.
export const CHAT_RESERVED_TOKENS = 4000;

// Sliding window: a user's spend is the sum of their ChatUsage rows from the
// last CHAT_WINDOW_SECONDS. Reserving is a single statement, so in-flight
// calls already count against the budget.
export async function reserveChatUsage(userId: number, plan: UserPlan) {
  const { chatMultiplier } = PLAN_LIMITS[plan];
  const tokenBudget = CHAT_TOKEN_BUDGET * chatMultiplier;
  const maxRequests = CHAT_MAX_REQUESTS * chatMultiplier;

  await prisma.$executeRaw`
    DELETE FROM "ChatUsage"
    WHERE "userId" = ${userId}
      AND "createdAt" < NOW() - make_interval(secs => ${CHAT_WINDOW_SECONDS}::double precision)
  `;

  const rows = await prisma.$queryRaw<{ id: number }[]>`
    INSERT INTO "ChatUsage" ("userId", "tokens")
    SELECT ${userId}::int, ${CHAT_RESERVED_TOKENS}::int
    WHERE (
      SELECT COALESCE(SUM("tokens"), 0) FROM "ChatUsage"
      WHERE "userId" = ${userId}
        AND "createdAt" > NOW() - make_interval(secs => ${CHAT_WINDOW_SECONDS}::double precision)
    ) < ${tokenBudget}
    AND (
      SELECT COUNT(*) FROM "ChatUsage"
      WHERE "userId" = ${userId}
        AND "createdAt" > NOW() - make_interval(secs => ${CHAT_WINDOW_SECONDS}::double precision)
    ) < ${maxRequests}
    RETURNING "id"
  `;

  return rows[0]?.id ?? null;
}

// Server-side failures (5xx) shouldn't cost the user budget, so their
// reservation is dropped. User mistakes (4xx) keep it.
export async function releaseChatUsage(id: number) {
  await prisma.chatUsage.deleteMany({ where: { id } });
}

export async function settleChatUsage(id: number, tokens: number) {
  await prisma.chatUsage.update({
    where: { id },
    data: { tokens: Math.max(0, Math.round(tokens)) },
  });
}
