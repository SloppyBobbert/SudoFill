import { errAsync, okAsync, ResultAsync } from 'neverthrow';

import {
  getMailboxErrorType,
  toMailboxErrorMessage,
  toUnexpectedMailboxError,
  type MailboxError,
} from '../src/features/email/errors';
import {
  createMailTmSession,
  deleteMailTmAccount,
  deleteMailTmMessage,
  getMailTmMessage,
  listMailTmMessages,
  markMailTmMessageSeen,
  refreshMailTmToken,
} from '../src/features/email/mail-tm';
import { EMPTY_MAILBOX_SNAPSHOT, toMailboxSnapshot } from '../src/features/email/state';
import { createCommandHandler } from '../src/features/email/command-router';
import { getStoredAutofillSettings } from '../src/features/autofill/settings';
import { clearSessionProfile } from '../src/features/autofill/session-profile';
import {
  buildVerificationPopupPayload,
  getHostnameFromUrl,
  isVerificationPopupRelevant,
} from '../src/features/email/verification-popup';
import type {
  ActiveMailboxSession,
  MailboxCommand,
  MailboxDiagnostics,
  MailboxResponse,
  MailboxSnapshot,
} from '../src/features/email/types';
import { callWebExtensionApi } from '../src/lib/webext-async';
import { getWebExtensionApi } from '../src/lib/webext';

const MAILBOX_STORAGE_KEY = 'email.activeMailbox';
const MAILBOX_ALARM_NAME = 'email.pollMailbox';
const UI_OPEN_POLL_INTERVAL_MS = 4_000;
const UI_CLOSED_POLL_INTERVAL_MS = 8_000;
const MAX_POLL_BACKOFF_MS = 30_000;
const UI_ACTIVE_WINDOW_MS = 60_000;
const FALLBACK_ALARM_PERIOD_MINUTES = 5;

let activeSession: ActiveMailboxSession | null = null;
let currentSnapshot: MailboxSnapshot = EMPTY_MAILBOX_SNAPSHOT;
let pollTimer: ReturnType<typeof setTimeout> | null = null;
let pollInFlight: Promise<void> | null = null;
let pendingForcedPoll = false;
let pendingForcedPollWaiters: Array<() => void> = [];
let consecutivePollFailures = 0;
const openMailboxUiInstanceIds = new Map<string, number>();
let lastMailboxUiClosedAt = 0;
const shownVerificationPopupMessageIds = new Set<string>();

type ActionLikeApi = {
  onClicked?: {
    addListener: (callback: (tab: chrome.tabs.Tab) => void) => void;
  };
  setBadgeBackgroundColor?: (details: chrome.action.BadgeColorDetails) => Promise<void>;
  setBadgeText?: (details: chrome.action.BadgeTextDetails) => Promise<void>;
};

type FirefoxBrowserApi = {
  action?: ActionLikeApi;
  browserAction?: ActionLikeApi;
};

type MailboxUiVisibilityMessage = {
  type: 'mailbox-ui-visibility';
  visible: boolean;
  instanceId: string;
};

function isMailboxUiOpen() {
  const now = Date.now();

  for (const [instanceId, lastSeenAt] of openMailboxUiInstanceIds) {
    if (now - lastSeenAt > UI_ACTIVE_WINDOW_MS) {
      openMailboxUiInstanceIds.delete(instanceId);
    }
  }

  return openMailboxUiInstanceIds.size > 0;
}

function getFirefoxBrowserApi(): FirefoxBrowserApi | undefined {
  return (
    globalThis as typeof globalThis & {
      browser?: FirefoxBrowserApi;
    }
  ).browser;
}

function getActionApi(): ActionLikeApi | undefined {
  const browserApi = getFirefoxBrowserApi();

  return (
    browserApi?.action ??
    browserApi?.browserAction ??
    chrome.action ??
    (
      chrome as typeof chrome & {
        browserAction?: ActionLikeApi;
      }
    ).browserAction
  );
}

function configureSidePanelActionBehavior() {
  if (!chrome.sidePanel?.setPanelBehavior) {
    return;
  }

  void chrome.sidePanel.setPanelBehavior({
    openPanelOnActionClick: true,
  });
}

