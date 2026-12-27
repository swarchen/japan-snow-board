#!/usr/bin/env node
/**
 * verify-snow-board:
 * 1. Runs build (site/ + data/snow.json -> dist/)
 * 2. Starts a local static HTTP server serving dist/
 * 3. Opens the page in Playwright Chromium at 390px mobile viewport
 * 4. Asserts 11 resort cards exist, each has numbers or「無資料」、source, and update time
 * 5. Asserts zero horizontal scrolling (scrollWidth <= clientWidth)
 * 6. Saves full-page screenshot to artifacts/verify-snow-board-390.png
 * 7. Tests offline / unreachable live JSON -> asserts fallback to built-in snapshot with clear label
 */

import http from "node:http";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

import { buildSite } from "./build.mjs";
import { LIVE_DATA_URL } from "../config/resorts.mjs";
import { validateSnowData } from "../lib/schema.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, "..");
const DIST_DIR = path.join(ROOT_DIR, "dist");
const ARTIFACTS_DIR = path.join(ROOT_DIR, "artifacts");
const SCREENSHOT_PATH = path.join(ARTIFACTS_DIR, "verify-snow-board-390.png");

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
};

function startStaticServer(rootDir) {
  return new Promise((resolve, reject) => {
    const server = http.createServer(async (req, res) => {
      try {
        const reqUrl = new URL(req.url || "/", "http://127.0.0.1");
        let pathname = decodeURIComponent(reqUrl.pathname);
        if (pathname === "/") pathname = "/index.html";
        const safePath = path.normalize(pathname).replace(/^(\.\.[/\\])+/, "");
        const fullPath = path.join(rootDir, safePath);
        if (!fullPath.startsWith(rootDir)) {
          res.writeHead(403);
          res.end("Forbidden");
          return;
        }
        const data = await fs.readFile(fullPath);
        const ext = path.extname(fullPath).toLowerCase();
        res.writeHead(200, { "Content-Type": MIME_TYPES[ext] || "application/octet-stream" });
        res.end(data);
      } catch {
        res.writeHead(404);
        res.end("Not Found");
      }
    });
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      resolve({ server, url: `http://127.0.0.1:${addr.port}` });
    });
  });
}

const REQUIRED_OFFICIAL_FIELDS = [
  "官方積雪深度",
  "24 小時新雪",
  "72 小時新雪",
  "纜車開放數",
  "雪道開放數",
];

async function assertCardsAndLayout(page, label) {
  await page.waitForSelector(".resort-card", { timeout: 10000 });
  const result = await page.evaluate((requiredFields) => {
    const docEl = document.documentElement;
    const scrollWidth = Math.max(docEl.scrollWidth, document.body.scrollWidth);
    const clientWidth = docEl.clientWidth;

    const cards = [...document.querySelectorAll(".resort-card")];
    const cardChecks = cards.map((card) => {
      const id = card.getAttribute("data-resort-id");
      const text = card.innerText || "";
      const hasNumberOrNoData = /\d+\s*cm|無資料/.test(text);
      const hasSource = /來源：/.test(text) && card.querySelectorAll(".source-meta a").length >= 3;
      const hasDualTime = /UTC\+9/.test(text) && /UTC\+8/.test(text);
      const hasVerdict = /僅依雪況/.test(text);

      const officialSection = card.querySelector('.data-section[data-section="official"]');
      const fieldMap = {};
      if (officialSection) {
        for (const box of officialSection.querySelectorAll(".metric-box")) {
          const lbl = box.querySelector(".metric-label")?.innerText?.trim() || "";
          const val = box.querySelector(".metric-value")?.innerText?.trim() || "";
          if (lbl) fieldMap[lbl] = val;
        }
      }
      const missingFields = [];
      const invalidFields = [];
      for (const field of requiredFields) {
        if (!(field in fieldMap)) {
          missingFields.push(field);
        } else if (!/^\d+(?:\s*cm|\s*\/\s*\d+)?$|^無資料$/.test(fieldMap[field])) {
          invalidFields.push(`${field}="${fieldMap[field]}"`);
        }
      }

      return {
        id,
        hasNumberOrNoData,
        hasSource,
        hasDualTime,
        hasVerdict,
        missingFields,
        invalidFields,
      };
    });

    const badgeText = document.getElementById("source-mode-badge")?.innerText?.trim() || "";
    const updatedText = document.getElementById("last-updated-text")?.innerText?.trim() || "";

    return {
      scrollWidth,
      clientWidth,
      overflow: scrollWidth > clientWidth,
      cardCount: cards.length,
      cardChecks,
      badgeText,
      updatedText,
    };
  }, REQUIRED_OFFICIAL_FIELDS);

  if (result.cardCount !== 11) {
    throw new Error(`[${label}] Expected 11 resort cards, got ${result.cardCount}`);
  }
  if (result.overflow) {
    throw new Error(
      `[${label}] Horizontal overflow detected at 390px: scrollWidth=${result.scrollWidth} > clientWidth=${result.clientWidth}`
    );
  }
  for (const c of result.cardChecks) {
    if (!c.hasNumberOrNoData) {
      throw new Error(`[${label}] Card ${c.id} missing numeric values or「無資料」`);
    }
    if (!c.hasSource) {
      throw new Error(`[${label}] Card ${c.id} missing source attribution / links`);
    }
    if (!c.hasDualTime) {
      throw new Error(`[${label}] Card ${c.id} missing JST (UTC+9) / Taiwan (UTC+8) timestamps`);
    }
    if (!c.hasVerdict) {
      throw new Error(`[${label}] Card ${c.id} missing「僅依雪況」verdict label`);
    }
    if (c.missingFields.length > 0) {
      throw new Error(
        `[${label}] Card ${c.id} missing required official fields: ${c.missingFields.join(", ")}`
      );
    }
    if (c.invalidFields.length > 0) {
      throw new Error(
        `[${label}] Card ${c.id} has invalid official field values (expected number or「無資料」): ${c.invalidFields.join(", ")}`
      );
    }
  }

  return result;
}

