import { defineConfig } from 'vitest/config';

const ISOLATED_FILES = [
  'src/composables/useAnalysis.test.ts',
  'src/stores/auth.test.ts',
  'src/stores/labelRead.test.ts',
];

// Unit tests for pure helpers (no DOM needed).
export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: 'unit',
          include: ['src/**/*.test.ts'],
          exclude: ISOLATED_FILES,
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
    ],
  },
});
