import { UnprocessableEntityException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { AnimeService } from './anime.service';

describe('AnimeService', () => {
  let service: AnimeService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [AnimeService],
    }).compile();

    service = module.get<AnimeService>(AnimeService);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('uses the exact AniList ID and reports a valid special with no usable text', async () => {
    const fetch = jest.spyOn(globalThis, 'fetch');
    fetch
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            data: {
              Media: {
                id: 87528,
                title: { romaji: 'Special', english: null },
                description: null,
                genres: [],
                tags: [],
                coverImage: null,
                averageScore: null,
                studios: { nodes: [] },
              },
            },
          }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ results: { bindings: [] } }), {
          status: 200,
        }),
      );

    await expect(service.resolveAnimeInput(87528)).rejects.toThrow(
      UnprocessableEntityException,
    );

    const requestBody = fetch.mock.calls[0][1]?.body;
    if (typeof requestBody !== 'string') {
      throw new Error('AniList request body was not serialized JSON');
    }
    const request = JSON.parse(requestBody) as {
      variables: { id: number };
    };
    expect(request.variables.id).toBe(87528);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('returns Wikipedia text when an exact AniList ID has a Wikidata article', async () => {
    jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            data: {
              Media: {
                id: 97940,
                title: { romaji: 'Black Clover', english: null },
                description: null,
                genres: ['Action'],
                tags: [{ name: 'Magic' }],
                coverImage: { large: null },
                averageScore: null,
                studios: { nodes: [] },
              },
            },
          }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            results: {
              bindings: [
                {
                  article: {
                    value: 'https://en.wikipedia.org/wiki/Black_Clover',
                  },
                },
              ],
            },
          }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            query: {
              pages: {
                1: {
                  extract:
                    'A sufficiently long Wikipedia introduction about the selected anime.',
                },
              },
            },
          }),
          { status: 200 },
        ),
      );

    const result = await service.resolveAnimeInput(97940);

    expect(result?.anime.id).toBe(97940);
    expect(result?.textSource).toBe('wikipedia');
    expect(result?.synopsisText).toContain('Wikipedia introduction');
  });

  it('returns null for an ID AniList does not recognize', async () => {
    jest.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ data: { Media: null } }), {
        status: 200,
      }),
    );

    await expect(service.resolveAnimeInput(99999999)).resolves.toBeNull();
  });
});
