import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { defineConfig, type Plugin, type ResolvedConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import {
  generateServiceWorkerSource,
  normalizePrecachePaths,
} from './src/pwa/swBuilder';

function collectRelativeFiles(rootDir: string, currentDir = rootDir): string[] {
  const entries = fs.readdirSync(currentDir, { withFileTypes: true });
  const results: string[] = [];

  for (const entry of entries) {
    const fullPath = path.join(currentDir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectRelativeFiles(rootDir, fullPath));
    } else if (entry.isFile()) {
      results.push(path.relative(rootDir, fullPath));
    }
  }

  return results;
}

function pianoSketchOfflinePwaPlugin(): Plugin {
  let outDir = 'dist';

  return {
    name: 'piano-sketch-offline-pwa',
    apply: 'build',
    configResolved(config: ResolvedConfig) {
      outDir = path.resolve(config.root, config.build.outDir);
    },
    closeBundle() {
      if (!fs.existsSync(outDir)) return;

      const relativeFiles = collectRelativeFiles(outDir);
      const precacheUrls = normalizePrecachePaths(relativeFiles);

      const hasher = crypto.createHash('sha256');
      for (const relUrl of precacheUrls) {
        if (relUrl === './') continue;
        const cleanRel = relUrl.slice(2);
        const absFile = path.join(outDir, cleanRel);
        if (!fs.existsSync(absFile)) continue;
        hasher.update(cleanRel);
        hasher.update('\0');
        hasher.update(fs.readFileSync(absFile));
        hasher.update('\0');
      }

      const cacheVersion = hasher.digest('hex').slice(0, 12);
      const swSource = generateServiceWorkerSource({
        cacheVersion,
        precacheUrls,
      });

      fs.writeFileSync(path.join(outDir, 'sw.js'), swSource, 'utf8');
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [react(), tailwindcss(), pianoSketchOfflinePwaPlugin()],
  server: {
    host: true,
    port: 5173,
  },
});
