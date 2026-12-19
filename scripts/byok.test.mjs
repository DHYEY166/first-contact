import { test } from "node:test";
import assert from "node:assert/strict";
import {
  BYOK_MODEL_PRESETS,
  createThinkingGuard,
  dropBlankAssistantText,
  extractProviderMessage,
  acceptsSamplingParams,
  modelNotFoundMessage,
  MODEL_ID_RE,
  describeProviderError,
  redactSecret,
  rejectedKeyMessage,
  validateByokRequest,
} from "../lib/byok.mjs";

const h = (obj) => new Headers(obj);
const good = {
  "x-byok-provider": "anthropic",
  "x-byok-model": "claude-haiku-4-5-20251001",
  "x-byok-api-key": "sk-ant-secret-123",
};

test("no BYOK headers means the hosted path", () => {
  assert.deepEqual(validateByokRequest(h({ "content-type": "application/json" })), { ok: true, byok: null });
});

test("valid headers give a trimmed config", () => {
  const r = validateByokRequest(
    h({ "x-byok-provider": " openai ", "x-byok-model": "  gpt-4o-mini ", "x-byok-api-key": "  sk-abc  " })
  );
  assert.deepEqual(r, { ok: true, byok: { provider: "openai", modelId: "gpt-4o-mini", apiKey: "sk-abc" } });
});

test("a missing or blank key is HTTP 400", () => {
  for (const key of [undefined, "", "   "]) {
    const headers = { ...good };
    if (key === undefined) delete headers["x-byok-api-key"];
    else headers["x-byok-api-key"] = key;
    const r = validateByokRequest(h(headers));
    assert.equal(r.ok, false);
    assert.equal(r.status, 400);
    assert.match(r.error, /x-byok-api-key/);
  }
});

test("a key alone, without provider and model, is rejected", () => {
  const r = validateByokRequest(h({ "x-byok-api-key": "sk-x" }));
  assert.equal(r.ok, false);
  assert.equal(r.status, 400);
});

test("provider must be anthropic or openai", () => {
  for (const p of ["", "bedrock", "Anthropic", "openai,anthropic"]) {
    const r = validateByokRequest(h({ ...good, "x-byok-provider": p }));
    assert.equal(r.ok, false, p);
    assert.equal(r.status, 400);
  }
  assert.equal(validateByokRequest(h({ ...good, "x-byok-provider": undefined, "x-byok-model": "gpt-4o" })).ok, false);
});

test("model ID follows the allowed pattern", () => {
  const bad = ["", "   ", "has space", "semi;colon", "a".repeat(101), "../../etc", "model\u00e9", "a?b=c"];
  for (const m of bad) {
    // Headers rejects raw non-latin1 and control chars, so build a plain header-like object.
    const headers = { get: (n) => ({ ...good, "x-byok-model": m })[n] ?? null };
    const r = validateByokRequest(headers);
    if (m === "../../etc") assert.equal(r.ok, true, "dots and slashes are in the allowed set");
    else assert.equal(r.ok, false, JSON.stringify(m));
  }
  for (const m of ["gpt-4o", "claude-sonnet-4-5-20250929", "ft:gpt-4o:org:name:id", "org/model.v1_2".replace("_", "-"), "a".repeat(100)]) {
    assert.equal(validateByokRequest(h({ ...good, "x-byok-model": m })).ok, true, m);
  }
});

test("every UI preset passes validation", () => {
  for (const [provider, ids] of Object.entries(BYOK_MODEL_PRESETS)) {
    for (const id of ids) {
      assert.match(id, MODEL_ID_RE);
      assert.equal(validateByokRequest(h({ ...good, "x-byok-provider": provider, "x-byok-model": id })).ok, true);
    }
  }
});

test("an over-long key is rejected", () => {
  assert.equal(validateByokRequest(h({ ...good, "x-byok-api-key": "k".repeat(513) })).ok, false);
});

test("validation errors never contain the key", () => {
  const secret = "sk-ant-TOPSECRET";
  const cases = [
    { ...good, "x-byok-api-key": secret, "x-byok-provider": "nope" },
    { ...good, "x-byok-api-key": secret, "x-byok-model": "bad model" },
    { ...good, "x-byok-api-key": secret + "k".repeat(600) },
  ];
  for (const c of cases) {
    const r = validateByokRequest(h(c));
    assert.equal(r.ok, false);
    assert.ok(!r.error.includes("TOPSECRET"));
  }
});

test("the key is only read from headers, not from a URL", () => {
  const spy = [];
  validateByokRequest({ get: (n) => (spy.push(n), null) });
  assert.deepEqual(spy.sort(), ["x-byok-api-key", "x-byok-model", "x-byok-provider"]);
});

