import { initializeTestEnvironment, type RulesTestEnvironment } from "@firebase/rules-unit-testing";

import { getRules } from "./rules.js";

/**
 * Start a rules test environment for one vendored ward.
 *
 * `firebase emulators:exec` sets `FIRESTORE_EMULATOR_HOST`, which the rules
 * unit testing library discovers automatically.
 */
export async function createTestEnvironment(name: string): Promise<RulesTestEnvironment> {
  return initializeTestEnvironment({
    projectId: name.toLowerCase(),
    firestore: { rules: getRules(name) },
  });
}
