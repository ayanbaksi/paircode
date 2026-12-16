// The one place that picks the storage engine from the environment.
//   DATABASE_URL set   -> PostgreSQL (./postgres.js)
//   DATABASE_URL unset -> SQLite at DATABASE_FILE (./sqlite.js), default data/paircode.db
// Only the engine name is logged, never the connection string or its password.
import { createSqliteStore } from './sqlite.js';
import { createPostgresStore } from './postgres.js';

export async function openStore(env = process.env, log = console) {
  const url = env.DATABASE_URL?.trim();
  if (url) {
    const store = await createPostgresStore(url, { env, log });
    log.info?.('Storage: PostgreSQL');
    return store;
  }
  const store = createSqliteStore(env.DATABASE_FILE || 'data/paircode.db');
  log.info?.('Storage: SQLite');
  return store;
}
