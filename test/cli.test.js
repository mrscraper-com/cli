import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const repositoryRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);
const cliPath = path.join(repositoryRoot, "bin", "mrscraper.js");

function listen(server) {
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve(server.address().port));
  });
}

function close(server) {
  return new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
}

function runCli(args, environment = {}) {
  return new Promise((resolve) => {
    execFile(
      process.execPath,
      [cliPath, ...args],
      {
        cwd: repositoryRoot,
        env: { ...process.env, ...environment },
        timeout: 10_000,
      },
      (error, stdout, stderr) => {
        resolve({
          code: typeof error?.code === "number" ? error.code : 0,
          stdout,
          stderr,
        });
      },
    );
  });
}

async function readBody(request) {
  const chunks = [];
  for await (const chunk of request) chunks.push(chunk);
  return Buffer.concat(chunks).toString("utf8");
}

test("init never starts authentication when stdin is non-interactive", async (t) => {
  const homeDirectory = fs.mkdtempSync(
    path.join(os.tmpdir(), "mrscraper-cli-home-"),
  );
  t.after(() => fs.rmSync(homeDirectory, { recursive: true, force: true }));

  const result = await runCli(["init", "--skip-install", "--skip-skills"], {
    HOME: homeDirectory,
    XDG_CONFIG_HOME: homeDirectory,
    MRSCRAPER_API_KEY: "",
    MRSCRAPER_API_TOKEN: "",
  });

  assert.equal(result.code, 0);
  assert.equal(result.stderr, "");
  assert.match(result.stdout, /Authentication not configured/);
  assert.match(result.stdout, /run `mrscraper login` explicitly/);
  assert.doesNotMatch(result.stdout, /MrScraper API key:/);
});

test("login --api-key and auth status use ~/.mrscraper/auth.json", async (t) => {
  const homeDirectory = fs.mkdtempSync(
    path.join(os.tmpdir(), "mrscraper-cli-auth-"),
  );
  t.after(() => fs.rmSync(homeDirectory, { recursive: true, force: true }));
  const authHome = path.join(homeDirectory, ".mrscraper");
  const environment = {
    MRSCRAPER_HOME: authHome,
    MRSCRAPER_API_KEY: "",
    MRSCRAPER_API_TOKEN: "",
  };

  const login = await runCli(
    ["login", "--api-key", "test-api-key"],
    environment,
  );
  assert.equal(login.code, 0);
  assert.equal(login.stderr, "");
  assert.match(
    login.stdout,
    new RegExp(
      `${authHome.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\/auth\\.json`,
    ),
  );
  assert.deepEqual(
    JSON.parse(fs.readFileSync(path.join(authHome, "auth.json"), "utf8")),
    {
      version: 1,
      auth_type: "api_key",
      api_key: "test-api-key",
    },
  );

  const status = await runCli(["auth", "status", "--json"], environment);
  assert.equal(status.code, 0);
  assert.equal(status.stderr, "");
  const payload = JSON.parse(status.stdout);
  assert.equal(payload.credential_configured, true);
  assert.equal(payload.auth_type, "api_key");
  assert.doesNotMatch(status.stdout, /test-api-key/);
});

test("login --no-browser never waits for secret input without a terminal", async (t) => {
  const authHome = fs.mkdtempSync(
    path.join(os.tmpdir(), "mrscraper-cli-no-browser-"),
  );
  t.after(() => fs.rmSync(authHome, { recursive: true, force: true }));

  const result = await runCli(["login", "--no-browser"], {
    MRSCRAPER_HOME: authHome,
    MRSCRAPER_API_KEY: "",
    MRSCRAPER_API_TOKEN: "",
  });

  assert.equal(result.code, 1);
  assert.match(result.stderr, /requires a terminal/);
  assert.doesNotMatch(result.stdout, /MrScraper API key:/);
  assert.equal(fs.existsSync(path.join(authHome, "auth.json")), false);
});

test("init dry-run detects installed harnesses without changing the system", async (t) => {
  const homeDirectory = fs.mkdtempSync(
    path.join(os.tmpdir(), "mrscraper-cli-home-"),
  );
  t.after(() => fs.rmSync(homeDirectory, { recursive: true, force: true }));
  fs.mkdirSync(path.join(homeDirectory, ".cursor"));
  fs.mkdirSync(path.join(homeDirectory, ".codex"));
  fs.mkdirSync(path.join(homeDirectory, ".grok"));

  const result = await runCli(
    ["init", "--skip-install", "--skip-auth", "--all", "--dry-run"],
    { HOME: homeDirectory },
  );

  assert.equal(result.code, 0);
  assert.equal(result.stderr, "");
  assert.match(result.stdout, /Skipping global CLI installation/);
  assert.match(
    result.stdout,
    /for Cursor, Codex, Grok Build: npx -y skills add/,
  );
  assert.match(
    result.stdout,
    /--agent cursor --agent codex --agent grok --yes/,
  );
  assert.doesNotMatch(result.stdout, /MCP/i);
});

