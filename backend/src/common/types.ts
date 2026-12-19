export interface AnimeRecord {
  id: number;
  source?: string;
  title: string;
  alternativeTitles?: string[];
  description: string;
  genres: string[];
  tags: string[];
  coverImage: string | null;
  rating: number | null;
  studio: string | null;
  isSynthetic?: boolean;
  themeText?: string;
  synopsisRow?: number;
  themeRow?: number;
  synopsisHash?: string;
  themeHash?: string;
}

export interface MovieRecord {
  id: number;
  source?: string;
  title: string;
  overview: string;
  genres: string[];
  posterPath: string | null;
  rating: number | null;
  isSynthetic?: boolean;
  themeText?: string;
  synopsisRow?: number;
  themeRow?: number;
  synopsisHash?: string;
  themeHash?: string;
}

export interface CatalogInputRecord {
  source: string;
  id: number;
  title: string;
  synopsis: string;
  genres?: string[];
  tags?: string[];
  themeText?: string;
  coverImage?: string | null;
  posterPath?: string | null;
  rating?: number | null;
  studio?: string | null;
}

export interface CatalogMetadata<T> {
  model: string;
  dimension: number;
  count: number;
  items: T[];
}

export interface RankedMatch<T> {
  item: T;
  score: number;
  synopsisScore: number;
  themeScore: number;
}

export interface AnimeSearchResult {
  id: number;
  title: string;
  coverImage: string | null;
  alternativeTitles?: string[];
}

export interface SimilarAnimeItem {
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
    textSource:
      'saved-index' | 'wikipedia' | 'anilist-description' | 'anilist-themes';
  };
  recommendations: SimilarAnimeItem[];
}
