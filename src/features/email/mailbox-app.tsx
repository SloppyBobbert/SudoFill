import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Dices,
  ExternalLink,
  Eye,
  EyeOff,
  Inbox,
  Mail,
  PanelRightClose,
  PanelRightOpen,
  Plus,
  RefreshCw,
  Settings,
  Trash2,
  Undo2,
  User,
  WandSparkles,
} from 'lucide-react';

import { BrandMark } from '../../components/brand-mark';
import { ConfirmDialog } from '../../components/confirm-dialog';
import { GithubFooter } from '../../components/github-footer';
import { formatFilledFieldLabels } from '../autofill/popup-errors';
import { regenerateSessionProfile } from '../autofill/session-profile';
import { getStoredAutofillSettings } from '../autofill/settings';
import type { GeneratedProfile } from '../autofill/types';
import { EMPTY_MAILBOX_SNAPSHOT } from './state';
import type { MailboxCommand, MailboxSnapshot } from './types';
import {
  copyTextToClipboard,
  fillVerificationCodeOnPage,
  formatTimestamp,
  getExtensionUrl,
  MAILBOX_AUTOFILL_IDLE_MESSAGE,
  MAILBOX_AUTOFILL_MISSING_MAILBOX_MESSAGE,
  runMailboxAutofillFlow,
  sendMailboxCommand,
  subscribeToMailboxSnapshots,
  toTransportFailureResponse,
  undoLastAutofillOnPage,
  useCopiedFlash,
  useMailboxUiVisibilityReporting,
  useSessionProfile,
} from './mailbox-shared';
import { MailboxMessageBody, MailboxVerificationActions } from './mailbox-rendering';
import { callWebExtensionApi } from '../../lib/webext-async';

type FirefoxSidebarActionApi = {
  open?: () => Promise<void> | void;
  close?: () => Promise<void> | void;
};

function getFirefoxSidebarAction(): FirefoxSidebarActionApi | undefined {
  return (
    globalThis as typeof globalThis & {
      browser?: {
        sidebarAction?: FirefoxSidebarActionApi;
      };
    }
  ).browser?.sidebarAction;
}

async function openFirefoxSidebar(): Promise<void> {
  const sidebarAction = getFirefoxSidebarAction();

  if (!sidebarAction?.open) {
    throw new Error('Firefox sidebar is unavailable');
  }

  await sidebarAction.open();
}

async function closeFirefoxSidebar(): Promise<void> {
  const sidebarAction = getFirefoxSidebarAction();

  if (!sidebarAction?.close) {
    throw new Error('Firefox sidebar is unavailable');
  }

  await sidebarAction.close();
}

function getMostRecentMessage(messages: MailboxSnapshot['messages']) {
  return messages.reduce<MailboxSnapshot['messages'][number] | null>((latest, message) => {
    if (!latest) return message;

    const latestTime = Date.parse(latest.createdAt);
    const messageTime = Date.parse(message.createdAt);

    if (Number.isNaN(latestTime)) return message;
    if (Number.isNaN(messageTime)) return latest;
    return messageTime >= latestTime ? message : latest;
  }, null);
}

async function openFullMailboxPage() {
  const mailboxUrl = getExtensionUrl('mailbox.html');
  const [existingTab] = await callWebExtensionApi<chrome.tabs.Tab[]>('tabs', 'query', {
    url: mailboxUrl,
  });

  if (existingTab?.id !== undefined) {
    await callWebExtensionApi('tabs', 'update', existingTab.id, { active: true });

    if (existingTab.windowId !== undefined) {
      await callWebExtensionApi('windows', 'update', existingTab.windowId, {
        focused: true,
      }).catch(() => undefined);
    }

    return;
  }

  await callWebExtensionApi('tabs', 'create', { url: mailboxUrl });
}

type AutofillStatus =
  | { tone: 'idle'; message: string }
  | { tone: 'success'; message: string }
  | { tone: 'error'; message: string };

type ActionStatus =
  | { tone: 'idle'; message: ''; source: null }
  | { tone: 'success'; message: string; source: 'mailbox' | 'ui' }
  | { tone: 'error'; message: string; source: 'mailbox' | 'ui' };

function StatusDot({ status }: { status: MailboxSnapshot['status'] }) {
  const colorClass =
    status === 'active'
      ? 'bg-success'
      : status === 'creating'
        ? 'bg-warning'
        : status === 'error'
          ? 'bg-danger'
          : 'bg-ink-muted';

  return (
    <span
      aria-hidden='true'
      className={`inline-block h-1.5 w-1.5 shrink-0 rounded-full ${colorClass}`}
    />
  );
}

