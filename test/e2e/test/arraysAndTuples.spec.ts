/**
 * The logic of allow rules in combination with type checks.
 *
 * Ported from upstream `integration/test/arraysAndTuples.spec.ts`. The
 * assertions are behavioural (`assertSucceeds`/`assertFails`), not rule text.
 */
import {
  assertFails,
  assertSucceeds,
  type RulesTestContext,
  type RulesTestEnvironment,
} from "@firebase/rules-unit-testing";
import { afterAll, afterEach, beforeAll, beforeEach, describe, it } from "vitest";

import { createTestEnvironment } from "../util/emulator.js";
import type { A, B, Booking } from "../wards/arraysAndTuples.js";

const WARD_NAME = "arraysAndTuples";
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

    it("succeeds saving a tuple", async () => {
      const a: A = {
        test: ["f", 3, "hello", { a: 1 }],
      };

      await assertSucceeds(firestore.collection("a").doc(uid).set(a));
    });

    it("fails saving a tuple with optionals that's too short", async () => {
      const x = {
        test: [1],
      };

      await assertFails(firestore.collection("b").doc(uid).set(x));
    });

    it("succeeds saving a tuple with optionals that's min len", async () => {
      const x: B = {
        test: [1, 2],
      };

      await assertSucceeds(firestore.collection("b").doc(uid).set(x));
    });

    it("succeeds saving a tuple with optionals that's full len", async () => {
      const x: B = {
        test: [1, 2, 3, 4],
      };

      await assertSucceeds(firestore.collection("b").doc(uid).set(x));
    });

    it("fails saving a tuple with optionals that's too long", async () => {
      const x = {
        test: [1, 2, 3, 4, 5],
      };

      await assertFails(firestore.collection("b").doc(uid).set(x));
    });

    it("saves and updates all custom type rule; issue #18", async () => {
      const x: Booking = {
        sessions: [{ dayOfWeek: 2 }],
      };

      await assertSucceeds(firestore.collection("book").doc(uid).set(x));
      x.sessions.push({ dayOfWeek: 33 });
      await assertSucceeds(firestore.collection("book").doc(uid).set(x));

      const y = {
        sessions: [{ dayOfWeek: 2 }, { dayOfWeek: 22 }, { dayOfWeek: 222 }],
      };

      await assertFails(firestore.collection("book").doc(uid).set(y));
    });
  });
});