test("setup skills can target one harness without requiring detection", async () => {
  const result = await runCli([
    "setup",
    "skills",
    "--agent",
    "codex",
    "--dry-run",
  ]);

  assert.equal(result.code, 0);
  assert.equal(result.stderr, "");
  assert.match(
    result.stdout,
    /Would install the MrScraper skill pack for Codex/,
  );
  assert.match(
    result.stdout,
    /--skill mrscraper mrscraper-scrape-html mrscraper-scrape-markdown mrscraper-get-screenshot mrscraper-scrape-brand mrscraper-scrape-json mrscraper-web-search /,
  );
});

test("setup skills can target Grok without requiring detection", async () => {
  const result = await runCli([
    "setup",
    "skills",
    "--agent",
    "grok",
    "--dry-run",
  ]);

  assert.equal(result.code, 0);
  assert.equal(result.stderr, "");
  assert.match(result.stdout, /for Grok Build/);
  assert.match(result.stdout, /--agent grok --yes/);
});

test("setup skills can target Hermes without requiring detection", async () => {
  const result = await runCli([
    "setup",
    "skills",
    "--agent",
    "hermes",
    "--dry-run",
  ]);

  assert.equal(result.code, 0);
  assert.equal(result.stderr, "");
  assert.match(result.stdout, /for Hermes Agent/);
  assert.match(result.stdout, /--agent hermes-agent --yes/);
});

test("six data commands send the documented GET contracts", async (t) => {
  const sent = [];
  const server = http.createServer(async (request, response) => {
    const body = await readBody(request);
    const url = new URL(request.url, "http://localhost");
    sent.push({
      method: request.method,
      search: url.search,
      query: Object.fromEntries(url.searchParams),
      headers: request.headers,
      body,
    });
    response.writeHead(200, { "content-type": "application/json" });
    response.end('{"success":true}');
  });
  const port = await listen(server);
  t.after(() => close(server));
  const environment = { MRSCRAPER_FETCH_BASE_URL: `http://127.0.0.1:${port}` };
  const page = "https://target.example";
  const cases = [
    ["scrape-html", page],
    // screenshot=true needs a rendered page, so it overrides false.
    ["scrape-html", page, "--no-browser-rendering", "--screenshot"],
    [
      "scrape-html",
      page,
      "--browser-rendering",
      "--warm-start",
      "--max-age",
      "3600000",
      "--token-cap",
      "20",
      "--cookies",
      "cookie_name=value",
    ],
    // A selector needs a rendered page, so it overrides false.
    [
      "scrape-markdown",
      page,
      "--no-browser-rendering",
      "--warm-start",
      "--geo-code",
      "ID",
      "--block-resources",
      "--wait-for-selector",
      ".ready",
      "--max-retries",
      "0",
      "--timeout",
      "60",
      "--token-cap",
      "20",
      "--cookies",
      " cookie_name=value ",
    ],
    ["scrape-markdown", page, "--no-browser-rendering"],
    [
      "get-screenshot",
      page,
      "--wait-for-selector",
      "body",
      "--geo-code",
      "gb",
      "--timeout",
      "330",
    ],
    [
      "get-screenshot",
      page,
      "--screenshot",
      "1920x1080-75",
      "--token-cap",
      "20",
      "--cookies",
      "cookie_name=value",
    ],
    [
      "scrape-json",
      page,
      "--prompt",
      "Extract prices",
      "--no-html",
      "--screenshot",
      "--warm-start",
      "--block-resources",
      "--wait-for-selector",
      ".x",
      "--no-browser-rendering",
      "--token-cap",
      "20",
    ],
    ["scrape-brand", "https://mrscraper.com/"],
    ["web-search", "mrscraper"],
    [
      "web-search",
      "e-menessaptieka.lv linkedin",
      "--country",
      "id",
      "--num-results",
      "20",
    ],
  ];
  for (const args of cases) {
    const result = await runCli([...args, "--token", "test"], environment);
    assert.equal(result.code, 0, result.stderr);
    assert.equal(result.stderr, "");
    assert.equal(JSON.parse(result.stdout).status_code, 200);
  }
  assert.equal(sent.length, cases.length);
  for (const request of sent) {
    assert.equal(request.method, "GET");
    assert.equal(request.body, "");
    assert.equal(request.headers["x-api-token"], "test");
    assert.equal("token" in request.query, false);
  }
  // The exact query strings check every field, its value, and its position.
  const target = "url=https%3A%2F%2Ftarget.example";
  assert.deepEqual(
    sent.map((request) => request.search),
    [
      `?${target}&html=true&markdown=false&timeout=300&warmStart=false&blockResources=false&saveResult=true&maxAge=0&screenshot=false`,
      `?${target}&html=true&markdown=false&browserRendering=true&timeout=300&warmStart=false&blockResources=false&saveResult=true&maxAge=0&screenshot=true`,
      `?${target}&html=true&markdown=false&browserRendering=true&timeout=300&warmStart=true&blockResources=false&saveResult=true&tokenCap=20&maxAge=3600000&screenshot=false&cookies=cookie_name%3Dvalue`,
      `?${target}&markdown=true&html=false&screenshot=false&browserRendering=true&timeout=60&warmStart=true&blockResources=true&waitForSelector=.ready&geoCode=id&saveResult=true&tokenCap=20&maxAge=0&maxRetries=0&cookies=cookie_name%3Dvalue`,
      `?${target}&markdown=true&html=false&screenshot=false&browserRendering=false&timeout=300&warmStart=false&blockResources=false&saveResult=true&maxAge=0`,
      `?${target}&screenshot=full&html=false&markdown=false&browserRendering=true&timeout=330&waitForSelector=body&geoCode=gb&saveResult=true&maxAge=0`,
      `?${target}&screenshot=1920x1080-75&html=false&markdown=false&browserRendering=true&timeout=300&saveResult=true&tokenCap=20&maxAge=0&cookies=cookie_name%3Dvalue`,
      `?${target}&prompt=Extract+prices&agent=general&html=false&browserRendering=true&timeout=300&warmStart=true&blockResources=true&waitForSelector=.x&saveResult=true&tokenCap=20&maxAge=0&screenshot=true`,
      "?action=brand-scraping&url=https%3A%2F%2Fmrscraper.com%2F&bundle=none",
      "?action=websearch&query=mrscraper&numResults=10",
      "?action=websearch&query=e-menessaptieka.lv+linkedin&country=id&numResults=20",
    ],
  );
});

