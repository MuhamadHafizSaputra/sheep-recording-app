import type { NextConfig } from 'next';
import path from 'node:path';

const nextConfig: NextConfig = {
  output: 'standalone',
  transpilePackages: ['@sheep/shared'],
  outputFileTracingRoot: path.resolve(__dirname, '..'),
  serverExternalPackages: ['pg'],
  poweredByHeader: false,
};

export default nextConfig;
