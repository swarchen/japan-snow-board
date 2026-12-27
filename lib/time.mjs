/**
 * Timezone formatting (JST UTC+9 & Taiwan UTC+8) and staleness checks.
 */

import { STALE_THRESHOLD_HOURS } from "../config/resorts.mjs";

function formatInOffset(isoString, offsetHours) {
  if (!isoString) return null;
  const ms = Date.parse(isoString);
  if (!Number.isFinite(ms)) return null;
  const d = new Date(ms + offsetHours * 3600 * 1000);
  const mm = String(d.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(d.getUTCDate()).padStart(2, "0");
  const hh = String(d.getUTCHours()).padStart(2, "0");
  const min = String(d.getUTCMinutes()).padStart(2, "0");
  return `${mm}/${dd} ${hh}:${min}`;
}

/**
 * Format an ISO timestamp showing both JST (UTC+9) and Taiwan time (UTC+8).
 */
export function formatDualTime(isoString) {
  if (!isoString) return "無更新時間";
  const jst = formatInOffset(isoString, 9);
  const tw = formatInOffset(isoString, 8);
  if (!jst || !tw) return "無更新時間";
  return `${jst} (UTC+9) / ${tw} (UTC+8)`;
}

/**
 * Returns age in hours (rounded to 1 decimal) or null if invalid.
 */
export function ageInHours(isoString, nowMs = Date.now()) {
  if (!isoString) return null;
  const ts = Date.parse(isoString);
  if (!Number.isFinite(ts)) return null;
  const diffHours = (nowMs - ts) / 3600000;
  return Math.max(0, Math.round(diffHours * 10) / 10);
}

/**
 * Determine whether a timestamp is stale relative to nowMs and thresholdHours.
 */
export function isStale(
  isoString,
  nowMs = Date.now(),
  thresholdHours = STALE_THRESHOLD_HOURS
) {
  if (!isoString) return true;
  const ts = Date.parse(isoString);
  if (!Number.isFinite(ts)) return true;
  return nowMs - ts > thresholdHours * 3600 * 1000;
}
