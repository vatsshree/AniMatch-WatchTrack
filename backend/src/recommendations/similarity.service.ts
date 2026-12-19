import { Injectable } from '@nestjs/common';
import { EMBEDDING_DIMENSION } from '../common/constants';
import { RankedMatch } from '../common/types';

export interface RankableItem {
  id: number;
  title: string;
  synopsisRow?: number;
  themeRow?: number;
}

@Injectable()
export class SimilarityService {
  dotProduct(a: ArrayLike<number>, b: ArrayLike<number>): number {
    if (a.length !== b.length) {
      throw new Error(`Vector length mismatch: ${a.length} vs ${b.length}`);
    }
    let sum = 0;
    for (let i = 0; i < a.length; i++) {
      sum += a[i] * b[i];
    }
    return sum;
  }

  rankBySimilarity<T extends RankableItem>(params: {
    sourceSynopsis: Float32Array;
    sourceTheme?: Float32Array;
    candidates: T[];
    candidateVectors: Float32Array;
    dimension?: number;
    excludeId?: number;
    limit?: number;
  }): RankedMatch<T>[] {
    const {
      sourceSynopsis,
      sourceTheme,
      candidates,
      candidateVectors,
      dimension = EMBEDDING_DIMENSION,
      excludeId,
      limit = 5,
    } = params;

    const results: RankedMatch<T>[] = [];

    for (const item of candidates) {
      if (excludeId !== undefined && item.id === excludeId) {
        continue;
      }
      if (item.synopsisRow === undefined) {
        continue;
      }

      const synStart = item.synopsisRow * dimension;
      const synVec = candidateVectors.subarray(synStart, synStart + dimension);
      const synopsisScore = this.dotProduct(sourceSynopsis, synVec);

      let themeScore = 0;
      let score = synopsisScore;

      if (sourceTheme && item.themeRow !== undefined) {
        const themeStart = item.themeRow * dimension;
        const themeVec = candidateVectors.subarray(themeStart, themeStart + dimension);
        themeScore = this.dotProduct(sourceTheme, themeVec);
        score = 0.6 * synopsisScore + 0.4 * themeScore;
      }

      results.push({ item, score, synopsisScore, themeScore });
    }

    results.sort((a, b) => b.score - a.score);
    return results.slice(0, limit);
  }
}
