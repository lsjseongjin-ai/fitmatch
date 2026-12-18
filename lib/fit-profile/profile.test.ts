import { test } from "node:test";
import assert from "node:assert/strict";
import { createFitProfile, emptyProfile, fitProfileKey, parseFitProfile, profileDraft, profileSearchInputs, readFitProfile } from "./profile";

test("body data alone never invents garment measurements", () => {
  const draft = emptyProfile();
  draft.body = { heightCm: "175", weightKg: "70", shoeMm: "260" };
  const profile = createFitProfile(draft);
  assert.ok(profile);
  assert.equal(profileSearchInputs(profile), null);
});
test("only confirmed reference measurements are reusable; missing fields stay missing", () => {
  const draft = emptyProfile();
  draft.measurements = { ...draft.measurements, waist: "35", hip: "46", length: "99" };
  assert.equal(createFitProfile(draft), null);
  draft.confirmed = true;
  const profile = createFitProfile(draft);
  assert.ok(profile);
  const inputs = profileSearchInputs(profile);
  assert.equal(inputs?.waist?.valueCm, 35);
  assert.equal(inputs?.length?.valueCm, 99);
  assert.equal(inputs?.thigh, undefined);
  assert.deepEqual(profileDraft(profile), draft);
});
test("corrupt, unconfirmed and impossible measurements are rejected", () => {
  assert.equal(parseFitProfile({ version: 1, body: {}, measurementsCm: { waist: 35, hip: 45, length: 99 }, confirmed: false }), null);
  const draft = emptyProfile();
  draft.body.heightCm = "-1";
  assert.equal(createFitProfile(draft), null);
  assert.equal(readFitProfile({ getItem: () => "invalid" }), null);
});
test("local profile round trip uses isolated storage key", () => {
  const draft = emptyProfile(); draft.body.heightCm = "175";
  const profile = createFitProfile(draft);
  assert.deepEqual(readFitProfile({ getItem(key) { assert.equal(key, fitProfileKey); return JSON.stringify(profile); } }), profile);
});