function registerChromeSidePanelActionHandler() {
  if (!chrome.sidePanel?.open || !chrome.action?.onClicked) {
    return;
  }

  chrome.action.onClicked.addListener((tab) => {
    if (tab.id !== undefined) {
      void chrome.sidePanel.open({ tabId: tab.id });
      return;
    }

    if (tab.windowId !== undefined) {
      void chrome.sidePanel.open({ windowId: tab.windowId });
    }
  });
}

function fromBrowserPromise<T>(promise: Promise<T>, fallbackMessage: string) {
  return ResultAsync.fromPromise(promise, (error) =>
    toUnexpectedMailboxError(error, fallbackMessage),
  );
}

function writeSessionToStorage(): ResultAsync<void, MailboxError> {
  if (!activeSession) {
    return fromBrowserPromise(
      callWebExtensionApi('storage', 'session.remove', MAILBOX_STORAGE_KEY),
      'Failed to update session storage',
    );
  }

  return fromBrowserPromise(
    callWebExtensionApi('storage', 'session.set', {
      [MAILBOX_STORAGE_KEY]: activeSession,
    }),
    'Failed to update session storage',
  );
}

function setBadge(
  notificationCount: number,
  error: string | null,
): ResultAsync<void, MailboxError> {
  const actionApi = getActionApi();

  if (!actionApi?.setBadgeBackgroundColor || !actionApi.setBadgeText) {
    return okAsync(undefined);
  }

  const hasUnread = notificationCount > 0;

  return fromBrowserPromise(
    Promise.resolve(
      actionApi.setBadgeBackgroundColor({
        color: error ? '#e5484d' : hasUnread ? '#f97316' : '#38bdf8',
      }),
    ),
    'Failed to update extension badge',
  ).andThen(() =>
    fromBrowserPromise(
      Promise.resolve(
        actionApi.setBadgeText?.({
          text: error ? '!' : hasUnread ? String(Math.min(notificationCount, 99)) : '',
        }),
      ),
      'Failed to update extension badge',
    ),
  );
}

function broadcastSnapshot() {
  void callWebExtensionApi('runtime', 'sendMessage', {
    type: 'mailbox:snapshot-updated',
    snapshot: currentSnapshot,
  }).catch(() => undefined);
}

function updateSnapshot(snapshot: MailboxSnapshot): ResultAsync<void, MailboxError> {
  currentSnapshot = {
    ...snapshot,
    pollingActive: shouldPollActively(),
  };
  broadcastSnapshot();
  return setBadge(activeSession?.browserNotificationMessageIds.length ?? 0, currentSnapshot.error);
}

function clearPollTimer() {
  if (pollTimer) {
    clearTimeout(pollTimer);
    pollTimer = null;
  }
}

function shouldPollActively() {
  return (
    Boolean(activeSession) &&
    (isMailboxUiOpen() || Date.now() - lastMailboxUiClosedAt < UI_ACTIVE_WINDOW_MS)
  );
}

function getNextPollDelayMs() {
  const baseDelay = isMailboxUiOpen() ? UI_OPEN_POLL_INTERVAL_MS : UI_CLOSED_POLL_INTERVAL_MS;

  if (consecutivePollFailures <= 0) {
    return baseDelay;
  }

  return Math.min(MAX_POLL_BACKOFF_MS, baseDelay * 2 ** consecutivePollFailures);
}

function schedulePoll() {
  clearPollTimer();

  if (!shouldPollActively()) {
    return;
  }

  pollTimer = setTimeout(() => {
    void pollMailbox();
  }, getNextPollDelayMs());
}

function ensureFallbackAlarm(enabled: boolean): ResultAsync<void, MailboxError> {
  if (!enabled) {
    return fromBrowserPromise(
      callWebExtensionApi('alarms', 'clear', MAILBOX_ALARM_NAME),
      'Failed to update mailbox polling alarm',
    ).map(() => undefined);
  }

  return ResultAsync.fromPromise(
    callWebExtensionApi('alarms', 'create', MAILBOX_ALARM_NAME, {
      periodInMinutes: FALLBACK_ALARM_PERIOD_MINUTES,
    }).then(() => undefined),
    (error) => toUnexpectedMailboxError(error, 'Failed to update mailbox polling alarm'),
  );
}

