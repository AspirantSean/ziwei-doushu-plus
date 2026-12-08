/**
 * 极简内存限流：每个来源 IP 每分钟最多 N 次。单实例（一个 Docker 容器）够用；
 * 多实例部署要换成 Redis 等共享存储。重启后计数清零。
 */
const WINDOW_MS = 60_000;
const MAX_TRACKED_KEYS = 10_000;
const buckets = new Map<string, number[]>();

/** 取一个请求名额；返回 false 表示该 key 在本窗口内的名额已用完 */
export function takeRateLimitSlot(key: string, limit: number, now: number = Date.now()): boolean {
  const hits = (buckets.get(key) ?? []).filter(t => now - t < WINDOW_MS);
  if (hits.length >= limit) {
    buckets.set(key, hits);
    return false;
  }
  hits.push(now);
  buckets.set(key, hits);

  // 顺手清掉已完全过期的桶，避免长期运行下无限增长
  if (buckets.size > MAX_TRACKED_KEYS) {
    for (const [k, v] of buckets) {
      if (!v.some(t => now - t < WINDOW_MS)) buckets.delete(k);
    }
  }
  return true;
}

/**
 * 取来源 IP。反向代理（Nginx 等）后面依赖 X-Forwarded-For / X-Real-IP；
 * 注意这两个头客户端可伪造，只能挡误用，挡不了刻意攻击。
 */
export function clientKey(req: Request): string {
  const xff = req.headers.get('x-forwarded-for');
  if (xff) return xff.split(',')[0].trim();
  return req.headers.get('x-real-ip') ?? 'local';
}
