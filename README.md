# AniMatch

AniMatch helps you discover anime with similar stories and themes, find real-world videos inspired by anime, and work backwards from a movie, TV show, or topic to matching anime.

The project is a TypeScript application with a Vite frontend and a NestJS backend. It uses AniList for anime metadata, TMDB for movie and TV search, YouTube Data API for videos, and Cloudflare Workers AI for text embeddings.

Try it out:
https://ani-match-watch-track.vercel.app/

## Features

- **Anime Match:** Search AniList, choose an anime, and get similar titles ranked against the saved anime catalog. Explore YouTube videos for a recommendation when you want.
- **Beyond Anime:** Choose an anime and discover real-world videos related to its themes. Videos are searched and filtered on demand.
- **Reverse Discovery:** Search for a movie or TV show, or enter a free-text topic, to find anime with related themes.
- Autocomplete suggestions, direct search, poster cards, embedded YouTube playback, and paginated video results.
- On-demand embedding for supported inputs that are missing from the saved vector catalog.

Recommendations are ranked against the project's saved candidate catalogs. AniList search results help identify the exact anime to use as an input; AniList is not the complete live recommendation candidate pool.

## Technology

| Area | Technology |
|---|---|
| Frontend | TypeScript, Vite, HTML, CSS |
| Backend | NestJS, TypeScript |
| Anime metadata and search | AniList GraphQL |
| Movie and TV search | TMDB |
| Video discovery | YouTube Data API v3 |
| Text embeddings | Cloudflare Workers AI, `@cf/baai/bge-small-en-v1.5` by default |
| Recommendation candidates | JSON metadata and binary vector files |
| Similarity | Normalized embedding vectors and dot-product ranking |

## Project structure

```text
AniMatch/
├── backend/
│   ├── data/                 # Saved anime/movie metadata and vector catalogs
│   ├── scripts/              # Catalog generation utilities
│   └── src/
│       ├── anime/            # AniList search and anime metadata
│       ├── movies/           # TMDB search and source-text resolution
│       ├── youtube/          # YouTube queries, filtering, and ranking
│       ├── embeddings/       # Cloudflare client and catalog storage
│       ├── recommendations/ # Recommendation endpoints and similarity ranking
│       └── common/           # Shared types, configuration, and utilities
└── frontend/
    ├── public/images/        # Landing and page artwork
    └── src/
        ├── components/       # Shared layout, cards, navigation, and player
        ├── pages/            # Anime Match, Beyond Anime, Reverse Discovery
        ├── services/         # Backend API client
        └── styles/           # App and reference responsive styles
```

The `frontend check/` directory is a visual prototype. Its layouts and styles were adapted into the routed Vite frontend; its demo scripts and hard-coded data are not used by the production application.

## Run locally

Use a recent Node.js LTS release and npm. Install dependencies separately in each application directory.

### 1. Configure the backend

Create `backend/.env` with the provider credentials you need:

```dotenv
FRONTEND_URL=http://localhost:5173
YOUTUBE_API_KEY=your_youtube_data_api_key
TMDB_ACCESS_TOKEN=your_tmdb_api_read_access_token
CLOUDFLARE_ACCOUNT_ID=your_cloudflare_account_id
CLOUDFLARE_API_TOKEN=your_workers_ai_api_token
# Optional; defaults to @cf/baai/bge-small-en-v1.5
CLOUDFLARE_EMBEDDING_MODEL=@cf/baai/bge-small-en-v1.5
```

Keep credentials private. Do not commit `.env` files or put provider secrets in frontend configuration. AniList search does not require a key. Some features can work without every provider configured, but movie search, YouTube, or on-demand/semantic embeddings require their respective credentials.

Install and start the backend:

```powershell
cd backend
npm ci
npm run start:dev
```

The API listens on port `3000` by default and uses the `/api` prefix. The backend also honors the `PORT` environment variable.

### 2. Configure and start the frontend

Create `frontend/.env.local`:

```dotenv
VITE_API_BASE_URL=http://localhost:3000
```

Then install and start Vite:

```powershell
cd frontend
npm ci
npm run dev
```

Open the local URL printed by Vite (normally `http://localhost:5173`). The frontend calls the backend at `VITE_API_BASE_URL` and appends `/api/...` endpoints. If the variable is omitted, the frontend defaults to `http://localhost:3000`.

## Application routes

The frontend uses hash-based routes:

| Route | Feature |
|---|---|
| `#/` | Home |
| `#/anime` | Anime Match |
| `#/beyond` | Beyond Anime |
| `#/discovery` | Reverse Discovery |

## Data flow

### Anime Match

1. The frontend calls `GET /api/anime/search`; the backend searches AniList.
2. The selected AniList ID is sent to `GET /api/recommendations/anime`.
3. The backend fetches live AniList metadata for the exact selected ID, even when saved vectors exist. It embeds the cleaned synopsis and genres/tags as themes. If the description is missing, it tries Wikipedia. If live lookup or embedding fails, an available saved vector is used as a fallback.
4. The selected anime is ranked against the saved anime candidate catalog. Batched AniList lookups provide current genres and missing posters for recommendations, with catalog metadata as a fallback.
5. Explore Videos calls `GET /api/youtube/explore`, which uses YouTube search and returns paginated, embeddable videos.

