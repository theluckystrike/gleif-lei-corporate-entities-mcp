# gleif-lei-corporate-entities-mcp

Live global corporate entity records, KYB verification data, ownership trees, and ISIN or BIC mappings from the official GLEIF Legal Entity Identifier (LEI) v1 API over Model Context Protocol (MCP). Compliance teams, FinTech engineers, and procurement analysts can query active entities, verify registration renewal dates, trace parent and subsidiary structures, and map securities or bank codes with zero API keys and zero sign-up.

## Hosted endpoint

Point any Streamable HTTP MCP client directly at the free hosted Cloudflare Worker endpoint.

```text
https://gleif-lei-corporate-entities-mcp.lipmichal.workers.dev/mcp
```

## Available tools

| Tool | Purpose |
| --- | --- |
| `search_entities` | Search global corporate entities by legal name or fulltext with optional ISO country and status filters |
| `get_lei_record` | Fetch a full KYB corporate record for a 20-character LEI including registration status, renewal date, legal and headquarters addresses, and BIC or MIC codes |
| `get_corporate_parents` | Retrieve both the direct consolidating parent and the ultimate consolidating parent for a given LEI |
| `get_corporate_children` | List reported direct subsidiaries consolidating under a parent LEI with pagination |
| `lookup_by_isin_or_bic` | Resolve a 12-character stock or bond ISIN or an 8- or 11-character bank SWIFT/BIC code to its official GLEIF LEI record |

## Client configuration

Add the remote URL to Claude Desktop, Cursor, or VS Code MCP settings.

```json
{
  "mcpServers": {
    "gleif-lei-corporate-entities": {
      "url": "https://gleif-lei-corporate-entities-mcp.lipmichal.workers.dev/mcp"
    }
  }
}
```

## Run locally over stdio

You can also run the server locally with Node 20 or newer over stdio.

```bash
npm install
npm run build
npm start
```

## Compliance and reliability

Every request to `api.gleif.org` sends a clear `User-Agent` header (`McpStamp-GLEIF/1.0 (support@zovo.one)`). Cloudflare Workers edge caching applies only to HTTP 2xx responses so upstream errors don't get cached. All five tools declare read-only, non-destructive, idempotent, open-world annotations, and the Worker negotiates protocol version `2026-07-28` cleanly to `2025-11-25`.

## More MCP Servers and Readiness Check

This server is part of the public MCP directory maintained by MCPStamp and Zovo.

- [Free live-data MCP directory](https://mcpstamp.com/free-servers/) with hosted keyless endpoints and client setup guides.
- [Free MCP readiness checker](https://mcpstamp.com/check/) to score any MCP server for Claude, ChatGPT, and registry submission.
- [MCP Readiness Audit ($490)](https://mcpstamp.com/services/#audit) for teams shipping a production server who want a hands-on security, schema, and store review.
- [Zovo Pro MCP Bundle ($39 one-time)](https://mcp.zovo.one/buy/bundle?src=gh.gleif-lei-corporate-entities-mcp) with hosted commercial servers and priority endpoints.
