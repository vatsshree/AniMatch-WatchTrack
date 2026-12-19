import {
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { AnimeService } from '../anime/anime.service';
import {
  EMBEDDING_DIMENSION,
  DEFAULT_CLOUDFLARE_MODEL,
} from '../common/constants';
import { AnimeRecord, CatalogMetadata, MovieRecord } from '../common/types';
import { EmbeddingsService } from '../embeddings/embeddings.service';
import { StorageService, CatalogType } from '../embeddings/storage.service';
import { MoviesService } from '../movies/movies.service';
import { RecommendationsService } from './recommendations.service';
import { SimilarityService } from './similarity.service';

describe('RecommendationsService', () => {
  let service: RecommendationsService;
  let animeCatalog: {
    metadata: CatalogMetadata<AnimeRecord>;
    vectors: Float32Array;
  };
  let movieCatalog: {
    metadata: CatalogMetadata<MovieRecord>;
    vectors: Float32Array;
  };
  let movieCatalogAvailable: boolean;
  let catalogLoadCalls: CatalogType[];
  let optionalCatalogLoadCalls: CatalogType[];
  let storage: StorageService;
  let embeddings: {
    getModelName: jest.Mock<string, []>;
    embedBatch: jest.Mock<Promise<Float32Array[]>, [string[]]>;
    embedText: jest.Mock<Promise<Float32Array>, [string]>;
  };
  let anime: {
    resolveAnimeInput: jest.Mock;
    fetchCoverImagesByIds: jest.Mock<Promise<Map<number, string>>, [number[]]>;
  };
  let movies: {
    resolvePlotFromWikidataWikipedia: jest.Mock;
    fetchPosterPathsByIds: jest.Mock<Promise<Map<number, string>>, [number[]]>;
  };

  function makeCatalog<T>(items: T[]): CatalogMetadata<T> {
    return {
      model: DEFAULT_CLOUDFLARE_MODEL,
      dimension: EMBEDDING_DIMENSION,
      count: items.length,
      items,
    };
  }

  function unitVector(index: number): Float32Array {
    const vector = new Float32Array(EMBEDDING_DIMENSION);
    vector[index] = 1;
    return vector;
  }

  beforeEach(() => {
    const animeItems: AnimeRecord[] = [
      {
        id: 20,
        title: 'Naruto',
        description: 'Indexed synopsis',
        genres: ['Action'],
        tags: [],
        coverImage: null,
        rating: null,
        studio: null,
        synopsisRow: 0,
        themeRow: 1,
      },
      {
        id: 1535,
        title: 'Death Note',
        description: 'Candidate synopsis',
        genres: ['Thriller'],
        tags: [],
        coverImage: null,
        rating: null,
        studio: null,
        synopsisRow: 2,
      },
    ];
    const animeVectors = new Float32Array(EMBEDDING_DIMENSION * 3);
    animeVectors.set(unitVector(0), 0);
    animeVectors.set(unitVector(1), EMBEDDING_DIMENSION);
    animeVectors.set(unitVector(2), EMBEDDING_DIMENSION * 2);
    animeCatalog = {
      metadata: makeCatalog(animeItems),
      vectors: animeVectors,
    };

    const movieItems: MovieRecord[] = [
      {
        id: 100,
        title: 'Related movie',
        overview: 'Candidate synopsis',
        genres: ['Drama'],
        posterPath: null,
        rating: null,
        synopsisRow: 0,
      },
    ];
    const movieVectors = unitVector(0);
    movieCatalog = {
      metadata: makeCatalog(movieItems),
      vectors: movieVectors,
    };
    movieCatalogAvailable = true;
    catalogLoadCalls = [];
    optionalCatalogLoadCalls = [];

    storage = {
      loadCatalog: <T>(type: CatalogType) => {
        catalogLoadCalls.push(type);
        const catalog = type === 'anime' ? animeCatalog : movieCatalog;
        return {
          metadata: catalog.metadata as unknown as CatalogMetadata<T>,
          vectors: catalog.vectors,
        };
      },
      tryLoadCatalog: <T>(type: CatalogType) => {
        optionalCatalogLoadCalls.push(type);
        if (type === 'movies' && !movieCatalogAvailable) return null;
        const catalog = type === 'anime' ? animeCatalog : movieCatalog;
        return {
          metadata: catalog.metadata as unknown as CatalogMetadata<T>,
          vectors: catalog.vectors,
        };
      },
      getVectorAtRow: (
        vectors: Float32Array,
        row: number,
        dimension = EMBEDDING_DIMENSION,
      ) => vectors.subarray(row * dimension, (row + 1) * dimension),
    } as unknown as StorageService;

    embeddings = {
      getModelName: jest.fn(() => DEFAULT_CLOUDFLARE_MODEL),
      embedBatch: jest.fn(() =>
        Promise.resolve([unitVector(0), unitVector(1)]),
      ),
      embedText: jest.fn(() => Promise.resolve(unitVector(0))),
    };
    anime = {
      resolveAnimeInput: jest.fn(),
      fetchCoverImagesByIds: jest.fn(() =>
        Promise.resolve(new Map<number, string>()),
      ),
    };
    movies = {
      resolvePlotFromWikidataWikipedia: jest.fn(() =>
        Promise.resolve({
          title: 'Selected movie',
          plot: 'A plot summary with enough detail.',
          genres: [],
        }),
      ),
      fetchPosterPathsByIds: jest.fn(() =>
        Promise.resolve(new Map<number, string>()),
      ),
    };
    service = new RecommendationsService(
      storage,
      new SimilarityService(),
      embeddings as unknown as EmbeddingsService,
      movies as unknown as MoviesService,
      anime as unknown as AnimeService,
    );
  });

  it('reuses the indexed Naruto vectors without requesting an embedding', async () => {
    const result = await service.getSimilarAnime(20, 1);

    expect(result.source.id).toBe(20);
    expect(result.source.textSource).toBe('saved-index');
    expect(result.recommendations).toHaveLength(1);
    expect(embeddings.embedBatch).not.toHaveBeenCalled();
  });

  it('embeds an unindexed anime by its exact AniList ID and ranks saved candidates', async () => {
    anime.resolveAnimeInput.mockResolvedValue({
      anime: {
        id: 97940,
        title: 'Black Clover',
        description: 'A story about a boy born without magic.',
        genres: ['Action', 'Fantasy'],
        tags: ['Magic'],
        coverImage: null,
        rating: 8.0,
        studio: null,
      },
      synopsisText: 'Black Clover synopsis from Wikipedia.',
      themeText: 'Action, Fantasy, Magic',
      textSource: 'wikipedia',
    });

    const result = await service.getSimilarAnime(97940, 1);

    expect(anime.resolveAnimeInput).toHaveBeenCalledWith(97940);
    expect(embeddings.embedBatch).toHaveBeenCalledWith([
      'Black Clover synopsis from Wikipedia.',
      'Action, Fantasy, Magic',
    ]);
    expect(result.source.id).toBe(97940);
    expect(result.source.textSource).toBe('wikipedia');
    expect(result.recommendations).toHaveLength(1);
  });

  it('returns an explicit no-usable-text failure for a valid special', async () => {
    anime.resolveAnimeInput.mockRejectedValue(
      new UnprocessableEntityException(
        'No usable story or theme text is available.',
      ),
    );

    await expect(service.getSimilarAnime(87528)).rejects.toThrow(
      UnprocessableEntityException,
    );
    expect(embeddings.embedBatch).not.toHaveBeenCalled();
  });

  it('distinguishes an invalid AniList ID from a valid title without text', async () => {
    anime.resolveAnimeInput.mockResolvedValue(null);

    await expect(service.getSimilarAnime(99999999)).rejects.toThrow(
      NotFoundException,
    );
  });

  it('uses the same live anime seed path for Beyond Anime movie recommendations', async () => {
    anime.resolveAnimeInput.mockResolvedValue({
      anime: {
        id: 97940,
        title: 'Black Clover',
        description: 'Live synopsis',
        genres: ['Action'],
        tags: [],
        coverImage: null,
        rating: null,
        studio: null,
      },
      synopsisText: 'Live synopsis',
      textSource: 'anilist-description',
    });

    const result = await service.getBeyondAnime(97940, 1);

    expect(anime.resolveAnimeInput).toHaveBeenCalledWith(97940);
    expect(result.source.textSource).toBe('anilist-description');
    expect(result.movies).toHaveLength(1);
  });

  it('resolves movie Reverse Discovery without loading the movie catalog', async () => {
    movieCatalogAvailable = false;

    const result = await service.reverseDiscovery({ movieId: 123, limit: 1 });

    expect(catalogLoadCalls).toEqual(['anime']);
    expect(optionalCatalogLoadCalls).toEqual(['movies']);
    expect(movies.resolvePlotFromWikidataWikipedia).toHaveBeenCalledWith(
      123,
      'movie',
    );
    expect(result.source.mode).toBe('wikidata-wikipedia');
    expect(result.recommendations).toHaveLength(1);
  });

  it('resolves topic Reverse Discovery without loading the movie catalog', async () => {
    movieCatalogAvailable = false;

    const result = await service.reverseDiscovery({
      topic: 'space exploration',
      limit: 1,
    });

    expect(catalogLoadCalls).toEqual(['anime']);
    expect(optionalCatalogLoadCalls).toEqual([]);
    expect(embeddings.embedText).toHaveBeenCalledWith('space exploration');
    expect(result.source.mode).toBe('topic');
    expect(result.recommendations).toHaveLength(1);
  });

  it('keeps movie and topic Reverse Discovery working with no movie catalog files', async () => {
    const dataDirectory = fs.mkdtempSync(
      path.join(os.tmpdir(), 'animatch-reverse-'),
    );
    try {
      const localStorage = new StorageService(dataDirectory);
      const candidate: AnimeRecord = {
        id: 20,
        title: 'Naruto',
        description: 'Saved anime synopsis',
        genres: ['Action'],
        tags: [],
        coverImage: null,
        rating: null,
        studio: null,
        synopsisRow: 0,
      };
      localStorage.saveCatalog(
        'anime',
        [candidate],
        [unitVector(0)],
        DEFAULT_CLOUDFLARE_MODEL,
      );
      const localEmbeddings = {
        getModelName: () => DEFAULT_CLOUDFLARE_MODEL,
        embedText: jest.fn(() => Promise.resolve(unitVector(0))),
        embedBatch: jest.fn(() => Promise.resolve([unitVector(0)])),
      };
      const localMovies = {
        resolvePlotFromWikidataWikipedia: jest.fn(() =>
          Promise.resolve({
            title: 'Selected film',
            plot: 'A plot summary resolved for this test.',
            genres: [],
          }),
        ),
      };
      const localAnime = {
        fetchCoverImagesByIds: jest.fn(() =>
          Promise.resolve(new Map<number, string>()),
        ),
      };
      const localService = new RecommendationsService(
        localStorage,
        new SimilarityService(),
        localEmbeddings as unknown as EmbeddingsService,
        localMovies as unknown as MoviesService,
        localAnime as unknown as AnimeService,
      );

      expect(localStorage.hasExistingCatalog('movies')).toBe(false);
      const movieResult = await localService.reverseDiscovery({
        movieId: 123,
        limit: 1,
      });
      const topicResult = await localService.reverseDiscovery({
        topic: 'space exploration',
        limit: 1,
      });

      expect(movieResult.source.mode).toBe('wikidata-wikipedia');
      expect(topicResult.source.mode).toBe('topic');
      expect(movieResult.recommendations).toHaveLength(1);
      expect(topicResult.recommendations).toHaveLength(1);
    } finally {
      fs.rmSync(dataDirectory, { recursive: true, force: true });
    }
  });
});
