import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/** @type {import('next').NextConfig} */
const nextConfig = {
  // Pin the workspace root to this project directory so Next.js
  // does not infer a parent directory (e.g. when a stray lockfile
  // exists in $HOME) and warn about multiple lockfiles.
  outputFileTracingRoot: __dirname,
  // Database/auth drivers stay as runtime Node requires (mysql2
  // loads optional helpers; bundling them is unnecessary).
  serverExternalPackages: ['mysql2', 'bcryptjs', 'jsonwebtoken'],
  // The UI is the original hash-routed SPA in public/. Serve it at '/'
  // so existing links and the hash router work unchanged.
  async rewrites() {
    return {
      beforeFiles: [{ source: '/', destination: '/index.html' }],
      afterFiles: [],
      fallback: []
    };
  }
};

export default nextConfig;
