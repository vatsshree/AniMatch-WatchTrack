import {
  attachAutocomplete,
  escapeHtml,
  findUnambiguousResult,
  renderMediaCard,
} from '../components/cards';
import {
  appendUniqueVideos,
  renderVideoSection,
  type VideoSectionState,
} from '../components/player';
import {
  getExploreVideos,
  getReverseDiscovery,
  type MovieSearchResult,
  type ReverseDiscoveryResponse,
  searchMovies,
} from '../services/api';
import {
  attachSuggestionChips,
  renderPageLayout,
} from '../components/page-layout';

export function mountDiscoveryPage(container: HTMLElement): void {
  let mode: 'media' | 'topic' = 'media';
  let mediaQuery = '';
  let mediaType: 'multi' | 'movie' | 'tv' = 'multi';
  let topicQuery = '';
  let limit = 5;

  let mediaResults: MovieSearchResult[] = [];
  let suggestionQuery = '';
  let suggestionError: string | null = null;
  let detachAutocomplete: (() => void) | null = null;
  let selectedMedia: MovieSearchResult | null = null;
  let reverseData: ReverseDiscoveryResponse | null = null;

  let searching = false;
  let loadingRecs = false;
  let errorMsg: string | null = null;

  let videoState: VideoSectionState | null = null;
  let videoAnimeId: number | null = null;
  let videoAnimeTitle = 'Anime';

  async function handleMediaSearch() {
    const trimmed = mediaQuery.trim();
    if (!trimmed) {
      errorMsg = 'Please enter a movie or TV title to search.';
      render();
      return;
    }
    const cachedResults = suggestionQuery === trimmed ? mediaResults : null;
    detachAutocomplete?.();
    suggestionQuery = '';
    suggestionError = null;
    searching = true;
    errorMsg = null;
    mediaResults = [];
    selectedMedia = null;
    reverseData = null;
    videoState = null;
    render();

    try {
      const results =
        cachedResults ?? (await searchMovies(trimmed, mediaType, 8)).results;
      const directMatch = findUnambiguousResult(results, trimmed);
      if (directMatch) {
        mediaResults = [];
        await loadReverseFromMedia(directMatch);
      } else {
        mediaResults = results;
      }
      if (results.length === 0) {
        errorMsg = `No movies or TV shows found for "${trimmed}".`;
      } else if (!directMatch && mediaResults.length > 0) {
        errorMsg = 'Choose a matching title to continue.';
      }
    } catch (err) {
      errorMsg = err instanceof Error ? err.message : 'Failed to search TMDB.';
    } finally {
      searching = false;
      render();
    }
  }

  async function loadReverseFromMedia(item: MovieSearchResult) {
    selectedMedia = item;
    mediaResults = [];
    suggestionQuery = '';
    loadingRecs = true;
    errorMsg = null;
    reverseData = null;
    videoState = null;
    render();

    try {
      reverseData = await getReverseDiscovery({
        movieId: item.id,
        mediaType: item.mediaType,
        limit,
      });
    } catch (err) {
      errorMsg =
        err instanceof Error ? err.message : 'Failed to find matching anime.';
    } finally {
      loadingRecs = false;
      render();
    }
  }

  async function loadReverseFromTopic() {
    const trimmed = topicQuery.trim();
    if (!trimmed) {
      errorMsg = 'Please enter a topic or theme.';
      render();
      return;
    }
    loadingRecs = true;
    errorMsg = null;
    reverseData = null;
    videoState = null;
    render();

    try {
      reverseData = await getReverseDiscovery({ topic: trimmed, limit });
    } catch (err) {
      errorMsg =
        err instanceof Error ? err.message : 'Failed to find matching anime.';
    } finally {
      loadingRecs = false;
      render();
    }
  }

  async function loadExploreVideos(
    animeId: number,
    title: string,
    append = false,
  ) {
    if (!append) {
      videoAnimeId = animeId;
      videoAnimeTitle = title;
      videoState = {
        heading: `Explore Videos — ${title}`,
        videos: [],
        nextPageToken: null,
        activeVideoId: null,
        activeVideoTitle: null,
        loading: true,
        error: null,
      };
    } else if (videoState) {
      videoState.loading = true;
      videoState.error = null;
    }
    render();

    try {
      const pageToken = append
        ? (videoState?.nextPageToken ?? undefined)
        : undefined;
      const data = await getExploreVideos(animeId, pageToken, 20);
      if (videoState) {
        videoState.videos = append
          ? appendUniqueVideos(videoState.videos, data.videos)
          : data.videos;
        videoState.nextPageToken = data.nextPageToken;
      }
    } catch (err) {
      if (videoState) {
        videoState.error =
          err instanceof Error
            ? err.message
            : 'Failed to fetch YouTube videos.';
      }
    } finally {
      if (videoState) {
        videoState.loading = false;
      }
      render();
    }
  }

  function render() {
    const mediaSuggestionsHtml =
      mode === 'media' && mediaResults.length > 0
        ? `
          <h2 class="section-title">Choose a matching title</h2>
          <div class="search-suggestions" role="listbox" aria-label="Movie and TV search suggestions">
            ${mediaResults
              .map(
                (item, idx) => `
              <button type="button" class="search-suggestion" role="option" data-select-media="${idx}">
                <span>${escapeHtml(item.title)}</span>
                <span class="search-suggestion-meta">${item.mediaType.toUpperCase()} #${item.id}</span>
              </button>
            `,
              )
              .join('')}
          </div>
        `
        : '';

    const recsHtml = reverseData
      ? `
        <h2 class="section-title">
          <span>Anime matching "${escapeHtml(reverseData.source.title)}"</span>
        </h2>
        ${
          reverseData.recommendations.length > 0
            ? `<div class="results-grid">
                ${reverseData.recommendations
                  .map((r) =>
                    renderMediaCard({
                      id: r.id,
                      title: r.title,
                      imageUrl: r.coverImage,
                      genres: r.genres,
                      score: r.score,
                      exploreButtonLabel: 'Explore Videos',
                    }),
                  )
                  .join('')}
              </div>`
            : `<div class="status-box">No matching anime found.</div>`
        }
      `
      : '';

    const formHtml = `
      <div class="mode-tabs" role="tablist" aria-label="Reverse Discovery search mode">
        <button type="button" class="mode-tab ${mode === 'media' ? 'active' : ''}" data-mode="media">Movie / TV Title</button>
        <button type="button" class="mode-tab ${mode === 'topic' ? 'active' : ''}" data-mode="topic">Free-Text Topic</button>
      </div>
      ${
        mode === 'media'
          ? `
        <form class="search-box" id="discovery-media-form">
          <div class="search-box__input-wrap">
            <svg class="search-box__icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <circle cx="11" cy="11" r="8"></circle>
              <line x1="21" y1="21" x2="16.65" y2="16.65"></line>
            </svg>
            <input
              type="text"
              id="discovery-media-input"
              class="search-box__input"
              placeholder="Try Interstellar, The Matrix, Breaking Bad..."
              value="${escapeHtml(mediaQuery)}"
              autocomplete="off"
            />
          </div>
          <select id="discovery-media-type" class="search-box__select" aria-label="Media type">
            <option value="multi" ${mediaType === 'multi' ? 'selected' : ''}>Movies &amp; TV</option>
            <option value="movie" ${mediaType === 'movie' ? 'selected' : ''}>Movies</option>
            <option value="tv" ${mediaType === 'tv' ? 'selected' : ''}>TV Series</option>
          </select>
          <button type="submit" class="search-box__btn" ${searching ? 'disabled' : ''}>
            ${searching ? 'Searching...' : 'Search'}
          </button>
        </form>
      `
          : `
        <form class="search-box" id="discovery-topic-form">
          <div class="search-box__input-wrap">
            <svg class="search-box__icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <circle cx="11" cy="11" r="8"></circle>
              <line x1="21" y1="21" x2="16.65" y2="16.65"></line>
            </svg>
            <input
              type="text"
              id="discovery-topic-input"
              class="search-box__input"
              placeholder="Try space exploration, time dilation, detective..."
              value="${escapeHtml(topicQuery)}"
              autocomplete="off"
            />
          </div>
          <button type="submit" class="search-box__btn" ${loadingRecs ? 'disabled' : ''}>
            ${loadingRecs ? 'Finding...' : 'Find Anime'}
          </button>
        </form>
      `
      }
      <div class="slider-row">
        <label for="discovery-limit-slider">Results: <strong id="discovery-limit-val">${limit}</strong></label>
        <input id="discovery-limit-slider" type="range" min="1" max="15" value="${limit}" />
      </div>
    `;

    const contentHtml = `
      ${errorMsg ? `<div class="status-box error">${escapeHtml(errorMsg)}</div>` : ''}
      ${searching ? `<div class="status-box">Searching TMDB...</div>` : ''}
      <div id="media-suggestions">
        ${suggestionError ? `<div class="status-box error">${escapeHtml(suggestionError)}</div>` : mediaSuggestionsHtml}
      </div>
      ${loadingRecs ? `<div class="status-box">Ranking matching anime...</div>` : ''}
      ${recsHtml}
      ${videoState ? renderVideoSection(videoState) : ''}
    `;

    container.innerHTML = renderPageLayout({
      theme: 'reverse',
      bannerLabel: 'REVERSE DISCOVERY',
      bannerTitle: 'Start from a movie or show, land on an anime',
      bannerSubtitle:
        'Work backwards from a movie, TV show, or topic to find anime with matching themes.',
      bannerImage: '/images/reverse-discovery.jpg',
      bannerImageAlt: 'Original artwork for Reverse Discovery',
      searchHeading: 'REVERSE <span class="accent">DISCOVERY</span>',
      searchDescription:
        'Search for a live-action title or enter a free-text topic to find matching anime.',
      formHtml,
      suggestionQueries:
        mode === 'media'
          ? ['Interstellar', 'The Matrix', 'Breaking Bad', 'Stranger Things']
          : ['space exploration', 'time travel', 'detective stories', 'survival'],
      steps: [
        {
          title: 'Search a movie or topic',
          description: 'Start with a title or a theme.',
        },
        {
          title: 'Confirm your search',
          description: 'Choose the exact movie or series.',
        },
        {
          title: 'Discover anime',
          description: 'Find matches by shared themes.',
        },
      ],
      showSteps:
        !searching &&
        !loadingRecs &&
        !reverseData &&
        !videoState &&
        mediaResults.length === 0,
      contentHtml,
    });

    attachSuggestionChips(
      container,
      mode === 'media' ? 'discovery-media-input' : 'discovery-topic-input',
      mode === 'media' ? 'discovery-media-form' : 'discovery-topic-form',
    );

    container
      .querySelectorAll<HTMLButtonElement>('[data-mode]')
      .forEach((btn) => {
        btn.addEventListener('click', () => {
          mode = btn.dataset.mode === 'topic' ? 'topic' : 'media';
          errorMsg = null;
          render();
        });
      });

    const mediaInput = container.querySelector<HTMLInputElement>(
      '#discovery-media-input',
    );
    const mediaTypeSelect = container.querySelector<HTMLSelectElement>(
      '#discovery-media-type',
    );
    const topicInput = container.querySelector<HTMLInputElement>(
      '#discovery-topic-input',
    );
    const slider = container.querySelector<HTMLInputElement>(
      '#discovery-limit-slider',
    );

    mediaInput?.addEventListener('input', () => {
      mediaQuery = mediaInput.value;
      mediaResults = [];
      suggestionQuery = '';
      suggestionError = null;
      const suggestions = container.querySelector('#media-suggestions');
      if (suggestions) suggestions.innerHTML = '';
    });
    detachAutocomplete?.();
    if (mediaInput) {
      detachAutocomplete = attachAutocomplete(
        mediaInput,
        async (value) => (await searchMovies(value, mediaType, 8)).results,
        (results, searchedQuery, error) => {
          mediaResults = results;
          suggestionQuery = error ? '' : searchedQuery;
          suggestionError = error
            ? 'Suggestions are unavailable. Press Enter to try the search.'
            : null;
          const suggestions = container.querySelector('#media-suggestions');
          if (suggestions) {
            suggestions.innerHTML =
              mediaResults.length > 0
                ? `
                  <h2 class="section-title">Choose a matching title</h2>
                  <div class="search-suggestions" role="listbox" aria-label="Movie and TV search suggestions">
                    ${mediaResults
                      .map(
                        (item, index) => `
                          <button type="button" class="search-suggestion" role="option" data-select-media="${index}">
                            <span>${escapeHtml(item.title)}</span>
                            <span class="search-suggestion-meta">${item.mediaType.toUpperCase()} #${item.id}</span>
                          </button>
                        `,
                      )
                      .join('')}
                  </div>
                `
                : suggestionError
                  ? `<div class="status-box error">${escapeHtml(suggestionError)}</div>`
                  : '';
            suggestions
              .querySelectorAll<HTMLButtonElement>('[data-select-media]')
              .forEach((button) => {
                button.addEventListener('click', () => {
                  const item = mediaResults[Number(button.dataset.selectMedia)];
                  if (item) void loadReverseFromMedia(item);
                });
              });
          }
        },
      );
    }
    mediaTypeSelect?.addEventListener('change', () => {
      mediaType = mediaTypeSelect.value as 'multi' | 'movie' | 'tv';
      mediaResults = [];
      suggestionQuery = '';
      const suggestions = container.querySelector('#media-suggestions');
      if (suggestions) suggestions.innerHTML = '';
    });
    topicInput?.addEventListener('input', () => {
      topicQuery = topicInput.value;
    });

    slider?.addEventListener('input', () => {
      limit = Number(slider.value);
      const valEl = container.querySelector('#discovery-limit-val');
      if (valEl) valEl.textContent = String(limit);
    });
    slider?.addEventListener('change', () => {
      if (mode === 'media' && selectedMedia) {
        void loadReverseFromMedia(selectedMedia);
      } else if (mode === 'topic' && topicQuery.trim() && reverseData) {
        void loadReverseFromTopic();
      }
    });

    container
      .querySelector('#discovery-media-form')
      ?.addEventListener('submit', (e) => {
        e.preventDefault();
        void handleMediaSearch();
      });

    container
      .querySelector('#discovery-topic-form')
      ?.addEventListener('submit', (e) => {
        e.preventDefault();
        void loadReverseFromTopic();
      });

    container
      .querySelectorAll<HTMLButtonElement>('[data-select-media]')
      .forEach((btn) => {
        btn.addEventListener('click', () => {
          const idx = Number(btn.dataset.selectMedia);
          const item = mediaResults[idx];
          if (item) {
            void loadReverseFromMedia(item);
          }
        });
      });

    container
      .querySelectorAll<HTMLButtonElement>('.explore-videos-btn')
      .forEach((btn) => {
        btn.addEventListener('click', () => {
          const id = Number(btn.dataset.animeId);
          const title = btn.dataset.animeTitle || 'Anime';
          void loadExploreVideos(id, title, false);
        });
      });

    container
      .querySelectorAll<HTMLButtonElement>('.play-video-btn')
      .forEach((btn) => {
        btn.addEventListener('click', () => {
          if (videoState) {
            videoState.activeVideoId = btn.dataset.videoId || null;
            videoState.activeVideoTitle = btn.dataset.videoTitle || null;
            render();
          }
        });
      });

    container
      .querySelector('.close-player-btn')
      ?.addEventListener('click', () => {
        if (videoState) {
          videoState.activeVideoId = null;
          videoState.activeVideoTitle = null;
          render();
        }
      });

    container
      .querySelector('.load-more-videos-btn')
      ?.addEventListener('click', () => {
        if (videoAnimeId !== null && videoState) {
          void loadExploreVideos(videoAnimeId, videoAnimeTitle, true);
        }
      });
  }

  render();
}
