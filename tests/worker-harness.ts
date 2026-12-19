import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { DatabaseSync } from 'node:sqlite';
import worker, { resetSchemaCache } from '../worker/index';
import type { WorkerEnv } from '../worker/index';

/**
 * Banc d’essai local du Worker Cloudflare : reproduit les liaisons D1 (SQLite via node:sqlite)
 * et R2 (dossier de fichiers) pour exécuter le vrai handler `fetch` du Worker derrière un
 * serveur HTTP, sans installer Wrangler ni workerd.
 */

type SqlValue = string | number | bigint | null | Uint8Array;

function normalizeArg(value: unknown): SqlValue {
  if (value === undefined || value === null) return null;
  if (typeof value === 'boolean') return value ? 1 : 0;
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'bigint') return value;
  if (value instanceof Uint8Array) return value;
  return String(value);
}

class MockStatement {
  args: SqlValue[] = [];

  constructor(
    private db: DatabaseSync,
    public sql: string,
  ) {}

  bind(...values: unknown[]): MockStatement {
    const next = new MockStatement(this.db, this.sql);
    next.args = values.map(normalizeArg);
    return next;
  }

  private isSelect(): boolean {
    return /^\s*(SELECT|WITH|PRAGMA)\b/i.test(this.sql);
  }

  async first<T = any>(colName?: string): Promise<T | null> {
    const row = this.db.prepare(this.sql).get(...this.args) as Record<string, any> | undefined;
    if (!row) return null;
    return (colName ? row[colName] : row) as T;
  }

  async all<T = any>(): Promise<{ results: T[]; success: boolean; meta: Record<string, unknown> }> {
    const results = this.db.prepare(this.sql).all(...this.args) as T[];
    return { results, success: true, meta: {} };
  }

  async run(): Promise<{ results: unknown[]; success: boolean; meta: { changes: number; last_row_id: number } }> {
    const res = this.db.prepare(this.sql).run(...this.args);
    return { results: [], success: true, meta: { changes: Number(res.changes ?? 0), last_row_id: Number(res.lastInsertRowid ?? 0) } };
  }

  execSync(): { results?: unknown[]; success: boolean; meta: { changes?: number; last_row_id?: number } } {
    if (this.isSelect()) {
      const results = this.db.prepare(this.sql).all(...this.args);
      return { results, success: true, meta: {} };
    }
    const res = this.db.prepare(this.sql).run(...this.args);
    return { results: [], success: true, meta: { changes: Number(res.changes ?? 0), last_row_id: Number(res.lastInsertRowid ?? 0) } };
  }
}

class MockD1 {
  constructor(public db: DatabaseSync) {}

  prepare(sql: string): MockStatement {
    return new MockStatement(this.db, sql);
  }

  async batch(statements: MockStatement[]): Promise<ReturnType<MockStatement['execSync']>[]> {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const results = statements.map((s) => s.execSync());
      this.db.exec('COMMIT');
      return results;
    } catch (error) {
      try {
        this.db.exec('ROLLBACK');
      } catch {
        /* ignore */
      }
      throw error;
    }
  }
}

class MockR2 {
  constructor(private root: string) {
    fs.mkdirSync(root, { recursive: true });
  }

  private abs(key: string): string {
    const target = path.resolve(this.root, key);
    if (target !== this.root && !target.startsWith(this.root + path.sep)) throw new Error('Clé R2 invalide');
    return target;
  }

