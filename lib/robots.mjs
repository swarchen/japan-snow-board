/**
 * RFC 9309-inspired robots.txt parser and checker.
 *
 * Rules per project spec:
 * - 404 on /robots.txt -> allowed
 * - 5xx, 401/403, network/timeout error, or anti-bot HTML challenge -> conservatively disallow
 * - Specific User-agent groups take precedence over '*'
 * - Longest matching path rule wins; Allow wins over Disallow on tie
 * - Supports '*' wildcards and '$' end-of-path anchor
 */

/**
 * Detect whether a 200 response body looks like an HTML page / WAF challenge
 * rather than a plain-text robots.txt file.
 */
export function isChallengeOrHtmlBody(body, contentType = "") {
  const ct = String(contentType || "").toLowerCase();
  const trimmed = String(body || "").trimStart();
  if (/incapsula|cf-browser-verification|captcha|access denied/i.test(trimmed)) {
    return true;
  }
  if (ct.includes("text/html") && /^<!doctype html|^<html/i.test(trimmed)) {
    return true;
  }
  if (/^<!doctype html|^<html/i.test(trimmed)) {
    return true;
  }
  return false;
}

/**
 * Parse robots.txt text into groups:
 * [{ agents: string[], rules: [{ type: 'allow'|'disallow', pattern: string }], crawlDelay: number|null }]
 */
export function parseRobotsTxt(text) {
  const groups = [];
  let current = null;
  let sawRuleInCurrent = false;

  const lines = String(text || "").split(/\r?\n/);
  for (const rawLine of lines) {
    const hashIdx = rawLine.indexOf("#");
    const clean = (hashIdx >= 0 ? rawLine.slice(0, hashIdx) : rawLine).trim();
    if (!clean) continue;

    const colonIdx = clean.indexOf(":");
    if (colonIdx === -1) continue;

    const field = clean.slice(0, colonIdx).trim().toLowerCase();
    const value = clean.slice(colonIdx + 1).trim();

    if (field === "user-agent") {
      if (!current || sawRuleInCurrent) {
        current = { agents: [], rules: [], crawlDelay: null };
        groups.push(current);
        sawRuleInCurrent = false;
      }
      if (value) current.agents.push(value.toLowerCase());
    } else if (field === "allow" || field === "disallow") {
      if (!current) continue;
      sawRuleInCurrent = true;
      if (value === "") {
        // Empty Disallow means allow all (ignore empty disallow; empty allow is a no-op)
        continue;
      }
      current.rules.push({ type: field, pattern: value });
    } else if (field === "crawl-delay") {
      if (!current) continue;
      sawRuleInCurrent = true;
      const num = Number(value);
      if (Number.isFinite(num) && num >= 0) {
        current.crawlDelay = num;
      }
    }
  }

  return groups;
}

/**
 * Convert a robots.txt path pattern (supporting '*' and trailing '$') to RegExp.
 */
function patternToRegex(pattern) {
  const endAnchored = pattern.endsWith("$");
  const core = endAnchored ? pattern.slice(0, -1) : pattern;
  const escaped = core
    .split("*")
    .map((part) => part.replace(/[.+?^${}()|[\]\\]/g, "\\$&"))
    .join(".*");
  return new RegExp("^" + escaped + (endAnchored ? "$" : ""));
}

/**
 * Evaluate whether a URL path (+ optional query) is allowed for a given user-agent string.
 * Returns { allowed: boolean, reason: string, crawlDelay: number | null, matchedRule: string | null }
 */
export function evaluateRobots(groups, userAgent, pathAndQuery) {
  const uaLower = String(userAgent || "").toLowerCase();
  // Extract primary product token, e.g., "JapanSnowBoardBot/1.0 ..." -> "japansnowboardbot"
  const uaToken = uaLower.split(/[\s/]/)[0] || uaLower;

  // Find specific agent matches (longest matching agent token wins)
  let bestSpecificLen = 0;
  let specificGroups = [];
  const wildcardGroups = [];

  for (const g of groups) {
    let matchedSpecific = 0;
    let isWildcard = false;
    for (const agent of g.agents) {
      if (agent === "*") {
        isWildcard = true;
      } else if (uaToken === agent || uaLower.includes(agent)) {
        if (agent.length > matchedSpecific) matchedSpecific = agent.length;
      }
    }
    if (matchedSpecific > 0) {
      if (matchedSpecific > bestSpecificLen) {
        bestSpecificLen = matchedSpecific;
        specificGroups = [g];
      } else if (matchedSpecific === bestSpecificLen) {
        specificGroups.push(g);
      }
    } else if (isWildcard) {
      wildcardGroups.push(g);
    }
  }

  const activeGroups = specificGroups.length > 0 ? specificGroups : wildcardGroups;
  const allRules = activeGroups.flatMap((g) => g.rules);
  let crawlDelay = null;
  for (const g of activeGroups) {
    if (g.crawlDelay !== null) {
      crawlDelay = crawlDelay === null ? g.crawlDelay : Math.max(crawlDelay, g.crawlDelay);
    }
  }

  let bestRule = null;
  let bestLen = -1;

  for (const rule of allRules) {
    const regex = patternToRegex(rule.pattern);
    if (regex.test(pathAndQuery)) {
      const len = rule.pattern.replace(/\*|\$/g, "").length;
      if (
        len > bestLen ||
        (len === bestLen && rule.type === "allow" && bestRule?.type === "disallow")
      ) {
        bestLen = len;
        bestRule = rule;
      }
    }
  }

  if (bestRule && bestRule.type === "disallow") {
    return {
      allowed: false,
      reason: `robots.txt Disallow: ${bestRule.pattern}`,
      crawlDelay,
      matchedRule: `Disallow: ${bestRule.pattern}`,
    };
  }

  return {
    allowed: true,
    reason: bestRule ? `robots.txt Allow: ${bestRule.pattern}` : "robots.txt 允許",
    crawlDelay,
    matchedRule: bestRule ? `Allow: ${bestRule.pattern}` : null,
  };
}

