import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  // File bytes upload directly to Supabase Storage from the browser, so the
  // Server Action only ever sees small metadata payloads. We still raise the
  // limit defensively in case future flows route data through Server Actions.
  experimental: {
    serverActions: {
      bodySizeLimit: '10mb',
    },
  },
};

export default nextConfig;
