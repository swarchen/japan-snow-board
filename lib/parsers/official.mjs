/**
 * Official snow report parsers for all 11 Japanese ski resorts.
 *
 * Every parser is a pure function returning:
 * {
 *   ok: boolean,
 *   status?: 'ok' | 'parse_failed' | 'error',
 *   error?: string,
 *   snowDepthCm: number | null,
 *   snowDepthNote: string | null,
 *   freshSnow24hCm: number | null,
 *   freshSnowNote: string | null,
 *   freshSnow72hCm: number | null,
 *   liftsOpen: number | null,
 *   liftsTotal: number | null,
 *   coursesOpen: number | null,
 *   coursesTotal: number | null,
 *   officialUpdatedAt: string | null
 * }
 */

function isWafChallenge(html) {
  if (!html || typeof html !== "string") return true;
  if (html.length < 3000 && /_Incapsula_Resource|cf-browser-verification|Access Denied/i.test(html)) {
    return true;
  }
  return false;
}

function stripTags(html) {
  return String(html || "")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function toJstIso(year, month, day, hour = 0, minute = 0, second = 0) {
  const y = String(year).padStart(4, "0");
  const m = String(month).padStart(2, "0");
  const d = String(day).padStart(2, "0");
  const h = String(hour).padStart(2, "0");
  const min = String(minute).padStart(2, "0");
  const s = String(second).padStart(2, "0");
  return `${y}-${m}-${d}T${h}:${min}:${s}+09:00`;
}

function inferSeasonYear(month, nowDate = new Date()) {
  const curY = nowDate.getUTCFullYear();
  const curM = nowDate.getUTCMonth() + 1;
  // Handle year boundary (e.g., Dec vs Jan)
  if (curM === 1 && month === 12) return curY - 1;
  if (curM === 12 && month === 1) return curY + 1;
  return curY;
}

function emptyResult(overrides = {}) {
  return {
    ok: false,
    status: "parse_failed",
    error: null,
    snowDepthCm: null,
    snowDepthNote: null,
    freshSnow24hCm: null,
    freshSnowNote: null,
    freshSnow72hCm: null,
    liftsOpen: null,
    liftsTotal: null,
    coursesOpen: null,
    coursesTotal: null,
    officialUpdatedAt: null,
    ...overrides,
  };
}

/**
 * 1. Niseko Grand Hirafu (https://www.grand-hirafu.jp/snow/status/)
 */
export function parseHirafu(html) {
  if (isWafChallenge(html)) {
    return emptyResult({ status: "error", error: "網站回傳驗證頁，無法讀取" });
  }

  let officialUpdatedAt = null;
  const dtMatch = html.match(/datetime="(\d{4}-\d{2}-\d{2}T\d{2}:\d{2})(?::(\d{2}))?"[^>]*data-snow-datetime/i)
    || html.match(/data-snow-datetime[^>]*>(\d{4})\.(\d{1,2})\.(\d{1,2})\s+(\d{1,2}):(\d{2})\s*(AM|PM)?/i);
  if (dtMatch) {
    if (dtMatch[1].includes("-")) {
      officialUpdatedAt = `${dtMatch[1]}:${dtMatch[2] || "00"}+09:00`;
    } else {
      let h = Number(dtMatch[4]);
      if (dtMatch[6] === "PM" && h < 12) h += 12;
      if (dtMatch[6] === "AM" && h === 12) h = 0;
      officialUpdatedAt = toJstIso(dtMatch[1], dtMatch[2], dtMatch[3], h, dtMatch[5]);
    }
  }

  const fresh24Match = html.match(/24時間降雪[\s\S]{0,180}?data-snow-cm="(\d+)"/i);
  const summitMatch = html.match(/山頂[\s\S]{0,160}?data-snow-cm="(\d+)"/i);
  const baseMatch = html.match(/山麓[\s\S]{0,160}?data-snow-cm="(\d+)"/i);

  const freshSnow24hCm = fresh24Match ? Number(fresh24Match[1]) : null;
  const summitCm = summitMatch ? Number(summitMatch[1]) : null;
  const baseCm = baseMatch ? Number(baseMatch[1]) : null;
  const snowDepthCm = summitCm ?? baseCm;
  const snowDepthNote =
    summitCm !== null && baseCm !== null
      ? `山頂 ${summitCm} cm / 山麓 ${baseCm} cm`
      : summitCm !== null
      ? `山頂 ${summitCm} cm`
      : null;

  // Parse Grand Hirafu lift list (<ul class="p-status__lifts">) & course list (<ul class="p-status__course-list">)
  let liftsOpen = null;
  let liftsTotal = null;
  const liftUlMatch = html.match(/<ul class="p-status__lifts">([\s\S]*?)<\/ul>/i);
  if (liftUlMatch) {
    const items = [...liftUlMatch[1].matchAll(/<li class="p-status__lift"[\s\S]*?<\/li>/gi)].map(
      (m) => stripTags(m[0])
    );
    if (items.length > 0) {
      liftsTotal = items.length;
      liftsOpen = items.filter((t) => /運行中|本日営業終了|減速/.test(t) && !/運休|閉鎖/.test(t)).length;
    }
  }

  let coursesOpen = null;
  let coursesTotal = null;
  const courseUlMatch = html.match(/<ul class="p-status__course-list">([\s\S]*?)<\/ul>/i);
  if (courseUlMatch) {
    const items = [...courseUlMatch[1].matchAll(/<li class="p-status__course-item"[\s\S]*?<\/li>/gi)].map(
      (m) => m[0]
    );
    if (items.length > 0) {
      coursesTotal = items.length;
      coursesOpen = items.filter((li) => /p-status__course-state\s+is-open/i.test(li)).length;
    }
  }

  if (snowDepthCm === null && freshSnow24hCm === null) {
    return emptyResult({ error: "無法從二世谷格蘭比羅夫官方頁解析積雪資料" });
  }

  return emptyResult({
    ok: true,
    status: "ok",
    snowDepthCm,
    snowDepthNote,
    freshSnow24hCm,
    freshSnow72hCm: null,
    liftsOpen,
    liftsTotal,
    coursesOpen,
    coursesTotal,
    officialUpdatedAt,
  });
}

/**
 * 2. Rusutsu (snow-and-weather-report HTML + optional get-front.php JSON)
 */
export function parseRusutsu(html, auxJson = null) {
  if (isWafChallenge(html)) {
    return emptyResult({ status: "error", error: "網站回傳驗證頁，無法讀取" });
  }

  const text = stripTags(html);
  let officialUpdatedAt = null;
  const dtMatch = text.match(/更新日時\s*[:：]\s*(\d{4})\/(\d{1,2})\/(\d{1,2})(?:\([^)]+\))?\s*(\d{1,2}):(\d{2})/);
  if (dtMatch) {
    officialUpdatedAt = toJstIso(dtMatch[1], dtMatch[2], dtMatch[3], dtMatch[4], dtMatch[5]);
  }

  const mountains = [];
  for (const label of ["ウエストMt.", "イーストMt.", "Mt.イゾラ"]) {
    const escaped = label.replace(".", "\\.");
    const re = new RegExp(
      `${escaped}[\\s\\S]{0,120}?積雪量\\s*(\\d+)\\s*cm[\\s\\S]{0,80}?24時間降雪量\\s*\\+?(\\d+)\\s*cm`
    );
    const m = text.match(re);
    if (m) {
      mountains.push({ name: label, depth: Number(m[1]), fresh24: Number(m[2]) });
    }
  }

  let snowDepthCm = null;
  let freshSnow24hCm = null;
  let snowDepthNote = null;
  if (mountains.length > 0) {
    snowDepthCm = Math.max(...mountains.map((m) => m.depth));
    freshSnow24hCm = Math.max(...mountains.map((m) => m.fresh24));
    snowDepthNote = mountains.map((m) => `${m.name} ${m.depth}cm`).join(" / ");
  } else {
    const fallbackDepths = [...text.matchAll(/積雪量\s*(\d+)\s*cm/g)].map((m) => Number(m[1]));
    const fallbackFresh = [...text.matchAll(/24時間降雪量\s*\+?(\d+)\s*cm/g)].map((m) => Number(m[1]));
    if (fallbackDepths.length > 0) snowDepthCm = Math.max(...fallbackDepths);
    if (fallbackFresh.length > 0) freshSnow24hCm = Math.max(...fallbackFresh);
  }

  let liftsOpen = null;
  let liftsTotal = null;
  let coursesOpen = null;
  let coursesTotal = null;

  if (auxJson && typeof auxJson === "object") {
    if (Array.isArray(auxJson.lift) && auxJson.lift.length > 0) {
      liftsTotal = auxJson.lift.length;
      // Operating now OR had scheduled operating hours today (sh > 0)
      liftsOpen = auxJson.lift.filter((l) => {
        const stat = String(l.stat || "");
        const sh = Number(l.sh || 0);
        return /運転中|運行中|減速/.test(stat) || (sh > 0 && /営業終了/.test(stat));
      }).length;
    }
    if (auxJson.trail && typeof auxJson.trail === "object") {
      // Rusutsu JSON stores mountain course arrays under { west, east, isola, ... }
      const trailLists = Array.isArray(auxJson.trail)
        ? auxJson.trail
        : [auxJson.trail.west, auxJson.trail.east, auxJson.trail.isola].filter(Array.isArray);
      const flatTrails = trailLists.flat().filter((t) => t && typeof t === "object" && t.nm);
      if (flatTrails.length > 0) {
        coursesTotal = flatTrails.length;
        coursesOpen = flatTrails.filter((t) => /オープン|一部/.test(String(t.stat || ""))).length;
      }
    }
  }

  if (snowDepthCm === null) {
    return emptyResult({ error: "無法從留壽都官方頁解析積雪資料" });
  }

  return emptyResult({
    ok: true,
    status: "ok",
    snowDepthCm,
    snowDepthNote,
    freshSnow24hCm,
    freshSnow72hCm: null,
    liftsOpen,
    liftsTotal,
    coursesOpen,
    coursesTotal,
    officialUpdatedAt,
  });
}

