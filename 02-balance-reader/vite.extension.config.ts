import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function copyExtensionAssets(): Plugin {
  return {
    name: 'copy-extension-assets',
    closeBundle() {
      const outDir = path.resolve(__dirname, 'dist-extension');
      const extDir = path.resolve(__dirname, 'extension');
      const iconsSrcDir = path.resolve(__dirname, 'public/ext-icons');
      const iconsOutDir = path.resolve(outDir, 'icons');

      fs.mkdirSync(outDir, { recursive: true });
      fs.mkdirSync(iconsOutDir, { recursive: true });

      const staticFiles = [
        'manifest.json',
        'service-worker.js',
        'content-script.js',
        'theme-init.js',
      ];
      for (const file of staticFiles) {
        fs.copyFileSync(path.resolve(extDir, file), path.resolve(outDir, file));
      }

      for (const size of [16, 32, 48, 128]) {
        const iconName = `icon-${size}.png`;
        fs.copyFileSync(path.resolve(iconsSrcDir, iconName), path.resolve(iconsOutDir, iconName));
      }
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [react(), copyExtensionAssets()],
  build: {
    outDir: 'dist-extension',
    emptyOutDir: true,
    target: 'es2022',
    rollupOptions: {
      input: {
        sidepanel: path.resolve(__dirname, 'sidepanel.html'),
        reader: path.resolve(__dirname, 'reader.html'),
      },
    },
  },
  optimizeDeps: {
    exclude: ['pdfjs-dist'],
  },
});
