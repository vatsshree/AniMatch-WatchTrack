import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { EMBEDDING_DIMENSION } from '../common/constants';
import { normalizeVector } from '../common/utils';
import { StorageService } from '../embeddings/storage.service';
import { SimilarityService } from './similarity.service';

describe('SimilarityService & StorageService', () => {
  const similarity = new SimilarityService();

  it('computes exact dot product on known normalized vectors', () => {
    const a = normalizeVector([3, 4, 0]);
    const b = normalizeVector([3, 4, 0]);
    const c = normalizeVector([-4, 3, 0]);

    expect(similarity.dotProduct(a, b)).toBeCloseTo(1.0, 5);
    expect(similarity.dotProduct(a, c)).toBeCloseTo(0.0, 5);
  });

  it('ranks candidates by similarity and excludes source ID', () => {
    const v1 = new Float32Array(EMBEDDING_DIMENSION);
    v1[0] = 1;
    const v2 = new Float32Array(EMBEDDING_DIMENSION);
    v2[0] = 0.8;
    v2[1] = 0.6;
    const v3 = new Float32Array(EMBEDDING_DIMENSION);
    v3[1] = 1;

    const combined = new Float32Array(3 * EMBEDDING_DIMENSION);
    combined.set(v1, 0);
    combined.set(v2, EMBEDDING_DIMENSION);
    combined.set(v3, 2 * EMBEDDING_DIMENSION);

    const candidates = [
      { id: 1, title: 'Source', synopsisRow: 0 },
      { id: 2, title: 'Close Match', synopsisRow: 1 },
      { id: 3, title: 'Orthogonal', synopsisRow: 2 },
    ];

    const ranked = similarity.rankBySimilarity({
      sourceSynopsis: v1,
      candidates,
      candidateVectors: combined,
      excludeId: 1,
      limit: 5,
    });

    expect(ranked).toHaveLength(2);
    expect(ranked[0].item.title).toBe('Close Match');
    expect(ranked[0].score).toBeCloseTo(0.8, 5);
    expect(ranked[1].item.title).toBe('Orthogonal');
    expect(ranked[1].score).toBeCloseTo(0.0, 5);
  });

  it('preserves title-to-vector mapping when saving and reloading', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'animatch-test-'));
    const dataDir = path.join(tmpDir, 'data');
    fs.mkdirSync(dataDir);

    const originalCwd = process.cwd();
    fs.writeFileSync(path.join(tmpDir, 'package.json'), '{}');
    process.chdir(tmpDir);

    try {
      const storage = new StorageService();
      const vecA = new Float32Array(EMBEDDING_DIMENSION);
      vecA[0] = 1;
      const vecB = new Float32Array(EMBEDDING_DIMENSION);
      vecB[1] = 1;

      storage.saveCatalog(
        'anime',
        [
          { id: 10, title: 'Alpha', synopsisRow: 0 },
          { id: 20, title: 'Beta', synopsisRow: 1 },
        ],
        [vecA, vecB],
        'test-model',
      );

      const loaded = storage.loadCatalog<{ id: number; title: string; synopsisRow: number }>('anime');
      expect(loaded.metadata.count).toBe(2);
      expect(loaded.metadata.items[1].title).toBe('Beta');

      const reloadedB = storage.getVectorAtRow(loaded.vectors, loaded.metadata.items[1].synopsisRow);
      expect(reloadedB[1]).toBeCloseTo(1, 5);
      expect(reloadedB[0]).toBeCloseTo(0, 5);
    } finally {
      process.chdir(originalCwd);
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