/**
 * Fetch and cache robots.txt policy per origin, then check a target URL.
 */
export class RobotsChecker {
  constructor({ userAgent, timeoutMs = 10000, fetchImpl = fetch } = {}) {
    this.userAgent = userAgent || "JapanSnowBoardBot/1.0";
    this.timeoutMs = timeoutMs;
    this.fetchImpl = fetchImpl;
    this.cache = new Map();
  }

  async loadOrigin(origin) {
    if (this.cache.has(origin)) return this.cache.get(origin);
    const robotsUrl = `${origin}/robots.txt`;
    let entry;
    try {
      const res = await this.fetchImpl(robotsUrl, {
        headers: { "User-Agent": this.userAgent },
        redirect: "follow",
        signal: AbortSignal.timeout(this.timeoutMs),
      });

      if (res.status === 404 || res.status === 410) {
        entry = {
          state: "allowed_all",
          httpStatus: res.status,
          reason: `robots.txt 回傳 ${res.status}（無限制）`,
          groups: [],
        };
      } else if (res.status >= 500) {
        entry = {
          state: "blocked_error",
          httpStatus: res.status,
          reason: `robots.txt 回傳伺服器錯誤 HTTP ${res.status}，保守跳過`,
          groups: [],
        };
      } else if (res.status === 401 || res.status === 403) {
        entry = {
          state: "blocked_disallowed",
          httpStatus: res.status,
          reason: `robots.txt 回傳 HTTP ${res.status}，保守視為禁止`,
          groups: [],
        };
      } else if (res.ok) {
        const ct = res.headers?.get?.("content-type") || "";
        const text = await res.text();
        if (isChallengeOrHtmlBody(text, ct)) {
          entry = {
            state: "blocked_error",
            httpStatus: res.status,
            reason: "robots.txt 回傳 HTML 或反爬驗證頁，保守跳過",
            groups: [],
          };
        } else {
          entry = {
            state: "parsed",
            httpStatus: res.status,
            reason: "已讀取 robots.txt",
            groups: parseRobotsTxt(text),
          };
        }
      } else {
        entry = {
          state: "blocked_error",
          httpStatus: res.status,
          reason: `robots.txt 回傳未預期狀態 HTTP ${res.status}，保守跳過`,
          groups: [],
        };
      }
    } catch (err) {
      entry = {
        state: "blocked_error",
        httpStatus: null,
        reason: `robots.txt 網路錯誤（${err?.message || String(err)}），保守跳過`,
        groups: [],
      };
    }
    this.cache.set(origin, entry);
    return entry;
  }

  async check(targetUrl) {
    const u = new URL(targetUrl);
    const entry = await this.loadOrigin(u.origin);
    if (entry.state === "allowed_all") {
      return {
        allowed: true,
        status: "allowed",
        reason: entry.reason,
        crawlDelay: null,
        robotsUrl: `${u.origin}/robots.txt`,
      };
    }
    if (entry.state === "blocked_error") {
      return {
        allowed: false,
        status: "robots_disallowed",
        reason: entry.reason,
        crawlDelay: null,
        robotsUrl: `${u.origin}/robots.txt`,
      };
    }
    if (entry.state === "blocked_disallowed") {
      return {
        allowed: false,
        status: "robots_disallowed",
        reason: entry.reason,
        crawlDelay: null,
        robotsUrl: `${u.origin}/robots.txt`,
      };
    }

    const pathAndQuery = `${u.pathname}${u.search}`;
    const result = evaluateRobots(entry.groups, this.userAgent, pathAndQuery);
    return {
      allowed: result.allowed,
      status: result.allowed ? "allowed" : "robots_disallowed",
      reason: result.reason,
      crawlDelay: result.crawlDelay,
      robotsUrl: `${u.origin}/robots.txt`,
    };
  }
}
