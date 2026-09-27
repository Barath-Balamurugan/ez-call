"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const {fetchTurnIceServers, relayIceServers} = require("../turn-credentials");

// Shape taken from Cloudflare's documented generate-ice-servers response.
const CLOUDFLARE_RESPONSE = {
  iceServers: [
    {urls: ["stun:stun.cloudflare.com:3478"]},
    {
      urls: [
        "turn:turn.cloudflare.com:3478?transport=udp",
        "turn:turn.cloudflare.com:3478?transport=tcp",
        "turn:turn.cloudflare.com:80?transport=tcp",
        "turns:turn.cloudflare.com:5349?transport=tcp",
        "turns:turn.cloudflare.com:443?transport=tcp",
      ],
      username: "cf-username",
      credential: "cf-credential",
    },
  ],
};

function stubFetch(response, status = 201) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({url, init});
    return {
      ok: status >= 200 && status < 300,
      status,
      json: async () => response,
    };
  };
  return {fetchImpl, calls};
}

test("the credential-less STUN entry is dropped and the relay kept", () => {
  assert.deepEqual(relayIceServers(CLOUDFLARE_RESPONSE), [
    {
      urls: [
        "turn:turn.cloudflare.com:3478?transport=udp",
        "turn:turn.cloudflare.com:3478?transport=tcp",
        "turn:turn.cloudflare.com:80?transport=tcp",
        "turns:turn.cloudflare.com:5349?transport=tcp",
        "turns:turn.cloudflare.com:443?transport=tcp",
      ],
      username: "cf-username",
      credential: "cf-credential",
    },
  ]);
});

test("the TLS-on-443 relay survives, since restrictive networks allow only that port", () => {
  const [relay] = relayIceServers(CLOUDFLARE_RESPONSE);
  assert.ok(relay.urls.includes("turns:turn.cloudflare.com:443?transport=tcp"));
});

test("entries that cannot relay are discarded", () => {
  assert.deepEqual(relayIceServers({
    iceServers: [
      {urls: ["stun:stun.cloudflare.com:3478"]},
      {urls: ["turn:relay.example.com:3478"], username: "user"},
      {urls: ["turn:relay.example.com:3478"], credential: "secret"},
      {urls: ["https://example.com"], username: "user", credential: "secret"},
      null,
    ],
  }), []);
});

test("a malformed or empty payload yields no servers rather than throwing", () => {
  assert.deepEqual(relayIceServers(undefined), []);
  assert.deepEqual(relayIceServers({}), []);
  assert.deepEqual(relayIceServers({iceServers: "nope"}), []);
});

test("a single urls string is accepted as well as an array", () => {
  assert.deepEqual(relayIceServers({
    iceServers: [{urls: "turns:relay.example.com:443", username: "u", credential: "c"}],
  }), [{urls: ["turns:relay.example.com:443"], username: "u", credential: "c"}]);
});

test("the request carries the key in the path and the token as a bearer", async () => {
  const {fetchImpl, calls} = stubFetch(CLOUDFLARE_RESPONSE);
  const result = await fetchTurnIceServers("key-id", "api-token", {fetchImpl});

  assert.equal(calls.length, 1);
  assert.equal(
      calls[0].url,
      "https://rtc.live.cloudflare.com/v1/turn/keys/key-id/credentials/generate-ice-servers",
  );
  assert.equal(calls[0].init.headers.Authorization, "Bearer api-token");
  assert.equal(JSON.parse(calls[0].init.body).ttl, 3600);
  assert.equal(result.iceServers.length, 1);
  assert.ok(result.expiresAtSeconds > Math.floor(Date.now() / 1000));
});

test("missing configuration fails before any network call", async () => {
  const {fetchImpl, calls} = stubFetch(CLOUDFLARE_RESPONSE);
  await assert.rejects(
      () => fetchTurnIceServers("", "api-token", {fetchImpl}),
      /key ID and API token/,
  );
  await assert.rejects(
      () => fetchTurnIceServers("key-id", "", {fetchImpl}),
      /key ID and API token/,
  );
  assert.equal(calls.length, 0);
});

test("a rejected request throws without leaking the response body", async () => {
  const {fetchImpl} = stubFetch({error: "bad token"}, 401);
  await assert.rejects(
      () => fetchTurnIceServers("key-id", "api-token", {fetchImpl}),
      (error) => error.message.includes("401") && !error.message.includes("bad token"),
  );
});

test("a response with no usable relay throws rather than returning an empty list", async () => {
  const {fetchImpl} = stubFetch({iceServers: [{urls: ["stun:stun.cloudflare.com:3478"]}]});
  await assert.rejects(
      () => fetchTurnIceServers("key-id", "api-token", {fetchImpl}),
      /no usable TURN relay/,
  );
});
