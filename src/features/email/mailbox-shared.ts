import { useCallback, useEffect, useRef, useState } from 'react';

import {
  getAutofillErrorMessage,
  getAutofillResponseMessage,
  getInvalidAutofillResponseMessage,
  isAutofillContentResponse,
  normalizeAutofillTabError,
} from '../autofill/popup-errors';
import {
  getOrCreateSessionProfile,
  subscribeToSessionProfileUpdates,
} from '../autofill/session-profile';
import { appendAutofillUsageHistoryEntry } from '../autofill/history';
import { getStoredAutofillSettings } from '../autofill/settings';
import type {
  AutofillContentResponse,
  AutofillUndoResponse,
  GeneratedProfile,
} from '../autofill/types';
import { getWebExtensionApi } from '../../lib/webext';
import { callWebExtensionApi } from '../../lib/webext-async';
import type {
  MailboxCommand,
  MailboxDiagnostics,
  MailboxResponse,
  MailboxSnapshot,
  VerificationContentCommand,
} from './types';

export type VerificationFillResult =
  | { ok: true }
  | { ok: false; reason: 'no-tab' | 'transport' | 'no-field' | 'malformed' };

export function toTransportFailureResponse(
  error: unknown,
  command: MailboxCommand,
  snapshot: MailboxSnapshot,
): MailboxResponse {
  const message = error instanceof Error ? error.message : 'Mailbox request failed';
  const diagnostics: MailboxDiagnostics = {
    command: command.type,
    phase: 'sendMessage',
    errorType: 'transport',
  };

  return {
    ok: false,
    error: message,
    diagnostics,
    snapshot: {
      ...snapshot,
      status: snapshot.address ? 'active' : 'error',
      error: message,
      diagnostics,
    },
  };
}

export function formatTimestamp(value: string) {
  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return '—';
  }

  return new Intl.DateTimeFormat(undefined, {
    hour: 'numeric',
    minute: '2-digit',
    month: 'short',
    day: 'numeric',
  }).format(date);
}

export function getExtensionUrl(path: string) {
  return getWebExtensionApi().runtime.getURL(path);
}

export function subscribeToMailboxSnapshots(
  onSnapshot: (snapshot: MailboxSnapshot) => void,
): () => void {
  const runtime = getWebExtensionApi()?.runtime;

  if (!runtime?.onMessage?.addListener || !runtime?.onMessage?.removeListener) {
    return () => undefined;
  }

  const listener = (message: unknown) => {
    if (
      message &&
      typeof message === 'object' &&
      'type' in message &&
      message.type === 'mailbox:snapshot-updated' &&
      'snapshot' in message &&
      message.snapshot &&
      typeof message.snapshot === 'object'
    ) {
      onSnapshot(message.snapshot as MailboxSnapshot);
    }
  };

  runtime.onMessage.addListener(listener);
  return () => {
    runtime.onMessage.removeListener(listener);
  };
}

export async function sendMailboxCommand(command: MailboxCommand) {
  return (await callWebExtensionApi<MailboxResponse>(
    'runtime',
    'sendMessage',
    command,
  )) as MailboxResponse;
}

export async function copyTextToClipboard(text: string): Promise<void> {
  await navigator.clipboard.writeText(text);
}

function isFillablePageTab(tab: chrome.tabs.Tab | undefined) {
  const url = tab?.url ?? tab?.pendingUrl ?? '';

  return /^https:\/\//i.test(url);
}

function getMostRelevantPageTab(tabs: chrome.tabs.Tab[]) {
  return [...tabs].filter(isFillablePageTab).sort((left, right) => {
    if (left.active && !right.active) return -1;
    if (!left.active && right.active) return 1;
    return (right.lastAccessed ?? 0) - (left.lastAccessed ?? 0);
  })[0];
}

