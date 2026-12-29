import { test } from "node:test";
import assert from "node:assert/strict";
import { isLocalUrl, stripUrls, unknownUrls } from "../lib/lesson-urls.mjs";

const page = "https://supabase.com/docs/guides/local-development/cli/getting-started";
const allowed = new Set([page, "https://supabase.com/docs/reference/cli"]);
const docText = "Studio: http://127.0.0.1:54323 API URL: http://127.0.0.1:54321 Visit https://example.com/seen for more.";

test("Supabase CLI case: local addresses in the docs text do not fail the lesson", () => {
  const lesson = `Where things live\n${page}\nCore facts\n- Studio runs at http://127.0.0.1:54323\n- API at http://127.0.0.1:54321.`;
  assert.deepEqual(unknownUrls(lesson, allowed, docText), []);
  assert.deepEqual(unknownUrls(lesson, allowed), []); // loopback is allowed even without the docs text
});

test("loopback and private hosts are local", () => {
  for (const u of ["http://127.0.0.1:54321", "http://localhost:3000/x", "http://0.0.0.0:8000", "http://10.1.2.3", "http://192.168.1.5", "http://172.20.0.1", "http://[::1]:80", "http://app.localhost"])
    assert.equal(isLocalUrl(u), true, u);
  for (const u of ["https://supabase.com", "http://172.32.0.1", "http://8.8.8.8"]) assert.equal(isLocalUrl(u), false, u);
});

test("URLs written in the docs text are allowed, invented ones are reported", () => {
  const lesson = "See https://example.com/seen and https://invented.dev/page.";
  assert.deepEqual(unknownUrls(lesson, allowed, docText), ["https://invented.dev/page"]);
  assert.deepEqual(unknownUrls(`${page}/`, allowed, docText), []); // trailing slash
});

test("stripUrls removes only the listed URLs and drops emptied lines", () => {
  const lesson = "Core facts\n- https://invented.dev/page\n- Docs at https://invented.dev/page, then run `supabase start`.\n- Keep http://127.0.0.1:54321";
  const out = stripUrls(lesson, ["https://invented.dev/page"]);
  assert.ok(!out.includes("invented.dev"));
  assert.ok(out.includes("run `supabase start`"));
  assert.ok(out.includes("http://127.0.0.1:54321"));
  assert.equal(out.split("\n").length, 3);
  assert.equal(stripUrls("x", []), "x");
});
