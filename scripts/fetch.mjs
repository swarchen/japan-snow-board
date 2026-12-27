#!/usr/bin/env node
/**
 * japan-snow-board Phase 1 data fetcher.
 *
 * - Checks and respects robots.txt for every domain before fetching.
 * - Uses an honest User-Agent and polite per-domain request spacing.
 * - Isolates every source (try/catch + timeout) so one failure never breaks the run.
 * - On source failure, preserves previous successful values WITH their original
 *   fetchedAt timestamp so the UI can accurately detect staleness (never fabricates
 *   numbers or updates old timestamps to "now").
 * - Outputs data/snow.json.
 */

import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  DOMAIN_DELAY_MS,
  JMA_URLS,
  REQUEST_TIMEOUT_MS,
  RESORTS,
  SCHEMA_VERSION,
  STALE_THRESHOLD_HOURS,
  USER_AGENT,
} from "../config/resorts.mjs";
import { RobotsChecker } from "../lib/robots.mjs";
import { parseAmedasStationObs, resolveHourlyMapTimestamp } from "../lib/parsers/amedas.mjs";
import { parseSnowForecastHtml } from "../lib/parsers/snowForecast.mjs";
import { OFFICIAL_PARSERS } from "../lib/parsers/official.mjs";
import { validateSnowData } from "../lib/schema.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, "..");
const OUTPUT_PATH = path.join(ROOT_DIR, "data", "snow.json");

/**
 * Per-origin polite rate limiter.
 */
export class DomainThrottler {
  constructor(defaultDelayMs = DOMAIN_DELAY_MS) {
    this.defaultDelayMs = defaultDelayMs;
    this.lastRequestByOrigin = new Map();
  }

  async waitForOrigin(origin, minDelayMs = this.defaultDelayMs) {
    const now = Date.now();
    const last = this.lastRequestByOrigin.get(origin) || 0;
    const waitMs = Math.max(0, last + minDelayMs - now);
    if (waitMs > 0) {
      await new Promise((res) => setTimeout(res, waitMs));
    }
    this.lastRequestByOrigin.set(origin, Date.now());
  }
}

/**
 * Fetch a URL with robots.txt check, polite per-domain throttling, and timeout.
 */
export async function politeFetch(
  url,
  { robots, throttler, fetchImpl = fetch, timeoutMs = REQUEST_TIMEOUT_MS, userAgent = USER_AGENT }
) {
  const origin = new URL(url).origin;
  const robotsResult = await robots.check(url);
  if (!robotsResult.allowed) {
    return {
      ok: false,
      status: "robots_disallowed",
      error: robotsResult.reason,
      robotsReason: robotsResult.reason,
      body: null,
    };
  }

  const delayMs =
    robotsResult.crawlDelay !== null
      ? Math.max(throttler.defaultDelayMs, robotsResult.crawlDelay * 1000)
      : throttler.defaultDelayMs;
  await throttler.waitForOrigin(origin, delayMs);

  try {
    const res = await fetchImpl(url, {
      headers: {
        "User-Agent": userAgent,
        Accept: "text/html,application/json,text/plain;q=0.9,*/*;q=0.8",
        "Accept-Language": "ja,zh-TW;q=0.8,en;q=0.7",
      },
      redirect: "follow",
      signal: AbortSignal.timeout(timeoutMs),
    });

    if (!res.ok) {
      return {
        ok: false,
        status: "error",
        error: `HTTP ${res.status}`,
        body: null,
      };
    }

    const body = await res.text();
    return {
      ok: true,
      status: "ok",
      error: null,
      body,
      finalUrl: res.url || url,
    };
  } catch (err) {
    return {
      ok: false,
      status: "error",
      error: err?.name === "TimeoutError" ? `請求逾時 (${timeoutMs}ms)` : err?.message || String(err),
      body: null,
    };
  }
}

/**
 * Merge a failed source result with the previous successful snapshot if present,
 * preserving the previous fetchedAt timestamp (never updating it to now!).
 */
export function applyFallbackOnFailure(failedResult, prevSource) {
  if (prevSource && prevSource.status === "ok" && prevSource.fetchedAt) {
    return {
      ...prevSource,
      status: failedResult.status,
      error: failedResult.error,
      lastAttemptAt: failedResult.lastAttemptAt,
      retainedFromPrevious: true,
    };
  }
  return {
    ...failedResult,
    retainedFromPrevious: false,
  };
}

/**
 * Fetch JMA AMeDAS latest hourly map JSON (shared across all 11 resorts).
 */
