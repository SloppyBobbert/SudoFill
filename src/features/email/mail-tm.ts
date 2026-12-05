import { errAsync, okAsync, ResultAsync } from 'neverthrow';

import { toUnexpectedMailboxError, type MailboxError } from './errors';
import { extractMailboxLinks } from './link-extractor';
import { extractMailboxVerificationDetails } from './verification-extractor';
import type { ActiveMailboxSession, MailboxMessageDetail, MailboxMessageSummary } from './types';

const MAIL_TM_API_BASE_URL = 'https://api.mail.tm';
const MAIL_TM_REQUEST_TIMEOUT_MS = 15_000;

const LOWER_ALPHANUMERIC_ALPHABET = 'abcdefghijklmnopqrstuvwxyz0123456789';
const ALPHANUMERIC_ALPHABET = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';

function getRandomIndex(maxExclusive: number): number {
  if (maxExclusive <= 1) {
    return 0;
  }

  const cryptoApi = globalThis.crypto;
  if (typeof cryptoApi?.getRandomValues === 'function') {
    const limit = Math.floor(0x1_0000_0000 / maxExclusive) * maxExclusive;
    const buffer = new Uint32Array(1);

    for (;;) {
      cryptoApi.getRandomValues(buffer);
      const value = buffer[0] ?? 0;
      if (value < limit) {
        return value % maxExclusive;
      }
    }
  }

  return Math.floor(Math.random() * maxExclusive);
}

function createRandomString(alphabet: string, length: number): string {
  let result = '';

  for (let index = 0; index < length; index += 1) {
    result += alphabet[getRandomIndex(alphabet.length)] ?? alphabet[0]!;
  }

  return result;
}
interface MailTmCollection<T> {
  'hydra:member': T[];
}

interface MailTmDomain {
  domain: string;
  isActive: boolean;
  isPrivate: boolean;
}

interface MailTmAccount {
  id: string;
  address: string;
}

interface MailTmToken {
  token: string;
}

interface MailTmMessageListItem {
  id: string;
  from?: { address?: string; name?: string };
  subject?: string;
  intro?: string;
  seen?: boolean;
  hasAttachments?: boolean;
  createdAt?: string;
}

interface MailTmMessageDetailResponse extends MailTmMessageListItem {
  to?: Array<{ address?: string }>;
  text?: string;
  html?: string[] | string | null;
}

/**
 * Performs a Mail.tm API request and normalizes transport and response errors.
 */
function mailTmRequest(path: string, init?: RequestInit): ResultAsync<Response, MailboxError> {
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timeoutId = controller
    ? setTimeout(() => {
        controller.abort();
      }, MAIL_TM_REQUEST_TIMEOUT_MS)
    : null;

  const requestInit: RequestInit = controller
    ? { ...init, signal: init?.signal ?? controller.signal }
    : (init ?? {});

  return ResultAsync.fromPromise(
    fetch(`${MAIL_TM_API_BASE_URL}${path}`, requestInit).finally(() => {
      if (timeoutId !== null) {
        clearTimeout(timeoutId);
      }
    }),
    (error) =>
      error instanceof Error && error.name === 'AbortError'
        ? {
            type: 'unexpected' as const,
            message: 'Mail.tm request timed out',
          }
        : toUnexpectedMailboxError(error, 'Mail.tm request failed'),
  ).andThen((response) => {
    if (!response.ok) {
      return errAsync({
        type: 'mail-tm-request' as const,
        status: response.status,
        message:
          response.status === 429
            ? 'Mail.tm rate limit reached (429)'
            : `Mail.tm request failed with ${response.status}`,
      });
    }

    return okAsync(response);
  });
}

function mailTmFetch<T>(path: string, init?: RequestInit): ResultAsync<T, MailboxError> {
  return mailTmRequest(path, init).andThen((response) =>
    ResultAsync.fromPromise(response.json() as Promise<T>, (error) =>
      toUnexpectedMailboxError(error, 'Mail.tm returned an invalid response'),
    ),
  );
}