  private walk(dir: string, base = ''): string[] {
    const out: string[] = [];
    if (!fs.existsSync(dir)) return out;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const rel = base ? `${base}/${entry.name}` : entry.name;
      if (entry.isDirectory()) out.push(...this.walk(path.join(dir, entry.name), rel));
      else out.push(rel);
    }
    return out;
  }

  async put(key: string, value: ReadableStream | ArrayBuffer | Uint8Array | string): Promise<unknown> {
    let buf: Buffer;
    if (typeof value === 'string') buf = Buffer.from(value, 'utf8');
    else if (value instanceof Uint8Array) buf = Buffer.from(value);
    else if (value instanceof ArrayBuffer) buf = Buffer.from(value);
    else if (value && typeof (value as ReadableStream).getReader === 'function') {
      buf = Buffer.from(await new Response(value as ReadableStream).arrayBuffer());
    } else {
      throw new Error('Type de valeur R2 non pris en charge');
    }
    const target = this.abs(key);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, buf);
    return { key, size: buf.length };
  }

  async get(key: string): Promise<{ key: string; size: number; body: ReadableStream } | null> {
    const target = this.abs(key);
    if (!fs.existsSync(target)) return null;
    const buf = fs.readFileSync(target);
    const body = new Response(new Uint8Array(buf)).body;
    if (!body) throw new Error('Flux R2 indisponible');
    return { key, size: buf.length, body };
  }

  async delete(keys: string | string[]): Promise<void> {
    for (const key of Array.isArray(keys) ? keys : [keys]) {
      fs.rmSync(this.abs(key), { force: true });
    }
  }

  async list(options: { prefix?: string; cursor?: string; limit?: number } = {}): Promise<{ objects: { key: string }[]; truncated: boolean; cursor?: string }> {
    const prefix = options.prefix ?? '';
    const limit = Math.max(1, options.limit ?? 1000);
    const all = this.walk(this.root).sort();
    const filtered = all.filter((k) => k.startsWith(prefix));
    const start = options.cursor ? Number(options.cursor) : 0;
    const page = filtered.slice(start, start + limit);
    const truncated = start + limit < filtered.length;
    return { objects: page.map((key) => ({ key })), truncated, cursor: truncated ? String(start + limit) : undefined };
  }
}

export interface WorkerTestServer {
  url: string;
  port: number;
  dir: string;
  env: WorkerEnv;
  d1: MockD1;
  r2: MockR2;
  close(): Promise<void>;
}

const FORWARD_HEADERS = ['authorization', 'content-type', 'content-length', 'accept'];

export async function startWorkerServer(): Promise<WorkerTestServer> {
  resetSchemaCache();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pilotis-worker-'));
  const sqlite = new DatabaseSync(path.join(dir, 'd1.sqlite'));
  sqlite.exec('PRAGMA foreign_keys = ON;');
  const d1 = new MockD1(sqlite);
  const r2 = new MockR2(path.join(dir, 'r2'));
  const env = { DB: d1, FILES: r2 } as unknown as WorkerEnv;
  let port = 0;

  const server = http.createServer((req, res) => {
    void (async () => {
      try {
        const chunks: Buffer[] = [];
        for await (const chunk of req) chunks.push(chunk as Buffer);
        const method = req.method ?? 'GET';
        const headers = new Headers();
        for (const name of FORWARD_HEADERS) {
          const value = req.headers[name];
          if (typeof value === 'string') headers.set(name, value);
        }
        const hasBody = method !== 'GET' && method !== 'HEAD' && chunks.length > 0;
        const request = new Request(`http://127.0.0.1:${port}${req.url ?? '/'}`, {
          method,
          headers,
          body: hasBody ? Buffer.concat(chunks) : undefined,
        });
        const response = await worker.fetch(request, env);
        res.statusCode = response.status;
        response.headers.forEach((value, name) => res.setHeader(name, value));
        const buf = Buffer.from(await response.arrayBuffer());
        res.setHeader('Content-Length', String(buf.length));
        res.end(buf);
      } catch (error: any) {
        res.statusCode = 500;
        res.end(String(error?.message || error));
      }
    })();
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  port = (server.address() as AddressInfo).port;

  return {
    url: `http://127.0.0.1:${port}`,
    port,
    dir,
    env,
    d1,
    r2,
    close: async () => {
      await new Promise<void>((resolve) => {
        server.closeAllConnections?.();
        server.close(() => resolve());
      });
      try {
        sqlite.close();
      } catch {
        /* ignore */
      }
      try {
        fs.rmSync(dir, { recursive: true, force: true });
      } catch {
        /* ignore */
      }
    },
  };
}
