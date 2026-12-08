/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Optional cross-origin API base URL, e.g. `https://api.example.com` (no `/api/v1`). */
  readonly VITE_API_BASE_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
