import type {
  NextConfig
} from "next";

const nextConfig: NextConfig = {
  output: "export",
  trailingSlash: true,
  images: {
    unoptimized: true
  },
  turbopack: {
    resolveAlias: {
      // src/ is also built by tsc for Electron (ESM, needs ".js" specifiers).
      // Turbopack has no .js -> .ts mapping, so point this one shared
      // runtime import at its TypeScript source.
      "./overlay-fonts.js": "../src/overlay-fonts.ts"
    }
  }
};

export default nextConfig;
