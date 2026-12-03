import type { NextConfig } from 'next'

const nextConfig: NextConfig = {
  // O schema do banco vem do apps/api (fonte única) como TypeScript cru
  transpilePackages: ['@netmap/api'],
  // A API Fastify fica atrás do Next: o navegador só fala com uma origem
  // (sem CORS, cookie de sessão vai junto) e só a porta do web é exposta na rede.
  async rewrites() {
    return [
      {
        source: '/api/v1/:path*',
        destination: `${process.env.API_URL ?? 'http://localhost:3333'}/:path*`,
      },
    ]
  },
}

export default nextConfig
