/**
 * Honest, transparent, snow-only verdict ("僅依雪況").
 *
 * Rules:
 * - Only evaluates snow condition data (official snow depth, 24h fresh snow,
 *   3-day forecast snowfall & max temperature).
 * - Never fabricates a verdict if data is missing or stale -> returns「資料不足」.
 * - Always includes a concise 1-sentence reason grounded in actual numbers.
 */

import { isStale } from "./time.mjs";
import { STALE_THRESHOLD_HOURS } from "../config/resorts.mjs";

export function computeSnowVerdict(resort, { nowMs = Date.now(), staleHours = STALE_THRESHOLD_HOURS } = {}) {
  const official = resort?.official;
  const forecast = resort?.forecast;

  const officialFresh =
    official &&
    official.status === "ok" &&
    official.fetchedAt &&
    !isStale(official.fetchedAt, nowMs, staleHours);

  const forecastFresh =
    forecast &&
    forecast.status === "ok" &&
    forecast.fetchedAt &&
    !isStale(forecast.fetchedAt, nowMs, staleHours) &&
    Array.isArray(forecast.days) &&
    forecast.days.length >= 3;

  const depthCm = officialFresh ? official.snowDepthCm : null;
  const fresh24hCm = officialFresh ? official.freshSnow24hCm : null;

  let next3DaysSnowCm = null;
  let maxTemp3DaysC = null;
  if (forecastFresh) {
    const first3 = forecast.days.slice(0, 3);
    const snowVals = first3.map((d) => d.snowCm).filter((v) => typeof v === "number");
    const maxTemps = first3.map((d) => d.tempMaxC).filter((v) => typeof v === "number");
    if (snowVals.length >= 3) {
      next3DaysSnowCm = Math.round(snowVals.reduce((a, b) => a + b, 0));
    }
    if (maxTemps.length > 0) {
      maxTemp3DaysC = Math.max(...maxTemps);
    }
  }

  // Must have fresh official snow depth OR both stale-free depth & forecast to give a verdict.
  if (depthCm === null && next3DaysSnowCm === null) {
    return {
      code: "insufficient",
      label: "資料不足",
      basis: "僅依雪況",
      reason: "缺乏未過期的官方積雪與預報資料，無法判斷雪況。",
    };
  }

  if (depthCm === null) {
    return {
      code: "insufficient",
      label: "資料不足",
      basis: "僅依雪況",
      reason: `官方積雪無最新資料（預報未來 3 天降雪 ${next3DaysSnowCm} cm），暫不給結論。`,
    };
  }

  const f24 = typeof fresh24hCm === "number" ? fresh24hCm : 0;
  const f3d = typeof next3DaysSnowCm === "number" ? next3DaysSnowCm : null;
  const warmRisk = typeof maxTemp3DaysC === "number" && maxTemp3DaysC >= 4;

  // Go: deep base + fresh or upcoming snow, or good base + strong powder incoming, without warm rain risk
  if (
    !warmRisk &&
    ((depthCm >= 100 && (f24 >= 10 || (f3d !== null && f3d >= 15))) ||
      (depthCm >= 60 && (f24 >= 15 || (f3d !== null && f3d >= 25))) ||
      (depthCm >= 120 && (f3d === null || f3d >= 5)))
  ) {
    const parts = [`官方積雪 ${depthCm} cm`];
    if (typeof fresh24hCm === "number" && fresh24hCm > 0) parts.push(`24h 新雪 ${fresh24hCm} cm`);
    if (f3d !== null && f3d > 0) parts.push(`未來 3 天預報再降 ${f3d} cm`);
    return {
      code: "go",
      label: "去",
      basis: "僅依雪況",
      reason: `${parts.join("、")}，雪底厚且補雪條件佳。`,
    };
  }

  // Avoid: very shallow snow base with minimal upcoming snowfall, or shallow base + warm temperatures
  if (
    (depthCm < 35 && (f3d === null || f3d < 15) && f24 < 10) ||
    (depthCm < 50 && warmRisk && (f3d === null || f3d < 10))
  ) {
    const parts = [`官方積雪僅 ${depthCm} cm`];
    if (f3d !== null) parts.push(`未來 3 天預報降雪 ${f3d} cm`);
    if (warmRisk) parts.push(`高溫達 ${maxTemp3DaysC}°C`);
    return {
      code: "avoid",
      label: "避開",
      basis: "僅依雪況",
      reason: `${parts.join("、")}，雪量偏薄較不理想。`,
    };
  }

  // Otherwise: Wait / Monitor
  const parts = [`官方積雪 ${depthCm} cm`];
  if (typeof fresh24hCm === "number") parts.push(`24h 新雪 ${fresh24hCm} cm`);
  if (f3d !== null) parts.push(`未來 3 天預報降雪 ${f3d} cm`);
  if (warmRisk) parts.push(`需留意偏暖高溫 ${maxTemp3DaysC}°C`);
  return {
    code: "wait",
    label: "再看看",
    basis: "僅依雪況",
    reason: `${parts.join("、")}，雪況中等，可觀察後續補雪。`,
  };
}
