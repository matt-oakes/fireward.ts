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
          name: "backwards-compatibility",
          include: ["test/backwards-compatibility/**/*.spec.ts"],
          environment: "node",
        },
      },
    ],
  },
});
