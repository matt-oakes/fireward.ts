/**
 * Expression behaviour against the emulator.
 *
 * Ported from upstream `integration/test/expressions.spec.ts`.
 */
import {
  assertFails,
  assertSucceeds,
  type RulesTestContext,
  type RulesTestEnvironment,
} from "@firebase/rules-unit-testing";
import { afterAll, afterEach, beforeAll, beforeEach, describe, it } from "vitest";

import { createTestEnvironment } from "../util/emulator.js";

const WARD_NAME = "expressions";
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

    it("succeeds write for 1==1 || 2==2", async () => {
      const data = {};
      await assertSucceeds(firestore.collection("a").doc(uid).set(data));
    });

    it('fails write for impossible "a"!="a" || "b"!="b"', async () => {
      const data = {};
      await assertFails(firestore.collection("b").doc(uid).set(data));
    });

    it("succeeds write for compound rule", async () => {
      const data = { test: "f" };
      await assertSucceeds(firestore.collection("c").doc(uid).set(data));
    });

    it("fails write for compound rule", async () => {
      const data = { test: "g" };
      await assertFails(firestore.collection("c").doc(uid).set(data));
    });

    it("succeeds write for indexed element [1,2,3][1]==2", async () => {
      const data = { test: "f" };
      await assertSucceeds(firestore.collection("d").doc(uid).set(data));
    });

    it("succeeds write for a function call", async () => {
      const data = { test: "f" };
      await assertSucceeds(firestore.collection("e").doc("hello").set(data));
    });

    it("succeeds write for a regex match", async () => {
      const data = { test: "f" };
      await assertSucceeds(firestore.collection("f").doc("hello").set(data));
    });
  });
});
