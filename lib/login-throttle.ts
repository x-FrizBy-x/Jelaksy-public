import { prisma } from "@/lib/prisma";

// Every bucket shares this window: recordAttempt purges all rows older than it,
// so a bucket with a longer window would be wiped early.
export const LOGIN_WINDOW_MS = 15 * 60 * 1000;
export const LOGIN_MAX_FAILURES_PER_EMAIL = 5;
export const LOGIN_MAX_FAILURES_PER_IP = 20;

export type ThrottleScope = "login" | "register" | "resend" | "reset";

const LIMITS: Record<ThrottleScope, { email: number; ip: number }> = {
  login: { email: LOGIN_MAX_FAILURES_PER_EMAIL, ip: LOGIN_MAX_FAILURES_PER_IP },
  register: { email: 5, ip: 20 },
  resend: { email: 5, ip: 20 },
  reset: { email: 5, ip: 20 },
};

// Login keeps the unprefixed keys it has always used; the other scopes get
// their own buckets so, e.g., resend clicks don't count toward login lockout.
function keysFor(scope: ThrottleScope, email: string, ip: string) {
  const prefix = scope === "login" ? "" : `${scope}:`;

  return [`${prefix}email:${email}`, `${prefix}ip:${ip}`];
}

const windowStart = () => new Date(Date.now() - LOGIN_WINDOW_MS);

// Attempts in the window are counted per email and per client IP.
export async function isThrottled(scope: ThrottleScope, email: string, ip: string) {
  const since = windowStart();
  const [emailKey, ipKey] = keysFor(scope, email, ip);

  const [emailCount, ipCount] = await Promise.all([
    prisma.loginAttempt.count({ where: { key: emailKey, createdAt: { gt: since } } }),
    prisma.loginAttempt.count({ where: { key: ipKey, createdAt: { gt: since } } }),
  ]);

  return emailCount >= LIMITS[scope].email || ipCount >= LIMITS[scope].ip;
}

// Rows older than the window no longer count, so each new attempt also purges
// them; otherwise they would pile up for emails that never log in successfully.
export async function recordAttempt(scope: ThrottleScope, email: string, ip: string) {
  await prisma.$transaction([
    prisma.loginAttempt.deleteMany({ where: { createdAt: { lt: windowStart() } } }),
    prisma.loginAttempt.createMany({
      data: keysFor(scope, email, ip).map((key) => ({ key })),
    }),
  ]);
}

// True at most once per window for a key (e.g. one notice email per address).
// Two concurrent calls may both succeed; that is acceptable for its uses.
export async function claimOnce(key: string) {
  const existing = await prisma.loginAttempt.count({
    where: { key, createdAt: { gt: windowStart() } },
  });

  if (existing > 0) {
    return false;
  }

  await prisma.loginAttempt.create({ data: { key } });

  return true;
}

export const isLoginThrottled = (email: string, ip: string) =>
  isThrottled("login", email, ip);

export const recordLoginFailure = (email: string, ip: string) =>
  recordAttempt("login", email, ip);

export async function clearLoginFailures(email: string) {
  await prisma.loginAttempt.deleteMany({
    where: {
      OR: [{ key: `email:${email}` }, { createdAt: { lt: windowStart() } }],
    },
  });
}
