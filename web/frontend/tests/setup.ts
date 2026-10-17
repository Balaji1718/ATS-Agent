import '@testing-library/jest-dom';

// Polyfill matchMedia
Object.defineProperty(window, 'matchMedia', {
  writable: true,
  value: (query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  }),
});

// Mock fetch for jsdom test environment
global.fetch = async (input: RequestInfo | URL) => {
  return {
    ok: true,
    status: 200,
    json: async () => ({ resumes: [], history: [] }),
    text: async () => '',
  } as any;
};

