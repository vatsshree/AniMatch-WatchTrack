import { Injectable, NotFoundException } from '@nestjs/common';
import { TMDB_API_BASE_URL } from '../common/constants';
import { MovieRecord } from '../common/types';
import { loadEnvFile } from '../common/utils';
import { CreateMovieDto } from './dto/create-movie.dto';
import { UpdateMovieDto } from './dto/update-movie.dto';

export interface TmdbMediaSearchResult {
  id: number;
  mediaType: 'movie' | 'tv';
  title: string;
  overview: string;
  posterPath: string | null;
  releaseDate: string | null;
  rating: number | null;
}

interface TmdbMultiSearchResponse {
  results?: Array<{
    id: number;
    media_type?: 'movie' | 'tv' | 'person';
    title?: string;
    name?: string;
    overview?: string;
    poster_path?: string | null;
    release_date?: string;
    first_air_date?: string;
    vote_average?: number;
  }>;
}

interface TmdbSearchResponse {
  results?: Array<{
    id: number;
    title: string;
    overview: string;
    genre_ids: number[];
    poster_path: string | null;
    vote_average: number;
  }>;
}

interface TmdbGenreListResponse {
  genres?: Array<{ id: number; name: string }>;
}

interface TmdbMediaDetailsResponse {
  title?: string;
  name?: string;
  overview?: string | null;
  genres?: Array<{ name: string }>;
}

@Injectable()
export class MoviesService {
  private genreMap: Map<number, string> | null = null;

  private getAccessToken(): string {
    loadEnvFile();
    const token = process.env.TMDB_ACCESS_TOKEN;
    if (!token || token === 'your_tmdb_api_read_access_token') {
      throw new Error('TMDB_ACCESS_TOKEN is not configured in backend/.env');
    }
    return token;
  }

