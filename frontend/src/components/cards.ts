export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export interface MediaCardOptions {
  id: number;
  title: string;
  imageUrl: string | null;
  genres: string[];
  score?: number;
  exploreButtonLabel?: string;
}

export interface SearchableResult {
  title: string;
  alternativeTitles?: string[];
}

export interface AnimeSuggestionResult extends SearchableResult {
  id: number;
  coverImage: string | null;
}

export function renderAnimeSuggestions(
  results: AnimeSuggestionResult[],
): string {
  return `
    <div class="search-suggestions" role="listbox" aria-label="Anime search suggestions">
      ${results
        .map(
          (item) => `
            <button type="button" class="search-suggestion" role="option" data-select-anime="${item.id}">
              <span class="search-suggestion__main">
                ${
                  item.coverImage
                    ? `<img class="search-suggestion__poster" src="${escapeHtml(item.coverImage)}" alt="" loading="lazy" />`
                    : `<span class="search-suggestion__poster search-suggestion__poster--empty" aria-hidden="true">${escapeHtml(item.title.slice(0, 1))}</span>`
                }
                <span class="search-suggestion__title">${escapeHtml(item.title)}</span>
              </span>
              <span class="search-suggestion-meta">AniList #${item.id}</span>
            </button>
          `,
        )
        .join('')}
    </div>
  `;
}

export function attachAutocomplete<T extends SearchableResult>(
  input: HTMLInputElement,
  search: (query: string) => Promise<T[]>,
  onResults: (results: T[], query: string, error?: unknown) => void,
): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let requestId = 0;

  const handleInput = (): void => {
    const query = input.value.trim();
    const currentRequestId = ++requestId;
    if (timer) clearTimeout(timer);

    if (query.length < 2) {
      onResults([], query);
      return;
    }

    timer = setTimeout(() => {
      void search(query)
        .then((results) => {
          if (currentRequestId === requestId) onResults(results, query);
        })
        .catch((error: unknown) => {
          if (currentRequestId === requestId) onResults([], query, error);
        });
    }, 300);
  };

  input.addEventListener('input', handleInput);
  return () => {
    requestId++;
    if (timer) clearTimeout(timer);
    input.removeEventListener('input', handleInput);
  };
}

function normalizeSearchTitle(value: string): string {
  return value
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

export function findUnambiguousResult<T extends SearchableResult>(
  results: T[],
  query: string,
): T | null {
  const normalizedQuery = normalizeSearchTitle(query);
  const exactMatches = results.filter((result) =>
    [result.title, ...(result.alternativeTitles ?? [])].some(
      (title) => normalizeSearchTitle(title) === normalizedQuery,
    ),
  );
  if (exactMatches.length === 1) return exactMatches[0];
  if (exactMatches.length === 0 && results.length === 1) return results[0];
  return null;
}

export function renderMediaCard(card: MediaCardOptions): string {
  const posterHtml = card.imageUrl
    ? `<img src="${escapeHtml(card.imageUrl)}" alt="${escapeHtml(card.title)} poster" loading="lazy" />`
    : `<div class="anime-card__fallback">${escapeHtml(card.title.slice(0, 1))}</div>`;

  const scoreHtml =
    typeof card.score === 'number'
      ? `<span class="match-badge ${
          card.score >= 0.75
            ? 'match-badge--high'
            : card.score >= 0.5
              ? 'match-badge--mid'
              : 'match-badge--low'
        }">Match ${(card.score * 100).toFixed(1)}%</span>`
      : '';

  const genresHtml =
    card.genres.length > 0
      ? `<div class="anime-card__genres">${card.genres
          .slice(0, 3)
          .map((g) => `<span class="genre-tag">${escapeHtml(g)}</span>`)
          .join('')}</div>`
      : '';

  const buttonHtml = card.exploreButtonLabel
    ? `<div class="anime-card__actions">
        <button type="button" class="btn-secondary explore-videos-btn" data-anime-id="${card.id}" data-anime-title="${escapeHtml(card.title)}">
          ${escapeHtml(card.exploreButtonLabel)}
        </button>
      </div>`
    : '';

  return `
    <article class="anime-card">
      <div class="anime-card__poster">
        ${posterHtml}
        ${scoreHtml}
      </div>
      <div class="anime-card__body">
        <h3 class="anime-card__title">${escapeHtml(card.title)}</h3>
        ${genresHtml}
        ${buttonHtml}
      </div>
    </article>
  `;
}
