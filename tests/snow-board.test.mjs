import test from "node:test";
import assert from "node:assert/strict";

import {
  RobotsChecker,
  evaluateRobots,
  isChallengeOrHtmlBody,
  parseRobotsTxt,
} from "../lib/robots.mjs";
import { formatDualTime, isStale } from "../lib/time.mjs";
import { computeSnowVerdict } from "../lib/verdict.mjs";
import { validateSnowData } from "../lib/schema.mjs";
import {
  parseAmedasStationObs,
  resolveHourlyMapTimestamp,
} from "../lib/parsers/amedas.mjs";
import { parseSnowForecastHtml } from "../lib/parsers/snowForecast.mjs";
import {
  parseAppi,
  parseHakuba,
  parseHirafu,
  parseNozawa,
  parsePrince,
  parseRusutsu,
  parseZao,
} from "../lib/parsers/official.mjs";
import { applyFallbackOnFailure, runFetch } from "../scripts/fetch.mjs";

// ---------------------------------------------------------------------------
// 1. robots.txt parsing & policy checks
// ---------------------------------------------------------------------------
test("robots.txt parses wildcard, specific UA, Allow/Disallow precedence, and wildcards", () => {
  const txt = `
# Global rules
User-agent: *
Disallow: /admin/
Allow: /admin/public.json
Disallow: /resorts/*/9day
Disallow: /*.pdf$
Crawl-delay: 2

User-agent: JapanSnowBoardBot
Disallow: /private/
`;
  const groups = parseRobotsTxt(txt);

  // Specific UA overrides wildcard
  const specificAllowed = evaluateRobots(
    groups,
    "JapanSnowBoardBot/1.0 (+https://example.com)",
    "/admin/secret"
  );
  assert.equal(specificAllowed.allowed, true);

  const specificBlocked = evaluateRobots(
    groups,
    "JapanSnowBoardBot/1.0 (+https://example.com)",
    "/private/data"
  );
  assert.equal(specificBlocked.allowed, false);

  // Wildcard rules for another UA
  const otherAdminBlocked = evaluateRobots(groups, "OtherBot/1.0", "/admin/secret");
  assert.equal(otherAdminBlocked.allowed, false);
  assert.equal(otherAdminBlocked.crawlDelay, 2);

  const otherAllowWins = evaluateRobots(groups, "OtherBot/1.0", "/admin/public.json");
  assert.equal(otherAllowWins.allowed, true);

  const otherWildcard9day = evaluateRobots(groups, "OtherBot/1.0", "/resorts/Niseko/9day/mid");
  assert.equal(otherWildcard9day.allowed, false);

  const otherWildcard6day = evaluateRobots(groups, "OtherBot/1.0", "/resorts/Niseko/6day/mid");
  assert.equal(otherWildcard6day.allowed, true);

  const pdfBlocked = evaluateRobots(groups, "OtherBot/1.0", "/docs/map.pdf");
  assert.equal(pdfBlocked.allowed, false);
});

test("RobotsChecker treats 404 as allowed, 5xx/network/WAF-HTML as conservatively disallowed", async () => {
  const mockFetch = async (url) => {
    if (url.startsWith("https://ok404.example")) {
      return { status: 404, ok: false, headers: new Headers(), text: async () => "Not Found" };
    }
    if (url.startsWith("https://err500.example")) {
      return { status: 503, ok: false, headers: new Headers(), text: async () => "Unavailable" };
    }
    if (url.startsWith("https://waf.example")) {
      return {
        status: 200,
        ok: true,
        headers: new Headers({ "content-type": "text/html" }),
        text: async () =>
          '<html><head><script src="/_Incapsula_Resource"></script></head><body></body></html>',
      };
    }
    if (url.startsWith("https://disallow.example")) {
      return {
        status: 200,
        ok: true,
        headers: new Headers({ "content-type": "text/plain" }),
        text: async () => "User-agent: *\nDisallow: /\n",
      };
    }
    throw new Error("ECONNRESET");
  };

  const checker = new RobotsChecker({
    userAgent: "JapanSnowBoardBot/1.0",
    fetchImpl: mockFetch,
  });

  const r404 = await checker.check("https://ok404.example/snow");
  assert.equal(r404.allowed, true);

  const r503 = await checker.check("https://err500.example/snow");
  assert.equal(r503.allowed, false);
  assert.equal(r503.status, "robots_disallowed");

  const rWaf = await checker.check("https://waf.example/snow");
  assert.equal(rWaf.allowed, false);
  assert.equal(isChallengeOrHtmlBody("<html><body>Incapsula</body></html>", "text/html"), true);

  const rDis = await checker.check("https://disallow.example/snow");
  assert.equal(rDis.allowed, false);

  const rNet = await checker.check("https://neterr.example/snow");
  assert.equal(rNet.allowed, false);
});

