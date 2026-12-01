---
name: mrscraper-scrape-html
description: Retrieve the raw HTML of a known URL with the MrScraper CLI's scrape-html command. Use when a parser, archive, or audit needs page markup; supports browser rendering, geography, selectors, caching, retries, token caps, session cookies, and an optional screenshot.
---

# Scrape HTML with MrScraper

`mrscraper scrape-html <url>` returns the page's raw HTML. It sends
`GET https://api.mrscraper.com` with `html=true`, `markdown=false`, and
`saveResult=true` added automatically, so there is no option for them; results
are always saved to the dashboard Result tab. `--screenshot` adds a screenshot
and also sends `browserRendering=true`, because a screenshot needs a rendered
page. See [mrscraper](../mrscraper/SKILL.md) for installation,
authentication, and account status. Use
[mrscraper-web-search](../mrscraper-web-search/SKILL.md) when no URL is known.

Use content the user is authorized to access. Browser rendering loads pages;
it does not click controls, submit forms, or sign in. For a page behind a
login, `--cookies` can send the user's existing session cookies.

## Retrieve and Save HTML

```bash
mkdir -p ./.mrscraper
mrscraper scrape-html "https://example.com" > ./.mrscraper/page.json
jq -r '.data' ./.mrscraper/page.json > ./.mrscraper/page.html
mrscraper scrape-html "https://example.com" \
  --browser-rendering --wait-for-selector '.products' --geo-code gb \
  --max-retries 1 --timeout 120 --token-cap 20 > ./.mrscraper/products.json
```

The CLI prints a JSON envelope. `data` is the HTML string. With
`--screenshot`, the API returns JSON instead: the HTML is in `data.html` and a
base64 image is in `data.screenshot`. The API reference documents PNG, but a
JPEG has also been returned, so check the first bytes before naming the file.

```bash
mrscraper scrape-html "https://example.com" --screenshot \
  > ./.mrscraper/page-with-screenshot.json
jq -r '.data.screenshot' ./.mrscraper/page-with-screenshot.json \
  | base64 --decode > ./.mrscraper/page-screenshot
file ./.mrscraper/page-screenshot
```

`--screenshot` is a flag and takes no value. To choose the full page, the
first viewport, or a custom viewport, use
[mrscraper-get-screenshot](../mrscraper-get-screenshot/SKILL.md).

## Options

| Option | Request field | Default | Description |
| --- | --- | --- | --- |
| `<url>` | `url` | Required | Absolute HTTP or HTTPS URL of the page to process. |
| `--browser-rendering` / `--no-browser-rendering` | `browserRendering` | Omitted | Whether to load the page in a browser: true enables it, false disables it unless required. Omit to try without a browser first and switch automatically if blocked. waitForSelector forces true. |
| `--timeout SECONDS` | `timeout` | `300` | Maximum seconds to wait for the page to fully load before the request times out. Increase for slow or complex pages. |
| `--warm-start` | `warmStart` | `false` | Warm up session before going directly to the target URL. |
| `--block-resources` | `blockResources` | `false` | Block images, fonts, and stylesheets from loading. Speeds up scraping and reduces bandwidth usage. |
| `--wait-for-selector SELECTOR` | `waitForSelector` | Omitted | Pause until a specific CSS selector or text appears on the page. Useful for content that loads asynchronously after the initial page load. Requires a rendered page. Setting this parameter automatically forces browserRendering to true. |
| `--geo-code CODE` | `geoCode` | Omitted | Two-letter country code to load the page from, sent in lowercase. |
| `--max-age MILLISECONDS` | `maxAge` | `0` | Return a cached result of the same request when it is newer than the selected age. Set to 0 to always fetch fresh results. A cached result costs the same tokens as the original scrape. |
| `--max-retries N` | `maxRetries` | Omitted | Maximum number of retries, as a non-negative integer. Omit this parameter for no limit. |
| `--screenshot` | `screenshot` | `false` | Capture a screenshot too (forces browser rendering). Set to true to include a screenshot, or false (default) for none. |
| `--token-cap N` | `tokenCap` | Omitted | Maximum total tokens the scrape and its retries can use. Automatic retries are bounded by this cap, so the total tokens for a single run stay at or below the value you set. Omit for no limit. |
| `--cookies COOKIES` | `cookies` | Omitted | Cookies to send to the target site, as name=value pairs separated by semicolons (URL-encoded), for pages behind a login session. The gateway sends them as the Cookie header and never forwards the parameter itself. A standard Cookie request header works too; this parameter wins when both are sent. Requests with cookies skip the result cache. |
| `--token KEY` | `x-api-token` header | Configured credential | API key used to authenticate the request. |

`--timeout` accepts 1 to 330 seconds, and the HTTP request allows 30 more
seconds. `--wait-for-selector` accepts up to 500 characters, `--max-age` up to
604800000 (7 days), and `--token-cap` an integer of at least 1. When
`--geo-code` is omitted, the API loads the page from the United States.

`--wait-for-selector` and `--screenshot` each need a rendered page, so either
one sends `browserRendering=true`, even with `--no-browser-rendering`.

Pass cookies as `name=value` pairs separated by semicolons, such as
`--cookies 'cookie_name=value'`. The CLI trims the value, URL-encodes it, and
sends it as the last query field. Cookie values are credentials: prefer an
environment variable the user sets, such as `--cookies "$SITE_COOKIES"`, and
never print them or save them in project files.

## Inspect and Continue

Check the exit status, `status_code`, and the target page's
`headers["x-status-code"]` before using the HTML. Tokens used appear in
`headers.token_usage`. Progress and diagnostics use stderr; stdout stays JSON.

If content is missing, adjust rendering, a selector, warm start, or geography
based on the evidence. Do not repeat an identical failing request. Parse the
saved HTML locally, and use
[mrscraper-scrape-json](../mrscraper-scrape-json/SKILL.md) when AI
extraction is simpler than writing a parser.

The command follows the [Scrape HTML reference](https://docs.mrscraper.com/docs/api/scraper-api/scrape-html).
