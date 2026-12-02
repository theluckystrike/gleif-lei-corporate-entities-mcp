import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  searchEntities,
  getLeiRecord,
  getCorporateParents,
  getCorporateChildren,
  lookupByIsinOrBic,
  InputError,
  REPO,
} from '../src/core.js';
import worker, { normalizeProtocolVersion } from '../src/worker.js';
import { LATEST_PROTOCOL_VERSION } from '@modelcontextprotocol/sdk/types.js';
import type { FetchText } from '../src/types.js';

const APPLE_RECORD = {
  id: 'HWUPKR0MPOU8FGXBT394',
  type: 'lei-records',
  attributes: {
    lei: 'HWUPKR0MPOU8FGXBT394',
    entity: {
      legalName: { name: 'Apple Inc.', language: 'en' },
      otherNames: [{ name: 'Apple Computer, Inc.', type: 'PREVIOUS_LEGAL_NAME' }],
      legalAddress: {
        addressLines: ['C/O C T Corporation System', '330 N. Brand Blvd'],
        city: 'Glendale',
        region: 'US-CA',
        country: 'US',
        postalCode: '91203',
      },
      headquartersAddress: {
        addressLines: ['One Apple Park Way'],
        city: 'Cupertino',
        region: 'US-CA',
        country: 'US',
        postalCode: '95014',
      },
      registeredAt: { id: 'RA000598', other: null },
      registeredAs: '806592',
      jurisdiction: 'US-CA',
      category: 'GENERAL',
      subCategory: null,
      legalForm: { id: 'H1UM', other: null },
      status: 'ACTIVE',
      creationDate: '1977-01-03T00:00:00Z',
    },
    registration: {
      initialRegistrationDate: '2012-06-06T15:53:00Z',
      lastUpdateDate: '2026-03-03T16:34:33Z',
      status: 'ISSUED',
      nextRenewalDate: '2027-03-08T17:27:20Z',
      managingLou: '5493001KJTIIGC8Y1R12',
      corroborationLevel: 'FULLY_CORROBORATED',
      validatedAt: { id: 'RA000598', other: null },
      validatedAs: '806592',
    },
    bic: ['APLEUS66XXX'],
    mic: ['XNAS'],
    ocid: null,
    conformityFlag: 'CONFORMING',
  },
};

const CHILD_RECORD = {
  id: '2549008YU9EOMHFUA249',
  type: 'lei-records',
  attributes: {
    lei: '2549008YU9EOMHFUA249',
    entity: {
      legalName: { name: 'APPLE OPERATIONS INDIA PRIVATE LIMITED', language: 'en' },
      legalAddress: { addressLines: ['Bengaluru'], city: 'Bengaluru', region: 'IN-KA', country: 'IN', postalCode: '560001' },
      headquartersAddress: { addressLines: ['Bengaluru'], city: 'Bengaluru', region: 'IN-KA', country: 'IN', postalCode: '560001' },
      jurisdiction: 'IN',
      category: 'GENERAL',
      status: 'ACTIVE',
    },
    registration: {
      status: 'ISSUED',
      nextRenewalDate: '2027-01-15T00:00:00Z',
    },
    bic: [],
    mic: [],
  },
};

