import { BadRequestException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { YoutubeController } from './youtube.controller';
import { YoutubeService } from './youtube.service';

describe('YoutubeController', () => {
  let controller: YoutubeController;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [YoutubeController],
      providers: [
        {
          provide: YoutubeService,
          useValue: {
            exploreAnimeVideos: jest.fn(),
            getBeyondAnimeVideos: jest.fn(),
          },
        },
      ],
    }).compile();

    controller = module.get<YoutubeController>(YoutubeController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  it('rejects invalid animeId, limit, or mode', () => {
    expect(() => controller.getVideos('abc', 'explore', '10')).toThrow(
      BadRequestException,
    );
    expect(() => controller.getVideos('1535', 'invalid', '10')).toThrow(
      BadRequestException,
    );
    expect(() => controller.getVideos('1535', 'explore', '25')).toThrow(
      BadRequestException,
    );
  });
});
