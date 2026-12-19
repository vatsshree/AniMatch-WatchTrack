import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { EMBEDDING_DIMENSION } from '../common/constants';
import { StorageService } from './storage.service';

describe('StorageService', () => {
  let dataDirectory: string;
  let storage: StorageService & { interruptPublication?: boolean };

  class InterruptingStorageService extends StorageService {
    interruptPublication = false;

    protected publishManifest(
      temporaryPath: string,
      manifestPath: string,
    ): void {
      if (this.interruptPublication) {
        throw new Error('simulated interruption before snapshot switch');
      }
      super.publishManifest(temporaryPath, manifestPath);
    }
  }

  const record = (title: string, synopsisRow = 0) => ({
    id: 1,
    title,
    synopsisRow,
  });
  const vectors = () => [new Float32Array(EMBEDDING_DIMENSION).fill(1)];

  beforeEach(() => {
    dataDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'animatch-storage-'));
    storage = new InterruptingStorageService(dataDirectory);
  });

  afterEach(() => {
    fs.rmSync(dataDirectory, { recursive: true, force: true });
    jest.restoreAllMocks();
  });

  it('rejects incompatible models and invalid row mappings before ranking', () => {
    storage.saveCatalog(
      'anime',
      [record('Indexed anime')],
      vectors(),
      'model-a',
    );

    expect(() => storage.loadCatalog('anime', 'model-b')).toThrow(
      'Catalog model mismatch',
    );
    expect(() =>
      storage.saveCatalog(
        'anime',
        [record('Bad row', 1)],
        vectors(),
        'model-a',
      ),
    ).toThrow('Invalid synopsisRow mapping');

    const manifest = JSON.parse(
      fs.readFileSync(path.join(dataDirectory, 'anime.catalog.json'), 'utf8'),
    ) as { files: { json: string } };
    const metadataPath = path.join(dataDirectory, manifest.files.json);
    const metadata = JSON.parse(fs.readFileSync(metadataPath, 'utf8')) as {
      dimension: number;
      items: Array<{ synopsisRow: number }>;
    };
    metadata.items[0].synopsisRow = 1;
    fs.writeFileSync(metadataPath, JSON.stringify(metadata), 'utf8');
    expect(() => storage.loadCatalog('anime')).toThrow(
      'Invalid synopsisRow mapping',
    );

    metadata.items[0].synopsisRow = 0;
    metadata.dimension = 128;
    fs.writeFileSync(metadataPath, JSON.stringify(metadata), 'utf8');
    expect(() => storage.loadCatalog('anime')).toThrow(
      'Invalid catalog dimension',
    );
  });

  it('switches to a complete refreshed snapshot after a successful publish', () => {
    storage.saveCatalog(
      'anime',
      [record('Previous snapshot')],
      vectors(),
      'model-a',
    );
    storage.saveCatalog(
      'anime',
      [record('Refreshed snapshot')],
      vectors(),
      'model-a',
    );

    const active = storage.loadCatalog<{ title: string; synopsisRow: number }>(
      'anime',
      'model-a',
    );
    expect(active.metadata.items[0].title).toBe('Refreshed snapshot');
  });

  it('keeps the previous matching snapshot active if publishing a refresh is interrupted', () => {
    storage.saveCatalog(
      'anime',
      [record('Previous snapshot')],
      vectors(),
      'model-a',
    );
    storage.interruptPublication = true;

    expect(() =>
      storage.saveCatalog(
        'anime',
        [record('Incomplete snapshot')],
        vectors(),
        'model-a',
      ),
    ).toThrow('simulated interruption');
    storage.interruptPublication = false;

    const active = storage.loadCatalog<{ title: string; synopsisRow: number }>(
      'anime',
      'model-a',
    );
    expect(active.metadata.items[0].title).toBe('Previous snapshot');
    expect(active.vectors).toHaveLength(EMBEDDING_DIMENSION);
  });
});
