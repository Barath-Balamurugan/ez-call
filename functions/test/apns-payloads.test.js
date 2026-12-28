"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const {callCollapseId, incomingCallApns, missedCallApns} = require("../apns-payloads");

test("a missed-call alert replaces the incoming alert for the same call", () => {
  const incoming = incomingCallApns("call-1", "Alice", 1_000);
  const missed = missedCallApns("call-1", "Alice");

  assert.equal(
      missed.headers["apns-collapse-id"],
      incoming.headers["apns-collapse-id"],
  );
});

test("alerts for different calls do not replace each other", () => {
  assert.notEqual(callCollapseId("call-1"), callCollapseId("call-2"));
});

test("the collapse ID fits Apple's 64-byte limit for the longest call ID", () => {
  assert.ok(Buffer.byteLength(callCollapseId("x".repeat(180))) <= 64);
});

test("the missed-call alert is visible, silent, and offers no call actions", () => {
  const {aps} = missedCallApns("call-1", "Alice").payload;

  assert.deepEqual(aps.alert, {title: "Missed video call", body: "Alice called"});
  assert.equal(aps.sound, undefined);
  assert.equal(aps.category, undefined);
});

test("the incoming alert keeps its sound, actions, and two-minute expiry", () => {
  const incoming = incomingCallApns("call-1", "Alice", 1_000_000);

  assert.equal(incoming.payload.aps.sound, "default");
  assert.equal(incoming.payload.aps.category, "INCOMING_CALL");
  assert.equal(incoming.headers["apns-expiration"], "1120");
});
