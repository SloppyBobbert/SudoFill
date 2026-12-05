import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ChangeEventHandler, ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Dices,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  Mail,
  RotateCcw,
  Save,
  Search,
  Settings,
  Trash2,
  X,
} from 'lucide-react';

import '../../src/styles.css';
import { BrandMark } from '../../src/components/brand-mark';
import { ConfirmDialog } from '../../src/components/confirm-dialog';
import { GithubFooter } from '../../src/components/github-footer';
import {
  AUTOFILL_SEX_OPTIONS,
  DEFAULT_AUTOFILL_SETTINGS,
  US_STATE_OPTIONS,
} from '../../src/features/autofill/constants';
import {
  clearStoredAutofillUsageHistory,
  getStoredAutofillUsageHistory,
  setStoredAutofillUsageHistory,
} from '../../src/features/autofill/history';
import { generateAutofillProfile } from '../../src/features/autofill/profile';
import {
  getStoredAutofillSettings,
  isAutofillAgeRangeValid,
  setStoredAutofillSettings,
} from '../../src/features/autofill/settings';
import type {
  AutofillSettings,
  AutofillUsageHistoryEntry,
  GeneratedProfile,
} from '../../src/features/autofill/types';
import {
  copyTextToClipboard,
  getExtensionUrl,
  useCopiedFlash,
} from '../../src/features/email/mailbox-shared';

type SaveState = 'idle' | 'saving' | 'saved' | 'error';

function areSettingsEqual(left: AutofillSettings, right: AutofillSettings) {
  return (
    left.generateAddress === right.generateAddress &&
    left.enablePasswordAutofill === right.enablePasswordAutofill &&
    left.savePasswordToUsageHistory === right.savePasswordToUsageHistory &&
    left.showVerificationAssistPopup === right.showVerificationAssistPopup &&
    left.saveUsageHistory === right.saveUsageHistory &&
    left.saveUsageHistoryDetails.name === right.saveUsageHistoryDetails.name &&
    left.saveUsageHistoryDetails.age === right.saveUsageHistoryDetails.age &&
    left.saveUsageHistoryDetails.address === right.saveUsageHistoryDetails.address &&
    left.state === right.state &&
    left.sex === right.sex &&
    left.ageMin === right.ageMin &&
    left.ageMax === right.ageMax
  );
}