// ---------------------------------------------------------------------------
// 2. Staleness & dual timezone formatting
// ---------------------------------------------------------------------------
test("isStale detects expired timestamps accurately based on thresholdHours", () => {
  const now = Date.parse("2026-12-27T12:00:00Z");
  // 5h59m ago -> fresh
  assert.equal(isStale("2026-12-27T06:01:00Z", now, 6), false);
  // exactly 6h ago -> fresh
  assert.equal(isStale("2026-12-27T06:00:00Z", now, 6), false);
  // 6h01m ago -> stale
  assert.equal(isStale("2026-12-27T05:59:00Z", now, 6), true);
  // null or invalid -> stale
  assert.equal(isStale(null, now, 6), true);
  assert.equal(isStale("not-a-date", now, 6), true);
});

test("formatDualTime outputs both JST (UTC+9) and Taiwan (UTC+8) with labels", () => {
  const out = formatDualTime("2026-12-27T09:30:00Z");
  assert.match(out, /12\/27 18:30 \(UTC\+9\)/);
  assert.match(out, /12\/27 17:30 \(UTC\+8\)/);
  assert.equal(formatDualTime(null), "無更新時間");
});

// ---------------------------------------------------------------------------
// 3. Missing values & honest snow-only verdict
// ---------------------------------------------------------------------------
test("computeSnowVerdict returns 資料不足 when official data is missing or stale", () => {
  const now = Date.parse("2026-12-27T12:00:00Z");
  const missingResort = {
    official: { status: "error", fetchedAt: null, snowDepthCm: null, freshSnow24hCm: null },
    forecast: { status: "error", fetchedAt: null, days: null },
  };
  const v1 = computeSnowVerdict(missingResort, { nowMs: now, staleHours: 6 });
  assert.equal(v1.code, "insufficient");
  assert.equal(v1.label, "資料不足");
  assert.equal(v1.basis, "僅依雪況");

  // Stale official data (10 hours old) must not give a confident verdict
  const staleResort = {
    official: {
      status: "ok",
      fetchedAt: "2026-12-27T02:00:00Z",
      snowDepthCm: 200,
      freshSnow24hCm: 30,
    },
    forecast: { status: "error", fetchedAt: null, days: null },
  };
  const v2 = computeSnowVerdict(staleResort, { nowMs: now, staleHours: 6 });
  assert.equal(v2.code, "insufficient");
});

test("computeSnowVerdict derives 去 / 再看看 / 避開 honestly from fresh snow data", () => {
  const now = Date.parse("2026-12-27T12:00:00Z");
  const freshAt = "2026-12-27T11:30:00Z";

  const deepPowder = {
    official: { status: "ok", fetchedAt: freshAt, snowDepthCm: 220, freshSnow24hCm: 15 },
    forecast: {
      status: "ok",
      fetchedAt: freshAt,
      days: [
        { date: "2026-12-27", snowCm: 15, tempMinC: -12, tempMaxC: -8 },
        { date: "2026-12-28", snowCm: 20, tempMinC: -11, tempMaxC: -7 },
        { date: "2026-12-29", snowCm: 10, tempMinC: -10, tempMaxC: -6 },
      ],
    },
  };
  const vGo = computeSnowVerdict(deepPowder, { nowMs: now, staleHours: 6 });
  assert.equal(vGo.code, "go");
  assert.equal(vGo.label, "去");
  assert.equal(vGo.basis, "僅依雪況");

  const thinSnow = {
    official: { status: "ok", fetchedAt: freshAt, snowDepthCm: 20, freshSnow24hCm: 0 },
    forecast: {
      status: "ok",
      fetchedAt: freshAt,
      days: [
        { date: "2026-12-27", snowCm: 2, tempMinC: -3, tempMaxC: 1 },
        { date: "2026-12-28", snowCm: 0, tempMinC: -2, tempMaxC: 2 },
        { date: "2026-12-29", snowCm: 3, tempMinC: -1, tempMaxC: 2 },
      ],
    },
  };
  const vAvoid = computeSnowVerdict(thinSnow, { nowMs: now, staleHours: 6 });
  assert.equal(vAvoid.code, "avoid");
  assert.equal(vAvoid.label, "避開");
});

