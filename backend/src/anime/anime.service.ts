import {
  HttpException,
  HttpStatus,
  Injectable,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { ANILIST_GRAPHQL_URL } from '../common/constants';
import { AnimeRecord, AnimeSearchResult } from '../common/types';
import { stripHtml } from '../common/utils';
import { StorageService } from '../embeddings/storage.service';

interface AniListMediaNode {
  id: number;
  title: {
    romaji: string | null;
    english: string | null;
    native?: string | null;
  };
  synonyms?: string[];
  description: string | null;
  genres: string[] | null;
  tags: Array<{ name: string }> | null;
  coverImage: {
    large: string | null;
  } | null;
  averageScore: number | null;
  studios: {
    nodes: Array<{ name: string }>;
  } | null;
}

interface AniListMediaResponse {
  data?: {
    Media?: AniListMediaNode | null;
  };
  errors?: Array<{ message: string }>;
}

interface WikipediaAnimeResponse {
  results?: {
    bindings?: Array<{
      article?: { value: string };
    }>;
  };
}

interface AniListPageResponse {
  data?: {
    Page?: {
      media?: Array<{
        id: number;
        title: {
          romaji: string | null;
          english: string | null;
          native?: string | null;
        };
        synonyms?: string[];
        coverImage: {
          large: string | null;
        } | null;
        genres?: string[] | null;
      }>;
    };
  };
  errors?: Array<{ message: string }>;
}

const ANILIST_SEARCH_LIST_QUERY = `
  query ($search: String, $perPage: Int) {
    Page(page: 1, perPage: $perPage) {
      media(search: $search, type: ANIME, sort: SEARCH_MATCH) {
        id
        title {
          romaji
          english
          native
        }
        synonyms
        coverImage {
          large
        }
      }
    }
  }
`;

const ANILIST_SEARCH_QUERY = `
  query ($search: String) {
    Media(search: $search, type: ANIME, sort: SEARCH_MATCH) {
      id
      title {
        romaji
        english
        native
      }
      synonyms
      description(asHtml: false)
      genres
      tags {
        name
      }
      coverImage {
        large
      }
      averageScore
      studios(isMain: true) {
        nodes {
          name
        }
      }
    }
  }
`;

const ANILIST_BY_ID_QUERY = `
  query ($id: Int) {
    Media(id: $id, type: ANIME) {
      id
      title {
        romaji
        english
        native
      }
      synonyms
      description(asHtml: false)
      genres
      tags {
        name
      }
      coverImage {
        large
      }
      averageScore
      studios(isMain: true) {
        nodes {
          name
        }
      }
    }
  }
`;

const ANILIST_BY_IDS_QUERY = `
  query ($ids: [Int]) {
    Page(page: 1, perPage: 25) {
      media(id_in: $ids, type: ANIME) {
        id
        coverImage {
          large
        }
        genres
      }
    }
  }
`;

const SEARCH_CACHE_TTL_MS = 10 * 60 * 1000;
const SEARCH_CACHE_MAX_ENTRIES = 100;
const DEFAULT_RATE_LIMIT_MS = 60 * 1000;

function normalizeSearchQuery(query: string): string {
  return query
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

@Injectable()
export class AnimeService {
  private readonly searchCache = new Map<
    string,
    { expiresAt: number; results: AnimeSearchResult[] }
  >();
  private anilistRetryAt = 0;

  constructor(
    private readonly storageService: StorageService = new StorageService(),
  ) {}

  async resolveAnimeInput(
    animeId: number,
    knownAnime?: AnimeRecord,
  ): Promise<{
    anime: AnimeRecord;
    synopsisText: string;
    themeText?: string;
    textSource: 'wikipedia' | 'anilist-description' | 'anilist-themes';
  } | null> {
    const anime = knownAnime ?? (await this.getAnimeById(animeId));
    if (!anime) {
      return null;
    }

    const themeText =
      [...anime.genres, ...anime.tags].filter(Boolean).join(', ') || undefined;
    if (anime.description.length >= 40) {
      return {
        anime,
        synopsisText: anime.description,
        themeText,
        textSource: 'anilist-description',
      };
    }

    let wikipediaText: string | null = null;
    let wikipediaFailure: unknown;
    try {
      wikipediaText = await this.fetchWikipediaSynopsis(animeId);
    } catch (error) {
      wikipediaFailure = error;
    }

    if (wikipediaText) {
      return {
        anime,
        synopsisText: wikipediaText,
        themeText,
        textSource: 'wikipedia',
      };
    }

    if (themeText) {
      return {
        anime,
        synopsisText: `Themes: ${themeText}`,
        textSource: 'anilist-themes',
      };
    }

    if (wikipediaFailure) {
      throw new ServiceUnavailableException(
        'Wikidata/Wikipedia could not be reached and AniList has no usable story or theme text.',
      );
    }

    throw new UnprocessableEntityException(
      `AniList recognizes "${anime.title}" (ID ${animeId}), but no usable story or theme text is available to make recommendations.`,
    );
  }

  async getAnimeById(animeId: number): Promise<AnimeRecord | null> {
    if (Date.now() < this.anilistRetryAt) {
      throw new ServiceUnavailableException(
        'AniList is temporarily rate-limited. Please try again shortly.',
      );
    }

    let response: Response;
    try {
      response = await fetch(ANILIST_GRAPHQL_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          query: ANILIST_BY_ID_QUERY,
          variables: { id: animeId },
        }),
        signal: AbortSignal.timeout(8000),
      });
    } catch {
      throw new ServiceUnavailableException(
        'AniList could not be reached while resolving this anime.',
      );
    }

    if (!response.ok) {
      if (response.status === 429) {
        this.anilistRetryAt = this.getRetryAt(response.headers.get('Retry-After'));
      }
      throw new ServiceUnavailableException(
        `AniList request failed with status ${response.status}`,
      );
    }

    const payload = (await response.json()) as AniListMediaResponse;
    if (payload.errors?.length) {
      throw new ServiceUnavailableException(
        `AniList GraphQL error: ${payload.errors[0].message}`,
      );
    }

    const media = payload.data?.Media;
    if (!media || media.id !== animeId) {
      return null;
    }

    return {
      id: media.id,
      title:
        media.title.english || media.title.romaji || `AniList #${media.id}`,
      alternativeTitles: [
        media.title.romaji,
        media.title.native,
        ...(media.synonyms ?? []),
      ].filter((title): title is string => Boolean(title)),
      description: media.description ? stripHtml(media.description) : '',
      genres: media.genres ?? [],
      tags: (media.tags ?? []).slice(0, 10).map((tag) => tag.name),
      coverImage: media.coverImage?.large ?? null,
      rating:
        media.averageScore !== null
          ? Number((media.averageScore / 10).toFixed(1))
          : null,
      studio: media.studios?.nodes?.[0]?.name ?? null,
    };
  }

  private async fetchWikipediaSynopsis(
    animeId: number,
  ): Promise<string | null> {
    const sparql = `
SELECT ?article WHERE {
  ?item wdt:P8729 "${animeId}" ;
        rdfs:label ?title .
  FILTER(LANG(?title) = "en")
  ?article schema:about ?item ;
           schema:isPartOf <https://en.wikipedia.org/> .
}
LIMIT 1
`;
    const sparqlUrl = `https://query.wikidata.org/sparql?format=json&query=${encodeURIComponent(sparql)}`;
    const sparqlResponse = await fetch(sparqlUrl, {
      headers: {
        Accept: 'application/sparql-results+json',
        'User-Agent': 'AniMatch/1.0 (educational-dev)',
      },
      signal: AbortSignal.timeout(8000),
    });
    if (!sparqlResponse.ok) {
      throw new Error(
        `Wikidata request failed with status ${sparqlResponse.status}`,
      );
    }

    const payload = (await sparqlResponse.json()) as WikipediaAnimeResponse;
    const articleUrl = payload.results?.bindings?.[0]?.article?.value;
    const marker = '/wiki/';
    if (!articleUrl || !articleUrl.includes(marker)) {
      return null;
    }

    const title = decodeURIComponent(
      articleUrl.slice(articleUrl.indexOf(marker) + marker.length),
    ).replace(/_/g, ' ');
    const params = new URLSearchParams({
      action: 'query',
      format: 'json',
      prop: 'extracts',
      exintro: 'true',
      explaintext: 'true',
      redirects: '1',
      titles: title,
    });
    const wikipediaResponse = await fetch(
      `https://en.wikipedia.org/w/api.php?${params.toString()}`,
      {
        headers: { 'User-Agent': 'AniMatch/1.0 (educational-dev)' },
        signal: AbortSignal.timeout(8000),
      },
    );
    if (!wikipediaResponse.ok) {
      throw new Error(
        `Wikipedia request failed with status ${wikipediaResponse.status}`,
      );
    }

    const wikipediaData = (await wikipediaResponse.json()) as {
      query?: {
        pages?: Record<string, { extract?: string; missing?: string }>;
      };
    };
    const page = Object.values(wikipediaData.query?.pages ?? {})[0];
    const extract = page?.extract?.replace(/\s+/g, ' ').trim();
    return !page?.missing && extract && extract.length >= 40 ? extract : null;
  }

  async fetchAnimeMetadataByIds(
    ids: number[],
  ): Promise<Map<number, { coverImage: string | null; genres: string[] }>> {
    const map = new Map<
      number,
      { coverImage: string | null; genres: string[] }
    >();
    if (ids.length === 0 || Date.now() < this.anilistRetryAt) return map;

    try {
      const response = await fetch(ANILIST_GRAPHQL_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          query: ANILIST_BY_IDS_QUERY,
          variables: { ids: ids.slice(0, 25) },
        }),
        signal: AbortSignal.timeout(8000),
      });

      if (!response.ok) {
        if (response.status === 429) {
          this.anilistRetryAt = this.getRetryAt(response.headers.get('Retry-After'));
        }
        return map;
      }
      const payload = (await response.json()) as AniListPageResponse;
      if (payload.errors?.length) return map;
      for (const item of payload.data?.Page?.media ?? []) {
        if (item.id) {
          map.set(item.id, {
            coverImage: item.coverImage?.large ?? null,
            genres: item.genres ?? [],
          });
        }
      }
    } catch {
      // Return partial/empty map on transient network error so recommendations still render
    }
    return map;
  }

  async searchAnimeList(
    query: string,
    limit = 10,
  ): Promise<AnimeSearchResult[]> {
    const normalizedQuery = normalizeSearchQuery(query);
    const cached = this.searchCache.get(normalizedQuery);
    if (cached && cached.expiresAt > Date.now()) {
      this.searchCache.delete(normalizedQuery);
      this.searchCache.set(normalizedQuery, cached);
      return cached.results.slice(0, limit);
    }
    if (cached) this.searchCache.delete(normalizedQuery);

    if (Date.now() < this.anilistRetryAt) {
      return this.searchCatalogTitles(normalizedQuery, limit);
    }

    const response = await fetch(ANILIST_GRAPHQL_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        query: ANILIST_SEARCH_LIST_QUERY,
        variables: { search: query, perPage: 20 },
      }),
    });

    if (response.status === 429) {
      this.anilistRetryAt = this.getRetryAt(response.headers.get('Retry-After'));
      return this.searchCatalogTitles(normalizedQuery, limit);
    }

    if (!response.ok) {
      throw new Error(`AniList request failed with status ${response.status}`);
    }

    const payload = (await response.json()) as AniListPageResponse;
    if (payload.errors?.length) {
      throw new Error(`AniList GraphQL error: ${payload.errors[0].message}`);
    }

    const items = payload.data?.Page?.media ?? [];
    const results = items.map((media) => ({
      id: media.id,
      title: media.title.english || media.title.romaji || query,
      coverImage: media.coverImage?.large ?? null,
      alternativeTitles: [
        media.title.romaji,
        media.title.native,
        ...(media.synonyms ?? []),
      ].filter((title): title is string => Boolean(title)),
    }));
    this.searchCache.set(normalizedQuery, {
      expiresAt: Date.now() + SEARCH_CACHE_TTL_MS,
      results,
    });
    while (this.searchCache.size > SEARCH_CACHE_MAX_ENTRIES) {
      const oldestQuery = this.searchCache.keys().next().value;
      if (oldestQuery === undefined) break;
      this.searchCache.delete(oldestQuery);
    }
    return results.slice(0, limit);
  }

  private getRetryAt(retryAfter: string | null): number {
    const now = Date.now();
    const seconds = Number(retryAfter);
    const retryAt = retryAfter
      ? Number.isFinite(seconds)
        ? now + Math.max(seconds, 1) * 1000
        : Date.parse(retryAfter)
      : Number.NaN;
    return Number.isFinite(retryAt) && retryAt > now
      ? retryAt
      : now + DEFAULT_RATE_LIMIT_MS;
  }

  private searchCatalogTitles(
    normalizedQuery: string,
    limit: number,
  ): AnimeSearchResult[] {
    const catalog = this.storageService.tryLoadCatalog<AnimeRecord>('anime');
    const results = (catalog?.metadata.items ?? [])
      .map((anime) => ({
        anime,
        titles: [anime.title, ...(anime.alternativeTitles ?? [])],
      }))
      .filter(({ titles }) =>
        normalizedQuery.length > 0 &&
        titles.some((title) => normalizeSearchQuery(title).includes(normalizedQuery)),
      )
      .sort((a, b) => {
        const score = (titles: string[]) =>
          titles.some(
            (title) => normalizeSearchQuery(title) === normalizedQuery,
          )
            ? 0
            : titles.some((title) =>
                  normalizeSearchQuery(title).startsWith(normalizedQuery),
                )
              ? 1
              : 2;
        return score(a.titles) - score(b.titles);
      })
      .slice(0, limit)
      .map(({ anime }) => ({
        id: anime.id,
        title: anime.title,
        coverImage: anime.coverImage,
        alternativeTitles: anime.alternativeTitles ?? [],
      }));

    if (results.length > 0) return results;
    const waitSeconds = Math.max(1, Math.ceil((this.anilistRetryAt - Date.now()) / 1000));
    throw new HttpException(
      `AniList search is temporarily rate-limited. Please try again in about ${waitSeconds} seconds.`,
      HttpStatus.TOO_MANY_REQUESTS,
    );
  }

  async searchAnime(query: string): Promise<AnimeRecord | null> {
    if (Date.now() < this.anilistRetryAt) {
      throw new HttpException(
        'AniList is temporarily rate-limited. Please try again shortly.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    const response = await fetch(ANILIST_GRAPHQL_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        query: ANILIST_SEARCH_QUERY,
        variables: { search: query },
      }),
    });

    if (!response.ok) {
      if (response.status === 429) {
        this.anilistRetryAt = this.getRetryAt(response.headers.get('Retry-After'));
        throw new HttpException(
          'AniList search is temporarily rate-limited. Please try again shortly.',
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }
      throw new Error(`AniList request failed with status ${response.status}`);
    }

    const payload = (await response.json()) as AniListMediaResponse;
    if (payload.errors?.length) {
      throw new Error(`AniList GraphQL error: ${payload.errors[0].message}`);
    }

    const media = payload.data?.Media;
    if (!media) {
      return null;
    }

    return {
      id: media.id,
      title: media.title.english || media.title.romaji || query,
      alternativeTitles: [
        media.title.romaji,
        media.title.native,
        ...(media.synonyms ?? []),
      ].filter((title): title is string => Boolean(title)),
      description: media.description ? stripHtml(media.description) : '',
      genres: media.genres ?? [],
      tags: (media.tags ?? []).slice(0, 10).map((t) => t.name),
      coverImage: media.coverImage?.large ?? null,
      rating:
        media.averageScore !== null
          ? Number((media.averageScore / 10).toFixed(1))
          : null,
      studio: media.studios?.nodes?.[0]?.name ?? null,
    };
  }
}
