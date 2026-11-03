/**
 * The logic of allow rules in combination with type checks.
 *
 * Ported from upstream `integration/test/logic.spec.ts`.
 */
import {
  assertFails,
  assertSucceeds,
  type RulesTestContext,
  type RulesTestEnvironment,
} from "@firebase/rules-unit-testing";
import { afterAll, afterEach, beforeAll, beforeEach, describe, it } from "vitest";

import { createTestEnvironment } from "../util/emulator.js";
import type { User } from "../wards/logic.js";

const WARD_NAME = "logic";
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

    it("fails update if auth.uid!=param.uid", async () => {
      const user: User = { name: { first: "Fire", last: "Ward" } };
      await firestore.collection("users").doc("x").set(user);
      const u2: User = { name: "FireWard" };
      await assertFails(firestore.collection("users").doc("x").set(u2));
    });

    it("fails delete because delete rule is not specified", async () => {
      const user: User = { name: "The Warden" };
      await firestore.collection("users").doc(uid).set(user);
      await assertFails(firestore.collection("users").doc(uid).delete());
    });

    it("allows read of a directive without a body", async () => {
      await assertSucceeds(firestore.collection("dir").doc(uid).get());
    });

    it("denies write of a directive with 'false' body", async () => {
      await assertFails(firestore.collection("dir").doc(uid).set({}));
    });
  });
});
