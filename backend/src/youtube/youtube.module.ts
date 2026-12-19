import { Module } from '@nestjs/common';
import { AnimeModule } from '../anime/anime.module';
import { EmbeddingsModule } from '../embeddings/embeddings.module';
import { SimilarityService } from '../recommendations/similarity.service';
import { QueryBuilderService } from './query-builder.service';
import { VideoFilterService } from './video-filter.service';
import { YoutubeController } from './youtube.controller';
import { YoutubeService } from './youtube.service';

@Module({
  imports: [AnimeModule, EmbeddingsModule],
  controllers: [YoutubeController],
  providers: [
    YoutubeService,
    QueryBuilderService,
    VideoFilterService,
    SimilarityService,
  ],
})
export class YoutubeModule {}
