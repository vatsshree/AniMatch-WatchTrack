import { BadRequestException, Controller, Get, Query } from '@nestjs/common';
import { YoutubeService } from './youtube.service';

@Controller('youtube')
export class YoutubeController {
  constructor(private readonly youtubeService: YoutubeService) {}

  private parseAnimeId(animeIdRaw?: string): number {
    if (!animeIdRaw || !/^\d+$/.test(animeIdRaw) || Number(animeIdRaw) <= 0) {
      throw new BadRequestException('Query parameter "animeId" must be a positive integer');
    }
    return Number(animeIdRaw);
  }

  private parseLimit(limitRaw?: string): number {
    if (limitRaw === undefined) return 20;
    if (!/^\d+$/.test(limitRaw)) {
      throw new BadRequestException('Query parameter "limit" must be an integer between 1 and 20');
    }
    const limit = Number(limitRaw);
    if (limit < 1 || limit > 20) {
      throw new BadRequestException('Query parameter "limit" must be an integer between 1 and 20');
    }
    return limit;
  }

  @Get('videos')
  getVideos(
    @Query('animeId') animeIdRaw?: string,
    @Query('mode') mode = 'explore',
    @Query('limit') limitRaw?: string,
    @Query('pageToken') pageToken?: string,
  ) {
    const animeId = this.parseAnimeId(animeIdRaw);
    const limit = this.parseLimit(limitRaw);

    if (mode === 'beyond') {
      return this.youtubeService.getBeyondAnimeVideos(animeId, limit, pageToken);
    }
    if (mode === 'explore') {
      return this.youtubeService.exploreAnimeVideos(animeId, limit, pageToken);
    }
    throw new BadRequestException('Query parameter "mode" must be "explore" or "beyond"');
  }

  @Get('explore')
  exploreVideos(
    @Query('animeId') animeIdRaw?: string,
    @Query('limit') limitRaw?: string,
    @Query('pageToken') pageToken?: string,
  ) {
    return this.youtubeService.exploreAnimeVideos(
      this.parseAnimeId(animeIdRaw),
      this.parseLimit(limitRaw),
      pageToken,
    );
  }

  @Get('beyond')
  beyondVideos(
    @Query('animeId') animeIdRaw?: string,
    @Query('limit') limitRaw?: string,
    @Query('pageToken') pageToken?: string,
  ) {
    return this.youtubeService.getBeyondAnimeVideos(
      this.parseAnimeId(animeIdRaw),
      this.parseLimit(limitRaw),
      pageToken,
    );
  }
}
