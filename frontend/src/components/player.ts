import type { YouTubeVideoItem } from '../services/api';
import { escapeHtml } from './cards';

export interface VideoSectionState {
  heading: string;
  videos: YouTubeVideoItem[];
  nextPageToken: string | null;
  activeVideoId: string | null;
  activeVideoTitle: string | null;
  loading: boolean;
  error: string | null;
  notice?: string;
}

export function appendUniqueVideos(
  existing: YouTubeVideoItem[],
  incoming: YouTubeVideoItem[],
): YouTubeVideoItem[] {
  const seen = new Set(existing.map((video) => video.videoId));
  return [
    ...existing,
    ...incoming.filter((video) => {
      if (seen.has(video.videoId)) return false;
      seen.add(video.videoId);
      return true;
    }),
  ];
}

export function renderVideoSection(state: VideoSectionState): string {
  const playerHtml = state.activeVideoId
    ? `
      <div class="player-wrapper">
        <iframe
          class="player-frame"
          src="https://www.youtube.com/embed/${encodeURIComponent(state.activeVideoId)}?autoplay=1"
          title="${escapeHtml(state.activeVideoTitle || 'YouTube player')}"
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
          allowfullscreen
        ></iframe>
        <div class="player-bar">
          <span>Now Playing: <strong>${escapeHtml(state.activeVideoTitle || '')}</strong></span>
          <button type="button" class="btn-secondary close-player-btn">Close Player</button>
        </div>
      </div>
    `
    : '';

  const errorHtml = state.error
    ? `<div class="status-box error">${escapeHtml(state.error)}</div>`
    : '';

  const loadingHtml = state.loading
    ? `<div class="status-box">Loading videos...</div>`
    : '';
  const noticeHtml = state.notice
    ? `<div class="status-box">${escapeHtml(state.notice)}</div>`
    : '';

  const videosHtml =
    state.videos.length > 0
      ? `
        <div class="video-grid">
          ${state.videos
            .map(
              (v) => `
            <article class="video-card">
              <button
                type="button"
                class="video-card__thumb play-video-btn"
                data-video-id="${escapeHtml(v.videoId)}"
                data-video-title="${escapeHtml(v.title)}"
                aria-label="Play ${escapeHtml(v.title)}"
              >
                ${v.thumbnail ? `<img src="${escapeHtml(v.thumbnail)}" alt="" loading="lazy" />` : ''}
                <span class="video-card__play-icon" aria-hidden="true">▶</span>
              </button>
              <div class="video-card__body">
                <h3 class="video-card__title">${escapeHtml(v.title)}</h3>
                <p class="video-card__meta">${escapeHtml(v.channel)}</p>
              </div>
            </article>
          `,
            )
            .join('')}
        </div>
      `
      : !state.loading && !state.error
        ? `<div class="status-box">No embeddable videos found for this selection.</div>`
        : '';

  const loadMoreHtml = state.nextPageToken
    ? `
      <div class="load-more-row">
        <button type="button" class="btn-secondary load-more-videos-btn" ${state.loading ? 'disabled' : ''}>
          ${state.loading ? 'Loading...' : 'Load More Videos'}
        </button>
      </div>
    `
    : '';

  return `
    <section class="video-section">
      <h2 class="section-title">${escapeHtml(state.heading)}</h2>
      ${playerHtml}
      ${errorHtml}
      ${noticeHtml}
      ${videosHtml}
      ${loadingHtml}
      ${loadMoreHtml}
    </section>
  `;
}
