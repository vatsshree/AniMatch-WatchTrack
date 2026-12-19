import {
  attachAutocomplete,
  escapeHtml,
  findUnambiguousResult,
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
  getBeyondVideos,
  searchAnime,
} from '../services/api';

export function mountBeyondPage(container: HTMLElement): void {
  let query = '';
  let searchResults: AnimeSearchResult[] = [];
  let suggestionQuery = '';
  let suggestionError: string | null = null;
  let detachAutocomplete: (() => void) | null = null;
  let selectedAnimeId: number | null = null;
  let searching = false;
  let errorMsg: string | null = null;
  let videoState: VideoSectionState | null = null;

  async function handleSearch(): Promise<void> {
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
    videoState = null;
    render();

    try {
      const results = cachedResults ?? (await searchAnime(trimmed, 8)).results;
      const directMatch = findUnambiguousResult(results, trimmed);
      if (directMatch) {
        await loadBeyond(directMatch.id, directMatch.title);
      } else {
        searchResults = results;
        if (searchResults.length === 0) {
          errorMsg = `No anime found for "${trimmed}".`;
        } else {
          errorMsg =
            'Choose a matching title to find related real-world videos.';
        }
      }
    } catch (error) {
      errorMsg =
        error instanceof Error ? error.message : 'Failed to search AniList.';
    } finally {
      searching = false;
      render();
    }
  }

  async function loadBeyond(animeId: number, title: string): Promise<void> {
    selectedAnimeId = animeId;
    searchResults = [];
    suggestionQuery = '';
    suggestionError = null;
    errorMsg = null;
    videoState = {
      heading: `Real-World Videos — ${title}`,
      videos: [],
      nextPageToken: null,
      activeVideoId: null,
      activeVideoTitle: null,
      loading: true,
      error: null,
    };
    render();

    try {
      const data = await getBeyondVideos(animeId, undefined, 20);
      if (videoState) {
        videoState.videos = data.videos;
        videoState.nextPageToken = data.nextPageToken;
        videoState.notice = data.notice;
      }
    } catch (error) {
      if (videoState) {
        videoState.error =
          error instanceof Error
            ? error.message
            : 'Failed to load real-world videos.';
      }
    } finally {
      if (videoState) videoState.loading = false;
      render();
    }
  }

  async function loadMoreVideos(): Promise<void> {
    if (!selectedAnimeId || !videoState || !videoState.nextPageToken) return;
    videoState.loading = true;
    videoState.error = null;
    render();

    try {
      const data = await getBeyondVideos(
        selectedAnimeId,
        videoState.nextPageToken,
        20,
      );
      videoState.videos = appendUniqueVideos(videoState.videos, data.videos);
      videoState.nextPageToken = data.nextPageToken;
      videoState.notice = data.notice;
    } catch (error) {
      videoState.error =
        error instanceof Error ? error.message : 'Failed to load more videos.';
    } finally {
      videoState.loading = false;
      render();
    }
  }

  function render(): void {
    const suggestionsHtml =
      searchResults.length > 0
        ? `
          <h2 class="section-title">Choose a matching title</h2>
          ${renderAnimeSuggestions(searchResults)}
        `
        : '';

    const formHtml = `
      <form class="search-box" id="beyond-search-form">
        <div class="search-box__input-wrap">
          <svg class="search-box__icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <circle cx="11" cy="11" r="8"></circle>
            <line x1="21" y1="21" x2="16.65" y2="16.65"></line>
          </svg>
          <input
            type="text"
            id="beyond-query-input"
            class="search-box__input"
            placeholder="Try Naruto, Dandadan, Death Note..."
            value="${escapeHtml(query)}"
            autocomplete="off"
          />
          <div id="beyond-suggestions" class="autocomplete-panel">${suggestionsHtml}</div>
        </div>
        <button type="submit" class="search-box__btn" ${searching ? 'disabled' : ''}>
          ${searching ? 'Searching...' : 'Search'}
        </button>
      </form>
    `;

    const contentHtml = `
      ${errorMsg ? `<div class="status-box error">${escapeHtml(errorMsg)}</div>` : ''}
      ${searching ? `<div class="status-box">Searching AniList...</div>` : ''}
      ${videoState ? renderVideoSection(videoState) : ''}
    `;

    container.innerHTML = renderPageLayout({
      theme: 'beyond',
      bannerLabel: 'BEYOND ANIME',
      bannerTitle: 'Real-world subjects beyond anime',
      bannerSubtitle:
        "Discover documentaries, explanations, and factual videos connected to an anime's themes.",
      bannerImage: '/images/beyond-banner.jpg',
      bannerImageAlt: 'Original artwork for Beyond Anime',
      searchHeading: 'BEYOND <span class="accent">ANIME</span>',
      searchDescription:
        'Start with an anime you love and explore relevant real-world videos.',
      formHtml,
      suggestionQueries: [
        'Naruto',
        'Attack on Titan',
        'Jujutsu Kaisen',
        'One Piece',
        'Demon Slayer',
      ],
      steps: [
        { title: 'Search an anime', description: 'Start from any show you enjoyed.' },
        { title: 'Confirm the title', description: 'Choose the exact series or season.' },
        { title: 'Explore beyond', description: 'Watch related real-world videos.' },
      ],
      showSteps:
        !searching &&
        !videoState &&
        searchResults.length === 0,
      contentHtml,
    });

    const form = container.querySelector<HTMLFormElement>(
      '#beyond-search-form',
    );
    const input = container.querySelector<HTMLInputElement>(
      '#beyond-query-input',
    );
    attachSuggestionChips(container, 'beyond-query-input', 'beyond-search-form');
    input?.addEventListener('input', () => {
      query = input.value;
      searchResults = [];
      suggestionQuery = '';
      suggestionError = null;
      const suggestions = container.querySelector('#beyond-suggestions');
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
          const suggestions = container.querySelector('#beyond-suggestions');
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
                  const item = searchResults.find(
                    (result) =>
                      result.id === Number(button.dataset.selectAnime),
                  );
                  if (item) void loadBeyond(item.id, item.title);
                });
              });
          }
        },
      );
    }
    form?.addEventListener('submit', (event) => {
      event.preventDefault();
      void handleSearch();
    });

    container
      .querySelectorAll<HTMLButtonElement>('[data-select-anime]')
      .forEach((button) => {
        button.addEventListener('click', () => {
          const item = searchResults.find(
            (result) => result.id === Number(button.dataset.selectAnime),
          );
          if (item) void loadBeyond(item.id, item.title);
        });
      });

    container
      .querySelectorAll<HTMLButtonElement>('.play-video-btn')
      .forEach((button) => {
        button.addEventListener('click', () => {
          if (!videoState) return;
          videoState.activeVideoId = button.dataset.videoId || null;
          videoState.activeVideoTitle = button.dataset.videoTitle || null;
          render();
        });
      });

    container
      .querySelector('.close-player-btn')
      ?.addEventListener('click', () => {
        if (!videoState) return;
        videoState.activeVideoId = null;
        videoState.activeVideoTitle = null;
        render();
      });

    container
      .querySelector('.load-more-videos-btn')
      ?.addEventListener('click', () => {
        void loadMoreVideos();
      });
  }

  render();
}
