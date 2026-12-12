/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  eslint: {
    ignoreDuringBuilds: true,
  },
  experimental: {
    outputFileTracingIncludes: {
      '/api/**/*': ['./data/app_database.json'],
      '/*': ['./data/app_database.json'],
    },
  },
};

export default nextConfig;
