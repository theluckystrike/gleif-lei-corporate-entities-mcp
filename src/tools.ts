// Tool registry shared by the stdio and Cloudflare Worker entries.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import {
  getCorporateChildren,
  getCorporateParents,
  getLeiRecord,
  InputError,
  lookupByIsinOrBic,
  REPO,
  searchEntities,
} from './core.js';
import type { FetchText } from './types.js';

export const VERSION = '1.0.0';

export const META = {
  alias: 'gleif-lei-corporate-entities',
  metaDescription:
    'Live GLEIF Legal Entity Identifier (LEI) MCP server for KYB verification, global corporate entity search, parent-child ownership trees, and ISIN/BIC lookups. Free keyless hosted endpoint.',
  intro:
    'Live global corporate registry, KYB verification, parent-child ownership hierarchies, and ISIN/BIC identifier lookups read directly from the official GLEIF Legal Entity Identifier (LEI) API v1.',
};

export const TOOL_INFO = [
  {
    name: 'search_entities',
    blurb: 'Search global corporate entities in the GLEIF LEI registry by legal name or fulltext with optional ISO country and status filters.',
  },
  {
    name: 'get_lei_record',
    blurb: 'Fetch a full KYB corporate record for a 20-character LEI including registration status, renewal date, legal and HQ addresses, and BIC/MIC codes.',
  },
  {
    name: 'get_corporate_parents',
    blurb: 'Retrieve the direct and ultimate consolidating parent entities for a given LEI to map corporate ownership hierarchies.',
  },
  {
    name: 'get_corporate_children',
    blurb: 'List reported direct subsidiary entities for a parent LEI with pagination support.',
  },
  {
    name: 'lookup_by_isin_or_bic',
    blurb: 'Resolve a stock or bond ISIN code or a bank SWIFT/BIC code to its mapped GLEIF Legal Entity Identifier record.',
  },
];

const RO = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true } as const;

function ok(data: Record<string, unknown> & { summary: string }) {
  return {
    content: [{ type: 'text' as const, text: `${data.summary}\n\n${JSON.stringify(data, null, 2)}` }],
    structuredContent: data,
  };
}

function fail(e: unknown) {
  const msg = e instanceof Error ? e.message : String(e);
  return {
    isError: true,
    content: [{ type: 'text' as const, text: `${e instanceof InputError ? 'Error' : 'Upstream GLEIF API error'}: ${msg}` }],
  };
}

const wrap = <A>(fn: (a: A) => Promise<Record<string, unknown> & { summary: string }>) => async (a: A) => {
  try {
    return ok(await fn(a));
  } catch (e) {
    return fail(e);
  }
};

export function createServer(fetchText: FetchText): McpServer {
  const server = new McpServer({ name: REPO, version: VERSION });

  server.registerTool(
    'search_entities',
    {
      title: 'Search GLEIF corporate entities',
      description:
        'Search the global GLEIF Legal Entity Identifier (LEI) registry by company legal name or fulltext query with optional ISO2 country code and entity status filters. Returns LEI, legal name, jurisdiction, entity and registration status, headquarters address, and BIC codes.',
      inputSchema: {
        query: z.string().min(2).describe('Company legal name or search text (e.g. "Apple Inc", "JPMorgan Chase", "Siemens").'),
        country: z
          .string()
          .optional()
          .describe('Optional 2-letter ISO 3166-1 alpha-2 country code filter for legal address (e.g. "US", "DE", "GB", "JP").'),
        match_mode: z
          .enum(['legal_name', 'fulltext'])
          .optional()
          .describe('Search mode: "legal_name" (default, searches entity.legalName with automatic fulltext fallback) or "fulltext".'),
        status: z
          .enum(['ACTIVE', 'INACTIVE'])
          .optional()
          .describe('Optional entity status filter: "ACTIVE" or "INACTIVE".'),
        page: z.number().int().min(1).max(100).optional().describe('Page number (1 to 100). Default 1.'),
        limit: z.number().int().min(1).max(50).optional().describe('Number of entities per page (1 to 50). Default 10.'),
      },
      annotations: { title: 'Search GLEIF corporate entities', ...RO },
    },
    wrap((a: any) => searchEntities(fetchText, a))
  );

  server.registerTool(
    'get_lei_record',
    {
      title: 'Get full GLEIF LEI KYB record',
      description:
        'Retrieve the complete KYB corporate record for a 20-character ISO 17442 Legal Entity Identifier (LEI), including legal name, entity status, registration status, next renewal date, managing LOU, legal and headquarters addresses, legal form, and mapped BIC/MIC codes.',
      inputSchema: {
        lei: z.string().describe('20-character alphanumeric LEI code (e.g. "HWUPKR0MPOU8FGXBT394" for Apple Inc.).'),
      },
      annotations: { title: 'Get full GLEIF LEI KYB record', ...RO },
    },
    wrap((a: any) => getLeiRecord(fetchText, a))
  );

  server.registerTool(
    'get_corporate_parents',
    {
      title: 'Get corporate direct and ultimate parents',
      description:
        'Fetch both the direct consolidating parent and the ultimate consolidating parent for a given 20-character LEI to support KYB, sanctions screening, and ownership risk analysis.',
      inputSchema: {
        lei: z.string().describe('20-character LEI of the subsidiary or entity (e.g. "2549008YU9EOMHFUA249").'),
      },
      annotations: { title: 'Get corporate direct and ultimate parents', ...RO },
    },
    wrap((a: any) => getCorporateParents(fetchText, a))
  );

  server.registerTool(
    'get_corporate_children',
    {
      title: 'List corporate direct subsidiaries',
      description:
        'List reported direct child entities (subsidiaries) consolidating under a parent 20-character LEI, with pagination metadata.',
      inputSchema: {
        lei: z.string().describe('20-character LEI of the parent company (e.g. "HWUPKR0MPOU8FGXBT394").'),
        page: z.number().int().min(1).max(100).optional().describe('Page number (1 to 100). Default 1.'),
        limit: z.number().int().min(1).max(50).optional().describe('Subsidiaries per page (1 to 50). Default 20.'),
      },
      annotations: { title: 'List corporate direct subsidiaries', ...RO },
    },
    wrap((a: any) => getCorporateChildren(fetchText, a))
  );

  server.registerTool(
    'lookup_by_isin_or_bic',
    {
      title: 'Lookup LEI by ISIN or BIC code',
      description:
        'Map a 12-character stock or bond ISIN (ISO 6166) or an 8- or 11-character bank SWIFT/BIC code (ISO 9362) to its official GLEIF LEI corporate record.',
      inputSchema: {
        isin: z
          .string()
          .optional()
          .describe('12-character ISIN security identifier (e.g. "US0378331005" for Apple Inc.).'),
        bic: z
          .string()
          .optional()
          .describe('8- or 11-character SWIFT/BIC code (e.g. "CHASUS33XXX" for JPMorgan Chase Bank).'),
        limit: z.number().int().min(1).max(25).optional().describe('Maximum matching LEI records to return (1 to 25). Default 10.'),
      },
      annotations: { title: 'Lookup LEI by ISIN or BIC code', ...RO },
    },
    wrap((a: any) => lookupByIsinOrBic(fetchText, a))
  );

  return server;
}
