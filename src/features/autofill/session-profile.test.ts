import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../lib/webext-async', () => ({
  callWebExtensionApi: vi.fn(),
}));

import { callWebExtensionApi } from '../../lib/webext-async';
import { DEFAULT_AUTOFILL_SETTINGS } from './constants';
import {
  AUTOFILL_SESSION_PROFILE_STORAGE_KEY,
  clearSessionProfile,
  getOrCreateSessionProfile,
  regenerateSessionProfile,
} from './session-profile';

describe('session profile store', () => {
  const sessionStore = new Map<string, unknown>();

  beforeEach(() => {
    sessionStore.clear();
    vi.mocked(callWebExtensionApi).mockReset();
    vi.mocked(callWebExtensionApi).mockImplementation(async (_ns, method, arg) => {
      if (method === 'session.get') {
        const key = String(arg);
        return { [key]: sessionStore.get(key) };
      }

      if (method === 'session.set' && arg && typeof arg === 'object') {
        for (const [key, value] of Object.entries(arg as Record<string, unknown>)) {
          sessionStore.set(key, value);
        }
        return undefined;
      }

      if (method === 'session.remove') {
        sessionStore.delete(String(arg));
        return undefined;
      }

      return undefined;
    });
  });

  it('returns the cached persona for repeated calls with the same email and settings', async () => {
    const first = await getOrCreateSessionProfile(DEFAULT_AUTOFILL_SETTINGS, 'one@mail.tm');
    const second = await getOrCreateSessionProfile(DEFAULT_AUTOFILL_SETTINGS, 'one@mail.tm');

    expect(second).toEqual(first);
    expect(sessionStore.has(AUTOFILL_SESSION_PROFILE_STORAGE_KEY)).toBe(true);
  });

  it('regenerates the persona when the active email or settings signature changes', async () => {
    const first = await getOrCreateSessionProfile(DEFAULT_AUTOFILL_SETTINGS, 'one@mail.tm');
    const differentEmail = await getOrCreateSessionProfile(
      DEFAULT_AUTOFILL_SETTINGS,
      'two@mail.tm',
    );

    expect(differentEmail.email).toBe('two@mail.tm');

    const differentSettings = await getOrCreateSessionProfile(
      { ...DEFAULT_AUTOFILL_SETTINGS, enablePasswordAutofill: true },
      'two@mail.tm',
    );

    expect(differentSettings.password.length).toBeGreaterThan(0);
    expect(differentSettings).not.toEqual(first);
  });

  it('forces a fresh persona on regenerateSessionProfile and clears cleanly', async () => {
    const first = await getOrCreateSessionProfile(DEFAULT_AUTOFILL_SETTINGS, 'one@mail.tm');
    const next = await regenerateSessionProfile(DEFAULT_AUTOFILL_SETTINGS, 'one@mail.tm');

    expect(next.email).toBe('one@mail.tm');
    expect(sessionStore.get(AUTOFILL_SESSION_PROFILE_STORAGE_KEY)).toMatchObject({
      email: 'one@mail.tm',
      profile: next,
    });
    expect(next).not.toBe(first);

    await clearSessionProfile();
    expect(sessionStore.has(AUTOFILL_SESSION_PROFILE_STORAGE_KEY)).toBe(false);
  });
});
