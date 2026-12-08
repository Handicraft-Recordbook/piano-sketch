export const APP_CACHE_PREFIX = 'piano-sketch-app-';
export const AUDIO_CACHE_NAME = 'piano-sketch-audio-v1';
export const SAMPLED_PIANO_ORIGIN = 'https://danigb.github.io';
export const SAMPLED_PIANO_PREFIX = '/samples/splendid-grand-piano/';

export interface GenerateServiceWorkerOptions {
  cacheVersion: string;
  precacheUrls: string[];
}

function isIgnoredAsset(normalizedRelative: string): boolean {
  if (!normalizedRelative) return true;
  if (normalizedRelative === 'sw.js' || normalizedRelative.endsWith('/sw.js')) {
    return true;
  }
  if (normalizedRelative.endsWith('.map')) {
    return true;
  }
  const baseName = normalizedRelative.split('/').pop() ?? '';
  return baseName === '.DS_Store' || baseName === 'Thumbs.db';
}

/**
 * Normalizes built asset paths into deterministic relative precache URLs (`./...`),
 * keeping `'./'` first and excluding `sw.js`, sourcemaps, and OS metadata files.
 */
export function normalizePrecachePaths(relativeFilePaths: string[]): string[] {
  const unique = new Set<string>(['./']);

  for (const rawPath of relativeFilePaths) {
    const normalized = rawPath.replace(/\\/g, '/').replace(/^(\.\/|\/)+/, '');
    if (isIgnoredAsset(normalized)) continue;
    unique.add(`./${normalized}`);
  }

  const rest = Array.from(unique)
    .filter((entry) => entry !== './')
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));

  return ['./', ...rest];
}

/**
 * Generates self-contained Service Worker source code for offline PWA execution.
 */
export function generateServiceWorkerSource(
  options: GenerateServiceWorkerOptions
): string {
  const cacheVersion = options.cacheVersion.trim() || 'v1';
  const appCacheName = `${APP_CACHE_PREFIX}${cacheVersion}`;
  const precacheUrls = normalizePrecachePaths(options.precacheUrls);

  return `// Auto-generated at build time by PianoSketch Offline PWA plugin
const APP_CACHE_PREFIX = ${JSON.stringify(APP_CACHE_PREFIX)};
const APP_CACHE = ${JSON.stringify(appCacheName)};
const AUDIO_CACHE = ${JSON.stringify(AUDIO_CACHE_NAME)};
const SAMPLED_PIANO_ORIGIN = ${JSON.stringify(SAMPLED_PIANO_ORIGIN)};
const SAMPLED_PIANO_PREFIX = ${JSON.stringify(SAMPLED_PIANO_PREFIX)};
const PRECACHE_URLS = ${JSON.stringify(precacheUrls, null, 2)};

function toScopeUrl(relPath) {
  return new URL(relPath, self.registration.scope).href;
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(APP_CACHE).then((cache) => {
      return cache.addAll(
        PRECACHE_URLS.map(
          (relPath) => new Request(toScopeUrl(relPath), { cache: 'reload' })
        )
      );
    })
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.map((key) => {
            if (key.startsWith(APP_CACHE_PREFIX) && key !== APP_CACHE) {
              return caches.delete(key);
            }
            return Promise.resolve(false);
          })
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

async function handleSampledAudioRequest(request) {
  const audioCache = await caches.open(AUDIO_CACHE);
  const cached = await audioCache.match(request, { ignoreVary: true });
  if (cached) {
    return cached;
  }

  try {
    const response = await fetch(request);
    if (response && (response.ok || response.type === 'opaque')) {
      await audioCache.put(request, response.clone());
    }
    return response;
  } catch {
    return Response.error();
  }
}

async function handleNavigationRequest(request) {
  const appCache = await caches.open(APP_CACHE);
  try {
    const networkResponse = await fetch(request);
    if (networkResponse && networkResponse.ok && networkResponse.type === 'basic') {
      await appCache.put(request, networkResponse.clone());
    }
    return networkResponse;
  } catch {
    return (
      (await appCache.match(request, { ignoreSearch: true, ignoreVary: true })) ||
      (await appCache.match(toScopeUrl('./index.html'), { ignoreVary: true })) ||
      (await appCache.match(toScopeUrl('./'), { ignoreVary: true })) ||
      Response.error()
    );
  }
}

async function handleStaticAssetRequest(request) {
  const appCache = await caches.open(APP_CACHE);
  const cached =
    (await appCache.match(request, { ignoreVary: true })) ||
    (await appCache.match(request.url, { ignoreVary: true })) ||
    (await caches.match(request, { ignoreVary: true }));
  if (cached) {
    return cached;
  }

  try {
    const networkResponse = await fetch(request);
    if (networkResponse && networkResponse.ok && networkResponse.type === 'basic') {
      await appCache.put(request, networkResponse.clone());
    }
    return networkResponse;
  } catch {
    return Response.error();
  }
}

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') {
    return;
  }

  let url;
  try {
    url = new URL(event.request.url);
  } catch {
    return;
  }

  if (
    url.origin === SAMPLED_PIANO_ORIGIN &&
    url.pathname.startsWith(SAMPLED_PIANO_PREFIX)
  ) {
    event.respondWith(handleSampledAudioRequest(event.request));
    return;
  }

  if (url.origin !== self.location.origin) {
    return;
  }

  if (url.pathname.endsWith('/sw.js')) {
    return;
  }

  if (event.request.mode === 'navigate') {
    event.respondWith(handleNavigationRequest(event.request));
    return;
  }

  event.respondWith(handleStaticAssetRequest(event.request));
});
`;
}
