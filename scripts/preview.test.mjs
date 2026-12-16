// Runs against a deployed environment:  BASE_URL=https://<preview-host> npm run test:preview
import test from "node:test";
import assert from "node:assert/strict";

const BASE_URL = process.env.BASE_URL?.replace(/\/$/, "");
if (!BASE_URL) throw new Error("Set BASE_URL to the deployed preview URL");

// Same encoding as the client: {"payload": base64(JSON)}
const post = (path, body) =>
  fetch(BASE_URL + path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ payload: Buffer.from(JSON.stringify(body)).toString("base64") }),
  });

test("grade accepts an answer containing ~/.aws/credentials (200, not a firewall 403)", async () => {
  const res = await post("/api/grade", {
    question: "How do you check which AWS credentials the CLI is using?",
    keyFacts: ["Run aws sts get-caller-identity", "Credentials are stored in ~/.aws/credentials"],
    answer:
      "Run `aws sts get-caller-identity`. The CLI reads long-term keys from ~/.aws/credentials and settings from ~/.aws/config.",
  });
  const text = await res.text();
  assert.equal(res.status, 200, `expected 200, got ${res.status}: ${text.slice(0, 200)}`);
  const json = JSON.parse(text);
  assert.equal(typeof json.pass, "boolean");
  assert.equal(typeof json.reason, "string");
});

test("a body that is not a base64 payload gets a JSON 400 from the app", async () => {
  const res = await fetch(BASE_URL + "/api/grade", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ question: "q", keyFacts: ["f"], answer: "a" }),
  });
  assert.equal(res.status, 400);
  assert.match((await res.json()).error, /payload/);
});
