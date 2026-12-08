/** @type {import('next').NextConfig} */
const nextConfig = {
  // Docker 部署：生成最小可运行产物（.next/standalone），配合 Dockerfile 使用
  output: 'standalone',
  transpilePackages: ['lunar-javascript'],
};

module.exports = nextConfig;
