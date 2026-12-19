import { Module } from '@nestjs/common';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { AnimeModule } from './anime/anime.module';
import { MoviesModule } from './movies/movies.module';
import { YoutubeModule } from './youtube/youtube.module';
import { EmbeddingsModule } from './embeddings/embeddings.module';
import { RecommendationsModule } from './recommendations/recommendations.module';

@Module({
  imports: [AnimeModule, MoviesModule, YoutubeModule, EmbeddingsModule, RecommendationsModule],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
