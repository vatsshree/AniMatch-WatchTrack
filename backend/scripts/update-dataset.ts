import { CatalogInputRecord } from '../src/common/types';

const WIKIDATA_SPARQL_URL = 'https://query.wikidata.org/sparql';
const WIKIPEDIA_API_URL = 'https://en.wikipedia.org/w/api.php';
const USER_AGENT = 'AniMatch/1.0 (https://github.com/animatch-local; educational-dev)';

interface SparqlBinding {
  id: { value: string };
  title: { value: string };
  article: { value: string };
}

interface SparqlResponse {
  results?: {
    bindings?: SparqlBinding[];
  };
}

interface WikipediaQueryResponse {
  query?: {
    normalized?: Array<{ from: string; to: string }>;
    redirects?: Array<{ from: string; to: string }>;
    pages?: Record<
      string,
      {
        title?: string;
        extract?: string;
        missing?: string;
        categories?: Array<{ title: string }>;
      }
    >;
  };
}

async function runSparql(query: string): Promise<SparqlBinding[]> {
  const url = `${WIKIDATA_SPARQL_URL}?format=json&query=${encodeURIComponent(query)}`;
  const response = await fetch(url, {
    headers: {
      Accept: 'application/sparql-results+json',
      'User-Agent': USER_AGENT,
    },
  });

  if (!response.ok) {
    throw new Error(`Wikidata SPARQL failed with status ${response.status}`);
  }

  const data = (await response.json()) as SparqlResponse;
  return data.results?.bindings ?? [];
}

function extractWikiTitle(articleUrl: string): string | null {
  const marker = '/wiki/';
  const idx = articleUrl.indexOf(marker);
  if (idx === -1) return null;
  return decodeURIComponent(articleUrl.slice(idx + marker.length)).replace(/_/g, ' ');
}

async function fetchWikipediaData(
  titles: string[],
): Promise<Map<string, { extract: string; categories: string[] }>> {
  const results = new Map<string, { extract: string; categories: string[] }>();
  const batchSize = 20;

  for (let i = 0; i < titles.length; i += batchSize) {
    const chunk = titles.slice(i, i + batchSize);
    const params = new URLSearchParams({
      action: 'query',
      format: 'json',
      prop: 'extracts|categories',
      exintro: 'true',
      explaintext: 'true',
      clshow: '!hidden',
      cllimit: '100',
      redirects: '1',
      titles: chunk.join('|'),
    });

    const response = await fetch(`${WIKIPEDIA_API_URL}?${params.toString()}`, {
      headers: { 'User-Agent': USER_AGENT },
    });

    if (!response.ok) {
      throw new Error(`Wikipedia API failed with status ${response.status}`);
    }

    const data = (await response.json()) as WikipediaQueryResponse;
    const pages = Object.values(data.query?.pages ?? {});
    const titleToData = new Map<string, { extract: string; categories: string[] }>();

    for (const page of pages) {
      if (page.title && page.extract && !page.missing) {
        const categories = (page.categories ?? [])
          .map((c) => c.title.replace(/^Category:/, '').trim())
          .filter((c) => !/^(Articles|CS1|Webarchive|Commons|Use |All |Pages )/i.test(c))
          .slice(0, 8);
        titleToData.set(page.title, {
          extract: page.extract.replace(/\s+/g, ' ').trim(),
          categories,
        });
      }
    }

    const normalizedMap = new Map((data.query?.normalized ?? []).map((n) => [n.from, n.to]));
    const redirectMap = new Map((data.query?.redirects ?? []).map((r) => [r.from, r.to]));

    for (const original of chunk) {
      const norm = normalizedMap.get(original) ?? original;
      const finalTitle = redirectMap.get(norm) ?? norm;
      const info = titleToData.get(finalTitle);
      if (info) {
        results.set(original, info);
      }
    }
  }

  return results;
}

export async function fetchWikidataCatalog(
  kind: 'anime' | 'movies',
  limit?: number,
): Promise<CatalogInputRecord[]> {
  const fetchLimit = limit ? Math.ceil(limit * 1.4) : 700;

  const sparql =
    kind === 'anime'
      ? `
SELECT ?id ?title ?article WHERE {
  ?item wdt:P8729 ?id ;
        rdfs:label ?title .
  FILTER(LANG(?title) = "en")
  ?article schema:about ?item ;
           schema:isPartOf <https://en.wikipedia.org/> .
}
LIMIT ${fetchLimit}
`
      : `
SELECT ?id ?title ?article WHERE {
  ?item wdt:P31 wd:Q11424 ;
        wdt:P4947 ?id ;
        rdfs:label ?title .
  FILTER(LANG(?title) = "en")
  ?article schema:about ?item ;
           schema:isPartOf <https://en.wikipedia.org/> .
}
LIMIT ${fetchLimit}
`;

  const bindings = await runSparql(sparql);
  const candidates: Array<{
    id: number;
    title: string;
    wikiTitle: string;
  }> = [];

  for (const row of bindings) {
    const numericId = Number(row.id?.value);
    const title = row.title?.value?.trim();
    const wikiTitle = extractWikiTitle(row.article?.value ?? '');
    if (!Number.isInteger(numericId) || numericId <= 0 || !title || !wikiTitle) {
      continue;
    }
    candidates.push({ id: numericId, title, wikiTitle });
  }

  const wikiData = await fetchWikipediaData(candidates.map((c) => c.wikiTitle));
  const records: CatalogInputRecord[] = [];

  for (const c of candidates) {
    const info = wikiData.get(c.wikiTitle);
    if (!info || info.extract.length < 40) {
      continue;
    }
    records.push({
      source: 'wikidata-wikipedia',
      id: c.id,
      title: c.title,
      synopsis: info.extract,
      genres: info.categories,
      themeText: info.categories.length > 0 ? info.categories.join(', ') : undefined,
    });
    if (limit && records.length >= limit) {
      break;
    }
  }

  return records;
}

async function main() {
  const limitArgIdx = process.argv.indexOf('--limit');
  const limit = limitArgIdx !== -1 ? Number(process.argv[limitArgIdx + 1]) : undefined;

  console.log(`Checking Wikidata (CC0 1.0) + Wikipedia (CC BY-SA 4.0) datasets${limit ? ` (limit=${limit})` : ''}...`);
  const anime = await fetchWikidataCatalog('anime', limit);
  const movies = await fetchWikidataCatalog('movies', limit);
  console.log(`Fetched ${anime.length} valid anime and ${movies.length} valid movies.`);
}

if (require.main === module) {
  main().catch((err) => {
    console.error('Dataset update check failed:', err instanceof Error ? err.message : err);
    process.exit(1);
  });
}
