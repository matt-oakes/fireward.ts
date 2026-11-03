/**
 * The logic of allow rules in combination with type checks.
 *
 * Ported from upstream `integration/test/const.spec.ts`. `const` still means
 * write-once (FW302 warns but compiles, D13).
 */
import {
  assertFails,
  assertSucceeds,
  type RulesTestContext,
  type RulesTestEnvironment,
} from "@firebase/rules-unit-testing";
import { afterAll, afterEach, beforeAll, beforeEach, describe, it } from "vitest";

import { createTestEnvironment } from "../util/emulator.js";
import type { BoolTest, FloatTest, IntTest, MapTest, OptTest, StrTest } from "../wards/const.js";

const WARD_NAME = "const";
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

    it("fails updating of const str", async () => {
      const a: StrTest = { test: "123", name: "Ward" };
      await firestore.collection("str").doc(uid).set(a);
      const b: StrTest = { test: "234", name: "Ward" };
      await assertFails(firestore.collection("str").doc(uid).set(b));
    });

    it("succeeds update if const str is the same", async () => {
      const a: StrTest = { test: "123", name: "Ward" };
      await firestore.collection("str").doc(uid).set(a);
      const b: StrTest = { test: "123", name: "Fire" };
      await assertSucceeds(firestore.collection("str").doc(uid).set(b));
    });

    it("fails updating of const int", async () => {
      const a: IntTest = { test: 123, name: "Ward" };
      await firestore.collection("int").doc(uid).set(a);
      const b: IntTest = { test: 234, name: "Ward" };
      await assertFails(firestore.collection("int").doc(uid).set(b));
    });

    it("succeeds update if const int is the same", async () => {
      const a: IntTest = { test: 123, name: "Ward" };
      await firestore.collection("int").doc(uid).set(a);
      const b: IntTest = { test: 123, name: "Fire" };
      await assertSucceeds(firestore.collection("int").doc(uid).set(b));
    });

    it("fails updating of const float", async () => {
      const a: FloatTest = { test: 123.5, name: "Ward" };
      await firestore.collection("float").doc(uid).set(a);
      const b: FloatTest = { test: 234.1, name: "Ward" };
      await assertFails(firestore.collection("float").doc(uid).set(b));
    });

    it("succeeds update if const float is the same", async () => {
      const a: FloatTest = { test: 123.5, name: "Ward" };
      await firestore.collection("float").doc(uid).set(a);
      const b: FloatTest = { test: 123.5, name: "Fire" };
      await assertSucceeds(firestore.collection("float").doc(uid).set(b));
    });

    it("fails updating of const bool", async () => {
      const a: BoolTest = { test: true, name: "Ward" };
      await firestore.collection("bool").doc(uid).set(a);
      const b: BoolTest = { test: false, name: "Ward" };
      await assertFails(firestore.collection("bool").doc(uid).set(b));
    });

    it("succeeds update if const bool true is the same", async () => {
      const a: BoolTest = { test: true, name: "Ward" };
      await firestore.collection("bool").doc(uid).set(a);
      const b: BoolTest = { test: true, name: "Fire" };
      await assertSucceeds(firestore.collection("bool").doc(uid).set(b));
    });

    it("succeeds update if const bool false is the same", async () => {
      const a: BoolTest = { test: false, name: "Ward" };
      await firestore.collection("bool").doc(uid).set(a);
      const b: BoolTest = { test: false, name: "Fire" };
      await assertSucceeds(firestore.collection("bool").doc(uid).set(b));
    });

    it("fails updating of const map", async () => {
      const a: MapTest = { test: { a: 1 }, name: "Ward" };
      await firestore.collection("map").doc(uid).set(a);
      const b: MapTest = { test: { a: 2 }, name: "Ward" };
      await assertFails(firestore.collection("map").doc(uid).set(b));
    });

    it("succeeds update if const map is the same", async () => {
      const a: MapTest = { test: { a: 1 }, name: "Ward" };
      await firestore.collection("map").doc(uid).set(a);
      const b: MapTest = { test: { a: 1 }, name: "Fire" };
      await assertSucceeds(firestore.collection("map").doc(uid).set(b));
    });

    it("fails updating of optional const string", async () => {
      const a: OptTest = { test: "123", name: "Ward" };
      await firestore.collection("opt").doc(uid).set(a);
      const b: OptTest = { test: "234", name: "Ward" };
      await assertFails(firestore.collection("opt").doc(uid).set(b));
    });

    it("succeeds update if const opt is the same", async () => {
      const a: OptTest = { test: "123", name: "Ward" };
      await firestore.collection("opt").doc(uid).set(a);
      const b: OptTest = { test: "123", name: "Fire" };
      await assertSucceeds(firestore.collection("opt").doc(uid).set(b));
    });

    it("succeeds update if const opt was missing the first time", async () => {
      const a: OptTest = { name: "Ward" };
      await firestore.collection("opt").doc(uid).set(a);
      const b: OptTest = { test: "123", name: "Fire" };
      await assertSucceeds(firestore.collection("opt").doc(uid).set(b));
    });
  });
});
