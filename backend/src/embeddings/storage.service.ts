import { Inject, Injectable, Optional } from '@nestjs/common';
import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import { EMBEDDING_DIMENSION } from '../common/constants';
import { CatalogMetadata } from '../common/types';
import { resolveDataPath } from '../common/utils';

export type CatalogType = 'anime' | 'movies';

interface CatalogFiles {
  json: string;
  bin: string;
}

interface CatalogManifest {
  version: 1;
  files: CatalogFiles;
}

const STORAGE_DATA_DIRECTORY = 'ANIMATCH_STORAGE_DATA_DIRECTORY';

@Injectable()
export class StorageService {
  constructor(
    @Optional()
    @Inject(STORAGE_DATA_DIRECTORY)
    private readonly dataDirectory?: string,
  ) {}

  private getLegacyFilenames(type: CatalogType): CatalogFiles {
    return type === 'anime'
      ? { json: 'anime.json', bin: 'anime-embeddings.bin' }
      : { json: 'movies.json', bin: 'movie-embeddings.bin' };
  }

  private getManifestPath(type: CatalogType): string {
    return this.resolvePath(`${type}.catalog.json`);
  }

  private resolvePath(filename: string): string {
    return this.dataDirectory
      ? path.join(this.dataDirectory, filename)
      : resolveDataPath(filename);
  }

  protected publishManifest(temporaryPath: string, manifestPath: string): void {
    fs.renameSync(temporaryPath, manifestPath);
  }

  private getActiveFilenames(type: CatalogType): CatalogFiles {
    const manifestPath = this.getManifestPath(type);
    if (!fs.existsSync(manifestPath)) {
      return this.getLegacyFilenames(type);
    }

    const manifest = JSON.parse(
      fs.readFileSync(manifestPath, 'utf8'),
    ) as CatalogManifest;
    const prefix = type === 'anime' ? 'anime' : 'movies';
    const binaryPrefix =
      type === 'anime' ? 'anime-embeddings' : 'movie-embeddings';
    if (
      manifest.version !== 1 ||
      typeof manifest.files?.json !== 'string' ||
      typeof manifest.files?.bin !== 'string' ||
      !new RegExp(`^${prefix}-[a-f0-9-]+\\.json$`).test(manifest.files.json) ||
      !new RegExp(`^${binaryPrefix}-[a-f0-9-]+\\.bin$`).test(manifest.files.bin)
    ) {
      throw new Error(`Invalid ${type} catalog manifest`);
    }
    return manifest.files;
  }

  hasExistingCatalog(type: CatalogType): boolean {
    const files = this.getActiveFilenames(type);
    const jsonPath = this.resolvePath(files.json);
    const binPath = this.resolvePath(files.bin);
    return (
      fs.existsSync(jsonPath) &&
      fs.existsSync(binPath) &&
      fs.statSync(jsonPath).size > 0 &&
      fs.statSync(binPath).size > 0
    );
  }

  saveCatalog<T extends { synopsisRow?: number; themeRow?: number }>(
    type: CatalogType,
    items: T[],
    vectors: Float32Array[],
    model: string,
    dimension = EMBEDDING_DIMENSION,
  ): void {
    if (!model.trim()) {
      throw new Error('Catalog model must be provided');
    }
    if (!Number.isInteger(dimension) || dimension !== EMBEDDING_DIMENSION) {
      throw new Error(`Catalog dimension must be ${EMBEDDING_DIMENSION}`);
    }
    if (items.length === 0 || vectors.length === 0) {
      throw new Error('Refusing to save an empty catalog');
    }

    for (let i = 0; i < vectors.length; i++) {
      if (vectors[i].length !== dimension) {
        throw new Error(
          `Vector at row ${i} has dimension ${vectors[i].length}, expected ${dimension}`,
        );
      }
      if (vectors[i].some((value) => !Number.isFinite(value))) {
        throw new Error(`Vector at row ${i} contains a non-finite value`);
      }
    }

    const referencedRows = new Set<number>();
    for (const item of items) {
      if (
        !Number.isInteger(item.synopsisRow) ||
        item.synopsisRow! < 0 ||
        item.synopsisRow! >= vectors.length
      ) {
        throw new Error(`Invalid synopsisRow mapping: ${item.synopsisRow}`);
      }
      referencedRows.add(item.synopsisRow!);
      if (item.themeRow !== undefined) {
        if (
          !Number.isInteger(item.themeRow) ||
          item.themeRow < 0 ||
          item.themeRow >= vectors.length
        ) {
          throw new Error(`Invalid themeRow mapping: ${item.themeRow}`);
        }
        referencedRows.add(item.themeRow);
      }
    }
    if (referencedRows.size !== vectors.length) {
      throw new Error(
        'Catalog row mappings do not cover every embedding vector',
      );
    }

    const combined = new Float32Array(vectors.length * dimension);
    for (let i = 0; i < vectors.length; i++) {
      combined.set(vectors[i], i * dimension);
    }

    const id = crypto.randomUUID();
    const filenames: CatalogFiles =
      type === 'anime'
        ? { json: `anime-${id}.json`, bin: `anime-embeddings-${id}.bin` }
        : { json: `movies-${id}.json`, bin: `movie-embeddings-${id}.bin` };
    const jsonPath = this.resolvePath(filenames.json);
    const binPath = this.resolvePath(filenames.bin);
    const manifestPath = this.getManifestPath(type);
    const manifestTmp = `${manifestPath}.${id}.tmp`;
    const metadata: CatalogMetadata<T> = {
      model,
      dimension,
      count: items.length,
      items,
    };

    fs.mkdirSync(path.dirname(jsonPath), { recursive: true });
    try {
      fs.writeFileSync(jsonPath, JSON.stringify(metadata, null, 2), 'utf8');
      fs.writeFileSync(binPath, Buffer.from(combined.buffer));
      fs.writeFileSync(
        manifestTmp,
        JSON.stringify({ version: 1, files: filenames }),
        'utf8',
      );
      this.publishManifest(manifestTmp, manifestPath);
    } catch (error) {
      for (const filename of [jsonPath, binPath, manifestTmp]) {
        if (fs.existsSync(filename)) {
          fs.unlinkSync(filename);
        }
      }
      throw error;
    }
  }

