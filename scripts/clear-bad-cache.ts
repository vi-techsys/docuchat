import { cacheDel } from '../src/lib/cache';

// Clear the cached embedding with wrong dimensions (3072 instead of 1536)
const badCacheKey = 'embed:787591a611e2454246a86f4dea43a52f9e8ea4dbd952fb8c451450fa7e097857';

async function clearBadCache() {
  try {
    await cacheDel(badCacheKey);
    console.log(`✅ Cleared bad cache key: ${badCacheKey}`);
  } catch (error) {
    console.error(`❌ Failed to clear cache key: ${error}`);
  }
}

clearBadCache();
