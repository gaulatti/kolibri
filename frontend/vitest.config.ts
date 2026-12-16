import { defineConfig } from "vitest/config";

// Unit tests run without the React Router build plugin, which needs a dev server preamble.
export default defineConfig({
  resolve: {
    alias: [
      {
        find: "../core.js",
        replacement: "@gaulatti/bleecker/core",
      },
    ],
    tsconfigPaths: true,
  },
  test: {
    environment: "jsdom",
    include: ["app/**/*.test.{ts,tsx}"],
    setupFiles: ["./test/setup.ts"],
  },
});
