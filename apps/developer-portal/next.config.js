/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  transpilePackages: ['@admost/shared-types', '@admost/shared-ui']
};

module.exports = nextConfig;
