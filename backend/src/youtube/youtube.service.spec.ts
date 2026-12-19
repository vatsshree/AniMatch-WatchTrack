import { NotFoundException } from '@nestjs/common';
import { AnimeRecord } from '../common/types';
import { AnimeService } from '../anime/anime.service';
import { EmbeddingsService } from '../embeddings/embeddings.service';
import { SimilarityService } from '../recommendations/similarity.service';
import { QueryBuilderService } from './query-builder.service';
import { VideoFilterService } from './video-filter.service';
import { YoutubeService } from './youtube.service';

describe('YoutubeService', () => {
  let service: YoutubeService;
  let animeService: { getAnimeById: jest.Mock };
  let embeddings: { embedBatch: jest.Mock };

  const selectedAnime: AnimeRecord = {
    id: 204,
    title: 'Dandadan',
    alternativeTitles: ['ダンダダン'],
    description:
      'Students investigate ghosts, aliens and unexplained phenomena.',
    genres: ['Action', 'Supernatural'],
    tags: ['Urban Legends', 'Paranormal'],
    coverImage: null,
    rating: null,
    studio: null,
  };

  beforeEach(() => {
    animeService = { getAnimeById: jest.fn().mockResolvedValue(selectedAnime) };
    embeddings = {
      embedBatch: jest.fn((texts: string[]) =>
        Promise.resolve(texts.map(() => new Float32Array(384).fill(1))),
      ),
    };
    service = new YoutubeService(
      animeService as unknown as AnimeService,
      embeddings as unknown as EmbeddingsService,
      new SimilarityService(),
      new QueryBuilderService(),
      new VideoFilterService(),
    );
  });

  it('resolves an unindexed anime by its exact AniList ID without using catalog storage', async () => {
    const search = jest.spyOn(service, 'searchVideos').mockResolvedValue({
      videos: [],
      nextPageToken: null,
    });

    await service.exploreAnimeVideos(204);

    expect(animeService.getAnimeById).toHaveBeenCalledWith(204);
    expect(search).toHaveBeenCalledWith(
      expect.stringContaining('"Dandadan"'),
      20,
      undefined,
    );
    expect(embeddings.embedBatch).not.toHaveBeenCalled();
  });

  it('extracts title-free real-world topics and semantically reranks a bounded candidate page', async () => {
    const search = jest.spyOn(service, 'searchVideos').mockResolvedValue({
      videos: [
        {
          videoId: 'v1',
          title: 'Urban legends and paranormal investigations documentary',
          thumbnail: null,
          channel: 'History Education',
          description: 'An educational history of urban legends.',
        },
        {
          videoId: 'v2',
          title: 'Dandadan anime AMV urban legends',
          thumbnail: null,
          channel: 'Fan edits',
          description: 'Anime music video edit.',
        },
      ],
      nextPageToken: 'next',
    });

    const result = await service.getBeyondAnimeVideos(204, 20);

    expect(search).toHaveBeenCalledTimes(1);
    expect(search.mock.calls[0][0]).not.toContain('Dandadan');
    expect(search.mock.calls[0][1]).toBe(20);
    expect(embeddings.embedBatch).toHaveBeenCalledTimes(1);
    expect(result.topic).toContain('urban legends');
    expect(result.rankingMode).toBe('semantic');
    expect(result.videos.map((video) => video.videoId)).toEqual(['v1']);
    expect(result.nextPageToken).toBe('next');
  });

  it('continues with keyword ordering and returns a notice when semantic ranking is unavailable', async () => {
    jest.spyOn(service, 'searchVideos').mockResolvedValue({
      videos: [
        {
          videoId: 'v1',
          title: 'Paranormal investigation documentary',
          thumbnail: null,
          channel: 'Education',
          description: 'Urban legends in modern culture.',
        },
      ],
      nextPageToken: null,
    });
    embeddings.embedBatch.mockRejectedValue(new Error('provider unavailable'));

    const result = await service.getBeyondAnimeVideos(204, 20);

    expect(result.rankingMode).toBe('keyword');
    expect(result.notice).toContain(
      'Semantic ranking is temporarily unavailable',
    );
    expect(result.videos).toHaveLength(1);
  });

  it('distinguishes an invalid AniList ID without attempting a YouTube request', async () => {
    animeService.getAnimeById.mockResolvedValue(null);
    const search = jest.spyOn(service, 'searchVideos');

    await expect(service.exploreAnimeVideos(999)).rejects.toThrow(
      NotFoundException,
    );
    expect(search).not.toHaveBeenCalled();
  });
});