function getTabHostname(tab: chrome.tabs.Tab | undefined) {
  const url = tab?.url ?? tab?.pendingUrl ?? '';

  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

function isRelatedHostnameMatch(tabHostname: string, preferredHostname: string) {
  return (
    tabHostname === preferredHostname ||
    tabHostname.endsWith(`.${preferredHostname}`) ||
    preferredHostname.endsWith(`.${tabHostname}`)
  );
}

function isMatchingInteractionTab(
  tab: chrome.tabs.Tab | undefined,
  preferredUrl: string | undefined,
  preferredHostname: string | undefined,
) {
  if (!isFillablePageTab(tab)) {
    return false;
  }

  const tabUrl = tab?.url ?? tab?.pendingUrl ?? '';
  const tabHostname = getTabHostname(tab);

  if (preferredUrl && tabUrl === preferredUrl) {
    return true;
  }

  if (preferredHostname && isRelatedHostnameMatch(tabHostname, preferredHostname)) {
    return true;
  }

  return false;
}

function findPreferredUrlMatch(tabs: chrome.tabs.Tab[], preferredUrl: string | undefined) {
  if (!preferredUrl) {
    return null;
  }

  return (
    tabs.find(
      (tab) => isFillablePageTab(tab) && (tab.url ?? tab.pendingUrl ?? '') === preferredUrl,
    ) ?? null
  );
}

export async function getPageInteractionTab() {
  return getPageInteractionTabForContext();
}

export async function getPageInteractionTabForContext({
  preferredUrl,
  preferredHostname,
}: {
  preferredUrl?: string;
  preferredHostname?: string;
} = {}) {
  const hasPreference = Boolean(preferredUrl || preferredHostname);
  const [activeTab] = await callWebExtensionApi<chrome.tabs.Tab[]>('tabs', 'query', {
    active: true,
    currentWindow: true,
  });

  const currentWindowTabs = await callWebExtensionApi<chrome.tabs.Tab[]>('tabs', 'query', {
    currentWindow: true,
  });

  const preferredUrlMatch = findPreferredUrlMatch(currentWindowTabs, preferredUrl);

  if (preferredUrlMatch) {
    return preferredUrlMatch;
  }

  if (isMatchingInteractionTab(activeTab, preferredUrl, preferredHostname)) {
    return activeTab;
  }

  if (isFillablePageTab(activeTab) && !preferredHostname && !preferredUrl) {
    return activeTab;
  }

  const currentWindowMatch = [...currentWindowTabs].find((tab) =>
    isMatchingInteractionTab(tab, preferredUrl, preferredHostname),
  );

  if (currentWindowMatch) {
    return currentWindowMatch;
  }

  if (hasPreference) {
    return undefined;
  }

  const currentWindowCandidate = getMostRelevantPageTab(currentWindowTabs);

  if (currentWindowCandidate) {
    return currentWindowCandidate;
  }

  const allTabs = await callWebExtensionApi<chrome.tabs.Tab[]>('tabs', 'query', {});

  const globalPreferredUrlMatch = findPreferredUrlMatch(allTabs, preferredUrl);

  if (globalPreferredUrlMatch) {
    return globalPreferredUrlMatch;
  }

  if (hasPreference) {
    return undefined;
  }

  return getMostRelevantPageTab(allTabs);
}

function isVerificationFillResponse(value: unknown): value is { ok: boolean } {
  return !!value && typeof value === 'object' && 'ok' in value && typeof value.ok === 'boolean';
}

export async function fillVerificationCodeOnPageForContext(
  code: string,
  context?: { preferredUrl?: string; preferredHostname?: string },
): Promise<VerificationFillResult> {
  const targetTab = await getPageInteractionTabForContext(context);

  if (targetTab?.id == null) {
    return { ok: false, reason: 'no-tab' };
  }

  const command: VerificationContentCommand = {
    type: 'verification:fill-code',
    code,
  };
  const response = await callWebExtensionApi<unknown>('tabs', 'sendMessage', targetTab.id, command);

  if (response === undefined) {
    return { ok: false, reason: 'transport' };
  }

  if (isVerificationFillResponse(response)) {
    return response.ok ? { ok: true } : { ok: false, reason: 'no-field' };
  }

  return { ok: false, reason: 'malformed' };
}

export async function fillVerificationCodeOnPage(
  code: string,
  context?: { preferredUrl?: string; preferredHostname?: string },
): Promise<VerificationFillResult> {
  return fillVerificationCodeOnPageForContext(code, context);
}

export function useCopiedFlash() {
  const [copied, setCopied] = useState(false);
  const timeoutRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timeoutRef.current !== null) {
        window.clearTimeout(timeoutRef.current);
      }
    };
  }, []);

  const flash = useCallback(() => {
    if (timeoutRef.current !== null) {
      window.clearTimeout(timeoutRef.current);
    }

    setCopied(true);
    timeoutRef.current = window.setTimeout(() => {
      setCopied(false);
      timeoutRef.current = null;
    }, 1500);
  }, []);

  return { copied, flash } as const;
}

