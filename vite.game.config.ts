import { defineConfig } from 'vite';
import { playerStages } from './vite.config';
// The player installer's content: the game only (no workshop pages).
export default defineConfig({
  plugins: [playerStages()],
  build: {
    outDir: 'dist-game',
    rollupOptions: { input: { game: 'index.html' } },
  },
});
