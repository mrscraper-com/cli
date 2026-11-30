import test, { afterEach } from "node:test";
import assert from "node:assert/strict";
import {
  SCRAPER_API_BASE_URL,
  request,
  sanitizeResponseData,
  scrapeHtml,
  scrapeMarkdown,
  getScreenshot,
  scrapeJson,
  scrapeBrand,
  webSearch,
} from "../lib/api.js";

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

function mockResponse(body, status = 200, contentType = "text/html") {
  return {
    status,
    ok: status >= 200 && status < 300,
    headers: new Headers({ "content-type": contentType }),
    text: async () => body,
  };
}

test("request keeps the timeout active while reading the body", async () => {
  globalThis.fetch = async (_url, init) => ({
    status: 200,
    ok: true,
    headers: new Headers({ "content-type": "text/plain" }),
    text: () =>
      new Promise((_resolve, reject) => {
        init.signal.addEventListener(
          "abort",
          () => {
            const error = new Error("aborted");
            error.name = "AbortError";
            reject(error);
          },
          { once: true },
        );
      }),
  });

  const result = await request("GET", "https://example.com", { timeout: 0.01 });
  assert.equal(result.status_code, null);
  assert.equal(result.error, "Request timed out after 0.01s");
});

test("request safely falls back to text for malformed JSON", async () => {
  globalThis.fetch = async () =>
    mockResponse("{bad json", 200, "application/json; charset=utf-8");
  const result = await request("GET", "https://example.com");
  assert.equal(result.data, "{bad json");
});

test("request removes sensitive response headers", async () => {
  globalThis.fetch = async () => ({
    status: 200,
    ok: true,
    headers: new Headers({
      "content-type": "text/plain",
      "set-cookie": "session=secret",
      "x-api-token": "secret-token",
      "x-request-id": "request-1",
    }),
    text: async () => "ok",
  });

  const result = await request("GET", "https://example.com");
  assert.deepEqual(result.headers, {
    "content-type": "text/plain",
    "x-request-id": "request-1",
  });
});

test("API calls send saved API keys through both compatibility headers", async () => {
  let capturedHeaders;
  globalThis.fetch = async (_url, init) => {
    capturedHeaders = init.headers;
    return mockResponse("<html><h1>Available</h1></html>");
  };

  await scrapeHtml({
    token: { auth_type: "api_key", api_key: "saved-secret" },
    url: "https://target.example",
  });

  assert.equal(capturedHeaders.Authorization, "Bearer saved-secret");
  assert.equal(capturedHeaders["x-api-token"], "saved-secret");
});

test("response data redacts tokens in fields and generated curl commands", () => {
  const sanitized = sanitizeResponseData({
    latestApiToken: "atk_fakefakefakefake",
    tokenUsage: 12,
    curl: "curl 'https://api.example/?token=atk_fakefakefakefake' -H 'x-api-token: atk_fakefakefakefake'",
    nested: { authorization: "Bearer secret-value" },
  });

  assert.equal(sanitized.latestApiToken, "[REDACTED]");
  assert.equal(sanitized.tokenUsage, 12);
  assert.doesNotMatch(JSON.stringify(sanitized), /atk_fake|secret-value/);
  assert.match(sanitized.curl, /REDACTED/);
});

test("response redaction preserves extracted data exactly", () => {
  const extracted = {
    token: "a legitimate scraped field",
    password: "a product named Password",
    example: "Authorization: Bearer documentation-example",
  };
  const sanitized = sanitizeResponseData({
    message: "ok",
    data: {
      id: "run-1",
      scraperId: "scraper-1",
      status: "Finished",
      data: extracted,
      curl: "curl -H 'x-api-token: atk_fakefakefakefake'",
    },
  });

  assert.deepEqual(sanitized.data.data, extracted);
  assert.match(sanitized.data.curl, /REDACTED/);
});

function captureRequests(body = "<html></html>", contentType = "text/html") {
  const calls = [];
  globalThis.fetch = async (url, init) => {
    const parsed = new URL(url);
    calls.push({
      method: init.method,
      origin: parsed.origin,
      search: parsed.search,
      keys: [...parsed.searchParams.keys()],
      query: Object.fromEntries(parsed.searchParams),
      body: init.body === undefined ? undefined : JSON.parse(init.body),
    });
    return mockResponse(body, 200, contentType);
  };
  return calls;
}

