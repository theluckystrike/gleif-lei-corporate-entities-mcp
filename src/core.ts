// Core GLEIF LEI API v1 logic shared by the Cloudflare Worker and local stdio transport.
import type { FetchText } from './types.js';

export const REPO = 'gleif-lei-corporate-entities-mcp';
export const GLEIF_API_BASE = 'https://api.gleif.org/api/v1';
export const FREE_SERVERS_URL = 'https://mcpstamp.com/free-servers/';
export const CHECK_URL = 'https://mcpstamp.com/check/';
export const SERVICES_URL = 'https://mcpstamp.com/services/#audit';
export const BUNDLE_URL = `https://mcp.zovo.one/buy/bundle?src=gh.${REPO}`;

export class InputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InputError';
  }
}

interface GleifAddress {
  language?: string | null;
  addressLines?: string[] | null;
  city?: string | null;
  region?: string | null;
  country?: string | null;
  postalCode?: string | null;
}

interface GleifRecordAttributes {
  lei?: string;
  entity?: {
    legalName?: { name?: string; language?: string | null };
    otherNames?: Array<{ name?: string; type?: string }>;
    legalAddress?: GleifAddress;
    headquartersAddress?: GleifAddress;
    registeredAt?: { id?: string | null; other?: string | null };
    registeredAs?: string | null;
    jurisdiction?: string | null;
    category?: string | null;
    subCategory?: string | null;
    legalForm?: { id?: string | null; other?: string | null };
    status?: string | null;
    creationDate?: string | null;
  };
  registration?: {
    initialRegistrationDate?: string | null;
    lastUpdateDate?: string | null;
    status?: string | null;
    nextRenewalDate?: string | null;
    managingLou?: string | null;
    corroborationLevel?: string | null;
    validatedAt?: { id?: string | null; other?: string | null };
    validatedAs?: string | null;
  };
  bic?: string[] | null;
  mic?: string[] | null;
  ocid?: string | null;
  conformityFlag?: string | null;
}

interface GleifRecordItem {
  id: string;
  type?: string;
  attributes?: GleifRecordAttributes;
}

interface GleifPagination {
  currentPage?: number;
  perPage?: number;
  from?: number;
  to?: number;
  total?: number;
  lastPage?: number;
}

interface GleifListResponse {
  meta?: { pagination?: GleifPagination };
  data?: GleifRecordItem[];
}

interface GleifSingleResponse {
  data?: GleifRecordItem;
}

function formatAddress(addr?: GleifAddress | null) {
  if (!addr) return null;
  const lines = (addr.addressLines ?? []).filter(Boolean);
  const parts = [
    ...lines,
    [addr.city, addr.region, addr.postalCode].filter(Boolean).join(', '),
    addr.country,
  ].filter(Boolean);
  return {
    lines,
    city: addr.city ?? null,
    region: addr.region ?? null,
    country: addr.country ?? null,
    postalCode: addr.postalCode ?? null,
    formatted: parts.join(', ') || null,
  };
}

function summarizeRecord(item: GleifRecordItem) {
  const attr = item.attributes ?? {};
  const ent = attr.entity ?? {};
  const reg = attr.registration ?? {};
  const lei = attr.lei ?? item.id;
  return {
    lei,
    legalName: ent.legalName?.name ?? null,
    jurisdiction: ent.jurisdiction ?? null,
    entityStatus: ent.status ?? null,
    registrationStatus: reg.status ?? null,
    category: ent.category ?? null,
    headquarters: formatAddress(ent.headquartersAddress),
    legalAddress: formatAddress(ent.legalAddress),
    bic: attr.bic ?? [],
    mic: attr.mic ?? [],
    nextRenewalDate: reg.nextRenewalDate ?? null,
    gleifUrl: `https://search.gleif.org/#/record/${lei}`,
  };
}

