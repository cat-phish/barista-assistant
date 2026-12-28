import vue from '@vitejs/plugin-vue';
import { defineConfig } from 'vitest/config';

const ISOLATED_FILES = [
  'src/composables/useAnalysis.test.ts',
  'src/stores/auth.test.ts',
  'src/stores/labelRead.test.ts',
];

const COMPONENT_FILES = 'src/components/**/*.test.ts';

// Unit tests for pure helpers need no DOM; mounted component tests get jsdom.
export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: 'unit',
          include: ['src/**/*.test.ts'],
          exclude: [...ISOLATED_FILES, COMPONENT_FILES],
          isolate: false,
        },
      },
      {
        test: {
          name: 'isolated',
          include: ISOLATED_FILES,
          isolate: true,
        },
      },
      {
        plugins: [vue()],
        test: {
          name: 'components',
          include: [COMPONENT_FILES],
          environment: 'jsdom',
          // One jsdom per worker instead of one per file; files stay isolated.
          pool: 'vmThreads',
        },
      },
    ],
  },
});
