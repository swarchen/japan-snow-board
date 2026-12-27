/**
 * JMA AMeDAS data parsing helpers.
 *
 * AMeDAS snow depth is published on the hour (HH:00:00 JST) in
 * https://www.jma.go.jp/bosai/amedas/data/map/{YYYYMMDDHH0000}.json
 */

/**
 * Given JMA latest_time.txt ISO string (e.g., "2026-12-27T18:30:00+09:00"),
 * return the top-of-hour JST timestamp string (YYYYMMDDHH0000) and ISO string.
 * Supports subtracting `hoursBack` hours as fallback if top-of-hour file is not yet published.
 */
export function resolveHourlyMapTimestamp(latestIso, hoursBack = 0) {
  const ms = Date.parse(String(latestIso || "").trim());
  if (!Number.isFinite(ms)) return null;
  // Work in JST (+9h)
  const jstMs = ms + 9 * 3600 * 1000;
  const d = new Date(jstMs);
  d.setUTCMinutes(0, 0, 0);
  const adjustedMs = d.getTime() - hoursBack * 3600 * 1000;
  const t = new Date(adjustedMs);

  const yyyy = t.getUTCFullYear();
  const mm = String(t.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(t.getUTCDate()).padStart(2, "0");
  const hh = String(t.getUTCHours()).padStart(2, "0");

  return {
    compact: `${yyyy}${mm}${dd}${hh}0000`,
    isoJst: `${yyyy}-${mm}-${dd}T${hh}:00:00+09:00`,
  };
}

/**
 * Extract snow depth (cm), 24h snowfall (cm), and temperature (°C)
 * from a single AMeDAS station observation object.
 * JMA observation format: `[value, qualityCode]` where qualityCode === 0 means normal.
 */
export function parseAmedasStationObs(obs) {
  if (!obs || typeof obs !== "object") {
    return { snowDepthCm: null, snow24hCm: null, tempC: null };
  }

  const readNormal = (pair) => {
    if (!Array.isArray(pair) || pair.length < 2) return null;
    const [val, qc] = pair;
    if (typeof val !== "number" || !Number.isFinite(val)) return null;
    // qc 0 = normal, 1-2 = quasi-normal; reject missing/suspect codes >= 3
    if (typeof qc === "number" && qc >= 3) return null;
    return val;
  };

  return {
    snowDepthCm: readNormal(obs.snow),
    snow24hCm: readNormal(obs.snow24h),
    tempC: readNormal(obs.temp),
  };
}
