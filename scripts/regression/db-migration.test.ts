/**
 * 旧数据库的升级：从一个只有 records / usage 两张表（版本 1）的库出发，打开之后应该自动升级到版本 2——
 * 多出 invites 表，records 多出 owner 列，原有数据原样保留。
 * 运行：node_modules\.bin\tsx scripts/regression/db-migration.test.ts
 * 说明：单独一个文件，因为数据库连接是进程级的，路径在第一次打开时就定下了。
 */
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const dir = mkdtempSync(join(tmpdir(), 'ziwei-migration-'));
const file = join(dir, 'old.db');
process.env.SQLITE_PATH = file;

// 造一个「升级前」的库
{
  const old = new DatabaseSync(file);
  old.exec(`
    CREATE TABLE records (code TEXT PRIMARY KEY, data TEXT NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
    CREATE TABLE usage (user_key TEXT NOT NULL, day TEXT NOT NULL, kind TEXT NOT NULL, count INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (user_key, day, kind));
    INSERT INTO records (code, data, created_at, updated_at) VALUES ('ABCD2345', '{"n":1}', 1, 1);
    INSERT INTO usage (user_key, day, kind, count) VALUES ('u:old-browser', '2026-01-01', 'interpret', 7);
    PRAGMA user_version = 1;
  `);
  old.close();
}

async function main(): Promise<void> {
  const db = await import('../../lib/server/db');
  const invites = await import('../../lib/server/invites');

  // 打开即升级
  db.get('SELECT 1');
  assert.equal((db.get('PRAGMA user_version') as { user_version: number }).user_version, 2, '升级到版本 2');
  // node:sqlite 返回的对象没有原型，只取字段来比
  assert.equal((db.get("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'invites'") as { name?: string } | null)?.name, 'invites', '多出 invites 表');
  const cols = (db.all('PRAGMA table_info(records)') as { name: string }[]).map(c => c.name);
  assert.ok(cols.includes('owner'), 'records 多出 owner 列');
  assert.deepEqual(
    (({ data, updatedAt, owner }: { data: unknown; updatedAt: number; owner: string }) => ({ data, updatedAt, owner }))(db.getRecord('ABCD2345') as { data: unknown; updatedAt: number; owner: string }),
    { data: { n: 1 }, updatedAt: 1, owner: '' },
    '旧数据原样保留，还没有归属',
  );
  assert.equal(db.getUsage('u:old-browser', 'interpret'), 0, '旧的用量表还能用（那天的记录不在今天）');

  const inv = invites.createInvite('老用户');
  assert.ok(invites.checkInvite(inv.code), '升级后立刻能生成、校验邀请码');
  db.claimRecord('ABCD2345', inv.code);
  assert.equal(db.getRecord('ABCD2345')?.owner, inv.code);

  // 再打开一次（同一个文件）不会出错，也不会重复升级
  db.closeDb();
  assert.equal((db.get('PRAGMA user_version') as { user_version: number }).user_version, 2);
  assert.equal(invites.getInvite(inv.code)?.name, '老用户');
  assert.ok(readFileSync(file).length > 0, '数据库文件还在原处（容器里就是挂出来的那个卷）');

  db.closeDb();
  rmSync(dir, { recursive: true, force: true });
  assert.equal(dirname(file).startsWith(tmpdir()), true, '只清理了测试自己建的临时目录');
  console.log('DB migration regressions passed');
}

main().catch(e => { console.error(e); process.exitCode = 1; });
