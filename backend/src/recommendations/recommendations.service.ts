import {
  BadRequestException,
  Injectable,
  NotFoundException,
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
    if (savedAnime?.synopsisRow !== undefined) {
      return {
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
    }

    const resolved = await this.animeService.resolveAnimeInput(animeId);
    if (!resolved) {
      throw new NotFoundException(
        `Anime with AniList ID ${animeId} was not found.`,
      );
    }

    const texts = [resolved.synopsisText];
    if (resolved.themeText) {
      texts.push(resolved.themeText);
    }
    const vectors = await this.embeddingsService.embedBatch(texts);
    return {
      anime: resolved.anime,
      synopsisVector: vectors[0],
      themeVector: resolved.themeText ? vectors[1] : undefined,
      textSource: resolved.textSource,
    };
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

    const missingCoverIds = matches
      .filter((match) => !match.item.coverImage)
      .map((match) => match.item.id);
    if (!seed.anime.coverImage) {
      missingCoverIds.push(seed.anime.id);
    }
    const covers =
      await this.animeService.fetchCoverImagesByIds(missingCoverIds);

    return {
      source: {
        id: seed.anime.id,
        title: seed.anime.title,
        coverImage: seed.anime.coverImage ?? covers.get(seed.anime.id) ?? null,
        genres: seed.anime.genres,
        textSource: seed.textSource,
      },
      recommendations: matches.map((match) => ({
        id: match.item.id,
        title: match.item.title,
        coverImage: match.item.coverImage ?? covers.get(match.item.id) ?? null,
        genres: match.item.genres,
        score: Number(match.score.toFixed(4)),
      })),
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
      mode: 'indexed-movie' | 'wikidata-wikipedia' | 'topic';
      id?: number;
      mediaType?: 'movie' | 'tv';
      title: string;
    };

    if (movieId !== undefined) {
      const movieCatalog = this.storageService.tryLoadCatalog<MovieRecord>(
        'movies',
        model,
      );
      const indexedMovie =
        mediaType === 'movie'
          ? movieCatalog?.metadata.items.find((movie) => movie.id === movieId)
          : undefined;

      if (
        indexedMovie &&
        movieCatalog &&
        indexedMovie.synopsisRow !== undefined
      ) {
        sourceSynopsis = this.storageService.getVectorAtRow(
          movieCatalog.vectors,
          indexedMovie.synopsisRow,
          movieCatalog.metadata.dimension,
        );
        sourceTheme =
          indexedMovie.themeRow !== undefined
            ? this.storageService.getVectorAtRow(
                movieCatalog.vectors,
                indexedMovie.themeRow,
                movieCatalog.metadata.dimension,
              )
            : undefined;
        sourceInfo = {
          mode: 'indexed-movie',
          id: indexedMovie.id,
          mediaType: 'movie',
          title: indexedMovie.title,
        };
      } else {
        const resolved =
          await this.moviesService.resolvePlotFromWikidataWikipedia(
            movieId,
            mediaType,
          );
        sourceSynopsis = await this.embeddingsService.embedText(resolved.plot);
        if (resolved.genres.length > 0) {
          sourceTheme = await this.embeddingsService.embedText(
            resolved.genres.join(', '),
          );
        }
        sourceInfo = {
          mode: 'wikidata-wikipedia',
          id: movieId,
          mediaType,
          title: resolved.title,
        };
      }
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

    const missingCoverIds = matches
      .filter((match) => !match.item.coverImage)
      .map((match) => match.item.id);
    const covers =
      await this.animeService.fetchCoverImagesByIds(missingCoverIds);

    return {
      source: sourceInfo,
      recommendations: matches.map((match) => ({
        id: match.item.id,
        title: match.item.title,
        coverImage: match.item.coverImage ?? covers.get(match.item.id) ?? null,
        genres: match.item.genres,
        score: Number(match.score.toFixed(4)),
      })),
    };
  }
}