test("help documents the boolean Scrape HTML screenshot and the new options", async () => {
  // Help wraps long descriptions, so whole sentences are matched on one line.
  const unwrap = (text) => text.replace(/\s+/g, " ");
  const noBrowserRendering = (forcingFlags) =>
    `--no-browser-rendering Disable browser rendering unless required; sends browserRendering=false, but ${forcingFlags} sends true.`;
  const html = await runCli(["scrape-html", "--help"]);
  assert.equal(html.code, 0);
  assert.match(html.stdout, /^ {2}--screenshot {2,}Capture a screenshot too/m);
  assert.match(html.stdout, /^ {2}--token-cap <n> {2,}Maximum total tokens/m);
  assert.match(html.stdout, /^ {2}--cookies <cookies> {2,}Cookies to send/m);
  // --wait-for-selector, and --screenshot for HTML, force browser rendering.
  assert.ok(
    unwrap(html.stdout).includes(
      noBrowserRendering("--wait-for-selector or --screenshot"),
    ),
    html.stdout,
  );
  const markdown = await runCli(["scrape-markdown", "--help"]);
  assert.ok(
    unwrap(markdown.stdout).includes(noBrowserRendering("--wait-for-selector")),
    markdown.stdout,
  );
  const screenshot = await runCli(["get-screenshot", "--help"]);
  assert.match(
    screenshot.stdout,
    /^ {2}--screenshot <area> {2,}full \(default\)/m,
  );
  assert.match(screenshot.stdout, /^ {2}--cookies <cookies> /m);
  assert.doesNotMatch(screenshot.stdout, /--no-browser-rendering/);
  const json = await runCli(["scrape-json", "--help"]);
  assert.match(json.stdout, /^ {2}--token-cap <n> /m);
  assert.doesNotMatch(json.stdout, /--cookies/);
  // The JSON screenshot does not force browser rendering.
  assert.ok(
    unwrap(json.stdout).includes(noBrowserRendering("--wait-for-selector")),
    json.stdout,
  );
  for (const command of ["scrape-brand", "web-search"]) {
    const help = await runCli([command, "--help"]);
    assert.doesNotMatch(help.stdout, /--token-cap|--cookies/, command);
  }
});