/**
 * 3 & 7. Prince Hotels (Furano & Naeba coursemap pages)
 */
export function parsePrince(html) {
  if (isWafChallenge(html)) {
    return emptyResult({ status: "error", error: "王子大飯店官網回傳反爬驗證頁（Incapsula），保守跳過" });
  }

  const text = stripTags(html);
  const summitMatch = text.match(/山頂\s*(\d+)\s*cm/i);
  const baseMatch = text.match(/山麓\s*(\d+)\s*cm/i);
  const courseMatch = text.match(/コース\s*(\d+)\s*\/\s*(\d+)/);
  const liftMatch = text.match(/リフト\s*(\d+)\s*\/\s*(\d+)/);

  const summitCm = summitMatch ? Number(summitMatch[1]) : null;
  const baseCm = baseMatch ? Number(baseMatch[1]) : null;
  const snowDepthCm = summitCm ?? baseCm;
  const snowDepthNote =
    summitCm !== null && baseCm !== null
      ? `山頂 ${summitCm} cm / 山麓 ${baseCm} cm`
      : null;

  const coursesOpen = courseMatch ? Number(courseMatch[1]) : null;
  const coursesTotal = courseMatch ? Number(courseMatch[2]) : null;
  const liftsOpen = liftMatch ? Number(liftMatch[1]) : null;
  const liftsTotal = liftMatch ? Number(liftMatch[2]) : null;

  if (snowDepthCm === null && liftsOpen === null && coursesOpen === null) {
    return emptyResult({ error: "無法從王子大飯店官網解析積雪與纜車資料" });
  }

  return emptyResult({
    ok: true,
    status: "ok",
    snowDepthCm,
    snowDepthNote,
    freshSnow24hCm: null,
    freshSnow72hCm: null,
    liftsOpen,
    liftsTotal,
    coursesOpen,
    coursesTotal,
    officialUpdatedAt: null,
  });
}

