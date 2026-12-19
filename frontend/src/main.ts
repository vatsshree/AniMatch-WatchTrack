import './styles/style.css';
import './styles/reference/base.css';
import './styles/reference/home.css';
import './styles/reference/tabs.css';
import './styles/reference/video.css';
import './styles/reference/mobile.css';
import { renderNavbar, type PageRoute } from './components/navbar';
import { mountAnimePage } from './pages/anime';
import { mountBeyondPage } from './pages/beyond';
import { mountDiscoveryPage } from './pages/discovery';

function getRoute(): PageRoute {
  const hash = window.location.hash.replace(/^#\/?/, '').toLowerCase();
  if (hash === 'anime') return 'anime';
  if (hash === 'beyond') return 'beyond';
  if (hash === 'discovery') return 'discovery';
  return 'home';
}

function renderHome(container: HTMLElement): void {
  container.innerHTML = `
    <main>
      <section class="hero">
        <div class="hero__glow" aria-hidden="true"></div>
        <div class="hero__scrim" aria-hidden="true"></div>
        <div class="container hero__grid">
          <div class="hero__content">
            <div class="pill-badge">
              <span class="pill-badge__dot"></span>
              ANIME DISCOVERY
            </div>
            <h1 class="hero__title">
              FIND YOUR NEXT<br />
              ANIME<br />
              <span class="accent">OBSESSION</span>
            </h1>
            <p class="hero__subtitle">
              Match anime, discover real-world videos beyond it, or work backwards from a movie or show you love.
            </p>
          </div>
          <div class="hero__art" aria-label="AniMatch manga artwork">
            <figure class="art-panel art-panel--left">
              <img src="/images/landing-2.jpg" alt="Hand-drawn manga artwork" />
            </figure>
            <figure class="art-panel art-panel--right">
              <img src="/images/landing-1.jpg" alt="Hand-drawn manga artwork" />
            </figure>
          </div>
        </div>
      </section>

      <section class="paths">
        <div class="container">
          <h2 class="paths__heading">CHOOSE YOUR <span class="accent">PATH</span></h2>
          <div class="paths__grid">
            <a href="#/anime" class="ticket ticket--yellow">
              <div class="ticket__top">
                <span class="ticket__label">ADMIT ONE &middot; 01</span>
                <h3 class="ticket__title">ANIME MATCH</h3>
                <p class="ticket__desc">Find anime like your favourite</p>
              </div>
              <div class="ticket__tear" aria-hidden="true"></div>
              <div class="ticket__bottom">
                <span class="ticket__open">Anime &rarr;</span>
                <span class="ticket__num">Search</span>
              </div>
            </a>
            <a href="#/beyond" class="ticket ticket--cyan">
              <div class="ticket__top">
                <span class="ticket__label">ADMIT ONE &middot; 02</span>
                <h3 class="ticket__title">BEYOND ANIME</h3>
                <p class="ticket__desc">Discover real-world videos connected to anime themes</p>
              </div>
              <div class="ticket__tear" aria-hidden="true"></div>
              <div class="ticket__bottom">
                <span class="ticket__open">YouTube Videos &rarr;</span>
                <span class="ticket__num">Explore</span>
              </div>
            </a>
            <a href="#/discovery" class="ticket ticket--purple">
              <div class="ticket__top">
                <span class="ticket__label">ADMIT ONE &middot; 03</span>
                <h3 class="ticket__title">REVERSE DISCOVERY</h3>
                <p class="ticket__desc">Start from a movie or topic, land on an anime</p>
              </div>
              <div class="ticket__tear" aria-hidden="true"></div>
              <div class="ticket__bottom">
                <span class="ticket__open">Discover Anime &rarr;</span>
                <span class="ticket__num">Search</span>
              </div>
            </a>
          </div>
        </div>
      </section>
    </main>
  `;
}

function renderApp(): void {
  const app = document.querySelector<HTMLDivElement>('#app');
  if (!app) return;

  const route = getRoute();
  document.body.className =
    route === 'discovery' ? 'theme-reverse' : `theme-${route}`;
  app.innerHTML = `
    ${renderNavbar(route)}
    <div id="page-root"></div>
  `;

  const pageRoot = document.querySelector<HTMLDivElement>('#page-root');
  if (!pageRoot) return;

  if (route === 'home') {
    renderHome(pageRoot);
  } else if (route === 'anime') {
    mountAnimePage(pageRoot);
  } else if (route === 'beyond') {
    mountBeyondPage(pageRoot);
  } else {
    mountDiscoveryPage(pageRoot);
  }
}

window.addEventListener('hashchange', renderApp);
renderApp();
