import { VideoFilterService, YouTubeVideoItem } from './video-filter.service';

describe('VideoFilterService', () => {
  const service = new VideoFilterService();

  it('requires real-world topic overlap and removes franchise content and duplicate IDs', () => {
    const videos: YouTubeVideoItem[] = [
      {
        videoId: 'history-1',
        title: 'Urban legends documentary',
        thumbnail: null,
        channel: 'History Education',
        description: 'A real-world look at paranormal investigations.',
      },
      {
        videoId: 'history-1',
        title: 'Urban legends documentary',
        thumbnail: null,
        channel: 'History Education',
        description: 'Duplicate result.',
      },
      {
        videoId: 'anime-1',
        title: 'Dandadan character discussion: urban legends',
        thumbnail: null,
        channel: 'Anime Reviews',
        description: 'Fictional character analysis.',
      },
      {
        videoId: 'off-topic',
        title: 'General documentary about oceans',
        thumbnail: null,
        channel: 'Education',
        description: 'Marine biology overview.',
      },
    ];

    const ranked = service.rankRealWorldVideos(
      videos,
      ['urban legends', 'paranormal investigations'],
      ['Dandadan'],
    );

    expect(ranked.map((item) => item.video.videoId)).toEqual(['history-1']);
  });

  it('prioritizes analysis and official trailers for Explore Videos', () => {
    const videos: YouTubeVideoItem[] = [
      {
        videoId: 'other',
        title: 'Dandadan clip compilation',
        thumbnail: null,
        channel: 'Fan channel',
        description: 'Anime clips.',
      },
      {
        videoId: 'trailer',
        title: 'Official Dandadan trailer',
        thumbnail: null,
        channel: 'Official channel',
        description: 'Watch the trailer.',
      },
      {
        videoId: 'analysis',
        title: 'Dandadan analysis and explanation',
        thumbnail: null,
        channel: 'Anime discussion',
        description: 'Character and story analysis.',
      },
    ];

    expect(
      service.filterExploreVideos(videos).map((video) => video.videoId),
    ).toEqual(['analysis', 'trailer', 'other']);
  });
});