/**
 * 4. Hakuba Happo-One via Hakuba Valley official page
 * (https://www.hakubavalley.com/weather/detail_happo/)
 */
export function parseHakuba(html) {
  if (isWafChallenge(html)) {
    return emptyResult({ status: "error", error: "網站回傳驗證頁，無法讀取" });
  }

  const text = stripTags(html);
  let officialUpdatedAt = null;
  const dtMatch = text.match(/(\d{4})\/(\d{1,2})\/(\d{1,2})\s+(\d{1,2}):(\d{2})\s*現在/);
  if (dtMatch) {
    officialUpdatedAt = toJstIso(dtMatch[1], dtMatch[2], dtMatch[3], dtMatch[4], dtMatch[5]);
  }

  // Extract snow report table rows: エリア | 天気 | 気温(℃) | 積雪(cm) | 今日の降雪(cm) | 累計降雪量(cm) | 雪質
  // Note: "今日の降雪(cm)" is NOT labeled as 24-hour snowfall, so freshSnow24hCm stays null
  // and the official figure is preserved separately in freshSnowNote with its exact label.
  let snowDepthCm = null;
  let snowDepthNote = null;
  let freshSnowNote = null;

  const weatherSectionStart = html.indexOf("WEATHER&SNOW REPORT");
  const liftSectionStart = html.lastIndexOf("LIFT STATUS");
  if (weatherSectionStart !== -1) {
    const weatherHtml = html.slice(
      weatherSectionStart,
      liftSectionStart > weatherSectionStart ? liftSectionStart : weatherSectionStart + 8000
    );
    const rows = [...weatherHtml.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)];
    const areaReadings = [];
    for (const r of rows) {
      const cells = [...r[1].matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((c) =>
        stripTags(c[1])
      );
      if (cells.length >= 5 && /^\d+$/.test(cells[3])) {
        const area = cells[0];
        const depth = Number(cells[3]);
        const freshToday = /^\d+$/.test(cells[4]) ? Number(cells[4]) : null;
        areaReadings.push({ area, depth, freshToday });
      }
    }
    if (areaReadings.length > 0) {
      snowDepthCm = Math.max(...areaReadings.map((a) => a.depth));
      snowDepthNote = areaReadings.map((a) => `${a.area} ${a.depth}cm`).join(" / ");
      const todayEntries = areaReadings
        .filter((a) => a.freshToday !== null)
        .map((a) => `${a.area} ${a.freshToday} cm`);
      if (todayEntries.length > 0) {
        freshSnowNote = `今日降雪 ${todayEntries.join(" / ")}（官方「今日の降雪」，非 24 小時）`;
      }
    }
  }

  let liftsOpen = null;
  let liftsTotal = null;
  if (liftSectionStart !== -1) {
    const liftHtml = html.slice(liftSectionStart, liftSectionStart + 20000);
    const tblMatch = liftHtml.match(/<table[\s\S]*?<\/table>/i);
    if (tblMatch) {
      const rows = [...tblMatch[0].matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)]
        .map((r) => [...r[1].matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map((c) => stripTags(c[1])))
        .filter((cells) => cells.length >= 2);
      if (rows.length > 0) {
        liftsTotal = rows.length;
        // "運行中" or "営業時間外" (ran today, closed after hours) vs "運休中"
        liftsOpen = rows.filter((cells) => {
          const st = cells[1];
          return /運行中|営業時間外|減速/.test(st) && !/運休/.test(st);
        }).length;
      }
    }
  }

  if (snowDepthCm === null) {
    return emptyResult({ error: "無法從 Hakuba Valley 官方頁解析八方尾根積雪資料" });
  }

  return emptyResult({
    ok: true,
    status: "ok",
    snowDepthCm,
    snowDepthNote,
    freshSnow24hCm: null,
    freshSnowNote,
    freshSnow72hCm: null,
    liftsOpen,
    liftsTotal,
    coursesOpen: null,
    coursesTotal: null,
    officialUpdatedAt,
  });
}

