import { describe, expect, it } from "vitest";
import { maskEmail } from "@/lib/email";

describe("maskEmail", () => {
  it.each([
    ["alexander@gmail.com", "a•••r@gmail.com"],
    ["ab@x.co", "a•@x.co"],
    ["a@x.co", "a•@x.co"],
    ["odd@name@x.co", "o•••e@x.co"],
    ["no-at-sign", "•••"],
    ["@x.co", "•••"],
  ])("masks %s as %s", (email, masked) => {
    expect(maskEmail(email)).toBe(masked);
  });
});
