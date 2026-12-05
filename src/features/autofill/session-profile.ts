import { getWebExtensionApi } from '../../lib/webext';
import { callWebExtensionApi } from '../../lib/webext-async';
import { AUTOFILL_SETTINGS_STORAGE_KEY } from './constants';
import { generateAutofillProfile } from './profile';
import type { AutofillSettings, GeneratedProfile } from './types';

export const AUTOFILL_SESSION_PROFILE_STORAGE_KEY = 'sudofill:session-profile';

type StoredSessionProfile = {
  email: string;
  settingsSignature: string;
  profile: GeneratedProfile;
};

export function buildSettingsSignature(settings: AutofillSettings): string {
  return JSON.stringify({
    generateAddress: settings.generateAddress,
    enablePasswordAutofill: settings.enablePasswordAutofill,
    state: settings.state,
    sex: settings.sex,
    ageMin: settings.ageMin,
    ageMax: settings.ageMax,
  });
}

function isStoredSessionProfile(value: unknown): value is StoredSessionProfile {
  if (!value || typeof value !== 'object') {
    return false;
  }

  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.email === 'string' &&
    typeof candidate.settingsSignature === 'string' &&
    Boolean(candidate.profile) &&
    typeof candidate.profile === 'object'
  );
}

async function writeSessionProfile(record: StoredSessionProfile): Promise<void> {
  try {
    await callWebExtensionApi('storage', 'session.set', {
      [AUTOFILL_SESSION_PROFILE_STORAGE_KEY]: record,
    });
  } catch {
    // Ignore session storage failures in restricted contexts.
  }
}

export async function getOrCreateSessionProfile(
  settings: AutofillSettings,
  email: string,
): Promise<GeneratedProfile> {
  const settingsSignature = buildSettingsSignature(settings);

  try {
    const stored = await callWebExtensionApi<Record<string, unknown>>(
      'storage',
      'session.get',
      AUTOFILL_SESSION_PROFILE_STORAGE_KEY,
    );
    const cached = stored?.[AUTOFILL_SESSION_PROFILE_STORAGE_KEY];

    if (
      isStoredSessionProfile(cached) &&
      cached.email === email &&
      cached.settingsSignature === settingsSignature
    ) {
      return cached.profile;
    }
  } catch {
    // Fall through and generate a profile in-memory.
  }

  const profile = generateAutofillProfile(settings, { email });
  await writeSessionProfile({ email, settingsSignature, profile });
  return profile;
}

export async function regenerateSessionProfile(
  settings: AutofillSettings,
  email: string,
): Promise<GeneratedProfile> {
  const settingsSignature = buildSettingsSignature(settings);
  const profile = generateAutofillProfile(settings, { email });
  await writeSessionProfile({ email, settingsSignature, profile });
  return profile;
}

export async function clearSessionProfile(): Promise<void> {
  try {
    await callWebExtensionApi('storage', 'session.remove', AUTOFILL_SESSION_PROFILE_STORAGE_KEY);
  } catch {
    // Ignore cleanup errors.
  }
}

export function subscribeToSessionProfileUpdates(onChange: () => void): () => void {
  const storageOnChanged = getWebExtensionApi()?.storage?.onChanged;

  if (!storageOnChanged?.addListener || !storageOnChanged?.removeListener) {
    return () => {};
  }

  const handleStorageChange: Parameters<typeof storageOnChanged.addListener>[0] = (
    changes,
    areaName,
  ) => {
    const isSessionProfileChange =
      areaName === 'session' && AUTOFILL_SESSION_PROFILE_STORAGE_KEY in changes;
    const isSettingsChange =
      (areaName === 'local' || areaName === 'sync') && AUTOFILL_SETTINGS_STORAGE_KEY in changes;

    if (isSessionProfileChange || isSettingsChange) {
      onChange();
    }
  };

  storageOnChanged.addListener(handleStorageChange);

  return () => {
    storageOnChanged.removeListener(handleStorageChange);
  };
}