/**
 * 5. Nozawa Onsen (https://nozawaski.com/winter/course/)
 */
export function parseNozawa(html, _aux = null, nowDate = new Date()) {
  const refDate = nowDate instanceof Date ? nowDate : new Date();
  if (isWafChallenge(html)) {
    return emptyResult({ status: "error", error: "網站回傳驗證頁，無法讀取" });
  }

  const sectionIdx = html.indexOf('id="now_gelande"');
  const scopeHtml = sectionIdx !== -1 ? html.slice(sectionIdx, sectionIdx + 15000) : html;
  const text = stripTags(scopeHtml);

  let officialUpdatedAt = null;
  const dtMatch = text.match(/(\d{1,2})\/(\d{1,2})\s+(\d{1,2}):(\d{2})\s*更新/);
  if (dtMatch) {
    const m = Number(dtMatch[1]);
    const y = inferSeasonYear(m, refDate);
    officialUpdatedAt = toJstIso(y, m, dtMatch[2], dtMatch[3], dtMatch[4]);
  }

  // Extract per-area blocks (<div class="flex-item">...</div>).
  // Neither "昨日15時～8時 までの積雪量" nor "本日8時からの 積雪量" is a 24-hour snowfall figure,
  // and blank cells must NEVER be treated as 0. Therefore freshSnow24hCm is always null.
  // Any explicitly published per-area values are preserved in freshSnowNote with accurate labels.
  const areas = [];
  const itemChunks = scopeHtml.split(/<div class="flex-item">/i).slice(1);
  for (const chunk of itemChunks) {
    const chunkText = stripTags(chunk);
    const nameMatch = chunkText.match(/([^\s]+エリア)/);
    if (!nameMatch) continue;
    const name = nameMatch[1];
    const depthMatch = chunkText.match(/積雪量\s*(\d+)\s*cm/);
    const overnightMatch = chunkText.match(/昨日15時[～〜~-]8時\s*までの積雪量\s*(\d+)\s*cm/);
    const since8amMatch = chunkText.match(/本日8時からの\s*積雪量\s*(\d+)\s*cm/);
    areas.push({
      name,
      depth: depthMatch ? Number(depthMatch[1]) : null,
      overnight: overnightMatch ? Number(overnightMatch[1]) : null,
      since8am: since8amMatch ? Number(since8amMatch[1]) : null,
    });
  }

  // Fallback for simplified HTML without flex-item wrappers
  if (areas.length === 0) {
    const areaRe = /([^\s]+エリア)([\s\S]*?)(?=[^\s]+エリア|$)/g;
    let am;
    while ((am = areaRe.exec(text)) !== null) {
      const name = am[1];
      const body = am[2];
      const depthMatch = body.match(/積雪量\s*(\d+)\s*cm/);
      const overnightMatch = body.match(/昨日15時[～〜~-]8時\s*までの積雪量\s*(\d+)\s*cm/);
      const since8amMatch = body.match(/本日8時からの\s*積雪量\s*(\d+)\s*cm/);
      if (depthMatch || overnightMatch || since8amMatch) {
        areas.push({
          name,
          depth: depthMatch ? Number(depthMatch[1]) : null,
          overnight: overnightMatch ? Number(overnightMatch[1]) : null,
          since8am: since8amMatch ? Number(since8amMatch[1]) : null,
        });
      }
    }
  }

  let snowDepthCm = null;
  let snowDepthNote = null;
  const depthAreas = areas.filter((a) => a.depth !== null);
  if (depthAreas.length > 0) {
    snowDepthCm = Math.max(...depthAreas.map((a) => a.depth));
    snowDepthNote = depthAreas.map((a) => `${a.name} ${a.depth}cm`).join(" / ");
  } else {
    const m = text.match(/積雪量\s*(\d+)\s*cm/);
    if (m) snowDepthCm = Number(m[1]);
  }

  const noteParts = [];
  const overnightEntries = areas
    .filter((a) => a.overnight !== null)
    .map((a) => `${a.name} ${a.overnight} cm`);
  if (overnightEntries.length > 0) {
    noteParts.push(`昨日 15 時～8 時新雪 ${overnightEntries.join(" / ")}（官方）`);
  }
  const since8amEntries = areas
    .filter((a) => a.since8am !== null)
    .map((a) => `${a.name} ${a.since8am} cm`);
  if (since8amEntries.length > 0) {
    noteParts.push(`本日 8 時起新雪 ${since8amEntries.join(" / ")}（官方）`);
  }
  const freshSnowNote = noteParts.length > 0 ? noteParts.join("；") : null;

  if (snowDepthCm === null) {
    return emptyResult({ error: "無法從野澤溫泉官方頁解析積雪資料" });
  }

  return emptyResult({
    ok: true,
    status: "ok",
    snowDepthCm,
    snowDepthNote,
    freshSnow24hCm: null,
    freshSnowNote,
    freshSnow72hCm: null,
    liftsOpen: null,
    liftsTotal: null,
    coursesOpen: null,
    coursesTotal: null,
    officialUpdatedAt,
  });
}

