import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { NextConfig } from "next";

/** Read once at build time so the title screen always shows package.json's version */
const { version } = JSON.parse(readFileSync(join(process.cwd(), "package.json"), "utf8")) as { version: string };

const nextConfig: NextConfig = {
  env: {
    NEXT_PUBLIC_APP_VERSION: version,
  },
  // yt-search (a browserify bundle) and the deps it require()s at runtime stay as
  // native Node requires, so file tracing ships them with /api/music/resolve.
  // Keep in step with preloadYtSearchDeps() in src/lib/music/ytSearch.ts.
  serverExternalPackages: ["yt-search", "cheerio", "dasu", "async.parallellimit", "jsonpath-plus", "human-time"],
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
