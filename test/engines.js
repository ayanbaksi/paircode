// Storage engines the shared tests run against: SQLite always, PostgreSQL when
// PG_TEST_URL points at a server we may create databases on. Each test file that uses
// PostgreSQL gets its own freshly created database (paircode_test_<random>), dropped
// again when the file's tests finish.
import { after } from 'node:test';
import { randomBytes } from 'node:crypto';
import pg from 'pg';
import { createSqliteStore } from '../server/store/sqlite.js';
import { createPostgresStore, poolConfig } from '../server/store/postgres.js';

export const PG_TEST_URL = process.env.PG_TEST_URL?.trim() || null;
const DB_PREFIX = 'paircode_test_';

/** Connect to the admin database named in PG_TEST_URL and run one statement. */
async function admin(sql) {
  const client = new pg.Client(poolConfig(PG_TEST_URL));
  await client.connect();
  try {
    await client.query(sql);
  } finally {
    await client.end();
  }
}

/** Create a fresh, randomly named database and return its URL plus a drop() function. */
export async function createTestDatabase() {
  const name = DB_PREFIX + randomBytes(6).toString('hex');
  await admin(`CREATE DATABASE ${name}`);
  const url = new URL(PG_TEST_URL);
  url.pathname = `/${name}`;
  return { name, url: url.toString(), drop: () => admin(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`) };
}

const sqlite = {
  name: 'sqlite',
  async open() {
    return createSqliteStore(':memory:');
  },
};

function postgres() {
  const databases = [];
  after(async () => {
    for (const db of databases) await (await db).drop();
  });
  let shared = null;
  const newDatabase = () => {
    const db = createTestDatabase();
    databases.push(db);
    return db;
  };
  return {
    name: 'postgres',
    /**
     * A store on a database of this file's.
     * - default: the file's shared database, every table emptied first (for tests that run one at a time)
     * - own: true: a database of its own, for a server that keeps running while other tests open stores
     * - fresh: false: the shared database as it is, to check data survives a reopen
     */
    async open({ own = false, fresh = true, pool = { max: 5 } } = {}) {
      const { url } = await (own ? newDatabase() : (shared ??= newDatabase()));
      const store = await createPostgresStore(url, { pool, log: {} });
      if (fresh && !own) await store.pool.query('TRUNCATE rooms, doc_updates, messages, runs, notes RESTART IDENTITY CASCADE');
      return store;
    },
  };
}

/** The engines to run shared tests against. Call once per test file, at the top level. */
export function useEngines() {
  return PG_TEST_URL ? [sqlite, postgres()] : [sqlite];
}
