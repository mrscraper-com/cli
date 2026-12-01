---
name: mrscraper-get-screenshot
description: Capture a PNG screenshot of a known URL with the MrScraper CLI's get-screenshot command, as the full page, the first viewport, or a custom viewport. Use for visual checks, archiving, previews, or debugging what a page shows; the page always renders in a real browser.
---

# Get a Screenshot with MrScraper

`mrscraper get-screenshot <url>` captures a base64 PNG of the full scrollable
page by default. Pass `--screenshot top` for the first viewport, or a
`WIDTHxHEIGHT` viewport with an optional `-ZOOM` percent, such as
`--screenshot 1280x800` or `--screenshot 1920x1080-75`. It sends
`GET https://api.mrscraper.com` with `browserRendering=true`, `html=false`,
`markdown=false`, and `saveResult=true` added automatically, so there is no
rendering or output option to pass; results are always saved to the dashboard
Result tab. See [mrscraper](../mrscraper/SKILL.md) for installation,
authentication, and account status.

Use content the user is authorized to access. The browser loads the page; it
does not click controls, submit forms, or sign in. For a page behind a login,
`--cookies` can send the user's existing session cookies.

## Capture and Save a Screenshot

```bash
mkdir -p ./.mrscraper
mrscraper get-screenshot "https://example.com" > ./.mrscraper/screenshot.json
jq -r '.data.screenshot' ./.mrscraper/screenshot.json \
  | base64 --decode > ./.mrscraper/page.png
mrscraper get-screenshot "https://example.com" --screenshot top \
  --token-cap 20 > ./.mrscraper/top.json
mrscraper get-screenshot "https://example.com" --screenshot 1280x800 \
  --wait-for-selector '#results' --geo-code de --timeout 120 \
  > ./.mrscraper/results.json
```

The CLI prints a JSON envelope. The base64 PNG is in `data.screenshot`, and
the API still includes the page HTML in `data.html` even though `html=false`
is sent. Decode the screenshot before viewing it, and
avoid printing the base64 text into a conversation.

To get the page HTML together with a screenshot, use
[mrscraper-scrape-html](../mrscraper-scrape-html/SKILL.md) with
`--screenshot`.

## Options

| Option | Request field | Default | Description |
| --- | --- | --- | --- |
| `<url>` | `url` | Required | Absolute HTTP or HTTPS URL of the page to process. |
| `--screenshot AREA` | `screenshot` | `full` | full (default) captures the entire scroll height, top captures the first viewport, or a custom size WIDTHxHEIGHT with optional -ZOOM, e.g. 1280x800 or 1920x1080-75. Width/height 100 to 3840, zoom 25 to 300. |
| `--timeout SECONDS` | `timeout` | `300` | Maximum seconds to wait for the page to fully load before the request times out. Increase for slow or complex pages. |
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

Pass cookies as `name=value` pairs separated by semicolons, such as
`--cookies 'cookie_name=value'`. The CLI trims the value, URL-encodes it, and
sends it as the last query field. Cookie values are credentials: prefer an
environment variable the user sets, such as `--cookies "$SITE_COOKIES"`, and
never print them or save them in project files.

## Inspect and Continue

Check the exit status, `status_code`, and that `data.screenshot` is present
before decoding. Tokens used appear in `headers.token_usage`. If dynamic
content is missing from the image, wait for a selector that marks it as
loaded, or increase the timeout. Report the saved image path rather than the
encoded data.

The command follows the [Get Screenshot reference](https://docs.mrscraper.com/docs/api/scraper-api/get-screenshot).
