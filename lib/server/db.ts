/**
 * 服务端存储：SQLite（Node 内置 node:sqlite，零依赖）。
 *
 * 用 Node 自带的 node:sqlite 而不是 better-sqlite3：不用装原生依赖，Docker 镜像里
 * node:22-alpine（22.5+）直接可用。它标记为「实验性」，所以这里只封装最基本的
 * exec / prepare / run / get / all，将来要换实现只改这一个文件。
 *
 * 数据库文件位置：环境变量 SQLITE_PATH，默认 ./data/ziwei.db。
 * Docker 里挂一个卷到 ./data 就能持久化；备份就是复制这个文件。
 *
 * 表结构（版本化迁移，见 migrate）：
 *   records   用户数据：命盘/起名记录/收藏/解读，按 找回码 索引，按邀请码归属（owner）
 *   usage     用量：按 用户键 + 日期 计数，用于免费额度（起名 / 解读 / 解梦各算各的）
 *   invites   邀请码：每人一个（lib/server/invites.ts）
 */
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

export type Row = Record<string, unknown>;

let db: DatabaseSync | null = null;

function open(): DatabaseSync {
  if (db) return db;
  const path = process.env.SQLITE_PATH || resolve(process.cwd(), 'data', 'ziwei.db');
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  db = new DatabaseSync(path);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  migrate(db);
  return db;
}

/** 迁移：用 user_version 记录版本号，只向前走 */
function migrate(d: DatabaseSync): void {
  const version = (d.prepare('PRAGMA user_version').get() as { user_version: number }).user_version;
  if (version < 1) {
    d.exec(`
      CREATE TABLE IF NOT EXISTS records (
        code        TEXT PRIMARY KEY,            -- 8 位找回码
        data        TEXT NOT NULL,               -- JSON：用户备份的数据
        created_at  INTEGER NOT NULL,
        updated_at  INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS usage (
        user_key    TEXT NOT NULL,               -- 用户键（邀请码 + 浏览器 ID）
        day         TEXT NOT NULL,               -- YYYY-MM-DD（本地日期）
        kind        TEXT NOT NULL,               -- 'qiming' | 'interpret' | 'jiemeng'（加一种额度不用改表）
        count       INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (user_key, day, kind)
      );
    `);
    d.exec('PRAGMA user_version = 1');
  }
  if (version < 2) {
    d.exec(`
      CREATE TABLE IF NOT EXISTS invites (
        code         TEXT PRIMARY KEY,            -- 邀请码
        name         TEXT NOT NULL DEFAULT '',     -- 备注：给谁的
        disabled     INTEGER NOT NULL DEFAULT 0,   -- 1 = 已停用，立即进不来
        created_at   INTEGER NOT NULL,
        last_used_at INTEGER                        -- 最近一次通过门卫
      );
    `);
    // 旧记录没有归属；升级后谁第一个凭找回码来取，就归谁（见 app/api/sync）
    const cols = (d.prepare('PRAGMA table_info(records)').all() as { name: string }[]).map(c => c.name);
    if (!cols.includes('owner')) d.exec("ALTER TABLE records ADD COLUMN owner TEXT NOT NULL DEFAULT ''");
    d.exec('PRAGMA user_version = 2');
  }
}

// ─── 通用查询 ──────────────────────────────────────────────

/** 执行一条写操作，返回受影响的行数 */
export function run(sql: string, ...params: unknown[]): number {
  return Number(open().prepare(sql).run(...params).changes);
}

export function get<T extends Row = Row>(sql: string, ...params: unknown[]): T | null {
  return (open().prepare(sql).get(...params) as T | undefined) ?? null;
}

export function all<T extends Row = Row>(sql: string, ...params: unknown[]): T[] {
  return open().prepare(sql).all(...params) as T[];
}

// ─── 记录（找回码）────────────────────────────────────────

export interface RecordRow extends Row {
  code: string;
  data: string;
  created_at: number;
  updated_at: number;
  owner: string;
}

/** 生成一个 8 位找回码：去掉容易混淆的 0/O、1/I/L */
export function generateCode(): string {
  const alphabet = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  let s = '';
  for (let i = 0; i < 8; i++) s += alphabet[Math.floor(Math.random() * alphabet.length)];
  return s;
}

/** 新建一条记录，返回找回码。冲突时重试（8 位、32 字符表，碰撞概率极低）。owner 是这条记录属于哪个邀请码 */
export function createRecord(data: unknown, owner = ''): string {
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = generateCode();
    const now = Date.now();
    try {
      run('INSERT INTO records (code, data, created_at, updated_at, owner) VALUES (?, ?, ?, ?, ?)', code, JSON.stringify(data), now, now, owner);
      return code;
    } catch {
      // 主键冲突，换一个码再试
    }
  }
  throw new Error('生成找回码失败');
}

export interface StoredRecord<T = unknown> { data: T; updatedAt: number; owner: string }

export function getRecord<T = unknown>(code: string): StoredRecord<T> | null {
  const row = get<RecordRow>('SELECT data, updated_at, owner FROM records WHERE code = ?', code.trim().toUpperCase());
  if (!row) return null;
  try {
    return { data: JSON.parse(row.data) as T, updatedAt: row.updated_at, owner: row.owner ?? '' };
  } catch {
    return null;
  }
}

export function updateRecord(code: string, data: unknown): boolean {
  const r = open().prepare('UPDATE records SET data = ?, updated_at = ? WHERE code = ?').run(JSON.stringify(data), Date.now(), code.trim().toUpperCase());
  return Number(r.changes) > 0;
}

/** 把一条还没有归属的旧记录认领给某个邀请码 */
export function claimRecord(code: string, owner: string): void {
  run('UPDATE records SET owner = ? WHERE code = ? AND owner = ?', owner, code.trim().toUpperCase(), '');
}

// ─── 用量（免费额度）──────────────────────────────────────

/** 今天（本地日期）的 YYYY-MM-DD */
export function today(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** 某用户今天某类用量 +1，返回加 1 之后的数 */
export function incrementUsage(userKey: string, kind: string): number {
  const day = today();
  run(
    `INSERT INTO usage (user_key, day, kind, count) VALUES (?, ?, ?, 1)
     ON CONFLICT(user_key, day, kind) DO UPDATE SET count = count + 1`,
    userKey, day, kind,
  );
  const row = get<{ count: number }>('SELECT count FROM usage WHERE user_key = ? AND day = ? AND kind = ?', userKey, day, kind);
  return row?.count ?? 1;
}

export function getUsage(userKey: string, kind: string): number {
  const row = get<{ count: number }>('SELECT count FROM usage WHERE user_key = ? AND day = ? AND kind = ?', userKey, today(), kind);
  return row?.count ?? 0;
}

/** 清掉 30 天前的用量记录（防止表无限增长）；启动时或定时调一次 */
export function pruneUsage(): void {
  run('DELETE FROM usage WHERE day < date(?, ?)', today(), '-30 days');
}

/** 测试用：关库、清缓存 */
export function closeDb(): void {
  db?.close();
  db = null;
}
