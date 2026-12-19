import { Module } from '@nestjs/common';
import { AnimeModule } from '../anime/anime.module';
import { EmbeddingsModule } from '../embeddings/embeddings.module';
import { MoviesModule } from '../movies/movies.module';
import { RecommendationsController } from './recommendations.controller';
import { RecommendationsService } from './recommendations.service';
import { SimilarityService } from './similarity.service';

@Module({
  imports: [EmbeddingsModule, MoviesModule, AnimeModule],
  controllers: [RecommendationsController],
  providers: [RecommendationsService, SimilarityService],
})
export class RecommendationsModule {}
