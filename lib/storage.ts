/**
 * 浏览器里按邀请码分开存的那些数据。
 *
 * 站点是每人一个邀请码（cookie ziwei_invite，由门卫 proxy.ts 写入）。排盘、起名、名字解读、解梦的记录、
 * 自带的 DeepSeek 密钥、找回码，都存在各自邀请码的「格子」里：键名后面加上邀请码。
 * 同一台设备换一个人登录，看到的是他自己的记录，互相看不到。
 * 主题、流派设置是这台设备的事，不分人，键名不变。
 *
 * 升级前的数据没有格子（键名不带后缀）。升级后谁第一个在这台设备上登录，那些数据就归他：
 * 第一次用到某个键时，把旧数据搬进他的格子。
 * 门卫没启用时（本地开发）没有邀请码，键名和以前完全一样。
 */

/** 按邀请码分开存的键（不带后缀的名字，也是备份文件里用的名字） */
export const USER_KEYS = [
  'ziwei_history',
  'ziwei_qiming_history',
  'ziwei_qiming_favorites',
  'ziwei_name_interpret_history',
  'ziwei_jiemeng_history',
  'ziwei_jiemeng_draft',
  'ziwei_sync_code',
  'ziwei_user_api_key',
] as const;

let ownerCache: string | null = null;

/** 当前登录的邀请码；没有（门卫没启用，或在服务端渲染）就是空串 */
export function storageOwner(): string {
  if (ownerCache !== null) return ownerCache;
  let owner = '';
  try {
    const m = typeof document !== 'undefined' ? document.cookie.match(/(?:^|;\s*)ziwei_invite=([A-Z0-9]+)/) : null;
    if (m) owner = m[1];
  } catch { /* 读不了 cookie 就不分格子 */ }
  ownerCache = owner;
  return owner;
}

/** 测试用：当作重新加载了页面 */
export function resetStorageOwner(): void {
  ownerCache = null;
}

/**
 * 一个键在这个人格子里的实际键名。
 * 只有 USER_KEYS 里的个人数据才分格；别的键（主题、流派设置这些设备级的）原样返回，即使传进来也不会被加上后缀。
 */
export function skey(base: string): string {
  const owner = storageOwner();
  if (!owner || !(USER_KEYS as readonly string[]).includes(base)) return base;
  const namespaced = `${base}__${owner}`;
  adoptLegacy(base, namespaced);
  return namespaced;
}

/** 升级前的旧数据还没有主人：第一个登录的人拿走。搬过一次旧键就没了，不会重复搬 */
function adoptLegacy(base: string, namespaced: string): void {
  try {
    const legacy = localStorage.getItem(base);
    if (legacy === null || localStorage.getItem(namespaced) !== null) return;
    localStorage.setItem(namespaced, legacy);
    localStorage.removeItem(base);
  } catch { /* 存储不可用 */ }
}