test("invalid values and unsupported options fail without a request", async (t) => {
  let requests = 0;
  const server = http.createServer((_request, response) => {
    requests++;
    response.end();
  });
  const port = await listen(server);
  t.after(() => close(server));
  const page = "https://target.example";
  const pageCommands = [
    "scrape-html",
    "scrape-markdown",
    "get-screenshot",
    "scrape-json",
  ];
  const cases = [
    ["scrape-html", page, "--timeout", "331"],
    ["scrape-html", "file:///tmp/test"],
    ["scrape-html", page, "--geo-code", "usa"],
    // Results are always saved, so saveResult is not an option.
    ["scrape-html", page, "--save-result"],
    ["scrape-html", page, "--no-save-result"],
    ["get-screenshot", page, "--no-save-result"],
    // The smallest token cap is 1.
    ...pageCommands.flatMap((command) =>
      ["0", "-1", "1.5", "abc", ""].map((cap) => [
        command,
        page,
        "--token-cap",
        cap,
      ]),
    ),
    // Cookies must not be blank, and only HTML, Markdown, and screenshots
    // accept them.
    ...["scrape-html", "scrape-markdown", "get-screenshot"].flatMap(
      (command) => [
        [command, page, "--cookies", " "],
        [command, page, "--cookies", ""],
      ],
    ),
    ["scrape-json", page, "--cookies", "cookie_name=value"],
    ["scrape-html", page, "--max-age", "604800001"],
    ["scrape-html", page, "--max-age", "-1"],
    // The Scrape HTML screenshot is a flag without a value.
    ["scrape-html", page, "--screenshot", "true"],
    ["scrape-html", page, "--screenshot=true"],
    ["scrape-html", page, "--screenshot", "top"],
    ["scrape-html", page, "--screenshot", "99x800"],
    ["scrape-html", page, "--wait-for-selector", "a".repeat(501)],
    ["scrape-html", page, "--record"],
    // Removed: these fields are not in the Scraper API reference.
    ["scrape-html", page, "--super"],
    ["scrape-html", page, "--wait-until", "load"],
    ["scrape-html", page, "--proxy-country", "sg"],
    ["scrape-html", page, "--proxy", "http://proxy.example"],
    ["scrape-html", page, "--return-cookie"],
    ["scrape-markdown", page, "--html"],
    ["scrape-markdown", page, "--screenshot", "full"],
    ["get-screenshot", page, "--screenshot", "false"],
    ["get-screenshot", page, "--screenshot", "99x800"],
    ["get-screenshot", page, "--browser-rendering"],
    ["get-screenshot", page, "--no-html"],
    ["get-screenshot", page, "--markdown"],
    ["get-screenshot", page, "--block-resources"],
    ["scrape-html", page, "--action", "analytics"],
    ["scrape-markdown", page, "--action", "analytics"],
    ["get-screenshot", page, "--action", "analytics"],
    ["scrape-json", page, "--action", "analytics"],
    ["scrape-json", page, "--return-cookie"],
    ["scrape-json", page, "--prompt", " "],
    ["scrape-brand"],
    ["scrape-brand", "https://mrscraper.com/", "--bundle", "clean"],
    ["scrape-brand", "https://mrscraper.com/", "--max-age", "0"],
    // Scrape Brand takes only the URL.
    ["scrape-brand", "https://mrscraper.com/", "--timeout", "120"],
    ["scrape-brand", "https://mrscraper.com/", "--warm-start"],
    ["scrape-brand", "https://mrscraper.com/", "--geo-code", "gb"],
    ["scrape-brand", "https://mrscraper.com/", "--browser-rendering"],
    ["scrape-brand", "https://mrscraper.com/", "--token-cap", "20"],
    [
      "scrape-brand",
      "https://mrscraper.com/",
      "--cookies",
      "cookie_name=value",
    ],
    ["scrape-brand", "--job-id", "brand-1"],
    ["web-search", "test", "--num-results", "101"],
    ["web-search", "test", "--country", "invalid"],
    ["web-search", "test", "--token-cap", "20"],
    ["web-search", "test", "--cookies", "cookie_name=value"],
    ["web-search", "x".repeat(1001)],
  ];
  for (const args of cases) {
    const result = await runCli([...args, "--token", "test"], {
      MRSCRAPER_FETCH_BASE_URL: `http://127.0.0.1:${port}`,
    });
    assert.equal(result.code, 1, args.join(" "));
    assert.ok(result.stderr.length > 0);
  }
  assert.equal(requests, 0);
});