/**
 * Finds the first public Mail.tm domain that can be used for account creation.
 */
export function listAvailableMailTmDomains(): ResultAsync<string[], MailboxError> {
  return mailTmFetch<MailTmCollection<MailTmDomain>>('/domains').andThen((response) => {
    const members = Array.isArray(response?.['hydra:member']) ? response['hydra:member'] : [];
    const domains = members
      .filter((item) => item.isActive && !item.isPrivate)
      .map((item) => item.domain);

    if (!domains.length) {
      return errAsync({
        type: 'mail-tm-no-domain' as const,
        message: 'No Mail.tm domains are currently available',
      });
    }

    return okAsync(domains);
  });
}

/**
 * Generates a random Mail.tm mailbox address for a given domain.
 */
function createMailboxAddress(domain: string) {
  const localPart = createRandomString(LOWER_ALPHANUMERIC_ALPHABET, 12);
  return `${localPart}@${domain}`;
}

/**
 * Generates a random password for a temporary Mail.tm account.
 */
function createMailboxPassword() {
  return createRandomString(ALPHANUMERIC_ALPHABET, 20);
}

function createMailTmJsonRequest(body: unknown): RequestInit {
  return {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  };
}

function createMailTmCredentials(availableDomains: string[]) {
  const domain = availableDomains[getRandomIndex(availableDomains.length)] ?? availableDomains[0]!;
  const address = createMailboxAddress(domain);
  const password = createMailboxPassword();

  return { address, password };
}

function createMailTmAuthHeaders(token: string): HeadersInit {
  return {
    Authorization: `Bearer ${token}`,
  };
}

function createMailTmSessionSnapshot(
  account: MailTmAccount,
  password: string,
  token: string,
): ActiveMailboxSession {
  return {
    address: account.address,
    password,
    token,
    accountId: account.id,
    messages: [],
    selectedMessageId: null,
    selectedMessage: null,
    unreadMessageIds: [],
    knownMessageIds: [],
    browserNotificationMessageIds: [],
    lastCheckedAt: null,
    createdAt: new Date().toISOString(),
  };
}

/**
 * Converts a Mail.tm message list item into the extension summary shape.
 */
function normalizeMessageSummary(message: MailTmMessageListItem): MailboxMessageSummary {
  const fromAddress = message.from?.address ?? 'Unknown sender';
  const fromName = message.from?.name?.trim();

  return {
    id: message.id,
    from: fromName ? `${fromName} <${fromAddress}>` : fromAddress,
    subject: message.subject?.trim() || '(no subject)',
    intro: message.intro?.trim() || 'No preview available.',
    createdAt: message.createdAt ?? new Date().toISOString(),
    seen: message.seen ?? false,
    hasAttachments: message.hasAttachments ?? false,
  };
}

/**
 * Normalizes Mail.tm HTML payloads into a single string.
 */
function normalizeHtml(html: MailTmMessageDetailResponse['html']) {
  if (Array.isArray(html)) {
    return html.join('\n\n');
  }

  return html ?? '';
}

/**
 * Creates a new temporary mailbox session backed by Mail.tm.
 */
export function createMailTmSession(): ResultAsync<ActiveMailboxSession, MailboxError> {
  return listAvailableMailTmDomains().andThen((availableDomains) => {
    const createAccount = (credentials: { address: string; password: string }) =>
      mailTmFetch<MailTmAccount>('/accounts', createMailTmJsonRequest(credentials));

    const createAccountWithRetry = (credentials: { address: string; password: string }) =>
      createAccount(credentials)
        .map((account) => ({ account, credentials }))
        .orElse(() => {
          const retryCredentials = createMailTmCredentials(availableDomains);
          return createAccount(retryCredentials).map((account) => ({
            account,
            credentials: retryCredentials,
          }));
        });

    const createSessionFromAccount = ({
      account,
      credentials,
    }: {
      account: MailTmAccount;
      credentials: { address: string; password: string };
    }) =>
      mailTmFetch<MailTmToken>('/token', createMailTmJsonRequest(credentials))
        .orElse(() => mailTmFetch<MailTmToken>('/token', createMailTmJsonRequest(credentials)))
        .map((tokenResponse) =>
          createMailTmSessionSnapshot(account, credentials.password, tokenResponse.token),
        );

    return createAccountWithRetry(createMailTmCredentials(availableDomains)).andThen(
      createSessionFromAccount,
    );
  });
}