/**
 * Loads and keeps the active temporary session persona synced across extension surfaces.
 */
export function useSessionProfile(address: string | null) {
  const [sessionProfile, setSessionProfile] = useState<GeneratedProfile | null>(null);

  useEffect(() => {
    let cancelled = false;

    if (!address) {
      setSessionProfile(null);
      return () => {
        cancelled = true;
      };
    }

    const loadSessionProfile = () => {
      void getStoredAutofillSettings()
        .then((settings) => getOrCreateSessionProfile(settings, address))
        .then((profile) => {
          if (!cancelled) {
            setSessionProfile(profile);
          }
        })
        .catch(() => {
          if (!cancelled) {
            setSessionProfile(null);
          }
        });
    };

    loadSessionProfile();
    const unsubscribe = subscribeToSessionProfileUpdates(loadSessionProfile);

    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [address]);

  return [sessionProfile, setSessionProfile] as const;
}

export function useMailboxUiVisibilityReporting(isVisible: boolean) {
  const instanceIdRef = useRef(
    globalThis.crypto?.randomUUID?.() ?? `mailbox-ui-${Date.now()}-${Math.random()}`,
  );
  const instanceId = instanceIdRef.current;

  useEffect(() => {
    void callWebExtensionApi('runtime', 'sendMessage', {
      type: 'mailbox-ui-visibility',
      visible: isVisible,
      instanceId,
    }).catch(() => undefined);

    if (!isVisible) {
      return;
    }

    const heartbeat = window.setInterval(() => {
      void callWebExtensionApi('runtime', 'sendMessage', {
        type: 'mailbox-ui-visibility',
        visible: true,
        instanceId,
      }).catch(() => undefined);
    }, 10_000);

    return () => window.clearInterval(heartbeat);
  }, [instanceId, isVisible]);

  useEffect(() => {
    return () => {
      void callWebExtensionApi('runtime', 'sendMessage', {
        type: 'mailbox-ui-visibility',
        visible: false,
        instanceId,
      }).catch(() => undefined);
    };
  }, [instanceId]);
}

type AutofillStatusSetter = (status: {
  tone: 'idle' | 'success' | 'error';
  message: string;
}) => void;

export const MAILBOX_AUTOFILL_IDLE_MESSAGE =
  'Generate a profile, then fill the page you already have open.';
export const MAILBOX_AUTOFILL_MISSING_MAILBOX_MESSAGE =
  'Create a temp mailbox first, then run autofill.';

export async function runMailboxAutofillFlow({
  snapshotAddress,
  setAutofillStatus,
  setActionStatus,
  profileOverride,
  onFilledFields,
}: {
  snapshotAddress: string | null;
  setAutofillStatus: AutofillStatusSetter;
  setActionStatus?: AutofillStatusSetter;
  profileOverride?: GeneratedProfile;
  onFilledFields?: (fields: string[]) => void;
}): Promise<void> {
  let activeTab: chrome.tabs.Tab | undefined;

  try {
    if (!snapshotAddress) {
      onFilledFields?.([]);
      setAutofillStatus({ tone: 'error', message: MAILBOX_AUTOFILL_MISSING_MAILBOX_MESSAGE });
      return;
    }

    activeTab = await getPageInteractionTab();

    const tabError = normalizeAutofillTabError(activeTab);
    if (tabError) {
      onFilledFields?.([]);
      setAutofillStatus({ tone: 'error', message: tabError });
      return;
    }

    if (!activeTab) {
      onFilledFields?.([]);
      setAutofillStatus({ tone: 'error', message: 'Open a page first, then try autofill again.' });
      return;
    }

    const tabId = activeTab.id;
    if (tabId === undefined) {
      onFilledFields?.([]);
      setAutofillStatus({ tone: 'error', message: 'Open a page first, then try autofill again.' });
      return;
    }

    const settings = await getStoredAutofillSettings();
    const profile = profileOverride ?? (await getOrCreateSessionProfile(settings, snapshotAddress));
    const rawResponse = await callWebExtensionApi<unknown>('tabs', 'sendMessage', tabId, {
      type: 'autofill:fill-profile',
      profile,
    });

    if (!isAutofillContentResponse(rawResponse)) {
      onFilledFields?.([]);
      setAutofillStatus({ tone: 'error', message: getInvalidAutofillResponseMessage() });
      return;
    }

    const response: AutofillContentResponse = rawResponse;
    if (!response.ok) {
      onFilledFields?.([]);
      setAutofillStatus({ tone: 'error', message: getAutofillResponseMessage(response) });
      return;
    }

    onFilledFields?.(response.fields);
    setAutofillStatus({ tone: 'success', message: getAutofillResponseMessage(response) });
    setActionStatus?.({ tone: 'success', message: 'Autofill sent to the active tab.' });

    if (settings.saveUsageHistory) {
      const siteUrl = activeTab.url ?? activeTab.pendingUrl ?? '';
      const siteHostname = (() => {
        try {
          return new URL(siteUrl).hostname;
        } catch {
          return '';
        }
      })();

      const historyEntryId = globalThis.crypto?.randomUUID?.() ?? `history-${Date.now()}`;

      try {
        if (siteUrl && siteHostname) {
          const saveNameDetails = settings.saveUsageHistoryDetails.name;
          const saveAgeDetails = settings.saveUsageHistoryDetails.age;
          const saveAddressDetails = settings.saveUsageHistoryDetails.address;
          const savePasswordDetails = settings.savePasswordToUsageHistory;

          await appendAutofillUsageHistoryEntry({
            id: historyEntryId,
            createdAt: new Date().toISOString(),
            siteHostname,
            siteUrl,
            email: profile.email,
            username: response.inferredUsername ?? profile.email,
            fullName: saveNameDetails ? profile.fullName : '',
            firstName: saveNameDetails ? profile.firstName : '',
            lastName: saveNameDetails ? profile.lastName : '',
            password: savePasswordDetails ? profile.password : '',
            age: saveAgeDetails ? profile.ageAtFill : 0,
            addressLine1: saveAddressDetails ? profile.addressLine1 : '',
            addressLine2: saveAddressDetails ? profile.addressLine2 : '',
            city: saveAddressDetails ? profile.city : '',
            state: saveAddressDetails ? profile.state : '',
            postalCode: saveAddressDetails ? profile.postalCode : '',
          });
        }
      } catch (error) {
        console.warn('Failed to persist autofill usage history', {
          error,
          historyEntryId,
          siteHostname,
          siteUrl,
        });
      }
    }
  } catch (error) {
    onFilledFields?.([]);
    const message = getAutofillErrorMessage(error, activeTab);
    setAutofillStatus({ tone: 'error', message });
    setActionStatus?.({ tone: 'error', message });
  }
}

function isAutofillUndoResponse(value: unknown): value is AutofillUndoResponse {
  return (
    Boolean(value) &&
    typeof value === 'object' &&
    typeof (value as AutofillUndoResponse).ok === 'boolean' &&
    typeof (value as AutofillUndoResponse).restoredCount === 'number'
  );
}

/**
 * Restores field values written by the most recent autofill pass in the active tab.
 */
export async function undoLastAutofillOnPage({
  setAutofillStatus,
  setActionStatus,
  onUndone,
}: {
  setAutofillStatus: AutofillStatusSetter;
  setActionStatus?: AutofillStatusSetter;
  onUndone?: () => void;
}): Promise<boolean> {
  let activeTab: chrome.tabs.Tab | undefined;

  try {
    activeTab = await getPageInteractionTab();
    const tabError = normalizeAutofillTabError(activeTab);

    if (tabError || activeTab?.id === undefined) {
      setAutofillStatus({
        tone: 'error',
        message: tabError ?? 'Open a page first, then try undoing autofill again.',
      });
      return false;
    }

    const rawResponse = await callWebExtensionApi<unknown>('tabs', 'sendMessage', activeTab.id, {
      type: 'autofill:undo',
    });

    if (!isAutofillUndoResponse(rawResponse)) {
      setAutofillStatus({ tone: 'error', message: getInvalidAutofillResponseMessage() });
      return false;
    }

    if (!rawResponse.ok) {
      setAutofillStatus({
        tone: 'error',
        message: rawResponse.error ?? 'No recent autofill changes to undo.',
      });
      return false;
    }

    const message = `Reverted ${rawResponse.restoredCount} ${rawResponse.restoredCount === 1 ? 'field' : 'fields'}.`;
    onUndone?.();
    setAutofillStatus({ tone: 'success', message });
    setActionStatus?.({ tone: 'success', message });
    return true;
  } catch (error) {
    const message = getAutofillErrorMessage(error, activeTab);
    setAutofillStatus({ tone: 'error', message });
    setActionStatus?.({ tone: 'error', message });
    return false;
  }
}
