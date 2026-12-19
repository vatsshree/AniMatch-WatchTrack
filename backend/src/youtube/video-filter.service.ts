import { Injectable } from '@nestjs/common';

export interface YouTubeVideoItem {
  videoId: string;
  title: string;
  thumbnail: string | null;
  channel: string;
  description: string;
}

export interface RankedVideo {
  video: YouTubeVideoItem;
  relevance: number;
}

const REAL_WORLD_EXCLUSIONS = [
  /\b(amv|anime|manga|cosplay|edit|opening|ending|episode\s*\d+|reaction|ost|gameplay|game play|gaming|fan theory|fictional character)\b/i,
  /\bcharacter (analysis|discussion|explained|lore)\b/i,
  /\b(full episode|watch episode|season \d+ episode|best moments)\b/i,
];

const EDUCATIONAL_SIGNALS = [
  /\bdocumentary\b/i,
  /\binterview\b/i,
  /\bexplained\b/i,
  /\bhistory\b/i,
  /\bscience\b/i,
  /\bpsychology\b/i,
  /\beducational\b/i,
  /\bhow to\b/i,
  /\btraining\b/i,
  /\bresearch\b/i,
  /\bexploration\b/i,
  /\bfacts?\b/i,
];

const EXPLORE_SIGNALS = [
  /\banalysis\b/i,
  /\bexplained\b/i,
  /\bdiscussion\b/i,
  /\bcharacter\b/i,
  /\bofficial\b/i,
  /\btrailer\b/i,
];

@Injectable()
export class VideoFilterService {
  filterExploreVideos(videos: YouTubeVideoItem[]): YouTubeVideoItem[] {
    const unique = this.removeDuplicates(videos);
    return unique
      .filter((video) => {
        const text = `${video.title} ${video.description}`;
        return !/\b(amv|fan edit|full episode|gameplay|ost|reaction compilation)\b/i.test(
          text,
        );
      })
      .sort((a, b) => this.exploreScore(b) - this.exploreScore(a));
  }

  rankRealWorldVideos(
    videos: YouTubeVideoItem[],
    topics: string[],
    animeTitles: string[],
  ): RankedVideo[] {
    const topicTerms = new Set(
      topics
        .flatMap((topic) => topic.toLowerCase().match(/[a-z][a-z'-]*/g) ?? [])
        .filter((term) => term.length > 2),
    );
    if (topicTerms.size === 0) return [];

    return this.removeDuplicates(videos)
      .map((video) => ({
        video,
        relevance: this.realWorldScore(video, topicTerms, animeTitles),
      }))
      .filter((item) => item.relevance > 0)
      .sort((a, b) => b.relevance - a.relevance);
  }

  private removeDuplicates(videos: YouTubeVideoItem[]): YouTubeVideoItem[] {
    const seen = new Set<string>();
    return videos.filter((video) => {
      if (!video.videoId || seen.has(video.videoId)) return false;
      seen.add(video.videoId);
      return true;
    });
  }

  private exploreScore(video: YouTubeVideoItem): number {
    const text = `${video.title} ${video.description} ${video.channel}`;
    return EXPLORE_SIGNALS.reduce(
      (score, pattern) => score + (pattern.test(text) ? 1 : 0),
      0,
    );
  }

  private realWorldScore(
    video: YouTubeVideoItem,
    topicTerms: Set<string>,
    animeTitles: string[],
  ): number {
    const title = `${video.title} ${video.channel}`.toLowerCase();
    const body = video.description.toLowerCase();
    const combined = `${title} ${body}`;

    if (REAL_WORLD_EXCLUSIONS.some((pattern) => pattern.test(combined))) {
      return 0;
    }

    if (animeTitles.some((name) => this.containsPhrase(combined, name))) {
      return 0;
    }

    let score = 0;
    for (const term of topicTerms) {
      if (this.containsPhrase(title, term)) score += 3;
      else if (this.containsPhrase(body, term)) score += 1;
    }
    if (score === 0) return 0;

    for (const pattern of EDUCATIONAL_SIGNALS) {
      if (pattern.test(combined)) score += 0.5;
    }
    return score;
  }

  private containsPhrase(text: string, value: string): boolean {
    const escaped = value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`\\b${escaped}\\b`, 'i').test(text);
  }
}
