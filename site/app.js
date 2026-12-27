/**
 * japan-snow-board frontend (Phase 1: Snow Conditions)
 *
 * Loads live data from raw.githubusercontent.com with cache-busting query;
 * falls back to built-in ./data/snow.json snapshot on failure or timeout.
 */

const LIVE_DATA_URL =
  "https://raw.githubusercontent.com/swarchen/japan-snow-board/main/data/snow.json";
const SNAPSHOT_DATA_URL = "./data/snow.json";
const LIVE_FETCH_TIMEOUT_MS = 8000;
const DEFAULT_STALE_HOURS = 6;

const state = {
  data: null,
  sourceMode: "loading", // 'live' | 'snapshot' | 'error'
  loadError: null,
  selectedRegion: "all",
  sortBy: "default",
};

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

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

function formatDualTime(isoString) {
  if (!isoString) return "無更新時間";
  const jst = formatInOffset(isoString, 9);
  const tw = formatInOffset(isoString, 8);
  if (!jst || !tw) return "無更新時間";
  return `日本 ${jst} (UTC+9) ／ 台灣 ${tw} (UTC+8)`;
}

function isStaleTimestamp(isoString, thresholdHours = DEFAULT_STALE_HOURS, nowMs = Date.now()) {
  if (!isoString) return true;
  const ms = Date.parse(isoString);
  if (!Number.isFinite(ms)) return true;
  return nowMs - ms > thresholdHours * 3600 * 1000;
}

function formatAgeHours(isoString, nowMs = Date.now()) {
  if (!isoString) return null;
  const ms = Date.parse(isoString);
  if (!Number.isFinite(ms)) return null;
  const hrs = Math.max(0, (nowMs - ms) / 3600000);
  return hrs < 1 ? `${Math.round(hrs * 60)} 分鐘前` : `${hrs.toFixed(1)} 小時前`;
}

function formatForecastDate(dateStr) {
  const parts = String(dateStr || "").split("-");
  if (parts.length !== 3) return { label: dateStr || "-", isWeekend: false };
  const d = new Date(Date.UTC(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2])));
  const wdNames = ["日", "一", "二", "三", "四", "五", "六"];
  const wd = d.getUTCDay();
  return {
    label: `${Number(parts[1])}/${Number(parts[2])}(${wdNames[wd]})`,
    isWeekend: wd === 0 || wd === 6,
  };
}

