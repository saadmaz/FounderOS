import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// Pinned so date maths gives the same answer on every machine and in CI.
process.env.TZ = "Asia/Colombo";

export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
      // The real package throws outside a React Server Components bundle.
      "server-only": fileURLToPath(new URL("./src/lib/__tests__/server-only-stub.ts", import.meta.url)),
    },
  },
  test: { include: ["src/**/*.test.ts"], environment: "node" },
});
