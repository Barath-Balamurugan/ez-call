"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const {
  contactIndex,
  matchesContact,
  matchingProfileIds,
  registeredPhoneNumber,
} = require("../contact-match");

function profile(id, data) {
  return {id, data};
}

test("a contact saved in national format matches a profile with a country code", () => {
  const index = contactIndex(["098765 43210"]);

  assert.equal(matchesContact(index, "919876543210"), true);
});

test("formatting in the address book is ignored", () => {
  const index = contactIndex(["+91 (98765) 43-210"]);

  assert.equal(matchesContact(index, "919876543210"), true);
});

test("numbers that differ within the last ten digits do not match", () => {
  const index = contactIndex(["919876543211"]);

  assert.equal(matchesContact(index, "919876543210"), false);
});

test("numbers shorter than ten digits must match exactly", () => {
  const index = contactIndex(["4512345", "12345678"]);

  assert.equal(matchesContact(index, "4512345"), true);
  assert.equal(matchesContact(index, "112345678"), false);
});

test("empty, digitless, and absurdly long entries are ignored", () => {
  const index = contactIndex(["", null, "*#", "1".repeat(31)]);

  assert.equal(index.exact.size, 0);
  assert.equal(index.suffixes.size, 0);
});

test("the registered number prefers the normalized field", () => {
  assert.equal(
      registeredPhoneNumber("919876543210", {
        normalizedPhoneNumber: "15551234567",
        phoneNumber: "+44 20 7946 0000",
      }),
      "15551234567",
  );
});

test("legacy profiles fall back to the display number, then the document ID", () => {
  assert.equal(registeredPhoneNumber("ignored", {mobile: "+1 (555) 123-4567"}), "15551234567");
  assert.equal(registeredPhoneNumber("+91 98765 43210", {}), "919876543210");
  assert.equal(registeredPhoneNumber("no-digits", null), "");
});

test("numeric field values are read like strings", () => {
  assert.equal(registeredPhoneNumber("x", {phoneNumber: 15551234567}), "15551234567");
});

test("only profiles in the address book are returned", () => {
  const index = contactIndex(["9876543210", "+1 555 123 4567"]);
  const profiles = [
    profile("919876543210", {uid: "a", normalizedPhoneNumber: "919876543210"}),
    profile("15551234567", {uid: "b", normalizedPhoneNumber: "15551234567"}),
    profile("447700900000", {uid: "c", normalizedPhoneNumber: "447700900000"}),
  ];

  assert.deepEqual(matchingProfileIds(index, profiles, "caller"), [
    "919876543210",
    "15551234567",
  ]);
});

test("the caller's own profile is left out, including under a legacy uid field", () => {
  const index = contactIndex(["919876543210", "15551234567"]);
  const profiles = [
    profile("919876543210", {uid: "caller", normalizedPhoneNumber: "919876543210"}),
    profile("15551234567", {userId: "caller", normalizedPhoneNumber: "15551234567"}),
  ];

  assert.deepEqual(matchingProfileIds(index, profiles, "caller"), []);
});

test("an empty address book matches nothing", () => {
  const profiles = [profile("919876543210", {uid: "a"})];

  assert.deepEqual(matchingProfileIds(contactIndex([]), profiles, "caller"), []);
});
