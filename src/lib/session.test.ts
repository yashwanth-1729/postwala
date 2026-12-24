import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { passwordIsRight, sessionCookie, sessionIsValid, sessionValue } from "./session";
import { missingSettings } from "./settings";

const T = 1_800_000_000_000;
const DAY = 86_400_000;
beforeEach(() => {
  vi.stubEnv("OWNER_PASSWORD", "a long password");
  vi.stubEnv("APP_SECRET", "ab".repeat(32));
  vi.stubEnv("APP_URL", "https://post.example.com/");
  vi.stubEnv("SUPABASE_URL", "https://abcd.supabase.co");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "key");
});
afterEach(() => vi.unstubAllEnvs());

it("takes the right password only", () => {
  expect(passwordIsRight("a long password")).toBe(true);
  for (const wrong of ["", "a long passwor", "A long password", null, 1, undefined]) expect(passwordIsRight(wrong)).toBe(false);
  vi.stubEnv("OWNER_PASSWORD", "");
  expect(passwordIsRight("")).toBe(false);
});

it("keeps a session for 30 days, and drops it when it was changed or the password changed", () => {
  const value = sessionValue(T)!;
  expect(sessionIsValid(value, T + 29 * DAY)).toBe(true);
  expect(sessionIsValid(value, T + 31 * DAY)).toBe(false);
  const [until, signature] = value.split(".");
  expect(sessionIsValid(`${Number(until) + DAY}.${signature}`, T)).toBe(false);
  for (const bad of [undefined, "", ".", until, `${until}.`, `${until}.xx`]) expect(sessionIsValid(bad, T)).toBe(false);
  vi.stubEnv("OWNER_PASSWORD", "another password");
  expect(sessionIsValid(value, T)).toBe(false);
});

it("sends the cookie over https only, except on your own computer", () => {
  expect(sessionCookie("x")).toMatch(/HttpOnly; SameSite=Lax; .*; Secure$/);
  vi.stubEnv("APP_URL", "http://localhost:3000");
  expect(sessionCookie("x")).not.toContain("Secure");
});

it("names what is missing, and never a value", () => {
  expect(missingSettings()).toEqual([]);
  vi.stubEnv("OWNER_PASSWORD", "short");
  vi.stubEnv("APP_SECRET", "not hex");
  vi.stubEnv("SUPABASE_URL", "abcd");
  const names = missingSettings();
  expect(names.map((m) => m.name)).toEqual(["SUPABASE_URL", "APP_SECRET", "OWNER_PASSWORD"]);
  expect(JSON.stringify(names)).not.toMatch(/short|not hex/);
});
