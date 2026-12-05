import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../lib/webext-async', () => ({
  callWebExtensionApi: vi.fn(),
}));

import { callWebExtensionApi } from '../../lib/webext-async';
import {
  fillVerificationCodeOnPage,
  fillVerificationCodeOnPageForContext,
  formatTimestamp,
  getPageInteractionTab,
} from './mailbox-shared';

describe('mailbox shared tab selection', () => {
  beforeEach(() => {
    vi.mocked(callWebExtensionApi).mockReset();
  });

  it('prefers the active https tab over extension pages', async () => {
    vi.mocked(callWebExtensionApi)
      .mockResolvedValueOnce([{ id: 1, active: true, url: 'chrome-extension://abc/popup.html' }])
      .mockResolvedValueOnce([
        { id: 1, active: true, url: 'chrome-extension://abc/popup.html' },
        { id: 2, active: false, url: 'https://example.com/login' },
      ]);

    await expect(getPageInteractionTab()).resolves.toMatchObject({ id: 2 });
  });

  it('does not target http tabs for verification fill', async () => {
    vi.mocked(callWebExtensionApi)
      .mockResolvedValueOnce([{ id: 1, active: true, url: 'http://example.com' }])
      .mockResolvedValueOnce([{ id: 1, active: true, url: 'http://example.com' }])
      .mockResolvedValueOnce([{ id: 1, active: true, url: 'http://example.com' }]);

    await expect(getPageInteractionTab()).resolves.toBeUndefined();
  });

  it('returns false when no page tab can receive the code', async () => {
    vi.mocked(callWebExtensionApi)
      .mockResolvedValueOnce([{ id: 1, active: true, url: 'chrome-extension://abc/popup.html' }])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([]);

    await expect(fillVerificationCodeOnPage('123456')).resolves.toEqual({
      ok: false,
      reason: 'no-tab',
    });
  });

  it('prefers a matching page tab from the current mailbox link context', async () => {
    vi.mocked(callWebExtensionApi)
      .mockResolvedValueOnce([{ id: 1, active: true, url: 'chrome-extension://abc/mailbox.html' }])
      .mockResolvedValueOnce([
        { id: 1, active: true, url: 'chrome-extension://abc/mailbox.html' },
        { id: 2, active: false, url: 'https://example.com/account' },
        { id: 3, active: false, url: 'https://other.example.com' },
      ])
      .mockResolvedValueOnce({ ok: true });

    await expect(
      fillVerificationCodeOnPageForContext('123456', {
        preferredUrl: 'https://example.com/verify',
        preferredHostname: 'example.com',
      }),
    ).resolves.toEqual({ ok: true });

    expect(vi.mocked(callWebExtensionApi).mock.calls[2]?.[2]).toBe(2);
  });

  it('matches related subdomains when targeting a page tab', async () => {
    vi.mocked(callWebExtensionApi)
      .mockResolvedValueOnce([{ id: 1, active: true, url: 'chrome-extension://abc/mailbox.html' }])
      .mockResolvedValueOnce([
        { id: 1, active: true, url: 'chrome-extension://abc/mailbox.html' },
        { id: 2, active: false, url: 'https://login.example.com/verify' },
      ])
      .mockResolvedValueOnce({ ok: true });

    await expect(
      fillVerificationCodeOnPageForContext('123456', {
        preferredHostname: 'example.com',
      }),
    ).resolves.toEqual({ ok: true });

    expect(vi.mocked(callWebExtensionApi).mock.calls[2]?.[2]).toBe(2);
  });

  it('prefers an exact preferred url over the active related-host tab', async () => {
    vi.mocked(callWebExtensionApi)
      .mockResolvedValueOnce([{ id: 1, active: true, url: 'https://app.example.com/dashboard' }])
      .mockResolvedValueOnce([
        { id: 1, active: true, url: 'https://app.example.com/dashboard' },
        { id: 2, active: false, url: 'https://login.example.com/verify?token=abc' },
      ])
      .mockResolvedValueOnce({ ok: true });

    await expect(
      fillVerificationCodeOnPageForContext('123456', {
        preferredUrl: 'https://login.example.com/verify?token=abc',
        preferredHostname: 'example.com',
      }),
    ).resolves.toEqual({ ok: true });

    expect(vi.mocked(callWebExtensionApi).mock.calls[2]?.[2]).toBe(2);
  });

  it('does not fall back to unrelated tabs when a preferred host is provided', async () => {
    vi.mocked(callWebExtensionApi)
      .mockResolvedValueOnce([{ id: 1, active: true, url: 'chrome-extension://abc/mailbox.html' }])
      .mockResolvedValueOnce([
        { id: 1, active: true, url: 'chrome-extension://abc/mailbox.html' },
        { id: 2, active: false, url: 'https://unrelated.test' },
      ]);

    await expect(
      fillVerificationCodeOnPageForContext('123456', {
        preferredHostname: 'example.com',
      }),
    ).resolves.toEqual({ ok: false, reason: 'no-tab' });
  });

  it('surfaces transport failures separately from no-field failures', async () => {
    vi.mocked(callWebExtensionApi)
      .mockResolvedValueOnce([{ id: 1, active: true, url: 'chrome-extension://abc/mailbox.html' }])
      .mockResolvedValueOnce([
        { id: 1, active: true, url: 'chrome-extension://abc/mailbox.html' },
        { id: 2, active: false, url: 'https://example.com/verify' },
      ])
      .mockResolvedValueOnce(undefined);

    await expect(
      fillVerificationCodeOnPageForContext('123456', { preferredHostname: 'example.com' }),
    ).resolves.toEqual({ ok: false, reason: 'transport' });
  });

  it('returns an em-dash for invalid timestamps instead of throwing', () => {
    expect(formatTimestamp('not-a-valid-date')).toBe('—');
    expect(formatTimestamp('')).toBe('—');
  });
});