  private async getGenreMap(token: string): Promise<Map<number, string>> {
    if (this.genreMap) {
      return this.genreMap;
    }
    const response = await fetch(`${TMDB_API_BASE_URL}/genre/movie/list?language=en-US`, {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/json',
      },
    });
    if (!response.ok) {
      throw new Error(`TMDB genre list request failed with status ${response.status}`);
    }
    const data = (await response.json()) as TmdbGenreListResponse;
    this.genreMap = new Map((data.genres ?? []).map((g) => [g.id, g.name]));
    return this.genreMap;
  }

  async searchMovie(query: string): Promise<MovieRecord | null> {
    const token = this.getAccessToken();
    const url = new URL(`${TMDB_API_BASE_URL}/search/movie`);
    url.searchParams.set('query', query);
    url.searchParams.set('include_adult', 'false');
    url.searchParams.set('language', 'en-US');
    url.searchParams.set('page', '1');

    const response = await fetch(url.toString(), {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/json',
      },
    });

    if (!response.ok) {
      throw new Error(`TMDB search request failed with status ${response.status}`);
    }

    const payload = (await response.json()) as TmdbSearchResponse;
    const movie = payload.results?.[0];
    if (!movie) {
      return null;
    }

    const genres = await this.getGenreMap(token);
    return {
      id: movie.id,
      title: movie.title,
      overview: movie.overview ?? '',
      genres: (movie.genre_ids ?? []).map((id) => genres.get(id)).filter((g): g is string => Boolean(g)),
      posterPath: movie.poster_path ?? null,
      rating: typeof movie.vote_average === 'number' ? Number(movie.vote_average.toFixed(1)) : null,
    };
  }

  private async fetchWithRetry(url: string, init: RequestInit, retries = 2): Promise<Response> {
    let lastError: unknown;
    for (let attempt = 0; attempt <= retries; attempt++) {
      try {
        return await fetch(url, { ...init, signal: AbortSignal.timeout(8000) });
      } catch (err) {
        lastError = err;
        if (attempt < retries) {
          await new Promise((resolve) => setTimeout(resolve, 250 * (attempt + 1)));
        }
      }
    }
    throw lastError;
  }

  async fetchPosterPathsByIds(ids: number[]): Promise<Map<number, string>> {
    const map = new Map<number, string>();
    if (ids.length === 0) return map;

    const token = this.getAccessToken();
    await Promise.all(
      ids.slice(0, 20).map(async (id) => {
        try {
          const response = await this.fetchWithRetry(
            `${TMDB_API_BASE_URL}/movie/${id}?language=en-US`,
            {
              headers: {
                Authorization: `Bearer ${token}`,
                Accept: 'application/json',
              },
            },
            1,
          );
          if (!response.ok) return;
          const data = (await response.json()) as { poster_path?: string | null };
          if (data.poster_path) {
            map.set(id, data.poster_path);
          }
        } catch {
          // Ignore transient poster lookup failures
        }
      }),
    );
    return map;
  }

  async searchMediaList(
    query: string,
    type: 'movie' | 'tv' | 'multi' = 'multi',
    limit = 10,
  ): Promise<TmdbMediaSearchResult[]> {
    const token = this.getAccessToken();
    const endpoint = type === 'movie' ? 'movie' : type === 'tv' ? 'tv' : 'multi';
    const url = new URL(`${TMDB_API_BASE_URL}/search/${endpoint}`);
    url.searchParams.set('query', query);
    url.searchParams.set('include_adult', 'false');
    url.searchParams.set('language', 'en-US');
    url.searchParams.set('page', '1');

    const response = await this.fetchWithRetry(url.toString(), {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/json',
      },
    });

    if (!response.ok) {
      throw new Error(`TMDB search request failed with status ${response.status}`);
    }

    const payload = (await response.json()) as TmdbMultiSearchResponse;
    return (payload.results ?? [])
      .filter((item) => {
        const resolvedType = item.media_type ?? (type === 'tv' ? 'tv' : 'movie');
        return resolvedType === 'movie' || resolvedType === 'tv';
      })
      .slice(0, limit)
      .map((item) => {
        const mediaType = (item.media_type === 'tv' || type === 'tv' ? 'tv' : 'movie') as 'movie' | 'tv';
        return {
          id: item.id,
          mediaType,
          title: item.title || item.name || query,
          overview: item.overview ?? '',
          posterPath: item.poster_path ?? null,
          releaseDate: item.release_date || item.first_air_date || null,
          rating: typeof item.vote_average === 'number' ? Number(item.vote_average.toFixed(1)) : null,
        };
      });
  }

  async getMediaDetails(
    tmdbId: number,
    mediaType: 'movie' | 'tv',
  ): Promise<{ title: string; overview: string; genres: string[] }> {
    const token = this.getAccessToken();
    const response = await this.fetchWithRetry(
      `${TMDB_API_BASE_URL}/${mediaType}/${tmdbId}?language=en-US`,
      {
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/json',
        },
      },
    );
    if (!response.ok) {
      throw new Error(
        `TMDB ${mediaType} details request failed with status ${response.status}`,
      );
    }

    const details = (await response.json()) as TmdbMediaDetailsResponse;
    return {
      title: details.title || details.name || `${mediaType} ${tmdbId}`,
      overview: details.overview?.trim() ?? '',
      genres: (details.genres ?? [])
        .map((genre) => genre.name.trim())
        .filter(Boolean),
    };
  }

  async resolvePlotFromWikidataWikipedia(
    tmdbId: number,
    mediaType: 'movie' | 'tv' = 'movie',
  ): Promise<{ title: string; plot: string; genres: string[] }> {
    const prop = mediaType === 'tv' ? 'P4983' : 'P4947';
    const sparql = `
SELECT ?title ?article WHERE {
  ?item wdt:${prop} "${tmdbId}" ;
        rdfs:label ?title .
  FILTER(LANG(?title) = "en")
  ?article schema:about ?item ;
           schema:isPartOf <https://en.wikipedia.org/> .
}
LIMIT 1
`;
    const sparqlUrl = `https://query.wikidata.org/sparql?format=json&query=${encodeURIComponent(sparql)}`;
    const sparqlRes = await fetch(sparqlUrl, {
      headers: {
        Accept: 'application/sparql-results+json',
        'User-Agent': 'AniMatch/1.0 (https://github.com/animatch-local; educational-dev)',
      },
    });

    if (!sparqlRes.ok) {
      throw new Error(`Wikidata lookup failed with status ${sparqlRes.status}`);
    }

    const sparqlData = (await sparqlRes.json()) as {
      results?: { bindings?: Array<{ title?: { value: string }; article?: { value: string } }> };
    };
    const binding = sparqlData.results?.bindings?.[0];
    const articleUrl = binding?.article?.value;
    const marker = '/wiki/';
    if (!articleUrl || !articleUrl.includes(marker)) {
      throw new NotFoundException(
        `No reliable Wikidata/Wikipedia match found for TMDB ${mediaType} ID ${tmdbId}. Try searching by free-text topic instead.`,
      );
    }

    const wikiTitle = decodeURIComponent(articleUrl.slice(articleUrl.indexOf(marker) + marker.length)).replace(
      /_/g,
      ' ',
    );

    const wikiParams = new URLSearchParams({
      action: 'query',
      format: 'json',
      prop: 'extracts|categories',
      exintro: 'true',
      explaintext: 'true',
      clshow: '!hidden',
      cllimit: '20',
      redirects: '1',
      titles: wikiTitle,
    });
    const wikiRes = await fetch(`https://en.wikipedia.org/w/api.php?${wikiParams.toString()}`, {
      headers: { 'User-Agent': 'AniMatch/1.0 (https://github.com/animatch-local; educational-dev)' },
    });

    if (!wikiRes.ok) {
      throw new Error(`Wikipedia lookup failed with status ${wikiRes.status}`);
    }

    const wikiData = (await wikiRes.json()) as {
      query?: {
        pages?: Record<
          string,
          { title?: string; extract?: string; missing?: string; categories?: Array<{ title: string }> }
        >;
      };
    };
    const page = Object.values(wikiData.query?.pages ?? {})[0];
    const plot = page?.extract?.replace(/\s+/g, ' ').trim();
    if (!plot || page?.missing) {
      throw new NotFoundException(
        `No Wikipedia plot summary available for TMDB ${mediaType} ID ${tmdbId}.`,
      );
    }

    const genres = (page.categories ?? [])
      .map((c) => c.title.replace(/^Category:/, '').trim())
      .filter((c) => !/^(Articles|CS1|Webarchive|Commons|Use |All |Pages )/i.test(c))
      .slice(0, 8);

    return {
      title: binding?.title?.value || page.title || wikiTitle,
      plot,
      genres,
    };
  }

  create(_createMovieDto: CreateMovieDto) {
    return 'This action adds a new movie';
  }

  findAll() {
    return 'This action returns all movies';
  }

  findOne(id: number) {
    return `This action returns a #${id} movie`;
  }

  update(id: number, _updateMovieDto: UpdateMovieDto) {
    return `This action updates a #${id} movie`;
  }

  remove(id: number) {
    return `This action removes a #${id} movie`;
  }
}
