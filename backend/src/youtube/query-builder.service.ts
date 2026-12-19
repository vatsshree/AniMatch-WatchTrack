import { Injectable } from '@nestjs/common';
import { AnimeRecord } from '../common/types';

const STOP_WORDS = new Set(
  'a an and are as at be been being by for from had has have he her hers him his i in into is it its of on or our she that the their them they this to was were what when where which who with you your'.split(
    ' ',
  ),
);

const GENERIC_TOPICS = new Set(
  'action adventure anime animation boy comedy drama fantasy fiction girl harem high manga mecha mystery romance school series shounen slice supernatural television'.split(
    ' ',
  ),
);

const DESCRIPTION_NOISE = new Set(
  'also become began character characters eventually first following later main meanwhile original plot produced protagonist protagonist story stories subsequently series show young'.split(
    ' ',
  ),
);

export interface BeyondAnimeQuery {
  query: string;
  topic: string;
  topics: string[];
}

@Injectable()
export class QueryBuilderService {
  buildExploreQuery(anime: AnimeRecord): string {
    const titles = [anime.title, ...(anime.alternativeTitles ?? [])]
      .map((title) => title.trim())
      .filter(Boolean)
      .filter(
        (title, index, list) =>
          list.findIndex(
            (value) => value.toLowerCase() === title.toLowerCase(),
          ) === index,
      )
      .slice(0, 3);
    const contextualTerms = [...(anime.tags ?? []), ...(anime.genres ?? [])]
      .map((value) => this.cleanTopic(value, anime))
      .filter((value): value is string => Boolean(value))
      .slice(0, 2);
    const titleQuery = titles.map((title) => `"${title}"`).join(' OR ');
    const context =
      contextualTerms.length > 0 ? ` ${contextualTerms.join(' ')}` : '';
    return `${titleQuery}${context} anime analysis OR explained OR trailer`;
  }

  buildBeyondAnimeQuery(anime: AnimeRecord): BeyondAnimeQuery {
    const topics = this.extractTopics(anime);
    if (topics.length === 0) {
      return {
        query: '',
        topic: '',
        topics,
      };
    }

    const topic = topics.join(', ');
    const topicQuery = topics.map((value) => `"${value}"`).join(' OR ');
    const query = `${topicQuery} documentary OR education OR history -anime -manga -amv -gameplay`;
    return { query, topic, topics };
  }

  private extractTopics(anime: AnimeRecord): string[] {
    const candidates = new Map<string, number>();
    const addCandidate = (raw: string, weight: number): void => {
      const clean = this.cleanTopic(raw, anime);
      if (!clean) return;
      const key = clean.toLowerCase();
      candidates.set(key, (candidates.get(key) ?? 0) + weight);
    };

    for (const tag of anime.tags ?? []) {
      addCandidate(tag, 4);
    }
    for (const genre of anime.genres ?? []) {
      addCandidate(genre, 2);
    }

    const titleWords = this.titleWords(anime);
    const sentences = (anime.description ?? '')
      .replace(/<[^>]*>/g, ' ')
      .split(/[.!?;:]+/);
    for (const sentence of sentences) {
      const tokens = sentence.match(/[A-Za-z][A-Za-z'-]*/g) ?? [];
      const content = tokens
        .filter((token, index) => {
          const lower = token.toLowerCase();
          const isProperName = index > 0 && /^[A-Z]/.test(token);
          return (
            !isProperName &&
            !STOP_WORDS.has(lower) &&
            !GENERIC_TOPICS.has(lower) &&
            !DESCRIPTION_NOISE.has(lower) &&
            !titleWords.has(lower) &&
            lower.length > 2
          );
        })
        .map((token) => token.toLowerCase());

      for (let index = 0; index < content.length; index++) {
        addCandidate(content[index], 1);
        if (index + 1 < content.length) {
          addCandidate(`${content[index]} ${content[index + 1]}`, 1.5);
        }
      }
    }

    return [...candidates.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([topic]) => topic)
      .slice(0, 4);
  }

  private cleanTopic(raw: string, anime: AnimeRecord): string | null {
    const titleWords = this.titleWords(anime);
    const words = raw
      .toLowerCase()
      .replace(/&/g, ' and ')
      .match(/[a-z][a-z'-]*/g);
    if (!words) return null;

    const meaningful = words.filter(
      (word) =>
        word.length > 2 &&
        !STOP_WORDS.has(word) &&
        !GENERIC_TOPICS.has(word) &&
        !DESCRIPTION_NOISE.has(word) &&
        !titleWords.has(word),
    );
    if (meaningful.length === 0 || meaningful.length > 5) return null;
    return meaningful.join(' ');
  }

  private titleWords(anime: AnimeRecord): Set<string> {
    return new Set(
      [anime.title, ...(anime.alternativeTitles ?? [])]
        .flatMap((title) => title.toLowerCase().match(/[a-z][a-z'-]*/g) ?? [])
        .filter((word) => word.length > 2),
    );
  }
}