### Beyond Anime

1. Anime search and selection use AniList, as above.
2. `GET /api/youtube/beyond` resolves the selected anime by its AniList ID and derives real-world subjects from available metadata.
3. The backend searches YouTube, filters franchise-oriented results, and ranks by topic relevance. Semantic reranking uses a bounded Cloudflare embedding batch when available; the service reports when it falls back to keyword ranking.
4. The frontend displays videos directly with embedded playback and pagination.

### Reverse Discovery

1. Movie/TV search calls `GET /api/movies/search`, backed by TMDB.
2. Selecting a result sends its TMDB ID and media type to `GET /api/recommendations/reverse`. The backend fetches current TMDB details and embeds its overview and genre names. If TMDB has no overview, it falls back to Wikidata/Wikipedia text and uses themes when available.
3. The input is ranked against the saved anime candidate catalog. Reverse Discovery does not use the saved movie embedding catalog.
4. Free-text mode sends the topic directly and does not require TMDB or a Wikipedia lookup.
5. Anime recommendations can use the same Explore Videos action as Anime Match.

AniList IDs, TMDB IDs, and Wikidata identifiers are separate. Wikidata is used to find cross-referenced source information; Wikipedia provides text when a usable match exists. Neither is the recommendation candidate catalog.

## Backend API

All routes are prefixed with `/api`.

| Method and route | Purpose |
|---|---|
| `GET /api/anime/search?q=...&limit=...` | Search anime titles through AniList |
| `GET /api/recommendations/anime?animeId=...&limit=...` | Similar anime recommendations |
| `GET /api/recommendations/beyond?animeId=...&limit=...` | Saved movie recommendations for an anime (backend endpoint) |
| `GET /api/recommendations/reverse?movieId=...&mediaType=movie\|tv&limit=...` | Anime recommendations from a TMDB item |
| `GET /api/recommendations/reverse?topic=...&limit=...` | Anime recommendations from a text topic |
| `GET /api/movies/search?q=...&type=multi\|movie\|tv&limit=...` | Search movies and TV through TMDB |
| `GET /api/youtube/explore?animeId=...&limit=...&pageToken=...` | Explore videos for an anime |
| `GET /api/youtube/beyond?animeId=...&limit=...&pageToken=...` | Real-world topic videos for an anime |

Video requests accept up to 20 results per page. `pageToken` continues a YouTube search.

## Build and tests

Build the frontend:

```powershell
cd frontend
npm run build
```

Build the backend:

```powershell
cd backend
npm run build
```

Run backend unit tests:

```powershell
cd backend
npm test
```

Run the compiled backend:

```powershell
cd backend
npm run start:prod
```

## Deployment

The frontend and backend are separate deployable applications. A typical setup is a Render Web Service for the backend and a static-site host such as Render Static Sites or Vercel for the frontend.

### Backend on Render

- Root directory: `backend`
- Build command: `npm ci --include=dev && npm run build`
- Start command: `npm run start:prod`
- Configure `FRONTEND_URL` to the exact deployed frontend origin.
- Add `YOUTUBE_API_KEY`, `TMDB_ACCESS_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, and `CLOUDFLARE_API_TOKEN` in Render's environment settings as required.
- Render provides `PORT`; the backend reads it.
- Include the `backend/data/` JSON and binary catalog files in the deployment source.

### Frontend on Vercel or Render Static Site

- Root directory: `frontend`
- Build command: `npm ci && npm run build`
- Output/publish directory: `dist`
- Set the build-time variable `VITE_API_BASE_URL` to the public backend origin, without `/api` (for example `https://your-service.onrender.com`).

The app's hash routes do not need additional rewrite rules. `VITE_API_BASE_URL` is public configuration, not a secret. The backend CORS origin must match the deployed frontend origin.

The saved catalogs are files. Ensure they are shipped with the backend; do not assume generated or refreshed files persist on an ephemeral hosting filesystem.

## Notes and limitations

- Recommendations are limited to candidates present in the saved catalog; AniList search is used to find the input anime, not to dynamically fetch every recommendation candidate.
- An unindexed anime can be used as input when AniList provides usable metadata and the embedding provider is configured. Indexed anime can fall back to their saved vectors if live resolution or embedding fails.
- Movie-based Reverse Discovery may need Wikidata/Wikipedia when TMDB has no overview. Free-text topic mode remains available when no usable movie description or themes can be resolved.
- YouTube availability depends on API credentials, quota, and embeddability of returned videos.
- Beyond Anime semantic reranking depends on Cloudflare Workers AI; the backend can fall back to keyword ranking.
- No user accounts or database are required by the current application.
