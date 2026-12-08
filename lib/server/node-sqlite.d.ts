/**
 * node:sqlite 的最小类型声明。
 * 项目用的 @types/node@20 还没有这个模块；实际运行时 Node 22.5+ / 24 自带。
 * 只声明本项目用到的 API（lib/server/db.ts）。
 */
declare module 'node:sqlite' {
  export interface StatementResultingChanges {
    changes: number | bigint;
    lastInsertRowid: number | bigint;
  }

  export class StatementSync {
    all(...params: unknown[]): unknown[];
    get(...params: unknown[]): unknown;
    run(...params: unknown[]): StatementResultingChanges;
  }

  export class DatabaseSync {
    constructor(location: string);
    exec(sql: string): void;
    prepare(sql: string): StatementSync;
    close(): void;
  }
}