// ---------------------------------------------------------------------------
// 4. Parsers (AMeDAS, Snow-Forecast, Official)
// ---------------------------------------------------------------------------
test("AMeDAS helpers resolve hourly JST timestamp and filter quality codes", () => {
  const ts = resolveHourlyMapTimestamp("2026-12-27T18:30:00+09:00", 0);
  assert.equal(ts.compact, "20261227180000");
  assert.equal(ts.isoJst, "2026-12-27T18:00:00+09:00");

  const prevTs = resolveHourlyMapTimestamp("2026-12-27T00:20:00+09:00", 1);
  assert.equal(prevTs.compact, "20261226230000");

  const parsed = parseAmedasStationObs({
    snow: [73, 0],
    snow24h: [11, 0],
    temp: [-8.4, 0],
  });
  assert.deepEqual(parsed, { snowDepthCm: 73, snow24hCm: 11, tempC: -8.4 });

  const badQc = parseAmedasStationObs({ snow: [999, 5], snow24h: null, temp: [-2.1, 0] });
  assert.equal(badQc.snowDepthCm, null);
  assert.equal(badQc.tempC, -2.1);
});

test("Snow-Forecast parser sums 3-slot daily snowfall and min/max temperatures", () => {
  const sampleHtml = `
  <table>
    <tr data-row="days">
      <td data-date="2026-12-27" colspan="2">Sun</td>
      <td data-date="2026-12-28" colspan="2">Mon</td>
      <td data-date="2026-12-29" colspan="2">Tue</td>
    </tr>
    <tr data-row="snow">
      <td><div data-value="4.0">4</div></td>
      <td><div data-value="6.0">6</div></td>
      <td><div data-value="10.0">10</div></td>
      <td><div>-</div></td>
      <td><div data-value="2.0">2</div></td>
      <td><div data-value="3.0">3</div></td>
    </tr>
    <tr data-row="temperature-max">
      <td><div data-value="-5.0">-5</div></td>
      <td><div data-value="-7.0">-7</div></td>
      <td><div data-value="-4.0">-4</div></td>
      <td><div data-value="-6.0">-6</div></td>
      <td><div data-value="-3.0">-3</div></td>
      <td><div data-value="-5.0">-5</div></td>
    </tr>
    <tr data-row="temperature-min">
      <td><div data-value="-10.0">-10</div></td>
      <td><div data-value="-12.0">-12</div></td>
      <td><div data-value="-9.0">-9</div></td>
      <td><div data-value="-11.0">-11</div></td>
      <td><div data-value="-8.0">-8</div></td>
      <td><div data-value="-9.0">-9</div></td>
    </tr>
    <tr data-row="phrases">
      <td><span class="forecast-table__phrase">light snow</span></td>
      <td><span class="forecast-table__phrase">heavy snow</span></td>
      <td><span class="forecast-table__phrase">mod. snow</span></td>
      <td><span class="forecast-table__phrase">cloudy</span></td>
      <td><span class="forecast-table__phrase">clear</span></td>
      <td><span class="forecast-table__phrase">light snow</span></td>
    </tr>
  </table>`;

  const res = parseSnowForecastHtml(sampleHtml);
  assert.equal(res.ok, true);
  assert.equal(res.snow3dTotalCm, 25);
  assert.equal(res.days.length, 3);
  assert.deepEqual(res.days[0], {
    date: "2026-12-27",
    snowCm: 10,
    tempMinC: -12,
    tempMaxC: -5,
    weatherZh: "大雪",
  });
});

