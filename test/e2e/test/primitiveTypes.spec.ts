/**
 * Primitive, literal, timestamp, geopoint, and quoted-name behaviour.
 *
 * Ported from upstream `integration/test/primitiveTypes.spec.ts`.
 */
import {
  assertFails,
  assertSucceeds,
  type RulesTestContext,
  type RulesTestEnvironment,
} from "@firebase/rules-unit-testing";
import { GeoPoint } from "firebase/firestore";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { createTestEnvironment } from "../util/emulator.js";
import type {
  AnyTest,
  GeoTest,
  ListTest,
  LitTest,
  MapTest,
  OptListTest,
  QuotedTest,
  TimestampTest,
} from "../wards/primitiveTypes.js";
import { isGeoPoint, isTimestamp } from "../wards/primitiveTypes.js";

const WARD_NAME = "primitiveTypes";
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
    it("succeeds saving a list primitive field", async () => {
      const a: ListTest = { test: "abcabcabcabcabcabcabcabcabcabcabcabc".split("") };
      await assertSucceeds(firestore.collection("list").doc(uid).set(a));
      const b: ListTest = { test: "bb".split("") };
      await assertSucceeds(firestore.collection("list").doc(uid).set(b));
    });

    it("succeeds creating an optional list primitive field", async () => {
      const a: OptListTest = {};
      await assertSucceeds(firestore.collection("olist").doc(uid).set(a));
      const b: OptListTest = { test: "bb".split("") };
      await assertSucceeds(firestore.collection("olist").doc(uid).set(b));
    });

    it("succeeds uncreating an optional list primitive field", async () => {
      const a: OptListTest = { test: "bb".split("") };
      await assertSucceeds(firestore.collection("olist").doc(uid).set(a));
      const b: OptListTest = {};
      await assertSucceeds(firestore.collection("olist").doc(uid).set(b));
    });

    it("succeeds saving a map primitive field", async () => {
      const a: MapTest = { test: { a: 1, b: "2", c: true } };
      await assertSucceeds(firestore.collection("map").doc(uid).set(a));
      const b: MapTest = { test: { a: 1.1, b: "2.7", c: [1, 2, 3] } };
      await assertSucceeds(firestore.collection("map").doc(uid).set(b));
    });

    it("succeeds saving number, string and boolean into any type", async () => {
      const x: AnyTest = {
        test: 123,
      };
      await assertSucceeds(firestore.collection("any").doc(uid).set(x));
      x.test = true;
      await assertSucceeds(firestore.collection("any").doc(uid).set(x));
      x.test = "fireward is like an impenetrable wall";
      await assertSucceeds(firestore.collection("any").doc(uid).set(x));
      const xx = await firestore.collection("any").doc(uid).get();
      if (x.test !== xx.data()?.test) {
        throw new Error("Any item did not properly save.");
      }
    });

    describe("Literal Types", () => {
      let x: LitTest;

      beforeEach(() => {
        x = {
          numTest: 123,
          boolTest: false,
          mixTest: 123,
          strTest: "you",
        };
      });

      it("succeeds saving a map of literal types", async () => {
        await assertSucceeds(firestore.collection("literal").doc(uid).set(x));
        x.numTest = 234;
        x.mixTest = "hello";
        x.strTest = "me";
        await assertSucceeds(firestore.collection("literal").doc(uid).set(x));
      });

      it("fails saving an unmatched number", async () => {
        // @ts-ignore upstream deliberately writes a value outside the literal union
        x.numTest = 111;
        await assertFails(firestore.collection("literal").doc(uid).set(x));
      });

      it("fails saving an unmatched string", async () => {
        // @ts-ignore upstream deliberately writes a value outside the literal union
        x.strTest = "x";
        await assertFails(firestore.collection("literal").doc(uid).set(x));
      });

      it("fails saving an unmatched boolean", async () => {
        // @ts-ignore upstream deliberately writes a value outside the literal union
        x.boolTest = true;
        await assertFails(firestore.collection("literal").doc(uid).set(x));
      });
    });

    describe("WardTimestamp", () => {
      it("typechecks by isTimestamp", async () => {
        const x: TimestampTest = {
          test: new Date(),
        };
        await assertSucceeds(firestore.collection("time").doc(uid).set(x));
        const xx = await firestore.collection("time").doc(uid).get();
        const data = xx.data();
        const y: unknown = data && data.test;
        if (!isTimestamp(y)) {
          throw new Error(`Expected a WardTimestamp but got ${JSON.stringify(y, null, "  ")}`);
        }
        if (!y.nanoseconds) {
          throw new Error("No nanoseconds? What a strange coincidence. Re-run the test.");
        }
      });
    });

    describe("WardGeoPoint", () => {
      it("typechecks a geopoint", async () => {
        // The committed upstream snapshot predates the `type` field that
        // modern `GeoPoint.toJSON()` returns. The runtime shape still satisfies
        // `isGeoPoint`; the cast only bridges the stale generated type.
        const x: GeoTest = {
          test: new GeoPoint(1, 1) as unknown as GeoTest["test"],
        };
        if (!isGeoPoint(x.test)) {
          throw new Error("A correct GeoPoint didn't typecheck");
        }
        await assertSucceeds(firestore.collection("geo").doc(uid).set(x));
        const xx = await firestore.collection("geo").doc(uid).get();
        const data = xx.data();
        const y: unknown = data && data.test;
        if (!isGeoPoint(y)) {
          throw new Error(`Expected a WardGeoPoint but got ${JSON.stringify(y, null, "  ")}`);
        }
        if (y.latitude !== x.test.latitude) {
          throw new Error("Geopoint.latitude did not save correctly");
        }
      });
    });

    describe("Quoted property names", () => {
      it("reads/writes Japanese, as well as non-word characters", async () => {
        const x: QuotedTest = {
          "ハロー・ワールド": "hello world",
          abc: {
            "..-": { "]": 123 },
          },
        };
        await assertSucceeds(firestore.collection("quoted").doc(uid).set(x));
        const xx = await firestore.collection("quoted").doc(uid).get();
        expect(xx.data()).toEqual(x);
      });
    });
  });
});