function computeSnowVerdict(resort, staleHours, nowMs = Date.now()) {
  const official = resort?.official;
  const forecast = resort?.forecast;

  const officialFresh =
    official &&
    official.status === "ok" &&
    official.fetchedAt &&
    !isStaleTimestamp(official.fetchedAt, staleHours, nowMs);

  const forecastFresh =
    forecast &&
    forecast.status === "ok" &&
    forecast.fetchedAt &&
    !isStaleTimestamp(forecast.fetchedAt, staleHours, nowMs) &&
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

function statusLabelZh(status) {
  switch (status) {
    case "ok":
      return "正常";
    case "robots_disallowed":
      return "robots.txt 限制跳過";
    case "parse_failed":
      return "頁面解析失敗";
    case "error":
      return "連線或讀取失敗";
    default:
      return "未知狀態";
  }
}

function renderSourceMeta(src, staleHours, { observedAt = null, extraLink = null } = {}) {
  const hasTimestamp = Boolean(src?.fetchedAt);
  const stale = hasTimestamp && isStaleTimestamp(src.fetchedAt, staleHours);
  const age = hasTimestamp ? formatAgeHours(src.fetchedAt) : null;

  const sourceLink = src?.sourceUrl
    ? `<a href="${escapeHtml(src.sourceUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(src.sourceName || "原始來源")}</a>`
    : escapeHtml(src?.sourceName || "未知來源");

  const extraLinkHtml = extraLink
    ? ` ／ <a href="${escapeHtml(extraLink)}" target="_blank" rel="noopener noreferrer">纜車雪道頁</a>`
    : "";

  const timeLine = hasTimestamp
    ? `抓取：${escapeHtml(formatDualTime(src.fetchedAt))}${age ? `（${escapeHtml(age)}）` : ""}`
    : `抓取：無成功紀錄（最後嘗試 ${escapeHtml(formatDualTime(src?.lastAttemptAt))}）`;

  const observedLine = observedAt
    ? `<div class="meta-time">觀測／公布：${escapeHtml(formatDualTime(observedAt))}</div>`
    : "";

  const errorLine =
    src?.status && src.status !== "ok"
      ? `<div class="meta-err">狀態：${escapeHtml(statusLabelZh(src.status))}${src.error ? `（${escapeHtml(src.error)}）` : ""}${src.retainedFromPrevious ? "；暫保留上次成功資料" : ""}</div>`
      : "";

  const staleNotice = stale ? `<div class="meta-err">⚠ 此來源已超過 ${staleHours} 小時未更新（過期）</div>` : "";

  return `
    <div class="source-meta">
      <div>來源：${sourceLink}${extraLinkHtml}</div>
      <div class="meta-time">${timeLine}</div>
      ${observedLine}
      ${staleNotice}
      ${errorLine}
    </div>
  `;
}

function renderOfficialSection(resort, staleHours) {
  const off = resort.official || {};
  const stale = Boolean(off.fetchedAt) && isStaleTimestamp(off.fetchedAt, staleHours);
  const hasDepth = typeof off.snowDepthCm === "number";
  const has24 = typeof off.freshSnow24hCm === "number";
  const has72 = typeof off.freshSnow72hCm === "number";
  const hasLifts = typeof off.liftsOpen === "number";
  const hasCourses = typeof off.coursesOpen === "number";

  const badges = [];
  if (stale) badges.push('<span class="badge-stale">過期</span>');
  if (off.status && off.status !== "ok") {
    badges.push(`<span class="badge-warn">${escapeHtml(statusLabelZh(off.status))}</span>`);
  }

  const liftTile = `
      <div class="metric-box">
        <div class="metric-label">纜車開放數</div>
        <div class="metric-value ${hasLifts ? "" : "is-nodata"}">${
          hasLifts
            ? `${off.liftsOpen}${typeof off.liftsTotal === "number" ? ` / ${off.liftsTotal}` : ""}`
            : "無資料"
        }</div>
      </div>`;

  const courseTile = `
      <div class="metric-box">
        <div class="metric-label">雪道開放數</div>
        <div class="metric-value ${hasCourses ? "" : "is-nodata"}">${
          hasCourses
            ? `${off.coursesOpen}${typeof off.coursesTotal === "number" ? ` / ${off.coursesTotal}` : ""}`
            : "無資料"
        }</div>
      </div>`;

  const freshNoteHtml = off.freshSnowNote
    ? `<div class="metric-sub">${escapeHtml(off.freshSnowNote)}</div>`
    : "";

  return `
    <div class="data-section" data-section="official">
      <div class="section-title-row">
        <h3 class="section-title">官方雪況</h3>
        <div>${badges.join(" ")}</div>
      </div>

      <div class="metrics-grid">
        <div class="metric-box metric-primary">
          <div class="metric-label">官方積雪深度</div>
          <div class="metric-value ${hasDepth ? "" : "is-nodata"}">${hasDepth ? `${off.snowDepthCm} cm` : "無資料"}</div>
          ${off.snowDepthNote ? `<div class="metric-sub">${escapeHtml(off.snowDepthNote)}</div>` : ""}
        </div>

        <div class="metric-box">
          <div class="metric-label">24 小時新雪</div>
          <div class="metric-value ${has24 ? "" : "is-nodata"}">${has24 ? `${off.freshSnow24hCm} cm` : "無資料"}</div>
        </div>

        <div class="metric-box">
          <div class="metric-label">72 小時新雪</div>
          <div class="metric-value ${has72 ? "" : "is-nodata"}">${has72 ? `${off.freshSnow72hCm} cm` : "無資料"}</div>
        </div>

        ${liftTile}
        ${courseTile}
      </div>

      ${freshNoteHtml}

      ${renderSourceMeta(off, staleHours, {
        observedAt: off.officialUpdatedAt,
        extraLink: off.auxSourceUrl,
      })}
    </div>
  `;
}

function renderForecastSection(resort, staleHours) {
  const fc = resort.forecast || {};
  const stale = Boolean(fc.fetchedAt) && isStaleTimestamp(fc.fetchedAt, staleHours);
  const days = Array.isArray(fc.days) ? fc.days : [];

  const badges = [];
  if (stale) badges.push('<span class="badge-stale">過期</span>');
  if (fc.status && fc.status !== "ok") {
    badges.push(`<span class="badge-warn">${escapeHtml(statusLabelZh(fc.status))}</span>`);
  }

  let bodyHtml;
  if (days.length === 0) {
    bodyHtml = `<div class="metric-box"><div class="metric-value is-nodata">無資料</div></div>`;
  } else {
    const elevNote = fc.elevationM ? `（中腹 ${fc.elevationM}m）` : "（中腹）";
    const summaryHtml = `
      <div class="forecast-summary">
        <span>未來 3 天：${typeof fc.snow3dTotalCm === "number" ? `${fc.snow3dTotalCm} cm` : "無資料"}</span>
        <span>未來 ${days.length} 天：${typeof fc.snow6dTotalCm === "number" ? `${fc.snow6dTotalCm} cm` : "無資料"}</span>
      </div>
    `;
    const cellsHtml = days
      .map((d) => {
        const { label, isWeekend } = formatForecastDate(d.date);
        const snowText = typeof d.snowCm === "number" ? `${d.snowCm} cm` : "無資料";
        const isZero = d.snowCm === 0;
        const tempText =
          typeof d.tempMinC === "number" && typeof d.tempMaxC === "number"
            ? `${d.tempMinC}°～${d.tempMaxC}°C`
            : "無資料";
        return `
          <div class="forecast-day ${isWeekend ? "is-weekend" : ""} ${d.snowCm > 0 ? "has-snow" : ""}">
            <div class="fd-date">${escapeHtml(label)}</div>
            <div class="fd-snow ${isZero ? "is-zero" : ""}">${escapeHtml(snowText)}</div>
            <div class="fd-temp">${escapeHtml(tempText)}</div>
            <div class="fd-wx">${escapeHtml(d.weatherZh || "")}</div>
          </div>
        `;
      })
      .join("");

    bodyHtml = `
      ${summaryHtml}
      <div class="forecast-grid">${cellsHtml}</div>
      <div class="metric-sub">預報高度：${escapeHtml(elevNote)}</div>
    `;
  }

  return `
    <div class="data-section" data-section="forecast">
      <div class="section-title-row">
        <h3 class="section-title">未來 3–6 天降雪與氣溫預報</h3>
        <div>${badges.join(" ")}</div>
      </div>
      ${bodyHtml}
      ${renderSourceMeta(fc, staleHours)}
    </div>
  `;
}

function renderAmedasSection(resort, staleHours) {
  const am = resort.amedas || {};
  const stale = Boolean(am.fetchedAt) && isStaleTimestamp(am.fetchedAt, staleHours);
  const hasDepth = typeof am.snowDepthCm === "number";

  const badges = [];
  if (stale) badges.push('<span class="badge-stale">過期</span>');
  if (am.status && am.status !== "ok") {
    badges.push(`<span class="badge-warn">${escapeHtml(statusLabelZh(am.status))}</span>`);
  }

  const extras = [];
  if (typeof am.snow24hCm === "number") extras.push(`24h 降雪 ${am.snow24hCm} cm`);
  if (typeof am.tempC === "number") extras.push(`氣溫 ${am.tempC}°C`);
  if (typeof am.altitudeM === "number") extras.push(`測站海拔 ${am.altitudeM}m`);
  if (typeof am.distanceKm === "number") extras.push(`距雪場約 ${am.distanceKm} km`);

  return `
    <div class="data-section" data-section="amedas">
      <div class="section-title-row">
        <h3 class="section-title">氣象廳 AMeDAS 交叉比對</h3>
        <div>${badges.join(" ")}</div>
      </div>

      <div class="amedas-box">
        <div class="amedas-main">
          <span class="amedas-station">測站：${escapeHtml(am.stationNameZh || am.stationNameJa || "未知")}（${escapeHtml(am.stationNameJa || "")}）</span>
          <span class="amedas-depth ${hasDepth ? "" : "is-nodata"}">${hasDepth ? `積雪 ${am.snowDepthCm} cm` : "無資料"}</span>
        </div>
        ${extras.length > 0 ? `<div class="amedas-extra">${escapeHtml(extras.join(" · "))}</div>` : ""}
      </div>

      ${renderSourceMeta(am, staleHours, { observedAt: am.observedAt })}
    </div>
  `;
}

function renderResortCard(resort, staleHours) {
  const verdict = computeSnowVerdict(resort, staleHours);
  return `
    <article class="resort-card" data-resort-id="${escapeHtml(resort.id)}" data-region="${escapeHtml(resort.region)}">
      <div class="card-header">
        <div class="resort-title-group">
          <span class="region-chip">${escapeHtml(resort.regionZh)}</span>
          <h2 class="resort-name">${escapeHtml(resort.nameZh)}</h2>
          <div class="resort-en">${escapeHtml(resort.nameEn)}</div>
        </div>
      </div>

      <div class="verdict-box verdict-${escapeHtml(verdict.code)}">
        <div class="verdict-head">
          <span class="verdict-label">${escapeHtml(verdict.label)}</span>
          <span class="verdict-basis">${escapeHtml(verdict.basis)}</span>
        </div>
        <p class="verdict-reason">${escapeHtml(verdict.reason)}</p>
      </div>

      ${renderOfficialSection(resort, staleHours)}
      ${renderForecastSection(resort, staleHours)}
      ${renderAmedasSection(resort, staleHours)}
    </article>
  `;
}

function getSortedResorts(resorts) {
  const list = [...resorts];
  const numOrNeg = (v) => (typeof v === "number" ? v : -1);
  switch (state.sortBy) {
    case "depth_desc":
      list.sort((a, b) => numOrNeg(b.official?.snowDepthCm) - numOrNeg(a.official?.snowDepthCm));
      break;
    case "forecast3d_desc":
      list.sort((a, b) => numOrNeg(b.forecast?.snow3dTotalCm) - numOrNeg(a.forecast?.snow3dTotalCm));
      break;
    case "fresh24_desc":
      list.sort((a, b) => numOrNeg(b.official?.freshSnow24hCm) - numOrNeg(a.official?.freshSnow24hCm));
      break;
    default:
      break;
  }
  return list;
}

function renderHeaderStatus() {
  const badge = document.getElementById("source-mode-badge");
  const timesEl = document.getElementById("last-updated-text");
  const healthEl = document.getElementById("source-health-text");
  const footerStale = document.getElementById("footer-stale-hours");

  const staleHours = state.data?.staleThresholdHours || DEFAULT_STALE_HOURS;
  if (footerStale) footerStale.textContent = String(staleHours);

  if (state.sourceMode === "live") {
    badge.className = "source-mode-badge is-live";
    badge.textContent = "線上最新資料";
    const generated = formatDualTime(state.data.generatedAt);
    const staleGlobal = isStaleTimestamp(state.data.generatedAt, staleHours);
    timesEl.textContent = `資料最後更新：${generated}${staleGlobal ? "（已過期）" : ""}`;
  } else if (state.sourceMode === "snapshot") {
    badge.className = "source-mode-badge is-snapshot";
    badge.textContent = "內建快照（線上讀取失敗）";
    const generated = formatDualTime(state.data.generatedAt);
    timesEl.textContent = `內建快照時間：${generated}`;
  } else if (state.sourceMode === "error") {
    badge.className = "source-mode-badge is-error";
    badge.textContent = "資料載入失敗";
    timesEl.textContent = `錯誤：${state.loadError || "無法讀取雪況資料"}`;
    healthEl.textContent = "";
    return;
  }

  if (state.data?.summary) {
    const s = state.data.summary;
    const snapNote =
      state.sourceMode === "snapshot" && state.loadError
        ? `（線上失敗原因：${state.loadError}）`
        : "";
    healthEl.textContent = `來源正常：官方 ${s.officialOk}/${s.totalResorts} · 預報 ${s.forecastOk}/${s.totalResorts} · AMeDAS ${s.amedasOk}/${s.totalResorts}${snapNote}`;
  }
}

function renderList() {
  const listEl = document.getElementById("resort-list");
  if (!state.data || !Array.isArray(state.data.resorts)) {
    listEl.innerHTML = `<div class="error-placeholder">無法顯示雪場資料，請稍後重試。</div>`;
    return;
  }

  const staleHours = state.data.staleThresholdHours || DEFAULT_STALE_HOURS;
  const filtered =
    state.selectedRegion === "all"
      ? state.data.resorts
      : state.data.resorts.filter((r) => r.region === state.selectedRegion);
  const sorted = getSortedResorts(filtered);

  listEl.innerHTML = sorted.map((r) => renderResortCard(r, staleHours)).join("");
}

async function fetchJsonWithTimeout(url, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      cache: "no-store",
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

async function loadData() {
  const badge = document.getElementById("source-mode-badge");
  badge.className = "source-mode-badge is-loading";
  badge.textContent = "讀取線上最新資料…";

  const cacheBustUrl = `${LIVE_DATA_URL}?t=${Date.now()}`;
  try {
    const liveData = await fetchJsonWithTimeout(cacheBustUrl, LIVE_FETCH_TIMEOUT_MS);
    if (!liveData || !Array.isArray(liveData.resorts)) {
      throw new Error("線上 JSON 格式無效");
    }
    state.data = liveData;
    state.sourceMode = "live";
    state.loadError = null;
  } catch (liveErr) {
    const reason = liveErr?.name === "AbortError" ? "連線逾時" : liveErr?.message || "連線失敗";
    try {
      const snapData = await fetchJsonWithTimeout(`${SNAPSHOT_DATA_URL}?t=${Date.now()}`, 5000);
      if (!snapData || !Array.isArray(snapData.resorts)) {
        throw new Error("內建快照格式無效");
      }
      state.data = snapData;
      state.sourceMode = "snapshot";
      state.loadError = reason;
    } catch (snapErr) {
      state.data = null;
      state.sourceMode = "error";
      state.loadError = `${reason}；快照亦無法讀取（${snapErr?.message || "未知錯誤"}）`;
    }
  }

  renderHeaderStatus();
  renderList();
}

function bindEvents() {
  const tabs = document.getElementById("region-tabs");
  tabs?.addEventListener("click", (e) => {
    const btn = e.target.closest(".region-tab");
    if (!btn) return;
    state.selectedRegion = btn.dataset.region || "all";
    tabs.querySelectorAll(".region-tab").forEach((el) => {
      const active = el === btn;
      el.classList.toggle("is-active", active);
      el.setAttribute("aria-selected", String(active));
    });
    renderList();
  });

  const sortSelect = document.getElementById("sort-select");
  sortSelect?.addEventListener("change", (e) => {
    state.sortBy = e.target.value;
    renderList();
  });

  const refreshBtn = document.getElementById("refresh-btn");
  refreshBtn?.addEventListener("click", () => {
    loadData();
  });
}

bindEvents();
loadData();
