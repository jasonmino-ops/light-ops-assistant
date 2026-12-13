import type { NextConfig } from 'next'

const nextConfig: NextConfig = {
  async headers() {
    let imageOrigin = ''
    try { const u = new URL(process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || ''); if (u.protocol === 'https:') imageOrigin = u.origin } catch {}
    return [
      { source: '/tablet/:path*', headers: [
        { key: 'Cache-Control', value: 'private, no-store' },
        { key: 'Referrer-Policy', value: 'no-referrer' },
        { key: 'X-Content-Type-Options', value: 'nosniff' },
        { key: 'Permissions-Policy', value: 'camera=(self), microphone=(), geolocation=()' },
        { key: 'Content-Security-Policy', value: `default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' https://elifekh.com ${imageOrigin}; connect-src 'self'; font-src 'self'; media-src 'self' blob:; worker-src 'self' blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'` },
      ] },
      ...['/api/tablet/:path*', '/api/tablet-staff/:path*'].map(source => ({ source, headers: [
        { key: 'Cache-Control', value: 'private, no-store' },
        { key: 'Referrer-Policy', value: 'no-referrer' },
        { key: 'X-Content-Type-Options', value: 'nosniff' },
        { key: 'Content-Security-Policy', value: "default-src 'none'; frame-ancestors 'none'" },
      ] })),
    ]
  },
}

export default nextConfig
