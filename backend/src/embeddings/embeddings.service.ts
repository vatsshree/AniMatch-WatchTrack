import { Injectable } from '@nestjs/common';
import {
  CLOUDFLARE_AI_BASE_URL,
  DEFAULT_CLOUDFLARE_MODEL,
  EMBEDDING_DIMENSION,
} from '../common/constants';
import { loadEnvFile, normalizeVector } from '../common/utils';

interface CloudflareEmbeddingResponse {
  success?: boolean;
  errors?: Array<{ message: string }>;
  result?: {
    data?: number[][];
  };
}

@Injectable()
export class EmbeddingsService {
  getModelName(): string {
    loadEnvFile();
    return process.env.CLOUDFLARE_EMBEDDING_MODEL || DEFAULT_CLOUDFLARE_MODEL;
  }

  private getConfig(): { accountId: string; apiToken: string; model: string } {
    loadEnvFile();
    const accountId = process.env.CLOUDFLARE_ACCOUNT_ID;
    const apiToken = process.env.CLOUDFLARE_API_TOKEN;
    const model = this.getModelName();

    if (!accountId || accountId === 'your_cloudflare_account_id') {
      throw new Error(
        'CLOUDFLARE_ACCOUNT_ID is not configured in backend/.env',
      );
    }
    if (!apiToken || apiToken === 'your_workers_ai_api_token') {
      throw new Error('CLOUDFLARE_API_TOKEN is not configured in backend/.env');
    }

    return { accountId, apiToken, model };
  }

  async embedText(text: string): Promise<Float32Array> {
    const [vector] = await this.embedBatch([text]);
    return vector;
  }

  async embedBatch(texts: string[], batchSize = 25): Promise<Float32Array[]> {
    if (texts.length === 0) {
      return [];
    }

    const { accountId, apiToken, model } = this.getConfig();
    const url = `${CLOUDFLARE_AI_BASE_URL}/${accountId}/ai/run/${model}`;
    const results: Float32Array[] = [];

    for (let i = 0; i < texts.length; i += batchSize) {
      const chunk = texts.slice(i, i + batchSize).map((t) => t.trim());
      if (chunk.some((t) => !t)) {
        throw new Error('Cannot generate embedding for empty text');
      }

      const response = await fetch(url, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ text: chunk }),
      });

      if (!response.ok) {
        throw new Error(
          `Cloudflare Workers AI request failed with status ${response.status}`,
        );
      }

      const payload = (await response.json()) as CloudflareEmbeddingResponse;
      if (payload.success === false) {
        const msg =
          payload.errors?.[0]?.message || 'Unknown Cloudflare Workers AI error';
        throw new Error(`Cloudflare Workers AI error: ${msg}`);
      }

      const vectors = payload.result?.data;
      if (!Array.isArray(vectors) || vectors.length !== chunk.length) {
        throw new Error(
          `Unexpected embedding batch count: expected ${chunk.length}, got ${Array.isArray(vectors) ? vectors.length : 'invalid'}`,
        );
      }

      for (const vector of vectors) {
        if (!Array.isArray(vector) || vector.length !== EMBEDDING_DIMENSION) {
          throw new Error(
            `Unexpected embedding dimension: expected ${EMBEDDING_DIMENSION}, got ${Array.isArray(vector) ? vector.length : 'invalid'}`,
          );
        }
        results.push(normalizeVector(vector));
      }
    }

    return results;
  }
}