/**
 * 6. Shiga Kogen (https://www.shigakogen-ski.or.jp/lift/index.php)
 */
export function parseShiga(html) {
  if (isWafChallenge(html)) {
    return emptyResult({ status: "error", error: "網站回傳驗證頁，無法讀取" });
  }

  const snowDepths = [
    ...html.matchAll(/積雪<span>snowfall<\/span><\/p>\s*<p[^>]*>(\d+)\s*cm/gi),
  ].map((m) => Number(m[1]));

  const positiveDepths = snowDepths.filter((n) => n > 0);
  const snowDepthCm =
    positiveDepths.length > 0
      ? Math.max(...positiveDepths)
      : snowDepths.length > 0
      ? Math.max(...snowDepths)
      : null;

  const snowDepthNote =
    positiveDepths.length > 1
      ? `各區域 ${Math.min(...positiveDepths)}–${Math.max(...positiveDepths)} cm（共 ${snowDepths.length} 區）`
      : positiveDepths.length === 1
      ? `已回報區域 ${positiveDepths[0]} cm`
      : null;

  // Lift items use live-list-c (Open), live-list-e (Standby), live-list-d (Closed)
  const liftStatuses = [...html.matchAll(/<p class="live-list-([cde])">([\s\S]*?)<\/p>/gi)].map(
    (m) => ({ cls: m[1].toLowerCase(), text: stripTags(m[2]) })
  );
  let liftsOpen = null;
  let liftsTotal = null;
  if (liftStatuses.length > 0) {
    liftsTotal = liftStatuses.length;
    liftsOpen = liftStatuses.filter(
      (s) => s.cls === "c" || (/運行中|営業終了|減速/.test(s.text) && !/運休/.test(s.text))
    ).length;
  }

  if (snowDepthCm === null && liftsTotal === null) {
    return emptyResult({ error: "無法從志賀高原官方頁解析積雪與纜車資料" });
  }

  return emptyResult({
    ok: true,
    status: "ok",
    snowDepthCm,
    snowDepthNote,
    freshSnow24hCm: null,
    freshSnow72hCm: null,
    liftsOpen,
    liftsTotal,
    coursesOpen: null,
    coursesTotal: null,
    officialUpdatedAt: null,
  });
}

