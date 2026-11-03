/**
 * Optional field behaviour against the emulator.
 *
 * Ported from upstream `integration/test/optionalTypes.spec.ts`.
 */
import {
  assertFails,
  assertSucceeds,
  type RulesTestContext,
  type RulesTestEnvironment,
} from "@firebase/rules-unit-testing";
import { afterAll, afterEach, beforeAll, beforeEach, describe, it } from "vitest";

import { createTestEnvironment } from "../util/emulator.js";
import type { OptionalTypesExample as Test } from "../wards/optionalTypes.js";

const WARD_NAME = "optionalTypes";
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

    it("succeeds on empty object", async () => {
      const v: Test = {};
      await assertSucceeds(firestore.collection("example").doc("x").set(v));
    });

    it("succeeds on string", async () => {
      const v: Test = { str: "abc" };
      await assertSucceeds(firestore.collection("example").doc("x").set(v));
    });

    it("succeeds on a number", async () => {
      const v: Test = { num: 123 };
      await assertSucceeds(firestore.collection("example").doc("x").set(v));
    });

    it("succeeds on a nested with missing optional property", async () => {
      const v: Test = { sub: { first: "Fire" } };
      await assertSucceeds(firestore.collection("example").doc("x").set(v));
    });

    it("succeeds on a nested with optional property present", async () => {
      const v: Test = { sub: { first: "Fire", last: "Ward" } };
      await assertSucceeds(firestore.collection("example").doc("x").set(v));
    });

    it("fails on nothing but extra properties", async () => {
      const v = { z: 123 };
      await assertFails(firestore.collection("example").doc("x").set(v));
    });

    it("fails on extra property with expected property", async () => {
      const v: Test & { z: number } = { z: 123, str: "123" };
      await assertFails(firestore.collection("example").doc("x").set(v));
    });
  });
});
