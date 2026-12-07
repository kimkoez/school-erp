import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  resolve: { alias: { "@": path.resolve(__dirname, "src") } },
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    fileParallelism: false, // integration tests share one test database
    testTimeout: 30000,
    setupFiles: ["tests/setup-env.ts"],
  },
});
