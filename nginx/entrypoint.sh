#!/bin/sh
# nginx 容器的启动脚本（docker-compose.yml 里用 command 指定）。
#
# 只做一件事：看证书目录里有没有证书。
#   有  → 启用 https（443），并把 http 跳转到 https
#   没有 → 只用 http（80），站点照样能访问
# 证书是后来才放进去的，放好后执行一次：docker compose restart nginx
set -e

SRC=/etc/nginx/ziwei
CONF=/etc/nginx/conf.d
CERT=/etc/nginx/certs

# 服务器不支持 IPv6 时不生成 IPv6 的监听行，否则 nginx 会启动失败
LISTEN_V6=""
LISTEN_V6_SSL=""
if [ -f /proc/net/if_inet6 ]; then
  LISTEN_V6="listen [::]:80 default_server;"
  LISTEN_V6_SSL="listen [::]:443 ssl default_server;"
fi
export LISTEN_V6 LISTEN_V6_SSL

# 镜像自带的默认站点和我们的冲突，每次启动都先清掉
rm -f "$CONF/default.conf" "$CONF/https.conf"

if [ -s "$CERT/fullchain.pem" ] && [ -s "$CERT/privkey.pem" ]; then
  REDIRECT='return 301 https://$host$request_uri;'
else
  REDIRECT=''
fi
export REDIRECT
envsubst '${REDIRECT} ${LISTEN_V6}' < "$SRC/http.conf.template" > "$CONF/default.conf"

if [ -z "$REDIRECT" ]; then
  echo "[nginx] certs/ 里没有证书（需要 fullchain.pem 和 privkey.pem），暂时只用 http。放好证书后执行：docker compose restart nginx"
  exec nginx -g 'daemon off;'
fi

envsubst '${LISTEN_V6_SSL}' < "$SRC/https.conf.template" > "$CONF/https.conf"
if nginx -t 2>/tmp/nginx-test.log; then
  echo "[nginx] 证书已加载：https 已启用，http 自动跳转到 https"
  exec nginx -g 'daemon off;'
fi

# 证书在但加载不了（比如私钥和证书不是一对、格式不对）：先退回只用 http，站点不至于整个打不开
cat /tmp/nginx-test.log >&2
rm -f "$CONF/https.conf"
REDIRECT=''
export REDIRECT
envsubst '${REDIRECT} ${LISTEN_V6}' < "$SRC/http.conf.template" > "$CONF/default.conf"
echo "[nginx] 证书加载不了（原因见上），这次只用 http。改好证书后执行：docker compose restart nginx" >&2
exec nginx -g 'daemon off;'
