# 注：不写 `# syntax=docker/dockerfile:1` 是故意的。
# 这台机器的 registry mirror（docker.1panel.live）拉不到 docker/dockerfile 前端镜像（403）；
# 不写这行就用 BuildKit 内置前端，--mount=type=cache 依然可用。

# ---------- 1) 安装依赖 ----------
FROM node:22-alpine AS deps
WORKDIR /app

# npm 源。本机容器到 registry.npmjs.org 的连接会在下载大文件时中断
# （connection closed prematurely），导致 npm ci 卡死；默认改走国内镜像。
# 海外网络可覆盖：docker build --build-arg NPM_REGISTRY=https://registry.npmjs.org .
ARG NPM_REGISTRY=https://registry.npmmirror.com

# .npmrc 里有 legacy-peer-deps=true，先复制过去，确保安装行为与本地一致
COPY package.json package-lock.json .npmrc ./
# replace-registry-host=npmjs：把 lockfile 里的 registry.npmjs.org 地址改写到上面配置的源；
# cache 挂载：复用已下载的 tarball，重试时不用从头再下
RUN --mount=type=cache,target=/root/.npm \
    npm config set registry "$NPM_REGISTRY" \
 && npm config set replace-registry-host npmjs \
 && npm ci

# ---------- 2) 构建 ----------
FROM node:22-alpine AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
# NEXT_PUBLIC_ 开头的变量在构建期被内联，部署时用 --build-arg 注入正式域名
ARG NEXT_PUBLIC_SITE_URL
ENV NEXT_PUBLIC_SITE_URL=$NEXT_PUBLIC_SITE_URL
RUN npm run build

# ---------- 3) 运行 ----------
FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV PORT=3000
ENV HOSTNAME=0.0.0.0

RUN addgroup --system --gid 1001 nodejs \
 && adduser --system --uid 1001 nextjs

# standalone 产物里已自带精简 node_modules 和 server.js
COPY --from=builder /app/.next/standalone ./
COPY --from=builder /app/.next/static ./.next/static
# 仓库当前没有 public/ 目录；以后若新增静态资源目录，取消下面这行注释：
# COPY --from=builder /app/public ./public

# SQLite 数据目录；挂卷时由宿主机目录覆盖，这里预建并授权，避免非 root 用户写不进去
RUN mkdir -p /app/data && chown nextjs:nodejs /app/data

USER nextjs

EXPOSE 3000
CMD ["node", "server.js"]
