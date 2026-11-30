# MrScraper CLI

![MrScraper](./assets/mrscraper.jpeg)

Command-line access to the seven MrScraper services, with browser sign-in and optional agent skill setup.

## Overview

Seven services share the same descriptions, parameter meanings, and defaults across the CLI, SDKs, and integrations. Names, types, authentication, and code examples follow each surface's conventions. See the [API Reference](https://docs.mrscraper.com/docs/api/overview).

| Service                             | Public name       | Description                                                                                                                      |
| ----------------------------------- | ----------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| [Status](#status)                   | `status`          | Return the raw account status API response without summarizing, redacting body fields, or adding calculated fields.              |
| [Scrape HTML](#scrape-html)         | `scrape-html`     | Retrieve the raw HTML of a page. Browser rendering is optional.                                                                  |
| [Scrape Markdown](#scrape-markdown) | `scrape-markdown` | Retrieve a page as clean Markdown. Browser rendering is optional.                                                                |
| [Get screenshot](#get-screenshot)   | `get-screenshot`  | Capture a base64 PNG screenshot of the full page, the first viewport, or a custom viewport. Browser rendering is always enabled. |
| [Scrape brand](#scrape-brand)       | `scrape-brand`    | Extract a website's colors, typography, logos, and social links as JSON.                                                         |
| [Scrape JSON](#scrape-json)         | `scrape-json`     | Extract structured JSON from a page using a natural-language prompt.                                                             |
| [Web search](#web-search)           | `web-search`      | Search the web and return ranked results with titles, URLs, descriptions, and sources.                                           |

## Installation

Requires Node.js 20 or newer.

```bash
npm install -g @mrscraper/cli@latest
```

For the CLI and optional agent skill pack:

```bash
npx -y @mrscraper/cli@latest init --all
```

For automated setup, use `npx -y @mrscraper/cli@latest init --all --yes --skip-auth`, then run browser login explicitly when needed.

## Authentication

Obtain an API key from [the MrScraper app](https://app.mrscraper.com/api-tokens). API key used to authenticate the request.

```bash
mrscraper login
mrscraper auth status
```

Browser sign-in saves a dedicated API key in `~/.mrscraper/auth.json`. Keep `mrscraper login` running until browser approval completes. `--no-open` prints the sign-in URL. `--no-browser` is an explicit interactive API-key prompt.

For automation, set `MRSCRAPER_API_KEY`. `--token` overrides configured authentication for one service call; it is sent in headers, never in the request URL.

```bash
export MRSCRAPER_API_KEY="YOUR_TOKEN"
```

## Quickstart

```bash
mrscraper scrape-html https://example.com --browser-rendering --warm-start \
  --wait-for-selector 'body' --timeout 120 --token-cap 20 --cookies 'cookie_name=value'
```

Examples use `example.com` as the sample target. Replace it for your use case. Live scraping and search calls consume account quota.

Response examples show selected keys and types observed in live API responses. Values are placeholders; page content, base64 images, and arrays are abbreviated. Actual responses may contain additional fields.

## Shared parameters

### Page controls

HTML, Markdown, screenshots, and JSON extraction share `url`, `timeout`, `waitForSelector`, `geoCode`, `maxAge`, `maxRetries`, and `tokenCap` (using the naming style shown below). Defaults are a 300-second timeout (up to 330) and a `maxAge` of 0 milliseconds, which always scrapes fresh; `maxAge` accepts up to 604800000 (7 days). `geoCode`, `maxRetries`, and `tokenCap` are omitted unless set, so the API loads the page from the United States with no retry or token limit; when set, `tokenCap` must be an integer of at least 1. HTML, Markdown, and screenshots also accept `cookies`, which is omitted unless set. Its value is trimmed, must not be blank, and is sent as the last query field; requests with cookies skip the result cache. Treat cookie values as credentials: they travel in the request URL, so tools that log request URLs record them. Results are always saved to the dashboard (`saveResult=true`). Exact types, defaults, and standard descriptions appear in each service table.

### Loading controls

HTML, Markdown, and JSON extraction also accept `browserRendering`, `warmStart`, and `blockResources`. `browserRendering` is omitted unless set: the API loads the page without a browser first and switches to one if the request is blocked, while `true` enables the browser and `false` disables it unless required. Setting `waitForSelector` always sends `browserRendering=true`, even if `false` was selected, because a selector needs a rendered page. Screenshots always render in a browser: Get screenshot sends `browserRendering=true`, and so does Scrape HTML when `screenshot` is `true`.

### Fixed request fields

Each service adds its documented fixed fields automatically, so they are not service parameters: `html=true` and `markdown=false` for HTML (plus `browserRendering=true` when `screenshot=true`), `markdown=true`, `html=false`, and `screenshot=false` for Markdown, `browserRendering=true`, `html=false`, and `markdown=false` for screenshots, `action=brand-scraping` and `bundle=none` for brand, `agent=general` for JSON extraction, and `action=websearch` for search. HTML, Markdown, screenshots, and JSON extraction also always send `saveResult=true`; `tokenCap` is optional and sent only when set.

## Service reference

### Status

#### Description

Return the raw account status API response without summarizing, redacting body fields, or adding calculated fields.

#### Parameters

This service takes no service parameters. Authentication is configured separately.

The HTTP deadline is fixed at 600 seconds. It is not a service parameter.

#### Example

```bash
mrscraper status
```

#### Response

The API body contains message and data. Account details remain nested in data, including subscriptionItem and scraperAllowance. The response envelope therefore exposes account details at data.data. Sensitive response headers are removed.

**Success response**

```json
{
  "status_code": 200,
  "data": {
    "message": "Example response",
    "data": {
      "id": "ACCOUNT_ID",
      "tokenLimit": 100000,
      "tokenUsage": 2500,
      "stripeStatus": "active",
      "user": {
        "name": "Example user",
        "email": "user@example.com",
        "isVerified": true
      },
      "subscriptionItem": {
        "name": "Example plan",
        "tokenLimit": 100000
      },
      "scraperAllowance": {
        "remaining": 97500,
        "plans": [
          {
            "remaining": 97500
          }
        ]
      }
    }
  },
  "headers": {
    "content-type": "application/json; charset=utf-8"
  }
}
```

### Scrape HTML

#### Description

Retrieve the raw HTML of a page. Browser rendering is optional.

#### Parameters

| Parameter                                      | HTTP field         | Type    | Default  | Description                                                                                                                                                                                                                                                                                                                                            |
| ---------------------------------------------- | ------------------ | ------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `<url>`                                        | `url`              | string  | Required | Absolute HTTP or HTTPS URL of the page to process.                                                                                                                                                                                                                                                                                                     |
| `--browser-rendering / --no-browser-rendering` | `browserRendering` | boolean | Omitted  | Whether to load the page in a browser: true enables it, false disables it unless required. Omit to try without a browser first and switch automatically if blocked. waitForSelector forces true.                                                                                                                                                       |
| `--timeout`                                    | `timeout`          | integer | `300`    | Maximum seconds to wait for the page to fully load before the request times out. Increase for slow or complex pages.                                                                                                                                                                                                                                   |
| `--warm-start`                                 | `warmStart`        | boolean | `false`  | Warm up session before going directly to the target URL.                                                                                                                                                                                                                                                                                               |
| `--block-resources`                            | `blockResources`   | boolean | `false`  | Block images, fonts, and stylesheets from loading. Speeds up scraping and reduces bandwidth usage.                                                                                                                                                                                                                                                     |
| `--wait-for-selector`                          | `waitForSelector`  | string  | Omitted  | Pause until a specific CSS selector or text appears on the page. Useful for content that loads asynchronously after the initial page load. Requires a rendered page. Setting this parameter automatically forces browserRendering to true.                                                                                                             |
| `--geo-code`                                   | `geoCode`          | string  | Omitted  | Two-letter country code to load the page from, sent in lowercase.                                                                                                                                                                                                                                                                                      |
| `--max-age`                                    | `maxAge`           | integer | `0`      | Return a cached result of the same request when it is newer than the selected age. Set to 0 to always fetch fresh results. A cached result costs the same tokens as the original scrape.                                                                                                                                                               |
| `--max-retries`                                | `maxRetries`       | integer | Omitted  | Maximum number of retries, as a nonnegative integer. Omit this parameter for no limit.                                                                                                                                                                                                                                                                 |
| `--screenshot`                                 | `screenshot`       | boolean | `false`  | Capture a screenshot too (forces browser rendering). Set to true to include a screenshot, or false (default) for none.                                                                                                                                                                                                                                 |
| `--token-cap`                                  | `tokenCap`         | integer | Omitted  | Maximum total tokens the scrape and its retries can use. Automatic retries are bounded by this cap, so the total tokens for a single run stay at or below the value you set. Omit for no limit.                                                                                                                                                        |
| `--cookies`                                    | `cookies`          | string  | Omitted  | Cookies to send to the target site, as name=value pairs separated by semicolons (URL-encoded), for pages behind a login session. The gateway sends them as the Cookie header and never forwards the parameter itself. A standard Cookie request header works too; this parameter wins when both are sent. Requests with cookies skip the result cache. |

The request uses `html=true`, `markdown=false`, and `saveResult=true`. `screenshot` defaults to `false`; setting it to `true` also sends `browserRendering=true`, because a screenshot needs a rendered page, and the response becomes JSON with `html` and `screenshot`. `tokenCap` and `cookies` are sent only when set.

#### Example

```bash
mrscraper scrape-html https://example.com --browser-rendering --warm-start \
  --wait-for-selector 'body' --timeout 120 --token-cap 20 --cookies 'cookie_name=value'
```

#### Response

The response body is HTML text. With a screenshot, the API returns JSON containing html and a base64 screenshot.

**Default HTML text**

```json
{
  "status_code": 200,
  "data": "<html><body>Example page content...</body></html>",
  "headers": {
    "content-type": "text/html; charset=utf-8"
  }
}
```

**With a screenshot**

```json
{
  "status_code": 200,
  "data": {
    "html": "<html>...</html>",
    "screenshot": "BASE64_IMAGE_DATA"
  },
  "headers": {
    "content-type": "application/json; charset=utf-8"
  }
}
```

### Scrape Markdown

#### Description

Retrieve a page as clean Markdown. Browser rendering is optional.

#### Parameters

| Parameter                                      | HTTP field         | Type    | Default  | Description                                                                                                                                                                                                                                                                                                                                            |
| ---------------------------------------------- | ------------------ | ------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `<url>`                                        | `url`              | string  | Required | Absolute HTTP or HTTPS URL of the page to process.                                                                                                                                                                                                                                                                                                     |
| `--browser-rendering / --no-browser-rendering` | `browserRendering` | boolean | Omitted  | Whether to load the page in a browser: true enables it, false disables it unless required. Omit to try without a browser first and switch automatically if blocked. waitForSelector forces true.                                                                                                                                                       |
| `--timeout`                                    | `timeout`          | integer | `300`    | Maximum seconds to wait for the page to fully load before the request times out. Increase for slow or complex pages.                                                                                                                                                                                                                                   |
| `--warm-start`                                 | `warmStart`        | boolean | `false`  | Warm up session before going directly to the target URL.                                                                                                                                                                                                                                                                                               |
| `--block-resources`                            | `blockResources`   | boolean | `false`  | Block images, fonts, and stylesheets from loading. Speeds up scraping and reduces bandwidth usage.                                                                                                                                                                                                                                                     |
| `--wait-for-selector`                          | `waitForSelector`  | string  | Omitted  | Pause until a specific CSS selector or text appears on the page. Useful for content that loads asynchronously after the initial page load. Requires a rendered page. Setting this parameter automatically forces browserRendering to true.                                                                                                             |
| `--geo-code`                                   | `geoCode`          | string  | Omitted  | Two-letter country code to load the page from, sent in lowercase.                                                                                                                                                                                                                                                                                      |
| `--max-age`                                    | `maxAge`           | integer | `0`      | Return a cached result of the same request when it is newer than the selected age. Set to 0 to always fetch fresh results. A cached result costs the same tokens as the original scrape.                                                                                                                                                               |
| `--max-retries`                                | `maxRetries`       | integer | Omitted  | Maximum number of retries, as a nonnegative integer. Omit this parameter for no limit.                                                                                                                                                                                                                                                                 |
| `--token-cap`                                  | `tokenCap`         | integer | Omitted  | Maximum total tokens the scrape and its retries can use. Automatic retries are bounded by this cap, so the total tokens for a single run stay at or below the value you set. Omit for no limit.                                                                                                                                                        |
| `--cookies`                                    | `cookies`          | string  | Omitted  | Cookies to send to the target site, as name=value pairs separated by semicolons (URL-encoded), for pages behind a login session. The gateway sends them as the Cookie header and never forwards the parameter itself. A standard Cookie request header works too; this parameter wins when both are sent. Requests with cookies skip the result cache. |

The request uses `markdown=true`, `html=false`, `screenshot=false`, and `saveResult=true`. `tokenCap` and `cookies` are sent only when set.

#### Example

```bash
mrscraper scrape-markdown https://example.com --warm-start --max-age 86400000 \
  --token-cap 20 --cookies 'cookie_name=value'
```

#### Response

The response body is Markdown text.

**Default Markdown text**

```json
{
  "status_code": 200,
  "data": "# Example page\n\nExample Markdown content...",
  "headers": {
    "content-type": "text/markdown; charset=utf-8"
  }
}
```

### Get screenshot

#### Description

Capture a base64 PNG screenshot of the full page, the first viewport, or a custom viewport. Browser rendering is always enabled.

#### Parameters

| Parameter             | HTTP field        | Type    | Default  | Description                                                                                                                                                                                                                                                                                                                                            |
| --------------------- | ----------------- | ------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `<url>`               | `url`             | string  | Required | Absolute HTTP or HTTPS URL of the page to process.                                                                                                                                                                                                                                                                                                     |
| `--screenshot`        | `screenshot`      | string  | `"full"` | full (default) captures the entire scroll height, top captures the first viewport, or a custom size WIDTHxHEIGHT with optional -ZOOM, e.g. 1280x800 or 1920x1080-75. Width/height 100 to 3840, zoom 25 to 300.                                                                                                                                         |
| `--timeout`           | `timeout`         | integer | `300`    | Maximum seconds to wait for the page to fully load before the request times out. Increase for slow or complex pages.                                                                                                                                                                                                                                   |
| `--wait-for-selector` | `waitForSelector` | string  | Omitted  | Pause until a specific CSS selector or text appears on the page. Useful for content that loads asynchronously after the initial page load. Requires a rendered page. Setting this parameter automatically forces browserRendering to true.                                                                                                             |
| `--geo-code`          | `geoCode`         | string  | Omitted  | Two-letter country code to load the page from, sent in lowercase.                                                                                                                                                                                                                                                                                      |
| `--max-age`           | `maxAge`          | integer | `0`      | Return a cached result of the same request when it is newer than the selected age. Set to 0 to always fetch fresh results. A cached result costs the same tokens as the original scrape.                                                                                                                                                               |
| `--max-retries`       | `maxRetries`      | integer | Omitted  | Maximum number of retries, as a nonnegative integer. Omit this parameter for no limit.                                                                                                                                                                                                                                                                 |
| `--token-cap`         | `tokenCap`        | integer | Omitted  | Maximum total tokens the scrape and its retries can use. Automatic retries are bounded by this cap, so the total tokens for a single run stay at or below the value you set. Omit for no limit.                                                                                                                                                        |
| `--cookies`           | `cookies`         | string  | Omitted  | Cookies to send to the target site, as name=value pairs separated by semicolons (URL-encoded), for pages behind a login session. The gateway sends them as the Cookie header and never forwards the parameter itself. A standard Cookie request header works too; this parameter wins when both are sent. Requests with cookies skip the result cache. |

The request uses `browserRendering=true`, `html=false`, `markdown=false`, and `saveResult=true`; these are not service parameters. `screenshot` defaults to `full` and also accepts `top` or a `WIDTHxHEIGHT[-ZOOM]` viewport. `tokenCap` and `cookies` are sent only when set. The API still includes the page HTML in the response.

#### Example

```bash
mrscraper get-screenshot https://example.com --screenshot top --timeout 120 \
  --token-cap 20 --cookies 'cookie_name=value'
```

#### Response

The response body is JSON containing a base64 PNG screenshot and the page HTML, which the API includes even though html=false is sent.

**Success response**

```json
{
  "status_code": 200,
  "data": {
    "html": "<html>...</html>",
    "screenshot": "BASE64_PNG_DATA"
  },
  "headers": {
    "content-type": "application/json; charset=utf-8"
  }
}
```

### Scrape brand

#### Description

Extract a website's colors, typography, logos, and social links as JSON.

#### Parameters

| Parameter | HTTP field | Type   | Default  | Description                                        |
| --------- | ---------- | ------ | -------- | -------------------------------------------------- |
| `<url>`   | `url`      | string | Required | Absolute HTTP or HTTPS URL of the page to process. |

The HTTP deadline is fixed at 120 seconds. It is not a service parameter.

The request uses `action=brand-scraping` and `bundle=none`; page controls are not accepted.

#### Example

```bash
mrscraper scrape-brand https://example.com
```

#### Response

The API body contains message and a data object with job_id, status, url, final_url, brand, and error. Brand details are available at data.data.brand in the response envelope.

**Success response**

```json
{
  "status_code": 200,
  "data": {
    "data": {
      "job_id": "JOB_ID",
      "status": "succeeded",
      "url": "https://example.com",
      "final_url": "https://example.com",
      "brand": {
        "name": "Example brand",
        "colors": {
          "background": "#ffffff",
          "text": "#222222"
        },
        "typography": {
          "body": {
            "font_family": "Example font"
          }
        }
      },
      "error": null,
      "bundle_url": null
    },
    "message": "Example response"
  },
  "headers": {
    "content-type": "application/json"
  }
}
```

### Scrape JSON

#### Description

Extract structured JSON from a page using a natural-language prompt.

#### Parameters

| Parameter                                      | HTTP field         | Type    | Default                                       | Description                                                                                                                                                                                                                                |
| ---------------------------------------------- | ------------------ | ------- | --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `<url>`                                        | `url`              | string  | Required                                      | Absolute HTTP or HTTPS URL of the page to process.                                                                                                                                                                                         |
| `--prompt`                                     | `prompt`           | string  | `"Extract all data as complete as possible."` | Describe the data shape you want back (e.g. fields like title, price, rating). This prompt only parses the scraped content. It cannot instruct the scraper flow itself.                                                                    |
| `--html / --no-html`                           | `html`             | boolean | `true`                                        | Whether to include the page HTML in the response.                                                                                                                                                                                          |
| `--browser-rendering / --no-browser-rendering` | `browserRendering` | boolean | Omitted                                       | Whether to load the page in a browser: true enables it, false disables it unless required. Omit to try without a browser first and switch automatically if blocked. waitForSelector forces true.                                           |
| `--timeout`                                    | `timeout`          | integer | `300`                                         | Maximum seconds to wait for the page to fully load before the request times out. Increase for slow or complex pages.                                                                                                                       |
| `--warm-start`                                 | `warmStart`        | boolean | `false`                                       | Warm up session before going directly to the target URL.                                                                                                                                                                                   |
| `--block-resources`                            | `blockResources`   | boolean | `false`                                       | Block images, fonts, and stylesheets from loading. Speeds up scraping and reduces bandwidth usage.                                                                                                                                         |
| `--wait-for-selector`                          | `waitForSelector`  | string  | Omitted                                       | Pause until a specific CSS selector or text appears on the page. Useful for content that loads asynchronously after the initial page load. Requires a rendered page. Setting this parameter automatically forces browserRendering to true. |
| `--geo-code`                                   | `geoCode`          | string  | Omitted                                       | Two-letter country code to load the page from, sent in lowercase.                                                                                                                                                                          |
| `--max-age`                                    | `maxAge`           | integer | `0`                                           | Return a cached result of the same request when it is newer than the selected age. Set to 0 to always fetch fresh results. A cached result costs the same tokens as the original scrape.                                                   |
| `--max-retries`                                | `maxRetries`       | integer | Omitted                                       | Maximum number of retries, as a nonnegative integer. Omit this parameter for no limit.                                                                                                                                                     |
| `--screenshot`                                 | `screenshot`       | boolean | `false`                                       | Whether to include a base64 screenshot in the response.                                                                                                                                                                                    |
| `--token-cap`                                  | `tokenCap`         | integer | Omitted                                       | Maximum total tokens the scrape and its retries can use. Automatic retries are bounded by this cap, so the total tokens for a single run stay at or below the value you set. Omit for no limit.                                            |

The request uses `agent=general`, `saveResult=true`, and GET. `tokenCap` is sent only when set. If the encoded URL exceeds 8,000 characters, it switches to POST with `url`, `prompt`, and `agent` in the body; page controls remain in the query.

#### Example

```bash
mrscraper scrape-json https://example.com --browser-rendering --token-cap 20 \
  --prompt 'Extract the first 2 items with title and price. Json Schema: {"type":"array","items":{"type":"object","properties":{"title":{"type":"string"},"price":{"type":"string"}},"required":["title","price"]}}'
```

#### Response

Extraction results are in the API body's data field and follow the requested schema. Response metadata includes thread_id, token_usage, status, error, runtime, and cookies. html contains the page HTML unless disabled; markdown and screenshot can be empty strings.

**Success response**

```json
{
  "status_code": 200,
  "data": {
    "success": true,
    "data": [
      {
        "title": "Example item",
        "price": "10.00"
      }
    ],
    "thread_id": "THREAD_ID",
    "token_usage": 1,
    "html": "<html>...</html>",
    "markdown": "",
    "screenshot": "",
    "status": "Results ready",
    "error": "",
    "runtime": 1.23,
    "cookies": []
  },
  "headers": {
    "content-type": "application/json"
  }
}
```

### Web search

#### Description

Search the web and return ranked results with titles, URLs, descriptions, and sources.

#### Parameters

| Parameter       | HTTP field   | Type    | Default  | Description                                                                                       |
| --------------- | ------------ | ------- | -------- | ------------------------------------------------------------------------------------------------- |
| `<query>`       | `query`      | string  | Required | Search query text, trimmed before sending, containing 1 to 1000 characters.                       |
| `--country`     | `country`    | string  | Omitted  | Two-letter country code to search from, sent in lowercase.                                        |
| `--num-results` | `numResults` | integer | `10`     | Number of search results to request, as an integer from 10 to 100. Fewer results may be returned. |

The HTTP deadline is fixed at 120 seconds. It is not a service parameter.

The request uses `action=websearch`. `country` is omitted unless set, so the API searches from the United States.

#### Example

```bash
mrscraper web-search "site:example.com documentation" --country id --num-results 20
```

#### Response

The API body contains success, message, a data array, and tokenUsage. Each result includes rank, title, url, description, and source.

**Success response**

```json
{
  "status_code": 200,
  "data": {
    "success": true,
    "message": "Example response",
    "data": [
      {
        "rank": 1,
        "title": "Example result",
        "url": "https://example.com",
        "description": "Example result description.",
        "source": "example.com"
      }
    ],
    "tokenUsage": 1
  },
  "headers": {
    "content-type": "application/json; charset=utf-8"
  }
}
```

## Response format

Successful services use an envelope containing `status_code`, `data`, and `headers`. The `data` field contains the API response body; its field names are not converted to the SDK's naming style. Status preserves the complete body without adding summary fields.

```json
{
  "status_code": 200,
  "data": "<html><body>Example page content...</body></html>",
  "headers": {
    "content-type": "text/html; charset=utf-8"
  }
}
```

The CLI prints the envelope as JSON to stdout. It filters credential-bearing response headers and redacts known credential metadata in scraping/search JSON; status body fields are preserved.

## Error handling

Failed API calls print a JSON envelope with `error` and set a nonzero exit code. HTTP status remains in `status_code`; network failures use `null`. Progress is written to stderr so stdout stays machine-readable. Invalid arguments fail before the request.

```bash
mrscraper scrape-html https://example.com > result.json
```

## Integration features

### Configuration

The CLI also provides `init`, `login`, `auth status`, `logout`, and `setup skills`. Service options use kebab-case. `status --json` is accepted for compatibility; JSON is already the default.

Agent setup supports Claude Code, Cursor, Codex, Grok Build, Hermes Agent, OpenCode, OpenClaw, Pi, and Oh My Pi. `init --all` targets detected harnesses; `init --agent NAME` targets one. `--yes`, `--skip-auth`, and noninteractive input leave authentication for an explicit login.

```bash
mrscraper init --agent codex --yes --skip-auth
mrscraper init --all --yes --skip-auth --dry-run
mrscraper setup skills
mrscraper setup skills --agent hermes
```

### Advanced usage

Seven repository-hosted skills cover setup and account usage, plus one skill for each scraping and search command:

- [mrscraper](./skills/mrscraper/SKILL.md)
- [mrscraper-scrape-html](./skills/mrscraper-scrape-html/SKILL.md)
- [mrscraper-scrape-markdown](./skills/mrscraper-scrape-markdown/SKILL.md)
- [mrscraper-get-screenshot](./skills/mrscraper-get-screenshot/SKILL.md)
- [mrscraper-scrape-brand](./skills/mrscraper-scrape-brand/SKILL.md)
- [mrscraper-scrape-json](./skills/mrscraper-scrape-json/SKILL.md)
- [mrscraper-web-search](./skills/mrscraper-web-search/SKILL.md)

For programmatic JavaScript usage, import `scrapeHtml`, `scrapeMarkdown`, `getScreenshot`, `scrapeBrand`, `scrapeJson`, `webSearch`, or `getSubscriptionAccountApi` from `@mrscraper/cli`. These low-level exports accept options objects that use the HTTP field names shown in each service table.

```js
import { scrapeHtml } from "@mrscraper/cli";
const result = await scrapeHtml({
  token: process.env.MRSCRAPER_API_KEY,
  url: "https://example.com",
});
console.log(result.data);
```

Hosted MCP setup is separate from the CLI and agent skill bootstrap. [MrScraper MCP](https://github.com/mrscraper-com/mrscraper-mcp) exposes `status`, `scrapeHtml`, `scrapeMarkdown`, `getScreenshot`, `scrapeBrand`, `scrapeJson`, and `webSearch`. Native agent plugins are maintained separately for [ChatGPT and Codex](https://github.com/mrscraper-com/mrscraper-chatgpt-plugin) and [Claude](https://github.com/mrscraper-com/mrscraper-claude-plugin).

### Troubleshooting

For missing credentials, run `mrscraper login` or configure `MRSCRAPER_API_KEY`. For slow pages, increase the page timeout up to 330 seconds. Brand and search have fixed 120-second transport deadlines. Use `--help` on a command to inspect its accepted options. Save large output with shell redirection.

## Development and testing

### Automated checks

The automated suite checks service behavior without production API calls.

```bash
npm install
npm test
node bin/mrscraper.js --help
```

### Manual checks

The following commands call the live API using your credentials and consume quota.

```bash
mrscraper status
mrscraper scrape-html https://example.com
mrscraper web-search "site:example.com documentation"
```

## License

MIT. See [LICENSE](./LICENSE).
