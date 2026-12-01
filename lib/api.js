import { buildAuthHeaders } from "./auth.js";

const DEFAULT_TIMEOUT = 600;
const SENSITIVE_RESPONSE_HEADERS = new Set([
  "authorization",
  "proxy-authorization",
  "set-cookie",
  "set-cookie2",
  "x-api-token",
]);
const SENSITIVE_DATA_KEYS = new Set([
  "accesstoken",
  "api_key",
  "apikey",
  "apitoken",
  "authorization",
  "cookie",
  "latestapitoken",
  "password",
  "refreshtoken",
  "secret",
  "set-cookie",
  "token",
  "x-api-token",
]);

export const API_BASE_URL =
  process.env.MRSCRAPER_API_BASE_URL || "https://api.app.mrscraper.com/api/v1";
export const SCRAPER_API_BASE_URL =
  process.env.MRSCRAPER_FETCH_BASE_URL || "https://api.mrscraper.com";

function getAuthHeaders(token) {
  return buildAuthHeaders(token);
}

/** @param {string} value */
function redactSensitiveString(value) {
  return (
    value
      .replace(/\batk_[A-Za-z0-9_-]{12,}\b/g, "[REDACTED_API_TOKEN]")
      .replace(/(authorization\s*:\s*bearer\s+)[^\s'"\\]+/gi, "$1[REDACTED]")
      .replace(/(x-api-token\s*:\s*)[^\s'"\\]+/gi, "$1[REDACTED]")
      .replace(
        /([?&](?:token|api[_-]?key|signature|sig|x-amz-(?:credential|security-token|signature))=)[^&\s'"\\]+/gi,
        "$1[REDACTED]",
      )
      // Cookie values are credentials. Once decoded they can contain spaces
      // ("a=1; b=2"), so each one is redacted up to the next field or quote.
      .replace(/([?&]cookies=)[^&'"\\\r\n]+/gi, "$1[REDACTED]")
      // A Cookie header, such as -H 'Cookie: a=1; b=2' in a curl command.
      .replace(/(\bcookie\s*:\s*)[^'"\\\r\n]+/gi, "$1[REDACTED]")
      // curl -b and --cookie arguments, quoted or not.
      .replace(
        /(\s(?:-b|--cookie)(?:\s+|(?=['"])))('[^']*'|"[^"]*"|[^\s'"]+)/g,
        (_match, option, argument) => {
          const quote = /^['"]/.test(argument) ? argument[0] : "";
          return `${option}${quote}[REDACTED]${quote}`;
        },
      )
  );
}

/**
 * Redact known credential metadata without modifying a scraper run's extracted
 * `data` value. Generated curl commands are scrubbed separately.
 * @param {unknown} value
 * @param {WeakSet<object>} [seen]
 * @returns {unknown}
 */
export function sanitizeResponseData(value, seen = new WeakSet()) {
  if (!value || typeof value !== "object") return value;
  if (seen.has(value)) return "[CIRCULAR]";
  seen.add(value);

  if (Array.isArray(value)) {
    return value.map((item) => sanitizeResponseData(item, seen));
  }

  const sanitized = {};
  for (const [key, item] of Object.entries(value)) {
    const normalizedKey = key.toLowerCase();
    const isExtractedPayload =
      normalizedKey === "data" &&
      Object.prototype.hasOwnProperty.call(value, "data") &&
      [
        "id",
        "scraperId",
        "status",
        "type",
        "url",
        "runtime",
        "tokenUsage",
      ].some((marker) => Object.prototype.hasOwnProperty.call(value, marker));

    if (isExtractedPayload) {
      // `data` on a scraper run is user-requested extraction output. It must
      // remain byte-for-byte equivalent to the parsed backend JSON value.
      sanitized[key] = item;
    } else if (SENSITIVE_DATA_KEYS.has(normalizedKey)) {
      sanitized[key] = "[REDACTED]";
    } else if (normalizedKey === "curl" && typeof item === "string") {
      sanitized[key] = redactSensitiveString(item);
    } else {
      sanitized[key] = sanitizeResponseData(item, seen);
    }
  }
  return sanitized;
}

/**
 * @param {string} url
 * @param {Record<string, string | number | boolean | undefined | null>} [params]
 */
function withQuery(url, params) {
  if (!params || Object.keys(params).length === 0) return url;
  const parsedUrl = new URL(url);
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null) {
      parsedUrl.searchParams.set(key, String(value));
    }
  }
  return parsedUrl.toString();
}

/**
 * @param {string} method
 * @param {string} url
 * @param {{
 */
export async function request(method, url, opts = {}) {
  const {
    headers = {},
    params,
    json: jsonBody,
    timeout = DEFAULT_TIMEOUT,
    sanitizeData = true,
  } = opts;

  const fullUrl = withQuery(url, params);

  const controller = new AbortController();
  const parsedTimeout = Number(timeout);
  const timeoutSeconds =
    Number.isFinite(parsedTimeout) && parsedTimeout > 0
      ? parsedTimeout
      : DEFAULT_TIMEOUT;
  const timeoutMs = Math.max(1, Math.ceil(timeoutSeconds * 1000));
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const init = {
    method,
    headers: { ...headers },
    signal: controller.signal,
  };

  if (jsonBody !== undefined) {
    init.headers["Content-Type"] = "application/json";
    init.headers.accept = "application/json";
    init.body = JSON.stringify(jsonBody);
  }

  try {
    const response = await fetch(fullUrl, init);
    const contentType = (
      response.headers.get("content-type") || ""
    ).toLowerCase();
    const body = await response.text();

    let data = body;
    if (contentType.includes("application/json")) {
      try {
        data = body ? JSON.parse(body) : null;
      } catch {
        data = body;
      }
    }
    // Preserve non-JSON bodies exactly. In particular, fetched HTML must not be
    // rewritten because it happens to contain a token-looking string.
    if (sanitizeData && contentType.includes("application/json")) {
      data = sanitizeResponseData(data);
    }

    const headerObj = Object.fromEntries(
      [...response.headers.entries()].filter(
        ([name]) => !SENSITIVE_RESPONSE_HEADERS.has(name.toLowerCase()),
      ),
    );

    if (response.status === 401) {
      return {
        error:
          "Unauthorized or invalid token. Run `mrscraper login` or visit https://app.mrscraper.com.",
        status_code: response.status,
        data,
        headers: headerObj,
      };
    }

    if (!response.ok) {
      return {
        error: `HTTP ${response.status}`,
        status_code: response.status,
        data,
        headers: headerObj,
      };
    }

    return {
      status_code: response.status,
      data,
      headers: headerObj,
    };
  } catch (exception) {
    const message =
      exception instanceof Error ? exception.message : String(exception);
    const aborted =
      exception?.name === "AbortError" || /abort(?:ed)?/i.test(message);
    // fetch reports every network failure as "fetch failed"; the cause says why.
    const cause = exception?.cause?.message || exception?.cause?.code;
    return {
      error: aborted
        ? `Request timed out after ${timeoutSeconds}s`
        : redactSensitiveString(cause ? `${message} (${cause})` : message),
      status_code: null,
      data: null,
      headers: {},
    };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Drop null and undefined values so omitted options stay off the wire.
 * @param {Record<string, unknown>} values
 */
function compact(values) {
  return Object.fromEntries(
    Object.entries(values).filter(
      ([, value]) => value !== null && value !== undefined,
    ),
  );
}

// The Scraper API refuses request URLs over about 8 KB with 414.
const MAX_GET_URL_LENGTH = 8000;
const TRANSPORT_GRACE_SECONDS = 30;
// Brand and web search have a fixed HTTP deadline; it is not a service parameter.
const BRAND_AND_SEARCH_TIMEOUT_SECONDS = 120;
const MAX_TIMEOUT_SECONDS = 330;
const MAX_SELECTOR_LENGTH = 500;
// Seven days, the oldest cached result the Scraper API serves.
const MAX_CACHE_AGE_MS = 604800000;
const SCREENSHOT_VIEWPORT = /^(\d{3,4})x(\d{3,4})(?:-(\d{2,3}))?$/;
export const DEFAULT_JSON_PROMPT = "Extract all data as complete as possible.";

/**
 * Options shared by the page commands. Only documented Scraper API fields are
 * sent; each command adds its fixed fields, such as `html=true`. Results are
 * always saved, so `saveResult=true` is always sent; `tokenCap` and, for HTML,
 * Markdown, and screenshots, `cookies` are sent only when set.
 * @typedef {object} PageOptions
 * @property {string | object} token API key used to authenticate the request.
 * @property {string} url Absolute HTTP or HTTPS URL of the page to process.
 * @property {number} [timeout=300] Maximum seconds to wait for the page to fully load before the request times out. Increase for slow or complex pages.
 * @property {string} [waitForSelector] Pause until a specific CSS selector or text appears on the page. Useful for content that loads asynchronously after the initial page load. Requires a rendered page. Setting this parameter automatically forces browserRendering to true.
 * @property {string} [geoCode] Two-letter country code to load the page from, sent in lowercase.
 * @property {number} [maxAge=0] Return a cached result of the same request when it is newer than the selected age. Set to 0 to always fetch fresh results. A cached result costs the same tokens as the original scrape.
 * @property {number} [maxRetries] Maximum number of retries, as a non-negative integer. Omit this parameter for no limit.
 * @property {number} [tokenCap] Maximum total tokens the scrape and its retries can use. Automatic retries are bounded by this cap, so the total tokens for a single run stay at or below the value you set. Omit for no limit.
 */

/**
 * Loading controls accepted by HTML, Markdown, and JSON extraction.
 * @typedef {object} LoadingOptions
 * @property {boolean} [browserRendering] Whether to load the page in a browser: true enables it, false disables it unless required. Omit to try without a browser first and switch automatically if blocked. waitForSelector forces true.
 * @property {boolean} [warmStart=false] Warm up session before going directly to the target URL.
 * @property {boolean} [blockResources=false] Block images, fonts, and stylesheets from loading. Speeds up scraping and reduces bandwidth usage.
 */

/**
 * Cookies accepted by HTML, Markdown, and screenshots, sent last when set.
 * @typedef {object} CookieOptions
 * @property {string} [cookies] Cookies to send to the target site, as name=value pairs separated by semicolons (URL-encoded), for pages behind a login session. The gateway sends them as the Cookie header and never forwards the parameter itself. A standard Cookie request header works too; this parameter wins when both are sent. Requests with cookies skip the result cache.
 */

/**
 * Scrape HTML screenshot, always sent as true or false.
 * @typedef {object} HtmlScreenshotOptions
 * @property {boolean} [screenshot=false] Capture a screenshot too (forces browser rendering). Set to true to include a screenshot, or false (default) for none.
 */

/**
 * Get screenshot area.
 * @typedef {object} ScreenshotAreaOptions
 * @property {string} [screenshot="full"] full (default) captures the entire scroll height, top captures the first viewport, or a custom size WIDTHxHEIGHT with optional -ZOOM, e.g. 1280x800 or 1920x1080-75. Width/height 100 to 3840, zoom 25 to 300.
 */

/**
 * Scrape JSON extraction controls.
 * @typedef {object} JsonExtractionOptions
 * @property {string} [prompt="Extract all data as complete as possible."] Describe the data shape you want back (e.g. fields like title, price, rating). This prompt only parses the scraped content. It cannot instruct the scraper flow itself.
 * @property {boolean} [html=true] Whether to include the page HTML in the response.
 * @property {boolean} [screenshot=false] Whether to include a base64 screenshot in the response.
 */

/**
 * Scrape brand input; page controls are not accepted.
 * @typedef {object} BrandOptions
 * @property {string | object} token API key used to authenticate the request.
 * @property {string} url Absolute HTTP or HTTPS URL of the page to process.
 */

/**
 * Web search input.
 * @typedef {object} WebSearchOptions
 * @property {string | object} token API key used to authenticate the request.
 * @property {string} query Search query text, trimmed before sending, containing 1 to 1000 characters.
 * @property {string} [country] Two-letter country code to search from, sent in lowercase.
 * @property {number} [numResults=10] Number of search results to request, as an integer from 10 to 100. Fewer results may be returned.
 */

/**
 * Validate the page controls shared by every page command.
 * @param {PageOptions} options
 */
function pageParams({
  url,
  timeout = 300,
  waitForSelector,
  geoCode,
  maxAge = 0,
  maxRetries,
  tokenCap,
}) {
  requirePageUrl(url);
  requireInteger("timeout", timeout, 1, MAX_TIMEOUT_SECONDS);
  requireInteger("max age", maxAge, 0, MAX_CACHE_AGE_MS);
  if (maxRetries != null) requireInteger("max retries", maxRetries, 0);
  // The Scraper API ignores a cap of 0 or less, so the smallest cap is 1.
  if (tokenCap != null) requireInteger("token cap", tokenCap, 1);
  return {
    url,
    timeout,
    waitForSelector: optionalSelector(waitForSelector),
    geoCode: geoCode == null ? undefined : requireCountry("geo code", geoCode),
    maxAge,
    maxRetries: maxRetries ?? undefined,
    tokenCap: tokenCap ?? undefined,
  };
}

/** @param {LoadingOptions} options */
function loadingParams({
  browserRendering,
  warmStart = false,
  blockResources = false,
}) {
  if (browserRendering != null)
    requireBoolean("browserRendering", browserRendering);
  requireBoolean("warmStart", warmStart);
  requireBoolean("blockResources", blockResources);
  return {
    browserRendering: browserRendering ?? undefined,
    warmStart,
    blockResources,
  };
}

/**
 * Return the shared page and loading fields in the documented request order.
 * @param {ReturnType<typeof pageParams>} page
 * @param {Partial<ReturnType<typeof loadingParams>>} [loading]
 */
function sharedFields(page, loading = {}) {
  return {
    // A selector needs a rendered page, so waitForSelector forces
    // browserRendering=true, even when false was selected.
    browserRendering:
      page.waitForSelector === undefined ? loading.browserRendering : true,
    timeout: page.timeout,
    warmStart: loading.warmStart,
    blockResources: loading.blockResources,
    waitForSelector: page.waitForSelector,
    geoCode: page.geoCode,
    // Results are always saved to the dashboard; saveResult is not an option.
    saveResult: true,
    tokenCap: page.tokenCap,
    maxAge: page.maxAge,
    maxRetries: page.maxRetries,
  };
}

function requirePageUrl(value) {
  let parsed;
  try {
    parsed = new URL(value);
  } catch {
    /* Report a consistent validation error. */
  }
  if (!parsed || !["http:", "https:"].includes(parsed.protocol)) {
    throw new Error("url must be an absolute HTTP or HTTPS URL");
  }
}

function requireInteger(
  label,
  value,
  minimum,
  maximum = Number.MAX_SAFE_INTEGER,
) {
  if (!Number.isSafeInteger(value) || value < minimum || value > maximum) {
    throw new Error(
      `${label} must be an integer from ${minimum} to ${maximum}`,
    );
  }
}

function requireBoolean(label, value) {
  if (typeof value !== "boolean")
    throw new TypeError(`${label} must be a boolean`);
}

function requireText(label, value) {
  if (typeof value !== "string" || !value.trim())
    throw new Error(`${label} must be a non-empty string`);
  return value.trim();
}

function optionalText(label, value) {
  return value == null ? undefined : requireText(label, value);
}

function optionalSelector(value) {
  const selector = optionalText("wait for selector", value);
  if (selector !== undefined && [...selector].length > MAX_SELECTOR_LENGTH) {
    throw new Error(
      `wait for selector must be at most ${MAX_SELECTOR_LENGTH} characters`,
    );
  }
  return selector;
}

/** @param {CookieOptions["cookies"]} value */
function optionalCookies(value) {
  return optionalText("cookies", value);
}

function requireCountry(label, value) {
  if (typeof value !== "string" || !/^[a-z]{2}$/i.test(value))
    throw new Error(`${label} must be a two-letter country code`);
  return value.toLowerCase();
}

/**
 * Whether a value is full, top, or a WIDTHxHEIGHT viewport with an optional -ZOOM.
 * @param {unknown} value
 */
function isScreenshotArea(value) {
  if (value === "full" || value === "top") return true;
  const match = typeof value === "string" && SCREENSHOT_VIEWPORT.exec(value);
  if (!match) return false;
  const [width, height] = [Number(match[1]), Number(match[2])];
  const zoom = match[3] === undefined ? 100 : Number(match[3]);
  return (
    width >= 100 &&
    width <= 3840 &&
    height >= 100 &&
    height <= 3840 &&
    zoom >= 25 &&
    zoom <= 300
  );
}

const SCREENSHOT_AREA_HINT =
  "WIDTHxHEIGHT from 100 to 3840 pixels with an optional -ZOOM from 25 to 300, such as 1280x800 or 1920x1080-75";

/**
 * Get screenshot area: full, top, or a custom viewport.
 * @param {string} value
 */
function screenshotArea(value) {
  if (isScreenshotArea(value)) return value;
  throw new Error(`screenshot must be full, top, or ${SCREENSHOT_AREA_HINT}`);
}

function scraperGet(token, params, timeout) {
  return request("GET", SCRAPER_API_BASE_URL, {
    headers: getAuthHeaders(token),
    params,
    timeout,
  });
}

function scrapePage(token, params) {
  return scraperGet(token, params, params.timeout + TRANSPORT_GRACE_SECONDS);
}

/** Retrieve the raw HTML of a page. Browser rendering is optional.
 * @param {PageOptions & LoadingOptions & CookieOptions & HtmlScreenshotOptions} options
 */
export async function scrapeHtml({ screenshot = false, ...options }) {
  requireBoolean("screenshot", screenshot);
  const page = pageParams(options);
  const loading = loadingParams(options);
  const cookies = optionalCookies(options.cookies);
  // A screenshot needs a rendered page, so screenshot=true also sends
  // browserRendering=true.
  if (screenshot) loading.browserRendering = true;
  return scrapePage(
    options.token,
    compact({
      url: page.url,
      html: true,
      markdown: false,
      ...sharedFields(page, loading),
      screenshot,
      cookies,
    }),
  );
}

/** Retrieve a page as clean Markdown. Browser rendering is optional.
 * @param {PageOptions & LoadingOptions & CookieOptions} options
 */
export async function scrapeMarkdown(options) {
  const page = pageParams(options);
  const loading = loadingParams(options);
  const cookies = optionalCookies(options.cookies);
  return scrapePage(
    options.token,
    compact({
      url: page.url,
      markdown: true,
      html: false,
      screenshot: false,
      ...sharedFields(page, loading),
      cookies,
    }),
  );
}

/** Capture a base64 PNG screenshot of the full page, the first viewport, or a custom viewport. Browser rendering is always enabled.
 * @param {PageOptions & CookieOptions & ScreenshotAreaOptions} options
 */
export async function getScreenshot({ screenshot = "full", ...options }) {
  const area = screenshotArea(screenshot);
  const page = pageParams(options);
  const cookies = optionalCookies(options.cookies);
  return scrapePage(
    options.token,
    compact({
      url: page.url,
      screenshot: area,
      html: false,
      markdown: false,
      ...sharedFields(page, { browserRendering: true }),
      cookies,
    }),
  );
}

/** Extract structured JSON from a page using a natural-language prompt.
 * @param {PageOptions & LoadingOptions & JsonExtractionOptions} options
 */
export async function scrapeJson({
  prompt = DEFAULT_JSON_PROMPT,
  html = true,
  screenshot = false,
  ...options
}) {
  requireText("prompt", prompt);
  requireBoolean("html", html);
  requireBoolean("screenshot", screenshot);
  const page = pageParams(options);
  const loading = loadingParams(options);
  const params = compact({
    url: page.url,
    prompt,
    agent: "general",
    html,
    ...sharedFields(page, loading),
    screenshot,
  });
  const headers = getAuthHeaders(options.token);
  const timeout = params.timeout + TRANSPORT_GRACE_SECONDS;
  const getUrl = withQuery(SCRAPER_API_BASE_URL, params);
  if (getUrl.length <= MAX_GET_URL_LENGTH) {
    return request("GET", getUrl, { headers, timeout });
  }
  const { url, prompt: instructions, agent, ...query } = params;
  return request("POST", SCRAPER_API_BASE_URL, {
    headers,
    params: query,
    json: { url, prompt: instructions, agent },
    timeout,
  });
}

/** Extract a website's colors, typography, logos, and social links as JSON.
 * @param {BrandOptions} options
 */
export async function scrapeBrand({ token, url }) {
  requirePageUrl(url);
  return scraperGet(
    token,
    { action: "brand-scraping", url, bundle: "none" },
    BRAND_AND_SEARCH_TIMEOUT_SECONDS,
  );
}

/** Search the web and return ranked results with titles, URLs, descriptions, and sources.
 * @param {WebSearchOptions} options
 */
export async function webSearch({ token, query, country, numResults = 10 }) {
  const text = typeof query === "string" ? query.trim() : "";
  if (!text || [...text].length > 1000) {
    throw new Error("query must be 1 to 1000 characters");
  }
  requireInteger("num results", numResults, 10, 100);
  return scraperGet(
    token,
    compact({
      action: "websearch",
      query: text,
      country: country == null ? undefined : requireCountry("country", country),
      numResults,
    }),
    BRAND_AND_SEARCH_TIMEOUT_SECONDS,
  );
}

/** Return the raw account status API response without summarizing, redacting body fields, or adding calculated fields.
 * @param {string} token API key used to authenticate the request.
 */
export async function getSubscriptionAccountApi(token) {
  return request("GET", `${API_BASE_URL}/subscription-accounts`, {
    sanitizeData: false,
    headers: {
      accept: "application/json",
      ...getAuthHeaders(token),
    },
  });
}
