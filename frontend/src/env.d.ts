/// <reference types="vite/client" />

interface ImportMetaEnv {
  // Backend on another origin, e.g. http://localhost:3000. Unset = same
  // origin (/api through the dev proxy or a reverse proxy).
  readonly VITE_API_URL?: string;
}

// The root package.json version (vite.config.ts define).
declare const __APP_VERSION__: string;

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
