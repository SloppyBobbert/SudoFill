import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Copy,
  Dices,
  Eye,
  EyeOff,
  Inbox,
  Mail,
  Plus,
  RefreshCw,
  Search,
  Settings,
  Trash2,
  X,
} from 'lucide-react';

import { BrandMark } from '../../components/brand-mark';
import { ConfirmDialog } from '../../components/confirm-dialog';
import { GithubFooter } from '../../components/github-footer';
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
  sendMailboxCommand,
  subscribeToMailboxSnapshots,
  toTransportFailureResponse,
  useCopiedFlash,
  useMailboxUiVisibilityReporting,
  useSessionProfile,
} from './mailbox-shared';
import { MailboxMessageBody, MailboxVerificationActions } from './mailbox-rendering';

type MailboxActionStatus = {
  tone: 'idle' | 'success' | 'error';
  message: string;
  source: 'mailbox' | 'ui' | null;
};

function PersonaRailCard({
  profile,
  onRegenerate,
  disabled,
}: {
  profile: GeneratedProfile;
  onRegenerate: () => void;
  disabled: boolean;
}) {
  const [showPassword, setShowPassword] = useState(false);
  const { copied: pwCopied, flash: flashPw } = useCopiedFlash();
  const addressSummary = [
    profile.addressLine1,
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
    <div className='rounded-lg border border-border-dim bg-void/70 p-3'>
      <div className='flex items-center justify-between gap-2'>
        <p className='text-[10px] font-semibold uppercase tracking-wider text-ink-muted'>
          Session persona
        </p>
        <button
          className='inline-flex cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-ink-secondary transition-colors hover:bg-surface-hover hover:text-ink disabled:cursor-not-allowed disabled:opacity-40'
          disabled={disabled}
          onClick={onRegenerate}
          title='Roll a new persona'
          type='button'
        >
          <Dices className='h-3 w-3' />
          Roll new
        </button>
      </div>

      <div className='mt-2 space-y-1 text-xs'>
        <p className='font-medium text-ink'>{profile.fullName}</p>
        <p className='font-mono text-[11px] text-ink-secondary tabular-nums'>
          {profile.birthDateIso} · Age {profile.ageAtFill}
        </p>
        {addressSummary && (
          <p className='text-[11px] leading-snug text-ink-muted'>{addressSummary}</p>
        )}
        {profile.password && (
          <div className='mt-1.5 flex items-center gap-1 pt-1'>
            <span className='min-w-0 flex-1 truncate rounded border border-border-dim bg-surface px-1.5 py-0.5 font-mono text-[11px] text-ink-secondary'>
              {showPassword ? profile.password : '••••••••••••'}
            </span>
            <button
              aria-label={showPassword ? 'Hide password' : 'Show password'}
              className='inline-flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded border border-border-dim bg-surface text-ink-muted hover:text-ink'
              onClick={() => setShowPassword((value) => !value)}
              type='button'
            >
              {showPassword ? <EyeOff className='h-3 w-3' /> : <Eye className='h-3 w-3' />}
            </button>
            <button
              aria-label='Copy password'
              className={`inline-flex h-6 shrink-0 cursor-pointer items-center rounded border px-1.5 text-[10px] font-medium ${
                pwCopied
                  ? 'border-success-border bg-success-bg text-success'
                  : 'border-border-dim bg-surface text-ink-secondary hover:text-ink'
              }`}
              onClick={() => void handleCopyPassword()}
              type='button'
            >
              {pwCopied ? 'Copied' : 'Copy'}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

function MessageDetail({
  snapshot,
  disabled,
  onBack,
  onDeleteMessage,
  onOpenLink,
  onFillCode,
  pendingMessageId,
}: {
  snapshot: MailboxSnapshot;
  disabled?: boolean;
  onBack: () => void;
  onDeleteMessage: (messageId: string) => void;
  onOpenLink: (url: string) => void;
  onFillCode: (
    code: string,
    context?: { preferredUrl?: string; preferredHostname?: string },
  ) => void;
  pendingMessageId: string | null;
}) {
  const [bodyMode, setBodyMode] = useState<'formatted' | 'plain'>('formatted');
  const isPendingDifferentMessage =
    pendingMessageId !== null && pendingMessageId !== snapshot.selectedMessageId;
  const hasBothModes = Boolean(snapshot.selectedMessage?.html && snapshot.selectedMessage?.text);

  useEffect(() => {
    setBodyMode('formatted');
  }, [snapshot.selectedMessageId]);

  if (!snapshot.selectedMessage || isPendingDifferentMessage) {
    return (
      <section className='flex h-full min-h-[320px] items-center justify-center p-8 text-center'>
        <div className='flex max-w-sm flex-col items-center gap-2.5 text-ink-muted'>
          <Mail className='h-6 w-6 opacity-40' />
          <p className='text-sm'>
            {pendingMessageId || snapshot.selectedMessageId
              ? 'Loading message…'
              : 'Select a message from the inbox to read it here.'}
          </p>
        </div>
      </section>
    );
  }

  const message = snapshot.selectedMessage;

  return (
    <section className='flex h-full min-h-0 flex-col bg-void'>
      <div className='shrink-0 border-b border-border-dim bg-surface/40 px-6 py-4'>
        <button
          className='mb-3 inline-flex cursor-pointer items-center gap-1.5 text-xs font-medium text-ink-secondary transition-colors hover:text-ink md:hidden'
          onClick={onBack}
          type='button'
        >
          <ArrowLeft className='h-3.5 w-3.5' />
          Back to inbox
        </button>
        <div className='flex items-start justify-between gap-4'>
          <div className='min-w-0'>
            <h2 className='break-words text-lg font-semibold leading-snug text-ink'>
              {message.subject}
            </h2>
            <p className='mt-1 break-words text-xs text-ink-secondary'>{message.from}</p>
          </div>
          <div className='flex shrink-0 items-center gap-2.5'>
            {hasBothModes && (
              <div className='inline-flex rounded-md border border-border-dim bg-void p-0.5 text-[11px] font-medium'>
                <button
                  className={`cursor-pointer rounded px-2 py-0.5 transition-colors ${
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
                  className={`cursor-pointer rounded px-2 py-0.5 transition-colors ${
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
            <span className='text-xs text-ink-muted tabular-nums'>
              {formatTimestamp(message.createdAt)}
            </span>
            <button
              aria-label='Delete message'
              className='inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-md border border-border-dim text-ink-muted transition-colors hover:border-danger/40 hover:bg-danger-bg hover:text-danger disabled:cursor-not-allowed disabled:opacity-40'
              disabled={disabled}
              onClick={() => onDeleteMessage(message.id)}
              title='Delete message'
              type='button'
            >
              <Trash2 className='h-3.5 w-3.5' />
            </button>
          </div>
        </div>
      </div>

      <div className='shrink-0'>
        <MailboxVerificationActions
          onFillCode={onFillCode}
          onOpenLink={onOpenLink}
          verification={message.verification}
        />
      </div>

      <div className='min-h-0 flex-1 overflow-y-auto px-6 py-5 text-sm leading-7 text-ink-secondary'>
        <div className='max-w-[68ch]'>
          <MailboxMessageBody message={message} mode={bodyMode} onOpenLink={onOpenLink} />
        </div>
      </div>
    </section>
  );
}

export function MailboxPage() {
  const [snapshot, setSnapshot] = useState<MailboxSnapshot>(EMPTY_MAILBOX_SNAPSHOT);
  const [sessionProfile, setSessionProfile] = useSessionProfile(snapshot.address);
  const [searchQuery, setSearchQuery] = useState('');
  const [inboxFilter, setInboxFilter] = useState<'all' | 'unread'>('all');
  const [isBusy, setIsBusy] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [pendingMessageId, setPendingMessageId] = useState<string | null>(null);
  const [isVisible, setIsVisible] = useState(() => document.visibilityState === 'visible');
  const [actionStatus, setActionStatus] = useState<MailboxActionStatus>({
    tone: 'idle',
    message: '',
    source: null,
  });
  const [mobileDetailOpen, setMobileDetailOpen] = useState(false);
  const [discardConfirmOpen, setDiscardConfirmOpen] = useState(false);
  const { copied, flash } = useCopiedFlash();
  const snapshotRef = useRef(snapshot);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const mailboxUrl = getExtensionUrl('mailbox.html');
  const settingsUrl = getExtensionUrl('options.html');

  useEffect(() => {
    snapshotRef.current = snapshot;
    document.title =
      snapshot.unreadCount > 0 ? `(${snapshot.unreadCount}) SudoFill Mailbox` : 'SudoFill Mailbox';
  }, [snapshot]);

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

  useEffect(() => {
    if (!snapshot.selectedMessageId) {
      setMobileDetailOpen(false);
    }
  }, [snapshot.selectedMessageId]);

  useEffect(() => {
    if (actionStatus.tone === 'idle') {
      return undefined;
    }

    const timeout = window.setTimeout(() => {
      setActionStatus({ tone: 'idle', message: '', source: null });
    }, 2600);

    return () => {
      window.clearTimeout(timeout);
    };
  }, [actionStatus]);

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
          setActionStatus({ tone: 'error', message: response.snapshot.error, source: 'mailbox' });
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
            message: copiedAddress
              ? 'Mailbox created — address copied.'
              : 'Temporary mailbox created.',
            source: 'mailbox',
          });
        } else if (command.type === 'mailbox:refresh') {
          setActionStatus({ tone: 'success', message: 'Mailbox synced.', source: 'mailbox' });
        } else if (command.type === 'mailbox:delete-message') {
          setMobileDetailOpen(false);
          setActionStatus({ tone: 'success', message: 'Message deleted.', source: 'mailbox' });
        } else if (command.type === 'mailbox:discard') {
          setActionStatus({ tone: 'success', message: 'Mailbox discarded.', source: 'mailbox' });
        }

        if (command.type === 'mailbox:open-message' && response.ok) {
          setMobileDetailOpen(true);
        }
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

  const copyAddress = useCallback(async () => {
    if (!snapshot.address) {
      return;
    }

    try {
      await copyTextToClipboard(snapshot.address);
      flash();
      setActionStatus({ tone: 'success', message: 'Address copied.', source: 'ui' });
    } catch {
      setActionStatus({
        tone: 'error',
        message: 'Could not copy address to clipboard.',
        source: 'ui',
      });
    }
  }, [flash, snapshot.address]);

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
          message: 'Verification code sent to the page.',
          source: 'ui',
        });
      } else {
        setActionStatus({
          tone: 'error',
          message:
            result.reason === 'no-tab'
              ? 'Open the matching page first, then try again.'
              : 'Could not fill a code field on the page.',
          source: 'ui',
        });
      }
    } catch {
      setActionStatus({
        tone: 'error',
        message: 'Could not fill a code field on the page.',
        source: 'ui',
      });
    }
  }

  const filteredMessages = useMemo(() => {
    const normalizedQuery = searchQuery.trim().toLowerCase();

    return snapshot.messages.filter((message) => {
      if (inboxFilter === 'unread' && message.seen) {
        return false;
      }

      if (!normalizedQuery) {
        return true;
      }

      return [message.subject, message.from, message.intro].some((value) =>
        value.toLowerCase().includes(normalizedQuery),
      );
    });
  }, [inboxFilter, searchQuery, snapshot.messages]);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (discardConfirmOpen || event.metaKey || event.ctrlKey || event.altKey) {
        return;
      }

      const target = event.target as HTMLElement | null;
      const isTypingTarget = Boolean(
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable),
      );

      if (event.key === 'Escape') {
        if (searchQuery) {
          event.preventDefault();
          setSearchQuery('');
          searchInputRef.current?.blur();
          return;
        }
        if (mobileDetailOpen) {
          event.preventDefault();
          setMobileDetailOpen(false);
        }
        return;
      }

      if (isTypingTarget) {
        return;
      }

      if (event.key === '/' && snapshot.messages.length > 0) {
        event.preventDefault();
        searchInputRef.current?.focus();
        return;
      }

      if (isBusy) {
        return;
      }

      if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && filteredMessages.length > 0) {
        event.preventDefault();
        const currentIndex = filteredMessages.findIndex(
          (item) => item.id === snapshot.selectedMessageId,
        );
        const delta = event.key === 'ArrowDown' ? 1 : -1;
        const nextIndex =
          currentIndex === -1
            ? delta > 0
              ? 0
              : filteredMessages.length - 1
            : (currentIndex + delta + filteredMessages.length) % filteredMessages.length;
        const targetMessage = filteredMessages[nextIndex];
        if (targetMessage) {
          void runCommand({ type: 'mailbox:open-message', messageId: targetMessage.id });
        }
        return;
      }

      if (!snapshot.address) {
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
  }, [
    copyAddress,
    discardConfirmOpen,
    filteredMessages,
    isBusy,
    mobileDetailOpen,
    runCommand,
    searchQuery,
    snapshot.address,
    snapshot.messages.length,
    snapshot.selectedMessageId,
  ]);

  const bannerError =
    snapshot.error ?? (actionStatus.tone === 'error' ? actionStatus.message : null);

  return (
    <main className='flex h-screen min-h-0 flex-col bg-void font-sans text-ink antialiased'>
      <header className='flex h-14 shrink-0 items-center justify-between gap-4 border-b border-border-dim bg-surface px-5'>
        <div className='flex min-w-0 items-center gap-3'>
          <BrandMark className='h-7 w-7 shrink-0' />
          <div className='min-w-0'>
            <h1 className='truncate text-sm font-semibold tracking-tight text-ink'>SudoFill</h1>
          </div>
        </div>

        <nav
          aria-label='Primary navigation'
          className='flex items-center gap-1 rounded-lg border border-border-dim bg-void p-1'
        >
          <a
            className='inline-flex items-center gap-1.5 rounded-md bg-surface-raised px-3 py-1 text-xs font-semibold text-ink'
            href={mailboxUrl}
          >
            <Mail className='h-3.5 w-3.5 text-accent' />
            Mailbox
          </a>
          <a
            className='inline-flex items-center gap-1.5 rounded-md px-3 py-1 text-xs font-medium text-ink-secondary transition-colors hover:bg-surface hover:text-ink'
            href={settingsUrl}
          >
            <Settings className='h-3.5 w-3.5' />
            Settings
          </a>
        </nav>

        <div className='flex items-center gap-2'>
          <span className='inline-flex items-center gap-1.5 rounded-full border border-border-dim bg-void px-2.5 py-1 text-[11px] font-medium text-ink-secondary'>
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                snapshot.status === 'active'
                  ? 'bg-success'
                  : snapshot.status === 'error'
                    ? 'bg-danger'
                    : 'bg-ink-muted'
              }`}
            />
            {snapshot.status === 'active'
              ? 'Active'
              : snapshot.status === 'creating'
                ? 'Creating'
                : snapshot.status === 'error'
                  ? 'Error'
                  : 'Idle'}
          </span>
          {snapshot.unreadCount > 0 && (
            <span className='inline-flex items-center rounded-full bg-unread-bg px-2.5 py-1 text-[11px] font-semibold text-unread tabular-nums'>
              {snapshot.unreadCount} unread
            </span>
          )}
        </div>
      </header>

      {bannerError && (
        <div
          className='flex shrink-0 items-center justify-between gap-3 border-b border-danger-border bg-danger-bg px-5 py-2 text-xs text-danger'
          role='alert'
        >
          <span>{bannerError}</span>
          {snapshot.diagnostics && (
            <span className='font-mono text-[10px] uppercase tracking-wider text-danger/80'>
              {snapshot.diagnostics.command ?? 'mailbox'}
              {snapshot.diagnostics.phase ? ` · ${snapshot.diagnostics.phase}` : ''}
              {snapshot.diagnostics.errorType ? ` · ${snapshot.diagnostics.errorType}` : ''}
            </span>
          )}
        </div>
      )}

      <div className='grid min-h-0 flex-1 lg:grid-cols-[260px_340px_minmax(0,1fr)]'>
        <aside className='flex flex-col justify-between overflow-y-auto border-b border-border-dim bg-surface/50 p-4 lg:border-r lg:border-b-0'>
          <div className='space-y-4'>
            {snapshot.address ? (
              <>
                <div>
                  <p className='text-[10px] font-semibold uppercase tracking-wider text-ink-muted'>
                    Active address
                  </p>
                  <div className='mt-2 rounded-lg border border-border bg-void p-2.5'>
                    <p className='break-all font-mono text-xs font-medium text-ink'>
                      {snapshot.address}
                    </p>
                  </div>
                </div>

                <div className='grid gap-2'>
                  <button
                    className={`inline-flex h-9 cursor-pointer items-center justify-center gap-2 rounded-lg border text-xs font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
                      copied
                        ? 'border-success-border bg-success-bg text-success'
                        : 'border-border bg-surface-raised text-ink hover:bg-surface-hover'
                    }`}
                    disabled={isBusy}
                    onClick={() => void copyAddress()}
                    type='button'
                  >
                    {copied ? <Check className='h-3.5 w-3.5' /> : <Copy className='h-3.5 w-3.5' />}
                    {copied ? 'Copied address' : 'Copy address'}
                  </button>
                  <button
                    className='inline-flex h-9 cursor-pointer items-center justify-center gap-2 rounded-lg border border-border bg-surface-raised text-xs font-medium text-ink-secondary transition-colors hover:bg-surface-hover hover:text-ink disabled:cursor-not-allowed disabled:opacity-40'
                    disabled={isBusy}
                    onClick={() => void runCommand({ type: 'mailbox:refresh' })}
                    type='button'
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
                    Refresh inbox
                  </button>
                  <button
                    className='inline-flex h-9 cursor-pointer items-center justify-center gap-2 rounded-lg border border-border-dim bg-transparent text-xs font-medium text-ink-muted transition-colors hover:border-danger-border hover:bg-danger-bg hover:text-danger disabled:cursor-not-allowed disabled:opacity-40'
                    disabled={isBusy}
                    onClick={() => setDiscardConfirmOpen(true)}
                    type='button'
                  >
                    <Trash2 className='h-3.5 w-3.5' />
                    Discard mailbox
                  </button>
                </div>

                {sessionProfile && (
                  <PersonaRailCard
                    disabled={isBusy}
                    onRegenerate={() => void handleRegeneratePersona()}
                    profile={sessionProfile}
                  />
                )}
              </>
            ) : (
              <div className='rounded-xl border border-border-dim bg-surface p-4'>
                <p className='text-xs font-semibold text-ink'>New temporary inbox</p>
                <p className='mt-1 text-xs leading-relaxed text-ink-secondary'>
                  Generate a disposable Mail.tm address for this browser session.
                </p>
                <button
                  className='mt-3.5 inline-flex h-9 w-full cursor-pointer items-center justify-center gap-2 rounded-lg bg-accent px-3 text-xs font-semibold text-white transition-colors hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-50'
                  disabled={isBusy || snapshot.status === 'creating'}
                  onClick={() => void runCommand({ type: 'mailbox:create' })}
                  type='button'
                >
                  <Plus className='h-3.5 w-3.5' />
                  {snapshot.status === 'creating' ? 'Creating…' : 'Create temp email'}
                </button>
              </div>
            )}

            <div className='space-y-1.5 border-t border-border-dim pt-3.5 text-xs'>
              <div className='flex items-center justify-between text-ink-muted'>
                <span>Last checked</span>
                <span className='text-ink-secondary tabular-nums'>
                  {snapshot.lastCheckedAt ? formatTimestamp(snapshot.lastCheckedAt) : 'Not yet'}
                </span>
              </div>
              <div className='flex items-center justify-between text-ink-muted'>
                <span>Storage</span>
                <span className='text-ink-secondary'>Session-only</span>
              </div>
              {actionStatus.tone === 'success' && (
                <p className='pt-1 text-xs font-medium text-success'>{actionStatus.message}</p>
              )}
              <p className='pt-2 text-[11px] leading-relaxed text-ink-muted'>
                Trigger autofill from the SudoFill popup or side panel while viewing a signup page.
              </p>
            </div>
          </div>

          <GithubFooter className='mt-4 justify-start' />
        </aside>

        <section
          className={`flex min-h-0 flex-col border-b border-border-dim lg:border-r lg:border-b-0 ${
            mobileDetailOpen ? 'hidden md:flex' : ''
          }`}
        >
          <div className='flex h-11 shrink-0 items-center justify-between border-b border-border-dim px-4'>
            <div className='flex items-center gap-2'>
              <Inbox className='h-3.5 w-3.5 text-accent' />
              <span className='text-xs font-semibold text-ink'>Inbox</span>
              <span className='rounded-full bg-surface-raised px-1.5 py-0.5 text-[10px] font-medium text-ink-secondary tabular-nums'>
                {filteredMessages.length}
              </span>
            </div>
            {snapshot.address && (
              <button
                aria-label='Refresh inbox'
                className='inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-md text-ink-muted transition-colors hover:bg-surface-hover hover:text-ink disabled:cursor-not-allowed disabled:opacity-40'
                disabled={isBusy}
                onClick={() => void runCommand({ type: 'mailbox:refresh' })}
                title='Refresh inbox (r)'
                type='button'
              >
                <RefreshCw className={`h-3.5 w-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
              </button>
            )}
          </div>

          {snapshot.messages.length > 0 && (
            <div className='flex shrink-0 items-center gap-2 border-b border-border-dim bg-surface/40 px-3 py-2'>
              <div className='relative min-w-0 flex-1'>
                <Search className='pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-muted' />
                <input
                  ref={searchInputRef}
                  aria-label='Search messages'
                  className='h-7 w-full rounded-md border border-border bg-void pl-8 pr-7 text-xs text-ink outline-none transition-colors placeholder:text-ink-muted focus:border-accent'
                  onChange={(event) => setSearchQuery(event.target.value)}
                  placeholder='Search messages… (/)'
                  type='text'
                  value={searchQuery}
                />
                {searchQuery && (
                  <button
                    aria-label='Clear search'
                    className='absolute right-1.5 top-1/2 -translate-y-1/2 cursor-pointer rounded p-0.5 text-ink-muted hover:text-ink'
                    onClick={() => setSearchQuery('')}
                    type='button'
                  >
                    <X className='h-3 w-3' />
                  </button>
                )}
              </div>

              <div className='inline-flex shrink-0 rounded-md border border-border-dim bg-void p-0.5 text-[11px] font-medium'>
                <button
                  className={`cursor-pointer rounded px-2 py-0.5 transition-colors ${
                    inboxFilter === 'all'
                      ? 'bg-surface-raised text-ink'
                      : 'text-ink-muted hover:text-ink-secondary'
                  }`}
                  onClick={() => setInboxFilter('all')}
                  type='button'
                >
                  All
                </button>
                <button
                  className={`cursor-pointer rounded px-2 py-0.5 transition-colors ${
                    inboxFilter === 'unread'
                      ? 'bg-surface-raised text-ink'
                      : 'text-ink-muted hover:text-ink-secondary'
                  }`}
                  onClick={() => setInboxFilter('unread')}
                  type='button'
                >
                  Unread
                </button>
              </div>
            </div>
          )}

          <div className='min-h-0 flex-1 overflow-y-auto'>
            {filteredMessages.length > 0 ? (
              <div className='divide-y divide-border-dim'>
                {filteredMessages.map((message) => {
                  const isActive =
                    pendingMessageId === message.id || snapshot.selectedMessageId === message.id;

                  return (
                    <button
                      key={message.id}
                      className={`group flex w-full cursor-pointer items-start gap-2.5 border-l-2 px-4 py-3 text-left transition-colors ${
                        isActive
                          ? 'border-accent bg-surface-raised'
                          : 'border-transparent hover:bg-surface'
                      }`}
                      disabled={isBusy}
                      onClick={() =>
                        void runCommand({ type: 'mailbox:open-message', messageId: message.id })
                      }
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
                        <p className='mt-0.5 truncate text-[11px] text-ink-muted'>{message.from}</p>
                        <p className='mt-1 line-clamp-2 text-xs text-ink-secondary'>
                          {message.intro}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>
            ) : snapshot.messages.length > 0 ? (
              <div className='flex h-full min-h-[220px] flex-col items-center justify-center gap-2 px-6 text-center text-ink-muted'>
                <Search className='h-5 w-5 opacity-40' />
                <p className='text-xs font-medium text-ink-secondary'>No matching messages</p>
                <button
                  className='cursor-pointer text-xs font-medium text-accent hover:underline'
                  onClick={() => {
                    setSearchQuery('');
                    setInboxFilter('all');
                  }}
                  type='button'
                >
                  Reset filters
                </button>
              </div>
            ) : (
              <div className='flex h-full min-h-[260px] flex-col items-center justify-center gap-3 px-6 text-center text-ink-muted'>
                <Mail className='h-6 w-6 opacity-30' />
                <div className='space-y-1'>
                  <p className='text-xs font-medium text-ink-secondary'>No messages yet</p>
                  <p className='max-w-xs text-[11px] leading-relaxed'>
                    Keep this tab open while signing up, then refresh or wait for incoming mail.
                  </p>
                </div>
                {!snapshot.address && (
                  <button
                    className='mt-1 inline-flex h-8 cursor-pointer items-center justify-center gap-1.5 rounded-lg bg-accent px-3.5 text-xs font-semibold text-white transition-colors hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-50'
                    disabled={isBusy || snapshot.status === 'creating'}
                    onClick={() => void runCommand({ type: 'mailbox:create' })}
                    type='button'
                  >
                    <Plus className='h-3.5 w-3.5' />
                    {snapshot.status === 'creating' ? 'Creating…' : 'Create temp email'}
                  </button>
                )}
              </div>
            )}
          </div>
        </section>

        <div
          className={`min-h-0 flex-1 ${mobileDetailOpen ? 'flex flex-col' : 'hidden md:flex md:flex-col'}`}
        >
          <MessageDetail
            disabled={isBusy}
            onBack={() => setMobileDetailOpen(false)}
            onDeleteMessage={(messageId) =>
              void runCommand({ type: 'mailbox:delete-message', messageId })
            }
            onFillCode={handleFillCode}
            onOpenLink={(url) => void runCommand({ type: 'mailbox:open-link', url })}
            pendingMessageId={pendingMessageId}
            snapshot={snapshot}
          />
        </div>
      </div>

      <ConfirmDialog
        cancelLabel='Keep mailbox'
        confirmLabel='Discard'
        confirmTone='danger'
        description='This deletes the mailbox and all messages. They cannot be recovered.'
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