function OptionsApp() {
  const [settings, setSettings] = useState<AutofillSettings>(DEFAULT_AUTOFILL_SETTINGS);
  const [savedSettings, setSavedSettings] = useState<AutofillSettings>(DEFAULT_AUTOFILL_SETTINGS);
  const [saveState, setSaveState] = useState<SaveState>('idle');
  const [hint, setHint] = useState('');
  const [sampleSeed, setSampleSeed] = useState(0);
  const [usageHistory, setUsageHistory] = useState<AutofillUsageHistoryEntry[]>([]);
  const [historySearchQuery, setHistorySearchQuery] = useState('');
  const [usageHistoryState, setUsageHistoryState] = useState<'idle' | 'loading' | 'error'>('idle');
  const [passwordAutofillConfirmOpen, setPasswordAutofillConfirmOpen] = useState(false);
  const [passwordHistoryConfirmOpen, setPasswordHistoryConfirmOpen] = useState(false);
  const [clearHistoryConfirmOpen, setClearHistoryConfirmOpen] = useState(false);
  const statusTimeoutRef = useRef<number | null>(null);
  const mailboxUrl = getExtensionUrl('mailbox.html');
  const settingsUrl = getExtensionUrl('options.html');

  const clearStatusTimeout = useCallback(() => {
    if (statusTimeoutRef.current !== null) {
      window.clearTimeout(statusTimeoutRef.current);
      statusTimeoutRef.current = null;
    }
  }, []);

  const scheduleIdleStatus = useCallback(
    (delayMs: number) => {
      clearStatusTimeout();
      statusTimeoutRef.current = window.setTimeout(() => {
        setSaveState('idle');
        setHint('');
        statusTimeoutRef.current = null;
      }, delayMs);
    },
    [clearStatusTimeout],
  );

  useEffect(() => {
    let mounted = true;

    void getStoredAutofillSettings()
      .then((loaded) => {
        if (mounted) {
          setSettings(loaded);
          setSavedSettings(loaded);
          setHint('');
        }
      })
      .catch((error) => {
        if (mounted) {
          setSaveState('error');
          setHint(
            `Error reading settings: ${error instanceof Error ? error.message : 'Unknown error'}`,
          );
        }
      });

    return () => {
      mounted = false;
      clearStatusTimeout();
    };
  }, [clearStatusTimeout]);

  useEffect(() => {
    let mounted = true;

    if (!settings.saveUsageHistory) {
      setUsageHistory([]);
      setUsageHistoryState('idle');
      return () => {
        mounted = false;
      };
    }

    setUsageHistoryState('loading');

    void getStoredAutofillUsageHistory()
      .then((entries) => {
        if (mounted) {
          setUsageHistory(entries);
          setUsageHistoryState('idle');
        }
      })
      .catch(() => {
        if (mounted) {
          setUsageHistory([]);
          setUsageHistoryState('error');
        }
      });

    return () => {
      mounted = false;
    };
  }, [settings.saveUsageHistory]);

  const canSave = useMemo(() => isAutofillAgeRangeValid(settings), [settings]);
  const isDirty = useMemo(
    () => !areSettingsEqual(settings, savedSettings),
    [settings, savedSettings],
  );
  const ageHasError = !canSave && Boolean(settings.ageMin || settings.ageMax);

  const sampleProfile = useMemo<GeneratedProfile | null>(() => {
    if (!canSave) {
      return null;
    }

    void sampleSeed;
    return generateAutofillProfile(settings, { email: 'preview@mail.tm' });
  }, [canSave, sampleSeed, settings]);

  const filteredUsageHistory = useMemo(() => {
    const query = historySearchQuery.trim().toLowerCase();
    if (!query) {
      return usageHistory;
    }

    return usageHistory.filter((entry) =>
      [
        entry.siteHostname,
        entry.siteUrl,
        entry.email,
        entry.username,
        entry.firstName,
        entry.lastName,
        entry.fullName,
        entry.city,
        entry.state,
      ].some((field) => field.toLowerCase().includes(query)),
    );
  }, [historySearchQuery, usageHistory]);

  const persistSettings = useCallback(
    async (next: AutofillSettings, successHint: string, errorHint: string, idleDelay: number) => {
      if (saveState === 'saving') {
        return;
      }

      clearStatusTimeout();
      setSaveState('saving');
      setHint('');

      try {
        await setStoredAutofillSettings(next);
        setSavedSettings(next);
        setSaveState('saved');
        setHint(successHint);
        scheduleIdleStatus(idleDelay);
      } catch {
        setSaveState('error');
        setHint(errorHint);
      }
    },
    [clearStatusTimeout, saveState, scheduleIdleStatus],
  );

  const saveSettings = useCallback(async () => {
    if (!canSave) {
      setSaveState('error');
      setHint('Check the age range before saving.');
      return;
    }

    await persistSettings(settings, 'Saved to browser storage.', 'Could not save settings.', 2000);
  }, [canSave, persistSettings, settings]);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') {
        event.preventDefault();
        if (isDirty && canSave && saveState !== 'saving') {
          void saveSettings();
        }
      }
    }

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [canSave, isDirty, saveSettings, saveState]);

  async function resetSettings() {
    const previousSettings = settings;

    setSettings(DEFAULT_AUTOFILL_SETTINGS);
    setPasswordAutofillConfirmOpen(false);
    setPasswordHistoryConfirmOpen(false);
    clearStatusTimeout();
    setSaveState('saving');
    setHint('');

    try {
      await setStoredAutofillSettings(DEFAULT_AUTOFILL_SETTINGS);
      setSavedSettings(DEFAULT_AUTOFILL_SETTINGS);
      setSaveState('saved');
      setHint('Reset to defaults.');
      scheduleIdleStatus(1600);
    } catch {
      setSettings(previousSettings);
      setSaveState('error');
      setHint('Could not reset settings.');
    }
  }

  async function clearUsageHistory() {
    clearStatusTimeout();
    setSaveState('saving');
    setHint('');

    try {
      await clearStoredAutofillUsageHistory();
      setUsageHistory([]);
      setSaveState('saved');
      setHint('Usage history cleared.');
      scheduleIdleStatus(1600);
    } catch {
      setSaveState('error');
      setHint('Could not clear usage history.');
    }
  }

  async function deleteUsageHistoryEntry(id: string) {
    clearStatusTimeout();
    setHint('');

    const previousEntries = usageHistory;
    const nextEntries = usageHistory.filter((entry) => entry.id !== id);

    setUsageHistory(nextEntries);
    setSaveState('saving');

    try {
      await setStoredAutofillUsageHistory(nextEntries);
      setSaveState('saved');
      setHint('History entry deleted.');
      scheduleIdleStatus(1400);
    } catch {
      setUsageHistory(previousEntries);
      setSaveState('error');
      setHint('Could not delete that history entry.');
    }
  }

  function exportUsageHistoryJson() {
    if (usageHistory.length === 0) {
      return;
    }

    const blob = new Blob([JSON.stringify(usageHistory, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `sudofill-history-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  function handlePasswordAutofillToggle(next: boolean) {
    if (next && !settings.enablePasswordAutofill) {
      setPasswordAutofillConfirmOpen(true);
      return;
    }

    setSettings((current) => ({
      ...current,
      enablePasswordAutofill: next,
      savePasswordToUsageHistory: next ? current.savePasswordToUsageHistory : false,
    }));
  }

  function confirmPasswordAutofill() {
    setPasswordAutofillConfirmOpen(false);
    setSettings((current) => ({ ...current, enablePasswordAutofill: true }));
  }

  function handlePasswordHistoryToggle(next: boolean) {
    if (next && !settings.savePasswordToUsageHistory) {
      setPasswordHistoryConfirmOpen(true);
      return;
    }

    setSettings((current) => ({ ...current, savePasswordToUsageHistory: next }));
  }

  function confirmPasswordHistorySave() {
    setPasswordHistoryConfirmOpen(false);
    setSettings((current) => ({ ...current, savePasswordToUsageHistory: true }));
  }

  return (
    <main className='min-h-screen bg-void font-sans text-ink antialiased'>
      <header className='sticky top-0 z-20 flex h-14 items-center justify-between gap-4 border-b border-border-dim bg-surface/95 px-5 backdrop-blur-xs'>
        <div className='flex min-w-0 items-center gap-3'>
          <BrandMark className='h-7 w-7 shrink-0' />
          <span className='truncate text-sm font-semibold tracking-tight text-ink'>SudoFill</span>
        </div>

        <nav
          aria-label='Primary navigation'
          className='flex items-center gap-1 rounded-lg border border-border-dim bg-void p-1'
        >
          <a
            className='inline-flex items-center gap-1.5 rounded-md px-3 py-1 text-xs font-medium text-ink-secondary transition-colors hover:bg-surface hover:text-ink'
            href={mailboxUrl}
          >
            <Mail className='h-3.5 w-3.5' />
            Mailbox
          </a>
          <a
            className='inline-flex items-center gap-1.5 rounded-md bg-surface-raised px-3 py-1 text-xs font-semibold text-ink'
            href={settingsUrl}
          >
            <Settings className='h-3.5 w-3.5 text-accent' />
            Settings
          </a>
        </nav>

        <div className='hidden text-xs text-ink-muted sm:block'>Extension preferences</div>
      </header>

      <div className='mx-auto flex w-full max-w-4xl flex-col gap-5 px-4 py-6 sm:px-6 sm:py-8'>
        <div>
          <h1 className='text-xl font-semibold tracking-tight text-ink'>Autofill &amp; Security</h1>
          <p className='mt-1 text-sm text-ink-secondary'>
            Tune the identity details generated when filling signup forms and manage local history.
          </p>
        </div>

        <section className='overflow-hidden rounded-xl border border-border bg-surface'>
          <div className='border-b border-border-dim px-5 py-3.5'>
            <h2 className='text-xs font-semibold uppercase tracking-wider text-ink-muted'>
              Identity profile
            </h2>
          </div>

          <div className='divide-y divide-border-dim'>
            <SettingRow
              description='Generate street, city, state, and postal details for mailing address fields.'
              title='Generated address'
            >
              <ToggleField
                ariaLabel='Generated address'
                checked={settings.generateAddress}
                onChange={(checked) =>
                  setSettings((current) => ({ ...current, generateAddress: checked }))
                }
              />
            </SettingRow>

            <SettingRow
              description='Prefer a specific US state when a form asks for location details.'
              title='Preferred state'
            >
              <SelectField
                ariaLabel='State'
                onChange={(event) =>
                  setSettings((current) => ({ ...current, state: event.target.value }))
                }
                value={settings.state}
              >
                {US_STATE_OPTIONS.map((option) => (
                  <option key={option.name} value={option.code}>
                    {option.name}
                  </option>
                ))}
              </SelectField>
            </SettingRow>

            <SettingRow
              description='Leave blank for a broad range, or constrain min/max age (18–99).'
              title='Age range'
            >
              <div className='grid grid-cols-2 gap-2.5'>
                <AgeField
                  fallbackValue={18}
                  invalid={ageHasError}
                  label='Min'
                  max={99}
                  min={18}
                  onChange={(next) => setSettings((current) => ({ ...current, ageMin: next }))}
                  placeholder='18'
                  value={settings.ageMin}
                />
                <AgeField
                  fallbackValue={99}
                  invalid={ageHasError}
                  label='Max'
                  max={99}
                  min={18}
                  onChange={(next) => setSettings((current) => ({ ...current, ageMax: next }))}
                  placeholder='99'
                  value={settings.ageMax}
                />
              </div>
            </SettingRow>

            <SettingRow
              description='Bias generated names and profile values when a site asks for sex.'
              title='Profile sex'
            >
              <SelectField
                ariaLabel='Sex'
                onChange={(event) =>
                  setSettings((current) => ({
                    ...current,
                    sex: event.target.value as AutofillSettings['sex'],
                  }))
                }
                value={settings.sex}
              >
                {AUTOFILL_SEX_OPTIONS.map((option) => (
                  <option key={option.label} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </SelectField>
            </SettingRow>

            {sampleProfile && (
              <div className='bg-void/50 px-5 py-4'>
                <div className='flex flex-wrap items-center justify-between gap-2'>
                  <p className='text-[11px] font-semibold uppercase tracking-wider text-ink-muted'>
                    Live sample preview
                  </p>
                  <button
                    className='inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-border bg-surface-raised px-2.5 py-1 text-[11px] font-medium text-ink-secondary transition-colors hover:bg-surface-hover hover:text-ink'
                    onClick={() => setSampleSeed((value) => value + 1)}
                    type='button'
                  >
                    <Dices className='h-3 w-3' />
                    Roll sample
                  </button>
                </div>

                <div className='mt-2.5 grid gap-2 text-xs sm:grid-cols-2'>
                  <div className='rounded-lg border border-border-dim bg-surface px-3 py-2'>
                    <span className='text-[10px] font-medium uppercase tracking-wider text-ink-muted'>
                      Identity
                    </span>
                    <p className='mt-0.5 font-medium text-ink'>{sampleProfile.fullName}</p>
                    <p className='mt-0.5 font-mono text-[11px] text-ink-secondary tabular-nums'>
                      {sampleProfile.birthDateIso} · Age {sampleProfile.ageAtFill} ·{' '}
                      {sampleProfile.sex}
                    </p>
                  </div>
                  <div className='rounded-lg border border-border-dim bg-surface px-3 py-2'>
                    <span className='text-[10px] font-medium uppercase tracking-wider text-ink-muted'>
                      Address &amp; password
                    </span>
                    <p className='mt-0.5 text-ink-secondary'>
                      {settings.generateAddress
                        ? `${sampleProfile.addressLine1}, ${sampleProfile.city}, ${sampleProfile.state} ${sampleProfile.postalCode}`
                        : 'Address generation disabled'}
                    </p>
                    {settings.enablePasswordAutofill && (
                      <p className='mt-0.5 truncate font-mono text-[11px] text-ink-muted'>
                        Password: {sampleProfile.password}
                      </p>
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>
        </section>

        <section className='overflow-hidden rounded-xl border border-border bg-surface'>
          <div className='border-b border-border-dim px-5 py-3.5'>
            <h2 className='text-xs font-semibold uppercase tracking-wider text-ink-muted'>
              Verification &amp; passwords
            </h2>
          </div>

          <div className='divide-y divide-border-dim'>
            <SettingRow
              description='Display an unobtrusive toast on matching pages when verification links or codes arrive.'
              title='Verification assist popup'
            >
              <ToggleField
                ariaLabel='Verification popup'
                checked={settings.showVerificationAssistPopup}
                onChange={(checked) =>
                  setSettings((current) => ({ ...current, showVerificationAssistPopup: checked }))
                }
              />
            </SettingRow>

            <SettingRow
              description='Fill password fields with a random password on signup forms.'
              title='Password autofill'
            >
              <div className='space-y-2.5'>
                <div className='flex items-center justify-end'>
                  <ToggleField
                    ariaLabel='Password autofill'
                    checked={settings.enablePasswordAutofill}
                    onChange={handlePasswordAutofillToggle}
                  />
                </div>
                <p className='rounded-lg border border-warning-border bg-warning-bg px-3 py-2 text-xs leading-relaxed text-warning'>
                  Generated passwords stay local and are not encrypted.
                </p>
              </div>
            </SettingRow>
          </div>
        </section>

        <section className='overflow-hidden rounded-xl border border-border bg-surface'>
          <div className='flex flex-wrap items-center justify-between gap-3 border-b border-border-dim px-5 py-3.5'>
            <div>
              <h2 className='text-xs font-semibold uppercase tracking-wider text-ink-muted'>
                Usage history
              </h2>
              <p className='mt-0.5 text-xs text-ink-secondary'>
                Optional local log of generated signup profiles on this device (unencrypted).
              </p>
            </div>
            <ToggleField
              ariaLabel='Save usage history'
              checked={settings.saveUsageHistory}
              onChange={(checked) =>
                setSettings((current) => ({ ...current, saveUsageHistory: checked }))
              }
            />
          </div>

          {settings.saveUsageHistory ? (
            <div className='divide-y divide-border-dim'>
              <div className='space-y-3 bg-surface-raised/40 px-5 py-4'>
                <p className='text-[11px] font-medium uppercase tracking-wider text-ink-muted'>
                  Fields stored per entry
                </p>

                <div className='grid gap-2 sm:grid-cols-2'>
                  <DetailToggleRow
                    checked={settings.saveUsageHistoryDetails.name}
                    description='Store first and last name.'
                    title='Name details'
                    onChange={(checked) =>
                      setSettings((current) => ({
                        ...current,
                        saveUsageHistoryDetails: {
                          ...current.saveUsageHistoryDetails,
                          name: checked,
                        },
                      }))
                    }
                  />
                  <DetailToggleRow
                    checked={settings.saveUsageHistoryDetails.age}
                    description='Store generated age.'
                    title='Age details'
                    onChange={(checked) =>
                      setSettings((current) => ({
                        ...current,
                        saveUsageHistoryDetails: {
                          ...current.saveUsageHistoryDetails,
                          age: checked,
                        },
                      }))
                    }
                  />
                  <DetailToggleRow
                    checked={settings.saveUsageHistoryDetails.address}
                    description='Store street, city, state, postal.'
                    title='Address details'
                    onChange={(checked) =>
                      setSettings((current) => ({
                        ...current,
                        saveUsageHistoryDetails: {
                          ...current.saveUsageHistoryDetails,
                          address: checked,
                        },
                      }))
                    }
                  />
                  <DetailToggleRow
                    checked={settings.savePasswordToUsageHistory}
                    description={
                      settings.enablePasswordAutofill
                        ? 'Store passwords unencrypted locally.'
                        : 'Enable password autofill first.'
                    }
                    disabled={!settings.enablePasswordAutofill}
                    title='Password history'
                    onChange={handlePasswordHistoryToggle}
                  />
                </div>
              </div>

              <div className='px-5 py-4'>
                <div className='mb-3 flex flex-wrap items-center justify-between gap-2.5'>
                  <span className='text-xs font-medium text-ink-secondary tabular-nums'>
                    {filteredUsageHistory.length}
                    {historySearchQuery ? ` of ${usageHistory.length}` : ''} saved{' '}
                    {usageHistory.length === 1 ? 'entry' : 'entries'}
                  </span>
                  <div className='flex flex-wrap items-center gap-2'>
                    {usageHistory.length > 0 && (
                      <div className='relative'>
                        <Search className='pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-muted' />
                        <input
                          aria-label='Filter usage history'
                          className='h-8 w-52 rounded-lg border border-border bg-void pl-8 pr-7 text-xs text-ink outline-none transition-colors placeholder:text-ink-muted focus:border-accent'
                          onChange={(event) => setHistorySearchQuery(event.target.value)}
                          placeholder='Filter by site, email, name…'
                          type='text'
                          value={historySearchQuery}
                        />
                        {historySearchQuery && (
                          <button
                            aria-label='Clear history filter'
                            className='absolute right-2 top-1/2 -translate-y-1/2 cursor-pointer text-ink-muted hover:text-ink'
                            onClick={() => setHistorySearchQuery('')}
                            type='button'
                          >
                            <X className='h-3 w-3' />
                          </button>
                        )}
                      </div>
                    )}
                    <button
                      className='inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-border bg-surface-raised px-2.5 text-xs font-medium text-ink-secondary transition-colors hover:bg-surface-hover hover:text-ink disabled:cursor-not-allowed disabled:opacity-40'
                      disabled={usageHistory.length === 0}
                      onClick={exportUsageHistoryJson}
                      type='button'
                    >
                      <Download className='h-3.5 w-3.5' />
                      Export JSON
                    </button>
                    <button
                      className='inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-border bg-surface-raised px-2.5 text-xs font-medium text-ink-secondary transition-colors hover:border-danger-border hover:bg-danger-bg hover:text-danger disabled:cursor-not-allowed disabled:opacity-40'
                      disabled={usageHistory.length === 0 || saveState === 'saving'}
                      onClick={() => setClearHistoryConfirmOpen(true)}
                      type='button'
                    >
                      <Trash2 className='h-3.5 w-3.5' />
                      Clear all
                    </button>
                  </div>
                </div>

                {usageHistoryState === 'loading' ? (
                  <div className='rounded-lg border border-dashed border-border-dim bg-void/50 px-4 py-8 text-center text-xs text-ink-muted'>
                    Loading history…
                  </div>
                ) : usageHistoryState === 'error' ? (
                  <div className='rounded-lg border border-danger-border bg-danger-bg px-4 py-8 text-center text-xs text-danger'>
                    Could not load usage history.
                  </div>
                ) : usageHistory.length === 0 ? (
                  <div className='rounded-lg border border-dashed border-border-dim bg-void/50 px-4 py-8 text-center text-xs text-ink-muted'>
                    No saved history entries yet.
                  </div>
                ) : filteredUsageHistory.length === 0 ? (
                  <div className='rounded-lg border border-dashed border-border-dim bg-void/50 px-4 py-8 text-center text-xs text-ink-muted'>
                    No history entries match &ldquo;{historySearchQuery}&rdquo;.
                  </div>
                ) : (
                  <div className='divide-y divide-border-dim overflow-hidden rounded-lg border border-border-dim bg-void/60'>
                    {filteredUsageHistory.map((entry) => (
                      <HistoryEntryRow
                        key={entry.id}
                        disabled={saveState === 'saving'}
                        entry={entry}
                        onDelete={() => void deleteUsageHistoryEntry(entry.id)}
                      />
                    ))}
                  </div>
                )}
              </div>
            </div>
          ) : null}
        </section>

        <div className='sticky bottom-3 z-10 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-surface/95 px-4 py-3 shadow-[0_12px_32px_rgba(0,0,0,0.45)] backdrop-blur-xs'>
          <div className='min-w-0 text-xs'>
            {!canSave ? (
              <span className='font-medium text-danger'>Fix the age range (18–99) to save.</span>
            ) : saveState === 'error' ? (
              <span className='font-medium text-danger'>{hint || 'Could not save settings.'}</span>
            ) : saveState === 'saved' && hint ? (
              <span className='font-medium text-success'>{hint}</span>
            ) : isDirty ? (
              <span className='font-medium text-warning'>Unsaved changes (Ctrl/Cmd+S)</span>
            ) : (
              <span className='text-ink-muted'>All changes saved</span>
            )}
          </div>

          <div className='flex items-center gap-2'>
            <button
              className='inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-border bg-surface-raised px-3 text-xs font-medium text-ink-secondary transition-colors hover:bg-surface-hover hover:text-ink disabled:cursor-not-allowed disabled:opacity-40'
              disabled={saveState === 'saving'}
              onClick={() => void resetSettings()}
              type='button'
            >
              <RotateCcw className='h-3.5 w-3.5' />
              Reset defaults
            </button>
            <button
              className='inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg bg-accent px-3.5 text-xs font-semibold text-white transition-colors hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-40'
              disabled={saveState === 'saving' || !canSave || !isDirty}
              onClick={() => void saveSettings()}
              type='button'
            >
              <Save className='h-3.5 w-3.5' />
              {saveState === 'saving' ? 'Saving…' : 'Save changes'}
            </button>
          </div>
        </div>

        <GithubFooter className='pb-2' />
      </div>

      <ConfirmDialog
        cancelLabel='Keep history'
        confirmLabel='Clear history'
        confirmTone='danger'
        description='This permanently deletes every saved autofill history entry from local browser storage on this device.'
        onCancel={() => setClearHistoryConfirmOpen(false)}
        onConfirm={() => {
          setClearHistoryConfirmOpen(false);
          void clearUsageHistory();
        }}
        open={clearHistoryConfirmOpen}
        title='Clear saved autofill history?'
      />

      <ConfirmDialog
        cancelLabel='Keep off'
        confirmLabel='Turn on'
        confirmTone='primary'
        description='SudoFill will generate passwords for supported signup forms. They stay local and are not encrypted.'
        onCancel={() => setPasswordAutofillConfirmOpen(false)}
        onConfirm={confirmPasswordAutofill}
        open={passwordAutofillConfirmOpen}
        title='Turn on password autofill?'
      />

      <ConfirmDialog
        cancelLabel='Do not save'
        confirmLabel='Save passwords'
        confirmTone='danger'
        description='Saved passwords stay in browser storage on this device. They are not encrypted and should be treated as unsafe.'
        onCancel={() => setPasswordHistoryConfirmOpen(false)}
        onConfirm={confirmPasswordHistorySave}
        open={passwordHistoryConfirmOpen}
        title='Save passwords in history?'
      />
    </main>
  );
}

function HistoryEntryRow({
  entry,
  disabled,
  onDelete,
}: {
  entry: AutofillUsageHistoryEntry;
  disabled: boolean;
  onDelete: () => void;
}) {
  const [showPassword, setShowPassword] = useState(false);
  const { copied: emailCopied, flash: flashEmail } = useCopiedFlash();
  const { copied: passwordCopied, flash: flashPassword } = useCopiedFlash();

  const address = formatHistoryAddress(entry);
  const fullName = [entry.firstName, entry.lastName].filter(Boolean).join(' ') || entry.fullName;

  async function handleCopyEmail() {
    try {
      await copyTextToClipboard(entry.email);
      flashEmail();
    } catch {
      // ignore clipboard errors
    }
  }

  async function handleCopyPassword() {
    if (!entry.password) return;
    try {
      await copyTextToClipboard(entry.password);
      flashPassword();
    } catch {
      // ignore clipboard errors
    }
  }

  return (
    <div className='flex flex-col gap-2.5 p-3.5 sm:flex-row sm:items-start sm:justify-between'>
      <div className='min-w-0 flex-1 space-y-2'>
        <div className='flex flex-wrap items-center gap-x-2.5 gap-y-1'>
          <a
            className='inline-flex items-center gap-1 text-xs font-semibold text-ink transition-colors hover:text-accent'
            href={entry.siteUrl}
            rel='noreferrer noopener'
            target='_blank'
          >
            {entry.siteHostname}
            <ExternalLink className='h-3 w-3 text-ink-muted' />
          </a>
          <span className='text-[11px] text-ink-muted tabular-nums'>
            {formatHistoryTimestamp(entry.createdAt)}
          </span>
        </div>

        <div className='flex flex-wrap items-center gap-1.5'>
          <button
            className={`inline-flex max-w-full cursor-pointer items-center gap-1.5 rounded-md border px-2 py-1 font-mono text-xs transition-colors ${
              emailCopied
                ? 'border-success-border bg-success-bg text-success'
                : 'border-border bg-surface text-ink-secondary hover:bg-surface-hover hover:text-ink'
            }`}
            onClick={() => void handleCopyEmail()}
            title='Copy email'
            type='button'
          >
            <span className='truncate'>{entry.email}</span>
            {emailCopied ? (
              <Check className='h-3 w-3 shrink-0' />
            ) : (
              <Copy className='h-3 w-3 shrink-0' />
            )}
          </button>

          {entry.username && entry.username !== entry.email && (
            <span className='rounded-md border border-border-dim bg-surface px-2 py-1 text-xs text-ink-secondary'>
              @{entry.username}
            </span>
          )}

          {fullName && (
            <span className='rounded-md border border-border-dim bg-surface px-2 py-1 text-xs text-ink-secondary'>
              {fullName}
            </span>
          )}

          {entry.age > 0 && (
            <span className='rounded-md border border-border-dim bg-surface px-2 py-1 text-xs text-ink-secondary tabular-nums'>
              Age {entry.age}
            </span>
          )}
        </div>

        {address && (
          <p className='text-[11px] leading-relaxed text-ink-muted'>
            {address.replace(/\n/g, ', ')}
          </p>
        )}

        {entry.password && (
          <div className='flex flex-wrap items-center gap-1.5'>
            <span className='inline-flex items-center rounded-md border border-border-dim bg-surface px-2 py-1 font-mono text-xs text-ink-secondary'>
              {showPassword ? entry.password : '••••••••••••'}
            </span>
            <button
              aria-label={showPassword ? 'Hide password' : 'Show password'}
              className='inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-md border border-border-dim bg-surface text-ink-muted transition-colors hover:text-ink'
              onClick={() => setShowPassword((value) => !value)}
              type='button'
            >
              {showPassword ? <EyeOff className='h-3 w-3' /> : <Eye className='h-3 w-3' />}
            </button>
            <button
              aria-label='Copy password'
              className={`inline-flex h-6 cursor-pointer items-center gap-1 rounded-md border px-2 text-[11px] font-medium transition-colors ${
                passwordCopied
                  ? 'border-success-border bg-success-bg text-success'
                  : 'border-border-dim bg-surface text-ink-secondary hover:text-ink'
              }`}
              onClick={() => void handleCopyPassword()}
              type='button'
            >
              {passwordCopied ? <Check className='h-3 w-3' /> : <Copy className='h-3 w-3' />}
              {passwordCopied ? 'Copied' : 'Copy'}
            </button>
          </div>
        )}
      </div>

      <button
        aria-label={`Delete entry for ${entry.siteHostname}`}
        className='inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center self-end rounded-md border border-border-dim bg-surface text-ink-muted transition-colors hover:border-danger-border hover:bg-danger-bg hover:text-danger disabled:cursor-not-allowed disabled:opacity-40 sm:self-start'
        disabled={disabled}
        onClick={onDelete}
        title='Delete entry'
        type='button'
      >
        <Trash2 className='h-3.5 w-3.5' />
      </button>
    </div>
  );
}

function SettingRow({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <div className='grid gap-3 px-5 py-4 md:grid-cols-[1fr_240px] md:items-start md:gap-6'>
      <div className='space-y-0.5'>
        <h3 className='text-sm font-medium text-ink'>{title}</h3>
        <p className='max-w-md text-xs leading-relaxed text-ink-secondary'>{description}</p>
      </div>
      <div className='flex flex-col items-start md:items-end [&>*]:w-full'>{children}</div>
    </div>
  );
}

function SelectField({
  ariaLabel,
  value,
  onChange,
  children,
}: {
  ariaLabel: string;
  value: string;
  onChange: ChangeEventHandler<HTMLSelectElement>;
  children: ReactNode;
}) {
  return (
    <div className='relative w-full'>
      <select
        aria-label={ariaLabel}
        className='h-9 w-full cursor-pointer appearance-none rounded-lg border border-border bg-void px-3 pr-9 text-xs font-medium text-ink outline-none transition-colors focus:border-accent focus:ring-2 focus:ring-accent/20'
        onChange={onChange}
        value={value}
      >
        {children}
      </select>
      <ChevronDown className='pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-muted' />
    </div>
  );
}

function AgeField({
  label,
  invalid,
  value,
  placeholder,
  fallbackValue,
  min,
  max,
  onChange,
}: {
  label: string;
  invalid?: boolean;
  value: string;
  placeholder: string;
  fallbackValue: number;
  min: number;
  max: number;
  onChange: (next: string) => void;
}) {
  const current = value === '' ? NaN : Number(value);

  function stepAge(delta: 1 | -1) {
    if (!Number.isFinite(current)) {
      onChange(String(fallbackValue));
      return;
    }

    onChange(String(Math.min(max, Math.max(min, current + delta))));
  }

  return (
    <label className='block'>
      <span className='mb-1 block text-[10px] font-medium uppercase tracking-wider text-ink-muted'>
        {label}
      </span>
      <div
        className={`flex h-9 items-center gap-1 rounded-lg border bg-void pl-2.5 pr-1 transition-colors ${
          invalid
            ? 'border-danger-border focus-within:ring-2 focus-within:ring-danger/20'
            : 'border-border focus-within:border-accent focus-within:ring-2 focus-within:ring-accent/20'
        }`}
      >
        <input
          className='min-w-0 flex-1 bg-transparent text-xs font-medium text-ink outline-none placeholder:text-ink-muted tabular-nums'
          inputMode='numeric'
          onChange={(event) => onChange(event.target.value.replace(/\D/g, ''))}
          pattern='[0-9]*'
          placeholder={placeholder}
          type='text'
          value={value}
        />
        <div className='flex flex-col overflow-hidden rounded border border-border-dim bg-surface'>
          <button
            aria-label={`Increase ${label.toLowerCase()}`}
            className='grid h-3.5 w-5 cursor-pointer place-items-center text-ink-muted transition-colors hover:bg-surface-hover hover:text-ink disabled:cursor-not-allowed disabled:opacity-35'
            disabled={Number.isFinite(current) ? current >= max : false}
            onClick={() => stepAge(1)}
            type='button'
          >
            <ChevronUp className='h-2.5 w-2.5' />
          </button>
          <button
            aria-label={`Decrease ${label.toLowerCase()}`}
            className='grid h-3.5 w-5 cursor-pointer place-items-center border-t border-border-dim text-ink-muted transition-colors hover:bg-surface-hover hover:text-ink disabled:cursor-not-allowed disabled:opacity-35'
            disabled={Number.isFinite(current) ? current <= min : false}
            onClick={() => stepAge(-1)}
            type='button'
          >
            <ChevronDown className='h-2.5 w-2.5' />
          </button>
        </div>
      </div>
    </label>
  );
}

function ToggleField({
  ariaLabel = 'Toggle setting',
  checked,
  disabled = false,
  onChange,
}: {
  ariaLabel?: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <div className='flex justify-end'>
      <button
        aria-checked={checked}
        aria-label={ariaLabel}
        className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full border transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
          checked ? 'border-accent bg-accent' : 'border-border bg-surface-raised'
        } ${disabled ? 'cursor-not-allowed opacity-45' : ''}`}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        role='switch'
        type='button'
      >
        <span
          className={`inline-block h-3.5 w-3.5 rounded-full bg-white shadow-xs transition-transform ${
            checked ? 'translate-x-4' : 'translate-x-0.5'
          }`}
        />
      </button>
    </div>
  );
}

function DetailToggleRow({
  title,
  description,
  checked,
  disabled = false,
  onChange,
}: {
  title: string;
  description: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <div className='flex items-center justify-between gap-3 rounded-lg border border-border-dim bg-surface px-3 py-2.5'>
      <div className='min-w-0'>
        <p className='text-xs font-medium text-ink'>{title}</p>
        <p className='mt-0.5 text-[11px] leading-snug text-ink-muted'>{description}</p>
      </div>
      <ToggleField ariaLabel={title} checked={checked} disabled={disabled} onChange={onChange} />
    </div>
  );
}

function formatHistoryAddress(entry: AutofillUsageHistoryEntry) {
  const cityState = [entry.city, entry.state].filter(Boolean).join(', ');
  const cityStatePostal = [cityState, entry.postalCode].filter(Boolean).join(' ');

  return [entry.addressLine1, entry.addressLine2, cityStatePostal].filter(Boolean).join('\n');
}

function formatHistoryTimestamp(timestamp: string) {
  const date = new Date(timestamp);

  if (Number.isNaN(date.getTime())) {
    return '—';
  }

  return new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date);
}

createRoot(document.getElementById('root')!).render(<OptionsApp />);
