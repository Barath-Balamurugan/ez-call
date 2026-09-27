"use strict";

const CREDENTIAL_LIFETIME_SECONDS = 60 * 60;
const CREDENTIALS_ENDPOINT =
  "https://rtc.live.cloudflare.com/v1/turn/keys/{keyId}/credentials/generate-ice-servers";
// The Android client gives the whole ICE lookup a short budget before starting the
// call on STUN alone, so a hung request here must fail fast rather than sit.
const REQUEST_TIMEOUT_MILLIS = 5_000;

/**
 * Keeps only the relay entries from a Cloudflare ICE server response.
 *
 * Cloudflare leads its list with a credential-less STUN entry. The app supplies its
 * own STUN servers, and an entry without a username and credential cannot relay, so
 * anything that is not a usable turn:/turns: server is dropped here rather than
 * shipped to the client.
 */
function relayIceServers(payload) {
  const servers = payload && Array.isArray(payload.iceServers)
    ? payload.iceServers
    : [];

  const relays = [];
  for (const server of servers) {
    if (!server || typeof server !== "object") {
      continue;
    }
    const username = String(server.username || "").trim();
    const credential = String(server.credential || "").trim();
    if (!username || !credential) {
      continue;
    }
    const urls = (Array.isArray(server.urls) ? server.urls : [server.urls])
        .map((url) => String(url || "").trim())
        .filter((url) => /^turns?:/i.test(url));
    if (urls.length > 0) {
      relays.push({urls, username, credential});
    }
  }
  return relays;
}

/**
 * Mints short-lived TURN credentials for one call.
 *
 * Credentials are per-request and expire in an hour, so a leaked set is useless
 * shortly after it is issued. The API token never leaves the server.
 */
async function fetchTurnIceServers(keyId, apiToken, options = {}) {
  const id = String(keyId || "").trim();
  const token = String(apiToken || "").trim();
  if (!id || !token) {
    throw new Error("TURN credentials require a Cloudflare key ID and API token.");
  }

  const fetchImpl = options.fetchImpl || fetch;
  const ttl = Number(options.ttlSeconds || CREDENTIAL_LIFETIME_SECONDS);
  const response = await fetchImpl(CREDENTIALS_ENDPOINT.replace("{keyId}", id), {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ttl}),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MILLIS),
  });

  if (!response.ok) {
    // Never log or surface the body: it is an auth-bearing response.
    throw new Error(`Cloudflare rejected the TURN credential request (${response.status}).`);
  }

  const iceServers = relayIceServers(await response.json());
  if (iceServers.length === 0) {
    throw new Error("Cloudflare returned no usable TURN relay servers.");
  }
  return {
    iceServers,
    expiresAtSeconds: Math.floor(Date.now() / 1000) + ttl,
  };
}

module.exports = {
  CREDENTIAL_LIFETIME_SECONDS,
  fetchTurnIceServers,
  relayIceServers,
};