test("HTTP and application failures produce JSON and a non-zero exit code", async (t) => {
  const page = ["scrape-html", "https://target.example"];
  const brand = ["scrape-brand", "https://mrscraper.com/"];
  const cases = [
    { args: page, status: 500, body: { message: "failed" } },
    {
      args: page,
      status: 200,
      body: { success: false, error: "Scrape failed" },
    },
    { args: page, status: 200, body: { error: "Upstream failed" } },
    {
      args: brand,
      status: 200,
      body: {
        data: { job_id: "brand-1", status: "failed", error: "Brand failed" },
      },
    },
    // The API answers 422, unbilled, for a settled job without usable brand data.
    {
      args: brand,
      status: 422,
      body: {
        message: "brand job settled",
        data: { job_id: "brand-2", status: "succeeded", error: null },
      },
    },
  ];
  let index = 0;
  const server = http.createServer((_request, response) => {
    const { status, body } = cases[index++];
    response.writeHead(status, { "content-type": "application/json" });
    response.end(JSON.stringify(body));
  });
  const port = await listen(server);
  t.after(() => close(server));
  for (const { args, status } of cases) {
    const result = await runCli([...args, "--token", "test"], {
      MRSCRAPER_FETCH_BASE_URL: `http://127.0.0.1:${port}`,
    });
    assert.equal(result.code, 1);
    assert.equal(result.stderr, "");
    assert.equal(JSON.parse(result.stdout).status_code, status);
  }
});

test("status returns the raw account API response", async (t) => {
  const accountResponse = {
    message: "Successful operation!",
    data: {
      tokenLimit: "100",
      tokenUsage: "20",
      stripeStatus: "active",
      stripeSubscriptionId: "sub_example",
      rateLimit: 10,
      rateTtl: 60,
      isAutoRenew: true,
      customField: { enabled: false, value: null },
      user: {
        name: "Ada",
        email: "ada@example.com",
        latestApiToken: "atk_example",
        isVerified: true,
      },
    },
  };
  const server = http.createServer((request, response) => {
    assert.equal(request.url, "/api/v1/subscription-accounts");
    response.writeHead(200, {
      "content-type": "application/json",
      "x-request-id": "status-1",
    });
    response.end(JSON.stringify(accountResponse));
  });
  const port = await listen(server);
  t.after(() => close(server));

  const result = await runCli(["status", "--token", "test"], {
    MRSCRAPER_API_BASE_URL: `http://127.0.0.1:${port}/api/v1`,
  });

  assert.equal(result.code, 0);
  const output = JSON.parse(result.stdout);
  assert.deepEqual(Object.keys(output).sort(), [
    "data",
    "headers",
    "status_code",
  ]);
  assert.equal(output.status_code, 200);
  assert.deepEqual(output.data, accountResponse);
  assert.equal(output.headers["content-type"], "application/json");
  assert.equal(output.headers["x-request-id"], "status-1");
});

test("status --json preserves an account list without creating a summary", async (t) => {
  const accountResponse = {
    data: [
      { tokenLimit: 1000, tokenUsage: 250, stripeStatus: "active" },
      { tokenLimit: null, tokenUsage: 0, stripeStatus: "trialing" },
    ],
    meta: { total: 2 },
  };
  const server = http.createServer((_request, response) => {
    response.writeHead(200, { "content-type": "application/json" });
    response.end(JSON.stringify(accountResponse));
  });
  const port = await listen(server);
  t.after(() => close(server));

  const result = await runCli(["status", "--json", "--token", "test"], {
    MRSCRAPER_API_BASE_URL: `http://127.0.0.1:${port}/api/v1`,
  });

  assert.equal(result.code, 0);
  assert.equal(result.stderr, "");
  assert.deepEqual(JSON.parse(result.stdout).data, accountResponse);
});

test("status reports an API failure as JSON with a non-zero exit code", async (t) => {
  const server = http.createServer((_request, response) => {
    response.writeHead(401, { "content-type": "application/json" });
    response.end('{"message":"Unauthenticated."}');
  });
  const port = await listen(server);
  t.after(() => close(server));

  const result = await runCli(["status", "--json", "--token", "bad"], {
    MRSCRAPER_API_BASE_URL: `http://127.0.0.1:${port}/api/v1`,
  });

  assert.equal(result.code, 1);
  const output = JSON.parse(result.stdout);
  assert.equal(output.status_code, 401);
  assert.match(output.error, /Unauthorized/);
  assert.deepEqual(output.data, { message: "Unauthenticated." });
  assert.equal(output.kind, undefined);
});

test("warm-start is accepted by HTML, Markdown, and JSON, not screenshots", async () => {
  const result = await runCli([
    "get-screenshot",
    "https://example.com",
    "--warm-start",
    "--token",
    "test",
  ]);
  assert.equal(result.code, 1);
  assert.match(result.stderr, /unknown option.*warm-start/);
});
