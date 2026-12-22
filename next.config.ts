import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Cache Components is left off on purpose: with it, an address that is not in the catalogue streams a
  // "not found" page with status 200. This site needs a real 404 there, which `dynamicParams = false` gives.
  // PGlite ships WASM and must not be bundled into the server build.
  serverExternalPackages: ["@electric-sql/pglite"],
};

export default nextConfig;
