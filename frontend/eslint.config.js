import { configs } from 'eslint-config-airbnb-extended/legacy';
import eslintPluginPrettierRecommended from 'eslint-plugin-prettier/recommended';

const eslintConfig = [
  {
    ignores: ['dist/', 'node_modules/', 'src/lib/api/schema.ts'],
  },
  ...configs.react.recommended,
  ...configs.react.hooks,
  ...configs.react.typescript,
  {
    files: ['public/sw.js'],
    languageOptions: {
      globals: {
        caches: 'readonly',
        clients: 'readonly',
        self: 'readonly',
      },
    },
    rules: {
      // Service-worker globals are legitimate here; Airbnb restricts them for
      // window code because `self`/`event` usually mean `window.self`/`window.event`.
      'no-restricted-globals': 'off',
    },
  },
  {
    files: ['src/test/**/*.ts', 'src/test/**/*.tsx', 'src/**/*.test.ts', 'src/**/*.test.tsx'],
    rules: {
      // Test frameworks (vitest, @testing-library) live in devDependencies.
      'import/no-extraneous-dependencies': 'off',
    },
  },
  {
    files: ['e2e/**/*.ts', 'playwright.config.ts'],
    languageOptions: {
      globals: {
        // Playwright specs run under Node, not the browser.
        process: 'readonly',
        Buffer: 'readonly',
      },
    },
    rules: {
      // @playwright/test lives in devDependencies.
      'import/no-extraneous-dependencies': 'off',
    },
  },
  {
    files: ['eslint.config.js', 'vite.config.ts'],
    rules: {
      'import/no-extraneous-dependencies': 'off',
      'import/no-unresolved': 'off',
    },
  },
  {
    rules: {
      // React 17+/19 automatic JSX runtime (jsx: react-jsx) does not require
      // React to be imported into scope in every file.
      'react/react-in-jsx-scope': 'off',
      // `react/require-default-props` asks for `defaultProps`, a construct React
      // 19 has deprecated. The TypeScript idiom — optional prop + destructured
      // default — is equivalent and, unlike defaultProps, type-safe. Disabled so
      // every component doesn't need boilerplate that React itself warns about.
      'react/require-default-props': 'off',
    },
  },
  eslintPluginPrettierRecommended,
];

export default eslintConfig;
