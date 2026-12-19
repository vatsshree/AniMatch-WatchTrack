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
  let catalogLoadCalls: CatalogType[];
  let storage: StorageService;
  let embeddings: {
    getModelName: jest.Mock<string, []>;
    embedBatch: jest.Mock<Promise<Float32Array[]>, [string[]]>;
    embedText: jest.Mock<Promise<Float32Array>, [string]>;
  };
  let anime: {
    getAnimeById: jest.Mock;
    resolveAnimeInput: jest.Mock;
    fetchAnimeMetadataByIds: jest.Mock;
  };
  let movies: {
    getMediaDetails: jest.Mock;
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
    catalogLoadCalls = [];

    storage = {
      loadCatalog: <T>(type: CatalogType) => {
        catalogLoadCalls.push(type);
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
      getAnimeById: jest.fn(() =>
        Promise.resolve({
          id: 20,
          title: 'Naruto Live',
          description: 'Live AniList synopsis for Naruto.',
          genres: ['Action'],
          tags: ['Ninja'],
          coverImage: 'live-naruto-cover',
          rating: null,
          studio: null,
        }),
      ),
      resolveAnimeInput: jest.fn((_id: number, liveAnime: AnimeRecord) =>
        Promise.resolve({
          anime: liveAnime,
          synopsisText: liveAnime.description,
          themeText: [...liveAnime.genres, ...liveAnime.tags].join(', '),
          textSource: 'anilist-description',
        }),
      ),
      fetchAnimeMetadataByIds: jest.fn(() =>
        Promise.resolve(
          new Map([
            [
              1535,
              {
                coverImage: 'live-death-note-cover',
                genres: ['Psychological', 'Thriller'],
              },
            ],
          ]),
        ),
      ),
    };
    movies = {
      getMediaDetails: jest.fn(() =>
        Promise.resolve({
          title: 'TMDB selected movie',
          overview: 'A detailed synopsis from TMDB.',
          genres: ['Drama'],
        }),
      ),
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

  it('prefers live AniList metadata for indexed anime and embeds it', async () => {
    const result = await service.getSimilarAnime(20, 1);

    expect(result.source.id).toBe(20);
    expect(result.source.title).toBe('Naruto Live');
    expect(result.source.textSource).toBe('anilist-description');
    expect(result.recommendations).toHaveLength(1);
    expect(anime.getAnimeById).toHaveBeenCalledTimes(1);
    expect(anime.resolveAnimeInput).toHaveBeenCalledWith(
      20,
      expect.objectContaining({ title: 'Naruto Live' }),
    );
    expect(embeddings.embedBatch).toHaveBeenCalledWith([
      'Live AniList synopsis for Naruto.',
      'Action, Ninja',
    ]);
    expect(result.recommendations[0]).toMatchObject({
      coverImage: 'live-death-note-cover',
      genres: ['Psychological', 'Thriller'],
    });
  });

  it('embeds an unindexed anime by its exact AniList ID and ranks saved candidates', async () => {
    const liveAnime: AnimeRecord = {
      id: 97940,
      title: 'Black Clover',
      description: 'A story about a boy born without magic.',
      genres: ['Action', 'Fantasy'],
      tags: ['Magic'],
      coverImage: null,
      rating: 8.0,
      studio: null,
    };
    anime.getAnimeById.mockResolvedValue(liveAnime);
    anime.resolveAnimeInput.mockResolvedValue({
      anime: liveAnime,
      synopsisText: 'A story about a boy born without magic.',
      themeText: 'Action, Fantasy, Magic',
      textSource: 'anilist-description',
    });

    const result = await service.getSimilarAnime(97940, 1);

    expect(anime.getAnimeById).toHaveBeenCalledTimes(1);
    expect(anime.resolveAnimeInput).toHaveBeenCalledWith(97940, liveAnime);
    expect(embeddings.embedBatch).toHaveBeenCalledWith([
      'A story about a boy born without magic.',
      'Action, Fantasy, Magic',
    ]);
    expect(result.source.id).toBe(97940);
    expect(result.source.textSource).toBe('anilist-description');
    expect(result.recommendations).toHaveLength(1);
  });

  it('falls back to indexed vectors when live metadata lookup fails', async () => {
    anime.getAnimeById.mockRejectedValue(new Error('AniList unavailable'));

    const result = await service.getSimilarAnime(20, 1);

    expect(result.source.textSource).toBe('saved-index');
    expect(embeddings.embedBatch).not.toHaveBeenCalled();
  });

  it('falls back to indexed vectors when live embedding generation fails', async () => {
    embeddings.embedBatch.mockRejectedValue(new Error('Cloudflare unavailable'));

    const result = await service.getSimilarAnime(20, 1);

    expect(result.source.textSource).toBe('saved-index');
  });

  it('returns an explicit no-usable-text failure for an unindexed special', async () => {
    anime.getAnimeById.mockResolvedValue({
      id: 87528,
      title: 'Special',
      description: '',
      genres: [],
      tags: [],
      coverImage: null,
      rating: null,
      studio: null,
    });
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
    anime.getAnimeById.mockResolvedValue(null);

    await expect(service.getSimilarAnime(99999999)).rejects.toThrow(
      NotFoundException,
    );
  });

  it('uses the same live anime seed path for Beyond Anime movie recommendations', async () => {
    const liveAnime: AnimeRecord = {
      id: 97940,
      title: 'Black Clover',
      description: 'Live synopsis',
      genres: ['Action'],
      tags: [],
      coverImage: null,
      rating: null,
      studio: null,
    };
    anime.getAnimeById.mockResolvedValue(liveAnime);
    anime.resolveAnimeInput.mockResolvedValue({
      anime: liveAnime,
      synopsisText: 'Live synopsis',
      textSource: 'anilist-description',
    });

    const result = await service.getBeyondAnime(97940, 1);

    expect(anime.getAnimeById).toHaveBeenCalledTimes(1);
    expect(anime.resolveAnimeInput).toHaveBeenCalledWith(97940, liveAnime);
    expect(result.source.textSource).toBe('anilist-description');
    expect(result.movies).toHaveLength(1);
  });

  it('uses live TMDB details before movie catalog or Wikipedia data', async () => {
    const result = await service.reverseDiscovery({ movieId: 123, limit: 1 });

    expect(catalogLoadCalls).toEqual(['anime']);
    expect(movies.getMediaDetails).toHaveBeenCalledWith(
      123,
      'movie',
    );
    expect(movies.resolvePlotFromWikidataWikipedia).not.toHaveBeenCalled();
    expect(embeddings.embedBatch).toHaveBeenCalledWith([
      'A detailed synopsis from TMDB.',
      'Drama',
    ]);
    expect(result.source).toMatchObject({
      mode: 'tmdb',
      title: 'TMDB selected movie',
    });
    expect(result.recommendations).toHaveLength(1);
  });

  it('uses Wikipedia description when TMDB has no overview and keeps TMDB genres', async () => {
    movies.getMediaDetails.mockResolvedValue({
      title: 'TMDB selected movie',
      overview: '',
      genres: ['TMDB Drama'],
    });
    movies.resolvePlotFromWikidataWikipedia.mockResolvedValue({
      title: 'Wikipedia title',
      plot: 'A fallback description from Wikipedia.',
      genres: ['Wikipedia genre'],
    });

    const result = await service.reverseDiscovery({
      movieId: 123,
      mediaType: 'tv',
      limit: 1,
    });

    expect(movies.getMediaDetails).toHaveBeenCalledWith(123, 'tv');
    expect(movies.resolvePlotFromWikidataWikipedia).toHaveBeenCalledWith(
      123,
      'tv',
    );
    expect(embeddings.embedBatch).toHaveBeenCalledWith([
      'A fallback description from Wikipedia.',
      'TMDB Drama',
    ]);
    expect(result.source).toMatchObject({
      mode: 'wikidata-wikipedia',
      mediaType: 'tv',
      title: 'TMDB selected movie',
    });
  });

  it('uses available genres when both TMDB and Wikipedia lack a description', async () => {
    movies.getMediaDetails.mockResolvedValue({
      title: 'TMDB selected movie',
      overview: '',
      genres: ['Drama'],
    });
    movies.resolvePlotFromWikidataWikipedia.mockRejectedValue(
      new Error('Wikipedia is unavailable'),
    );

    const result = await service.reverseDiscovery({ movieId: 123, limit: 1 });

    expect(embeddings.embedBatch).toHaveBeenCalledWith([
      'Genres: Drama',
      'Drama',
    ]);
    expect(result.recommendations).toHaveLength(1);
  });

  it('returns a clear error when no description or themes can be resolved', async () => {
    movies.getMediaDetails.mockResolvedValue({
      title: 'TMDB selected movie',
      overview: '',
      genres: [],
    });
    movies.resolvePlotFromWikidataWikipedia.mockResolvedValue({
      title: 'TMDB selected movie',
      plot: '',
      genres: [],
    });

    await expect(
      service.reverseDiscovery({ movieId: 123, limit: 1 }),
    ).rejects.toThrow(UnprocessableEntityException);
    expect(embeddings.embedBatch).not.toHaveBeenCalled();
  });

  it('resolves topic Reverse Discovery without loading the movie catalog', async () => {
    const result = await service.reverseDiscovery({
      topic: 'space exploration',
      limit: 1,
    });

    expect(catalogLoadCalls).toEqual(['anime']);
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
        getMediaDetails: jest.fn(() =>
          Promise.resolve({
            title: 'Selected film',
            overview: 'A TMDB description for this test.',
            genres: ['Drama'],
          }),
        ),
        resolvePlotFromWikidataWikipedia: jest.fn(() =>
          Promise.resolve({
            title: 'Selected film',
            plot: 'A plot summary resolved for this test.',
            genres: [],
          }),
        ),
      };
      const localAnime = {
        getAnimeById: jest.fn(),
        resolveAnimeInput: jest.fn(),
        fetchAnimeMetadataByIds: jest.fn(() =>
          Promise.resolve(new Map()),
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

      expect(movieResult.source.mode).toBe('tmdb');
      expect(topicResult.source.mode).toBe('topic');
      expect(movieResult.recommendations).toHaveLength(1);
      expect(topicResult.recommendations).toHaveLength(1);
    } finally {
      fs.rmSync(dataDirectory, { recursive: true, force: true });
    }
  });
});
