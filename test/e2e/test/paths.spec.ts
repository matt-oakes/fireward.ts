/**
 * Path expressions and function calls against the emulator.
 *
 * Ported from upstream `integration/test/paths.spec.ts`.
 */
import {
  assertFails,
  assertSucceeds,
  type RulesTestContext,
  type RulesTestEnvironment,
} from "@firebase/rules-unit-testing";
import { afterAll, afterEach, beforeAll, describe, it } from "vitest";

import { createTestEnvironment } from "../util/emulator.js";

const WARD_NAME = "paths";
const uid = "123";

let testEnv: RulesTestEnvironment;
let firestore: ReturnType<RulesTestContext["firestore"]>;

beforeAll(async () => {
  testEnv = await createTestEnvironment(WARD_NAME);
  const app = testEnv.authenticatedContext(uid, {});
  firestore = app.firestore();
});

afterAll(async () => {
  await testEnv.cleanup();
});

afterEach(async () => {
  await testEnv.clearFirestore();
});

describe(WARD_NAME, () => {
  describe("authenticated", () => {
    it("allows a complex exists condition", async () => {
      await firestore.collection("refz").doc("qq").set({});
      await assertSucceeds(firestore.collection("exists").doc("refz").set({}));
    });

    it("allows read when condition uses function with custom let bindings", async () => {
      const ref = firestore.collection("testTrueFunc").doc("x");
      await ref.set({});
      await assertSucceeds(ref.get());
    });

    it("denies read when condition uses function with custom let bindings", async () => {
      const ref = firestore.collection("testFalseFunc").doc("x");
      await ref.set({});
      await assertFails(ref.get());
    });
  });
});