function replaceSession(
  session: ActiveMailboxSession | null,
  snapshot?: Partial<MailboxSnapshot>,
): ResultAsync<void, MailboxError> {
  activeSession = session;
  consecutivePollFailures = 0;
  shownVerificationPopupMessageIds.clear();
  return writeSessionToStorage()
    .andThen(() => ensureFallbackAlarm(Boolean(session)))
    .andThen(() => {
      schedulePoll();
      return updateSnapshot(toMailboxSnapshot(session, snapshot));
    });
}

function syncMessages(
  session: ActiveMailboxSession,
  nextMessages: ActiveMailboxSession['messages'],
) {
  const previousKnownMessageIds = new Set(session.knownMessageIds);

  if (previousKnownMessageIds.size === 0 && session.messages.length > 0) {
    session.messages.forEach((message) => previousKnownMessageIds.add(message.id));
  }

  const nextMessageIds = new Set(nextMessages.map((message) => message.id));
  const unreadMessageIds = new Set(session.unreadMessageIds);
  const browserNotificationMessageIds = new Set(session.browserNotificationMessageIds);

  for (const message of nextMessages) {
    if (!previousKnownMessageIds.has(message.id)) {
      if (!message.seen) {
        unreadMessageIds.add(message.id);
      }
      if (!isMailboxUiOpen()) {
        browserNotificationMessageIds.add(message.id);
      }
    } else if (message.seen) {
      unreadMessageIds.delete(message.id);
    }
  }

  const normalizedMessages = nextMessages.map((message) => {
    const locallySeen =
      previousKnownMessageIds.has(message.id) && !unreadMessageIds.has(message.id);
    return message.seen || locallySeen ? { ...message, seen: true } : message;
  });

  session.messages = normalizedMessages;
  session.knownMessageIds = normalizedMessages.map((message) => message.id);
  session.unreadMessageIds = [...unreadMessageIds].filter((messageId) =>
    nextMessageIds.has(messageId),
  );
  session.browserNotificationMessageIds = isMailboxUiOpen()
    ? []
    : [...browserNotificationMessageIds].filter((messageId) => nextMessageIds.has(messageId));
  session.lastCheckedAt = new Date().toISOString();

  if (session.selectedMessageId && !nextMessageIds.has(session.selectedMessageId)) {
    session.selectedMessageId = null;
    session.selectedMessage = null;
  }

  return normalizedMessages.filter((message) => !previousKnownMessageIds.has(message.id));
}

function isMailboxMessageDetail(
  value: unknown,
): value is NonNullable<ActiveMailboxSession['selectedMessage']> {
  const verification = (value as { verification?: unknown } | null)?.verification;

  return (
    !!value &&
    typeof value === 'object' &&
    verification !== null &&
    typeof verification === 'object'
  );
}

function isCurrentSession(session: ActiveMailboxSession) {
  return activeSession === session;
}

function withTokenRefresh<T>(
  session: ActiveMailboxSession,
  operation: (token: string) => ResultAsync<T, MailboxError>,
): ResultAsync<T, MailboxError> {
  return operation(session.token).orElse((error) => {
    if (error.type !== 'mail-tm-request' || error.status !== 401 || !isCurrentSession(session)) {
      return errAsync(error);
    }

    return refreshMailTmToken(session.address, session.password).andThen((nextToken) => {
      if (!isCurrentSession(session)) {
        return errAsync(error);
      }

      session.token = nextToken;
      return writeSessionToStorage().andThen(() => operation(nextToken));
    });
  });
}

