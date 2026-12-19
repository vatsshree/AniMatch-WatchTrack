import { escapeHtml } from './cards';

export type PageTheme = 'anime' | 'beyond' | 'reverse';

export interface PageStep {
  title: string;
  description: string;
}

export interface PageLayoutOptions {
  theme: PageTheme;
  bannerLabel: string;
  bannerTitle: string;
  bannerSubtitle: string;
  bannerImage: string;
  bannerImageAlt: string;
  searchHeading: string;
  searchDescription: string;
  formHtml: string;
  suggestionQueries: string[];
  steps: PageStep[];
  showSteps: boolean;
  contentHtml: string;
}

export function renderPageLayout(options: PageLayoutOptions): string {
  const stepsHtml = options.showSteps
    ? `
      <section class="how-it-works">
        <p class="section-eyebrow">HOW IT WORKS</p>
        <div class="steps-grid">
          ${options.steps
            .map(
              (step, index) => `
                <article class="step-card">
                  <span class="step-card__num">${index + 1}</span>
                  <div>
                    <h3 class="step-card__title">${escapeHtml(step.title)}</h3>
                    <p class="step-card__desc">${escapeHtml(step.description)}</p>
                  </div>
                </article>
              `,
            )
            .join('')}
        </div>
      </section>
    `
    : '';

  const suggestionsHtml =
    options.suggestionQueries.length > 0
      ? `
        <div class="chips" aria-label="Suggested searches">
          <span class="chips__label">Try these:</span>
          ${options.suggestionQueries
            .map(
              (query) => `
                <button type="button" class="chip" data-query="${escapeHtml(query)}">
                  ${escapeHtml(query)}
                </button>
              `,
            )
            .join('')}
        </div>
      `
      : '';

  return `
    <main class="tab-page theme-${options.theme}">
      <div class="container">
        <section class="banner">
          <div class="banner__content">
            <span class="banner__label">${escapeHtml(options.bannerLabel)}</span>
            <h1 class="banner__title">${escapeHtml(options.bannerTitle)}</h1>
            <p class="banner__subtitle">${escapeHtml(options.bannerSubtitle)}</p>
          </div>
          <div class="banner__art">
            <img src="${escapeHtml(options.bannerImage)}" alt="${escapeHtml(options.bannerImageAlt)}" />
          </div>
        </section>

        <section class="search-header">
          <div>
            <h2 class="search-header__title">${options.searchHeading}</h2>
            <p class="search-header__desc">${escapeHtml(options.searchDescription)}</p>
          </div>
          <div class="search-header__controls">
            ${options.formHtml}
            ${suggestionsHtml}
          </div>
        </section>

        ${stepsHtml}
        ${options.contentHtml}
      </div>
    </main>
  `;
}

export function attachSuggestionChips(
  container: HTMLElement,
  inputId: string,
  formId: string,
): void {
  const input = container.querySelector<HTMLInputElement>(`#${inputId}`);
  const form = container.querySelector<HTMLFormElement>(`#${formId}`);
  if (!input || !form) return;

  container.querySelectorAll<HTMLButtonElement>('[data-query]').forEach((chip) => {
    chip.addEventListener('click', () => {
      input.value = chip.dataset.query || '';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      form.requestSubmit();
    });
  });
}
