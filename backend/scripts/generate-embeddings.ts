import * as fs from 'fs';
import { DEFAULT_CLOUDFLARE_MODEL } from '../src/common/constants';
import { AnimeRecord, CatalogInputRecord, MovieRecord } from '../src/common/types';
import { hashText, loadEnvFile } from '../src/common/utils';
import { EmbeddingsService } from '../src/embeddings/embeddings.service';
import { StorageService } from '../src/embeddings/storage.service';
import { fetchWikidataCatalog } from './update-dataset';

interface SyncStats {
  beforeCount: number;
  afterCount: number;
  generatedVectors: number;
  reusedVectors: number;
  skippedRecords: number;
}

function getArgValue(flag: string): string | undefined {
  const idx = process.argv.indexOf(flag);
  if (idx !== -1 && process.argv[idx + 1] && !process.argv[idx + 1].startsWith('--')) {
    return process.argv[idx + 1];
  }
  return undefined;
}

function parseLimitArg(): number | undefined {
  const raw = getArgValue('--limit');
  if (!raw) return undefined;
  const n = Number(raw);
  if (!Number.isInteger(n) || n <= 0) {
    throw new Error(`Invalid --limit value: "${raw}". Must be a positive integer.`);
  }
  return n;
}

function loadInputFile(filePath: string): CatalogInputRecord[] {
  const raw = fs.readFileSync(filePath, 'utf8');
  const parsed = JSON.parse(raw) as unknown;
  if (!Array.isArray(parsed)) {
    throw new Error(`Dataset file ${filePath} must contain a JSON array.`);
  }
  return parsed as CatalogInputRecord[];
}

function deduplicateAndValidate(
  records: CatalogInputRecord[],
  limit?: number,
): { valid: CatalogInputRecord[]; skipped: number } {
  const seen = new Set<string>();
  const valid: CatalogInputRecord[] = [];
  let skipped = 0;

  for (const rec of records) {
    if (
      !rec ||
      typeof rec.source !== 'string' ||
      !rec.source.trim() ||
      typeof rec.id !== 'number' ||
      !Number.isInteger(rec.id) ||
      rec.id <= 0 ||
      typeof rec.title !== 'string' ||
      !rec.title.trim() ||
      typeof rec.synopsis !== 'string' ||
      !rec.synopsis.trim()
    ) {
      skipped++;
      continue;
    }

    const key = `${rec.source.trim()}:${rec.id}`;
    if (seen.has(key)) {
      skipped++;
      continue;
    }
    seen.add(key);

    valid.push({
      ...rec,
      source: rec.source.trim(),
      title: rec.title.trim(),
      synopsis: rec.synopsis.trim(),
      themeText:
        rec.themeText?.trim() ||
        [...(rec.genres ?? []), ...(rec.tags ?? [])].filter(Boolean).join(', ').trim() ||
        undefined,
    });

    if (limit && valid.length >= limit) {
      break;
    }
  }

  return { valid, skipped };
}

async function syncCatalog<T extends AnimeRecord | MovieRecord>(params: {
  type: 'anime' | 'movies';
  inputs: CatalogInputRecord[];
  skippedRecords: number;
  model: string;
  storage: StorageService;
  embeddings: EmbeddingsService;
  mapRecord: (
    input: CatalogInputRecord,
    synopsisRow: number,
    synopsisHash: string,
    themeRow: number | undefined,
    themeHash: string | undefined,
  ) => T;
}): Promise<SyncStats> {
  const { type, inputs, skippedRecords, model, storage, embeddings, mapRecord } = params;

  const existing = storage.tryLoadCatalog<T>(type);
  const beforeCount = existing?.metadata.count ?? 0;
  const canReuseModel = existing !== null && existing.metadata.model === model;

  const existingByKey = new Map<string, T>();
  if (canReuseModel && existing) {
    for (const item of existing.metadata.items) {
      const key = `${item.source ?? 'legacy'}:${item.id}`;
      existingByKey.set(key, item);
      existingByKey.set(`id:${item.id}`, item);
    }
  }

  const textsToEmbed: string[] = [];
  const pendingSlots: Array<{
    itemIndex: number;
    kind: 'synopsis' | 'theme';
    textIndex: number;
  }> = [];

  const prepared: Array<{
    input: CatalogInputRecord;
    synopsisHash: string;
    themeHash?: string;
    synopsisVec?: Float32Array;
    themeVec?: Float32Array;
  }> = [];

  let reusedVectors = 0;

  for (let i = 0; i < inputs.length; i++) {
    const input = inputs[i];
    const synopsisHash = hashText(input.synopsis);
    const themeHash = input.themeText ? hashText(input.themeText) : undefined;

    const prev = existingByKey.get(`${input.source}:${input.id}`) ?? existingByKey.get(`id:${input.id}`);

    let synopsisVec: Float32Array | undefined;
    if (
      canReuseModel &&
      existing &&
      prev &&
      prev.synopsisRow !== undefined &&
      prev.synopsisHash === synopsisHash
    ) {
      synopsisVec = new Float32Array(
        storage.getVectorAtRow(existing.vectors, prev.synopsisRow, existing.metadata.dimension),
      );
      reusedVectors++;
    } else {
      pendingSlots.push({ itemIndex: i, kind: 'synopsis', textIndex: textsToEmbed.length });
      textsToEmbed.push(input.synopsis);
    }

    let themeVec: Float32Array | undefined;
    if (input.themeText && themeHash) {
      if (
        canReuseModel &&
        existing &&
        prev &&
        prev.themeRow !== undefined &&
        prev.themeHash === themeHash
      ) {
        themeVec = new Float32Array(
          storage.getVectorAtRow(existing.vectors, prev.themeRow, existing.metadata.dimension),
        );
        reusedVectors++;
      } else {
        pendingSlots.push({ itemIndex: i, kind: 'theme', textIndex: textsToEmbed.length });
        textsToEmbed.push(input.themeText);
      }
    }

    prepared.push({ input, synopsisHash, themeHash, synopsisVec, themeVec });
  }

  const embedded = await embeddings.embedBatch(textsToEmbed);
  for (const slot of pendingSlots) {
    if (slot.kind === 'synopsis') {
      prepared[slot.itemIndex].synopsisVec = embedded[slot.textIndex];
    } else {
      prepared[slot.itemIndex].themeVec = embedded[slot.textIndex];
    }
  }

  const finalVectors: Float32Array[] = [];
  const finalItems: T[] = [];

  for (const entry of prepared) {
    if (!entry.synopsisVec) {
      throw new Error(`Missing synopsis vector for ${entry.input.title}`);
    }
    const synopsisRow = finalVectors.length;
    finalVectors.push(entry.synopsisVec);

    let themeRow: number | undefined;
    if (entry.themeVec) {
      themeRow = finalVectors.length;
      finalVectors.push(entry.themeVec);
    }

    finalItems.push(
      mapRecord(entry.input, synopsisRow, entry.synopsisHash, themeRow, entry.themeHash),
    );
  }

  storage.saveCatalog(type, finalItems, finalVectors, model);

  return {
    beforeCount,
    afterCount: finalItems.length,
    generatedVectors: embedded.length,
    reusedVectors,
    skippedRecords,
  };
}

