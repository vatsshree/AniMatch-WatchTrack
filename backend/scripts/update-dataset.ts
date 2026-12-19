import { CatalogInputRecord } from '../src/common/types';

const WIKIDATA_SPARQL_URL = 'https://query.wikidata.org/sparql';
const WIKIPEDIA_API_URL = 'https://en.wikipedia.org/w/api.php';
const USER_AGENT = 'AniMatch/1.0 (https://github.com/animatch-local; educational-dev)';

interface SparqlBinding {
  id: { value: string };
  title: { value: string };
  article: { value: string };
  genreNames?: { value: string };
  subjectNames?: { value: string };
}

interface SparqlResponse {
  results?: {
    bindings?: SparqlBinding[];
  };
}

interface WikipediaQueryResponse {
  continue?: {
    continue?: string;
    clcontinue?: string;
  };
  'query-continue'?: {
    categories?: { clcontinue?: string };
  };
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

const PUBLICATION_SENTENCE =
  /\b(?:serialized|serialization|published|publication|premiered|broadcast|released|release date|first aired|debuted|magazine|publisher|chapters|volumes|written by|illustrated by)\b/i;
const PREMISE_SENTENCE =
  /\b(?:follows|centers on|centres on|revolves around|is set in|takes place|tells the story|story of|plot follows|depicts|focuses on)\b/i;
const CATEGORY_NOISE =
  /^(?:Articles|CS1|Webarchive|Commons|Use |All |Pages |Wikipedia|Templates)/i;
const CATEGORY_PUBLICATION =
  /\b(?:serializ(?:ed|ation)|publication|published|release date|released in|premiered|broadcast|debut(?:s|ed)?|episodes?|chapters?|volumes?|magazines?|publishers?|production|produced by|directed by|animation studios?|television studios?|soundtracks?|theme songs?)\b/i;
const CATEGORY_LANGUAGE = /\blanguage\b/i;
const CATEGORY_YEAR = /\b(?:18|19|20|21)\d{2}s?\b/;

function cleanWikipediaCategories(categories: Array<{ title: string }>): string[] {
  const cleaned = categories
    .map((category) => category.title.replace(/^Category:/, '').trim())
    .filter(
      (category) =>
        !CATEGORY_NOISE.test(category) &&
        !CATEGORY_PUBLICATION.test(category) &&
        !CATEGORY_LANGUAGE.test(category) &&
        !CATEGORY_YEAR.test(category),
    );
  return [...new Set(cleaned)].slice(0, 8);
}

function keepExistingCategories(categories: Array<{ title: string }>): string[] {
  return categories
    .map((category) => category.title.replace(/^Category:/, '').trim())
    .filter((category) => !/^(Articles|CS1|Webarchive|Commons|Use |All |Pages )/i.test(category))
    .slice(0, 8);
}

function splitWikidataLabels(value?: string): string[] {
  return value
    ? [...new Set(value.split('|').map((label) => label.trim()).filter(Boolean))]
    : [];
}

function combineThemeLabels(...groups: string[][]): string[] {
  const seen = new Set<string>();
  return groups.flat().filter((label) => {
    const key = label.toLocaleLowerCase();
    if (!label || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function prioritizeWikipediaSynopsis(extract: string): string {
  const sentences = extract
    .replace(/\s+/g, ' ')
    .trim()
    .split(/(?<=[.!?])\s+/)
    .filter(Boolean);
  const nonPublication = sentences.filter(
    (sentence) => !PUBLICATION_SENTENCE.test(sentence),
  );
  const premiseStart = nonPublication.findIndex((sentence) =>
    PREMISE_SENTENCE.test(sentence),
  );
  const fallback = extract.replace(/\s+/g, ' ').trim();
  let prioritized: string;
  if (premiseStart >= 0) {
    prioritized = nonPublication.slice(premiseStart).join(' ');
  } else {
    prioritized =
      nonPublication.length > 0 ? nonPublication.join(' ') : sentences.join(' ');
  }
  return prioritized.length >= 40 ? prioritized : fallback;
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
  kind: 'anime' | 'movies',
): Promise<Map<string, { extract: string; categories: string[] }>> {
  const results = new Map<string, { extract: string; categories: string[] }>();
  const batchSize = 20;

  for (let i = 0; i < titles.length; i += batchSize) {
    const chunk = titles.slice(i, i + batchSize);
    const baseParams = new URLSearchParams({
      action: 'query',
      format: 'json',
      prop: 'extracts|categories',
      exintro: 'true',
      exsentences: '8',
      explaintext: 'true',
      clshow: '!hidden',
      cllimit: '100',
      redirects: '1',
      titles: chunk.join('|'),
    });
    const titleToData = new Map<string, { extract: string; categories: string[] }>();
    const seenContinuations = new Set<string>();
    let continuation: WikipediaQueryResponse['continue'];
    let normalized: Array<{ from: string; to: string }> = [];
    let redirects: Array<{ from: string; to: string }> = [];

    do {
      const params = new URLSearchParams(baseParams);
      if (continuation?.continue) {
        params.set('continue', continuation.continue);
      }
      if (continuation?.clcontinue) {
        params.set('clcontinue', continuation.clcontinue);
      }

      const response = await fetch(`${WIKIPEDIA_API_URL}?${params.toString()}`, {
        headers: { 'User-Agent': USER_AGENT },
      });

      if (!response.ok) {
        throw new Error(`Wikipedia API failed with status ${response.status}`);
      }

      const data = (await response.json()) as WikipediaQueryResponse;
      const pages = Object.values(data.query?.pages ?? {});
      normalized = data.query?.normalized ?? normalized;
      redirects = data.query?.redirects ?? redirects;

      for (const page of pages) {
        if (page.title && !page.missing) {
          const previous = titleToData.get(page.title);
          titleToData.set(page.title, {
            extract:
              previous?.extract ??
              (page.extract ? prioritizeWikipediaSynopsis(page.extract) : ''),
            categories: [
              ...(previous?.categories ?? []),
              ...(page.categories ?? []).map((category) => category.title),
            ],
          });
        }
      }

      const nextClcontinue =
        data.continue?.clcontinue ??
        data['query-continue']?.categories?.clcontinue;
      const nextContinue = data.continue?.continue;
      if (
        kind !== 'anime' ||
        !nextClcontinue ||
        seenContinuations.has(nextClcontinue)
      ) {
        break;
      }
      seenContinuations.add(nextClcontinue);
      continuation = {
        continue: nextContinue,
        clcontinue: nextClcontinue,
      };
    } while (true);

    for (const [title, pageData] of titleToData) {
      pageData.categories =
        kind === 'anime'
          ? cleanWikipediaCategories(pageData.categories.map((category) => ({ title: category })))
          : keepExistingCategories(pageData.categories.map((category) => ({ title: category })));
      titleToData.set(title, pageData);
    }

    const normalizedMap = new Map(normalized.map((entry) => [entry.from, entry.to]));
    const redirectMap = new Map(redirects.map((entry) => [entry.from, entry.to]));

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
SELECT ?id ?title ?article
       (MAX(?selectionScore) AS ?priority)
       (GROUP_CONCAT(DISTINCT ?genreLabel; separator="|") AS ?genreNames)
       (GROUP_CONCAT(DISTINCT ?subjectLabel; separator="|") AS ?subjectNames)
WHERE {
  ?item wdt:P8729 ?id ;
        rdfs:label ?title .
  FILTER(LANG(?title) = "en")
  ?article schema:about ?item ;
           schema:isPartOf <https://en.wikipedia.org/> .
  OPTIONAL { ?item wikibase:sitelinks ?references . }
  OPTIONAL { ?item wdt:P580|wdt:P577|wdt:P571 ?releaseDate . }
  OPTIONAL {
    ?item wdt:P136 ?genre .
    ?genre rdfs:label ?genreLabel .
    FILTER(LANG(?genreLabel) = "en")
  }
  OPTIONAL {
    ?item wdt:P921 ?subject .
    ?subject rdfs:label ?subjectLabel .
    FILTER(LANG(?subjectLabel) = "en")
  }
  OPTIONAL {
    ?item wdt:P31 ?tvType .
    FILTER(?tvType = wd:Q5398426)
  }
  BIND(COALESCE(?references, 0) AS ?referenceCount)
  BIND(COALESCE(YEAR(?releaseDate), 1980) AS ?releaseYear)
  BIND(IF(BOUND(?tvType), 80, 0) AS ?tvSeriesScore)
  BIND(?referenceCount + ?tvSeriesScore + IF(?releaseYear > 1980, (?releaseYear - 1980) * 2, 0) AS ?selectionScore)
}
GROUP BY ?id ?title ?article
ORDER BY DESC(?priority) DESC(?id)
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
    genres: string[];
    subjects: string[];
  }> = [];
  const seenIds = new Set<number>();

  for (const row of bindings) {
    const numericId = Number(row.id?.value);
    const title = row.title?.value?.trim();
    const wikiTitle = extractWikiTitle(row.article?.value ?? '');
    if (
      !Number.isInteger(numericId) ||
      numericId <= 0 ||
      !title ||
      !wikiTitle ||
      seenIds.has(numericId)
    ) {
      continue;
    }
    seenIds.add(numericId);
    candidates.push({
      id: numericId,
      title,
      wikiTitle,
      genres: splitWikidataLabels(row.genreNames?.value),
      subjects: splitWikidataLabels(row.subjectNames?.value),
    });
  }

  const wikiData = await fetchWikipediaData(
    candidates.map((candidate) => candidate.wikiTitle),
    kind,
  );
  const records: CatalogInputRecord[] = [];

  for (const c of candidates) {
    const info = wikiData.get(c.wikiTitle);
    if (!info || info.extract.length < 40) {
      continue;
    }
    const genres =
      kind === 'anime'
        ? combineThemeLabels(c.genres, info.categories)
        : info.categories;
    const themeLabels =
      kind === 'anime'
        ? combineThemeLabels(c.genres, c.subjects, info.categories)
        : info.categories;
    const record: CatalogInputRecord = {
      source: 'wikidata-wikipedia',
      id: c.id,
      title: c.title,
      synopsis: info.extract,
      genres,
      themeText: themeLabels.length > 0 ? themeLabels.join(', ') : undefined,
    };
    if (kind === 'anime' && c.subjects.length > 0) {
      record.tags = c.subjects;
    }
    records.push(record);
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