test("401 and 403 give the plain rejected-key message", () => {
  assert.equal(
    rejectedKeyMessage("anthropic"),
    "Your API key was rejected by Anthropic. Check the key and try again."
  );
  assert.equal(describeProviderError("openai", "gpt-4o", 401), rejectedKeyMessage("openai"));
  assert.equal(describeProviderError("anthropic", "x", 403), rejectedKeyMessage("anthropic"));
});

test("other provider errors use fixed text that matches the client's throttle detection", () => {
  assert.match(describeProviderError("openai", "gpt-4o", 429), /rate limit/i);
  assert.match(describeProviderError("openai", "gpt-9", 404), /gpt-9/);
  assert.match(describeProviderError("anthropic", "m", 500), /HTTP 500/);
  assert.match(describeProviderError("anthropic", "m", 400), /HTTP 400/);
  assert.doesNotMatch(describeProviderError("anthropic", "m", undefined), /undefined/);
});

test("redactSecret removes every occurrence", () => {
  assert.equal(redactSecret("bad sk-1 and sk-1 again", "sk-1"), "bad [redacted] and [redacted] again");
  assert.equal(redactSecret("nothing", ""), "nothing");
});

test("presets list the requested models, defaults first", () => {
  assert.deepEqual(BYOK_MODEL_PRESETS.anthropic, [
    "claude-haiku-4-5-20251001",
    "claude-sonnet-4-6",
    "claude-sonnet-5-5",
    "claude-haiku-5-5",
  ]);
  assert.deepEqual(BYOK_MODEL_PRESETS.openai, ["gpt-4.1-mini", "gpt-4o-mini", "gpt-5-mini", "gpt-4o"]);
});

test("temperature is omitted for models that reject sampling parameters", () => {
  const no = [
    ["anthropic", "claude-sonnet-5-5"],
    ["anthropic", "claude-haiku-5-5"],
    ["anthropic", "claude-opus-5"],
    ["anthropic", "claude-5-sonnet-20260101"],
    ["openai", "gpt-5"],
    ["openai", "gpt-5-mini"],
    ["openai", "gpt-5.1"],
    ["openai", "o1"],
    ["openai", "o1-mini"],
    ["openai", "o3-mini"],
    ["openai", "o4-mini"],
    ["openai", "GPT-5-mini"],
  ];
  for (const [p, m] of no) assert.equal(acceptsSamplingParams(p, m), false, m);
  const yes = [
    ["anthropic", "claude-haiku-4-5-20251001"],
    ["anthropic", "claude-sonnet-4-6"],
    ["anthropic", "claude-3-5-sonnet-20241022"],
    ["anthropic", "claude-haiku-4-5"],
    ["openai", "gpt-4.1-mini"],
    ["openai", "gpt-4o-mini"],
    ["openai", "gpt-4o"],
    ["openai", "gpt-4"],
  ];
  for (const [p, m] of yes) assert.equal(acceptsSamplingParams(p, m), true, m);
});

test("a 404 gives the model-not-found message", () => {
  const msg = modelNotFoundMessage("openai", "gpt-9");
  assert.equal(msg, 'OpenAI does not recognize model "gpt-9". Check the model ID and try again.');
  assert.equal(describeProviderError("openai", "gpt-9", 404), msg);
});

const KEY = "sk-ant-api03-ABCDEFGHIJKLMNOP-xyz123";
const body = (message) => JSON.stringify({ type: "error", error: { type: "invalid_request_error", message } });

test("a 400 includes the provider's own reason", () => {
  const detail = extractProviderMessage(body("messages.2: text content blocks must be non-empty"), KEY);
  assert.equal(detail, "messages.2: text content blocks must be non-empty");
  assert.equal(
    describeProviderError("anthropic", "claude-sonnet-5-5", 400, detail),
    "Anthropic rejected the request (HTTP 400): messages.2: text content blocks must be non-empty"
  );
  assert.match(describeProviderError("anthropic", "m", 400, ""), /Check the model ID/);
  // The reason is only added for 400s.
  assert.doesNotMatch(describeProviderError("anthropic", "m", 500, "secret detail"), /secret detail/);
});

test("the provider message is stripped of the key, full or masked", () => {
  for (const message of [
    `bad key ${KEY} here`,
    `Incorrect API key provided: ${KEY.slice(0, 8)}****${KEY.slice(-6)}`,
    "Incorrect API key provided: sk-proj-********************abcd",
    `${KEY.slice(-6)} and ${KEY.slice(0, 8)}`,
  ]) {
    const out = extractProviderMessage(body(message), KEY);
    assert.ok(!out.includes(KEY), out);
    assert.ok(!out.includes(KEY.slice(0, 8)), out);
    assert.ok(!out.includes(KEY.slice(-6)), out);
    assert.ok(!/sk-proj-\*/.test(out), out);
  }
});