const PAGE_URL = "https://target.example/?q=a&b=c";
const SHARED_DEFAULTS = { timeout: "300", saveResult: "true", maxAge: "0" };
const LOADING_DEFAULTS = { warmStart: "false", blockResources: "false" };
// Fields that are not options: the reference does not list them, or the value
// is fixed (saveResult).
const UNDOCUMENTED = {
  saveResult: false,
  record: true,
  super: true,
  superMode: true,
  waitUntil: "load",
  proxyCountry: "sg",
  proxy: "http://user:pass@proxy.example:8080",
  returnCookie: true,
  markdown: true,
  bundle: "full",
  action: "custom",
};

test("page commands send documented defaults and forced fields over GET", async () => {
  const calls = captureRequests("Authorization: Bearer documentation-example");
  const options = { token: "test-token", url: PAGE_URL, ...UNDOCUMENTED };
  const html = await scrapeHtml(options);
  await scrapeMarkdown({ ...options, html: true, screenshot: "top" });
  await getScreenshot({
    ...options,
    browserRendering: false,
    screenshot: "top",
    html: false,
    warmStart: true,
    blockResources: true,
  });
  await scrapeJson(options);

  assert.equal(html.data, "Authorization: Bearer documentation-example");
  for (const call of calls) {
    assert.equal(call.method, "GET");
    assert.equal(call.body, undefined);
    assert.equal(call.origin, new URL(SCRAPER_API_BASE_URL).origin);
  }
  assert.deepEqual(
    calls.map((call) => call.query),
    [
      {
        url: PAGE_URL,
        html: "true",
        markdown: "false",
        ...LOADING_DEFAULTS,
        ...SHARED_DEFAULTS,
        screenshot: "false",
      },
      {
        url: PAGE_URL,
        markdown: "true",
        html: "false",
        screenshot: "false",
        ...LOADING_DEFAULTS,
        ...SHARED_DEFAULTS,
      },
      {
        url: PAGE_URL,
        screenshot: "top",
        html: "false",
        markdown: "false",
        browserRendering: "true",
        ...SHARED_DEFAULTS,
      },
      {
        url: PAGE_URL,
        prompt: "Extract all data as complete as possible.",
        agent: "general",
        html: "true",
        ...LOADING_DEFAULTS,
        ...SHARED_DEFAULTS,
        screenshot: "false",
      },
    ],
  );
});

