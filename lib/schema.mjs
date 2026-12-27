/**
 * Basic schema validation for data/snow.json.
 */

const VALID_STATUSES = new Set([
  "ok",
  "error",
  "robots_disallowed",
  "parse_failed",
]);

function validateSourceMeta(src, path, errors) {
  if (!src || typeof src !== "object") {
    errors.push(`${path} must be an object`);
    return;
  }
  if (!VALID_STATUSES.has(src.status)) {
    errors.push(`${path}.status invalid: ${String(src.status)}`);
  }
  if (typeof src.sourceName !== "string" || !src.sourceName.trim()) {
    errors.push(`${path}.sourceName must be non-empty string`);
  }
  if (typeof src.sourceUrl !== "string" || !src.sourceUrl.startsWith("http")) {
    errors.push(`${path}.sourceUrl must be an http(s) URL`);
  }
  if (src.fetchedAt !== null && typeof src.fetchedAt !== "string") {
    errors.push(`${path}.fetchedAt must be ISO string or null`);
  }
  if (src.error !== null && typeof src.error !== "string") {
    errors.push(`${path}.error must be string or null`);
  }
}

export function validateSnowData(data) {
  const errors = [];
  if (!data || typeof data !== "object") {
    return { valid: false, errors: ["Root must be an object"] };
  }
  if (typeof data.schemaVersion !== "number") {
    errors.push("schemaVersion must be a number");
  }
  if (typeof data.generatedAt !== "string" || Number.isNaN(Date.parse(data.generatedAt))) {
    errors.push("generatedAt must be a valid ISO timestamp");
  }
  if (typeof data.staleThresholdHours !== "number" || data.staleThresholdHours <= 0) {
    errors.push("staleThresholdHours must be a positive number");
  }
  if (!Array.isArray(data.resorts) || data.resorts.length !== 11) {
    errors.push(`resorts must be an array of 11 items (got ${Array.isArray(data.resorts) ? data.resorts.length : typeof data.resorts})`);
    return { valid: errors.length === 0, errors };
  }

  for (let i = 0; i < data.resorts.length; i++) {
    const r = data.resorts[i];
    const p = `resorts[${i}]`;
    if (!r || typeof r !== "object") {
      errors.push(`${p} must be an object`);
      continue;
    }
    for (const key of ["id", "nameZh", "nameEn", "region", "regionZh"]) {
      if (typeof r[key] !== "string" || !r[key].trim()) {
        errors.push(`${p}.${key} must be a non-empty string`);
      }
    }
    validateSourceMeta(r.official, `${p}.official`, errors);
    validateSourceMeta(r.forecast, `${p}.forecast`, errors);
    validateSourceMeta(r.amedas, `${p}.amedas`, errors);

    if (r.official) {
      for (const nKey of ["snowDepthCm", "freshSnow24hCm", "freshSnow72hCm"]) {
        const v = r.official[nKey];
        if (v !== null && (typeof v !== "number" || !Number.isFinite(v) || v < 0)) {
          errors.push(`${p}.official.${nKey} must be non-negative number or null`);
        }
      }
      if (
        r.official.freshSnowNote !== undefined &&
        r.official.freshSnowNote !== null &&
        typeof r.official.freshSnowNote !== "string"
      ) {
        errors.push(`${p}.official.freshSnowNote must be string or null`);
      }
    }
    if (r.forecast && r.forecast.days !== null) {
      if (!Array.isArray(r.forecast.days)) {
        errors.push(`${p}.forecast.days must be array or null`);
      }
    }
    if (r.amedas) {
      if (typeof r.amedas.stationNameJa !== "string" || !r.amedas.stationNameJa) {
        errors.push(`${p}.amedas.stationNameJa must be non-empty string`);
      }
      if (
        r.amedas.snowDepthCm !== null &&
        (typeof r.amedas.snowDepthCm !== "number" || r.amedas.snowDepthCm < 0)
      ) {
        errors.push(`${p}.amedas.snowDepthCm must be non-negative number or null`);
      }
    }
  }

  return { valid: errors.length === 0, errors };
}
