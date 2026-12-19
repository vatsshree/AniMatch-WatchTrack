import { BadRequestException, Controller, Get, Query } from '@nestjs/common';
import { MoviesService } from './movies.service';

@Controller('movies')
export class MoviesController {
  constructor(private readonly moviesService: MoviesService) {}

  @Get('search')
  async search(
    @Query('q') q?: string,
    @Query('type') type: 'movie' | 'tv' | 'multi' = 'multi',
    @Query('limit') limitRaw?: string,
  ) {
    const query = q?.trim();
    if (!query) {
      throw new BadRequestException('Query parameter "q" is required');
    }

    if (type !== 'movie' && type !== 'tv' && type !== 'multi') {
      throw new BadRequestException('Query parameter "type" must be "movie", "tv", or "multi"');
    }

    let limit = 10;
    if (limitRaw !== undefined) {
      if (!/^\d+$/.test(limitRaw)) {
        throw new BadRequestException('Query parameter "limit" must be an integer between 1 and 20');
      }
      limit = Number(limitRaw);
      if (limit < 1 || limit > 20) {
        throw new BadRequestException('Query parameter "limit" must be an integer between 1 and 20');
      }
    }

    const results = await this.moviesService.searchMediaList(query, type, limit);
    return { query, type, count: results.length, results };
  }
}
