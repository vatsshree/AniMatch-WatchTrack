const API_BASE_URL = (
  import.meta.env.VITE_API_BASE_URL || 'http://localhost:3000'
).replace(/\/$/, '');

export interface AnimeSearchResult {
  id: number;
  title: string;
  coverImage: string | null;
  alternativeTitles?: string[];
}

export interface RecommendedAnimeItem {
  id: number;
  title: string;
  coverImage: string | null;
  genres: string[];
  score: number;
}

export interface SimilarAnimeResponse {
  source: {
    id: number;
    title: string;
    coverImage: string | null;
    genres: string[];
  };
  recommendations: RecommendedAnimeItem[];
}

export interface BeyondAnimeResponse {
  source: {
    id: number;
    title: string;
    coverImage: string | null;
    genres: string[];
  };
  movies: Array<{
    id: number;
    title: string;
    posterPath: string | null;
    genres: string[];
    score: number;
  }>;
  tvStatus: string;
}

export interface YouTubeVideoItem {
  videoId: string;
  title: string;
  thumbnail: string | null;
  channel: string;
}

export interface YouTubePagedResponse {
  query: string;
  topic?: string;
  count: number;
  nextPageToken: string | null;
  rankingMode?: 'semantic' | 'keyword';
  notice?: string;
  videos: YouTubeVideoItem[];
}

export interface MovieSearchResult {
  id: number;
  mediaType: 'movie' | 'tv';
  title: string;
  overview: string;
  posterPath: string | null;
  releaseDate: string | null;
  rating: number | null;
}

export interface ReverseDiscoveryResponse {
  source: {
    mode: 'tmdb' | 'indexed-movie' | 'wikidata-wikipedia' | 'topic';
    id?: number;
    mediaType?: 'movie' | 'tv';
    title: string;
  };
  recommendations: RecommendedAnimeItem[];
}

export class ApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function requestJson<T>(path: string): Promise<T> {
  const response = await fetch(`${API_BASE_URL}${path}`);
  if (!response.ok) {
    let message = `Request failed (${response.status})`;
    try {
      const body = (await response.json()) as { message?: string | string[] };
      if (Array.isArray(body.message)) {
        message = body.message.join(', ');
      } else if (body.message) {
        message = body.message;
      }
    } catch {
      // ignore JSON parse error on error response
    }
    throw new ApiError(response.status, message);
  }
  return (await response.json()) as T;
}

export function searchAnime(query: string, limit = 8) {
  const params = new URLSearchParams({ q: query, limit: String(limit) });
  return requestJson<{
    query: string;
    count: number;
    results: AnimeSearchResult[];
  }>(`/api/anime/search?${params.toString()}`);
}

export function getSimilarAnime(animeId: number, limit = 5) {
  const params = new URLSearchParams({
    animeId: String(animeId),
    limit: String(limit),
  });
  return requestJson<SimilarAnimeResponse>(
    `/api/recommendations/anime?${params.toString()}`,
  );
}

export function getBeyondAnime(animeId: number, limit = 5) {
  const params = new URLSearchParams({
    animeId: String(animeId),
    limit: String(limit),
  });
  return requestJson<BeyondAnimeResponse>(
    `/api/recommendations/beyond?${params.toString()}`,
  );
}

export function searchMovies(
  query: string,
  type: 'movie' | 'tv' | 'multi' = 'multi',
  limit = 8,
) {
  const params = new URLSearchParams({ q: query, type, limit: String(limit) });
  return requestJson<{
    query: string;
    type: string;
    count: number;
    results: MovieSearchResult[];
  }>(`/api/movies/search?${params.toString()}`);
}

export function getReverseDiscovery(params: {
  movieId?: number;
  mediaType?: 'movie' | 'tv';
  topic?: string;
  limit?: number;
}) {
  const qs = new URLSearchParams({ limit: String(params.limit ?? 5) });
  if (params.movieId !== undefined) {
    qs.set('movieId', String(params.movieId));
    qs.set('mediaType', params.mediaType ?? 'movie');
  } else if (params.topic) {
    qs.set('topic', params.topic);
  }
  return requestJson<ReverseDiscoveryResponse>(
    `/api/recommendations/reverse?${qs.toString()}`,
  );
}

export function getExploreVideos(
  animeId: number,
  pageToken?: string,
  limit = 20,
) {
  const qs = new URLSearchParams({
    animeId: String(animeId),
    limit: String(limit),
  });
  if (pageToken) qs.set('pageToken', pageToken);
  return requestJson<YouTubePagedResponse>(
    `/api/youtube/explore?${qs.toString()}`,
  );
}

export function getBeyondVideos(
  animeId: number,
  pageToken?: string,
  limit = 20,
) {
  const qs = new URLSearchParams({
    animeId: String(animeId),
    limit: String(limit),
  });
  if (pageToken) qs.set('pageToken', pageToken);
  return requestJson<YouTubePagedResponse>(
    `/api/youtube/beyond?${qs.toString()}`,
  );
}
