"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const {after, before, beforeEach, describe, test} = require("node:test");
const {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
} = require("@firebase/rules-unit-testing");
const {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  setDoc,
  where,
} = require("firebase/firestore");

const RULES_PATH = path.join(__dirname, "..", "..", "firestore.rules");
const ALICE = {uid: "alice", phone: "919876543210"};
const BOB = {uid: "bob", phone: "15551234567"};

// `npm test` also discovers this file; it only runs under the emulator.
const skip = !process.env.FIRESTORE_EMULATOR_HOST && "needs the emulator: npm run test:rules";

describe("users collection", {skip}, () => {
  let env;

  before(async () => {
    env = await initializeTestEnvironment({
      projectId: "demo-ez-call",
      firestore: {rules: fs.readFileSync(RULES_PATH, "utf8")},
    });
  });

  after(async () => {
    await env.cleanup();
  });

  beforeEach(async () => {
    await env.clearFirestore();
    await env.withSecurityRulesDisabled(async (context) => {
      const db = context.firestore();
      for (const user of [ALICE, BOB]) {
        await setDoc(doc(db, "users", user.phone), {
          uid: user.uid,
          displayName: user.uid,
          phoneNumber: `+${user.phone}`,
          normalizedPhoneNumber: user.phone,
        });
      }
    });
  });

  function firestoreAs(uid) {
    return env.authenticatedContext(uid).firestore();
  }

  test("a signed-in user can read a profile by its number", async () => {
    await assertSucceeds(getDoc(doc(firestoreAs(ALICE.uid), "users", BOB.phone)));
  });

  test("a signed-in user cannot list every profile", async () => {
    await assertFails(getDocs(collection(firestoreAs(ALICE.uid), "users")));
  });

  test("the app's own-profile query is allowed", async () => {
    // Same query as FirebaseCallRepository.fetchAndCacheProfileForCurrentUser.
    const users = collection(firestoreAs(ALICE.uid), "users");
    const snapshot = await assertSucceeds(
        getDocs(query(users, where("uid", "==", ALICE.uid), limit(1))),
    );
    assert.equal(snapshot.size, 1);
    assert.equal(snapshot.docs[0].id, ALICE.phone);
  });

  test("a query for someone else's uid is refused", async () => {
    const users = collection(firestoreAs(ALICE.uid), "users");
    await assertFails(getDocs(query(users, where("uid", "==", BOB.uid))));
  });

  test("a query by phone number is refused", async () => {
    const users = collection(firestoreAs(ALICE.uid), "users");
    await assertFails(getDocs(query(users, where("normalizedPhoneNumber", "==", BOB.phone))));
  });

  test("a signed-out read is refused", async () => {
    const db = env.unauthenticatedContext().firestore();
    await assertFails(getDoc(doc(db, "users", BOB.phone)));
  });
});
