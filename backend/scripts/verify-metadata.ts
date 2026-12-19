import { AnimeService } from '../src/anime/anime.service';
import { MoviesService } from '../src/movies/movies.service';
import { loadEnvFile } from '../src/common/utils';

async function main() {
  loadEnvFile();

  const animeService = new AnimeService();
  const moviesService = new MoviesService();

  console.log('--- Verifying AniList (Death Note) ---');
  const anime = await animeService.searchAnime('Death Note');
  if (!anime) {
    console.log('No anime found for "Death Note"');
  } else {
    console.log({
      id: anime.id,
      title: anime.title,
      genres: anime.genres,
      tags: anime.tags.slice(0, 5),
      rating: anime.rating,
      studio: anime.studio,
      hasCoverImage: Boolean(anime.coverImage),
      descriptionPreview: anime.description.slice(0, 100) + '...',
    });
  }

  console.log('\n--- Verifying TMDB (Interstellar) ---');
  const movie = await moviesService.searchMovie('Interstellar');
  if (!movie) {
    console.log('No movie found for "Interstellar"');
  } else {
    console.log({
      id: movie.id,
      title: movie.title,
      genres: movie.genres,
      rating: movie.rating,
      hasPosterPath: Boolean(movie.posterPath),
      overviewPreview: movie.overview.slice(0, 100) + '...',
    });
  }
}

main().catch((err) => {
  console.error('Metadata verification failed:', err instanceof Error ? err.message : err);
  process.exit(1);
});
