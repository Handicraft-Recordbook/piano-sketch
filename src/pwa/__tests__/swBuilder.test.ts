import { describe, expect, it } from 'vitest';
import {
  APP_CACHE_PREFIX,
  AUDIO_CACHE_NAME,
  SAMPLED_PIANO_ORIGIN,
  SAMPLED_PIANO_PREFIX,
  generateServiceWorkerSource,
  normalizePrecachePaths,
} from '../swBuilder';

describe('swBuilder', () => {
  it('normalizes relative asset paths, filters excluded files, and puts ./ first', () => {
    const normalized = normalizePrecachePaths([
      'assets\\index-abc123.js',
      '/assets/index-abc123.js',
      './index.html',
      'assets/index-abc123.js.map',
      'sw.js',
      'nested/sw.js',
      '.DS_Store',
      'assets/.DS_Store',
      'Thumbs.db',
      '',
      'manifest.webmanifest',
      'apple-touch-icon.png',
    ]);

    expect(normalized).toEqual([
      './',
      './apple-touch-icon.png',
      './assets/index-abc123.js',
      './index.html',
      './manifest.webmanifest',
    ]);
  });

  it('generates syntactically valid Service Worker source with versioned app cache and audio cache', () => {
    const source = generateServiceWorkerSource({
      cacheVersion: 'deadbeef1234',
      precacheUrls: [
        'index.html',
        'assets/main-xyz.js',
        'assets/style-123.css',
        'apple-touch-icon.png',
      ],
    });

    expect(() => new Function(source)).not.toThrow();
    expect(source).toContain(`${APP_CACHE_PREFIX}deadbeef1234`);
    expect(source).toContain(AUDIO_CACHE_NAME);
    expect(source).toContain(SAMPLED_PIANO_ORIGIN);
    expect(source).toContain(SAMPLED_PIANO_PREFIX);
    expect(source).toContain('"./assets/main-xyz.js"');
    expect(source).toContain('"./apple-touch-icon.png"');
    expect(source).toContain('SKIP_WAITING');
    expect(source).toContain("cache: 'reload'");
    expect(source).toContain('ignoreVary: true');
    expect(source).toContain("url.pathname.endsWith('/sw.js')");
    expect(source).toContain(
      'key.startsWith(APP_CACHE_PREFIX) && key !== APP_CACHE'
    );
  });
});
