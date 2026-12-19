import { BadRequestException, Controller, Get, Query } from '@nestjs/common';
import { AnimeService } from './anime.service';

@Controller('anime')
export class AnimeController {
  constructor(private readonly animeService: AnimeService) {}

  @Get('search')
  async search(@Query('q') q?: string, @Query('limit') limitRaw?: string) {
    const query = q?.trim();
    if (!query) {
      throw new BadRequestException('Query parameter "q" is required');
    }

    let limit = 10;
    if (limitRaw !== undefined) {
      if (!/^\d+$/.test(limitRaw)) {
        throw new BadRequestException('Query parameter "limit" must be a positive integer');
      }
      limit = Number(limitRaw);
      if (limit < 1 || limit > 20) {
        throw new BadRequestException('Query parameter "limit" must be between 1 and 20');
      }
    }

    const results = await this.animeService.searchAnimeList(query, limit);
    return { query, count: results.length, results };
  }
}
