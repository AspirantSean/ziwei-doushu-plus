# 证书放这里

把两个文件放进这个目录，然后重启一次 nginx：

```
fullchain.pem   证书（要带完整的证书链：自己的证书 + 中间证书）
privkey.pem     私钥
```

```sh
docker compose restart nginx
```

- 文件名要改成上面这两个。云厂商那里下载时选「Nginx」格式，解压出来一般就是 `.pem` 和 `.key` 两个文件，改个名即可。
- 放好之前站点也能用，只是走 http；放好重启后自动切到 https，http 会跳转过去。
- 证书加载不了时（比如私钥和证书不是一对），nginx 会照常只用 http 启动，原因写在日志里：`docker compose logs nginx`。
- 这个目录里的东西不会进 git，也不会打进镜像。换证书就是替换这两个文件，再重启一次 nginx。

## 如果你用 certbot / acme.sh 自己申请

用 http 验证时，把 webroot 指到 `certs/acme`（例如 `certbot certonly --webroot -w certs/acme …`），
nginx 会让 `/.well-known/acme-challenge/…` 这个路径能被访问到。手动放文件的话，位置是：

```
certs/acme/.well-known/acme-challenge/<验证文件名>
```

签好的证书照样复制到 `certs/` 下、改成上面的两个文件名。
