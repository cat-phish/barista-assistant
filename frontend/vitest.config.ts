import vue from '@vitejs/plugin-vue';
import { defineConfig } from 'vitest/config';

const ISOLATED_FILES = [
  'src/composables/useAnalysis.test.ts',
  'src/stores/auth.test.ts',
  'src/stores/labelRead.test.ts',
];

// A view's test is named after it (BrewView.test.ts), so helper tests beside it stay in unit.
const MOUNTED_FILES = ['src/components/**/*.test.ts', 'src/views/**/*View.test.ts'];

// Unit tests for pure helpers need no DOM; mounted component and view tests get jsdom.
export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: 'unit',
          include: ['src/**/*.test.ts'],
          exclude: [...ISOLATED_FILES, ...MOUNTED_FILES],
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
          include: MOUNTED_FILES,
          environment: 'jsdom',
          // One jsdom per worker instead of one per file; files stay isolated.
          pool: 'vmThreads',
        },
      },
    ],
  },
});