test("page options map to their documented query fields in order", async () => {
  const calls = captureRequests();
  const url = "https://target.example";
  const options = {
    token: "test-token",
    url,
    browserRendering: false,
    timeout: 330,
    warmStart: true,
    blockResources: true,
    waitForSelector: " .ready ",
    geoCode: "ID",
    maxAge: 604800000,
    maxRetries: 0,
    tokenCap: 20,
    cookies: " cookie_name=value ",
  };
  await scrapeHtml({ ...options, screenshot: true });
  await scrapeMarkdown({ ...options, browserRendering: true });
  await getScreenshot(options);
  await scrapeJson({
    ...options,
    prompt: "Extract prices",
    html: false,
    screenshot: true,
  });

  const loading = { warmStart: "true", blockResources: "true" };
  const shared = {
    timeout: "330",
    waitForSelector: ".ready",
    geoCode: "id",
    saveResult: "true",
    tokenCap: "20",
    maxAge: "604800000",
    maxRetries: "0",
  };
  // A selector and a screenshot both need a rendered page, so either one
  // overrides browserRendering=false.
  assert.deepEqual(calls[0].query, {
    url,
    html: "true",
    markdown: "false",
    browserRendering: "true",
    ...loading,
    ...shared,
    screenshot: "true",
    cookies: "cookie_name=value",
  });
  assert.deepEqual(calls[1].query, {
    url,
    markdown: "true",
    html: "false",
    screenshot: "false",
    browserRendering: "true",
    ...loading,
    ...shared,
    cookies: "cookie_name=value",
  });
  assert.deepEqual(calls[2].query, {
    url,
    screenshot: "full",
    html: "false",
    markdown: "false",
    browserRendering: "true",
    ...shared,
    cookies: "cookie_name=value",
  });
  // JSON extraction does not accept cookies, so its query has none.
  assert.deepEqual(calls[3].query, {
    url,
    prompt: "Extract prices",
    agent: "general",
    html: "false",
    browserRendering: "true",
    ...loading,
    ...shared,
    screenshot: "true",
  });
  const sharedOrder = [
    "timeout",
    "warmStart",
    "blockResources",
    "waitForSelector",
    "geoCode",
    "saveResult",
    "tokenCap",
    "maxAge",
    "maxRetries",
  ];
  assert.deepEqual(calls[0].keys, [
    "url",
    "html",
    "markdown",
    "browserRendering",
    ...sharedOrder,
    "screenshot",
    "cookies",
  ]);
  assert.deepEqual(calls[1].keys, [
    "url",
    "markdown",
    "html",
    "screenshot",
    "browserRendering",
    ...sharedOrder,
    "cookies",
  ]);
  assert.deepEqual(calls[2].keys, [
    "url",
    "screenshot",
    "html",
    "markdown",
    "browserRendering",
    ...sharedOrder.filter(
      (key) => !["warmStart", "blockResources"].includes(key),
    ),
    "cookies",
  ]);
  assert.deepEqual(calls[3].keys, [
    "url",
    "prompt",
    "agent",
    "html",
    "browserRendering",
    ...sharedOrder,
    "screenshot",
  ]);
});

test("reference example inputs send the documented query strings", async () => {
  const calls = captureRequests();
  const token = "test-token";
  await scrapeHtml({
    token,
    url: "https://example.com",
    browserRendering: true,
    warmStart: true,
    waitForSelector: "body",
    timeout: 120,
    tokenCap: 20,
    cookies: "cookie_name=value",
  });
  await scrapeMarkdown({
    token,
    url: "https://example.com",
    warmStart: true,
    maxAge: 86400000,
    tokenCap: 20,
    cookies: "cookie_name=value",
  });
  await getScreenshot({
    token,
    url: "https://example.com",
    screenshot: "top",
    timeout: 120,
    tokenCap: 20,
    cookies: "cookie_name=value",
  });
  await scrapeJson({
    token,
    url: "https://example.com",
    prompt: "...",
    browserRendering: true,
    tokenCap: 20,
  });

  assert.deepEqual(
    calls.map((call) => call.search),
    [
      "?url=https%3A%2F%2Fexample.com&html=true&markdown=false&browserRendering=true&timeout=120&warmStart=true&blockResources=false&waitForSelector=body&saveResult=true&tokenCap=20&maxAge=0&screenshot=false&cookies=cookie_name%3Dvalue",
      "?url=https%3A%2F%2Fexample.com&markdown=true&html=false&screenshot=false&timeout=300&warmStart=true&blockResources=false&saveResult=true&tokenCap=20&maxAge=86400000&cookies=cookie_name%3Dvalue",
      "?url=https%3A%2F%2Fexample.com&screenshot=top&html=false&markdown=false&browserRendering=true&timeout=120&saveResult=true&tokenCap=20&maxAge=0&cookies=cookie_name%3Dvalue",
      "?url=https%3A%2F%2Fexample.com&prompt=...&agent=general&html=true&browserRendering=true&timeout=300&warmStart=false&blockResources=false&saveResult=true&tokenCap=20&maxAge=0&screenshot=false",
    ],
  );
});

test("tokenCap is sent after saveResult only when set", async () => {
  const calls = captureRequests();
  for (const operation of [
    scrapeHtml,
    scrapeMarkdown,
    getScreenshot,
    scrapeJson,
  ]) {
    for (const tokenCap of [undefined, null, 1, 20, 1000000]) {
      await operation({ token: "test", url: "https://example.com", tokenCap });
      const { keys, query } = calls.at(-1);
      if (tokenCap == null) {
        assert.equal("tokenCap" in query, false, operation.name);
        assert.equal(keys[keys.indexOf("saveResult") + 1], "maxAge");
      } else {
        assert.equal(query.tokenCap, String(tokenCap), operation.name);
        assert.deepEqual(
          keys.slice(
            keys.indexOf("saveResult"),
            keys.indexOf("saveResult") + 3,
          ),
          ["saveResult", "tokenCap", "maxAge"],
          operation.name,
        );
      }
    }
  }
  assert.equal(calls.length, 4 * 5);
});