function fullRecord(item: GleifRecordItem) {
  const attr = item.attributes ?? {};
  const ent = attr.entity ?? {};
  const reg = attr.registration ?? {};
  const lei = attr.lei ?? item.id;
  return {
    lei,
    legalName: ent.legalName?.name ?? null,
    otherNames: (ent.otherNames ?? []).map((n) => ({ name: n.name ?? null, type: n.type ?? null })),
    entityStatus: ent.status ?? null,
    jurisdiction: ent.jurisdiction ?? null,
    category: ent.category ?? null,
    subCategory: ent.subCategory ?? null,
    legalForm: {
      id: ent.legalForm?.id ?? null,
      other: ent.legalForm?.other ?? null,
    },
    creationDate: ent.creationDate ?? null,
    registeredAt: ent.registeredAt?.id ?? ent.registeredAt?.other ?? null,
    registeredAs: ent.registeredAs ?? null,
    legalAddress: formatAddress(ent.legalAddress),
    headquartersAddress: formatAddress(ent.headquartersAddress),
    registration: {
      status: reg.status ?? null,
      initialRegistrationDate: reg.initialRegistrationDate ?? null,
      lastUpdateDate: reg.lastUpdateDate ?? null,
      nextRenewalDate: reg.nextRenewalDate ?? null,
      managingLou: reg.managingLou ?? null,
      corroborationLevel: reg.corroborationLevel ?? null,
      validatedAt: reg.validatedAt?.id ?? reg.validatedAt?.other ?? null,
      validatedAs: reg.validatedAs ?? null,
    },
    bic: attr.bic ?? [],
    mic: attr.mic ?? [],
    ocid: attr.ocid ?? null,
    conformityFlag: attr.conformityFlag ?? null,
    gleifUrl: `https://search.gleif.org/#/record/${lei}`,
  };
}

export function normalizeLei(raw: string): string {
  const lei = raw.trim().toUpperCase();
  if (!/^[A-Z0-9]{20}$/.test(lei)) {
    throw new InputError(`Invalid LEI "${raw}". A Legal Entity Identifier must be exactly 20 alphanumeric characters.`);
  }
  return lei;
}

export function normalizeCountry(raw?: string): string | undefined {
  if (!raw || !raw.trim()) return undefined;
  const code = raw.trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(code)) {
    throw new InputError(`Invalid country code "${raw}". Use a 2-letter ISO 3166-1 alpha-2 code (e.g. US, DE, GB).`);
  }
  return code;
}

export function normalizeIsin(raw?: string): string | undefined {
  if (!raw || !raw.trim()) return undefined;
  const isin = raw.trim().toUpperCase();
  if (!/^[A-Z]{2}[A-Z0-9]{9}[0-9]$/.test(isin)) {
    throw new InputError(`Invalid ISIN "${raw}". An ISIN must be 12 characters: 2-letter country code, 9 alphanumeric characters, and 1 check digit.`);
  }
  return isin;
}

export function normalizeBic(raw?: string): string | undefined {
  if (!raw || !raw.trim()) return undefined;
  const bic = raw.trim().toUpperCase();
  if (!/^[A-Z]{4}[A-Z]{2}[A-Z0-9]{2}([A-Z0-9]{3})?$/.test(bic)) {
    throw new InputError(`Invalid BIC "${raw}". A BIC/SWIFT code must be 8 or 11 alphanumeric characters (e.g. CHASUS33XXX).`);
  }
  return bic;
}

function isNotFound(err: unknown): boolean {
  return err instanceof Error && /HTTP 404\b/.test(err.message);
}

async function fetchJson<T>(fetchText: FetchText, url: string, cacheTtl = 1800): Promise<T> {
  const text = await fetchText(url, { cacheTtl });
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new Error('Invalid JSON returned by GLEIF API');
  }
}

export interface SearchEntitiesArgs {
  query: string;
  country?: string;
  match_mode?: 'legal_name' | 'fulltext';
  status?: 'ACTIVE' | 'INACTIVE';
  page?: number;
  limit?: number;
}

