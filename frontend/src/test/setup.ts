import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';

// RTL only auto-registers cleanup when vitest `globals` are on; without them
// the rendered DOM accumulates across tests. Register it explicitly.
afterEach(() => {
  cleanup();
});
