import type { NextConfig } from 'next';

const API = process.env.API_URL ?? 'http://localhost:2222';

// Produção: site estático em out/, servido pela própria API (mesmo endereço, sem CORS).
// Desenvolvimento: next dev repassa /api para a API.
const config: NextConfig = process.env.NODE_ENV === 'production'
  ? { output: 'export', trailingSlash: true, images: { unoptimized: true } }
  : {
      async rewrites() {
        return [
          { source: '/api/:path*', destination: `${API}/api/:path*` },
        ];
      },
    };

export default config;
