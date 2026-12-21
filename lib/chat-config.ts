/**
 * AI chat is on unless CHAT_ENABLED is "false" (e.g. a public demo that
 * shouldn't spend model tokens). Read at request time so tests can stub it.
 */
export function isChatEnabled(): boolean {
  return process.env.CHAT_ENABLED?.trim().toLowerCase() !== "false";
}

export const CHAT_DISABLED_MESSAGE =
  "AI chat is turned off in this demo. You can still browse the roadmaps and check off tasks.";
