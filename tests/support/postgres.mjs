// Runs real PostgreSQL (npm-packaged binaries; no Docker) with the project's
// migrations. Used by the integration tests and by `npm run dev:local`.
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import EmbeddedPostgres from 'embedded-postgres';
import pg from 'pg';

// Match PostgREST's JSON output: bigint as number, dates and timestamps as text.
pg.types.setTypeParser(20, Number);
pg.types.setTypeParser(1082, (v) => v);

const root = new URL('../../', import.meta.url);
const read = (path) => readFileSync(new URL(path, root), 'utf8');

const freePort = () => new Promise((resolve, reject) => {
  const probe = createServer().once('error', reject).listen(0, '127.0.0.1', () => {
    const { port } = probe.address();
    probe.close(() => resolve(port));
  });
});

export async function startServer() {
  const dir = mkdtempSync(join(tmpdir(), 'fareshare-pg-'));
  const port = await freePort();
  const server = new EmbeddedPostgres({
    databaseDir: join(dir, 'data'), user: 'postgres', password: 'postgres', port,
    persistent: true, initdbFlags: ['--encoding=UTF8', '--locale=C'],
    onLog() {}, onError() {},
  });
  await server.initialise();
  await server.start();
  return {
    port,
    async stop() {
      await server.stop();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

export async function createDatabase(port, name) {
  const config = { host: '127.0.0.1', port, user: 'postgres', password: 'postgres' };
  const admin = new pg.Client({ ...config, database: 'postgres' });
  await admin.connect();
  // Roles are shared by all databases, so set databases up one at a time.
  await admin.query('select pg_advisory_lock(1)');
  const pool = new pg.Pool({ ...config, database: name, max: 20 });
  try {
    await admin.query(`create database ${pg.escapeIdentifier(name)}`);
    await pool.query(read('tests/support/supabase-bootstrap.sql'));
    for (const file of readdirSync(new URL('supabase/migrations/', root)).sort()) {
      await pool.query(read(`supabase/migrations/${file}`));
    }
  } finally {
    await admin.end();
  }
  return createApi(pool);
}

function createApi(pool) {
  /** Runs statements in one transaction as an API role, like PostgREST does. */
  async function as(role, userId, work) {
    const client = await pool.connect();
    try {
      await client.query('begin');
      await client.query(`set local role ${role}`);
      await client.query("select set_config('request.jwt.claims', $1, true)",
        [JSON.stringify(userId ? { sub: userId, role } : { role })]);
      const result = await work((sql, params) => client.query(sql, params).then((r) => r.rows));
      await client.query('commit');
      return result;
    } catch (error) {
      await client.query('rollback');
      throw error;
    } finally {
      client.release();
    }
  }

  /** Calls a function with named arguments, like supabase.rpc(). */
  async function rpc(role, userId, fn, args = {}) {
    const names = Object.keys(args);
    const list = names.map((n, i) => `${pg.escapeIdentifier(n)} => $${i + 1}`).join(', ');
    const values = names.map((n) => (n === 'p_splits' ? JSON.stringify(args[n]) : args[n]));
    const rows = await as(role, userId, (q) => q(`select * from public.${pg.escapeIdentifier(fn)}(${list})`, values));
    const keys = rows.length ? Object.keys(rows[0]) : [];
    return keys.length === 1 && keys[0] === fn ? rows[0][fn] : rows;
  }

  return {
    pool, as, rpc,
    admin: (sql, params) => pool.query(sql, params).then((r) => r.rows),
    async createUser() {
      return (await pool.query('insert into auth.users default values returning id')).rows[0].id;
    },
    close: () => pool.end(),
  };
}
