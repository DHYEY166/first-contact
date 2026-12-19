// Unit test, no network:  npm run test:domain
import test from "node:test";
import assert from "node:assert/strict";
import { isSameDomain } from "../lib/domain-match.mjs";

test("www and apex are the same domain, in both directions", () => {
  assert.equal(isSameDomain("www.example.com", "example.com"), true);
  assert.equal(isSameDomain("example.com", "www.example.com"), true);
  assert.equal(isSameDomain("EXAMPLE.com", "example.com"), true);
  assert.equal(isSameDomain("example.com", "example.com"), true);
});

test("subdomains of the allowed domain are allowed", () => {
  assert.equal(isSameDomain("docs.example.com", "example.com"), true);
  assert.equal(isSameDomain("a.b.example.com", "www.example.com"), true);
});

test("unrelated domains and suffix tricks are blocked", () => {
  assert.equal(isSameDomain("evil-example.com", "example.com"), false);
  assert.equal(isSameDomain("www.evil-example.com", "example.com"), false);
  assert.equal(isSameDomain("example.com.evil.com", "example.com"), false);
  assert.equal(isSameDomain("notexample.com", "www.example.com"), false);
  assert.equal(isSameDomain("example.org", "example.com"), false);
  assert.equal(isSameDomain("com", "example.com"), false);
  assert.equal(isSameDomain("www.", "example.com"), false);
});
