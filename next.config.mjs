/** @type {import('next').NextConfig} */
const nextConfig = {
  // Database/auth drivers stay as runtime Node requires (pg loads
  // optional native helpers; bundling them is unnecessary).
  serverExternalPackages: ['pg', 'bcryptjs', 'jsonwebtoken', '@neondatabase/serverless'],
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
