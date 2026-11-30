---
name: mrscraper-web-search
description: Discover public URLs with the MrScraper CLI's web-search command. Use when a task begins with a query, topic, product, company, or question rather than a known URL; retrieve the relevant results with the focused scraping skills.
---

# Search the Web with MrScraper

`mrscraper web-search <query>` returns ranked results with titles, URLs,
descriptions, and sources. It sends `GET https://api.mrscraper.com` with
`action=websearch` added automatically. See [mrscraper](../mrscraper/SKILL.md)
for installation, authentication, and account status.

## Search and Save Results

Include the important entity, attribute, location, or date in the query, and
quote it to preserve spaces:

```bash
mkdir -p ./.mrscraper
mrscraper web-search "e-menessaptieka.lv linkedin" > ./.mrscraper/search.json
mrscraper web-search "running shoes" \
  --country id --num-results 20 > ./.mrscraper/running-shoes-id.json
jq -r '.data.data[] | "\(.rank). \(.title) \(.url)"' ./.mrscraper/search.json
```

The CLI prints a JSON envelope. Results are in `data.data`, each with `rank`,
`title`, `url`, `description`, and `source`; `data.tokenUsage` reports the
tokens used. Fewer results than requested may be returned.

## Options

| Option | Request field | Default | Description |
| --- | --- | --- | --- |
| `<query>` | `query` | Required | Search query text, trimmed before sending, containing 1 to 1000 characters. |
| `--country CODE` | `country` | Omitted | Two-letter country code to search from, sent in lowercase. |
| `--num-results N` | `numResults` | `10` | Number of search results to request, as an integer from 10 to 100. Fewer results may be returned. |
| `--token KEY` | `x-api-token` header | Configured credential | API key used to authenticate the request. |

When `--country` is omitted, the API searches from the United States. The HTTP
request waits up to 120 seconds. The command accepts only these options: it
does not parse search URLs and has no region, language, page, format,
rendering, or timeout option.

## Continue with Relevant URLs

Select the URLs relevant to the user's goal, then retrieve them:

- Use [mrscraper-scrape-markdown](../mrscraper-scrape-markdown/SKILL.md) to read page text.
- Use [mrscraper-scrape-html](../mrscraper-scrape-html/SKILL.md) when the page structure matters.
- Use [mrscraper-scrape-json](../mrscraper-scrape-json/SKILL.md) for named fields.

If the user only asked for URLs, finish with the search results. For weak
results, refine the query or country based on the response, and increase
`--num-results` only when broader coverage is useful.

The command follows the [Web Search reference](https://docs.mrscraper.com/docs/api/web-search/web-search).
