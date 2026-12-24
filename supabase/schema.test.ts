// The database rules, on a real Postgres that runs inside the test. The clock and the video store need Supabase itself, so only the
// part before them is loaded here.
import { readFileSync } from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { beforeEach, expect, it } from "vitest";

const sql = readFileSync(path.join(import.meta.dirname, "schema.sql"), "utf8").split("\ncommit;")[0] + "\ncommit;";
let db: PGlite;
const rows = async (text: string, values?: unknown[]) => (await db.query<Record<string, unknown>>(text, values)).rows;
const id = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;
const inMinutes = (m: number) => new Date(Date.now() + m * 60_000).toISOString();
const save = async (n: number, change = {}) =>
  (await rows("select public.social_save($1::jsonb) r", [JSON.stringify({ id: id(n), caption: "c", title: "t", tags: ["a"], coverMs: 1, madeWithAi: true, filePath: `f${n}`, fileBytes: 5, durationMs: 9000, publishAt: null, networks: ["instagram", "youtube"], ...change })]))[0].r;
const claim = async () => (await rows("select network from public.social_claim(4)")).map((r) => r.network).sort();
const unschedule = async (n: number) => (await rows("select public.social_unschedule($1) r", [id(n)]))[0].r;

beforeEach(async () => {
  db = new PGlite();
  await db.exec("create role anon; create role authenticated; create role service_role;");
  await db.exec(sql);
});

it("never hands out a draft", async () => {
  expect(await save(1)).toBe("saved");
  expect(await claim()).toEqual([]);
});

it("starts Instagram ten minutes early and YouTube on time, each only once", async () => {
  await save(1, { publishAt: inMinutes(8) });
  expect(await claim()).toEqual(["instagram"]);
  expect(await claim()).toEqual([]);
  await save(2, { publishAt: inMinutes(-1) });
  expect(await claim()).toEqual(["instagram", "youtube"]);
});

it("gives work back when a run died", async () => {
  await save(1, { publishAt: inMinutes(-1), networks: ["youtube"] });
  await claim();
  await rows("update public.social_targets set lease_until = now() - interval '1 second'");
  expect(await claim()).toEqual(["youtube"]);
});

it("fixes the words once a network has them, but can still pull back a waiting reel", async () => {
  await save(1, { publishAt: inMinutes(5), networks: ["instagram"] });
  await claim();
  expect(await save(1, { publishAt: inMinutes(60) })).toBe("busy");
  await rows("update public.social_targets set lease_until = null, handle = 'box', status = 'working'");
  expect(await save(1, { publishAt: inMinutes(60) })).toBe("busy");
  expect(await unschedule(1)).toBe("saved");
  expect(await claim()).toEqual([]);
});

it("cannot pull back a YouTube upload that has started", async () => {
  await save(1, { publishAt: inMinutes(-1), networks: ["youtube"] });
  await rows("update public.social_targets set handle = 'session'");
  expect(await unschedule(1)).toBe("busy");
});

it("allows eight password tries from one address, then waits", async () => {
  const attempt = async (from: string) => (await rows("select public.social_login_try($1) r", [from]))[0].r;
  for (let i = 0; i < 8; i++) expect(await attempt("a")).toBe(true);
  expect(await attempt("a")).toBe(false);
  expect(await attempt("b")).toBe(true);
  await rows("update public.social_logins set tried_at = now() - interval '16 minutes'");
  expect(await attempt("a")).toBe(true);
});

it("is closed to everyone but the server", async () => {
  for (const role of ["anon", "authenticated"]) {
    await db.exec(`set role ${role}`);
    for (const table of ["social_accounts", "social_posts", "social_targets", "social_settings", "social_logins"]) await expect(rows(`select * from public.${table}`)).rejects.toThrow();
    for (const call of ["social_claim(1)", "social_due()", "social_login_try('x')", `social_unschedule('${id(1)}')`]) await expect(rows(`select public.${call}`)).rejects.toThrow();
    await db.exec("reset role");
  }
});