test("cookies are trimmed and sent last by HTML, Markdown, and screenshots", async () => {
  const calls = captureRequests();
  for (const operation of [scrapeHtml, scrapeMarkdown, getScreenshot]) {
    await operation({ token: "test", url: "https://example.com" });
    assert.equal("cookies" in calls.at(-1).query, false, operation.name);
    for (const [cookies, sent] of [
      ["cookie_name=value", "cookie_name=value"],
      ["  a=1; b=2\t", "a=1; b=2"],
    ]) {
      await operation({ token: "test", url: "https://example.com", cookies });
      const { keys, query } = calls.at(-1);
      assert.equal(query.cookies, sent, operation.name);
      assert.equal(keys.at(-1), "cookies", operation.name);
    }
  }
  assert.match(calls.at(-1).search, /&cookies=a%3D1%3B\+b%3D2$/);
});

test("JSON extraction, brand, and web search never send cookies", async () => {
  const calls = captureRequests('{"success":true}', "application/json");
  const cookies = "cookie_name=value";
  await scrapeJson({ token: "test", url: "https://example.com", cookies });
  await scrapeJson({ token: "test", url: "https://example.com", cookies: " " });
  await scrapeBrand({ token: "test", url: "https://example.com", cookies });
  await webSearch({ token: "test", query: "coffee", cookies });
  assert.equal(calls.length, 4);
  for (const call of calls) {
    assert.equal("cookies" in call.query, false);
    assert.doesNotMatch(call.search, /cookie/);
  }
});

test("waitForSelector forces browser rendering for HTML, Markdown, and JSON", async () => {
  const calls = captureRequests();
  for (const operation of [scrapeHtml, scrapeMarkdown, scrapeJson]) {
    for (const browserRendering of [undefined, true, false]) {
      await operation({
        token: "test",
        url: "https://example.com",
        browserRendering,
        waitForSelector: " body ",
      });
      const { keys, query } = calls.at(-1);
      assert.equal(
        query.browserRendering,
        "true",
        `${operation.name} with browserRendering ${browserRendering}`,
      );
      assert.equal(query.waitForSelector, "body");
      // The forced value stays in the browserRendering slot.
      assert.ok(keys.indexOf("browserRendering") < keys.indexOf("timeout"));
    }
  }
  await getScreenshot({
    token: "test",
    url: "https://example.com",
    waitForSelector: "body",
  });
  assert.equal(calls.at(-1).query.browserRendering, "true");
});

test("browser rendering is omitted unless set and preserves false", async () => {
  const calls = captureRequests();
  for (const operation of [scrapeHtml, scrapeMarkdown, scrapeJson]) {
    for (const browserRendering of [undefined, null, true, false]) {
      await operation({
        token: "test",
        url: "https://example.com",
        browserRendering,
      });
      assert.equal(
        calls.at(-1).query.browserRendering,
        browserRendering == null ? undefined : String(browserRendering),
      );
    }
  }
});

test("Get screenshot defaults to full and accepts every documented area", async () => {
  const calls = captureRequests();
  await getScreenshot({ token: "test", url: "https://example.com" });
  assert.equal(calls.at(-1).query.screenshot, "full");
  const accepted = [
    "full",
    "top",
    "100x100",
    "1280x800",
    "3840x3840",
    "1280x800-25",
    "1920x1080-75",
    "1920x1080-300",
  ];
  for (const screenshot of accepted) {
    await getScreenshot({ token: "test", url: "https://example.com", screenshot });
    const { query } = calls.at(-1);
    assert.equal(query.screenshot, screenshot);
    assert.equal(query.browserRendering, "true");
  }
  for (const screenshot of [
    false,
    true,
    "",
    "false",
    "FULL",
    "bottom",
    "99x800",
    "1280x3841",
    "12345x800",
    "1280x800-24",
    "1280x800-301",
    "1280x800-",
    1280,
  ]) {
    await assert.rejects(
      getScreenshot({ token: "test", url: "https://example.com", screenshot }),
      /screenshot must be full, top/,
      String(screenshot),
    );
  }
  assert.equal(calls.length, accepted.length + 1);
});