  tryLoadCatalog<T>(
    type: CatalogType,
    expectedModel?: string,
  ): { metadata: CatalogMetadata<T>; vectors: Float32Array } | null {
    try {
      if (!this.hasExistingCatalog(type)) {
        return null;
      }
      return this.loadCatalog<T>(type, expectedModel);
    } catch {
      return null;
    }
  }

  loadCatalog<T>(
    type: CatalogType,
    expectedModel?: string,
  ): { metadata: CatalogMetadata<T>; vectors: Float32Array } {
    const filenames = this.getActiveFilenames(type);
    const jsonPath = this.resolvePath(filenames.json);
    const binPath = this.resolvePath(filenames.bin);

    if (!fs.existsSync(jsonPath) || !fs.existsSync(binPath)) {
      throw new Error(`Missing catalog files for ${type} in backend/data/`);
    }

    const metadata = JSON.parse(
      fs.readFileSync(jsonPath, 'utf8'),
    ) as CatalogMetadata<T>;
    if (
      !metadata ||
      typeof metadata.model !== 'string' ||
      !metadata.model.trim()
    ) {
      throw new Error(`Catalog model is missing for ${type}`);
    }
    if (expectedModel && metadata.model !== expectedModel) {
      throw new Error(
        `Catalog model mismatch for ${type}: saved ${metadata.model}, configured ${expectedModel}`,
      );
    }
    if (
      !Number.isInteger(metadata.dimension) ||
      metadata.dimension !== EMBEDDING_DIMENSION
    ) {
      throw new Error(
        `Invalid catalog dimension for ${type}: expected ${EMBEDDING_DIMENSION}, got ${metadata.dimension}`,
      );
    }
    if (
      !Number.isInteger(metadata.count) ||
      !Array.isArray(metadata.items) ||
      metadata.count !== metadata.items.length
    ) {
      throw new Error(`Invalid item count in ${type} catalog metadata`);
    }

    const rawBuffer = fs.readFileSync(binPath);
    if (rawBuffer.byteLength % Float32Array.BYTES_PER_ELEMENT !== 0) {
      throw new Error(
        `Corrupted binary embeddings for ${type}: byte length is not Float32-aligned`,
      );
    }
    const vectors = new Float32Array(
      rawBuffer.buffer,
      rawBuffer.byteOffset,
      rawBuffer.byteLength / Float32Array.BYTES_PER_ELEMENT,
    );
    if (vectors.length === 0 || vectors.length % metadata.dimension !== 0) {
      throw new Error(
        `Corrupted binary embeddings for ${type}: length ${vectors.length} is not a non-empty multiple of ${metadata.dimension}`,
      );
    }
    if (vectors.some((value) => !Number.isFinite(value))) {
      throw new Error(
        `Corrupted binary embeddings for ${type}: contains a non-finite value`,
      );
    }

    const rowCount = vectors.length / metadata.dimension;
    const referencedRows = new Set<number>();
    for (const item of metadata.items as Array<{
      synopsisRow?: number;
      themeRow?: number;
    }>) {
      if (
        !Number.isInteger(item?.synopsisRow) ||
        item.synopsisRow! < 0 ||
        item.synopsisRow! >= rowCount
      ) {
        throw new Error(
          `Invalid synopsisRow mapping in ${type} catalog: ${item?.synopsisRow}`,
        );
      }
      referencedRows.add(item.synopsisRow!);
      if (item.themeRow !== undefined) {
        if (
          !Number.isInteger(item.themeRow) ||
          item.themeRow < 0 ||
          item.themeRow >= rowCount
        ) {
          throw new Error(
            `Invalid themeRow mapping in ${type} catalog: ${item.themeRow}`,
          );
        }
        referencedRows.add(item.themeRow);
      }
    }
    if (referencedRows.size !== rowCount) {
      throw new Error(
        `JSON-to-binary row mappings are incomplete for ${type} catalog`,
      );
    }

    return { metadata, vectors };
  }

  getVectorAtRow(
    vectors: Float32Array,
    row: number,
    dimension = EMBEDDING_DIMENSION,
  ): Float32Array {
    const start = row * dimension;
    const end = start + dimension;
    if (
      !Number.isInteger(row) ||
      !Number.isInteger(dimension) ||
      dimension <= 0 ||
      start < 0 ||
      end > vectors.length
    ) {
      throw new Error(
        `Row ${row} is out of bounds for vector buffer of length ${vectors.length}`,
      );
    }
    return vectors.subarray(start, end);
  }
}