export async function fetchJmaAmedasBatch({ robots, throttler, fetchImpl = fetch, nowIso }) {
  const latestRes = await politeFetch(JMA_URLS.latestTime, { robots, throttler, fetchImpl });
  if (!latestRes.ok) {
    return {
      ok: false,
      status: latestRes.status,
      error: `無法取得 JMA latest_time: ${latestRes.error}`,
      observedAt: null,
      mapData: null,
      fetchedAt: null,
    };
  }

  const latestIso = latestRes.body.trim();
  // Try current top-of-hour first, then 1 hour earlier if not yet published
  for (let hoursBack = 0; hoursBack <= 1; hoursBack++) {
    const ts = resolveHourlyMapTimestamp(latestIso, hoursBack);
    if (!ts) break;
    const mapUrl = `${JMA_URLS.mapDataPrefix}${ts.compact}.json`;
    const mapRes = await politeFetch(mapUrl, { robots, throttler, fetchImpl });
    if (mapRes.ok) {
      try {
        const mapData = JSON.parse(mapRes.body);
        return {
          ok: true,
          status: "ok",
          error: null,
          observedAt: ts.isoJst,
          mapUrl,
          mapData,
          fetchedAt: nowIso,
        };
      } catch (err) {
        return {
          ok: false,
          status: "parse_failed",
          error: `JMA JSON 解析失敗: ${err.message}`,
          observedAt: null,
          mapData: null,
          fetchedAt: null,
        };
      }
    }
    if (mapRes.status === "robots_disallowed") {
      return {
        ok: false,
        status: "robots_disallowed",
        error: mapRes.error,
        observedAt: null,
        mapData: null,
        fetchedAt: null,
      };
    }
  }

  return {
    ok: false,
    status: "error",
    error: "無法取得 JMA AMeDAS 整點觀測資料",
    observedAt: null,
    mapData: null,
    fetchedAt: null,
  };
}

/**
 * Fetch one resort's official snow report, isolated in try/catch.
 */
export async function fetchOfficialResort(resort, { robots, throttler, fetchImpl = fetch, nowIso, prevOfficial }) {
  const cfg = resort.official;
  const baseMeta = {
    sourceName: cfg.sourceName,
    sourceUrl: cfg.url,
    auxSourceUrl: cfg.auxDisplayUrl || null,
    lastAttemptAt: nowIso,
  };

  try {
    const primaryRes = await politeFetch(cfg.url, { robots, throttler, fetchImpl });
    if (!primaryRes.ok) {
      return applyFallbackOnFailure(
        {
          ...baseMeta,
          status: primaryRes.status,
          error: primaryRes.error,
          fetchedAt: null,
          officialUpdatedAt: null,
          snowDepthCm: null,
          snowDepthNote: null,
          freshSnow24hCm: null,
          freshSnowNote: null,
          freshSnow72hCm: null,
          liftsOpen: null,
          liftsTotal: null,
          coursesOpen: null,
          coursesTotal: null,
        },
        prevOfficial
      );
    }

    let auxData = null;
    if (cfg.auxUrl) {
      const auxRes = await politeFetch(cfg.auxUrl, { robots, throttler, fetchImpl });
      if (auxRes.ok) {
        if (cfg.parser === "rusutsu") {
          try {
            auxData = JSON.parse(auxRes.body);
          } catch {
            auxData = null;
          }
        } else {
          auxData = auxRes.body;
        }
      }
    }

    const parser = OFFICIAL_PARSERS[cfg.parser];
    if (!parser) {
      throw new Error(`未知解析器: ${cfg.parser}`);
    }

    const parsed = parser(primaryRes.body, auxData);
    if (!parsed.ok) {
      return applyFallbackOnFailure(
        {
          ...baseMeta,
          status: parsed.status || "parse_failed",
          error: parsed.error || "官方頁面解析失敗",
          fetchedAt: null,
          officialUpdatedAt: null,
          snowDepthCm: null,
          snowDepthNote: null,
          freshSnow24hCm: null,
          freshSnowNote: null,
          freshSnow72hCm: null,
          liftsOpen: null,
          liftsTotal: null,
          coursesOpen: null,
          coursesTotal: null,
        },
        prevOfficial
      );
    }

    return {
      ...baseMeta,
      status: "ok",
      error: null,
      fetchedAt: nowIso,
      officialUpdatedAt: parsed.officialUpdatedAt,
      snowDepthCm: parsed.snowDepthCm,
      snowDepthNote: parsed.snowDepthNote,
      freshSnow24hCm: parsed.freshSnow24hCm,
      freshSnowNote: parsed.freshSnowNote ?? null,
      freshSnow72hCm: parsed.freshSnow72hCm,
      liftsOpen: parsed.liftsOpen,
      liftsTotal: parsed.liftsTotal,
      coursesOpen: parsed.coursesOpen,
      coursesTotal: parsed.coursesTotal,
      retainedFromPrevious: false,
    };
  } catch (err) {
    return applyFallbackOnFailure(
      {
        ...baseMeta,
        status: "error",
        error: err?.message || String(err),
        fetchedAt: null,
        officialUpdatedAt: null,
        snowDepthCm: null,
        snowDepthNote: null,
        freshSnow24hCm: null,
        freshSnowNote: null,
        freshSnow72hCm: null,
        liftsOpen: null,
        liftsTotal: null,
        coursesOpen: null,
        coursesTotal: null,
      },
      prevOfficial
    );
  }
}

