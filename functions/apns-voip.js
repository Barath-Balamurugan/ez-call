"use strict";

const {createPrivateKey, sign} = require("node:crypto");
const http2 = require("node:http2");

const TEAM_ID = "4GYLNBV9SV";
const TOPIC = "com.canaanone.ezcall.voip";
const HOSTS = {
  production: "https://api.push.apple.com",
  sandbox: "https://api.sandbox.push.apple.com",
};
// Apple rejects provider tokens older than an hour, and refreshes under 20 minutes apart.
const PROVIDER_TOKEN_LIFETIME_MILLIS = 45 * 60_000;
const REQUEST_TIMEOUT_MILLIS = 5_000;
// The token no longer belongs to an installed copy of the app.
const DEAD_TOKEN_REASONS = new Set(["BadDeviceToken", "Unregistered", "DeviceTokenNotForTopic"]);

let cachedToken = null;

/**
 * The call-push registration of the iPhone currently using an account, or null.
 *
 * Android and iOS share one device document and Android leaves the voip field alone, so
 * it only counts while it was saved alongside the document's current messaging token.
 */
function voipRegistration(device) {
  const voip = device && device.voip;
  if (!voip || !device.fcmToken || voip.fcmToken !== device.fcmToken) {
    return null;
  }
  if (!/^[0-9a-f]{64,200}$/i.test(String(voip.token || "")) || !HOSTS[voip.environment]) {
    return null;
  }
  return {token: voip.token, environment: voip.environment};
}

function providerToken(keyId, privateKey, nowMillis = Date.now()) {
  if (cachedToken && cachedToken.keyId === keyId &&
      nowMillis - cachedToken.issuedAt < PROVIDER_TOKEN_LIFETIME_MILLIS) {
    return cachedToken.value;
  }
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const unsigned = `${encode({alg: "ES256", kid: keyId})}.` +
    encode({iss: TEAM_ID, iat: Math.floor(nowMillis / 1000)});
  const signature = sign("sha256", Buffer.from(unsigned), {
    key: createPrivateKey(privateKey),
    dsaEncoding: "ieee-p1363",
  });
  const value = `${unsigned}.${signature.toString("base64url")}`;
  cachedToken = {keyId, issuedAt: nowMillis, value};
  return value;
}

/**
 * Makes an iPhone ring like a phone call. FCM cannot send this kind of push, so it goes
 * to Apple directly. Rejects with an error whose `deadToken` says to forget the token.
 */
async function sendVoipPush({token, environment}, payload, expiresAtMillis, credentials, options = {}) {
  const keyId = String(credentials.keyId || "").trim();
  const privateKey = String(credentials.privateKey || "").trim();
  if (!keyId || !privateKey) {
    throw new Error("Call pushes require an APNs key ID and private key.");
  }
  const authorization = `bearer ${providerToken(keyId, privateKey)}`;
  const client = http2.connect(options.host || HOSTS[environment]);
  try {
    return await new Promise((resolve, reject) => {
      client.on("error", reject);
      const request = client.request({
        ":method": "POST",
        ":path": `/3/device/${token}`,
        authorization,
        "apns-topic": TOPIC,
        "apns-push-type": "voip",
        "apns-priority": "10",
        "apns-expiration": String(Math.floor(expiresAtMillis / 1000)),
      });
      let status = 0;
      let apnsId = "";
      let body = "";
      request.setEncoding("utf8");
      request.setTimeout(options.timeoutMillis || REQUEST_TIMEOUT_MILLIS, () => {
        request.close(http2.constants.NGHTTP2_CANCEL);
        reject(new Error("Apple did not respond to the call push in time."));
      });
      request.on("error", reject);
      request.on("response", (headers) => {
        status = headers[":status"];
        apnsId = String(headers["apns-id"] || "");
      });
      request.on("data", (chunk) => {
        body += chunk;
      });
      request.on("end", () => {
        if (status === 200) {
          resolve(apnsId);
          return;
        }
        let reason = "";
        try {
          reason = String(JSON.parse(body).reason || "");
        } catch {
          // Not JSON: the status alone has to do.
        }
        const error = new Error(`Apple rejected the call push (${status} ${reason}).`);
        error.deadToken = status === 410 || DEAD_TOKEN_REASONS.has(reason);
        reject(error);
      });
      request.end(JSON.stringify(payload));
    });
  } finally {
    client.close();
  }
}

module.exports = {
  providerToken,
  sendVoipPush,
  voipRegistration,
};
