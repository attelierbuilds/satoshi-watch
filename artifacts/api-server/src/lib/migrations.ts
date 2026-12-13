import crypto from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { pool } from "@workspace/db";
import { logger } from "./logger";
import { hashLicenseKey } from "./requireLicense";

async function migrationDirectory(): Promise<string> {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const candidates = [
    process.env.MIGRATIONS_DIR,
    path.resolve(here, "migrations"),
    path.resolve(here, "../../../../lib/db/migrations"),
    path.resolve(process.cwd(), "lib/db/migrations"),
    path.resolve(process.cwd(), "../../lib/db/migrations"),
  ].filter((value): value is string => Boolean(value));
  for (const candidate of candidates) {
    try {
      const files = await readdir(candidate);
      if (files.some((file) => file.endsWith(".sql"))) return candidate;
    } catch { /* try the next packaged/source location */ }
  }
  throw new Error(`Application SQL migrations not found. Checked: ${candidates.join(", ")}`);
}

/** Runs each checksum-pinned SQL file in a transaction under a database-wide advisory lock. */
export async function runApplicationMigrations(): Promise<void> {
  const directory = await migrationDirectory();
  const files = (await readdir(directory)).filter((file) => /^\d+_.+\.sql$/.test(file)).sort();
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(hashtext('satoshi-watch-schema-migrations'))");
    await client.query(`CREATE TABLE IF NOT EXISTS sentinel_schema_migrations (
      version TEXT PRIMARY KEY,
      checksum TEXT NOT NULL,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`);
    await client.query("COMMIT");

    for (const file of files) {
      const sql = await readFile(path.join(directory, file), "utf8");
      const checksum = crypto.createHash("sha256").update(sql).digest("hex");
      await client.query("BEGIN");
      try {
        await client.query("SELECT pg_advisory_xact_lock(hashtext('satoshi-watch-schema-migrations'))");
        const existing = await client.query<{ checksum: string }>(
          "SELECT checksum FROM sentinel_schema_migrations WHERE version = $1",
          [file],
        );
        const applied = existing.rows[0];
        if (applied && applied.checksum !== checksum) {
          throw new Error(`Migration ${file} was changed after being applied; create a new migration instead.`);
        }
        if (!applied) {
          await client.query(sql);
          await client.query(
            "INSERT INTO sentinel_schema_migrations(version, checksum) VALUES ($1, $2)",
            [file, checksum],
          );
          logger.info({ migration: file }, "Applied application database migration");
        }
        await client.query("COMMIT");
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      }
    }

    // F14 + NEW-2: Convert any legacy plaintext SW-PRO-... keys in sentinel_desktop_licenses
    // to keyed HMAC-SHA256 hashes using SESSION_SECRET so pre-migration keys keep working.
    await client.query("BEGIN");
    try {
      await client.query("SELECT pg_advisory_xact_lock(hashtext('satoshi-watch-license-hash-migration'))");
      const legacy = await client.query<{ license_key: string }>(
        "SELECT license_key FROM sentinel_desktop_licenses WHERE license_key LIKE 'SW-PRO-%'",
      );
      for (const row of legacy.rows) {
        const keyHash = hashLicenseKey(row.license_key);
        const opaqueId = `hash:${keyHash.slice(0, 24)}`;
        await client.query(
          "UPDATE sentinel_desktop_licenses SET license_key = $1, license_key_hash = $2 WHERE license_key = $3",
          [opaqueId, keyHash, row.license_key],
        );
      }
      if (legacy.rows.length > 0) {
        logger.info({ migratedCount: legacy.rows.length }, "Converted legacy plaintext license keys to keyed hashes");
      }
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    }
  } catch (error) {
    try { await client.query("ROLLBACK"); } catch { /* already rolled back */ }
    throw error;
  } finally {
    client.release();
  }
}
