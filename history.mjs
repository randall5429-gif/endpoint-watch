import { DatabaseSync } from 'node:sqlite';

export function openHistory(filename, limit) {
  const database = new DatabaseSync(filename, { timeout: 1000 });
  database.exec(`
    CREATE TABLE IF NOT EXISTS checks (
      id INTEGER PRIMARY KEY,
      target_key TEXT NOT NULL,
      checked_at TEXT NOT NULL,
      up INTEGER NOT NULL CHECK (up IN (0, 1)),
      status_code INTEGER,
      latency_ms INTEGER,
      error TEXT
    ) STRICT;
    CREATE INDEX IF NOT EXISTS checks_target ON checks (target_key, id DESC);
  `);

  const load = database.prepare(`
    SELECT checked_at AS checkedAt, up, status_code AS statusCode, latency_ms AS latencyMs, error
    FROM checks WHERE target_key = ? ORDER BY id DESC LIMIT ?
  `);
  const insert = database.prepare(`
    INSERT INTO checks (target_key, checked_at, up, status_code, latency_ms, error)
    VALUES (?, ?, ?, ?, ?, ?)
  `);
  const prune = database.prepare(`
    DELETE FROM checks WHERE id IN (
      SELECT id FROM checks WHERE target_key = ? ORDER BY id DESC LIMIT -1 OFFSET ?
    )
  `);

  return {
    read(key) {
      return load.all(key, limit).reverse().map(row => ({ ...row, up: Boolean(row.up) }));
    },
    append(samples) {
      database.exec('BEGIN IMMEDIATE');
      try {
        for (const [key, sample] of samples) {
          insert.run(key, sample.checkedAt, Number(sample.up), sample.statusCode, sample.latencyMs, sample.error);
          prune.run(key, limit);
        }
        database.exec('COMMIT');
      } catch (error) {
        if (database.isTransaction) database.exec('ROLLBACK');
        throw error;
      }
    },
    close() {
      database.close();
    },
  };
}
