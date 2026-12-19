import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

// base を相対パスにして、GitHub Pages などのサブパス配信でもそのまま動くようにする
export default defineConfig({
  base: './',
  plugins: [react()],
  test: { environment: 'node' },
});
