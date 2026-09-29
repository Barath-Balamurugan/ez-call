"use strict";

// These alias lists mirror profileFromDocument in FirebaseCallRepository.java, which
// still accepts field names from older profile documents. Keep the two in step, or a
// contact the app would have shown silently stops matching.
const NORMALIZED_PHONE_FIELDS = [
  "normalizedPhoneNumber",
  "phoneNumberNormalized",
  "normalized_phone_number",
  "phoneNormalized",
  "phone_normalized",
];
const PHONE_FIELDS = [
  "phoneNumber",
  "phone",
  "phone_number",
  "mobile",
  "mobileNumber",
  "mobile_number",
  "contactNumber",
  "contact_number",
  "number",
];
const UID_FIELDS = ["uid", "userId", "user_id"];

// Only these fields are read during matching, so profile photos never leave Firestore.
const PROFILE_MATCH_FIELDS = [...NORMALIZED_PHONE_FIELDS, ...PHONE_FIELDS, ...UID_FIELDS];

const MAX_CONTACT_NUMBERS = 20_000;
// Longer than any dialable number, including international prefixes and extensions.
const MAX_CONTACT_DIGITS = 30;
const SUFFIX_LENGTH = 10;

function digitsOnly(value) {
  return String(value ?? "").replace(/[^0-9]/g, "");
}

function firstValue(data, fields) {
  for (const field of fields) {
    const value = String(data[field] ?? "").trim();
    if (value) {
      return value;
    }
  }
  return "";
}

/**
 * The number a profile is registered under, with the same fallbacks the app uses:
 * the normalized field, then the display number, then the document ID.
 */
function registeredPhoneNumber(documentId, data) {
  const profile = data || {};
  let registered = firstValue(profile, NORMALIZED_PHONE_FIELDS);
  if (!registered) {
    registered = digitsOnly(firstValue(profile, PHONE_FIELDS));
  }
  if (!registered) {
    registered = digitsOnly(documentId);
  }
  return digitsOnly(registered);
}

/**
 * Indexes one address book by exact number and by last ten digits, so a contact saved
 * in national format still matches a profile registered with its country code.
 */
function contactIndex(phoneNumbers) {
  const exact = new Set();
  const suffixes = new Set();
  for (const value of phoneNumbers) {
    const digits = digitsOnly(value);
    if (!digits || digits.length > MAX_CONTACT_DIGITS) {
      continue;
    }
    exact.add(digits);
    if (digits.length >= SUFFIX_LENGTH) {
      suffixes.add(digits.slice(-SUFFIX_LENGTH));
    }
  }
  return {exact, suffixes};
}

/** The rule DeviceContactNumbers.contains applies on the device. */
function matchesContact(index, registeredNumber) {
  const registered = digitsOnly(registeredNumber);
  if (!registered) {
    return false;
  }
  if (index.exact.has(registered)) {
    return true;
  }
  return registered.length >= SUFFIX_LENGTH
    && index.suffixes.has(registered.slice(-SUFFIX_LENGTH));
}

/**
 * IDs of the profiles in the caller's address book, excluding the caller's own.
 * The app still filters hidden and incomplete profiles when it reads each one.
 */
function matchingProfileIds(index, profiles, callerUid) {
  const ids = [];
  for (const {id, data} of profiles) {
    if (firstValue(data || {}, UID_FIELDS) === callerUid) {
      continue;
    }
    if (matchesContact(index, registeredPhoneNumber(id, data))) {
      ids.push(id);
    }
  }
  return ids;
}

module.exports = {
  MAX_CONTACT_NUMBERS,
  PROFILE_MATCH_FIELDS,
  contactIndex,
  matchesContact,
  matchingProfileIds,
  registeredPhoneNumber,
};