/**
 * Fetch one resort's 6-day forecast from Snow-Forecast.com, isolated in try/catch.
 */
export async function fetchForecastResort(resort, { robots, throttler, fetchImpl = fetch, nowIso, prevForecast }) {
  const cfg = resort.forecast;
  const baseMeta = {
    sourceName: cfg.sourceName,
    sourceUrl: cfg.url,
    lastAttemptAt: nowIso,
  };

  try {
    const res = await politeFetch(cfg.url, { robots, throttler, fetchImpl });
    if (!res.ok) {
      return applyFallbackOnFailure(
        {
          ...baseMeta,
          status: res.status,
          error: res.error,
          fetchedAt: null,
          elevationBand: null,
          elevationM: null,
          snow3dTotalCm: null,
          snow6dTotalCm: null,
          days: null,
        },
        prevForecast
      );
    }

    const parsed = parseSnowForecastHtml(res.body);
    if (!parsed.ok) {
      return applyFallbackOnFailure(
        {
          ...baseMeta,
          status: "parse_failed",
          error: parsed.error,
          fetchedAt: null,
          elevationBand: null,
          elevationM: null,
          snow3dTotalCm: null,
          snow6dTotalCm: null,
          days: null,
        },
        prevForecast
      );
    }

    return {
      ...baseMeta,
      status: "ok",
      error: null,
      fetchedAt: nowIso,
      elevationBand: parsed.elevationBand,
      elevationM: parsed.elevationM,
      snow3dTotalCm: parsed.snow3dTotalCm,
      snow6dTotalCm: parsed.snow6dTotalCm,
      days: parsed.days,
      retainedFromPrevious: false,
    };
  } catch (err) {
    return applyFallbackOnFailure(
      {
        ...baseMeta,
        status: "error",
        error: err?.message || String(err),
        fetchedAt: null,
        elevationBand: null,
        elevationM: null,
        snow3dTotalCm: null,
        snow6dTotalCm: null,
        days: null,
      },
      prevForecast
    );
  }
}

/**
 * Build one resort's AMeDAS cross-check record from the JMA batch result.
 */
export function buildAmedasRecord(resort, jmaBatch, { nowIso, prevAmedas }) {
  const st = resort.amedas;
  const baseMeta = {
    sourceName: `氣象廳 AMeDAS（${st.nameJa}）`,
    sourceUrl: `${JMA_URLS.stationPageBase}${st.stationId}`,
    stationId: st.stationId,
    stationNameJa: st.nameJa,
    stationNameZh: st.nameZh,
    altitudeM: st.altM,
    distanceKm: st.distanceKm,
    lastAttemptAt: nowIso,
  };

  if (!jmaBatch.ok) {
    return applyFallbackOnFailure(
      {
        ...baseMeta,
        status: jmaBatch.status,
        error: jmaBatch.error,
        fetchedAt: null,
        observedAt: null,
        snowDepthCm: null,
        snow24hCm: null,
        tempC: null,
      },
      prevAmedas
    );
  }

  const obs = jmaBatch.mapData?.[st.stationId];
  const parsed = parseAmedasStationObs(obs);
  if (parsed.snowDepthCm === null && parsed.tempC === null) {
    return applyFallbackOnFailure(
      {
        ...baseMeta,
        status: "parse_failed",
        error: `JMA AMeDAS 測站 ${st.stationId}（${st.nameJa}）本期無觀測值`,
        fetchedAt: null,
        observedAt: jmaBatch.observedAt,
        snowDepthCm: null,
        snow24hCm: null,
        tempC: null,
      },
      prevAmedas
    );
  }

  return {
    ...baseMeta,
    status: "ok",
    error: null,
    fetchedAt: jmaBatch.fetchedAt,
    observedAt: jmaBatch.observedAt,
    snowDepthCm: parsed.snowDepthCm,
    snow24hCm: parsed.snow24hCm,
    tempC: parsed.tempC,
    retainedFromPrevious: false,
  };
}

