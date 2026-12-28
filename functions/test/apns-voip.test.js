"use strict";

const assert = require("node:assert/strict");
const {generateKeyPairSync, verify} = require("node:crypto");
const http2 = require("node:http2");
const test = require("node:test");
const {providerToken, sendVoipPush, voipRegistration} = require("../apns-voip");

const {privateKey, publicKey} = generateKeyPairSync("ec", {namedCurve: "P-256"});
const PEM = privateKey.export({type: "pkcs8", format: "pem"});
const TOKEN = "ab".repeat(32);
const DEVICE = {fcmToken: "fcm-1", voip: {token: TOKEN, environment: "sandbox", fcmToken: "fcm-1"}};

/** Stands in for Apple's push server and records what it received. */
async function withApple(respond, run) {
  const received = [];
  const server = http2.createServer();
  server.on("stream", (stream, headers) => {
    let body = "";
    stream.on("data", (chunk) => {
      body += chunk;
    });
    stream.on("end", () => {
      received.push({headers, body: JSON.parse(body)});
      respond(stream);
    });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    await run(`http://127.0.0.1:${server.address().port}`, received);
  } finally {
    server.close();
  }
}

function send(host, extra = {}) {
  return sendVoipPush(
      {token: TOKEN, environment: "sandbox"},
      {callId: "call-1"},
      1_800_000_000_000,
      {keyId: "KEY123", privateKey: PEM},
      {host, ...extra},
  );
}

test("an iPhone that is using the account is rung", () => {
  assert.deepEqual(voipRegistration(DEVICE), {token: TOKEN, environment: "sandbox"});
});

test("an old iPhone is not rung after another phone takes over the account", () => {
  assert.equal(voipRegistration({...DEVICE, fcmToken: "android-token"}), null);
});

test("devices without a usable call token fall back to a notification", () => {
  assert.equal(voipRegistration({fcmToken: "fcm-1"}), null);
  assert.equal(voipRegistration(undefined), null);
  assert.equal(voipRegistration({...DEVICE, voip: {...DEVICE.voip, token: "../x"}}), null);
  assert.equal(voipRegistration({...DEVICE, voip: {...DEVICE.voip, environment: "other"}}), null);
});

test("the provider token is signed the way Apple requires", () => {
  const [header, claims, signature] = providerToken("KEY-SIGN", PEM, 1_000_000).split(".");

  assert.deepEqual(JSON.parse(Buffer.from(header, "base64url")), {alg: "ES256", kid: "KEY-SIGN"});
  assert.deepEqual(JSON.parse(Buffer.from(claims, "base64url")), {iss: "4GYLNBV9SV", iat: 1000});
  assert.ok(verify(
      "sha256",
      Buffer.from(`${header}.${claims}`),
      {key: publicKey, dsaEncoding: "ieee-p1363"},
      Buffer.from(signature, "base64url"),
  ));
});

test("the provider token is reused, then renewed before it expires", () => {
  const first = providerToken("KEY-CACHE", PEM, 0);

  assert.equal(providerToken("KEY-CACHE", PEM, 44 * 60_000), first);
  assert.notEqual(providerToken("KEY-CACHE", PEM, 46 * 60_000), first);
});

test("a call push carries the headers Apple needs to ring the phone", async () => {
  await withApple((stream) => {
    stream.respond({":status": 200, "apns-id": "apple-id"});
    stream.end();
  }, async (host, received) => {
    assert.equal(await send(host), "apple-id");
    const {headers, body} = received[0];
    assert.equal(headers[":path"], `/3/device/${TOKEN}`);
    assert.equal(headers["apns-topic"], "com.canaanone.ezcall.voip");
    assert.equal(headers["apns-push-type"], "voip");
    assert.equal(headers["apns-expiration"], "1800000000");
    assert.match(headers.authorization, /^bearer [\w-]+\.[\w-]+\.[\w-]+$/);
    assert.deepEqual(body, {callId: "call-1"});
  });
});

test("a token Apple no longer recognizes is marked as dead", async () => {
  await withApple((stream) => {
    stream.respond({":status": 410});
    stream.end(JSON.stringify({reason: "Unregistered"}));
  }, async (host) => {
    await assert.rejects(send(host), (error) => error.deadToken === true && /Unregistered/.test(error.message));
  });
});

test("a server-side problem does not discard the phone's token", async () => {
  await withApple((stream) => {
    stream.respond({":status": 403});
    stream.end(JSON.stringify({reason: "InvalidProviderToken"}));
  }, async (host) => {
    await assert.rejects(send(host), (error) => error.deadToken === false);
  });
});

test("a push that Apple never answers fails instead of hanging", async () => {
  await withApple(() => {}, async (host) => {
    await assert.rejects(send(host, {timeoutMillis: 100}), /in time/);
  });
});

test("missing credentials fail before contacting Apple", async () => {
  await assert.rejects(
      sendVoipPush({token: TOKEN, environment: "sandbox"}, {}, 0, {keyId: "", privateKey: ""}),
      /key ID/,
  );
});
