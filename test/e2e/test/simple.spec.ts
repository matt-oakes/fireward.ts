/**
 * Simple authenticated and unauthenticated behaviour.
 *
 * Ported from upstream `integration/test/simple.spec.ts`.
 */
import {
  assertFails,
  assertSucceeds,
  type RulesTestContext,
  type RulesTestEnvironment,
} from "@firebase/rules-unit-testing";
import { afterAll, afterEach, beforeAll, beforeEach, describe, it } from "vitest";

import { createTestEnvironment } from "../util/emulator.js";
import type { User } from "../wards/simple.js";

const WARD_NAME = "simple";
const uid = "123";

let testEnv: RulesTestEnvironment;
let firestore: ReturnType<RulesTestContext["firestore"]>;

beforeAll(async () => {
  testEnv = await createTestEnvironment(WARD_NAME);
});

afterAll(async () => {
  await testEnv.cleanup();
});

afterEach(async () => {
  await testEnv.clearFirestore();
});

describe(WARD_NAME, () => {
  describe("authenticated", () => {
    beforeEach(() => {
      const app = testEnv.authenticatedContext(uid, {});
      firestore = app.firestore();
    });

    it("succeeds update", async () => {
      const user: User = { name: { first: "Fire", last: "Ward" } };
      await firestore.collection("users").doc(uid).set(user);
      const u2: User = { name: "FireWard" };
      await assertSucceeds(firestore.collection("users").doc(uid).set(u2));
    });
  });

  describe("un-authenticated", () => {
    beforeEach(() => {
      const app = testEnv.unauthenticatedContext();
      firestore = app.firestore();
    });

    it("succeeds read", async () => {
      await assertSucceeds(firestore.collection("users").doc("123").get());
    });

    it("succeeds create", async () => {
      const user: User = { name: { first: "Fire", last: "Ward" } };
      await firestore.collection("users").add(user);
    });

    it("fails update", async () => {
      const user: User = { name: { first: "Fire", last: "Ward" } };
      const ref = await firestore.collection("users").add(user);
      const u2: User = { name: "FireWard" };
      await assertFails(firestore.collection("users").doc(ref.id).set(u2));
    });
  });
});
