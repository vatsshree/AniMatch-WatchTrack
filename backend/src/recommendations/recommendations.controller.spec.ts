import { BadRequestException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { AnimeService } from '../anime/anime.service';
import { EmbeddingsService } from '../embeddings/embeddings.service';
import { StorageService } from '../embeddings/storage.service';
import { MoviesService } from '../movies/movies.service';
import { RecommendationsController } from './recommendations.controller';
import { RecommendationsService } from './recommendations.service';
import { SimilarityService } from './similarity.service';

describe('RecommendationsController', () => {
  let controller: RecommendationsController;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [RecommendationsController],
      providers: [
        RecommendationsService,
        StorageService,
        SimilarityService,
        EmbeddingsService,
        MoviesService,
        AnimeService,
      ],
    }).compile();

    controller = module.get<RecommendationsController>(RecommendationsController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  it('rejects invalid animeId or limit', () => {
    expect(() => controller.getSimilarAnime(undefined, '5')).toThrow(BadRequestException);
    expect(() => controller.getSimilarAnime('abc', '5')).toThrow(BadRequestException);
    expect(() => controller.getSimilarAnime('1535', '0')).toThrow(BadRequestException);
    expect(() => controller.getSimilarAnime('1535', '99')).toThrow(BadRequestException);
    expect(() => controller.getBeyondAnime('abc', '5')).toThrow(BadRequestException);
    expect(() => controller.reverseDiscovery(undefined, 'movie', undefined, '5')).toThrow(
      BadRequestException,
    );
  });
});
