import { afterEach, describe, expect, it, vi } from 'vitest';

import { callWebExtensionApi } from './webext-async';

describe('callWebExtensionApi', () => {
  const originalBrowser = (globalThis as { browser?: unknown }).browser;
  const originalChrome = (globalThis as { chrome?: unknown }).chrome;

  afterEach(() => {
    (globalThis as { browser?: unknown }).browser = originalBrowser;
    (globalThis as { chrome?: unknown }).chrome = originalChrome;
    vi.restoreAllMocks();
  });

  it('preserves receiver binding on nested webextension APIs', async () => {
    const sessionApi = {
      marker: 'session-receiver',
      get(key: string) {
        return Promise.resolve({ key, receiver: this.marker });
      },
    };

    (globalThis as { browser?: unknown }).browser = {
      storage: {
        session: sessionApi,
      },
    };

    await expect(callWebExtensionApi('storage', 'session.get', 'test-key')).resolves.toEqual({
      key: 'test-key',
      receiver: 'session-receiver',
    });
  });

  it('throws a clear error when the requested API method is missing', async () => {
    (globalThis as { browser?: unknown }).browser = {
      windows: {},
    };

    await expect(callWebExtensionApi('windows', 'update', 1, { focused: true })).rejects.toThrow(
      'WebExtension API windows.update is unavailable',
    );
  });
});
