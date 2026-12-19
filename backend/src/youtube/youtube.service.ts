import {
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { AnimeService } from '../anime/anime.service';
import { AnimeRecord } from '../common/types';
import { loadEnvFile } from '../common/utils';
import { EmbeddingsService } from '../embeddings/embeddings.service';
import { SimilarityService } from '../recommendations/similarity.service';
import { QueryBuilderService } from './query-builder.service';
import {
  RankedVideo,
  VideoFilterService,
  YouTubeVideoItem,
} from './video-filter.service';

interface YouTubeSearchResponse {
  nextPageToken?: string;
  items?: Array<{
    id?: { videoId?: string };
    snippet?: {
      title?: string;
      description?: string;
      channelTitle?: string;
      thumbnails?: {
        high?: { url?: string };
        medium?: { url?: string };
        default?: { url?: string };
      };
    };
  }>;
  error?: {
    message?: string;
  };
}

export interface YouTubePagedResult {
  query: string;
  topic?: string;
  count: number;
  nextPageToken: string | null;
  rankingMode?: 'semantic' | 'keyword';
  notice?: string;
  videos: Array<{
    videoId: string;
    title: string;
    thumbnail: string | null;
    channel: string;
  }>;
}

@Injectable()
export class YoutubeService {
  constructor(
    private readonly animeService: AnimeService,
    private readonly embeddingsService: EmbeddingsService,
    private readonly similarityService: SimilarityService,
    private readonly queryBuilder: QueryBuilderService,
    private readonly videoFilter: VideoFilterService,
  ) {}

  private getApiKey(): string {
    loadEnvFile();
    const key = process.env.YOUTUBE_API_KEY;
    if (!key || key === 'your_youtube_data_api_key') {
      throw new ServiceUnavailableException(
        'YouTube search is not configured on the backend.',
      );
    }
    return key;
  }

  async searchVideos(
    query: string,
    maxResults = 20,
    pageToken?: string,
  ): Promise<{ videos: YouTubeVideoItem[]; nextPageToken: string | null }> {
    const apiKey = this.getApiKey();
    const capped = Math.min(Math.max(1, maxResults), 20);
    const url = new URL('https://www.googleapis.com/youtube/v3/search');
    url.searchParams.set('part', 'snippet');
    url.searchParams.set('type', 'video');
    url.searchParams.set('videoEmbeddable', 'true');
    url.searchParams.set('maxResults', String(capped));
    url.searchParams.set('q', query);
    url.searchParams.set('key', apiKey);
    if (pageToken) {
      url.searchParams.set('pageToken', pageToken);
    }

    let response: Response;
    try {
      response = await fetch(url.toString(), {
        signal: AbortSignal.timeout(8000),
      });
    } catch {
      throw new ServiceUnavailableException(
        'YouTube could not be reached. Please try again later.',
      );
    }
    if (!response.ok) {
      const message =
        response.status === 403 || response.status === 429
          ? 'YouTube quota or access limit reached. Please try again later.'
          : `YouTube search failed with status ${response.status}.`;
      throw new ServiceUnavailableException(message);
    }

    const payload = (await response.json()) as YouTubeSearchResponse;
    if (payload.error?.message) {
      throw new ServiceUnavailableException(
        'YouTube could not complete this search. Check the API quota and access settings.',
      );
    }

    const videos: YouTubeVideoItem[] = (payload.items ?? [])
      .filter((item) => Boolean(item.id?.videoId))
      .map((item) => ({
        videoId: item.id!.videoId!,
        title: item.snippet?.title ?? '',
        thumbnail:
          item.snippet?.thumbnails?.high?.url ??
          item.snippet?.thumbnails?.medium?.url ??
          item.snippet?.thumbnails?.default?.url ??
          null,
        channel: item.snippet?.channelTitle ?? '',
        description: item.snippet?.description ?? '',
      }));

    return {
      videos,
      nextPageToken: payload.nextPageToken ?? null,
    };
  }

  private async getAnime(animeId: number): Promise<AnimeRecord> {
    const anime = await this.animeService.getAnimeById(animeId);
    if (!anime) {
      throw new NotFoundException(
        `Anime with AniList ID ${animeId} was not found.`,
      );
    }
    return anime;
  }

  async exploreAnimeVideos(
    animeId: number,
    maxResults = 20,
    pageToken?: string,
  ): Promise<YouTubePagedResult> {
    const anime = await this.getAnime(animeId);
    const query = this.queryBuilder.buildExploreQuery(anime);
    const result = await this.searchVideos(query, maxResults, pageToken);
    const videos = this.videoFilter.filterExploreVideos(result.videos);

    return {
      query,
      count: videos.length,
      nextPageToken: result.nextPageToken,
      videos: videos.map((video) => this.toPublicVideo(video)),
    };
  }

  async getBeyondAnimeVideos(
    animeId: number,
    maxResults = 20,
    pageToken?: string,
  ): Promise<YouTubePagedResult> {
    const anime = await this.getAnime(animeId);
    const beyondQuery = this.queryBuilder.buildBeyondAnimeQuery(anime);
    if (!beyondQuery.topic) {
      return {
        query: '',
        topic: '',
        count: 0,
        nextPageToken: null,
        rankingMode: 'keyword',
        notice:
          'AniList did not provide enough story or theme information to build a real-world video search.',
        videos: [],
      };
    }

    const result = await this.searchVideos(
      beyondQuery.query,
      maxResults,
      pageToken,
    );
    const ranked = this.videoFilter.rankRealWorldVideos(
      result.videos,
      beyondQuery.topics,
      this.getAnimeTitles(anime),
    );
    const reranked = await this.rerankVideos(ranked, beyondQuery.topic);

    return {
      query: beyondQuery.query,
      topic: beyondQuery.topic,
      count: reranked.videos.length,
      nextPageToken: result.nextPageToken,
      rankingMode: reranked.mode,
      notice: reranked.notice,
      videos: reranked.videos.map(({ video }) => this.toPublicVideo(video)),
    };
  }

  private async rerankVideos(
    ranked: RankedVideo[],
    topic: string,
  ): Promise<{
    videos: RankedVideo[];
    mode: 'semantic' | 'keyword';
    notice?: string;
  }> {
    if (ranked.length === 0) {
      return { videos: ranked, mode: 'keyword' };
    }

    try {
      const inputs = [
        topic,
        ...ranked.map(({ video }) =>
          `${video.title}. ${video.description.slice(0, 800)}. ${video.channel}`.slice(
            0,
            1000,
          ),
        ),
      ];
      const vectors = await this.embeddingsService.embedBatch(inputs);
      const topicVector = vectors[0];
      const videos = ranked
        .map((item, index) => {
          const semanticScore = this.similarityService.dotProduct(
            topicVector,
            vectors[index + 1],
          );
          const lexicalScore = item.relevance / (item.relevance + 5);
          return {
            ...item,
            relevance: semanticScore * 0.7 + lexicalScore * 0.3,
          };
        })
        .sort((a, b) => b.relevance - a.relevance);
      return { videos, mode: 'semantic' };
    } catch {
      return {
        videos: ranked,
        mode: 'keyword',
        notice:
          'Semantic ranking is temporarily unavailable; results are ordered by topic and educational relevance.',
      };
    }
  }

  private getAnimeTitles(anime: AnimeRecord): string[] {
    return [anime.title, ...(anime.alternativeTitles ?? [])].filter(Boolean);
  }

  private toPublicVideo(video: YouTubeVideoItem) {
    return {
      videoId: video.videoId,
      title: video.title,
      thumbnail: video.thumbnail,
      channel: video.channel,
    };
  }
}