/**
 * 8. GALA Yuzawa (https://gala.co.jp/winter/ + https://gala.co.jp/winter/gelande/)
 */
export function parseGala(topHtml, gelandeHtml = null) {
  if (isWafChallenge(topHtml)) {
    return emptyResult({ status: "error", error: "網站回傳驗證頁，無法讀取" });
  }

  const topText = stripTags(topHtml);
  const depthMatch = topText.match(/積雪\s*(\d+)\s*cm/i);
  const snowDepthCm = depthMatch ? Number(depthMatch[1]) : null;

  let liftsOpen = null;
  let liftsTotal = null;
  let coursesOpen = null;
  let coursesTotal = null;

  if (gelandeHtml && !isWafChallenge(gelandeHtml)) {
    const courseIdx = gelandeHtml.lastIndexOf("コースオープン予定");
    const liftIdx = gelandeHtml.lastIndexOf("リフト運行予定");

    if (courseIdx !== -1 && liftIdx > courseIdx) {
      const courseChunk = gelandeHtml.slice(courseIdx, liftIdx);
      const tblMatch = courseChunk.match(/<table[\s\S]*?<\/table>/i);
      if (tblMatch) {
        const rows = [...tblMatch[0].matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)]
          .map((r) => [...r[1].matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map((c) => stripTags(c[1])))
          .filter((cells) => cells.length >= 2);
        const valid = rows.filter((c) => /^[○△×]$/.test(c[c.length - 1]));
        if (valid.length > 0) {
          coursesTotal = valid.length;
          coursesOpen = valid.filter((c) => /[○△]/.test(c[c.length - 1])).length;
        }
      }
    }

    if (liftIdx !== -1) {
      const liftChunk = gelandeHtml.slice(liftIdx, liftIdx + 12000);
      const tblMatch = liftChunk.match(/<table[\s\S]*?<\/table>/i);
      if (tblMatch) {
        const rows = [...tblMatch[0].matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)]
          .map((r) => [...r[1].matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map((c) => stripTags(c[1])))
          .filter((cells) => cells.length >= 2);
        const valid = rows.filter((c) => /^[○×－-]$/.test(c[c.length - 1]));
        if (valid.length > 0) {
          liftsTotal = valid.length;
          liftsOpen = valid.filter((c) => c[c.length - 1].includes("○")).length;
        }
      }
    }
  }

  if (snowDepthCm === null && liftsTotal === null && coursesTotal === null) {
    return emptyResult({ error: "無法從 GALA 湯澤官方頁解析積雪與纜車資料" });
  }

  return emptyResult({
    ok: true,
    status: "ok",
    snowDepthCm,
    snowDepthNote: null,
    freshSnow24hCm: null,
    freshSnow72hCm: null,
    liftsOpen,
    liftsTotal,
    coursesOpen,
    coursesTotal,
    officialUpdatedAt: null,
  });
}

/**
 * 9. Myoko Akakura Onsen (https://akakura-ski.com/gelande/)
 */
