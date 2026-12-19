import {
  BadRequestException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { AnimeService } from '../anime/anime.service';
import {
  AnimeRecord,
  MovieRecord,
  SimilarAnimeResponse,
} from '../common/types';
import { EmbeddingsService } from '../embeddings/embeddings.service';
import { StorageService } from '../embeddings/storage.service';
import { MoviesService } from '../movies/movies.service';
import { SimilarityService } from './similarity.service';

interface AnimeSeed {
  anime: AnimeRecord;
  synopsisVector: Float32Array;
  themeVector?: Float32Array;
  textSource:
    'saved-index' | 'wikipedia' | 'anilist-description' | 'anilist-themes';
}

@Injectable()
export class RecommendationsService {
  constructor(
    private readonly storageService: StorageService,
    private readonly similarityService: SimilarityService,
    private readonly embeddingsService: EmbeddingsService,
    private readonly moviesService: MoviesService,
    private readonly animeService: AnimeService,
  ) {}

  private async resolveAnimeSeed(
    animeId: number,
    catalog: {
      metadata: { items: AnimeRecord[]; dimension: number };
      vectors: Float32Array;
    },
  ): Promise<AnimeSeed> {
    const savedAnime = catalog.metadata.items.find(
      (item) => item.id === animeId,
    );
    const savedSeed = (): AnimeSeed | null =>
      savedAnime?.synopsisRow === undefined
        ? null
        : {
            anime: savedAnime,
            synopsisVector: this.storageService.getVectorAtRow(
              catalog.vectors,
              savedAnime.synopsisRow,
              catalog.metadata.dimension,
            ),
            themeVector:
              savedAnime.themeRow !== undefined
                ? this.storageService.getVectorAtRow(
                    catalog.vectors,
                    savedAnime.themeRow,
                    catalog.metadata.dimension,
                  )
                : undefined,
            textSource: 'saved-index',
          };

    try {
      const liveAnime = await this.animeService.getAnimeById(animeId);
      if (!liveAnime) {
        const saved = savedSeed();
        if (saved) return saved;
        throw new NotFoundException(
          `Anime with AniList ID ${animeId} was not found.`,
        );
      }

      const resolved = await this.animeService.resolveAnimeInput(
        animeId,
        liveAnime,
      );
      if (!resolved) {
        throw new NotFoundException(
          `Anime with AniList ID ${animeId} was not found.`,
        );
      }

      const texts = [resolved.synopsisText];
      if (resolved.themeText) texts.push(resolved.themeText);
      const vectors = await this.embeddingsService.embedBatch(texts);
      return {
        anime: resolved.anime,
        synopsisVector: vectors[0],
        themeVector: resolved.themeText ? vectors[1] : undefined,
        textSource: resolved.textSource,
      };
    } catch (error) {
      const saved = savedSeed();
      if (saved) return saved;
      throw error;
    }
  }

  async getSimilarAnime(
    animeId: number,
    limit = 5,
  ): Promise<SimilarAnimeResponse> {
    const animeCatalog = this.storageService.loadCatalog<AnimeRecord>(
      'anime',
      this.embeddingsService.getModelName(),
    );
    const seed = await this.resolveAnimeSeed(animeId, animeCatalog);
    const matches = this.similarityService.rankBySimilarity({
      sourceSynopsis: seed.synopsisVector,
      sourceTheme: seed.themeVector,
      candidates: animeCatalog.metadata.items,
      candidateVectors: animeCatalog.vectors,
      dimension: animeCatalog.metadata.dimension,
      excludeId: seed.anime.id,
      limit,
    });

    const metadata = await this.animeService.fetchAnimeMetadataByIds(
      matches.map((match) => match.item.id),
    );

    return {
      source: {
        id: seed.anime.id,
        title: seed.anime.title,
        coverImage: seed.anime.coverImage,
        genres: seed.anime.genres,
        textSource: seed.textSource,
      },
      recommendations: matches.map((match) => {
        const liveMetadata = metadata.get(match.item.id);
        const liveGenres = liveMetadata?.genres.filter(Boolean) ?? [];
        return {
          id: match.item.id,
          title: match.item.title,
          coverImage:
            match.item.coverImage ?? liveMetadata?.coverImage ?? null,
          genres: liveGenres.length > 0 ? liveGenres : match.item.genres,
          score: Number(match.score.toFixed(4)),
        };
      }),
    };
  }

  async getBeyondAnime(animeId: number, limit = 5) {
    const model = this.embeddingsService.getModelName();
    const animeCatalog = this.storageService.loadCatalog<AnimeRecord>(
      'anime',
      model,
    );
    const movieCatalog = this.storageService.loadCatalog<MovieRecord>(
      'movies',
      model,
    );
    const seed = await this.resolveAnimeSeed(animeId, animeCatalog);
    const matches = this.similarityService.rankBySimilarity({
      sourceSynopsis: seed.synopsisVector,
      sourceTheme: seed.themeVector,
      candidates: movieCatalog.metadata.items,
      candidateVectors: movieCatalog.vectors,
      dimension: movieCatalog.metadata.dimension,
      limit,
    });

    const missingPosterIds = matches
      .filter((match) => !match.item.posterPath)
      .map((match) => match.item.id);
    const posters =
      await this.moviesService.fetchPosterPathsByIds(missingPosterIds);

    return {
      source: {
        id: seed.anime.id,
        title: seed.anime.title,
        coverImage: seed.anime.coverImage,
        genres: seed.anime.genres,
        textSource: seed.textSource,
      },
      movies: matches.map((match) => ({
        id: match.item.id,
        title: match.item.title,
        posterPath: match.item.posterPath ?? posters.get(match.item.id) ?? null,
        genres: match.item.genres,
        score: Number(match.score.toFixed(4)),
      })),
      tvStatus:
        'Saved catalog contains movies only; TV series are not indexed in the offline catalog.',
    };
  }

  async reverseDiscovery(params: {
    movieId?: number;
    mediaType?: 'movie' | 'tv';
    topic?: string;
    limit?: number;
  }) {
    const { movieId, mediaType = 'movie', topic, limit = 5 } = params;
    const model = this.embeddingsService.getModelName();
    const animeCatalog = this.storageService.loadCatalog<AnimeRecord>(
      'anime',
      model,
    );

    let sourceSynopsis: Float32Array;
    let sourceTheme: Float32Array | undefined;
    let sourceInfo: {
      mode: 'tmdb' | 'indexed-movie' | 'wikidata-wikipedia' | 'topic';
      id?: number;
      mediaType?: 'movie' | 'tv';
      title: string;
    };

    if (movieId !== undefined) {
      let tmdbDetails:
        | { title: string; overview: string; genres: string[] }
        | undefined;
      let tmdbError: unknown;
      try {
        tmdbDetails = await this.moviesService.getMediaDetails(
          movieId,
          mediaType,
        );
      } catch (error) {
        tmdbError = error;
      }

      let title = tmdbDetails?.title ?? `${mediaType} ${movieId}`;
      let synopsisText = tmdbDetails?.overview ?? '';
      let genres = tmdbDetails?.genres ?? [];
      let sourceMode: 'tmdb' | 'wikidata-wikipedia' = tmdbDetails?.overview
        ? 'tmdb'
        : 'wikidata-wikipedia';

      if (!synopsisText) {
        try {
          const wikipedia =
            await this.moviesService.resolvePlotFromWikidataWikipedia(
              movieId,
              mediaType,
            );
          synopsisText = wikipedia.plot.trim();
          if (genres.length === 0) {
            genres = wikipedia.genres;
          }
          if (!tmdbDetails) {
            title = wikipedia.title;
          }
          sourceMode = 'wikidata-wikipedia';
        } catch (error) {
          if (genres.length === 0) {
            if (!tmdbDetails && tmdbError) {
              throw new ServiceUnavailableException(
                `TMDB details and the Wikidata/Wikipedia fallback were unavailable for ${mediaType} ID ${movieId}.`,
              );
            }
            throw new UnprocessableEntityException(
              `No usable TMDB overview or Wikidata/Wikipedia description or themes are available for ${title}.`,
            );
          }
          sourceMode = 'tmdb';
        }
      }

      const themeText = genres.filter(Boolean).join(', ');
      if (!synopsisText && !themeText) {
        throw new UnprocessableEntityException(
          `No usable description or themes are available for ${title}.`,
        );
      }

      const texts = [synopsisText || `Genres: ${themeText}`];
      if (themeText) texts.push(themeText);
      const vectors = await this.embeddingsService.embedBatch(texts);
      sourceSynopsis = vectors[0];
      sourceTheme = themeText ? vectors[1] : undefined;
      sourceInfo = {
        mode: sourceMode,
        id: movieId,
        mediaType,
        title,
      };
    } else if (topic && topic.trim()) {
      const cleanTopic = topic.trim();
      sourceSynopsis = await this.embeddingsService.embedText(cleanTopic);
      sourceInfo = {
        mode: 'topic',
        title: cleanTopic,
      };
    } else {
      throw new BadRequestException('Provide either "movieId" or "topic"');
    }

    const matches = this.similarityService.rankBySimilarity({
      sourceSynopsis,
      sourceTheme,
      candidates: animeCatalog.metadata.items,
      candidateVectors: animeCatalog.vectors,
      dimension: animeCatalog.metadata.dimension,
      limit,
    });

    const metadata = await this.animeService.fetchAnimeMetadataByIds(
      matches.map((match) => match.item.id),
    );

    return {
      source: sourceInfo,
      recommendations: matches.map((match) => {
        const liveMetadata = metadata.get(match.item.id);
        const liveGenres = liveMetadata?.genres.filter(Boolean) ?? [];
        return {
          id: match.item.id,
          title: match.item.title,
          coverImage:
            match.item.coverImage ?? liveMetadata?.coverImage ?? null,
          genres: liveGenres.length > 0 ? liveGenres : match.item.genres,
          score: Number(match.score.toFixed(4)),
        };
      }),
    };
  }
}
