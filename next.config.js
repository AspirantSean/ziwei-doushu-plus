/** @type {import('next').NextConfig} */
const nextConfig = {
  // Docker 部署：生成最小可运行产物（next/standalone），配合 Dockerfile 使用
  output: 'standalone',
  transpilePackages: ['lunar-javascript'],

  // 「名字解读」在运行时查字：用户输入的字不在人工核对的字库里时，现场从康熙字表算。
  // 这两个包不能用 webpack 打进 bundle——它们靠 import.meta.url 找自己的数据目录，打进去路径就错了；
  // 保持为外部包、运行时从 node_modules 加载。
  serverExternalPackages: ['shunshi-kangxi-core', 'shunshi-naming-core'],

  // 外部包的数据文件是运行时按变量名读的（data/*.json.gz），自动追踪带不上，这里显式列出。
  // 只列用得到的：康熙原文（kangxi-text.json.gz，3 MB）不读，不带。
  outputFileTracingIncludes: {
    '*': [
      './node_modules/shunshi-kangxi-core/data/chars.json.gz',
      './node_modules/shunshi-kangxi-core/data/defs.json.gz',
      './node_modules/shunshi-kangxi-core/data/struct.json.gz',
      './node_modules/shunshi-naming-core/data/char-roots.json.gz',
    ],
  },
};

module.exports = nextConfig;
