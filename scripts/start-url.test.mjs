import { test } from "node:test";
import assert from "node:assert/strict";
import { startsAtPastedUrl } from "../lib/start-url.mjs";
import { pageWindow, partNote } from "../lib/page-window.mjs";

test("raw GitHub hosts and single files start at the pasted URL", () => {
  for (const u of [
    "https://raw.githubusercontent.com/zappa/Zappa/master/README.md",
    "https://gist.githubusercontent.com/u/abc/raw/file",
    "https://example.com/docs/guide.md",
    "https://example.com/llms.txt?x=1",
    "https://example.com/docs/README.MD",
  ])
    assert.equal(startsAtPastedUrl(u), true, u);
});

test("ordinary docs pages still resolve a docs home", () => {
  for (const u of ["https://notifiers.readthedocs.io/en/latest/", "https://example.com/docs/guide.html", "https://github.com/zappa/Zappa", "nope"])
    assert.equal(startsAtPastedUrl(u), false, u);
});

test("pageWindow reads past the first part", () => {
  const text = "a".repeat(45);
  const first = pageWindow(text, 0, 20);
  assert.deepEqual([first.start, first.end, first.total, first.nextOffset], [0, 20, 45, 20]);
  const last = pageWindow(text, 40, 20);
  assert.deepEqual([last.text.length, last.nextOffset], [5, null]);
  assert.equal(pageWindow(text, 99, 20).text, "");
  assert.equal(pageWindow(text, -5, 20).start, 0);
});

test("partNote only appears for partial pages and gives the next offset", () => {
  assert.equal(partNote(pageWindow("short", 0, 20)), "");
  assert.match(partNote(pageWindow("a".repeat(45), 0, 20)), /offset=20/);
  assert.match(partNote(pageWindow("a".repeat(45), 40, 20)), /end of the page/);
});
