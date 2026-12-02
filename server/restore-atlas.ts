
import dotenv from "dotenv";
import { spawnSync } from "node:child_process";
import path from "node:path";
import os from "node:os";

dotenv.config({ path: ".env.atlas" });

async function restoreAtlas() {
  const mongoUrl = process.env.MONGODB_URI;

  if (!mongoUrl) {
    throw new Error("MONGODB_URI is missing from .env.atlas");
  }

  const databaseName = new URL(mongoUrl).pathname.replace("/", "");

  if (databaseName !== "fieldnotes") {
    throw new Error(
      `Expected database fieldnotes, but URI targets ${databaseName}`,
    );
  }

  const archivePath = path.join(
    os.homedir(),
    "fieldnotes-local-2026-12-02.archive.gz",
  );

  console.log("Starting restore into Atlas database:", databaseName);

  const result = spawnSync(
    "mongorestore",
    [
      `--uri=${mongoUrl}`,
      `--archive=${archivePath}`,
      "--gzip",
      "--nsInclude=fieldnotes.*",
    ],
    {
      encoding: "utf8",
      maxBuffer: 10 * 1024 * 1024,
    },
  );

  if (result.stdout) {
    console.log(result.stdout);
  }

  if (result.stderr) {
    console.log(result.stderr);
  }

  if (result.error) {
    throw result.error;
  }

  if (result.status !== 0) {
    throw new Error(`mongorestore exited with code ${result.status}`);
  }

  console.log("Atlas restore command completed successfully.");
}

restoreAtlas().catch((error) => {
  console.error("Restore failed:", error.message);
  process.exitCode = 1;
});
