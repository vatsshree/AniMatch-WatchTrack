import { Module } from '@nestjs/common';
import { EmbeddingsService } from './embeddings.service';
import { StorageService } from './storage.service';

@Module({
  providers: [EmbeddingsService, StorageService],
  exports: [EmbeddingsService, StorageService],
})
export class EmbeddingsModule {}
