import { AnimeRecord, MovieRecord } from '../src/common/types';
import { StorageService } from '../src/embeddings/storage.service';
import { SimilarityService } from '../src/recommendations/similarity.service';

function main() {
  const storage = new StorageService();
  const similarity = new SimilarityService();

  const animeCatalog = storage.loadCatalog<AnimeRecord>('anime');
  const movieCatalog = storage.loadCatalog<MovieRecord>('movies');

  const queryTitle = process.argv[2];
  const sourceAnime = queryTitle
    ? animeCatalog.metadata.items.find((a) => a.title.toLowerCase().includes(queryTitle.toLowerCase()))
    : animeCatalog.metadata.items[0];

  if (!sourceAnime || sourceAnime.synopsisRow === undefined) {
    throw new Error(`Source anime not found${queryTitle ? ` for "${queryTitle}"` : ''}`);
  }

  const sourceSynopsis = storage.getVectorAtRow(
    animeCatalog.vectors,
    sourceAnime.synopsisRow,
    animeCatalog.metadata.dimension,
  );
  const sourceTheme =
    sourceAnime.themeRow !== undefined
      ? storage.getVectorAtRow(animeCatalog.vectors, sourceAnime.themeRow, animeCatalog.metadata.dimension)
      : undefined;

  console.log(`\n=== Ranking Demo (from saved disk files) ===`);
  console.log(`Source Anime: ${sourceAnime.title}`);

  const animeMatches = similarity.rankBySimilarity({
    sourceSynopsis,
    sourceTheme,
    candidates: animeCatalog.metadata.items,
    candidateVectors: animeCatalog.vectors,
    dimension: animeCatalog.metadata.dimension,
    excludeId: sourceAnime.id,
    limit: 5,
  });

  console.log('\nTop Anime-to-Anime Matches:');
  animeMatches.forEach((m, idx) => {
    console.log(
      `  ${idx + 1}. ${m.item.title} | score=${m.score.toFixed(4)} (synopsis=${m.synopsisScore.toFixed(4)}, theme=${m.themeScore.toFixed(4)})`,
    );
  });

  const movieMatches = similarity.rankBySimilarity({
    sourceSynopsis,
    sourceTheme,
    candidates: movieCatalog.metadata.items,
    candidateVectors: movieCatalog.vectors,
    dimension: movieCatalog.metadata.dimension,
    limit: 5,
  });

  console.log('\nTop Anime-to-Movie Matches:');
  movieMatches.forEach((m, idx) => {
    console.log(
      `  ${idx + 1}. ${m.item.title} | score=${m.score.toFixed(4)} (synopsis=${m.synopsisScore.toFixed(4)}, theme=${m.themeScore.toFixed(4)})`,
    );
  });
}

main();