function PersonaCopyRow({
  label,
  value,
  copyValue,
  mono = false,
}: {
  label: string;
  value: string;
  copyValue?: string;
  mono?: boolean;
}) {
  const { copied, flash } = useCopiedFlash();

  async function handleCopy() {
    try {
      await copyTextToClipboard(copyValue ?? value);
      flash();
    } catch {
      // ignore clipboard errors
    }
  }

  return (
    <button
      className='group flex w-full cursor-pointer items-center justify-between gap-2 rounded-md px-2 py-1 text-left transition-colors hover:bg-surface-hover'
      onClick={() => void handleCopy()}
      title={`Copy ${label.toLowerCase()}`}
      type='button'
    >
      <span className='w-14 shrink-0 text-[10px] font-medium uppercase tracking-wider text-ink-muted'>
        {label}
      </span>
      <span
        className={`min-w-0 flex-1 truncate text-[11px] text-ink-secondary group-hover:text-ink ${
          mono ? 'font-mono' : ''
        }`}
      >
        {value}
      </span>
      <span
        className={`shrink-0 text-[10px] font-medium ${
          copied ? 'text-success' : 'text-ink-muted opacity-0 group-hover:opacity-100'
        }`}
      >
        {copied ? 'Copied' : 'Copy'}
      </span>
    </button>
  );
}