export async function searchEntities(fetchText: FetchText, args: SearchEntitiesArgs) {
  const query = args.query?.trim();
  if (!query || query.length < 2) {
    throw new InputError('query must be at least 2 characters long.');
  }
  const country = normalizeCountry(args.country);
  const page = Math.min(100, Math.max(1, args.page ?? 1));
  const limit = Math.min(50, Math.max(1, args.limit ?? 10));
  const requestedMode = args.match_mode ?? 'legal_name';

  const buildUrl = (mode: 'legal_name' | 'fulltext') => {
    const params = new URLSearchParams();
    if (mode === 'fulltext') {
      params.set('filter[fulltext]', query);
    } else {
      params.set('filter[entity.legalName]', query);
    }
    if (country) params.set('filter[entity.legalAddress.country]', country);
    if (args.status) params.set('filter[entity.status]', args.status);
    params.set('page[size]', String(limit));
    params.set('page[number]', String(page));
    return `${GLEIF_API_BASE}/lei-records?${params.toString()}`;
  };

  let matchModeUsed: string = requestedMode;
  let payload = await fetchJson<GleifListResponse>(fetchText, buildUrl(requestedMode), 900);
  let items = payload.data ?? [];

  if (items.length === 0 && requestedMode === 'legal_name') {
    payload = await fetchJson<GleifListResponse>(fetchText, buildUrl('fulltext'), 900);
    items = payload.data ?? [];
    matchModeUsed = 'fulltext_fallback';
  }

  const entities = items.map(summarizeRecord);
  const pg = payload.meta?.pagination ?? {};
  const total = pg.total ?? entities.length;
  const topName = entities[0]?.legalName ? ` Top match: ${entities[0].legalName} (${entities[0].lei}).` : '';

  return {
    summary: `Found ${total} GLEIF LEI record(s) for "${query}"${country ? ` in ${country}` : ''} (showing ${entities.length} on page ${pg.currentPage ?? page}).${topName}`,
    query,
    country: country ?? null,
    matchModeUsed,
    pagination: {
      currentPage: pg.currentPage ?? page,
      perPage: pg.perPage ?? limit,
      total,
      lastPage: pg.lastPage ?? 1,
    },
    entities,
    source: 'GLEIF LEI API v1 (api.gleif.org)',
  };
}

export interface GetLeiRecordArgs {
  lei: string;
}

export async function getLeiRecord(fetchText: FetchText, args: GetLeiRecordArgs) {
  const lei = normalizeLei(args.lei);
  const url = `${GLEIF_API_BASE}/lei-records/${encodeURIComponent(lei)}`;
  let payload: GleifSingleResponse;
  try {
    payload = await fetchJson<GleifSingleResponse>(fetchText, url, 1800);
  } catch (err) {
    if (isNotFound(err)) {
      throw new InputError(`No GLEIF LEI record found for "${lei}".`);
    }
    throw err;
  }
  if (!payload.data) {
    throw new InputError(`No GLEIF LEI record found for "${lei}".`);
  }
  const record = fullRecord(payload.data);
  return {
    summary: `${record.legalName ?? lei} (${record.lei}), status ${record.entityStatus ?? 'UNKNOWN'}, registration ${record.registration.status ?? 'UNKNOWN'}, jurisdiction ${record.jurisdiction ?? 'N/A'}.`,
    record,
    source: 'GLEIF LEI API v1 (api.gleif.org)',
  };
}

export interface GetCorporateParentsArgs {
  lei: string;
}

export async function getCorporateParents(fetchText: FetchText, args: GetCorporateParentsArgs) {
  const lei = normalizeLei(args.lei);
  const directUrl = `${GLEIF_API_BASE}/lei-records/${encodeURIComponent(lei)}/direct-parent`;
  const ultimateUrl = `${GLEIF_API_BASE}/lei-records/${encodeURIComponent(lei)}/ultimate-parent`;

  const fetchOptionalParent = async (url: string) => {
    try {
      const payload = await fetchJson<GleifSingleResponse>(fetchText, url, 1800);
      return payload.data ? summarizeRecord(payload.data) : null;
    } catch (err) {
      if (isNotFound(err)) return null;
      throw err;
    }
  };

  const [directParent, ultimateParent] = await Promise.all([
    fetchOptionalParent(directUrl),
    fetchOptionalParent(ultimateUrl),
  ]);

  let note: string;
  if (directParent && ultimateParent) {
    note =
      directParent.lei === ultimateParent.lei
        ? 'Direct parent is also the ultimate consolidating parent.'
        : 'Entity reports distinct direct and ultimate consolidating parents.';
  } else if (!directParent && !ultimateParent) {
    note =
      'No direct or ultimate parent is reported in GLEIF. This entity may be an ultimate parent itself or may have a valid GLEIF reporting exception.';
  } else {
    note = 'Only one parent tier is reported in GLEIF; the other tier is either unreported or subject to a reporting exception.';
  }

  const summaryParts = [`Parent hierarchy for LEI ${lei}:`];
  summaryParts.push(
    directParent ? `direct parent ${directParent.legalName} (${directParent.lei})` : 'no reported direct parent'
  );
  summaryParts.push(
    ultimateParent ? `ultimate parent ${ultimateParent.legalName} (${ultimateParent.lei})` : 'no reported ultimate parent'
  );

  return {
    summary: `${summaryParts[0]} ${summaryParts[1]}; ${summaryParts[2]}.`,
    lei,
    hasDirectParent: Boolean(directParent),
    hasUltimateParent: Boolean(ultimateParent),
    directParent,
    ultimateParent,
    note,
    source: 'GLEIF LEI API v1 (api.gleif.org)',
  };
}

