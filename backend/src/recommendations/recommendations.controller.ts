import { BadRequestException, Controller, Get, Query } from '@nestjs/common';
import { RecommendationsService } from './recommendations.service';

@Controller('recommendations')
export class RecommendationsController {
  constructor(private readonly recommendationsService: RecommendationsService) {}

  private parsePositiveInt(raw: string | undefined, name: string): number {
    if (!raw || !/^\d+$/.test(raw) || Number(raw) <= 0) {
      throw new BadRequestException(`Query parameter "${name}" must be a positive integer`);
    }
    return Number(raw);
  }

  private parseLimit(limitRaw?: string, defaultValue = 5): number {
    if (limitRaw === undefined) return defaultValue;
    if (!/^\d+$/.test(limitRaw)) {
      throw new BadRequestException('Query parameter "limit" must be an integer between 1 and 20');
    }
    const limit = Number(limitRaw);
    if (limit < 1 || limit > 20) {
      throw new BadRequestException('Query parameter "limit" must be an integer between 1 and 20');
    }
    return limit;
  }

  @Get('anime')
  getSimilarAnime(@Query('animeId') animeIdRaw?: string, @Query('limit') limitRaw?: string) {
    return this.recommendationsService.getSimilarAnime(
      this.parsePositiveInt(animeIdRaw, 'animeId'),
      this.parseLimit(limitRaw, 5),
    );
  }

  @Get('beyond')
  getBeyondAnime(@Query('animeId') animeIdRaw?: string, @Query('limit') limitRaw?: string) {
    return this.recommendationsService.getBeyondAnime(
      this.parsePositiveInt(animeIdRaw, 'animeId'),
      this.parseLimit(limitRaw, 5),
    );
  }

  @Get('reverse')
  reverseDiscovery(
    @Query('movieId') movieIdRaw?: string,
    @Query('mediaType') mediaType: 'movie' | 'tv' = 'movie',
    @Query('topic') topic?: string,
    @Query('limit') limitRaw?: string,
  ) {
    const limit = this.parseLimit(limitRaw, 5);
    if (mediaType !== 'movie' && mediaType !== 'tv') {
      throw new BadRequestException('Query parameter "mediaType" must be "movie" or "tv"');
    }

    if (movieIdRaw !== undefined) {
      return this.recommendationsService.reverseDiscovery({
        movieId: this.parsePositiveInt(movieIdRaw, 'movieId'),
        mediaType,
        limit,
      });
    }

    if (topic?.trim()) {
      return this.recommendationsService.reverseDiscovery({
        topic: topic.trim(),
        limit,
      });
    }

    throw new BadRequestException('Provide either "movieId" or "topic"');
  }
}
