import { resolve } from "node:path"
import tailwindcss from "@tailwindcss/vite"
import react from "@vitejs/plugin-react"
import { viteSingleFile } from "vite-plugin-singlefile"
import { defineConfig } from "vitest/config"

// The built page is one file and fetches nothing. The one thing from outside is YouTube's player,
// in its own frame, once Play is pressed. The policy makes the browser hold the page to that.
const CSP =
  "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src data:; connect-src 'self'; frame-src https://www.youtube-nocookie.com"

export default defineConfig({
  base: "./",
  plugins: [
    react(),
    tailwindcss(),
    viteSingleFile(),
    {
      name: "lock-csp",
      apply: "build",
      // Written as text: Vite's tag helper would turn the quotes into entities.
      transformIndexHtml: (html) =>
        html.replace(
          "<head>",
          `<head>\n    <meta http-equiv="Content-Security-Policy" content="${CSP}" />`
        ),
    },
  ],
  resolve: {
    alias: {
      "@": resolve(import.meta.dirname, "./src"),
    },
  },
  // The extension's files live beside the panel; its test reads them as text.
  server: { fs: { allow: [".", "../app/extension"] } },
  test: {
    environment: "jsdom",
    setupFiles: ["src/test/setup.ts"],
    // The suites type into real components. On a Mac short of memory, side by side they starve each other:
    // one file at a time, and a test may take its minute.
    fileParallelism: false,
    // The motion file's test reads its rules as text.
    css: { include: [/motion\.css/] },
    testTimeout: 60_000,
  },
})
