---
name: mrscraper-scrape-markdown
description: Convert a known URL into clean Markdown with the MrScraper CLI's scrape-markdown command. Use for reading, summarizing, quoting, or feeding page text to an LLM or RAG pipeline; supports browser rendering, geography, selectors, caching, retries, token caps, and session cookies.
---

# Scrape Markdown with MrScraper

`mrscraper scrape-markdown <url>` returns the page as clean Markdown, without
navigation, scripts, or ads. It sends `GET https://api.mrscraper.com` with
`markdown=true`, `html=false`, `screenshot=false`, and `saveResult=true` added
automatically, so there is no option for them; results are always saved to the
dashboard Result tab.
See [mrscraper](../mrscraper/SKILL.md) for installation, authentication, and
account status. Use [mrscraper-web-search](../mrscraper-web-search/SKILL.md)
when no URL is known.

Use content the user is authorized to access. Browser rendering loads pages;
it does not click controls, submit forms, or sign in. For a page behind a
login, `--cookies` can send the user's existing session cookies.

## Retrieve and Save Markdown

```bash
mkdir -p ./.mrscraper
mrscraper scrape-markdown "https://example.com" > ./.mrscraper/page.json
jq -r '.data' ./.mrscraper/page.json > ./.mrscraper/page.md
mrscraper scrape-markdown "https://example.com/docs" \
  --browser-rendering --wait-for-selector 'main' --max-age 86400000 \
  --token-cap 20 > ./.mrscraper/docs.json
```

The CLI prints a JSON envelope. `data` is the Markdown string, typically much
smaller than the page HTML. Use
[mrscraper-scrape-html](../mrscraper-scrape-html/SKILL.md) when the page
structure matters.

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
| `--token-cap N` | `tokenCap` | Omitted | Maximum total tokens the scrape and its retries can use. Automatic retries are bounded by this cap, so the total tokens for a single run stay at or below the value you set. Omit for no limit. |
| `--cookies COOKIES` | `cookies` | Omitted | Cookies to send to the target site, as name=value pairs separated by semicolons (URL-encoded), for pages behind a login session. The gateway sends them as the Cookie header and never forwards the parameter itself. A standard Cookie request header works too; this parameter wins when both are sent. Requests with cookies skip the result cache. |
| `--token KEY` | `x-api-token` header | Configured credential | API key used to authenticate the request. |

`--timeout` accepts 1 to 330 seconds, and the HTTP request allows 30 more
seconds. `--wait-for-selector` accepts up to 500 characters, `--max-age` up to
604800000 (7 days), and `--token-cap` an integer of at least 1. When
`--geo-code` is omitted, the API loads the page from the United States.

`--wait-for-selector` needs a rendered page, so it sends
`browserRendering=true`, even with `--no-browser-rendering`.

Pass cookies as `name=value` pairs separated by semicolons, such as
`--cookies 'cookie_name=value'`. The CLI trims the value, URL-encodes it, and
sends it as the last query field. Cookie values are credentials: prefer an
environment variable the user sets, such as `--cookies "$SITE_COOKIES"`, and
never print them or save them in project files.

## Inspect and Continue

Check the exit status, `status_code`, and the target page's
`headers["x-status-code"]` before using the text. Tokens used appear in
`headers.token_usage`. Progress and diagnostics use stderr; stdout stays JSON.

Then confirm the response is Markdown: `headers["content-type"]` starts with
`text/markdown`, and there is no `headers["mrscraper-not-applied"]`. The API
can occasionally return the page HTML instead, with
`mrscraper-not-applied: markdown`, HTTP 200, and exit status 0. If either
check fails, retry the same command once. If the retry is still not Markdown,
report that instead of treating the HTML as Markdown.

```bash
jq -e '(.headers["content-type"] // "" | startswith("text/markdown"))
  and .headers["mrscraper-not-applied"] == null' ./.mrscraper/page.json
```

If the Markdown is incomplete, try `--browser-rendering`, a selector, warm
start, or another country based on the evidence. Apart from the one format
retry above, do not repeat an identical failing request. Preserve successful
responses for later questions, and use
[mrscraper-scrape-json](../mrscraper-scrape-json/SKILL.md) when named fields
are needed.

The command follows the [Scrape Markdown reference](https://docs.mrscraper.com/docs/api/scraper-api/scrape-markdown).
