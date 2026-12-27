#!/usr/bin/env node
/**
 * Build static site into dist/ by copying site/ assets and data/snow.json snapshot.
 */

import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, "..");
const SITE_DIR = path.join(ROOT_DIR, "site");
const DATA_FILE = path.join(ROOT_DIR, "data", "snow.json");
const DIST_DIR = path.join(ROOT_DIR, "dist");

async function copyDir(src, dest) {
  await fs.mkdir(dest, { recursive: true });
  const entries = await fs.readdir(src, { withFileTypes: true });
  for (const entry of entries) {
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      await copyDir(srcPath, destPath);
    } else {
      await fs.copyFile(srcPath, destPath);
    }
  }
}

export async function buildSite() {
  await fs.rm(DIST_DIR, { recursive: true, force: true });
  await copyDir(SITE_DIR, DIST_DIR);

  const distDataDir = path.join(DIST_DIR, "data");
  await fs.mkdir(distDataDir, { recursive: true });
  await fs.copyFile(DATA_FILE, path.join(distDataDir, "snow.json"));

  console.log(`[build] Built static site to ${DIST_DIR}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  buildSite().catch((err) => {
    console.error("[build] Failed:", err);
    process.exitCode = 1;
  });
}