const JPM_RECORD = {
  id: '7H6GLXDRUGQFU57RNE97',
  type: 'lei-records',
  attributes: {
    lei: '7H6GLXDRUGQFU57RNE97',
    entity: {
      legalName: { name: 'JPMorgan Chase Bank, National Association', language: 'en' },
      jurisdiction: 'US',
      status: 'ACTIVE',
      category: 'GENERAL',
      headquartersAddress: { addressLines: ['383 Madison Avenue'], city: 'New York', region: 'US-NY', country: 'US', postalCode: '10179' },
      legalAddress: { addressLines: ['1111 Polaris Parkway'], city: 'Columbus', region: 'US-OH', country: 'US', postalCode: '43240' },
    },
    registration: { status: 'ISSUED', nextRenewalDate: '2027-02-01T00:00:00Z' },
    bic: ['CHASUS33XXX'],
    mic: [],
  },
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe('GLEIF core tools', () => {
  it('searchEntities queries legalName and country filter and normalizes records', async () => {
    const calledUrls: string[] = [];
    const mockFetch: FetchText = async (url) => {
      calledUrls.push(url);
      return JSON.stringify({
        meta: { pagination: { currentPage: 1, perPage: 5, total: 1, lastPage: 1 } },
        data: [APPLE_RECORD],
      });
    };

    const res = await searchEntities(mockFetch, { query: 'Apple Inc', country: 'us', limit: 5 });
    expect(calledUrls[0]).toContain('filter%5Bentity.legalName%5D=Apple+Inc');
    expect(calledUrls[0]).toContain('filter%5Bentity.legalAddress.country%5D=US');
    expect(res.matchModeUsed).toBe('legal_name');
    expect(res.entities).toHaveLength(1);
    expect(res.entities[0].lei).toBe('HWUPKR0MPOU8FGXBT394');
    expect(res.entities[0].legalName).toBe('Apple Inc.');
    expect(res.entities[0].headquarters?.city).toBe('Cupertino');
  });

  it('searchEntities falls back to fulltext when legalName returns zero matches', async () => {
    const calledUrls: string[] = [];
    const mockFetch: FetchText = async (url) => {
      calledUrls.push(url);
      if (url.includes('entity.legalName')) {
        return JSON.stringify({ meta: { pagination: { total: 0 } }, data: [] });
      }
      return JSON.stringify({ meta: { pagination: { total: 1, currentPage: 1, perPage: 10, lastPage: 1 } }, data: [APPLE_RECORD] });
    };

    const res = await searchEntities(mockFetch, { query: 'Cupertino Apple' });
    expect(calledUrls).toHaveLength(2);
    expect(calledUrls[1]).toContain('filter%5Bfulltext%5D=Cupertino+Apple');
    expect(res.matchModeUsed).toBe('fulltext_fallback');
    expect(res.entities).toHaveLength(1);
  });

  it('searchEntities rejects short queries and invalid country codes', async () => {
    const noop: FetchText = async () => '{}';
    await expect(searchEntities(noop, { query: 'a' })).rejects.toThrow(InputError);
    await expect(searchEntities(noop, { query: 'Apple', country: 'USA' })).rejects.toThrow(InputError);
  });

  it('getLeiRecord returns full KYB corporate record with registration and BIC/MIC', async () => {
    const mockFetch: FetchText = async (url) => {
      expect(url).toBe('https://api.gleif.org/api/v1/lei-records/HWUPKR0MPOU8FGXBT394');
      return JSON.stringify({ data: APPLE_RECORD });
    };

    const res = await getLeiRecord(mockFetch, { lei: 'hwupkr0mpou8fgxbt394' });
    expect(res.record.lei).toBe('HWUPKR0MPOU8FGXBT394');
    expect(res.record.legalName).toBe('Apple Inc.');
    expect(res.record.registration.status).toBe('ISSUED');
    expect(res.record.registration.nextRenewalDate).toBe('2027-03-08T17:27:20Z');
    expect(res.record.bic).toEqual(['APLEUS66XXX']);
    expect(res.record.mic).toEqual(['XNAS']);
    expect(res.record.legalAddress?.city).toBe('Glendale');
  });

  it('getLeiRecord rejects invalid LEI format and handles 404 cleanly', async () => {
    const mock404: FetchText = async () => {
      throw new Error('HTTP 404');
    };
    await expect(getLeiRecord(mock404, { lei: 'SHORT' })).rejects.toThrow(InputError);
    await expect(getLeiRecord(mock404, { lei: '00000000000000000000' })).rejects.toThrow(/No GLEIF LEI record found/);
  });

  it('getCorporateParents returns both direct and ultimate parent for a subsidiary', async () => {
    const mockFetch: FetchText = async (url) => {
      if (url.endsWith('/direct-parent') || url.endsWith('/ultimate-parent')) {
        return JSON.stringify({ data: APPLE_RECORD });
      }
      throw new Error(`Unexpected URL: ${url}`);
    };

    const res = await getCorporateParents(mockFetch, { lei: '2549008YU9EOMHFUA249' });
    expect(res.hasDirectParent).toBe(true);
    expect(res.hasUltimateParent).toBe(true);
    expect(res.directParent?.lei).toBe('HWUPKR0MPOU8FGXBT394');
    expect(res.ultimateParent?.lei).toBe('HWUPKR0MPOU8FGXBT394');
    expect(res.note).toContain('ultimate consolidating parent');
  });

  it('getCorporateParents handles 404 gracefully when entity is an ultimate parent', async () => {
    const mockFetch: FetchText = async () => {
      throw new Error('HTTP 404');
    };

    const res = await getCorporateParents(mockFetch, { lei: 'HWUPKR0MPOU8FGXBT394' });
    expect(res.hasDirectParent).toBe(false);
    expect(res.hasUltimateParent).toBe(false);
    expect(res.directParent).toBeNull();
    expect(res.ultimateParent).toBeNull();
    expect(res.note).toContain('reporting exception');
  });

  it('getCorporateChildren returns paginated subsidiaries and handles 404 empty children', async () => {
    const mockList: FetchText = async (url) => {
      expect(url).toContain('/HWUPKR0MPOU8FGXBT394/direct-children?');
      return JSON.stringify({
        meta: { pagination: { currentPage: 1, perPage: 10, total: 8, lastPage: 1 } },
        data: [CHILD_RECORD],
      });
    };
    const res = await getCorporateChildren(mockList, { lei: 'HWUPKR0MPOU8FGXBT394', page: 1, limit: 10 });
    expect(res.children).toHaveLength(1);
    expect(res.children[0].lei).toBe('2549008YU9EOMHFUA249');
    expect(res.pagination.total).toBe(8);

    const mockEmpty: FetchText = async () => {
      throw new Error('HTTP 404');
    };
    const emptyRes = await getCorporateChildren(mockEmpty, { lei: '2549008YU9EOMHFUA249' });
    expect(emptyRes.children).toEqual([]);
    expect(emptyRes.pagination.total).toBe(0);
  });

  it('lookupByIsinOrBic maps ISIN and BIC codes and validates inputs', async () => {
    const mockFetch: FetchText = async (url) => {
      if (url.includes('filter%5Bisin%5D=US0378331005')) {
        return JSON.stringify({ meta: { pagination: { total: 1 } }, data: [APPLE_RECORD] });
      }
      if (url.includes('filter%5Bbic%5D=CHASUS33XXX')) {
        return JSON.stringify({ meta: { pagination: { total: 1 } }, data: [JPM_RECORD] });
      }
      return JSON.stringify({ meta: { pagination: { total: 0 } }, data: [] });
    };

    const isinRes = await lookupByIsinOrBic(mockFetch, { isin: 'us0378331005' });
    expect(isinRes.total).toBe(1);
    expect(isinRes.entities[0].lei).toBe('HWUPKR0MPOU8FGXBT394');

    const bicRes = await lookupByIsinOrBic(mockFetch, { bic: 'chasus33xxx' });
    expect(bicRes.total).toBe(1);
    expect(bicRes.entities[0].lei).toBe('7H6GLXDRUGQFU57RNE97');

    await expect(lookupByIsinOrBic(mockFetch, {})).rejects.toThrow(InputError);
    await expect(lookupByIsinOrBic(mockFetch, { isin: 'BAD' })).rejects.toThrow(InputError);
    await expect(lookupByIsinOrBic(mockFetch, { bic: '123' })).rejects.toThrow(InputError);
  });
});

describe('Cloudflare Worker & MCP JSON-RPC protocol', () => {
  it('normalizeProtocolVersion clamps future protocol version 2026-07-28 to SDK latest', () => {
    const req = new Request('https://example.workers.dev/mcp', {
      method: 'POST',
      headers: { 'mcp-protocol-version': '2026-07-28' },
    });
    const norm = normalizeProtocolVersion(req);
    expect(norm.headers.get('mcp-protocol-version')).toBe(LATEST_PROTOCOL_VERSION);
  });

  it('GET /health and GET / return valid responses and GET /mcp returns 405', async () => {
    const healthRes = await worker.fetch(new Request('https://example.workers.dev/health'));
    expect(healthRes.status).toBe(200);
    const healthJson = await healthRes.json();
    expect(healthJson).toEqual({ ok: true, name: REPO, version: '1.0.0' });

    const homeRes = await worker.fetch(new Request('https://example.workers.dev/'));
    expect(homeRes.status).toBe(200);
    const html = await homeRes.text();
    expect(html).toContain(REPO);
    expect(html).toContain('search_entities');

    const getMcpRes = await worker.fetch(new Request('https://example.workers.dev/mcp', { method: 'GET' }));
    expect(getMcpRes.status).toBe(405);
  });

  it('POST /mcp initialize handles protocolVersion 2026-07-28 cleanly', async () => {
    const req = new Request('https://example.workers.dev/mcp', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        'Mcp-Protocol-Version': '2026-07-28',
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: {
          protocolVersion: '2026-07-28',
          capabilities: {},
          clientInfo: { name: 'vitest', version: '1.0.0' },
        },
      }),
    });

    const res = await worker.fetch(req);
    expect(res.status).toBe(200);
    const body = (await res.json()) as any;
    expect(body.result.serverInfo.name).toBe(REPO);
    expect(body.result.protocolVersion).toBe(LATEST_PROTOCOL_VERSION);
  });

  it('POST /mcp tools/list exposes all 5 tools with Grade A read-only annotations', async () => {
    const req = new Request('https://example.workers.dev/mcp', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        'Mcp-Protocol-Version': '2026-07-28',
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/list',
        params: {},
      }),
    });

    const res = await worker.fetch(req);
    expect(res.status).toBe(200);
    const body = (await res.json()) as any;
    const tools = body.result.tools as Array<any>;
    expect(tools).toHaveLength(5);
    const names = tools.map((t) => t.name).sort();
    expect(names).toEqual([
      'get_corporate_children',
      'get_corporate_parents',
      'get_lei_record',
      'lookup_by_isin_or_bic',
      'search_entities',
    ]);
    for (const tool of tools) {
      expect(tool.annotations.readOnlyHint).toBe(true);
      expect(tool.annotations.destructiveHint).toBe(false);
      expect(tool.annotations.idempotentHint).toBe(true);
      expect(tool.annotations.openWorldHint).toBe(true);
    }
  });

  it('POST /mcp tools/call executes get_lei_record and caches only 2xx at the edge', async () => {
    let capturedInit: any = null;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init?: RequestInit) => {
        capturedInit = init;
        return new Response(JSON.stringify({ data: APPLE_RECORD }), {
          status: 200,
          headers: { 'content-type': 'application/vnd.api+json' },
        });
      })
    );

    const req = new Request('https://example.workers.dev/mcp', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        'Mcp-Protocol-Version': '2026-07-28',
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 3,
        method: 'tools/call',
        params: {
          name: 'get_lei_record',
          arguments: { lei: 'HWUPKR0MPOU8FGXBT394' },
        },
      }),
    });

    const res = await worker.fetch(req);
    expect(res.status).toBe(200);
    const body = (await res.json()) as any;
    expect(body.result.isError).toBeFalsy();
    expect(body.result.structuredContent.record.legalName).toBe('Apple Inc.');
    expect(capturedInit?.cf?.cacheTtlByStatus?.['300-599']).toBe(0);
    expect(capturedInit?.cf?.cacheTtlByStatus?.['200-299']).toBeGreaterThanOrEqual(30);
  });

  it('POST /mcp tools/call returns isError true for invalid LEI without crashing', async () => {
    const req = new Request('https://example.workers.dev/mcp', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 4,
        method: 'tools/call',
        params: {
          name: 'get_lei_record',
          arguments: { lei: 'NOT-A-VALID-LEI' },
        },
      }),
    });

    const res = await worker.fetch(req);
    expect(res.status).toBe(200);
    const body = (await res.json()) as any;
    expect(body.result.isError).toBe(true);
    expect(body.result.content[0].text).toContain('Invalid LEI');
  });
});
