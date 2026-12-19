export type PageRoute = 'home' | 'anime' | 'beyond' | 'discovery';

export function renderNavbar(activeRoute: PageRoute): string {
  const links: Array<{ route: PageRoute; label: string; hash: string }> = [
    { route: 'home', label: 'Home', hash: '#/' },
    { route: 'anime', label: 'Anime', hash: '#/anime' },
    { route: 'beyond', label: 'Beyond Anime', hash: '#/beyond' },
    { route: 'discovery', label: 'Reverse Discovery', hash: '#/discovery' },
  ];

  return `
    <header class="navbar">
      <div class="container navbar__inner">
        <a href="#/" class="navbar__logo" aria-label="AniMatch home">
          ANI<span class="accent">MATCH</span>
        </a>
        <nav class="navbar__links" aria-label="Main navigation">
          ${links
            .map(
              (link) => `
            <a href="${link.hash}" class="navbar__link ${activeRoute === link.route ? 'active' : ''}" ${activeRoute === link.route ? 'aria-current="page"' : ''}>
              ${link.label}
            </a>`,
            )
            .join('')}
        </nav>
      </div>
    </header>
  `;
}
