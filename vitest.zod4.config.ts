// Runs the test suite with `import { z } from "zod"` resolved to zod 4
// (installed as the `zod4` devDependency alias). Usage: `pnpm test:zod4`.
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: [{ find: /^zod$/, replacement: "zod4" }],
  },
  test: {
    setupFiles: ["./test/setup.zod4.ts"],
  },
});