async function main() {
  loadEnvFile();
  const limit = parseLimitArg();
  const animeOnly = process.argv.includes('--anime-only');
  const animeFile = getArgValue('--anime-file');
  const model = process.env.CLOUDFLARE_EMBEDDING_MODEL || DEFAULT_CLOUDFLARE_MODEL;

  const storage = new StorageService();
  const embeddings = new EmbeddingsService();

  const rawAnime = animeFile
    ? loadInputFile(animeFile)
    : await fetchWikidataCatalog('anime', limit);
  const animeFiltered = deduplicateAndValidate(rawAnime, limit);
  let moviesFiltered:
    | ReturnType<typeof deduplicateAndValidate>
    | undefined;
  if (!animeOnly) {
    const moviesFile = getArgValue('--movies-file');
    const rawMovies = moviesFile
      ? loadInputFile(moviesFile)
      : await fetchWikidataCatalog('movies', limit);
    moviesFiltered = deduplicateAndValidate(rawMovies, limit);
  }

  console.log(`Syncing anime catalog (${animeFiltered.valid.length} valid, ${animeFiltered.skipped} skipped)...`);
  const animeStats = await syncCatalog<AnimeRecord>({
    type: 'anime',
    inputs: animeFiltered.valid,
    skippedRecords: animeFiltered.skipped,
    model,
    storage,
    embeddings,
    mapRecord: (input, synopsisRow, synopsisHash, themeRow, themeHash) => ({
      id: input.id,
      source: input.source,
      title: input.title,
      description: input.synopsis,
      genres: input.genres ?? [],
      tags: input.tags ?? [],
      coverImage: input.coverImage ?? null,
      rating: input.rating ?? null,
      studio: input.studio ?? null,
      themeText: input.themeText,
      synopsisRow,
      themeRow,
      synopsisHash,
      themeHash,
    }),
  });

  let movieStats: SyncStats | undefined;
  if (moviesFiltered) {
    console.log(`Syncing movies catalog (${moviesFiltered.valid.length} valid, ${moviesFiltered.skipped} skipped)...`);
    movieStats = await syncCatalog<MovieRecord>({
      type: 'movies',
      inputs: moviesFiltered.valid,
      skippedRecords: moviesFiltered.skipped,
      model,
      storage,
      embeddings,
      mapRecord: (input, synopsisRow, synopsisHash, themeRow, themeHash) => ({
        id: input.id,
        source: input.source,
        title: input.title,
        overview: input.synopsis,
        genres: input.genres ?? [],
        posterPath: input.posterPath ?? null,
        rating: input.rating ?? null,
        themeText: input.themeText,
        synopsisRow,
        themeRow,
        synopsisHash,
        themeHash,
      }),
    });
  }

  console.log('\n=== Catalog Sync Summary ===');
  console.log('Anime :', animeStats);
  const synopsisCoverage = animeFiltered.valid.filter((input) =>
    input.synopsis.trim(),
  ).length;
  const themeCoverage = animeFiltered.valid.filter((input) =>
    input.themeText?.trim(),
  ).length;
  console.log(
    `Anime synopsis coverage: ${synopsisCoverage}/${animeStats.afterCount}`,
  );
  console.log(`Anime theme coverage: ${themeCoverage}/${animeStats.afterCount}`);
  if (movieStats) {
    console.log('Movies:', movieStats);
  }
}

main().catch((err) => {
  console.error('Catalog embedding sync failed:', err instanceof Error ? err.message : err);
  process.exit(1);
});