/**
 * Run the full fetch pipeline (injectable dependencies for unit testing).
 */
export async function runFetch({
  resorts = RESORTS,
  prevData = null,
  fetchImpl = fetch,
  delayMs = DOMAIN_DELAY_MS,
  nowDate = new Date(),
} = {}) {
  const nowIso = nowDate.toISOString();
  const robots = new RobotsChecker({ userAgent: USER_AGENT, fetchImpl });
  const throttler = new DomainThrottler(delayMs);

  const prevById = new Map();
  if (prevData && Array.isArray(prevData.resorts)) {
    for (const r of prevData.resorts) {
      if (r && r.id) prevById.set(r.id, r);
    }
  }

  // 1. Fetch JMA AMeDAS once for all stations
  const jmaBatch = await fetchJmaAmedasBatch({ robots, throttler, fetchImpl, nowIso });

  // 2. Fetch each resort's official + forecast sources sequentially to stay polite & predictable
  const resortResults = [];
  for (const resort of resorts) {
    const prev = prevById.get(resort.id);

    const official = await fetchOfficialResort(resort, {
      robots,
      throttler,
      fetchImpl,
      nowIso,
      prevOfficial: prev?.official,
    });

    const forecast = await fetchForecastResort(resort, {
      robots,
      throttler,
      fetchImpl,
      nowIso,
      prevForecast: prev?.forecast,
    });

    const amedas = buildAmedasRecord(resort, jmaBatch, {
      nowIso,
      prevAmedas: prev?.amedas,
    });

    resortResults.push({
      id: resort.id,
      nameZh: resort.nameZh,
      shortNameZh: resort.shortNameZh,
      nameEn: resort.nameEn,
      region: resort.region,
      regionZh: resort.regionZh,
      official,
      forecast,
      amedas,
    });
  }

  // Compute summary counts
  const summary = {
    totalResorts: resortResults.length,
    officialOk: resortResults.filter((r) => r.official.status === "ok").length,
    forecastOk: resortResults.filter((r) => r.forecast.status === "ok").length,
    amedasOk: resortResults.filter((r) => r.amedas.status === "ok").length,
  };

  return {
    schemaVersion: SCHEMA_VERSION,
    generatedAt: nowIso,
    staleThresholdHours: STALE_THRESHOLD_HOURS,
    summary,
    resorts: resortResults,
  };
}

async function main() {
  let prevData = null;
  try {
    const raw = await fs.readFile(OUTPUT_PATH, "utf8");
    prevData = JSON.parse(raw);
  } catch {
    prevData = null;
  }

  console.log(`[fetch] Starting snow data fetch for ${RESORTS.length} resorts...`);
  const data = await runFetch({ prevData });

  const validation = validateSnowData(data);
  if (!validation.valid) {
    console.error("[fetch] Schema validation errors:", validation.errors);
    process.exitCode = 1;
    return;
  }

  await fs.mkdir(path.dirname(OUTPUT_PATH), { recursive: true });
  await fs.writeFile(OUTPUT_PATH, JSON.stringify(data, null, 2) + "\n", "utf8");

  console.log(
    `[fetch] Done -> ${OUTPUT_PATH} | official ${data.summary.officialOk}/${data.summary.totalResorts}, forecast ${data.summary.forecastOk}/${data.summary.totalResorts}, amedas ${data.summary.amedasOk}/${data.summary.totalResorts}`
  );
  for (const r of data.resorts) {
    console.log(
      `  - ${r.id.padEnd(8)} | official: ${r.official.status.padEnd(17)} (depth=${r.official.snowDepthCm ?? "null"}cm, 24h=${r.official.freshSnow24hCm ?? "null"}cm, lifts=${r.official.liftsOpen ?? "-"}/${r.official.liftsTotal ?? "-"}, courses=${r.official.coursesOpen ?? "-"}/${r.official.coursesTotal ?? "-"}) | forecast: ${r.forecast.status} (3d=${r.forecast.snow3dTotalCm ?? "null"}cm) | amedas(${r.amedas.stationNameJa}): ${r.amedas.status} (${r.amedas.snowDepthCm ?? "null"}cm)`
    );
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