async function main() {
  // 1. Validate data/snow.json and run build
  const rawJson = await fs.readFile(path.join(ROOT_DIR, "data", "snow.json"), "utf8");
  const parsedJson = JSON.parse(rawJson);
  const schemaCheck = validateSnowData(parsedJson);
  if (!schemaCheck.valid) {
    throw new Error(`data/snow.json failed schema validation: ${schemaCheck.errors.join("; ")}`);
  }

  await buildSite();
  await fs.mkdir(ARTIFACTS_DIR, { recursive: true });

  // 2. Start local static server
  const { server, url } = await startStaticServer(DIST_DIR);
  const browser = await chromium.launch({ headless: true });

  try {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 2,
    });
    const page = await context.newPage();

    const consoleErrors = [];
    page.on("pageerror", (err) => consoleErrors.push(err.message));

    // --- Pass 1: Live JSON mode (serve built dist/data/snow.json for LIVE_DATA_URL) ---
    await page.route(`${LIVE_DATA_URL}*`, async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json; charset=utf-8",
        body: rawJson,
      });
    });

    await page.goto(url, { waitUntil: "networkidle" });
    await page.waitForFunction(
      () => document.getElementById("source-mode-badge")?.classList.contains("is-live"),
      { timeout: 10000 }
    );

    const liveResult = await assertCardsAndLayout(page, "live-mode");
    if (!liveResult.badgeText.includes("線上最新")) {
      throw new Error(`Expected live badge to include「線上最新」, got: ${liveResult.badgeText}`);
    }

    await page.screenshot({ path: SCREENSHOT_PATH, fullPage: true });
    console.log(
      `[verify] Live mode PASS: ${liveResult.cardCount} cards, width=${liveResult.clientWidth}px (scrollWidth=${liveResult.scrollWidth}px), badge="${liveResult.badgeText}"`
    );
    console.log(`[verify] Screenshot saved: ${SCREENSHOT_PATH}`);

    // --- Pass 2: Offline / unreachable live JSON -> fallback to built-in snapshot ---
    await page.unroute(`${LIVE_DATA_URL}*`);
    await page.route(`${LIVE_DATA_URL}*`, async (route) => {
      await route.abort("failed");
    });

    await page.reload({ waitUntil: "networkidle" });
    await page.waitForFunction(
      () => document.getElementById("source-mode-badge")?.classList.contains("is-snapshot"),
      { timeout: 10000 }
    );

    const snapResult = await assertCardsAndLayout(page, "snapshot-fallback");
    if (!snapResult.badgeText.includes("內建快照")) {
      throw new Error(
        `Expected fallback badge to include「內建快照」, got: ${snapResult.badgeText}`
      );
    }
    if (!snapResult.updatedText.includes("內建快照時間") || !snapResult.updatedText.includes("UTC+9")) {
      throw new Error(
        `Expected snapshot timestamp with timezone, got: ${snapResult.updatedText}`
      );
    }

    if (consoleErrors.length > 0) {
      throw new Error(`Uncaught page errors: ${consoleErrors.join(" | ")}`);
    }

    console.log(
      `[verify] Snapshot fallback PASS: ${snapResult.cardCount} cards, badge="${snapResult.badgeText}", "${snapResult.updatedText}"`
    );
    console.log("[verify] ALL CHECKS PASSED!");
  } finally {
    await browser.close();
    server.close();
  }
}

main().catch((err) => {
  console.error("[verify] FAILED:", err);
  process.exitCode = 1;
});