test("the provider message is cut to 200 characters and has whitespace collapsed", () => {
  const out = extractProviderMessage(body("a\n\n  b\t" + "x".repeat(500)), KEY);
  assert.equal(out.length, 200);
  assert.ok(out.startsWith("a b xxx"));
});

test("a body without a string error.message gives no detail", () => {
  for (const raw of ["not json", "{}", JSON.stringify({ error: { message: { nested: 1 } } }), "null", undefined]) {
    assert.equal(extractProviderMessage(raw, KEY), "");
  }
  assert.equal(extractProviderMessage(JSON.stringify({ error: { message: "plain" } }), KEY), "plain");
});

test("whitespace-only assistant text is dropped, other content is kept", () => {
  const prompt = [
    { role: "user", content: [{ type: "text", text: "q" }] },
    { role: "assistant", content: [{ type: "text", text: "\n\n" }, { type: "tool-call", toolCallId: "1" }] },
    { role: "tool", content: [{ type: "tool-result", toolCallId: "1" }] },
    { role: "assistant", content: [{ type: "text", text: " \n" }] },
    { role: "assistant", content: [{ type: "text", text: "answer" }] },
  ];
  const out = dropBlankAssistantText(prompt);
  assert.equal(out.length, 4);
  assert.deepEqual(out[1].content, [{ type: "tool-call", toolCallId: "1" }]);
  assert.equal(out[3].content[0].text, "answer");
  assert.equal(out[0], prompt[0]); // untouched messages are the same objects
});

// ── Signed thinking blocks across a tool loop ──
const reasoning = (n) => ({ type: "reasoning", text: `think ${n}`, providerOptions: { anthropic: { signature: `sig${n}` } } });
const call = (n) => ({ type: "tool-call", toolCallId: `c${n}`, toolName: "fetch_page", input: { url: "u" } });
const text = (t) => ({ type: "text", text: t });
const asst = (n, ...extra) => ({ role: "assistant", content: [reasoning(n), ...extra, call(n)] });
const tool = (n) => ({ role: "tool", content: [{ type: "tool-result", toolCallId: `c${n}` }] });
const sys = (t) => ({ role: "system", content: t });
const user = { role: "user", content: [text("q")] };
const types = (m) => m.content.map((p) => p.type);

test("thinking from before a system-prompt change is stripped; tool calls and text stay", () => {
  const guard = createThinkingGuard();
  const A = "instructions";
  const B = "instructions\nYou cannot fetch any more pages.";
  // Steps 1 and 2: same prompt, signatures valid, nothing is touched.
  const step1 = [sys(A), user];
  const step2 = [sys(A), user, asst(1, text("looking")), tool(1)];
  assert.equal(guard(step1), step1);
  assert.equal(guard(step2), step2);
  // Step 3: the prompt changed, so the signature on step 1 is bound to an old prefix.
  const step3 = [sys(B), user, asst(1, text("looking")), tool(1)];
  const out3 = guard(step3);
  assert.deepEqual(types(out3[2]), ["text", "tool-call"]);
  assert.equal(out3[2].content[0].text, "looking");
  assert.equal(out3[2].content[1].toolCallId, "c1");
  assert.deepEqual(out3[3], tool(1));
  assert.deepEqual(types(step3[2]), ["reasoning", "text", "tool-call"], "input is not mutated");
  // Step 4: step 3's own thinking was made under the new prompt, so it stays. Step 1's is still stripped.
  const step4 = [sys(B), user, asst(1, text("looking")), tool(1), asst(2), tool(2)];
  const out4 = guard(step4);
  assert.deepEqual(types(out4[2]), ["text", "tool-call"]);
  assert.deepEqual(types(out4[4]), ["reasoning", "tool-call"]);
});

test("an unchanged system prompt keeps every thinking block", () => {
  const guard = createThinkingGuard();
  const steps = [
    [sys("s"), user],
    [sys("s"), user, asst(1), tool(1)],
    [sys("s"), user, asst(1), tool(1), asst(2), tool(2)],
  ];
  for (const prompt of steps) assert.equal(guard(prompt), prompt);
});

test("a message left with no content after stripping is removed", () => {
  const guard = createThinkingGuard();
  guard([sys("a"), user, { role: "assistant", content: [reasoning(1)] }]);
  const out = guard([sys("b"), user, { role: "assistant", content: [reasoning(1)] }, { role: "user", content: [text("next")] }]);
  assert.deepEqual(out.map((m) => m.role), ["system", "user", "user"]);
});

test("a new conversation on the same guard starts clean", () => {
  const guard = createThinkingGuard();
  guard([sys("a"), user, asst(1), tool(1)]);
  guard([sys("b"), user, asst(1), tool(1)]); // changed: stale
  // Second attempt: no assistant messages yet, then a fresh tool loop under the second prompt.
  assert.equal(guard([sys("b"), user]).length, 2);
  const again = [sys("b"), user, asst(1), tool(1)];
  assert.equal(guard(again), again);
});
