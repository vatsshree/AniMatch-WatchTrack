import {
  attachAutocomplete,
  escapeHtml,
  findUnambiguousResult,
  renderMediaCard,
  renderAnimeSuggestions,
} from '../components/cards';
import {
  appendUniqueVideos,
  renderVideoSection,
  type VideoSectionState,
} from '../components/player';
import {
  attachSuggestionChips,
  renderPageLayout,
} from '../components/page-layout';
import {
  type AnimeSearchResult,
  ApiError,
  getExploreVideos,
  getSimilarAnime,
  searchAnime,
  type SimilarAnimeResponse,
} from '../services/api';

export function mountAnimePage(container: HTMLElement): void {
  let query = '';
  let limit = 5;
  let searchResults: AnimeSearchResult[] = [];
  let suggestionQuery = '';
  let suggestionError: string | null = null;
  let detachAutocomplete: (() => void) | null = null;
  let selectedAnimeId: number | null = null;
  let recommendations: SimilarAnimeResponse | null = null;

  let searching = false;
  let loadingRecs = false;
  let errorMsg: string | null = null;

  let videoState: VideoSectionState | null = null;
  let videoAnimeId: number | null = null;

  async function handleSearch() {
    const trimmed = query.trim();
    if (!trimmed) {
      errorMsg = 'Please enter an anime title to search.';
      render();
      return;
    }
    const cachedResults = suggestionQuery === trimmed ? searchResults : null;
    detachAutocomplete?.();
    suggestionQuery = '';
    suggestionError = null;
    searching = true;
    errorMsg = null;
    searchResults = [];
    recommendations = null;
    selectedAnimeId = null;
    videoState = null;
    render();

    try {
      const results = cachedResults ?? (await searchAnime(trimmed, 8)).results;
      const directMatch = findUnambiguousResult(results, trimmed);
      if (directMatch) {
        searchResults = [];
        await loadRecommendations(directMatch.id);
      } else {
        searchResults = results;
      }
      if (results.length === 0) {
        errorMsg = `No anime found for "${trimmed}".`;
      } else if (!directMatch && searchResults.length > 0) {
        errorMsg = 'Choose a title below to continue.';
      }
    } catch (err) {
      errorMsg =
        err instanceof Error ? err.message : 'Failed to search AniList.';
    } finally {
      searching = false;
      render();
    }
  }

  async function loadRecommendations(animeId: number) {
    selectedAnimeId = animeId;
    searchResults = [];
    suggestionQuery = '';
    loadingRecs = true;
    errorMsg = null;
    recommendations = null;
    videoState = null;
    render();

    try {
      recommendations = await getSimilarAnime(animeId, limit);
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) {
        errorMsg = `${err.message} Try selecting another AniList title.`;
      } else {
        errorMsg =
          err instanceof Error
            ? err.message
            : 'Failed to load recommendations.';
      }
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
    const suggestionsHtml =
      searchResults.length > 0
        ? `
          <h2 class="section-title">Choose a matching title</h2>
          ${renderAnimeSuggestions(searchResults)}
        `
        : suggestionError
          ? `<div class="status-box error">${escapeHtml(suggestionError)}</div>`
          : '';

    const recsHtml = recommendations
      ? `
        <h2 class="section-title">
          <span>Similar to ${escapeHtml(recommendations.source.title)}</span>
        </h2>
        ${
          recommendations.recommendations.length > 0
            ? `<div class="results-grid">
                ${recommendations.recommendations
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
            : `<div class="status-box">No similar anime found.</div>`
        }
      `
      : '';

    const formHtml = `
      <form class="search-box" id="anime-search-form">
        <div class="search-box__input-wrap">
          <svg class="search-box__icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <circle cx="11" cy="11" r="8"></circle>
            <line x1="21" y1="21" x2="16.65" y2="16.65"></line>
          </svg>
          <input
            type="text"
            id="anime-query-input"
            class="search-box__input"
            placeholder="Try Naruto, Jujutsu Kaisen..."
            value="${escapeHtml(query)}"
            autocomplete="off"
          />
          <div id="anime-suggestions" class="autocomplete-panel">${suggestionsHtml}</div>
        </div>
        <button type="submit" class="search-box__btn" ${searching ? 'disabled' : ''}>
          ${searching ? 'Searching...' : 'Search'}
        </button>
      </form>
      <div class="slider-row">
        <label for="anime-limit-slider">Results: <strong id="anime-limit-val">${limit}</strong></label>
        <input id="anime-limit-slider" type="range" min="1" max="15" value="${limit}" />
      </div>
    `;

    const contentHtml = `
      ${errorMsg ? `<div class="status-box error">${escapeHtml(errorMsg)}</div>` : ''}
      ${searching ? `<div class="status-box">Searching AniList...</div>` : ''}
      ${loadingRecs ? `<div class="status-box">Finding similar anime...</div>` : ''}
      ${recsHtml}
      ${videoState ? renderVideoSection(videoState) : ''}
    `;

    container.innerHTML = renderPageLayout({
      theme: 'anime',
      bannerLabel: 'ANIME MATCH',
      bannerTitle: 'Find anime like the ones you love',
      bannerSubtitle:
        'Search any series, pick the exact title, and get ranked matches by story and theme.',
      bannerImage: '/images/anime-match.jpg',
      bannerImageAlt: 'Original artwork for Anime Match',
      searchHeading: 'ANIME <span class="accent">MATCH</span>',
      searchDescription: 'Pick an anime you love and get shows with the same vibe.',
      formHtml,
      suggestionQueries: [
        'Naruto',
        'Attack on Titan',
        'Jujutsu Kaisen',
        'Death Note',
        'Chainsaw Man',
        'Demon Slayer',
      ],
      steps: [
        { title: 'Search an anime', description: 'Any show you have watched and loved.' },
        { title: 'Pick the right title', description: 'Choose the exact season or series.' },
        { title: 'Get your matches', description: 'Ranked by story, mood, and themes.' },
      ],
      showSteps:
        !searching &&
        !loadingRecs &&
        !recommendations &&
        !videoState &&
        searchResults.length === 0,
      contentHtml,
    });

    const form = container.querySelector<HTMLFormElement>('#anime-search-form');
    const input =
      container.querySelector<HTMLInputElement>('#anime-query-input');
    const slider = container.querySelector<HTMLInputElement>(
      '#anime-limit-slider',
    );

    attachSuggestionChips(container, 'anime-query-input', 'anime-search-form');

    input?.addEventListener('input', () => {
      query = input.value;
      searchResults = [];
      suggestionQuery = '';
      suggestionError = null;
      const suggestions = container.querySelector('#anime-suggestions');
      if (suggestions) suggestions.innerHTML = '';
    });
    detachAutocomplete?.();
    if (input) {
      detachAutocomplete = attachAutocomplete(
        input,
        async (value) => (await searchAnime(value, 8)).results,
        (results, searchedQuery, error) => {
          searchResults = results;
          suggestionQuery = error ? '' : searchedQuery;
          suggestionError = error
            ? 'Suggestions are unavailable. Press Enter to try the search.'
            : null;
          const suggestions = container.querySelector('#anime-suggestions');
          if (suggestions) {
            suggestions.innerHTML =
              searchResults.length > 0
                ? `
                  <h2 class="section-title">Choose a matching title</h2>
                  ${renderAnimeSuggestions(searchResults)}
                `
                : suggestionError
                  ? `<div class="status-box error">${escapeHtml(suggestionError)}</div>`
                  : '';
            suggestions
              .querySelectorAll<HTMLButtonElement>('[data-select-anime]')
              .forEach((button) => {
                button.addEventListener('click', () => {
                  void loadRecommendations(Number(button.dataset.selectAnime));
                });
              });
          }
        },
      );
    }

    slider?.addEventListener('input', () => {
      limit = Number(slider.value);
      const valEl = container.querySelector('#anime-limit-val');
      if (valEl) valEl.textContent = String(limit);
    });

    slider?.addEventListener('change', () => {
      if (selectedAnimeId !== null) {
        void loadRecommendations(selectedAnimeId);
      }
    });

    form?.addEventListener('submit', (e) => {
      e.preventDefault();
      void handleSearch();
    });

    container
      .querySelectorAll<HTMLButtonElement>('[data-select-anime]')
      .forEach((btn) => {
        btn.addEventListener('click', () => {
          const id = Number(btn.dataset.selectAnime);
          void loadRecommendations(id);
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
          void loadExploreVideos(
            videoAnimeId,
            recommendations?.source.title || 'Anime',
            true,
          );
        }
      });
  }

  render();
}
