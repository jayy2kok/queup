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
    files: ['src/test/**/*.ts', 'src/test/**/*.tsx'],
    rules: {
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
    },
  },
  eslintPluginPrettierRecommended,
];

export default eslintConfig;