test("Scrape HTML screenshot is a boolean, and true forces browser rendering", async () => {
  const calls = captureRequests();
  for (const screenshot of [undefined, false, true]) {
    for (const browserRendering of [undefined, true, false]) {
      await scrapeHtml({
        token: "test",
        url: "https://example.com",
        screenshot,
        browserRendering,
      });
      const { keys, query } = calls.at(-1);
      // screenshot is always sent, false unless set.
      assert.equal(query.screenshot, String(screenshot === true));
      assert.equal(keys.at(-1), "screenshot");
      // screenshot=true sends browserRendering=true; false leaves it untouched.
      assert.equal(
        query.browserRendering,
        screenshot === true
          ? "true"
          : browserRendering === undefined
            ? undefined
            : String(browserRendering),
        `${screenshot} with browserRendering ${browserRendering}`,
      );
    }
  }
  for (const screenshot of [
    "full",
    "top",
    "1280x800",
    "1920x1080-75",
    "true",
    "false",
    "",
    1,
    0,
    null,
  ]) {
    await assert.rejects(
      scrapeHtml({ token: "test", url: "https://example.com", screenshot }),
      /screenshot must be a boolean/,
      String(screenshot),
    );
  }
  assert.equal(calls.length, 9);
});

test("invalid inputs fail before fetching", async () => {
  let requests = 0;
  globalThis.fetch = async () => {
    requests++;
    return mockResponse("");
  };
  const options = { token: "test-token", url: "https://target.example" };
  for (const operation of [scrapeHtml, scrapeMarkdown, getScreenshot, scrapeJson]) {
    for (const timeout of [0, 331, 1.5, null]) {
      await assert.rejects(operation({ ...options, timeout }), /timeout/);
    }
    for (const maxAge of [-1, 604800001, 1.5, null]) {
      await assert.rejects(operation({ ...options, maxAge }), /max age/);
    }
    await assert.rejects(
      operation({ ...options, maxRetries: -1 }),
      /max retries/,
    );
    await assert.rejects(
      operation({ ...options, url: "file:///tmp/test" }),
      /HTTP/,
    );
    await assert.rejects(operation({ ...options, geoCode: "usa" }), /geo code/);
    for (const waitForSelector of [" ", "a".repeat(501)]) {
      await assert.rejects(
        operation({ ...options, waitForSelector }),
        /wait for selector/,
      );
    }
    // The Scraper API ignores a cap of 0 or less, so the smallest cap is 1.
    for (const tokenCap of [
      0,
      -1,
      1.5,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      "20",
      "",
      true,
      false,
      {},
    ]) {
      await assert.rejects(
        operation({ ...options, tokenCap }),
        /token cap must be an integer from 1/,
        `${operation.name} tokenCap ${String(tokenCap)}`,
      );
    }
  }
  for (const operation of [scrapeHtml, scrapeMarkdown, getScreenshot]) {
    for (const cookies of ["", " ", "\t\n", 123, true, {}]) {
      await assert.rejects(
        operation({ ...options, cookies }),
        /cookies must be a non-empty string/,
        `${operation.name} cookies ${JSON.stringify(cookies)}`,
      );
    }
  }
  for (const operation of [scrapeHtml, scrapeMarkdown, scrapeJson]) {
    await assert.rejects(
      operation({ ...options, browserRendering: "true" }),
      /browserRendering must be a boolean/,
    );
    await assert.rejects(
      operation({ ...options, blockResources: 1 }),
      /blockResources must be a boolean/,
    );
  }
  await assert.rejects(scrapeJson({ ...options, prompt: " " }), /prompt/);
  await assert.rejects(
    scrapeJson({ ...options, html: "true" }),
    /html must be a boolean/,
  );
  await assert.rejects(
    scrapeJson({ ...options, screenshot: "full" }),
    /screenshot must be a boolean/,
  );
  await assert.rejects(scrapeBrand({ ...options, url: "example.com" }), /HTTP/);
  for (const numResults of [0, 9, 101, 10.5]) {
    await assert.rejects(
      webSearch({ token: "test-token", query: "test", numResults }),
      /num results/,
    );
  }
  for (const query of [" ", "x".repeat(1001), undefined]) {
    await assert.rejects(webSearch({ token: "test-token", query }), /query/);
  }
  for (const country of ["usa", "", "1a"]) {
    await assert.rejects(
      webSearch({ token: "test-token", query: "test", country }),
      /country/,
    );
  }
  assert.equal(requests, 0);
});