test("Official parsers extract exact numbers and reject WAF pages", () => {
  const hirafuHtml = `
    <time datetime="2026-12-27T07:34" data-snow-datetime>2026.12.27 7:34AM</time>
    <span>24時間降雪</span><span data-snow-cm="10">10cm</span>
    <span>山頂</span><span data-snow-cm="220">220cm</span>
    <span>山麓</span><span data-snow-cm="80">80cm</span>
    <ul class="p-status__lifts">
      <li class="p-status__lift">リフト1 運行中</li>
      <li class="p-status__lift">リフト2 運休/閉鎖中</li>
    </ul>
    <ul class="p-status__course-list">
      <li class="p-status__course-item"><span class="p-status__course-state is-open">オープン</span></li>
      <li class="p-status__course-item"><span class="p-status__course-state is-close">クローズ</span></li>
    </ul>
  `;
  const parsed = parseHirafu(hirafuHtml);
  assert.equal(parsed.ok, true);
  assert.equal(parsed.snowDepthCm, 220);
  assert.equal(parsed.freshSnow24hCm, 10);
  assert.equal(parsed.freshSnow72hCm, null);
  assert.equal(parsed.liftsOpen, 1);
  assert.equal(parsed.liftsTotal, 2);
  assert.equal(parsed.coursesOpen, 1);
  assert.equal(parsed.coursesTotal, 2);

  const wafRes = parsePrince("<html><script src='/_Incapsula_Resource'></script></html>");
  assert.equal(wafRes.ok, false);
  assert.equal(wafRes.status, "error");
});

test("Only explicitly labeled 24h snowfall populates freshSnow24hCm; Nozawa/Hakuba/Zao/APPI stay null", () => {
  // Nozawa: blank overnight + 本日8時からの 5cm in やまびこエリア -> NOT 24h snowfall
  const nozawaHtml = `
    <div id="now_gelande">
      <div class="flex-item">
        <h4 class="sub-ttl">やまびこエリア<br><span class="font-en">標高：1,407m</span></h4>
        <p><span class="update">12/27 14:04</span> 更新</p>
        <table>
          <tr><th>積雪量</th><td><span class="num">60</span>cm</td></tr>
          <tr><th>昨日15時～8時<br />までの積雪量</th><td><span class="num"></span>cm</td></tr>
          <tr><th>本日8時からの<br />積雪量</th><td><span class="num">5</span>cm</td></tr>
        </table>
      </div>
      <div class="flex-item">
        <h4 class="sub-ttl">上ノ平エリア<br><span class="font-en">標高：1,230m</span></h4>
        <table>
          <tr><th>積雪量</th><td><span class="num">50</span>cm</td></tr>
          <tr><th>昨日15時～8時<br />までの積雪量</th><td><span class="num"></span>cm</td></tr>
          <tr><th>本日8時からの<br />積雪量</th><td><span class="num"></span>cm</td></tr>
        </table>
      </div>
    </div>
  `;
  const nozawa = parseNozawa(nozawaHtml, null, new Date("2026-12-27T09:00:00Z"));
  assert.equal(nozawa.ok, true);
  assert.equal(nozawa.snowDepthCm, 60);
  assert.equal(nozawa.freshSnow24hCm, null);
  assert.match(nozawa.freshSnowNote, /本日 8 時起新雪/);
  assert.match(nozawa.freshSnowNote, /やまびこエリア 5 cm/);

  // Verdict for Nozawa must NOT claim "24h 新雪"
  const verdict = computeSnowVerdict(
    {
      official: {
        status: "ok",
        fetchedAt: "2026-12-27T11:30:00Z",
        snowDepthCm: nozawa.snowDepthCm,
        freshSnow24hCm: nozawa.freshSnow24hCm,
      },
      forecast: {
        status: "ok",
        fetchedAt: "2026-12-27T11:30:00Z",
        days: [
          { date: "2026-12-27", snowCm: 1, tempMinC: -8, tempMaxC: -6 },
          { date: "2026-12-28", snowCm: 7, tempMinC: -4, tempMaxC: -1 },
          { date: "2026-12-29", snowCm: 31, tempMinC: -5, tempMaxC: -3 },
        ],
      },
    },
    { nowMs: Date.parse("2026-12-27T12:00:00Z"), staleHours: 6 }
  );
  assert.doesNotMatch(verdict.reason, /24h 新雪/);

  // Hakuba: 今日の降雪(cm) is not explicitly 24h
  const hakubaHtml = `
    <div>WEATHER&SNOW REPORT 2026/12/27 08:27 現在
      <table>
        <tr><th>エリア</th><th>天気</th><th>気温(℃)</th><th>積雪(cm)</th><th>今日の降雪(cm)</th></tr>
        <tr><td>黒菱</td><td>雪</td><td>-10</td><td>110</td><td>10</td></tr>
      </table>
    </div>
    <div>LIFT STATUS</div>
  `;
  const hakuba = parseHakuba(hakubaHtml);
  assert.equal(hakuba.ok, true);
  assert.equal(hakuba.snowDepthCm, 110);
  assert.equal(hakuba.freshSnow24hCm, null);
  assert.match(hakuba.freshSnowNote, /黒菱 10 cm/);

  // Zao & APPI: generic "新雪" without 24h period -> freshSnow24hCm must be null
  const zao = parseZao(`<p>新雪：<span>0</span>cm</p><p>積雪：<span>25</span>cm</p>`);
  assert.equal(zao.ok, true);
  assert.equal(zao.freshSnow24hCm, null);
  assert.match(zao.freshSnowNote, /新雪 0 cm/);

  const appi = parseAppi(`<div>12月27日 18:00 更新 積雪 80cm 新雪 10cm</div>`, null, new Date("2026-12-27T09:00:00Z"));
  assert.equal(appi.ok, true);
  assert.equal(appi.freshSnow24hCm, null);
  assert.match(appi.freshSnowNote, /新雪 10 cm/);

  // Rusutsu: explicitly labeled 24時間降雪量 -> freshSnow24hCm populated
  const rusutsu = parseRusutsu(
    `更新日時：2026/12/27(日) 7:34 ウエストMt. 積雪量 40cm 24時間降雪量 +15cm Mt.イゾラ 積雪量 50cm 24時間降雪量 +20cm`
  );
  assert.equal(rusutsu.ok, true);
  assert.equal(rusutsu.freshSnow24hCm, 20);
});

