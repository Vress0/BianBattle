import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// Unit tests for server-side logic (AI judge, debate engine, …).
// Tests never call real LLM APIs or Supabase: providers and stores are
// injected fakes. Real-provider checks are manual (see test reports).
export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
      // Next.js resolves "server-only" internally (build fails if a client
      // bundle imports it). Under Vitest it is a no-op.
      "server-only": fileURLToPath(
        new URL("./node_modules/next/dist/compiled/server-only/empty.js", import.meta.url)
      ),
    },
  },
  test: {
    environment: "node",
    // `pnpm test` never touches real services. Opt-in live AI evaluations
    // (*.live.test.ts, real Gemini quota) run only via `pnpm test:live`.
    include: process.env.RUN_LIVE_AI_TESTS === "1" ? ["src/**/*.live.test.ts"] : ["src/**/*.test.ts"],
    exclude: process.env.RUN_LIVE_AI_TESTS === "1" ? ["node_modules/**"] : ["node_modules/**", "src/**/*.live.test.ts"],
    // Guard against a test accidentally picking up real credentials.
    env: {
      GEMINI_API_KEY: "",
      AI_JUDGE_PROVIDER: "",
    },
  },
});