test("network errors report their cause without echoing the API key", async () => {
  globalThis.fetch = async () => {
    throw new TypeError("fetch failed", {
      cause: new Error("other side closed by atk_networkerrorsecret1234"),
    });
  };
  const result = await scrapeHtml({
    token: "atk_networkerrorsecret1234",
    url: "https://target.example",
  });
  assert.equal(result.status_code, null);
  assert.equal(
    result.error,
    "fetch failed (other side closed by [REDACTED_API_TOKEN])",
  );
});

test("network errors and curl commands redact cookie values", async () => {
  let requestedUrl;
  globalThis.fetch = async (url) => {
    requestedUrl = String(url);
    throw new TypeError("fetch failed", {
      cause: new Error(`connection reset while requesting ${url}`),
    });
  };
  const result = await scrapeMarkdown({
    token: "test-token",
    url: "https://target.example",
    cookies: "session=cookie-secret-value",
  });
  assert.match(requestedUrl, /&cookies=session%3Dcookie-secret-value$/);
  assert.equal(result.status_code, null);
  assert.match(result.error, /[?&]cookies=\[REDACTED\]/);
  assert.doesNotMatch(result.error, /cookie-secret-value/);

  // A form-decoded URL keeps the spaces between cookies; none may leak.
  globalThis.fetch = async (url) => {
    const decoded = decodeURIComponent(String(url).replaceAll("+", " "));
    throw new TypeError("fetch failed", {
      cause: new Error(`connection reset while requesting ${decoded}`),
    });
  };
  const decoded = await scrapeHtml({
    token: "test-token",
    url: "https://target.example",
    cookies: "session=cookie-secret-value; theme=dark-secret",
  });
  assert.match(decoded.error, /&cookies=\[REDACTED\]/);
  assert.doesNotMatch(decoded.error, /cookie-secret-value|dark-secret/);

  for (const [curl, expected] of [
    [
      "curl 'https://api.mrscraper.com/?url=https%3A%2F%2Fexample.com&cookies=session%3Dcookie-secret-value&maxAge=0' -H 'Cookie: session=cookie-secret-value; theme=dark-secret'",
      "curl 'https://api.mrscraper.com/?url=https%3A%2F%2Fexample.com&cookies=[REDACTED]&maxAge=0' -H 'Cookie: [REDACTED]'",
    ],
    [
      "curl 'https://api.mrscraper.com/?url=https://example.com&cookies=session=cookie-secret-value; theme=dark-secret&maxAge=0'",
      "curl 'https://api.mrscraper.com/?url=https://example.com&cookies=[REDACTED]&maxAge=0'",
    ],
    [
      `curl https://example.com -H "cookie: session=cookie-secret-value" -b 'session=cookie-secret-value; theme=dark-secret' --cookie "theme=dark-secret" -b theme=dark-secret`,
      `curl https://example.com -H "cookie: [REDACTED]" -b '[REDACTED]' --cookie "[REDACTED]" -b [REDACTED]`,
    ],
    // Other options and other credentials keep their existing handling.
    [
      "curl 'https://api.example/?token=token-secret&api_key=key-secret&page=2' --cookie-jar jar.txt -H 'x-api-token: token-secret'",
      "curl 'https://api.example/?token=[REDACTED]&api_key=[REDACTED]&page=2' --cookie-jar jar.txt -H 'x-api-token: [REDACTED]'",
    ],
  ]) {
    assert.equal(sanitizeResponseData({ curl }).curl, expected);
  }
});

