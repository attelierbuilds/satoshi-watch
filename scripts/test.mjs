import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import EmbeddedPostgres from "embedded-postgres";

const require = createRequire(import.meta.url);
const tsxCli = require.resolve("tsx/cli");
let database;
let temporaryDirectory;

async function run(relativeTestFile) {
  await new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [tsxCli, "--test", relativeTestFile], {
      cwd: process.cwd(),
      env: process.env,
      stdio: "inherit",
    });
    child.once("error", reject);
    child.once("exit", (code, signal) => {
      if (code === 0) resolve();
      else reject(new Error(`${relativeTestFile} failed (${signal ?? `exit ${code}`})`));
    });
  });
}

try {
  if (!process.env.DATABASE_URL) {
    temporaryDirectory = await mkdtemp(path.join(os.tmpdir(), "satoshi-watch-pg-"));
    const port = 55_000 + (process.pid % 5_000);
    database = new EmbeddedPostgres({
      databaseDir: path.join(temporaryDirectory, "data"),
      port,
      user: "postgres",
      password: "postgres",
      persistent: false,
    });
    await database.initialise();
    await database.start();
    await database.createDatabase("satoshi_watch_test");
    process.env.DATABASE_URL = `postgresql://postgres:postgres@127.0.0.1:${port}/satoshi_watch_test`;
  }
  process.env.SESSION_SECRET ||= "local-test-session-secret-not-for-production";
  await new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ["scripts/build-desktop.mjs"], { cwd: process.cwd(), stdio: "inherit" });
    child.once("error", reject);
    child.once("exit", (code) => code === 0 ? resolve() : reject(new Error("Desktop artifact build failed")));
  });
  await run("artifacts/api-server/src/__tests__/audit.test.ts");
  await run("artifacts/satoshi-watch/src/__tests__/taxMath.test.ts");
} finally {
  if (database) await database.stop().catch(() => {});
  if (temporaryDirectory) await rm(temporaryDirectory, { recursive: true, force: true }).catch(() => {});
}