export interface GetCorporateChildrenArgs {
  lei: string;
  page?: number;
  limit?: number;
}

export async function getCorporateChildren(fetchText: FetchText, args: GetCorporateChildrenArgs) {
  const lei = normalizeLei(args.lei);
  const page = Math.min(100, Math.max(1, args.page ?? 1));
  const limit = Math.min(50, Math.max(1, args.limit ?? 20));
  const params = new URLSearchParams({
    'page[size]': String(limit),
    'page[number]': String(page),
  });
  const url = `${GLEIF_API_BASE}/lei-records/${encodeURIComponent(lei)}/direct-children?${params.toString()}`;

  let payload: GleifListResponse;
  try {
    payload = await fetchJson<GleifListResponse>(fetchText, url, 1800);
  } catch (err) {
    if (isNotFound(err)) {
      return {
        summary: `No direct corporate children reported in GLEIF for LEI ${lei}.`,
        parentLei: lei,
        pagination: { currentPage: page, perPage: limit, total: 0, lastPage: 1 },
        children: [],
        source: 'GLEIF LEI API v1 (api.gleif.org)',
      };
    }
    throw err;
  }

  const children = (payload.data ?? []).map(summarizeRecord);
  const pg = payload.meta?.pagination ?? {};
  const total = pg.total ?? children.length;

  return {
    summary: `Found ${total} reported direct child entit${total === 1 ? 'y' : 'ies'} for LEI ${lei} (showing ${children.length} on page ${pg.currentPage ?? page}).`,
    parentLei: lei,
    pagination: {
      currentPage: pg.currentPage ?? page,
      perPage: pg.perPage ?? limit,
      total,
      lastPage: pg.lastPage ?? 1,
    },
    children,
    source: 'GLEIF LEI API v1 (api.gleif.org)',
  };
}

export interface LookupByIsinOrBicArgs {
  isin?: string;
  bic?: string;
  limit?: number;
}

export async function lookupByIsinOrBic(fetchText: FetchText, args: LookupByIsinOrBicArgs) {
  const isin = normalizeIsin(args.isin);
  const bic = normalizeBic(args.bic);
  if (!isin && !bic) {
    throw new InputError('Provide at least one of "isin" (12-char security identifier) or "bic" (8- or 11-char SWIFT/BIC code).');
  }
  const limit = Math.min(25, Math.max(1, args.limit ?? 10));
  const params = new URLSearchParams();
  if (isin) params.set('filter[isin]', isin);
  if (bic) params.set('filter[bic]', bic);
  params.set('page[size]', String(limit));

  const url = `${GLEIF_API_BASE}/lei-records?${params.toString()}`;
  const payload = await fetchJson<GleifListResponse>(fetchText, url, 1800);
  const entities = (payload.data ?? []).map(summarizeRecord);
  const pg = payload.meta?.pagination ?? {};
  const total = pg.total ?? entities.length;

  const queryLabel = [isin ? `ISIN ${isin}` : null, bic ? `BIC ${bic}` : null].filter(Boolean).join(' and ');
  const topMatch = entities[0] ? ` Match: ${entities[0].legalName} (${entities[0].lei}).` : '';

  return {
    summary: `Found ${total} GLEIF LEI record(s) mapped to ${queryLabel}.${topMatch}`,
    query: { isin: isin ?? null, bic: bic ?? null },
    total,
    entities,
    source: 'GLEIF LEI API v1 (api.gleif.org)',
  };
}
