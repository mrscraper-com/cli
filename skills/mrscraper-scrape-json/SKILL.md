---
name: mrscraper-scrape-json
description: Extract structured JSON from a known public URL with the MrScraper CLI's scrape-json command and a natural-language prompt, optionally shaped by a JSON schema. Use for product, article, listing, or profile fields from one page without writing selectors.
---

# Scrape JSON with MrScraper

`mrscraper scrape-json <url> --prompt TEXT` extracts structured data from one
page with MrScraper's `general` AI agent. It sends `agent=general` and
`saveResult=true` automatically, so results are always saved to the dashboard
Result tab. See [mrscraper](../mrscraper/SKILL.md) for installation,
authentication, and account status.

Write the prompt as the data shape you want back, such as fields like title,
price, and rating. The prompt only parses the scraped content; it cannot
instruct the scraper flow itself, so it cannot click, scroll, navigate, or
wait. Control page loading with options such as `--browser-rendering` and
`--wait-for-selector`. Use public content the user is authorized to access.

## Extract and Save JSON

```bash
mkdir -p ./.mrscraper
mrscraper scrape-json "https://books.toscrape.com/" \
  --prompt 'The first 5 books, each with title and price' \
  --no-html > ./.mrscraper/books.json
jq '.data.data' ./.mrscraper/books.json
```

To fix the exact output shape, follow the description with `Json Schema:` and
a JSON schema:

```bash
mrscraper scrape-json "https://books.toscrape.com/" --no-html --token-cap 20 \
  --prompt 'The first 2 books. Json Schema: {"type":"array","items":{"type":"object","properties":{"title":{"type":"string"},"price":{"type":"string"}},"required":["title","price"]}}' \
  > ./.mrscraper/books-schema.json
```

The request is a GET with every field in the query string. When the encoded
URL would exceed 8,000 characters, the CLI switches to POST with `url`,
`prompt`, and `agent` in a JSON body and the other options in the query.

The CLI prints a JSON envelope. Extracted fields are in `data.data`; the run
also reports `data.success`, `data.token_usage`, `data.status`, and
`data.error`. The page HTML is in `data.html` unless `--no-html` is passed.

## Options

| Option | Request field | Default | Description |
| --- | --- | --- | --- |
| `<url>` | `url` | Required | Absolute HTTP or HTTPS URL of the page to process. |
| `--prompt TEXT` | `prompt` | `Extract all data as complete as possible.` | Describe the data shape you want back (e.g. fields like title, price, rating). This prompt only parses the scraped content. It cannot instruct the scraper flow itself. |
| `--html` / `--no-html` | `html` | `true` | Whether to include the page HTML in the response. |
| `--browser-rendering` / `--no-browser-rendering` | `browserRendering` | Omitted | Whether to load the page in a browser: true enables it, false disables it unless required. Omit to try without a browser first and switch automatically if blocked. waitForSelector forces true. |
| `--timeout SECONDS` | `timeout` | `300` | Maximum seconds to wait for the page to fully load before the request times out. Increase for slow or complex pages. |
| `--warm-start` | `warmStart` | `false` | Warm up session before going directly to the target URL. |
| `--block-resources` | `blockResources` | `false` | Block images, fonts, and stylesheets from loading. Speeds up scraping and reduces bandwidth usage. |
| `--wait-for-selector SELECTOR` | `waitForSelector` | Omitted | Pause until a specific CSS selector or text appears on the page. Useful for content that loads asynchronously after the initial page load. Requires a rendered page. Setting this parameter automatically forces browserRendering to true. |
| `--geo-code CODE` | `geoCode` | Omitted | Two-letter country code to load the page from, sent in lowercase. |
| `--max-age MILLISECONDS` | `maxAge` | `0` | Return a cached result of the same request when it is newer than the selected age. Set to 0 to always fetch fresh results. A cached result costs the same tokens as the original scrape. |
| `--max-retries N` | `maxRetries` | Omitted | Maximum number of retries, as a non-negative integer. Omit this parameter for no limit. |
| `--screenshot` | `screenshot` | `false` | Whether to include a base64 screenshot in the response. |
| `--token-cap N` | `tokenCap` | Omitted | Maximum total tokens the scrape and its retries can use. Automatic retries are bounded by this cap, so the total tokens for a single run stay at or below the value you set. Omit for no limit. |
| `--token KEY` | `x-api-token` header | Configured credential | API key used to authenticate the request. |

`--timeout` accepts 1 to 330 seconds, and the HTTP request allows 30 more
seconds. `--wait-for-selector` accepts up to 500 characters, `--max-age` up to
604800000 (7 days), and `--token-cap` an integer of at least 1. When
`--geo-code` is omitted, the API loads the page from the United States.

`--wait-for-selector` needs a rendered page, so it sends
`browserRendering=true`, even with `--no-browser-rendering`. Unlike Scrape
HTML, `--screenshot` here does not change `browserRendering`. This command does
not accept cookies.

## Inspect and Continue

Check the exit status and `data.success` before using the result. A failed
run returns `success: false` and is not billed. If fields are missing, describe
the wanted shape more precisely, add a schema, or enable browser rendering for
pages that load content dynamically. Do not repeat an identical failing
request. For many pages with one layout, test the prompt on a few
representatives before running the rest.

The command follows the [Scrape JSON reference](https://docs.mrscraper.com/docs/api/scraper-api/scrape-json).
