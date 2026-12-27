/**
 * Snow-Forecast.com 6-day mid-mountain forecast HTML parser.
 *
 * Extracts daily date (YYYY-MM-DD), daily total snowfall (cm),
 * max temp (°C), min temp (°C), and dominant weather phrase.
 */

function extractRow(html, rowName) {
  const re = new RegExp(
    `<tr[^>]*data-row="${rowName}"[^>]*>([\\s\\S]*?)<\\/tr>`,
    "i"
  );
  const m = html.match(re);
  return m ? m[1] : null;
}

function extractDaySpans(daysRowHtml) {
  const days = [];
  const tdRe = /<td\b([^>]*)>/gi;
  let m;
  while ((m = tdRe.exec(daysRowHtml)) !== null) {
    const attrs = m[1];
    const dateMatch = attrs.match(/data-date="(\d{4}-\d{2}-\d{2})"/i);
    if (!dateMatch) continue;
    const colspanMatch = attrs.match(/colspan="(\d+)"/i);
    const colspan = colspanMatch ? Number(colspanMatch[1]) : 1;
    days.push({ date: dateMatch[1], colspan });
  }
  return days;
}

function extractTdCells(rowHtml) {
  const cells = [];
  const tdRe = /<td\b[^>]*>([\s\S]*?)<\/td>/gi;
  let m;
  while ((m = tdRe.exec(rowHtml)) !== null) {
    cells.push(m[1]);
  }
  return cells;
}

function parseCellNumber(cellHtml, { defaultZero = false } = {}) {
  const attrMatch = cellHtml.match(/data-value="(-?\d+(?:\.\d+)?)"/i);
  if (attrMatch) {
    const n = Number(attrMatch[1]);
    return Number.isFinite(n) ? n : null;
  }
  const text = cellHtml.replace(/<[^>]+>/g, " ").trim();
  if (!text || text === "-" || text === "—") {
    return defaultZero ? 0 : null;
  }
  const numMatch = text.match(/-?\d+(?:\.\d+)?/);
  if (numMatch) {
    const n = Number(numMatch[0]);
    return Number.isFinite(n) ? n : null;
  }
  return defaultZero ? 0 : null;
}

function parsePhrase(cellHtml) {
  const m = cellHtml.match(/forecast-table__phrase[^>]*>([^<]+)</i);
  return m ? m[1].trim() : null;
}

const PHRASE_ZH = {
  "heavy snow": "大雪",
  "mod. snow": "中雪",
  "light snow": "小雪",
  "snow shwrs": "陣雪",
  "rain shwrs": "陣雨",
  "light rain": "小雨",
  "mod. rain": "中雨",
  "heavy rain": "大雨",
  "some clouds": "多雲",
  "part cloud": "晴時多雲",
  "cloudy": "陰天",
  "clear": "晴朗",
};

function translatePhrase(en) {
  if (!en) return null;
  const key = en.toLowerCase().trim();
  return PHRASE_ZH[key] || en;
}

export function parseSnowForecastHtml(html) {
  if (!html || typeof html !== "string") {
    return { ok: false, error: "預報 HTML 為空" };
  }

  const daysRow = extractRow(html, "days");
  const snowRow = extractRow(html, "snow");
  const maxRow = extractRow(html, "temperature-max");
  const minRow = extractRow(html, "temperature-min");
  const phraseRow = extractRow(html, "phrases");

  if (!daysRow || !snowRow || !maxRow || !minRow) {
    return { ok: false, error: "找不到 Snow-Forecast 預報表格欄位" };
  }

  const daySpans = extractDaySpans(daysRow);
  const snowCells = extractTdCells(snowRow);
  const maxCells = extractTdCells(maxRow);
  const minCells = extractTdCells(minRow);
  const phraseCells = phraseRow ? extractTdCells(phraseRow) : [];

  if (daySpans.length === 0 || snowCells.length === 0) {
    return { ok: false, error: "Snow-Forecast 預報資料列為空" };
  }

  // Elevation label if present (e.g. "mid mountain" elevation in meters)
  let elevationM = null;
  const elevMatch = html.match(
    /forecast-table-elevation-switcher__item--active[\s\S]{0,250}?(\d{3,4})\s*<span[^>]*>m/i
  );
  if (elevMatch) elevationM = Number(elevMatch[1]);

  const days = [];
  let cursor = 0;

  for (const span of daySpans) {
    const count = span.colspan;
    const sliceSnow = snowCells.slice(cursor, cursor + count);
    const sliceMax = maxCells.slice(cursor, cursor + count);
    const sliceMin = minCells.slice(cursor, cursor + count);
    const slicePhrases = phraseCells.slice(cursor, cursor + count);
    cursor += count;

    if (sliceSnow.length === 0) continue;

    const snowVals = sliceSnow.map((c) => parseCellNumber(c, { defaultZero: true }));
    const maxVals = sliceMax.map((c) => parseCellNumber(c)).filter((v) => v !== null);
    const minVals = sliceMin.map((c) => parseCellNumber(c)).filter((v) => v !== null);
    const phrases = slicePhrases.map(parsePhrase).filter(Boolean);

    const snowTotal = Math.round(
      snowVals.reduce((acc, v) => acc + (typeof v === "number" ? v : 0), 0)
    );
    const tempMaxC = maxVals.length > 0 ? Math.round(Math.max(...maxVals)) : null;
    const tempMinC = minVals.length > 0 ? Math.round(Math.min(...minVals)) : null;

    // Pick most impactful phrase (prefer snow > rain > cloud > clear)
    let chosenPhrase = phrases[0] || null;
    for (const p of phrases) {
      if (/heavy snow/i.test(p)) {
        chosenPhrase = p;
        break;
      }
      if (/snow/i.test(p) && !/heavy snow/i.test(chosenPhrase || "")) {
        chosenPhrase = p;
      }
    }

    days.push({
      date: span.date,
      snowCm: snowTotal,
      tempMinC,
      tempMaxC,
      weatherZh: translatePhrase(chosenPhrase),
    });
  }

  if (days.length < 3) {
    return { ok: false, error: `解析到的預報天數不足（僅 ${days.length} 天）` };
  }

  const sumDays = (n) =>
    days.slice(0, n).reduce((acc, d) => acc + (typeof d.snowCm === "number" ? d.snowCm : 0), 0);

  return {
    ok: true,
    elevationBand: "中腹 (mid)",
    elevationM,
    snow3dTotalCm: sumDays(3),
    snow6dTotalCm: sumDays(6),
    days: days.slice(0, 6),
  };
}