export function refreshMailTmToken(
  address: string,
  password: string,
): ResultAsync<string, MailboxError> {
  return mailTmFetch<MailTmToken>('/token', createMailTmJsonRequest({ address, password })).andThen(
    (tokenResponse) => {
      if (!tokenResponse?.token) {
        return errAsync({
          type: 'unexpected' as const,
          message: 'Mail.tm returned an invalid token response',
        });
      }

      return okAsync(tokenResponse.token);
    },
  );
}

/**
 * Lists message summaries for an authenticated Mail.tm mailbox.
 */
export function listMailTmMessages(
  token: string,
): ResultAsync<MailboxMessageSummary[], MailboxError> {
  return mailTmFetch<MailTmCollection<MailTmMessageListItem>>('/messages', {
    headers: createMailTmAuthHeaders(token),
  }).map((response) => {
    const members = Array.isArray(response?.['hydra:member']) ? response['hydra:member'] : [];
    return members.map(normalizeMessageSummary);
  });
}

/**
 * Best-effort marks a Mail.tm message as seen on the server.
 */
export function markMailTmMessageSeen(
  token: string,
  messageId: string,
): ResultAsync<void, MailboxError> {
  return ResultAsync.fromPromise(
    fetch(`${MAIL_TM_API_BASE_URL}/messages/${messageId}`, {
      method: 'PATCH',
      headers: {
        ...createMailTmAuthHeaders(token),
        'Content-Type': 'application/merge-patch+json',
      },
      body: JSON.stringify({ seen: true }),
    }),
    (error) => toUnexpectedMailboxError(error, 'Failed to mark Mail.tm message as seen'),
  )
    .andThen(() => okAsync(undefined))
    .orElse(() => okAsync(undefined));
}

/**
 * Fetches a full Mail.tm message and enriches it with parsed links.
 */
export function getMailTmMessage(
  token: string,
  messageId: string,
): ResultAsync<MailboxMessageDetail, MailboxError> {
  return mailTmFetch<MailTmMessageDetailResponse>(`/messages/${messageId}`, {
    headers: createMailTmAuthHeaders(token),
  }).map((message) => {
    const summary = normalizeMessageSummary(message);
    const text = message.text?.trim() ?? '';
    const html = normalizeHtml(message.html);
    const rawSubject = message.subject ?? '';
    const verification = extractMailboxVerificationDetails({
      subject: rawSubject,
      text,
      html,
    });

    return {
      ...summary,
      to: (message.to ?? []).map((recipient) => recipient.address).filter(Boolean) as string[],
      text,
      html,
      links: extractMailboxLinks(rawSubject, text, html),
      verification,
    };
  });
}

/**
 * Deletes an individual message from a Mail.tm mailbox.
 */
export function deleteMailTmMessage(
  token: string,
  messageId: string,
): ResultAsync<void, MailboxError> {
  return mailTmRequest(`/messages/${messageId}`, {
    method: 'DELETE',
    headers: createMailTmAuthHeaders(token),
  }).map(() => undefined);
}

/**
 * Best-effort deletes the underlying Mail.tm account for a session.
 */
export function deleteMailTmAccount(
  session: ActiveMailboxSession,
): ResultAsync<void, MailboxError> {
  return ResultAsync.fromPromise(
    fetch(`${MAIL_TM_API_BASE_URL}/accounts/${session.accountId}`, {
      method: 'DELETE',
      headers: createMailTmAuthHeaders(session.token),
    }),
    (error) => toUnexpectedMailboxError(error, 'Failed to delete Mail.tm account'),
  )
    .andThen(() => okAsync(undefined))
    .orElse(() => okAsync(undefined));
}
