import path from "node:path";
import { defineConfig } from "vitest/config";

const root = import.meta.dirname;

export default defineConfig({
  resolve: {
    alias: {
      "@": path.resolve(root, "src"),
      // Next turns "server-only" into a build error in the browser. Tests run on the server, so they use its empty half.
      "server-only": path.resolve(root, "node_modules/server-only/empty.js"),
    },
  },
  test: { environment: "node", include: ["src/**/*.test.ts", "supabase/**/*.test.ts"] },
});