export function parseAkakura(html) {
  if (isWafChallenge(html)) {
    return emptyResult({ status: "error", error: "網站回傳驗證頁，無法讀取" });
  }

  const text = stripTags(html);
  let officialUpdatedAt = null;
  const dtMatch = text.match(/UPDATE\s*:\s*(\d{4})\/(\d{1,2})\/(\d{1,2})\s+(\d{1,2}):(\d{2})/i);
  if (dtMatch) {
    officialUpdatedAt = toJstIso(dtMatch[1], dtMatch[2], dtMatch[3], dtMatch[4], dtMatch[5]);
  }

  // Snow depth appears right after UPDATE timestamp: e.g. "くもり 60 cm -5 ℃"
  const afterUpdate = dtMatch ? text.slice(text.indexOf(dtMatch[0]), text.indexOf(dtMatch[0]) + 200) : text;
  const depthMatch = afterUpdate.match(/(\d+)\s*cm/i);
  const snowDepthCm = depthMatch ? Number(depthMatch[1]) : null;

  const parseMarkedSlice = (chunk) => {
    const rows = [...chunk.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)]
      .map((r) => [...r[1].matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map((c) => stripTags(c[1])))
      .filter((cells) => cells.length >= 3 && /^[○△×]$/.test(cells[2]));
    if (rows.length === 0) return { open: null, total: null };
    return {
      total: rows.length,
      open: rows.filter((c) => c[2] === "○" || c[2] === "△").length,
    };
  };

  const liftIdx = html.indexOf("リフト運行状況");
  const courseIdx = html.indexOf("コースオープン状況");
  const lifts =
    liftIdx !== -1
      ? parseMarkedSlice(
          html.slice(liftIdx, courseIdx > liftIdx ? courseIdx : liftIdx + 15000)
        )
      : { open: null, total: null };
  const courses =
    courseIdx !== -1
      ? parseMarkedSlice(
          html.slice(
            courseIdx,
            html.indexOf("</table>", courseIdx) !== -1
              ? html.indexOf("</table>", courseIdx)
              : courseIdx + 15000
          )
        )
      : { open: null, total: null };

  if (snowDepthCm === null && lifts.total === null) {
    return emptyResult({ error: "無法從赤倉溫泉官方頁解析積雪資料" });
  }

  return emptyResult({
    ok: true,
    status: "ok",
    snowDepthCm,
    snowDepthNote: null,
    freshSnow24hCm: null,
    freshSnow72hCm: null,
    liftsOpen: lifts.open,
    liftsTotal: lifts.total,
    coursesOpen: courses.open,
    coursesTotal: courses.total,
    officialUpdatedAt,
  });
}

/**
 * 10. Zao Onsen (https://zaomountainresort.com/ski/)
 */
export function parseZao(html) {
  if (isWafChallenge(html)) {
    return emptyResult({ status: "error", error: "網站回傳驗證頁，無法讀取" });
  }

  const text = stripTags(html);
  const freshMatch = text.match(/新雪\s*[：:]\s*(\d+)\s*cm/i);
  const depthMatch = text.match(/積雪\s*[：:]\s*(\d+)\s*cm/i);
  const dtMatch = text.match(/最終更新日時[／/]\s*(\d{4})-(\d{2})-(\d{2})\s+(\d{2}):(\d{2})(?::(\d{2}))?/);

  const snowDepthCm = depthMatch ? Number(depthMatch[1]) : null;
  // Official page only labels "新雪：X cm" without specifying a 24-hour period.
  const freshSnowNote = freshMatch
    ? `新雪 ${Number(freshMatch[1])} cm（官方，未標示統計期間）`
    : null;
  const officialUpdatedAt = dtMatch
    ? toJstIso(dtMatch[1], dtMatch[2], dtMatch[3], dtMatch[4], dtMatch[5], dtMatch[6] || 0)
    : null;

  // Lift table: between "ロープウェイ・リフト名" and "コース・ゲレンデ名"
  let liftsOpen = null;
  let liftsTotal = null;
  const liftIdx = html.indexOf("ロープウェイ・リフト名");
  const courseIdx = html.indexOf("コース・ゲレンデ名");

  if (liftIdx !== -1 && courseIdx > liftIdx) {
    const liftChunk = html.slice(liftIdx, courseIdx);
    const rows = [...liftChunk.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)]
      .map((r) => [...r[1].matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map((c) => stripTags(c[1])))
      .filter((cells) => cells.length >= 3);
    if (rows.length > 0) {
      liftsTotal = rows.length;
      liftsOpen = rows.filter((c) => /運行中|本日営業終了|減速/.test(c[2]) && !/運休/.test(c[2])).length;
    }
  }

  let coursesOpen = null;
  let coursesTotal = null;
  if (courseIdx !== -1) {
    const courseChunk = html.slice(courseIdx, courseIdx + 20000);
    const tblEnd = courseChunk.indexOf("</table>");
    const tbl = tblEnd !== -1 ? courseChunk.slice(0, tblEnd) : courseChunk;
    const rows = [...tbl.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)]
      .map((r) => [...r[1].matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map((c) => stripTags(c[1])))
      .filter((cells) => cells.length >= 2 && /営業中|閉鎖中|一部/.test(cells[1]));
    if (rows.length > 0) {
      coursesTotal = rows.length;
      coursesOpen = rows.filter((c) => /営業中|一部/.test(c[1])).length;
    }
  }

  if (snowDepthCm === null && freshSnowNote === null) {
    return emptyResult({ error: "無法從藏王溫泉官方頁解析積雪資料" });
  }

  return emptyResult({
    ok: true,
    status: "ok",
    snowDepthCm,
    snowDepthNote: null,
    freshSnow24hCm: null,
    freshSnowNote,
    freshSnow72hCm: null,
    liftsOpen,
    liftsTotal,
    coursesOpen,
    coursesTotal,
    officialUpdatedAt,
  });
}

