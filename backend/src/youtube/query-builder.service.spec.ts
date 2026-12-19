import { AnimeRecord } from '../common/types';
import { QueryBuilderService } from './query-builder.service';

describe('QueryBuilderService', () => {
  const service = new QueryBuilderService();

  it('builds Explore searches from the title, aliases and available tag context', () => {
    const anime: AnimeRecord = {
      id: 1,
      title: 'Haikyuu!!',
      alternativeTitles: ['Haikyu!!', 'ハイキュー!!'],
      description: '',
      genres: ['Sports', 'Comedy'],
      tags: ['Volleyball', 'School'],
      coverImage: null,
      rating: null,
      studio: null,
    };

    const query = service.buildExploreQuery(anime);

    expect(query).toContain('"Haikyuu!!"');
    expect(query).toContain('"Haikyu!!"');
    expect(query).toContain('volleyball');
    expect(query).toContain('analysis OR explained OR trailer');
  });

  it('extracts Beyond topics from metadata and synopsis without using the franchise title', () => {
    const anime: AnimeRecord = {
      id: 2,
      title: 'Example Show',
      description:
        'The story follows a student who studies forensic investigation and criminal psychology.',
      genres: ['Drama', 'Mystery'],
      tags: ['Criminal Psychology', 'Forensic Investigation', 'School'],
      coverImage: null,
      rating: null,
      studio: null,
    };

    const result = service.buildBeyondAnimeQuery(anime);

    expect(result.topic).toContain('criminal psychology');
    expect(result.topic).toContain('forensic investigation');
    expect(result.query.toLowerCase()).not.toContain('example show');
    expect(result.query).toContain('-anime');
  });

  it('returns an empty search when all available metadata is generic or title-specific', () => {
    const anime: AnimeRecord = {
      id: 3,
      title: 'Fantasy School',
      description: '',
      genres: ['Action', 'Comedy', 'Fantasy'],
      tags: ['Anime', 'School', 'Fantasy'],
      coverImage: null,
      rating: null,
      studio: null,
    };

    expect(service.buildBeyondAnimeQuery(anime).query).toBe('');
  });
});
