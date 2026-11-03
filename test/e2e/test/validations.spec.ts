/**
 * Data validation expressions against the emulator.
 *
 * Ported from upstream `integration/test/validations.spec.ts`.
 */
import {
  assertFails,
  assertSucceeds,
  type RulesTestContext,
  type RulesTestEnvironment,
} from "@firebase/rules-unit-testing";
import { afterAll, afterEach, beforeAll, beforeEach, describe, it } from "vitest";

import { createTestEnvironment } from "../util/emulator.js";
import type { Pilot } from "../wards/validations.js";

const WARD_NAME = "validations";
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

    it("succeeds saving a validated record", async () => {
      const p: Pilot = {
        experience: 5,
        name: "Capt. Rex Kramer",
      };
      await assertSucceeds(firestore.collection("pilots").doc(uid).set(p));
    });

    it("fails saving a with data validation", async () => {
      const p: Pilot = {
        experience: 3,
        name: "Capt. Rex Kramer",
      };
      await assertFails(firestore.collection("pilots").doc(uid).set(p));
    });

    it("fails saving a with data and prev comparison validation", async () => {
      const p1: Pilot = {
        experience: 5,
        name: "Capt. Rex Kramer",
      };
      await assertSucceeds(firestore.collection("pilots").doc(uid).set(p1));
      const p2: Pilot = {
        experience: 4,
        name: "Capt. Rex Kramer",
      };
      await assertFails(firestore.collection("pilots").doc(uid).set(p2));
    });

    it("succeeds saving a with data and prev comparison validation", async () => {
      const p1: Pilot = {
        experience: 5,
        name: "Capt. Kramer",
      };
      await assertSucceeds(firestore.collection("pilots").doc(uid).set(p1));
      const p2: Pilot = {
        experience: 5,
        name: "Capt. Rex Kramer",
      };
      await assertSucceeds(firestore.collection("pilots").doc(uid).set(p2));
    });

    it("fails for Otto", async () => {
      const p1: Pilot = {
        experience: 5,
        name: "Otto",
      };
      await assertFails(firestore.collection("pilots").doc(uid).set(p1));
    });

    it("Capt. Clarence Oveur fails to return", async () => {
      const p1: Pilot = {
        experience: 5,
        name: "Capt. Clarence Oveur",
      };
      await assertSucceeds(firestore.collection("pilots").doc(uid).set(p1));
    });
  });
});