test("JSON extraction falls back to the POST body only for prompts too long for a URL", async () => {
  const calls = captureRequests(
    JSON.stringify({ success: true, runtime: 1, data: { token: "value" } }),
    "application/json",
  );
  const options = { token: "test-token", url: "https://target.example" };
  const result = await scrapeJson({ ...options, prompt: "Extract prices" });
  const longPrompt = "Extract all fields. Json Schema: " + "x".repeat(8000);
  await scrapeJson({
    ...options,
    prompt: longPrompt,
    html: true,
    tokenCap: 20,
  });

  assert.equal(result.data.data.token, "value");
  assert.equal(calls[0].method, "GET");
  assert.equal(calls[0].query.prompt, "Extract prices");
  assert.equal(calls[1].method, "POST");
  assert.deepEqual(calls[1].body, {
    url: "https://target.example",
    prompt: longPrompt,
    agent: "general",
  });
  assert.equal(calls[1].query.html, "true");
  for (const field of ["url", "prompt", "agent"]) {
    assert.equal(field in calls[1].query, false, field);
  }
  // Every other field, including tokenCap, stays in the query in order.
  assert.equal(
    calls[1].search,
    "?html=true&timeout=300&warmStart=false&blockResources=false&saveResult=true&tokenCap=20&maxAge=0&screenshot=false",
  );
});

test("brand and web search send only their documented GET fields", async () => {
  const calls = captureRequests('{"success":true}', "application/json");
  // Scrape Brand takes only the URL; other options never reach the wire.
  await scrapeBrand({
    token: "test-token",
    url: "https://mrscraper.com/",
    bundle: "full",
    maxAge: 3600000,
    saveResult: false,
    timeout: 120,
    warmStart: true,
    geoCode: "GB",
    tokenCap: 20,
    cookies: "cookie_name=value",
  });
  await webSearch({ token: "test-token", query: " mrscraper ", tokenCap: 20 });
  await webSearch({
    token: "test-token",
    query: "e-menessaptieka.lv linkedin",
    country: "ID",
    numResults: 100,
  });
  assert.ok(calls.every((call) => call.method === "GET" && !call.body));
  assert.deepEqual(
    calls.map((call) => call.query),
    [
      {
        action: "brand-scraping",
        url: "https://mrscraper.com/",
        bundle: "none",
      },
      {
        action: "websearch",
        query: "mrscraper",
        numResults: "10",
      },
      {
        action: "websearch",
        query: "e-menessaptieka.lv linkedin",
        country: "id",
        numResults: "100",
      },
    ],
  );
});

test("the public package exports the six operations", async () => {
  const exports = await import("../lib/index.js");
  for (const name of [
    "scrapeHtml",
    "scrapeMarkdown",
    "getScreenshot",
    "scrapeBrand",
    "scrapeJson",
    "webSearch",
    "getSubscriptionAccountApi",
  ]) {
    assert.equal(typeof exports[name], "function", name);
  }
  for (const name of ["scraperApi", "webSearchApi", "getBrand"]) {
    assert.equal(exports[name], undefined, name);
  }
});

test("warmStart is a boolean HTML, Markdown, and JSON control and preserves false", async () => {
  const calls = captureRequests();
  for (const operation of [scrapeHtml, scrapeMarkdown, scrapeJson]) {
    for (const warmStart of [false, true]) {
      await operation({ token: "test", url: "https://example.com", warmStart });
      assert.equal(calls.at(-1).query.warmStart, String(warmStart));
    }
    const sent = calls.length;
    for (const warmStart of ["true", 1, null]) {
      await assert.rejects(
        operation({ token: "test", url: "https://example.com", warmStart }),
        /warmStart must be a boolean/,
      );
    }
    assert.equal(calls.length, sent);
  }
  await getScreenshot({
    token: "test",
    url: "https://example.com",
    warmStart: true,
  });
  assert.ok(!("warmStart" in calls.at(-1).query));
});