/**
 * 11. APPI Kogen (https://www.appi.co.jp/snow-mountain-resort/info/)
 */
export function parseAppi(html, _aux = null, nowDate = new Date()) {
  const refDate = nowDate instanceof Date ? nowDate : new Date();
  if (isWafChallenge(html)) {
    return emptyResult({ status: "error", error: "網站回傳驗證頁，無法讀取" });
  }

  // Strip HTML comments before parsing so commented-out lifts aren't counted
  const noComments = html.replace(/<!--[\s\S]*?-->/g, "");
  const text = stripTags(noComments);

  let officialUpdatedAt = null;
  const dtMatch = text.match(/(\d{1,2})月(\d{1,2})日\s+(\d{1,2}):(\d{2})\s*更新/);
  if (dtMatch) {
    const m = Number(dtMatch[1]);
    const y = inferSeasonYear(m, refDate);
    officialUpdatedAt = toJstIso(y, m, dtMatch[2], dtMatch[3], dtMatch[4]);
  }

  const depthMatch = text.match(/積雪\s*(\d+)\s*cm/i);
  const freshMatch = text.match(/新雪\s*(\d+)\s*cm/i);
  const snowDepthCm = depthMatch ? Number(depthMatch[1]) : null;
  // Official page only labels "新雪 X cm" without specifying a 24-hour period.
  const freshSnowNote = freshMatch
    ? `新雪 ${Number(freshMatch[1])} cm（官方，未標示統計期間）`
    : null;

  let liftsOpen = null;
  let liftsTotal = null;
  const ulMatch = noComments.match(/<ul class="lift-list">([\s\S]*?)<\/ul>/i);
  if (ulMatch) {
    const items = [...ulMatch[1].matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/gi)].map((m) => m[1]);
    if (items.length > 0) {
      liftsTotal = items.length;
      // operating, scheduled, or end (operated earlier today); "-" with no status span means not operating
      liftsOpen = items.filter((li) =>
        /class="(?:operating|end|scheduled|plan)"/i.test(li) || /\d{1,2}:\d{2}\s*[〜～~-]\s*\d{1,2}:\d{2}/.test(li)
      ).length;
    }
  }

  if (snowDepthCm === null && freshSnowNote === null) {
    return emptyResult({ error: "無法從安比高原官方頁解析積雪資料" });
  }

  return emptyResult({
    ok: true,
    status: "ok",
    snowDepthCm,
    snowDepthNote: null,
    freshSnow24hCm: null,
    freshSnowNote,
    freshSnow72hCm: null,
    liftsOpen,
    liftsTotal,
    coursesOpen: null,
    coursesTotal: null,
    officialUpdatedAt,
  });
}

export const OFFICIAL_PARSERS = {
  hirafu: parseHirafu,
  rusutsu: parseRusutsu,
  prince: parsePrince,
  hakuba: parseHakuba,
  nozawa: parseNozawa,
  shiga: parseShiga,
  gala: parseGala,
  akakura: parseAkakura,
  zao: parseZao,
  appi: parseAppi,
};