async function tryShowVerificationPopup(
  session: ActiveMailboxSession,
  newMessages: ActiveMailboxSession['messages'],
) {
  try {
    const settings = await getStoredAutofillSettings();
    if (!settings.showVerificationAssistPopup || !isCurrentSession(session)) return;

    for (const summary of newMessages) {
      if (shownVerificationPopupMessageIds.has(summary.id)) continue;

      const message = await getMailTmMessage(session.token, summary.id).match(
        (value) => value,
        () => null,
      );
      if (!isCurrentSession(session)) return;
      if (!message) continue;

      const [activeTab] = await callWebExtensionApi<chrome.tabs.Tab[]>('tabs', 'query', {
        active: true,
        currentWindow: true,
      });
      if (!isCurrentSession(session)) return;
      if (activeTab?.id == null || !activeTab.url) continue;

      const activeHostname = getHostnameFromUrl(activeTab.url);
      if (!activeHostname) continue;

      const payload = buildVerificationPopupPayload(message);
      if (
        !payload ||
        !isVerificationPopupRelevant(activeHostname, message.verification, message.from)
      ) {
        continue;
      }

      try {
        await callWebExtensionApi('tabs', 'sendMessage', activeTab.id, {
          type: 'verification:show-popup',
          payload,
        });
        if (!isCurrentSession(session)) return;
        shownVerificationPopupMessageIds.add(summary.id);
      } catch {
        continue;
      }

      break;
    }
  } catch {
    return;
  }
}

function pollMailbox(force = false) {
  if (!activeSession) {
    return Promise.resolve();
  }

  if (pollInFlight) {
    if (force) {
      pendingForcedPoll = true;
      return new Promise<void>((resolve) => {
        pendingForcedPollWaiters.push(resolve);
      });
    }

    return pollInFlight;
  }

  pollInFlight = (async () => {
    const session = activeSession;

    if (!session) {
      pollInFlight = null;
      schedulePoll();
      return;
    }

    await withTokenRefresh(session, (token) => listMailTmMessages(token))
      .andThen((messages) => {
        if (!isCurrentSession(session)) {
          return okAsync(undefined);
        }

        const newMessages = syncMessages(session, messages);

        void tryShowVerificationPopup(session, newMessages);

        if (session.selectedMessageId && (!session.selectedMessage || force)) {
          return withTokenRefresh(session, (token) =>
            getMailTmMessage(token, session.selectedMessageId!),
          ).andThen((message) => {
            if (!isCurrentSession(session)) {
              return okAsync(undefined);
            }

            session.selectedMessage = message;
            return okAsync(undefined);
          });
        }

        return okAsync(undefined);
      })
      .andThen(() => {
        if (!isCurrentSession(session)) {
          return okAsync(undefined);
        }

        consecutivePollFailures = 0;
        return writeSessionToStorage();
      })
      .andThen(() => {
        if (!isCurrentSession(session)) {
          return okAsync(undefined);
        }

        return updateSnapshot(toMailboxSnapshot(session));
      })
      .orElse((error) => {
        if (!isCurrentSession(session)) {
          return okAsync(undefined);
        }

        consecutivePollFailures += 1;
        return updateSnapshot(
          toMailboxSnapshot(session, { error: toMailboxErrorMessage(error) }),
        ).orElse(() => okAsync(undefined));
      });

    const shouldRunForcedFollowUp = pendingForcedPoll;
    const forcedPollWaiters = pendingForcedPollWaiters;
    pendingForcedPoll = false;
    pendingForcedPollWaiters = [];
    pollInFlight = null;

    if (shouldRunForcedFollowUp && activeSession) {
      void pollMailbox(true).finally(() => {
        forcedPollWaiters.forEach((resolve) => resolve());
      });
      return;
    }

    forcedPollWaiters.forEach((resolve) => resolve());

    schedulePoll();
  })();

  return pollInFlight;
}

function createMailbox(): ResultAsync<void, MailboxError> {
  return updateSnapshot({
    ...EMPTY_MAILBOX_SNAPSHOT,
    status: 'creating',
  })
    .andThen(() => createMailTmSession())
    .andThen((session) => replaceSession(session))
    .andThen(() => fromBrowserPromise(pollMailbox(true), 'Failed to refresh mailbox'));
}

