"use strict";

const {createHash} = require("node:crypto");

/**
 * Both alerts for a call share this ID, so iOS replaces "Incoming video call" with
 * "Missed video call". Hashed because Apple allows 64 bytes and call IDs can be longer.
 */
function callCollapseId(callId) {
  return createHash("sha256").update(String(callId || "")).digest("hex");
}

function incomingCallApns(callId, callerName, nowMillis) {
  return {
    headers: {
      "apns-priority": "10",
      "apns-push-type": "alert",
      "apns-expiration": String(Math.floor(nowMillis / 1000) + 120),
      "apns-collapse-id": callCollapseId(callId),
    },
    payload: {
      aps: {
        alert: {
          title: "Incoming video call",
          body: `${callerName} is calling`,
        },
        sound: "default",
        category: "INCOMING_CALL",
      },
    },
  };
}

/** Silent, and without the INCOMING_CALL category so it offers no Answer or Decline. */
function missedCallApns(callId, callerName) {
  return {
    headers: {
      "apns-priority": "10",
      "apns-push-type": "alert",
      "apns-collapse-id": callCollapseId(callId),
    },
    payload: {
      aps: {
        alert: {
          title: "Missed video call",
          body: `${callerName} called`,
        },
      },
    },
  };
}

module.exports = {
  callCollapseId,
  incomingCallApns,
  missedCallApns,
};
