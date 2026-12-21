import { defineConfig } from "vitest/config";

/** Needs the Firestore emulator, so it's separate from `npm test`. */
export default defineConfig({
  test: {
    include: ["tests/rules/**/*.test.ts"],
    environment: "node",
    fileParallelism: false,
    // The emulator is slow to answer its first requests.
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
});
