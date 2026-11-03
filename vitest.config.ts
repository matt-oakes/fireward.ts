import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    passWithNoTests: true,
    projects: [
      {
        test: {
          name: "unit",
          include: ["test/unit/**/*.spec.ts"],
          environment: "node",
        },
      },
      {
        test: {
          name: "parity",
          include: ["test/parity/**/*.spec.ts"],
          environment: "node",
        },
      },
    ],
  },
});