// ---------------------------------------------------------------------------
// 5. Source isolation, fallback retaining original fetchedAt, & JSON schema
// ---------------------------------------------------------------------------
test("applyFallbackOnFailure retains previous values AND original fetchedAt (never overwrites time)", () => {
  const prev = {
    status: "ok",
    sourceName: "測試雪場官方",
    sourceUrl: "https://resort.example/snow",
    fetchedAt: "2026-12-26T01:00:00.000Z",
    snowDepthCm: 150,
    error: null,
  };
  const failed = {
    status: "error",
    sourceName: "測試雪場官方",
    sourceUrl: "https://resort.example/snow",
    fetchedAt: null,
    lastAttemptAt: "2026-12-27T10:00:00.000Z",
    snowDepthCm: null,
    error: "HTTP 503",
  };
  const merged = applyFallbackOnFailure(failed, prev);
  assert.equal(merged.snowDepthCm, 150);
  assert.equal(merged.fetchedAt, "2026-12-26T01:00:00.000Z"); // ORIGINAL timestamp preserved!
  assert.equal(merged.lastAttemptAt, "2026-12-27T10:00:00.000Z");
  assert.equal(merged.status, "error");
  assert.equal(merged.retainedFromPrevious, true);
});

test("Single source failure is isolated and does not break other resorts or sources", async () => {
  const twoResorts = [
    {
      id: "resort_broken",
      nameZh: "故障雪場",
      shortNameZh: "故障",
      nameEn: "Broken Resort",
      region: "hokkaido",
      regionZh: "北海道",
      official: {
        sourceName: "故障官網",
        url: "https://broken.example/snow",
        parser: "hirafu",
      },
      forecast: {
        sourceName: "Snow-Forecast.com",
        slug: "Broken",
        url: "https://sf.example/resorts/Broken/6day/mid",
      },
      amedas: {
        stationId: "16217",
        nameJa: "倶知安",
        nameZh: "俱知安",
        altM: 176,
        distanceKm: 6.1,
      },
    },
    {
      id: "resort_ok",
      nameZh: "正常雪場",
      shortNameZh: "正常",
      nameEn: "Healthy Resort",
      region: "nagano",
      regionZh: "長野",
      official: {
        sourceName: "正常官網",
        url: "https://healthy.example/snow",
        parser: "hirafu",
      },
      forecast: {
        sourceName: "Snow-Forecast.com",
        slug: "Healthy",
        url: "https://sf.example/resorts/Healthy/6day/mid",
      },
      amedas: {
        stationId: "48141",
        nameJa: "白馬",
        nameZh: "白馬",
        altM: 701,
        distanceKm: 2.2,
      },
    },
  ];

  const mockFetch = async (url) => {
    if (url.endsWith("/robots.txt")) {
      return { status: 404, ok: false, headers: new Headers(), text: async () => "" };
    }
    if (url.includes("broken.example")) {
      throw new Error("Simulated network outage");
    }
    if (url.includes("healthy.example")) {
      return {
        status: 200,
        ok: true,
        url,
        headers: new Headers(),
        text: async () => `<span>山頂</span><span data-snow-cm="130">130cm</span>`,
      };
    }
    if (url.includes("latest_time.txt")) {
      return {
        status: 200,
        ok: true,
        url,
        headers: new Headers(),
        text: async () => "2026-12-27T18:30:00+09:00",
      };
    }
    if (url.includes("20261227180000.json")) {
      return {
        status: 200,
        ok: true,
        url,
        headers: new Headers(),
        text: async () =>
          JSON.stringify({
            "16217": { snow: [73, 0], snow24h: [11, 0], temp: [-8.4, 0] },
            "48141": { snow: [15, 0], snow24h: [5, 0], temp: [-3.2, 0] },
          }),
      };
    }
    // Snow-forecast failure for broken, success for healthy
    if (url.includes("Broken")) {
      return { status: 500, ok: false, url, headers: new Headers(), text: async () => "err" };
    }
    return {
      status: 200,
      ok: true,
      url,
      headers: new Headers(),
      text: async () => `
        <table>
          <tr data-row="days">
            <td data-date="2026-12-27" colspan="1">Sun</td>
            <td data-date="2026-12-28" colspan="1">Mon</td>
            <td data-date="2026-12-29" colspan="1">Tue</td>
          </tr>
          <tr data-row="snow"><td><div data-value="5.0">5</div></td><td><div data-value="10.0">10</div></td><td><div data-value="5.0">5</div></td></tr>
          <tr data-row="temperature-max"><td><div data-value="-4">-4</div></td><td><div data-value="-3">-3</div></td><td><div data-value="-5">-5</div></td></tr>
          <tr data-row="temperature-min"><td><div data-value="-9">-9</div></td><td><div data-value="-8">-8</div></td><td><div data-value="-10">-10</div></td></tr>
        </table>
      `,
    };
  };

  const result = await runFetch({
    resorts: twoResorts,
    fetchImpl: mockFetch,
    delayMs: 0,
    nowDate: new Date("2026-12-27T10:00:00Z"),
  });

  const broken = result.resorts.find((r) => r.id === "resort_broken");
  const healthy = result.resorts.find((r) => r.id === "resort_ok");

  assert.equal(broken.official.status, "error");
  assert.equal(broken.official.snowDepthCm, null);
  assert.equal(broken.amedas.status, "ok");
  assert.equal(broken.amedas.snowDepthCm, 73);

  assert.equal(healthy.official.status, "ok");
  assert.equal(healthy.official.snowDepthCm, 130);
  assert.equal(healthy.forecast.status, "ok");
  assert.equal(healthy.forecast.snow3dTotalCm, 20);
  assert.equal(healthy.amedas.status, "ok");
  assert.equal(healthy.amedas.snowDepthCm, 15);
});

test("validateSnowData checks root and 11-resort schema contract", () => {
  const invalid = validateSnowData({ schemaVersion: 1, resorts: [] });
  assert.equal(invalid.valid, false);
  assert.ok(invalid.errors.length > 0);
});