function discardMailbox(): ResultAsync<void, MailboxError> {
  const sessionToDelete = activeSession;
  clearPollTimer();
  void clearSessionProfile();

  return replaceSession(null).andThen(() => {
    if (!sessionToDelete) {
      return okAsync(undefined);
    }

    return deleteMailTmAccount(sessionToDelete);
  });
}

function openMessage(messageId: string): ResultAsync<void, MailboxError> {
  const session = activeSession;

  if (!session) {
    return errAsync({
      type: 'mailbox-missing-session',
      message: 'Create a mailbox first',
    });
  }

  return withTokenRefresh(session, (token) => getMailTmMessage(token, messageId))
    .andThen((message) => {
      if (!isCurrentSession(session)) {
        return okAsync(undefined);
      }

      session.selectedMessageId = messageId;
      session.selectedMessage = message;
      session.unreadMessageIds = session.unreadMessageIds.filter((id) => id !== messageId);
      session.messages = session.messages.map((summary) =>
        summary.id === messageId ? { ...summary, seen: true } : summary,
      );

      void markMailTmMessageSeen(session.token, messageId);

      if (!isCurrentSession(session)) {
        return okAsync(undefined);
      }

      return writeSessionToStorage();
    })
    .andThen(() => {
      if (!isCurrentSession(session)) {
        return okAsync(undefined);
      }

      return updateSnapshot(toMailboxSnapshot(session));
    });
}

function deleteMessage(messageId: string): ResultAsync<void, MailboxError> {
  const session = activeSession;

  if (!session) {
    return errAsync({
      type: 'mailbox-missing-session',
      message: 'Create a mailbox first',
    });
  }

  return withTokenRefresh(session, (token) => deleteMailTmMessage(token, messageId))
    .andThen(() => {
      if (!isCurrentSession(session)) {
        return okAsync(undefined);
      }

      session.messages = session.messages.filter((summary) => summary.id !== messageId);
      session.unreadMessageIds = session.unreadMessageIds.filter((id) => id !== messageId);
      session.knownMessageIds = session.knownMessageIds.filter((id) => id !== messageId);
      session.browserNotificationMessageIds = session.browserNotificationMessageIds.filter(
        (id) => id !== messageId,
      );

      if (session.selectedMessageId === messageId) {
        session.selectedMessageId = null;
        session.selectedMessage = null;
      }

      return writeSessionToStorage();
    })
    .andThen(() => {
      if (!isCurrentSession(session)) {
        return okAsync(undefined);
      }

      return updateSnapshot(toMailboxSnapshot(session));
    });
}

function restoreMailboxFromSessionStorage(): ResultAsync<void, MailboxError> {
  return fromBrowserPromise(
    callWebExtensionApi('storage', 'session.get', MAILBOX_STORAGE_KEY),
    'Failed to restore mailbox session',
  ).andThen((stored) => {
    const session = (stored as Record<string, ActiveMailboxSession | undefined>)[
      MAILBOX_STORAGE_KEY
    ];

    if (!session) {
      return updateSnapshot(EMPTY_MAILBOX_SNAPSHOT);
    }

    if (session.selectedMessage && !isMailboxMessageDetail(session.selectedMessage)) {
      session.selectedMessageId = null;
      session.selectedMessage = null;
    }

    activeSession = {
      ...session,
      browserNotificationMessageIds: session.browserNotificationMessageIds ?? [],
      unreadMessageIds: session.unreadMessageIds ?? [],
      messages: session.messages ?? [],
      knownMessageIds: session.knownMessageIds?.length
        ? session.knownMessageIds
        : (session.messages ?? []).map((message) => message.id),
    };
    return ensureFallbackAlarm(true)
      .andThen(() => updateSnapshot(toMailboxSnapshot(activeSession)))
      .andThen(() => {
        schedulePoll();
        if (!shouldPollActively()) {
          return okAsync(undefined);
        }

        return fromBrowserPromise(pollMailbox(), 'Failed to restore mailbox session');
      });
  });
}

