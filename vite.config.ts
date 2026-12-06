import { defineConfig } from 'vite';

export default defineConfig({
  server: {
    port: 5173,
    host: '127.0.0.1',
    strictPort: true,
    watch: {
      // 编辑器/工具写入时产生的临时目录会让 fs watcher 报 EBUSY；
      // tests/ 与 scripts/ 不参与 HMR，也一并忽略以避开文件锁。
      ignored: ['**/.*.tmpdir/**', '**/*.tmp', '**/.git/**', '**/tests/**', '**/scripts/**'],
    },
  },
  build: { target: 'es2022', sourcemap: true },
});
