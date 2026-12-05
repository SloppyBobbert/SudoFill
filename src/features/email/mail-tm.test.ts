import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  createMailTmSession,
  deleteMailTmAccount,
  deleteMailTmMessage,
  getMailTmMessage,
  listMailTmMessages,
  listAvailableMailTmDomains,
  markMailTmMessageSeen,
  refreshMailTmToken,
} from './mail-tm';

const session = {
  address: 'test@example.com',
  password: 'pw',
  token: 'token',
  accountId: 'acct-1',
  messages: [],
  selectedMessageId: null,
  selectedMessage: null,
  unreadMessageIds: [],
  knownMessageIds: [],
  browserNotificationMessageIds: [],
  lastCheckedAt: null,
  createdAt: '2025-01-01T00:00:00.000Z',
};

function mockJsonResponse(body: unknown, init?: ResponseInit) {
  return {
    ok: init?.status ? init.status >= 200 && init.status < 300 : true,
    status: init?.status ?? 200,
    json: vi.fn().mockResolvedValue(body),
  } as unknown as Response;
}

describe('mail-tm', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2025-01-01T00:00:00.000Z'));

    let nextRandomValue = 0;
    vi.spyOn(globalThis.crypto, 'getRandomValues').mockImplementation((array) => {
      if (array instanceof Uint32Array) {
        for (let index = 0; index < array.length; index += 1) {
          array[index] = nextRandomValue;
          nextRandomValue += 1;
        }
      }

      return array;
    });
  });

  it('creates a session from the first active public domain', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch');
    fetchMock.mockResolvedValueOnce(
      mockJsonResponse({
        'hydra:member': [
          { domain: 'private.example', isActive: true, isPrivate: true },
          { domain: 'inactive.example', isActive: false, isPrivate: false },
          { domain: 'public.example', isActive: true, isPrivate: false },
        ],
      }),
    );
    fetchMock.mockResolvedValueOnce(
      mockJsonResponse({ id: 'acct-1', address: 'abcdefghijkl@public.example' }),
    );
    fetchMock.mockResolvedValueOnce(mockJsonResponse({ token: 'token-1' }));

    const result = await createMailTmSession();

    expect(result.isErr()).toBe(false);
    if (result.isOk()) {
      expect(result.value).toEqual({
        address: 'abcdefghijkl@public.example',
        password: 'mnopqrstuvwxyzABCDEF',
        token: 'token-1',
        accountId: 'acct-1',
        browserNotificationMessageIds: [],
        messages: [],
        selectedMessageId: null,
        selectedMessage: null,
        unreadMessageIds: [],
        knownMessageIds: [],
        lastCheckedAt: null,
        createdAt: '2025-01-01T00:00:00.000Z',
      });
    }

    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(fetchMock.mock.calls[1]?.[1]).toMatchObject({ method: 'POST' });
    expect(JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body))).toEqual({
      address: 'abcdefghijkl@public.example',
      password: 'mnopqrstuvwxyzABCDEF',
    });
    expect(JSON.parse(String(fetchMock.mock.calls[2]?.[1]?.body))).toEqual({
      address: 'abcdefghijkl@public.example',
      password: 'mnopqrstuvwxyzABCDEF',
    });
  });

  it('retries account creation once with fresh credentials', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch');

    fetchMock.mockResolvedValueOnce(
      mockJsonResponse({
        'hydra:member': [{ domain: 'public.example', isActive: true, isPrivate: false }],
      }),
    );
    fetchMock.mockResolvedValueOnce(mockJsonResponse({}, { status: 422 }));
    fetchMock.mockResolvedValueOnce(
      mockJsonResponse({ id: 'acct-2', address: '6789abcdefgh@public.example' }),
    );
    fetchMock.mockResolvedValueOnce(mockJsonResponse({ token: 'token-2' }));

    const result = await createMailTmSession();

    expect(result.isErr()).toBe(false);
    if (result.isOk()) {
      expect(result.value).toMatchObject({
        address: '6789abcdefgh@public.example',
        password: 'STUVWXYZ0123456789ab',
        token: 'token-2',
        accountId: 'acct-2',
      });
    }

    expect(fetchMock).toHaveBeenCalledTimes(4);
    const firstBody = JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body));
    const secondBody = JSON.parse(String(fetchMock.mock.calls[2]?.[1]?.body));
    const tokenBody = JSON.parse(String(fetchMock.mock.calls[3]?.[1]?.body));
    expect(firstBody).toEqual({
      address: 'abcdefghijkl@public.example',
      password: 'mnopqrstuvwxyzABCDEF',
    });
    expect(secondBody).toEqual({
      address: '6789abcdefgh@public.example',
      password: 'STUVWXYZ0123456789ab',
    });
    expect(tokenBody).toEqual(secondBody);
  });

  it('returns the retry error when account creation still fails', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch');

    fetchMock.mockResolvedValueOnce(
      mockJsonResponse({
        'hydra:member': [{ domain: 'public.example', isActive: true, isPrivate: false }],
      }),
    );
    fetchMock.mockResolvedValueOnce(mockJsonResponse({}, { status: 422 }));
    fetchMock.mockResolvedValueOnce(mockJsonResponse({}, { status: 503 }));

    const result = await createMailTmSession();

    expect(result.isErr()).toBe(true);
    if (result.isErr()) {
      expect(result.error).toEqual({
        type: 'mail-tm-request',
        status: 503,
        message: 'Mail.tm request failed with 503',
      });
    }

    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('retries token creation once with the same credentials', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch');

    fetchMock.mockResolvedValueOnce(
      mockJsonResponse({
        'hydra:member': [{ domain: 'public.example', isActive: true, isPrivate: false }],
      }),
    );
    fetchMock.mockResolvedValueOnce(
      mockJsonResponse({ id: 'acct-1', address: 'abcdefghijkl@public.example' }),
    );
    fetchMock.mockResolvedValueOnce(mockJsonResponse({}, { status: 503 }));
    fetchMock.mockResolvedValueOnce(mockJsonResponse({ token: 'token-1' }));

    const result = await createMailTmSession();

    expect(result.isErr()).toBe(false);
    if (result.isOk()) {
      expect(result.value).toMatchObject({
        address: 'abcdefghijkl@public.example',
        password: 'mnopqrstuvwxyzABCDEF',
        token: 'token-1',
        accountId: 'acct-1',
      });
    }

    expect(fetchMock).toHaveBeenCalledTimes(4);
    expect(JSON.parse(String(fetchMock.mock.calls[2]?.[1]?.body))).toEqual({
      address: 'abcdefghijkl@public.example',
      password: 'mnopqrstuvwxyzABCDEF',
    });
    expect(JSON.parse(String(fetchMock.mock.calls[3]?.[1]?.body))).toEqual({
      address: 'abcdefghijkl@public.example',
      password: 'mnopqrstuvwxyzABCDEF',
    });
  });

  it('returns the retry error when token creation still fails', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch');

    fetchMock.mockResolvedValueOnce(
      mockJsonResponse({
        'hydra:member': [{ domain: 'public.example', isActive: true, isPrivate: false }],
      }),
    );
    fetchMock.mockResolvedValueOnce(
      mockJsonResponse({ id: 'acct-1', address: 'abcdefghijkl@public.example' }),
    );
    fetchMock.mockResolvedValueOnce(mockJsonResponse({}, { status: 503 }));
    fetchMock.mockResolvedValueOnce(mockJsonResponse({}, { status: 401 }));

    const result = await createMailTmSession();

    expect(result.isErr()).toBe(true);
    if (result.isErr()) {
      expect(result.error).toEqual({
        type: 'mail-tm-request',
        status: 401,
        message: 'Mail.tm request failed with 401',
      });
    }

    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  it('returns no-domain error when no eligible domains exist', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      mockJsonResponse({
        'hydra:member': [
          { domain: 'private.example', isActive: true, isPrivate: true },
          { domain: 'inactive.example', isActive: false, isPrivate: false },
        ],
      }),
    );

    const result = await createMailTmSession();

    expect(result.isErr()).toBe(true);
    if (result.isErr()) {
      expect(result.error).toEqual({
        type: 'mail-tm-no-domain',
        message: 'No Mail.tm domains are currently available',
      });
    }
  });

  it('lists all active public domains', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      mockJsonResponse({
        'hydra:member': [
          { domain: 'private.example', isActive: true, isPrivate: true },
          { domain: 'inactive.example', isActive: false, isPrivate: false },
          { domain: 'one.example', isActive: true, isPrivate: false },
          { domain: 'two.example', isActive: true, isPrivate: false },
        ],
      }),
    );

    const result = await listAvailableMailTmDomains();

    expect(result.isOk()).toBe(true);
    if (result.isOk()) {
      expect(result.value).toEqual(['one.example', 'two.example']);
    }
  });

  it('maps non-ok responses to request errors with status', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(mockJsonResponse({}, { status: 503 }));

    const result = await createMailTmSession();

    expect(result.isErr()).toBe(true);
    if (result.isErr()) {
      expect(result.error).toEqual({
        type: 'mail-tm-request',
        status: 503,
        message: 'Mail.tm request failed with 503',
      });
    }
  });

  it('maps invalid JSON responses to unexpected mailbox errors', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      status: 200,
      json: vi.fn().mockRejectedValue(new Error('bad json')),
    } as unknown as Response);

    const result = await createMailTmSession();

    expect(result.isErr()).toBe(true);
    if (result.isErr()) {
      expect(result.error).toEqual({
        type: 'unexpected',
        message: 'bad json',
      });
    }
  });

  it('normalizes message summaries and details', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);

      if (url.endsWith('/messages')) {
        return mockJsonResponse({
          'hydra:member': [
            {
              id: 'msg-1',
              from: { name: '  Alice ', address: 'alice@example.com' },
              subject: '  Hello  ',
              intro: '  Preview  ',
              seen: undefined,
              hasAttachments: undefined,
            },
            { id: 'msg-2' },
          ],
        });
      }

      if (url.endsWith('/messages/msg-1')) {
        return mockJsonResponse({
          id: 'msg-1',
          from: { address: 'alice@example.com' },
          subject: '  Hello  ',
          intro: '  Preview  ',
          to: [
            { address: 'bob@example.com' },
            {},
            { address: '' },
            { address: 'carol@example.com' },
          ],
          text: '  Check https://example.com  ',
          html: ['<p>See https://example.org</p>', '<p>More</p>'],
          seen: true,
          hasAttachments: true,
        });
      }

      throw new Error(`Unexpected fetch: ${url}`);
    });

    const summaries = await listMailTmMessages('token');
    expect(summaries.isErr()).toBe(false);
    if (summaries.isOk()) {
      expect(summaries.value).toEqual([
        {
          id: 'msg-1',
          from: 'Alice <alice@example.com>',
          subject: 'Hello',
          intro: 'Preview',
          createdAt: '2025-01-01T00:00:00.000Z',
          seen: false,
          hasAttachments: false,
        },
        {
          id: 'msg-2',
          from: 'Unknown sender',
          subject: '(no subject)',
          intro: 'No preview available.',
          createdAt: '2025-01-01T00:00:00.000Z',
          seen: false,
          hasAttachments: false,
        },
      ]);
    }

    const detail = await getMailTmMessage('token', 'msg-1');
    expect(detail.isErr()).toBe(false);
    if (detail.isOk()) {
      expect(detail.value).toEqual({
        id: 'msg-1',
        from: 'alice@example.com',
        subject: 'Hello',
        intro: 'Preview',
        createdAt: '2025-01-01T00:00:00.000Z',
        seen: true,
        hasAttachments: true,
        to: ['bob@example.com', 'carol@example.com'],
        text: 'Check https://example.com',
        html: '<p>See https://example.org</p>\n\n<p>More</p>',
        links: [
          { label: 'example.com', url: 'https://example.com' },
          { label: 'example.org', url: 'https://example.org' },
        ],
        verification: {
          bestLink: null,
          linkCandidates: [],
          bestCode: null,
          codeCandidates: [],
        },
      });
    }

    expect(fetchMock).toHaveBeenCalled();
  });

  it('normalizes detail html when Mail.tm returns a string or null', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);

      if (url.endsWith('/messages/msg-string')) {
        return mockJsonResponse({
          id: 'msg-string',
          from: { address: 'alice@example.com' },
          text: ' hi ',
          html: '<p>Hello</p>',
        });
      }

      if (url.endsWith('/messages/msg-null')) {
        return mockJsonResponse({
          id: 'msg-null',
          from: { address: 'alice@example.com' },
          text: ' hi ',
          html: null,
        });
      }

      throw new Error(`Unexpected fetch: ${url}`);
    });

    const stringHtml = await getMailTmMessage('token', 'msg-string');
    const nullHtml = await getMailTmMessage('token', 'msg-null');

    expect(stringHtml.isOk()).toBe(true);
    expect(nullHtml.isOk()).toBe(true);

    if (stringHtml.isOk()) {
      expect(stringHtml.value.html).toBe('<p>Hello</p>');
    }

    if (nullHtml.isOk()) {
      expect(nullHtml.value.html).toBe('');
    }

    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('swallows delete failures', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('network down'));

    const result = await deleteMailTmAccount(session);

    expect(result.isOk()).toBe(true);
  });

  it('swallows non-ok delete responses', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(mockJsonResponse({}, { status: 500 }));

    const result = await deleteMailTmAccount(session);

    expect(result.isOk()).toBe(true);
  });

  it('refreshes an expired token using existing credentials', async () => {
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(mockJsonResponse({ token: 'refreshed-token' }));

    const result = await refreshMailTmToken('user@example.com', 'secret');

    expect(result.isOk()).toBe(true);
    if (result.isOk()) {
      expect(result.value).toBe('refreshed-token');
    }
    expect(fetchMock).toHaveBeenCalledWith(
      'https://api.mail.tm/token',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ address: 'user@example.com', password: 'secret' }),
      }),
    );
  });

  it('marks messages as seen and swallows PATCH failures', async () => {
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(mockJsonResponse({}, { status: 200 }))
      .mockRejectedValueOnce(new Error('network error'));

    const firstResult = await markMailTmMessageSeen('token-1', 'msg-1');
    const secondResult = await markMailTmMessageSeen('token-1', 'msg-2');

    expect(firstResult.isOk()).toBe(true);
    expect(secondResult.isOk()).toBe(true);
    expect(fetchMock).toHaveBeenCalledWith(
      'https://api.mail.tm/messages/msg-1',
      expect.objectContaining({
        method: 'PATCH',
        headers: expect.objectContaining({
          Authorization: 'Bearer token-1',
          'Content-Type': 'application/merge-patch+json',
        }),
        body: JSON.stringify({ seen: true }),
      }),
    );
  });

  it('handles non-array hydra:member payloads safely', async () => {
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(mockJsonResponse({ 'hydra:member': null }))
      .mockResolvedValueOnce(mockJsonResponse({ 'hydra:member': 'invalid' }));

    const domains = await listAvailableMailTmDomains();
    const messages = await listMailTmMessages('token-1');

    expect(domains.isErr()).toBe(true);
    if (domains.isErr()) {
      expect(domains.error.type).toBe('mail-tm-no-domain');
    }

    expect(messages.isOk()).toBe(true);
    if (messages.isOk()) {
      expect(messages.value).toEqual([]);
    }
  });

  it('deletes individual messages and surfaces API errors', async () => {
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce({ ok: true, status: 204 } as Response)
      .mockResolvedValueOnce(mockJsonResponse({}, { status: 404 }));

    const okResult = await deleteMailTmMessage('token-1', 'msg-9');
    const errResult = await deleteMailTmMessage('token-1', 'msg-missing');

    expect(okResult.isOk()).toBe(true);
    expect(errResult.isErr()).toBe(true);
    if (errResult.isErr()) {
      expect(errResult.error).toEqual({
        type: 'mail-tm-request',
        status: 404,
        message: 'Mail.tm request failed with 404',
      });
    }
    expect(fetchMock).toHaveBeenCalledWith(
      'https://api.mail.tm/messages/msg-9',
      expect.objectContaining({
        method: 'DELETE',
        headers: expect.objectContaining({
          Authorization: 'Bearer token-1',
        }),
      }),
    );
  });
});