function SessionPersonaBar({
  profile,
  onRegenerate,
  disabled,
}: {
  profile: GeneratedProfile;
  onRegenerate: () => void;
  disabled: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const { copied: pwCopied, flash: flashPw } = useCopiedFlash();

  const summarySuffix =
    profile.city && profile.state
      ? `${profile.city}, ${profile.state}`
      : `Age ${profile.ageAtFill}`;
  const formattedAddress = [
    profile.addressLine1,
    profile.addressLine2,
    [profile.city, profile.state].filter(Boolean).join(', '),
    profile.postalCode,
  ]
    .filter(Boolean)
    .join(', ');

  async function handleCopyPassword() {
    if (!profile.password) return;
    try {
      await copyTextToClipboard(profile.password);
      flashPw();
    } catch {
      // ignore clipboard errors
    }
  }

  return (
    <div className='rounded-lg border border-border-dim bg-void/80'>
      <div className='flex items-center gap-1 px-2 py-1'>
        <button
          aria-expanded={expanded}
          className='flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 rounded px-1 py-0.5 text-left transition-colors hover:text-ink'
          onClick={() => setExpanded((value) => !value)}
          type='button'
        >
          <User className='h-3 w-3 shrink-0 text-ink-muted' />
          <span className='min-w-0 flex-1 truncate text-[11px] font-medium text-ink-secondary'>
            {profile.fullName}
            <span className='text-ink-muted'> · {summarySuffix}</span>
          </span>
          <ChevronDown
            className={`h-3 w-3 shrink-0 text-ink-muted transition-transform ${
              expanded ? 'rotate-180' : ''
            }`}
          />
        </button>

        <button
          aria-label='Regenerate session persona'
          className='inline-flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded text-ink-muted transition-colors hover:bg-surface-hover hover:text-ink disabled:cursor-not-allowed disabled:opacity-40'
          disabled={disabled}
          onClick={onRegenerate}
          title='Generate new persona'
          type='button'
        >
          <Dices className='h-3 w-3' />
        </button>
      </div>

      {expanded && (
        <div className='space-y-0.5 border-t border-border-dim px-1 py-1.5'>
          <PersonaCopyRow label='Name' value={profile.fullName} />
          <PersonaCopyRow
            copyValue={profile.birthDateIso}
            label='DOB'
            mono
            value={`${profile.birthDateIso} (${profile.ageAtFill}y)`}
          />
          {formattedAddress && <PersonaCopyRow label='Address' value={formattedAddress} />}
          {profile.password && (
            <div className='flex items-center justify-between gap-2 rounded-md px-2 py-1'>
              <span className='w-14 shrink-0 text-[10px] font-medium uppercase tracking-wider text-ink-muted'>
                Password
              </span>
              <span className='min-w-0 flex-1 truncate font-mono text-[11px] text-ink-secondary'>
                {showPassword ? profile.password : '••••••••••••'}
              </span>
              <div className='flex shrink-0 items-center gap-1'>
                <button
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className='inline-flex h-5 w-5 cursor-pointer items-center justify-center rounded text-ink-muted hover:bg-surface-hover hover:text-ink'
                  onClick={() => setShowPassword((value) => !value)}
                  type='button'
                >
                  {showPassword ? <EyeOff className='h-3 w-3' /> : <Eye className='h-3 w-3' />}
                </button>
                <button
                  className={`cursor-pointer rounded px-1.5 py-0.5 text-[10px] font-medium ${
                    pwCopied
                      ? 'text-success'
                      : 'text-ink-secondary hover:bg-surface-hover hover:text-ink'
                  }`}
                  onClick={() => void handleCopyPassword()}
                  type='button'
                >
                  {pwCopied ? 'Copied' : 'Copy'}
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function MessageReader({
  snapshot,
  pendingMessageId,
  disabled,
  onBack,
  onDeleteMessage,
  onOpenLink,
  onFillCode,
}: {
  snapshot: MailboxSnapshot;
  pendingMessageId: string | null;
  disabled?: boolean;
  onBack: () => void;
  onDeleteMessage: (messageId: string) => void;
  onOpenLink: (url: string) => void;
  onFillCode: (
    code: string,
    context?: { preferredUrl?: string; preferredHostname?: string },
  ) => void;
}) {
  const [bodyMode, setBodyMode] = useState<'formatted' | 'plain'>('formatted');
  const isPendingDifferentMessage =
    pendingMessageId !== null && pendingMessageId !== snapshot.selectedMessageId;
  const hasBothModes = Boolean(snapshot.selectedMessage?.html && snapshot.selectedMessage?.text);

  useEffect(() => {
    setBodyMode('formatted');
  }, [snapshot.selectedMessageId]);

  return (
    <div className='animate-fade-in flex flex-1 flex-col'>
      <div className='sticky top-0 z-10 flex items-center justify-between gap-2 border-b border-border-dim bg-surface px-3.5 py-2'>
        <button
          className='inline-flex cursor-pointer items-center gap-1.5 rounded-md px-1.5 py-1 text-xs font-medium text-ink-secondary transition-colors hover:bg-surface-hover hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent'
          onClick={onBack}
          type='button'
        >
          <ArrowLeft className='h-3.5 w-3.5' />
          Back to inbox
        </button>
        <div className='flex items-center gap-2'>
          {hasBothModes && (
            <div className='inline-flex rounded-md border border-border-dim bg-void p-0.5 text-[10px] font-medium'>
              <button
                className={`cursor-pointer rounded px-1.5 py-0.5 transition-colors ${
                  bodyMode === 'formatted'
                    ? 'bg-surface-raised text-ink'
                    : 'text-ink-muted hover:text-ink-secondary'
                }`}
                onClick={() => setBodyMode('formatted')}
                type='button'
              >
                Formatted
              </button>
              <button
                className={`cursor-pointer rounded px-1.5 py-0.5 transition-colors ${
                  bodyMode === 'plain'
                    ? 'bg-surface-raised text-ink'
                    : 'text-ink-muted hover:text-ink-secondary'
                }`}
                onClick={() => setBodyMode('plain')}
                type='button'
              >
                Plain
              </button>
            </div>
          )}
          <span className='text-[11px] text-ink-muted tabular-nums'>
            {snapshot.messages.length} {snapshot.messages.length === 1 ? 'message' : 'messages'}
          </span>
          {snapshot.selectedMessage && (
            <button
              aria-label='Delete message'
              className='inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-md text-ink-muted transition-colors hover:bg-danger-bg hover:text-danger disabled:cursor-not-allowed disabled:opacity-40'
              disabled={disabled}
              onClick={() => onDeleteMessage(snapshot.selectedMessage!.id)}
              title='Delete message'
              type='button'
            >
              <Trash2 className='h-3.5 w-3.5' />
            </button>
          )}
        </div>
      </div>

      {!snapshot.selectedMessage || isPendingDifferentMessage ? (
        <div className='flex flex-1 flex-col items-center justify-center gap-2 px-4 py-12 text-center text-ink-muted'>
          <Mail className='h-5 w-5 opacity-50' />
          <span className='text-xs'>Loading message…</span>
        </div>
      ) : (
        <>
          <div className='border-b border-border-dim px-3.5 py-3'>
            <h2 className='break-words text-sm font-semibold leading-snug text-ink'>
              {snapshot.selectedMessage.subject}
            </h2>
            <div className='mt-1.5 flex items-baseline justify-between gap-2 text-xs text-ink-muted'>
              <span className='min-w-0 truncate'>{snapshot.selectedMessage.from}</span>
              <span className='shrink-0 text-[11px] tabular-nums'>
                {formatTimestamp(snapshot.selectedMessage.createdAt)}
              </span>
            </div>
          </div>

          <MailboxVerificationActions
            onFillCode={onFillCode}
            onOpenLink={onOpenLink}
            verification={snapshot.selectedMessage.verification}
          />

          <div className='px-3.5 py-3.5 text-[13px] leading-relaxed text-ink-secondary'>
            <MailboxMessageBody
              message={snapshot.selectedMessage}
              mode={bodyMode}
              onOpenLink={onOpenLink}
            />
          </div>
        </>
      )}
    </div>
  );
}

export function MailboxApp() {
  const [snapshot, setSnapshot] = useState<MailboxSnapshot>(EMPTY_MAILBOX_SNAPSHOT);
  const [sessionProfile, setSessionProfile] = useSessionProfile(snapshot.address);
  const [lastFilledFields, setLastFilledFields] = useState<string[]>([]);
  const [isBusy, setIsBusy] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [pendingMessageId, setPendingMessageId] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<'list' | 'detail'>('list');
  const [isVisible, setIsVisible] = useState(() => document.visibilityState === 'visible');
  const [autofillStatus, setAutofillStatus] = useState<AutofillStatus>({
    tone: 'idle',
    message: MAILBOX_AUTOFILL_IDLE_MESSAGE,
  });
  const [actionStatus, setActionStatus] = useState<ActionStatus>({
    tone: 'idle',
    message: '',
    source: null,
  });
  const [discardConfirmOpen, setDiscardConfirmOpen] = useState(false);
  const { copied, flash } = useCopiedFlash();
  const snapshotRef = useRef(snapshot);
  const scrollRegionRef = useRef<HTMLDivElement | null>(null);
  const previousAddressRef = useRef<string | null>(snapshot.address);
  const manualMessageSelectionRef = useRef(false);
  const autoOpenedMessageIdRef = useRef<string | null>(null);

  const isSidepanel = document.documentElement.classList.contains('sidepanel');
  const canOpenFirefoxSidebar = !isSidepanel && Boolean(getFirefoxSidebarAction()?.open);
  const canCloseFirefoxSidebar = isSidepanel && Boolean(getFirefoxSidebarAction()?.close);
  const hasMailbox = Boolean(snapshot.address);

  useEffect(() => {
    snapshotRef.current = snapshot;
  }, [snapshot]);

  useEffect(() => {
    const previousAddress = previousAddressRef.current;

    if (!previousAddress && snapshot.address) {
      window.requestAnimationFrame(() => {
        scrollRegionRef.current?.scrollTo({ top: 0, behavior: 'auto' });
      });
    }

    if (previousAddress !== snapshot.address) {
      manualMessageSelectionRef.current = false;
      autoOpenedMessageIdRef.current = null;
      setLastFilledFields([]);
      setViewMode('list');
    }

    previousAddressRef.current = snapshot.address;
  }, [snapshot.address]);

  useEffect(() => {
    if (
      snapshot.address &&
      autofillStatus.tone === 'error' &&
      autofillStatus.message === MAILBOX_AUTOFILL_MISSING_MAILBOX_MESSAGE
    ) {
      setAutofillStatus({ tone: 'idle', message: MAILBOX_AUTOFILL_IDLE_MESSAGE });
    }
  }, [autofillStatus, snapshot.address]);

  useEffect(() => {
    if (actionStatus.tone === 'idle') {
      return undefined;
    }

    const timeout = window.setTimeout(
      () => {
        setActionStatus({ tone: 'idle', message: '', source: null });
      },
      actionStatus.tone === 'success' ? 2400 : 5000,
    );

    return () => {
      window.clearTimeout(timeout);
    };
  }, [actionStatus]);

  useEffect(() => {
    if (autofillStatus.tone === 'idle') {
      return undefined;
    }

    const timeout = window.setTimeout(
      () => {
        setAutofillStatus({ tone: 'idle', message: MAILBOX_AUTOFILL_IDLE_MESSAGE });
        setLastFilledFields([]);
      },
      autofillStatus.tone === 'success' ? 6000 : 5000,
    );

    return () => {
      window.clearTimeout(timeout);
    };
  }, [autofillStatus]);

  useEffect(() => {
    function handleVisibilityChange() {
      setIsVisible(document.visibilityState === 'visible');
    }

    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, []);

  useMailboxUiVisibilityReporting(isVisible);

  const reportUiActionFailure = useCallback(
    (
      action:
        | 'open-sidebar'
        | 'close-sidebar'
        | 'open-full-page'
        | 'open-settings'
        | 'copy-address',
      error: unknown,
    ) => {
      const message =
        action === 'open-sidebar'
          ? 'Failed to open sidebar'
          : action === 'close-sidebar'
            ? 'Failed to close sidebar'
            : action === 'open-full-page'
              ? 'Failed to open full-page mailbox'
              : action === 'copy-address'
                ? 'Could not copy address'
                : 'Failed to open settings';
      console.error(message, error);
      setActionStatus({ tone: 'error', message, source: 'ui' });
    },
    [],
  );

  const clearUiActionError = useCallback(() => {
    setActionStatus((currentStatus) =>
      currentStatus.source === 'ui' ? { tone: 'idle', message: '', source: null } : currentStatus,
    );
  }, []);

  useEffect(() => {
    let disposed = false;

    async function loadState() {
      const response = await sendMailboxCommand({ type: 'mailbox:get-state' }).catch((error) =>
        toTransportFailureResponse(error, { type: 'mailbox:get-state' }, snapshotRef.current),
      );
      if (!disposed) {
        setSnapshot(response.snapshot);
      }
    }

    const unsubscribe = subscribeToMailboxSnapshots((nextSnapshot) => {
      if (!disposed) {
        setSnapshot(nextSnapshot);
      }
    });

    void loadState();
    const interval = window.setInterval(loadState, 5_000);
    return () => {
      disposed = true;
      unsubscribe();
      window.clearInterval(interval);
    };
  }, []);

  const runCommand = useCallback(
    async (command: MailboxCommand) => {
      if (command.type === 'mailbox:open-message') {
        setPendingMessageId(command.messageId);
      }
      if (command.type === 'mailbox:refresh') {
        setIsRefreshing(true);
      }

      setIsBusy(true);
      try {
        const response = await sendMailboxCommand(command).catch((error) =>
          toTransportFailureResponse(error, command, snapshotRef.current),
        );
        setSnapshot(response.snapshot);

        if (!response.ok) {
          setActionStatus({ tone: 'error', message: response.error, source: 'mailbox' });
        } else if (response.snapshot.error) {
          setActionStatus({
            tone: 'error',
            message: response.snapshot.error,
            source: 'mailbox',
          });
        } else if (command.type === 'mailbox:create') {
          let copiedAddress = false;
          if (response.snapshot.address) {
            try {
              await copyTextToClipboard(response.snapshot.address);
              flash();
              copiedAddress = true;
            } catch {
              // Ignore clipboard permission denials outside active gestures.
            }
          }
          setActionStatus({
            tone: 'success',
            message: copiedAddress ? 'Mailbox ready — address copied.' : 'Temporary mailbox ready.',
            source: 'mailbox',
          });
        } else if (command.type === 'mailbox:refresh') {
          setActionStatus({
            tone: 'success',
            message: 'Inbox synced.',
            source: 'mailbox',
          });
        } else if (command.type === 'mailbox:delete-message') {
          setViewMode('list');
          setActionStatus({
            tone: 'success',
            message: 'Message deleted.',
            source: 'mailbox',
          });
        } else if (command.type === 'mailbox:discard') {
          setActionStatus({
            tone: 'success',
            message: 'Mailbox discarded.',
            source: 'mailbox',
          });
        } else {
          setActionStatus((currentStatus) =>
            currentStatus.source === 'mailbox'
              ? { tone: 'idle', message: '', source: null }
              : currentStatus,
          );
        }

        return response;
      } finally {
        if (command.type === 'mailbox:open-message') {
          setPendingMessageId(null);
        }
        if (command.type === 'mailbox:refresh') {
          setIsRefreshing(false);
        }
        setIsBusy(false);
      }
    },
    [flash],
  );

  const openMessage = useCallback(
    async (messageId: string, source: 'manual' | 'auto') => {
      if (source === 'manual') {
        manualMessageSelectionRef.current = true;
        setViewMode('detail');
      }

      const response = await runCommand({ type: 'mailbox:open-message', messageId });

      if (source === 'auto') {
        if (response.ok) {
          autoOpenedMessageIdRef.current = messageId;
          setViewMode('detail');
        } else if (autoOpenedMessageIdRef.current === messageId) {
          autoOpenedMessageIdRef.current = null;
        }
      }
    },
    [runCommand],
  );

  useEffect(() => {
    if (
      !hasMailbox ||
      snapshot.messages.length === 0 ||
      manualMessageSelectionRef.current ||
      pendingMessageId
    ) {
      return;
    }

    const latestMessage = getMostRecentMessage(snapshot.messages);
    if (!latestMessage || snapshot.selectedMessageId === latestMessage.id) {
      return;
    }

    if (autoOpenedMessageIdRef.current === latestMessage.id) {
      return;
    }

    void openMessage(latestMessage.id, 'auto');
  }, [hasMailbox, openMessage, pendingMessageId, snapshot.messages, snapshot.selectedMessageId]);

  const copyAddress = useCallback(async () => {
    if (!snapshot.address) return;

    try {
      await copyTextToClipboard(snapshot.address);
      flash();
      clearUiActionError();
    } catch (error) {
      reportUiActionFailure('copy-address', error);
    }
  }, [clearUiActionError, flash, reportUiActionFailure, snapshot.address]);

  const handleRegeneratePersona = useCallback(async () => {
    if (!snapshot.address) return;

    try {
      const settings = await getStoredAutofillSettings();
      const next = await regenerateSessionProfile(settings, snapshot.address);
      setSessionProfile(next);
      setActionStatus({ tone: 'success', message: 'Generated new persona.', source: 'ui' });
    } catch {
      setActionStatus({ tone: 'error', message: 'Could not regenerate persona.', source: 'ui' });
    }
  }, [setSessionProfile, snapshot.address]);

  async function handleFillCode(
    code: string,
    context?: { preferredUrl?: string; preferredHostname?: string },
  ) {
    try {
      const result = await fillVerificationCodeOnPage(code, context);

      if (result.ok) {
        setActionStatus({
          tone: 'success',
          message: 'Verification code filled.',
          source: 'ui',
        });
      } else {
        setActionStatus({
          tone: 'error',
          message:
            result.reason === 'no-tab'
              ? 'Open the matching page first, then try again.'
              : 'Could not find a code input on this page.',
          source: 'ui',
        });
      }
    } catch (error) {
      console.error('Failed to fill verification code on page', error);
      setActionStatus({
        tone: 'error',
        message: 'Could not fill code on this page.',
        source: 'ui',
      });
    }
  }

  async function autofillCurrentPage() {
    setIsBusy(true);

    try {
      await runMailboxAutofillFlow({
        snapshotAddress: snapshot.address,
        setAutofillStatus,
        profileOverride: sessionProfile ?? undefined,
        onFilledFields: setLastFilledFields,
      });
    } finally {
      setIsBusy(false);
    }
  }

  async function undoLastAutofill() {
    setIsBusy(true);

    try {
      await undoLastAutofillOnPage({
        setAutofillStatus,
        onUndone: () => setLastFilledFields([]),
      });
    } finally {
      setIsBusy(false);
    }
  }

  async function openAutofillSettings() {
    await callWebExtensionApi('runtime', 'openOptionsPage');
    clearUiActionError();
    if (!isSidepanel) {
      window.close();
    }
  }

  const isDetailView =
    hasMailbox &&
    viewMode === 'detail' &&
    Boolean(snapshot.selectedMessageId || pendingMessageId) &&
    snapshot.messages.length > 0;

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (discardConfirmOpen || event.metaKey || event.ctrlKey || event.altKey) {
        return;
      }

      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }

      if (event.key === 'Escape' && isDetailView) {
        event.preventDefault();
        manualMessageSelectionRef.current = true;
        setViewMode('list');
        return;
      }

      if (!hasMailbox || isBusy) {
        return;
      }

      const key = event.key.toLowerCase();
      if (key === 'c') {
        event.preventDefault();
        void copyAddress();
      } else if (key === 'r') {
        event.preventDefault();
        void runCommand({ type: 'mailbox:refresh' });
      }
    }

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [copyAddress, discardConfirmOpen, hasMailbox, isBusy, isDetailView, runCommand]);

  const inlineNotice =
    autofillStatus.tone !== 'idle'
      ? { tone: autofillStatus.tone, message: autofillStatus.message }
      : actionStatus.tone !== 'idle'
        ? { tone: actionStatus.tone, message: actionStatus.message }
        : snapshot.error
          ? { tone: 'error' as const, message: snapshot.error }
          : null;

  const filledFieldLabels =
    autofillStatus.tone === 'success' ? formatFilledFieldLabels(lastFilledFields) : [];

  return (
    <main className='flex h-full min-h-0 w-full flex-col overflow-hidden bg-void font-sans text-ink antialiased'>
      <header className='flex h-12 shrink-0 items-center justify-between gap-2 border-b border-border-dim bg-surface px-3.5'>
        <div className='flex min-w-0 items-center gap-2'>
          <BrandMark className='h-6 w-6 shrink-0' />
          <span className='truncate text-sm font-semibold tracking-tight text-ink'>SudoFill</span>
          <StatusDot status={snapshot.status} />
        </div>

        <div className='flex items-center gap-1'>
          {canOpenFirefoxSidebar && (
            <button
              aria-label='Open sidebar'
              className='inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-md text-ink-secondary transition-colors hover:bg-surface-hover hover:text-ink disabled:cursor-not-allowed disabled:opacity-40'
              disabled={isBusy}
              onClick={() => {
                void openFirefoxSidebar()
                  .then(() => {
                    clearUiActionError();
                    if (!isSidepanel) {
                      window.close();
                    }
                  })
                  .catch((error) => reportUiActionFailure('open-sidebar', error));
              }}
              title='Open sidebar'
              type='button'
            >
              <PanelRightOpen className='h-3.5 w-3.5' />
            </button>
          )}
          <button
            aria-label='Open full-page mailbox'
            className='inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-md text-ink-secondary transition-colors hover:bg-surface-hover hover:text-ink disabled:cursor-not-allowed disabled:opacity-40'
            disabled={isBusy}
            onClick={() => {
              void openFullMailboxPage()
                .then(() => clearUiActionError())
                .catch((error) => reportUiActionFailure('open-full-page', error));
            }}
            title='Open full-page mailbox'
            type='button'
          >
            <ExternalLink className='h-3.5 w-3.5' />
          </button>
          <button
            aria-label='Open settings'
            className='inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-md text-ink-secondary transition-colors hover:bg-surface-hover hover:text-ink disabled:cursor-not-allowed disabled:opacity-40'
            disabled={isBusy}
            onClick={() =>
              void openAutofillSettings().catch((error) =>
                reportUiActionFailure('open-settings', error),
              )
            }
            title='Settings'
            type='button'
          >
            <Settings className='h-3.5 w-3.5' />
          </button>
          {canCloseFirefoxSidebar && (
            <button
              aria-label='Close sidebar'
              className='inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-md text-ink-secondary transition-colors hover:bg-surface-hover hover:text-ink disabled:cursor-not-allowed disabled:opacity-40'
              disabled={isBusy}
              onClick={() => {
                void closeFirefoxSidebar()
                  .then(() => clearUiActionError())
                  .catch((error) => reportUiActionFailure('close-sidebar', error));
              }}
              title='Close sidebar'
              type='button'
            >
              <PanelRightClose className='h-3.5 w-3.5' />
            </button>
          )}
        </div>
      </header>

      {hasMailbox ? (
        <div className='flex min-h-0 flex-1 flex-col'>
          <div className='shrink-0 space-y-2 border-b border-border-dim bg-surface/60 px-3.5 py-2.5'>
            <div className='flex items-center gap-1.5 rounded-lg border border-border bg-void px-2.5 py-1.5'>
              <button
                className='min-w-0 flex-1 cursor-pointer truncate text-left font-mono text-xs font-medium text-ink transition-colors hover:text-accent'
                onClick={() => void copyAddress()}
                title={snapshot.address ?? undefined}
                type='button'
              >
                {snapshot.address}
              </button>
              <button
                aria-label={copied ? 'Copied address' : 'Copy address'}
                className={`inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium transition-colors ${
                  copied
                    ? 'border-success-border bg-success-bg text-success'
                    : 'border-border bg-surface-raised text-ink-secondary hover:bg-surface-hover hover:text-ink'
                }`}
                disabled={isBusy}
                onClick={() => void copyAddress()}
                type='button'
              >
                {copied ? <Check className='h-3 w-3' /> : <Copy className='h-3 w-3' />}
                {copied ? 'Copied' : 'Copy'}
              </button>
              <button
                aria-label='Discard email'
                className='inline-flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-md text-ink-muted transition-colors hover:bg-danger-bg hover:text-danger disabled:cursor-not-allowed disabled:opacity-40'
                disabled={isBusy}
                onClick={() => setDiscardConfirmOpen(true)}
                title='Discard mailbox'
                type='button'
              >
                <Trash2 className='h-3.5 w-3.5' />
              </button>
            </div>

            <button
              className='flex h-9 w-full cursor-pointer items-center justify-center gap-2 rounded-lg bg-accent px-3 text-xs font-semibold text-white transition-colors hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-50'
              disabled={isBusy}
              onClick={() => void autofillCurrentPage()}
              type='button'
            >
              <WandSparkles className='h-3.5 w-3.5' />
              Autofill page
            </button>

            {sessionProfile && (
              <SessionPersonaBar
                disabled={isBusy}
                onRegenerate={() => void handleRegeneratePersona()}
                profile={sessionProfile}
              />
            )}

            {inlineNotice && (
              <div className='space-y-1.5'>
                <div className='flex items-start justify-between gap-2'>
                  <p
                    aria-live={inlineNotice.tone === 'error' ? 'assertive' : 'polite'}
                    className={`text-xs leading-snug ${
                      inlineNotice.tone === 'error' ? 'text-danger' : 'text-success'
                    }`}
                    role={inlineNotice.tone === 'error' ? 'alert' : 'status'}
                  >
                    {inlineNotice.message}
                  </p>
                  {autofillStatus.tone === 'success' && lastFilledFields.length > 0 && (
                    <button
                      className='inline-flex shrink-0 cursor-pointer items-center gap-1 rounded border border-border bg-surface-raised px-1.5 py-0.5 text-[10px] font-medium text-ink-secondary transition-colors hover:bg-surface-hover hover:text-ink disabled:cursor-not-allowed disabled:opacity-40'
                      disabled={isBusy}
                      onClick={() => void undoLastAutofill()}
                      title='Revert filled fields on the active tab'
                      type='button'
                    >
                      <Undo2 className='h-2.5 w-2.5' />
                      Undo
                    </button>
                  )}
                </div>
                {filledFieldLabels.length > 0 && (
                  <div className='flex flex-wrap gap-1'>
                    {filledFieldLabels.map((label) => (
                      <span
                        key={label}
                        className='rounded border border-success-border bg-success-bg px-1.5 py-0.5 text-[10px] font-medium text-success'
                      >
                        {label}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          <div
            ref={scrollRegionRef}
            className={`flex min-h-0 flex-1 flex-col overflow-y-auto ${
              isSidepanel ? 'sidepanel-scroll-region' : 'popup-scroll-region'
            }`}
          >
            {isDetailView ? (
              <MessageReader
                disabled={isBusy}
                onBack={() => {
                  manualMessageSelectionRef.current = true;
                  setViewMode('list');
                }}
                onDeleteMessage={(messageId) =>
                  void runCommand({ type: 'mailbox:delete-message', messageId })
                }
                onFillCode={handleFillCode}
                onOpenLink={(url) => void runCommand({ type: 'mailbox:open-link', url })}
                pendingMessageId={pendingMessageId}
                snapshot={snapshot}
              />
            ) : (
              <div className='flex flex-1 flex-col'>
                <div className='sticky top-0 z-10 flex items-center justify-between gap-2 border-b border-border-dim bg-void/95 px-3.5 py-2 backdrop-blur-xs'>
                  <div className='flex items-center gap-2'>
                    <Inbox className='h-3.5 w-3.5 text-ink-muted' />
                    <span className='text-xs font-semibold text-ink'>Inbox</span>
                    <span className='rounded-full bg-surface-raised px-1.5 py-0.5 text-[10px] font-medium text-ink-secondary tabular-nums'>
                      {snapshot.messages.length}
                    </span>
                    {snapshot.unreadCount > 0 && (
                      <span className='rounded-full bg-unread-bg px-1.5 py-0.5 text-[10px] font-medium text-unread tabular-nums'>
                        {snapshot.unreadCount} unread
                      </span>
                    )}
                  </div>
                  <button
                    aria-label='Refresh inbox'
                    className='inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-md text-ink-muted transition-colors hover:bg-surface-hover hover:text-ink disabled:cursor-not-allowed disabled:opacity-40'
                    disabled={isBusy}
                    onClick={() => void runCommand({ type: 'mailbox:refresh' })}
                    title='Refresh inbox (r)'
                    type='button'
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
                  </button>
                </div>

                {snapshot.messages.length > 0 ? (
                  <div className='divide-y divide-border-dim'>
                    {snapshot.messages.map((message) => {
                      const isSelected = snapshot.selectedMessageId === message.id;

                      return (
                        <button
                          key={message.id}
                          className={`group flex w-full cursor-pointer items-start gap-2.5 px-3.5 py-2.5 text-left transition-colors ${
                            isSelected ? 'bg-surface-raised' : 'hover:bg-surface'
                          }`}
                          disabled={isBusy}
                          onClick={() => void openMessage(message.id, 'manual')}
                          type='button'
                        >
                          <div className='mt-1.5 flex w-2 shrink-0 justify-center'>
                            {!message.seen && (
                              <span className='inline-block h-1.5 w-1.5 rounded-full bg-unread' />
                            )}
                          </div>

                          <div className='min-w-0 flex-1'>
                            <div className='flex items-baseline justify-between gap-2'>
                              <p
                                className={`truncate text-xs ${
                                  !message.seen
                                    ? 'font-semibold text-ink'
                                    : 'font-medium text-ink-secondary'
                                }`}
                              >
                                {message.subject}
                              </p>
                              <span className='shrink-0 text-[10px] text-ink-muted tabular-nums'>
                                {formatTimestamp(message.createdAt)}
                              </span>
                            </div>
                            <p className='mt-0.5 truncate text-[11px] text-ink-muted'>
                              {message.from}
                            </p>
                            <p className='mt-0.5 line-clamp-1 text-[11px] text-ink-secondary'>
                              {message.intro}
                            </p>
                          </div>

                          <ChevronRight className='mt-1 h-3.5 w-3.5 shrink-0 text-ink-muted opacity-0 transition-opacity group-hover:opacity-100' />
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <div className='flex flex-1 flex-col items-center justify-center gap-2 px-6 py-10 text-center text-ink-muted'>
                    <Mail className='h-5 w-5 opacity-40' />
                    <p className='text-xs font-medium text-ink-secondary'>No messages yet</p>
                    <p className='max-w-[240px] text-[11px] leading-relaxed text-ink-muted'>
                      Autofill a signup form with your address above, then wait a moment for mail.
                    </p>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      ) : (
        <div
          ref={scrollRegionRef}
          className={`flex min-h-0 flex-1 flex-col justify-between overflow-y-auto px-5 py-6 ${
            isSidepanel ? 'sidepanel-scroll-region' : 'popup-scroll-region'
          }`}
        >
          <div className='animate-fade-in my-auto flex flex-col items-center text-center'>
            <BrandMark className='h-11 w-11' />
            <h1 className='mt-4 text-base font-semibold tracking-tight text-ink'>
              Disposable inbox &amp; autofill
            </h1>
            <p className='mt-1.5 max-w-[270px] text-xs leading-relaxed text-ink-secondary'>
              Create a session-only email to fill signup forms and catch verification links or
              codes.
            </p>

            <button
              className='mt-5 flex h-10 w-full max-w-[280px] cursor-pointer items-center justify-center gap-2 rounded-lg bg-accent px-4 text-xs font-semibold text-white transition-colors hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-50'
              disabled={isBusy || snapshot.status === 'creating'}
              onClick={() => void runCommand({ type: 'mailbox:create' })}
              type='button'
            >
              <Plus className='h-4 w-4' />
              {snapshot.status === 'creating' ? 'Creating mailbox…' : 'Create temp email'}
            </button>

            <div className='mt-5 grid w-full max-w-[280px] grid-cols-2 gap-2 text-left'>
              <div className='rounded-lg border border-border-dim bg-surface px-3 py-2'>
                <p className='text-[10px] font-semibold uppercase tracking-wider text-ink-muted'>
                  1. Generate
                </p>
                <p className='mt-0.5 text-[11px] text-ink-secondary'>Disposable Mail.tm inbox</p>
              </div>
              <div className='rounded-lg border border-border-dim bg-surface px-3 py-2'>
                <p className='text-[10px] font-semibold uppercase tracking-wider text-ink-muted'>
                  2. Autofill
                </p>
                <p className='mt-0.5 text-[11px] text-ink-secondary'>Fill forms &amp; OTP codes</p>
              </div>
            </div>

            {inlineNotice && (
              <div
                aria-live={inlineNotice.tone === 'error' ? 'assertive' : 'polite'}
                className={`mt-4 w-full max-w-[280px] rounded-lg border px-3 py-2 text-left text-xs ${
                  inlineNotice.tone === 'error'
                    ? 'border-danger-border bg-danger-bg text-danger'
                    : 'border-success-border bg-success-bg text-success'
                }`}
                role={inlineNotice.tone === 'error' ? 'alert' : 'status'}
              >
                {inlineNotice.message}
              </div>
            )}
          </div>
        </div>
      )}

      <div className='flex shrink-0 items-center justify-between border-t border-border-dim bg-surface px-3.5 py-2 text-[11px] text-ink-muted'>
        <span className='truncate tabular-nums'>
          {snapshot.lastCheckedAt
            ? `Checked ${formatTimestamp(snapshot.lastCheckedAt)}`
            : snapshot.status === 'creating'
              ? 'Creating mailbox…'
              : 'Session-only'}
        </span>
        <GithubFooter />
      </div>

      <ConfirmDialog
        cancelLabel='Keep mailbox'
        confirmLabel='Discard'
        confirmTone='danger'
        description='This permanently deletes the temporary mailbox and all cached messages.'
        onCancel={() => setDiscardConfirmOpen(false)}
        onConfirm={() => {
          setDiscardConfirmOpen(false);
          void runCommand({ type: 'mailbox:discard' });
        }}
        open={discardConfirmOpen}
        title='Discard this email?'
      />
    </main>
  );
}