function createMailboxResponseError(
  error: MailboxError,
  diagnostics: MailboxDiagnostics = {},
): Promise<MailboxResponse> {
  const message = toMailboxErrorMessage(error);
  const nextDiagnostics: MailboxDiagnostics = {
    ...diagnostics,
    errorType: getMailboxErrorType(error),
  };
  const snapshot = toMailboxSnapshot(activeSession, {
    error: message,
    diagnostics: nextDiagnostics,
    status: activeSession ? 'active' : 'error',
  });
  snapshot.pollingActive = shouldPollActively();

  return updateSnapshot(snapshot)
    .orElse(() => okAsync(undefined))
    .map(() => ({ ok: false as const, error: message, snapshot, diagnostics: nextDiagnostics }))
    .match(
      (response) => response,
      () => ({ ok: false as const, error: message, snapshot, diagnostics: nextDiagnostics }),
    );
}

const handleCommand = createCommandHandler({
  getSnapshot: () => currentSnapshot,
  createMailbox,
  refreshMailbox: () => fromBrowserPromise(pollMailbox(true), 'Failed to refresh mailbox'),
  discardMailbox,
  openMessage,
  deleteMessage,
  openLink: (url) =>
    fromBrowserPromise(
      callWebExtensionApi('tabs', 'create', { url }),
      'Failed to open mailbox link',
    ).map(() => undefined),
  onError: createMailboxResponseError,
});

function handleCommandError(error: unknown, command: MailboxCommand): Promise<MailboxResponse> {
  return createMailboxResponseError(
    toUnexpectedMailboxError(error, 'Mailbox command failed before responding'),
    {
      command: command.type,
      phase: 'handleCommand',
    },
  );
}

export default defineBackground(() => {
  const webext = getWebExtensionApi();
  configureSidePanelActionBehavior();
  registerChromeSidePanelActionHandler();

  const sessionReadyPromise = restoreMailboxFromSessionStorage()
    .orElse((error) =>
      updateSnapshot({
        ...EMPTY_MAILBOX_SNAPSHOT,
        status: 'error',
        error: toMailboxErrorMessage(error),
      }).orElse(() => okAsync(undefined)),
    )
    .match(
      () => undefined,
      () => undefined,
    );

  webext.runtime.onMessage.addListener(
    (
      message: MailboxCommand | MailboxUiVisibilityMessage,
      _sender,
      sendResponse: (response: MailboxResponse) => void,
    ) => {
      if (
        message &&
        typeof message === 'object' &&
        'type' in message &&
        message.type === 'mailbox-ui-visibility' &&
        'visible' in message
      ) {
        void sessionReadyPromise.then(() => {
          if (typeof message.instanceId !== 'string' || !message.instanceId) {
            sendResponse({ ok: true, snapshot: currentSnapshot } as MailboxResponse);
            return;
          }

          if (message.visible) {
            openMailboxUiInstanceIds.set(message.instanceId, Date.now());
          } else {
            openMailboxUiInstanceIds.delete(message.instanceId);
          }

          let clearedNotificationIds = false;
          if (!isMailboxUiOpen()) {
            lastMailboxUiClosedAt = Date.now();
          } else if (activeSession?.browserNotificationMessageIds.length) {
            activeSession.browserNotificationMessageIds = [];
            clearedNotificationIds = true;
          }

          if (clearedNotificationIds) {
            void writeSessionToStorage().orElse(() => okAsync(undefined));
          }

          schedulePoll();
          currentSnapshot = {
            ...currentSnapshot,
            pollingActive: shouldPollActively(),
          };
          void setBadge(
            activeSession?.browserNotificationMessageIds.length ?? 0,
            currentSnapshot.error,
          );
          sendResponse({ ok: true, snapshot: currentSnapshot } as MailboxResponse);
        });
        return true;
      }

      void sessionReadyPromise
        .then(() => handleCommand(message))
        .then(sendResponse)
        .catch((error) => {
          void handleCommandError(error, message).then(sendResponse);
        });
      return true;
    },
  );

  webext.alarms.onAlarm.addListener((alarm: chrome.alarms.Alarm) => {
    if (alarm.name !== MAILBOX_ALARM_NAME) {
      return;
    }

    void sessionReadyPromise.then(() => {
      if (activeSession) {
        void pollMailbox();
      }
    });
  });
});
