/* global DOMParser, HTMLElement, Headers, URL, crypto, document, fetch, localStorage, navigator, window */

(() => {
  const API_BASE_URL = 'https://api.mail.tm';
  const STORAGE_KEY = 'sudofill.pages.mailbox.session';
  const POLL_INTERVAL_MS = 8000;
  const MOBILE_BREAKPOINT = '(max-width: 840px)';
  const LINK_PATTERN = /https?:\/\/[^\s"'<>]+/gi;
  const HTML_LINK_PATTERN = /<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  const CODE_LINE_PATTERNS = [
    /(?:verification|security|sign[- ]?in|login|one[- ]?time|passcode|otp)[^\n\r]{0,24}?code[^\n\r]{0,12}?\b(\d{3,4}[ \t]\d{3,4})\b/gi,
    /(?:verification|security|sign[- ]?in|login|one[- ]?time|passcode|otp)[^\n\r]{0,24}?code[^\n\r]{0,12}?\b([A-Z0-9]{4,8}(?:-[A-Z0-9]{2,8})+)\b/gi,
    /(?:verification|security|sign[- ]?in|login|one[- ]?time|passcode|otp)[^\n\r]{0,24}?code[^\n\r]{0,12}?\b([A-Z0-9]{4,10})\b/gi,
    /code[^\n\r]{0,12}?\b(\d{3,4}[ \t]\d{3,4})\b/gi,
    /code[^\n\r]{0,12}?\b([A-Z0-9]{4,8}(?:-[A-Z0-9]{2,8})+)\b/gi,
    /code[^\n\r]{0,12}?\b([A-Z0-9]{4,10})\b/gi,
  ];
  const STANDALONE_CODE_LINE_PATTERN =
    /^(?:\d{3,4}[ \t]+\d{3,4}|(?:[A-Z0-9]{2,8}-){1,3}[A-Z0-9]{2,8}|(?=[A-Z0-9]*\d)[A-Z0-9]{4,10})$/i;
  const POSITIVE_CUES = [
    'verify',
    'verification',
    'confirm',
    'activate',
    'magic link',
    'sign in',
    'sign-in',
    'signin',
    'login',
    'one-time',
    'passcode',
    'otp',
    'token',
    'auth',
  ];
  const NEGATIVE_CUES = [
    'unsubscribe',
    'privacy',
    'terms',
    'support',
    'help',
    'preference',
    'settings',
    'cdn-cgi',
    'track',
  ];
  const BLOCKED_HTML_TAGS = new Set([
    'script',
    'style',
    'iframe',
    'object',
    'embed',
    'form',
    'input',
    'button',
    'textarea',
    'select',
    'option',
    'noscript',
    'img',
    'svg',
    'math',
    'template',
    'audio',
    'video',
    'title',
    'meta',
    'link',
    'head',
  ]);

  const elements = {
    shell: document.querySelector('[data-shell]'),
    banner: document.querySelector('[data-mailbox-banner]'),
    availability: document.querySelector('[data-mailbox-availability]'),
    unread: document.querySelector('[data-mailbox-unread]'),
    polling: document.querySelector('[data-mailbox-polling]'),
    address: document.querySelector('[data-mailbox-address]'),
    disclaimer: document.querySelector('[data-mailbox-disclaimer]'),
    lastChecked: document.querySelector('[data-mailbox-last-checked]'),
    statusCopy: document.querySelector('[data-mailbox-status-copy]'),
    count: document.querySelector('[data-mailbox-count]'),
    inboxControls: document.querySelector('[data-inbox-controls]'),
    inboxSearch: document.querySelector('[data-inbox-search]'),
    inboxSearchClear: document.querySelector('[data-inbox-search-clear]'),
    inboxFilterButtons: document.querySelectorAll('[data-inbox-filter]'),
    messageList: document.querySelector('[data-message-list]'),
    detailEmpty: document.querySelector('[data-detail-empty]'),
    detailView: document.querySelector('[data-detail-view]'),
    detailBack: document.querySelector('[data-detail-back]'),
    detailModeToggle: document.querySelector('[data-detail-mode-toggle]'),
    detailModeButtons: document.querySelectorAll('[data-body-mode]'),
    detailActionsPanel: document.querySelector('[data-detail-actions-panel]'),
    detailPrimary: document.querySelector('[data-detail-primary]'),
    detailSecondary: document.querySelector('[data-detail-secondary]'),
    detailSubject: document.querySelector('[data-detail-subject]'),
    detailFrom: document.querySelector('[data-detail-from]'),
    detailTime: document.querySelector('[data-detail-time]'),
    detailBody: document.querySelector('[data-detail-body]'),
    detailMeta: document.querySelector('[data-detail-meta]'),
    footer: document.querySelector('[data-mailbox-footer]'),
    messageTemplate: document.querySelector('#message-row-template'),
    discardDialog: document.querySelector('[data-discard-dialog]'),
    discardCancel: document.querySelector('[data-discard-cancel]'),
    discardConfirm: document.querySelector('[data-discard-confirm]'),
  };

  const state = {
    session: loadSession(),
    messages: [],
    selectedMessageId: null,
    selectedMessage: null,
    unreadIds: new Set(),
    locallyReadIds: new Set(),
    pollTimer: null,
    busy: false,
    statusText: 'Idle',
    statusTone: 'neutral',
    lastCheckedAt: null,
    refreshInboxInFlight: null,
    inboxEpoch: 0,
    messageEpoch: 0,
    isMobileLayout: window.matchMedia(MOBILE_BREAKPOINT).matches,
    preferInboxView: false,
    searchQuery: '',
    inboxFilter: 'all',
    bodyMode: 'formatted',
  };
  const mobileMedia = window.matchMedia(MOBILE_BREAKPOINT);

  function invalidateAsyncState() {
    state.inboxEpoch += 1;
    state.messageEpoch += 1;
    state.refreshInboxInFlight = null;
  }

  function loadSession() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  }

  function saveSession() {
    if (!state.session) {
      localStorage.removeItem(STORAGE_KEY);
      return;
    }

    localStorage.setItem(STORAGE_KEY, JSON.stringify(state.session));
  }

  function setBusy(busy) {
    state.busy = busy;
    renderActionStates();
    elements.messageList?.setAttribute('aria-busy', String(busy));
  }

  function renderActionStates() {
    const hasSession = Boolean(state.session?.token);

    document.querySelectorAll('button[data-action]').forEach((button) => {
      const action = button.dataset.action;
      const requiresSession =
        action === 'refresh' ||
        action === 'copy-address' ||
        action === 'discard' ||
        action === 'delete-message';
      const missingMessage = action === 'delete-message' && !state.selectedMessageId;
      button.disabled = state.busy || (requiresSession && !hasSession) || missingMessage;
    });
  }

  function setStatus(text, tone = 'neutral') {
    state.statusText = text;
    state.statusTone = tone;
    renderStatus();
  }

  function renderLayout() {
    if (!elements.shell) {
      return;
    }

    const mobileView = state.isMobileLayout
      ? state.selectedMessage
        ? 'detail'
        : 'inbox'
      : 'desktop';

    elements.shell.setAttribute('data-mailbox-mobile-view', mobileView);
  }

  function renderStatus() {
    const unreadCount = state.messages.filter((message) => state.unreadIds.has(message.id)).length;
    const hasSession = Boolean(state.session?.token);
    const pollingOn = Boolean(state.pollTimer);

    if (elements.availability) {
      elements.availability.textContent = hasSession ? 'Active' : 'Idle';
    }

    if (elements.banner) {
      const isNeutralIdle =
        (state.statusText === 'Idle' || state.statusText === 'Ready') &&
        state.statusTone === 'neutral';
      elements.banner.hidden = isNeutralIdle;
      elements.banner.dataset.tone = state.statusTone;
      elements.banner.textContent = state.statusText;
    }

    if (elements.unread) {
      elements.unread.textContent = `${unreadCount} unread`;
    }

    if (elements.polling) {
      elements.polling.textContent = pollingOn ? 'Polling on' : 'Polling off';
    }

    if (elements.count) {
      elements.count.textContent = String(getFilteredMessages().length);
    }

    if (elements.inboxControls) {
      elements.inboxControls.hidden = state.messages.length === 0;
    }

    if (elements.inboxSearchClear) {
      elements.inboxSearchClear.hidden = !state.searchQuery;
    }

    elements.inboxFilterButtons?.forEach((button) => {
      button.classList.toggle('is-active', button.dataset.inboxFilter === state.inboxFilter);
    });

    if (elements.address) {
      elements.address.textContent = state.session?.address ?? 'No active mailbox';
    }

    if (elements.disclaimer) {
      elements.disclaimer.textContent = hasSession
        ? 'Web demo powered by Mail.tm. Verification links and codes work here; form autofill stays in the extension.'
        : 'Web demo powered by Mail.tm. Form autofill and in-page code fill require the SudoFill extension.';
    }

    if (elements.lastChecked) {
      elements.lastChecked.textContent = state.lastCheckedAt
        ? formatTimestamp(state.lastCheckedAt)
        : 'Not checked yet';
    }

    if (elements.statusCopy) {
      elements.statusCopy.textContent = state.statusText;
    }

    if (elements.footer) {
      elements.footer.textContent = hasSession
        ? `Web mailbox demo · ${state.session.address}`
        : 'Web mailbox demo · Powered by Mail.tm';
    }

    elements.shell?.setAttribute('data-mailbox-state', hasSession ? 'active' : 'empty');
    document.title =
      unreadCount > 0
        ? `(${unreadCount}) SudoFill — Temporary Web Mailbox`
        : 'SudoFill — Temporary Web Mailbox';
    renderLayout();
    renderActionStates();
  }

  function decodeHtmlEntities(value) {
    return String(value ?? '')
      .replace(/&nbsp;/gi, ' ')
      .replace(/&#x([0-9a-f]+);/gi, (match, hex) => {
        const code = Number.parseInt(hex, 16);
        return Number.isFinite(code) && code >= 0 && code <= 0x10ffff
          ? String.fromCodePoint(code)
          : match;
      })
      .replace(/&#(\d+);/g, (match, decimal) => {
        const code = Number.parseInt(decimal, 10);
        return Number.isFinite(code) && code >= 0 && code <= 0x10ffff
          ? String.fromCodePoint(code)
          : match;
      })
      .replace(/&amp;/gi, '&')
      .replace(/&lt;/gi, '<')
      .replace(/&gt;/gi, '>')
      .replace(/&quot;/gi, '"')
      .replace(/&#39;/gi, "'");
  }

  function stripHtml(value) {
    return decodeHtmlEntities(
      String(value ?? '')
        .replace(/<style[\s\S]*?<\/style>/gi, ' ')
        .replace(/<script[\s\S]*?<\/script>/gi, ' ')
        .replace(/<br\s*\/?>/gi, '\n')
        .replace(/<\/p>/gi, '\n')
        .replace(/<[^>]+>/g, ' '),
    )
      .replace(/[ \t]+/g, ' ')
      .trim();
  }

  function getHostname(url) {
    try {
      return new URL(url).hostname.replace(/^www\./, '');
    } catch {
      return '';
    }
  }

  function isLikelyAssetUrl(url) {
    return /\.(?:png|jpe?g|gif|svg|webp|css|js)(?:$|[?#])/i.test(url);
  }

  function isOpenableUrl(url) {
    try {
      const parsed = new URL(url);
      return parsed.protocol === 'https:' || parsed.protocol === 'http:';
    } catch {
      return false;
    }
  }

  function scoreTextCues(value, cues, weight) {
    const normalized = String(value ?? '').toLowerCase();
    return cues.reduce((sum, cue) => sum + (normalized.includes(cue) ? weight : 0), 0);
  }

  function createTextBlock(className, text) {
    const node = document.createElement('span');
    node.className = className;
    node.textContent = text;
    return node;
  }

  function createVerificationLinkCard(url) {
    const button = document.createElement('button');
    button.className = 'verification-card verification-card--link';
    button.type = 'button';
    button.addEventListener('click', () => window.open(url, '_blank', 'noopener,noreferrer'));

    const icon = document.createElement('span');
    icon.className = 'verification-card-icon';
    icon.textContent = '↗';

    const body = document.createElement('span');
    body.className = 'verification-card-body';
    body.append(
      createTextBlock('verification-card-kicker', 'Recommended link'),
      createTextBlock('verification-card-title', url),
    );

    const host = getHostname(url);
    if (host) {
      body.append(createTextBlock('verification-card-hint', host));
    }

    button.append(icon, body);
    return button;
  }

  function createVerificationCodeCard(code, label) {
    const button = document.createElement('button');
    button.className = 'verification-card verification-card--code';
    button.type = 'button';

    const body = document.createElement('span');
    body.className = 'verification-card-body';
    body.append(
      createTextBlock('verification-card-kicker', label || 'Verification code'),
      createTextBlock('verification-card-title verification-card-title--code', code),
    );

    const action = document.createElement('span');
    action.className = 'verification-card-action';
    action.textContent = 'Copy';

    button.addEventListener('click', async () => {
      const ok = await copyToClipboard(code, 'Verification code copied.');
      if (ok) {
        action.textContent = 'Copied';
        action.classList.add('is-copied');
        window.setTimeout(() => {
          action.textContent = 'Copy';
          action.classList.remove('is-copied');
        }, 1500);
      }
    });

    button.append(body, action);
    return button;
  }

  function createVerificationMiniAction({ label, detail, onClick, tone = 'default' }) {
    const button = document.createElement('button');
    button.className = `verification-mini-action verification-mini-action--${tone}`;
    button.type = 'button';
    button.addEventListener('click', () => onClick(button));

    const text = document.createElement('span');
    text.className = 'verification-mini-action-label';
    text.textContent = label;

    button.append(text);

    if (detail) {
      const hint = document.createElement('span');
      hint.className = 'verification-mini-action-hint';
      hint.textContent = detail;
      button.append(hint);
    }

    return button;
  }

  function renderVerificationActions(verification) {
    if (elements.detailPrimary) {
      elements.detailPrimary.innerHTML = '';
    }
    if (elements.detailSecondary) {
      elements.detailSecondary.innerHTML = '';
    }

    const hasPrimary = Boolean(verification.bestLink || verification.bestCode);
    const extraLinks = verification.links.filter((link) => link !== verification.bestLink);
    const extraCodes = verification.codes.filter((code) => code !== verification.bestCode);
    const hasSecondary = extraLinks.length > 0 || extraCodes.length > 0;

    if (elements.detailActionsPanel) {
      elements.detailActionsPanel.hidden = !hasPrimary && !hasSecondary;
    }

    if (hasPrimary && elements.detailPrimary) {
      const primaryGrid = document.createElement('div');
      primaryGrid.className = 'detail-primary-grid';

      if (verification.bestLink) {
        primaryGrid.append(createVerificationLinkCard(verification.bestLink));
      }

      if (verification.bestCode) {
        primaryGrid.append(createVerificationCodeCard(verification.bestCode, 'Verification code'));
      }

      elements.detailPrimary.append(primaryGrid);
    }

    if (hasSecondary && elements.detailSecondary) {
      const wrapper = document.createElement('div');
      wrapper.className = 'verification-secondary-group';

      const title = document.createElement('p');
      title.className = 'verification-secondary-title';
      title.textContent = 'More actions';
      wrapper.append(title);

      const list = document.createElement('div');
      list.className = 'verification-secondary-list';

      extraLinks.forEach((link, index) => {
        list.append(
          createVerificationMiniAction({
            label: getHostname(link) || `Link ${index + 2}`,
            detail: 'Open link',
            tone: 'link',
            onClick: () => window.open(link, '_blank', 'noopener,noreferrer'),
          }),
        );
      });

      extraCodes.forEach((code) => {
        list.append(
          createVerificationMiniAction({
            label: code,
            detail: 'Copy code',
            tone: 'code',
            onClick: () => void copyToClipboard(code, 'Code copied.'),
          }),
        );
      });

      wrapper.append(list);
      elements.detailSecondary.append(wrapper);
    }
  }

  async function api(path, init = {}, token = state.session?.token) {
    const headers = new Headers(init.headers || {});
    if (!headers.has('Content-Type') && init.body) {
      headers.set('Content-Type', 'application/json');
    }
    if (token) {
      headers.set('Authorization', `Bearer ${token}`);
    }

    const response = await fetch(`${API_BASE_URL}${path}`, {
      ...init,
      headers,
    });

    if (!response.ok) {
      let message = `Mail.tm request failed with ${response.status}`;
      try {
        const body = await response.json();
        if (typeof body?.detail === 'string' && body.detail) {
          message = body.detail;
        }
      } catch {
        const text = await response.text().catch(() => '');
        if (text) {
          message = text;
        }
      }

      throw new Error(message);
    }

    if (response.status === 204) {
      return null;
    }

    return response.json();
  }

  async function listDomains() {
    const response = await api('/domains');
    const members = Array.isArray(response?.['hydra:member']) ? response['hydra:member'] : [];
    const domains = members
      .filter((domain) => domain.isActive && !domain.isPrivate)
      .map((domain) => domain.domain)
      .filter(Boolean);

    if (!domains.length) {
      throw new Error('No Mail.tm domains are currently available.');
    }

    return domains;
  }

  function randomString(length) {
    const alphabet = 'abcdefghijklmnopqrstuvwxyz0123456789';
    const bytes = crypto.getRandomValues(new Uint8Array(length));
    return Array.from(bytes, (byte) => alphabet[byte % alphabet.length]).join('');
  }

  function createCredentials(domain) {
    return {
      address: `${randomString(12)}@${domain}`,
      password: `${randomString(16)}A1`,
    };
  }

  function formatTimestamp(value) {
    if (!value) {
      return '—';
    }

    const date = new Date(value);
    if (Number.isNaN(date.getTime())) {
      return '—';
    }

    const diff = Date.now() - date.getTime();
    const minute = 60_000;
    const hour = 60 * minute;
    const day = 24 * hour;

    if (diff < minute) {
      return 'Just now';
    }
    if (diff < hour) {
      return `${Math.max(1, Math.round(diff / minute))}m ago`;
    }
    if (diff < day) {
      return `${Math.max(1, Math.round(diff / hour))}h ago`;
    }

    return date.toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    });
  }

  function trimTrailingLinkPunctuation(url) {
    return url.replace(/[),.;]+$/g, '');
  }

  function normalizeMessageSummary(message) {
    const fromAddress = message.from?.address || 'Unknown sender';
    const fromName = message.from?.name?.trim();

    return {
      id: message.id,
      from: fromName ? `${fromName} <${fromAddress}>` : fromAddress,
      subject: message.subject?.trim() || '(no subject)',
      intro: message.intro?.trim() || 'No preview available.',
      createdAt: message.createdAt || new Date().toISOString(),
      seen: Boolean(message.seen),
      hasAttachments: Boolean(message.hasAttachments),
    };
  }

  function normalizeHtml(html) {
    if (Array.isArray(html)) {
      return html.join('\n\n');
    }

    return html || '';
  }

  function detectVerificationContent(detail) {
    const strippedHtml = stripHtml(detail.html);
    const subject = detail.subject || '';
    const text = detail.text || '';
    const linkScores = new Map();

    const addLinkCandidate = (rawUrl, context, anchorText = '') => {
      const url = trimTrailingLinkPunctuation(decodeHtmlEntities(rawUrl));
      if (!isOpenableUrl(url) || isLikelyAssetUrl(url)) {
        return;
      }

      let score =
        scoreTextCues(url, POSITIVE_CUES, 14) +
        scoreTextCues(context, POSITIVE_CUES, 12) +
        scoreTextCues(anchorText, POSITIVE_CUES, 16) +
        scoreTextCues(subject, POSITIVE_CUES, 6) -
        scoreTextCues(url, NEGATIVE_CUES, 22) -
        scoreTextCues(context, NEGATIVE_CUES, 18) -
        scoreTextCues(anchorText, NEGATIVE_CUES, 24);

      if (/(?:token|code|auth|verify|confirm|activate)/i.test(url)) {
        score += 12;
      }

      const existing = linkScores.get(url);
      if (existing === undefined || score > existing) {
        linkScores.set(url, score);
      }
    };

    for (const source of [text, strippedHtml]) {
      for (const match of source.matchAll(new RegExp(LINK_PATTERN))) {
        const matchedUrl = match[0] ?? '';
        const start = Math.max(0, (match.index ?? 0) - 80);
        const end = Math.min(source.length, (match.index ?? 0) + matchedUrl.length + 80);
        addLinkCandidate(matchedUrl, source.slice(start, end));
      }
    }

    for (const match of String(detail.html ?? '').matchAll(new RegExp(HTML_LINK_PATTERN))) {
      const [, href = '', rawAnchor = ''] = match;
      addLinkCandidate(href, `${subject} ${stripHtml(rawAnchor)}`, stripHtml(rawAnchor));
    }

    const sortedLinks = [...linkScores.entries()]
      .filter(([, score]) => score > -10)
      .sort((left, right) => right[1] - left[1]);
    const links = sortedLinks.map(([url]) => url).slice(0, 6);
    const bestLink = sortedLinks[0] && sortedLinks[0][1] >= 12 ? sortedLinks[0][0] : null;

    const codeScores = new Map();
    const lines = [subject, text, strippedHtml]
      .filter(Boolean)
      .join('\n')
      .split(/\n+/)
      .map((line) => line.trim())
      .filter(Boolean);

    for (let index = 0; index < lines.length; index += 1) {
      const line = lines[index];
      for (const pattern of CODE_LINE_PATTERNS) {
        for (const match of line.matchAll(new RegExp(pattern))) {
          const rawCode = (match[1] ?? '').replace(/\s+/g, ' ').trim();
          const code = /^\d{3,4} \d{3,4}$/.test(rawCode) ? rawCode.replace(/ /g, '') : rawCode;
          if (!code || code.length < 4 || code.length > 14 || !/\d/.test(code)) {
            continue;
          }
          const score =
            20 + scoreTextCues(line, POSITIVE_CUES, 8) - scoreTextCues(line, NEGATIVE_CUES, 10);
          const existing = codeScores.get(code);
          if (existing === undefined || score > existing) {
            codeScores.set(code, score);
          }
        }
      }

      const nextLine = lines[index + 1];
      if (
        nextLine &&
        scoreTextCues(line, POSITIVE_CUES, 1) > 0 &&
        STANDALONE_CODE_LINE_PATTERN.test(nextLine)
      ) {
        const rawCode = nextLine.replace(/\s+/g, ' ').trim();
        const code = /^\d{3,4} \d{3,4}$/.test(rawCode) ? rawCode.replace(/ /g, '') : rawCode;
        const looksLikeYear = /^(?:19|20)\d{2}$/.test(code);
        const hasCodeKeyword = /\b(code|otp|passcode|pin)\b/i.test(line);
        if ((!looksLikeYear || hasCodeKeyword) && /\d/.test(code)) {
          const score =
            22 +
            scoreTextCues(`${line} ${nextLine}`, POSITIVE_CUES, 8) -
            scoreTextCues(line, NEGATIVE_CUES, 10);
          const existing = codeScores.get(code);
          if (existing === undefined || score > existing) {
            codeScores.set(code, score);
          }
        }
      }
    }

    const codes = [...codeScores.entries()]
      .filter(([, score]) => score >= 18)
      .sort((left, right) => right[1] - left[1])
      .map(([code]) => code)
      .slice(0, 5);

    return {
      links,
      codes,
      bestLink,
      bestCode: codes[0] || null,
    };
  }

  function getFilteredMessages() {
    const query = state.searchQuery.trim().toLowerCase();
    return state.messages.filter((message) => {
      const isUnread = !message.seen && !state.locallyReadIds.has(message.id);
      if (state.inboxFilter === 'unread' && !isUnread) {
        return false;
      }
      if (!query) {
        return true;
      }
      return [message.subject, message.from, message.intro].some((field) =>
        String(field ?? '')
          .toLowerCase()
          .includes(query),
      );
    });
  }

  function renderMessageList() {
    if (!elements.messageList || !elements.messageTemplate) {
      return;
    }

    elements.messageList.innerHTML = '';
    const visibleMessages = getFilteredMessages();

    if (!state.messages.length) {
      const empty = document.createElement('div');
      empty.className = 'detail-empty';
      empty.innerHTML = `
        <p class="eyebrow">Inbox</p>
        <h2>No messages yet</h2>
        <p>${
          state.session?.token
            ? 'Use the temporary address above, then refresh or wait for mail to arrive.'
            : 'Create a temporary mailbox to begin collecting verification emails.'
        }</p>
      `;
      elements.messageList.append(empty);
      return;
    }

    if (!visibleMessages.length) {
      const empty = document.createElement('div');
      empty.className = 'detail-empty';
      empty.innerHTML = `
        <p class="eyebrow">Search</p>
        <h2>No matching messages</h2>
        <p>Try a different search query or switch back to All messages.</p>
      `;
      elements.messageList.append(empty);
      return;
    }

    const selectedId = state.selectedMessageId;

    for (const message of visibleMessages) {
      const fragment = elements.messageTemplate.content.cloneNode(true);
      const button = fragment.querySelector('[data-message-id]');
      const subject = fragment.querySelector('[data-message-subject]');
      const time = fragment.querySelector('[data-message-time]');
      const from = fragment.querySelector('[data-message-from]');
      const snippet = fragment.querySelector('[data-message-snippet]');
      const dot = fragment.querySelector('.message-dot');
      const isSelected = message.id === selectedId;
      const isUnread = !message.seen && !state.locallyReadIds.has(message.id);

      button.dataset.messageId = message.id;
      button.classList.toggle('is-selected', isSelected);
      button.classList.toggle('is-active', isSelected);
      button.classList.toggle('is-unread', isUnread);
      button.setAttribute('aria-current', isSelected ? 'true' : 'false');

      if (isUnread) {
        dot.classList.add('is-unread');
      }

      subject.textContent = message.subject;
      time.textContent = formatTimestamp(message.createdAt);
      from.textContent = message.from;
      snippet.textContent = message.intro;
      elements.messageList.append(fragment);
    }
  }

  function renderDetail() {
    const detail = state.selectedMessage;

    if (!detail) {
      elements.detailEmpty.hidden = false;
      elements.detailView.hidden = true;
      return;
    }

    const verification = detectVerificationContent(detail);
    elements.detailEmpty.hidden = true;
    elements.detailView.hidden = false;
    elements.detailSubject.textContent = detail.subject;
    elements.detailFrom.textContent = detail.from;
    elements.detailTime.textContent = formatTimestamp(detail.createdAt);

    const hasBothModes = Boolean(detail.html?.trim() && detail.text?.trim());
    if (elements.detailModeToggle) {
      elements.detailModeToggle.hidden = !hasBothModes;
    }
    elements.detailModeButtons?.forEach((button) => {
      button.classList.toggle('is-active', button.dataset.bodyMode === state.bodyMode);
    });

    renderVerificationActions(verification);
    elements.detailMeta.innerHTML = '';

    renderDetailBody(detail);

    const chips = [
      `${verification.links.length} ${verification.links.length === 1 ? 'link' : 'links'}`,
      `${verification.codes.length} ${verification.codes.length === 1 ? 'code' : 'codes'}`,
      detail.seen || state.locallyReadIds.has(detail.id) ? 'Read' : 'Unread',
    ];

    if (detail.hasAttachments) {
      chips.push('Has attachments');
    }

    for (const chipText of chips) {
      const chip = document.createElement('span');
      chip.className = 'meta-chip';
      chip.textContent = chipText;
      elements.detailMeta.append(chip);
    }
  }

  function renderDetailBody(detail) {
    elements.detailBody.innerHTML = '';

    if (state.bodyMode === 'formatted' && detail.html?.trim()) {
      const documentFragment = new DOMParser().parseFromString(detail.html, 'text/html');
      sanitizeHtml(documentFragment.body);
      if (documentFragment.body.textContent?.trim()) {
        elements.detailBody.append(...Array.from(documentFragment.body.childNodes));
        return;
      }
    }

    const paragraphs = (detail.text || '').split(/\n{2,}/).filter(Boolean);
    if (!paragraphs.length) {
      const empty = document.createElement('p');
      empty.textContent = 'No readable body.';
      elements.detailBody.append(empty);
      return;
    }

    for (const paragraphText of paragraphs) {
      const paragraph = document.createElement('p');
      paragraph.textContent = paragraphText.trim();
      elements.detailBody.append(paragraph);
    }
  }

  function sanitizeHtml(root) {
    for (const element of Array.from(root.querySelectorAll('*'))) {
      const tagName = element.tagName.toLowerCase();
      if (BLOCKED_HTML_TAGS.has(tagName)) {
        element.remove();
        continue;
      }

      for (const attribute of Array.from(element.attributes)) {
        const name = attribute.name.toLowerCase();
        const value = attribute.value;
        const isEventHandler = name.startsWith('on');
        const isUnsafeHref = (name === 'href' || name === 'src') && !/^https?:/i.test(value);
        const isStyle = name === 'style';

        if (isEventHandler || isUnsafeHref || isStyle) {
          element.removeAttribute(attribute.name);
        }
      }

      if (tagName === 'a') {
        const href = element.getAttribute('href');
        if (href) {
          element.setAttribute('title', href);
        }
        element.setAttribute('target', '_blank');
        element.setAttribute('rel', 'noreferrer noopener');
      }
    }
  }

  function render() {
    renderStatus();
    renderMessageList();
    renderDetail();
  }

  function backToInbox() {
    if (!state.selectedMessageId && !state.selectedMessage) {
      return;
    }

    state.selectedMessageId = null;
    state.selectedMessage = null;
    state.preferInboxView = true;
    render();
  }

  async function copyToClipboard(value, successMessage) {
    if (!value) {
      return false;
    }

    try {
      await navigator.clipboard.writeText(value);
      setStatus(successMessage, 'success');
      return true;
    } catch {
      setStatus('Clipboard access failed.', 'error');
      return false;
    }
  }

  async function createMailbox() {
    setBusy(true);
    setStatus('Creating inbox…');
    state.preferInboxView = false;

    try {
      const domains = await listDomains();
      let lastError = null;

      for (let attempt = 0; attempt < 2; attempt += 1) {
        const credentials = createCredentials(domains[Math.floor(Math.random() * domains.length)]);

        try {
          const account = await api('/accounts', {
            method: 'POST',
            body: JSON.stringify(credentials),
          });
          const token = await api('/token', {
            method: 'POST',
            body: JSON.stringify(credentials),
          });

          invalidateAsyncState();
          state.session = {
            accountId: account.id,
            address: account.address,
            token: token.token,
            createdAt: new Date().toISOString(),
          };
          state.messages = [];
          state.selectedMessageId = null;
          state.selectedMessage = null;
          state.unreadIds = new Set();
          state.locallyReadIds = new Set();
          saveSession();
          await refreshInbox();
          let copiedAddress = false;
          if (navigator.clipboard?.writeText) {
            try {
              await navigator.clipboard.writeText(account.address);
              copiedAddress = true;
            } catch {
              // Ignore clipboard permission denials outside user gestures.
            }
          }
          setStatus(
            copiedAddress ? 'Mailbox ready — address copied.' : 'Temporary mailbox ready.',
            'success',
          );
          startPolling();
          return;
        } catch (error) {
          lastError = error;
        }
      }

      throw lastError || new Error('Could not create mailbox.');
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Could not create mailbox.', 'error');
      render();
    } finally {
      setBusy(false);
    }
  }

  function requestDiscardMailbox() {
    if (!state.session) {
      return;
    }

    if (elements.discardDialog?.showModal) {
      elements.discardDialog.showModal();
      return;
    }

    void confirmDiscardMailbox();
  }

  async function confirmDiscardMailbox() {
    if (!state.session) {
      return;
    }

    if (elements.discardDialog?.open) {
      elements.discardDialog.close();
    }

    setBusy(true);
    setStatus('Discarding mailbox…');

    try {
      try {
        await api(`/accounts/${state.session.accountId}`, { method: 'DELETE' });
      } catch {
        // Best effort.
      }

      invalidateAsyncState();
      state.session = null;
      state.messages = [];
      state.selectedMessageId = null;
      state.selectedMessage = null;
      state.unreadIds = new Set();
      state.locallyReadIds = new Set();
      state.lastCheckedAt = null;
      saveSession();
      stopPolling();
      setStatus('Mailbox discarded.', 'success');
      render();
    } finally {
      setBusy(false);
    }
  }

  async function deleteSelectedMessage() {
    const messageId = state.selectedMessageId;
    if (!state.session?.token || !messageId) {
      return;
    }

    setBusy(true);
    setStatus('Deleting message…');

    try {
      await api(`/messages/${messageId}`, { method: 'DELETE' });
      state.messages = state.messages.filter((message) => message.id !== messageId);
      state.unreadIds.delete(messageId);
      state.locallyReadIds.delete(messageId);
      state.selectedMessageId = null;
      state.selectedMessage = null;
      setStatus('Message deleted.', 'success');
      render();
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Could not delete message.', 'error');
    } finally {
      setBusy(false);
    }
  }

  async function refreshInbox() {
    if (!state.session?.token) {
      render();
      return;
    }

    if (state.refreshInboxInFlight) {
      return state.refreshInboxInFlight;
    }

    const refreshEpoch = state.inboxEpoch + 1;
    state.inboxEpoch = refreshEpoch;
    const sessionToken = state.session.token;

    let refreshPromise;
    refreshPromise = (async () => {
      setStatus('Syncing inbox…');

      try {
        const response = await api('/messages', {}, sessionToken);
        if (refreshEpoch !== state.inboxEpoch || sessionToken !== state.session?.token) {
          return;
        }

        const members = Array.isArray(response?.['hydra:member']) ? response['hydra:member'] : [];
        const summaries = members.map((item) => {
          const summary = normalizeMessageSummary(item);
          return state.locallyReadIds.has(summary.id) ? { ...summary, seen: true } : summary;
        });

        state.messages = summaries;
        state.unreadIds = new Set(
          summaries
            .filter((message) => !message.seen && !state.locallyReadIds.has(message.id))
            .map((message) => message.id),
        );
        state.lastCheckedAt = new Date().toISOString();

        const nextSelectedId =
          state.selectedMessageId &&
          summaries.some((message) => message.id === state.selectedMessageId)
            ? state.selectedMessageId
            : !state.preferInboxView
              ? summaries[0]?.id || null
              : null;

        state.selectedMessageId = nextSelectedId;
        if (nextSelectedId) {
          await openMessage(nextSelectedId, { silent: true, expectedInboxEpoch: refreshEpoch });
          if (refreshEpoch !== state.inboxEpoch || sessionToken !== state.session?.token) {
            return;
          }
        } else {
          state.selectedMessage = null;
          render();
        }

        setStatus('Inbox synced.', 'success');
      } catch (error) {
        if (refreshEpoch !== state.inboxEpoch || sessionToken !== state.session?.token) {
          return;
        }

        const message = error instanceof Error ? error.message : 'Could not refresh inbox.';
        setStatus(message, 'error');
        if (/401|token|jwt|unauthorized/i.test(message)) {
          invalidateAsyncState();
          state.session = null;
          state.messages = [];
          state.selectedMessage = null;
          state.selectedMessageId = null;
          state.unreadIds = new Set();
          state.locallyReadIds = new Set();
          state.lastCheckedAt = null;
          saveSession();
          stopPolling();
          render();
        }
      } finally {
        if (state.refreshInboxInFlight === refreshPromise) {
          state.refreshInboxInFlight = null;
        }
      }
    })();

    state.refreshInboxInFlight = refreshPromise;
    return refreshPromise;
  }

  async function openMessage(messageId, options = {}) {
    if (!state.session?.token) {
      return;
    }

    if (options.expectedInboxEpoch != null && options.expectedInboxEpoch !== state.inboxEpoch) {
      return;
    }

    const messageEpoch = state.messageEpoch + 1;
    state.messageEpoch = messageEpoch;
    const sessionToken = state.session.token;

    state.preferInboxView = false;

    if (!options.silent) {
      setStatus('Loading message…');
      setBusy(true);
    }

    try {
      const response = await api(`/messages/${messageId}`, {}, sessionToken);
      if (
        messageEpoch !== state.messageEpoch ||
        sessionToken !== state.session?.token ||
        (options.expectedInboxEpoch != null && options.expectedInboxEpoch !== state.inboxEpoch)
      ) {
        return;
      }

      const summary = normalizeMessageSummary(response);
      state.locallyReadIds.add(messageId);
      state.bodyMode = 'formatted';
      state.selectedMessageId = messageId;
      state.selectedMessage = {
        ...summary,
        to: (response.to || []).map((recipient) => recipient.address).filter(Boolean),
        text: response.text?.trim() || '',
        html: normalizeHtml(response.html),
        seen: true,
      };
      state.messages = state.messages.map((message) =>
        message.id === messageId ? { ...message, seen: true } : message,
      );
      state.unreadIds.delete(messageId);
      render();

      if (!options.silent) {
        setStatus('Message loaded.', 'success');
      }
    } catch (error) {
      if (
        messageEpoch !== state.messageEpoch ||
        sessionToken !== state.session?.token ||
        (options.expectedInboxEpoch != null && options.expectedInboxEpoch !== state.inboxEpoch)
      ) {
        return;
      }

      if (!options.silent) {
        setStatus(error instanceof Error ? error.message : 'Could not load message.', 'error');
      }
    } finally {
      if (!options.silent) {
        setBusy(false);
      }
    }
  }

  function startPolling() {
    stopPolling();
    if (document.hidden || !state.session?.token) {
      renderStatus();
      return;
    }

    state.pollTimer = window.setInterval(() => {
      void refreshInbox();
    }, POLL_INTERVAL_MS);
    renderStatus();
  }

  function stopPolling() {
    if (state.pollTimer) {
      window.clearInterval(state.pollTimer);
      state.pollTimer = null;
    }
    renderStatus();
  }

  async function handleAction(action, button) {
    if (action === 'create') {
      await createMailbox();
      return;
    }

    if (action === 'refresh') {
      await refreshInbox();
      return;
    }

    if (action === 'copy-address') {
      const ok = await copyToClipboard(state.session?.address, 'Address copied to clipboard.');
      if (ok && button) {
        const previous = button.textContent;
        button.textContent = 'Copied!';
        window.setTimeout(() => {
          button.textContent = previous;
        }, 1500);
      }
      return;
    }

    if (action === 'discard') {
      requestDiscardMailbox();
      return;
    }

    if (action === 'delete-message') {
      await deleteSelectedMessage();
    }
  }

  elements.messageList?.addEventListener('click', (event) => {
    const target = event.target.closest('[data-message-id]');
    const messageId = target?.dataset.messageId;
    if (messageId) {
      void openMessage(messageId);
    }
  });

  document.querySelectorAll('[data-action]').forEach((button) => {
    button.addEventListener('click', () => {
      void handleAction(button.dataset.action, button);
    });
  });

  elements.discardCancel?.addEventListener('click', () => {
    elements.discardDialog?.close();
  });

  elements.discardConfirm?.addEventListener('click', () => {
    void confirmDiscardMailbox();
  });

  elements.detailBack?.addEventListener('click', backToInbox);

  elements.inboxSearch?.addEventListener('input', (event) => {
    state.searchQuery = event.target.value;
    renderStatus();
    renderMessageList();
  });

  elements.inboxSearchClear?.addEventListener('click', () => {
    state.searchQuery = '';
    if (elements.inboxSearch) {
      elements.inboxSearch.value = '';
      elements.inboxSearch.focus();
    }
    renderStatus();
    renderMessageList();
  });

  elements.inboxFilterButtons?.forEach((button) => {
    button.addEventListener('click', () => {
      state.inboxFilter = button.dataset.inboxFilter === 'unread' ? 'unread' : 'all';
      renderStatus();
      renderMessageList();
    });
  });

  elements.detailModeButtons?.forEach((button) => {
    button.addEventListener('click', () => {
      state.bodyMode = button.dataset.bodyMode === 'plain' ? 'plain' : 'formatted';
      renderDetail();
    });
  });

  window.addEventListener('keydown', (event) => {
    if (elements.discardDialog?.open || event.metaKey || event.ctrlKey || event.altKey) {
      return;
    }

    const target = event.target;
    const isTyping =
      target instanceof HTMLElement &&
      (target.tagName === 'INPUT' ||
        target.tagName === 'TEXTAREA' ||
        target.tagName === 'SELECT' ||
        target.isContentEditable);

    if (event.key === 'Escape') {
      if (state.searchQuery) {
        event.preventDefault();
        state.searchQuery = '';
        if (elements.inboxSearch) {
          elements.inboxSearch.value = '';
          elements.inboxSearch.blur();
        }
        renderStatus();
        renderMessageList();
        return;
      }
      if (state.isMobileLayout && state.selectedMessage) {
        event.preventDefault();
        backToInbox();
      }
      return;
    }

    if (isTyping) {
      return;
    }

    if (event.key === '/' && state.messages.length > 0) {
      event.preventDefault();
      elements.inboxSearch?.focus();
      return;
    }

    if (state.busy) {
      return;
    }

    const visibleMessages = getFilteredMessages();
    if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && visibleMessages.length > 0) {
      event.preventDefault();
      const currentIndex = visibleMessages.findIndex(
        (message) => message.id === state.selectedMessageId,
      );
      const delta = event.key === 'ArrowDown' ? 1 : -1;
      const nextIndex =
        currentIndex === -1
          ? delta > 0
            ? 0
            : visibleMessages.length - 1
          : (currentIndex + delta + visibleMessages.length) % visibleMessages.length;
      const targetMessage = visibleMessages[nextIndex];
      if (targetMessage) {
        void openMessage(targetMessage.id);
      }
      return;
    }

    if (!state.session?.token) {
      return;
    }

    const key = event.key.toLowerCase();
    if (key === 'r') {
      event.preventDefault();
      void refreshInbox();
    } else if (key === 'c') {
      event.preventDefault();
      void copyToClipboard(state.session?.address, 'Address copied to clipboard.');
    }
  });

  const handleMobileMediaChange = () => {
    state.isMobileLayout = mobileMedia.matches;
    renderLayout();
  };

  if (typeof mobileMedia.addEventListener === 'function') {
    mobileMedia.addEventListener('change', handleMobileMediaChange);
  } else if (typeof mobileMedia.addListener === 'function') {
    mobileMedia.addListener(handleMobileMediaChange);
  }

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      stopPolling();
      return;
    }

    startPolling();
    if (state.session?.token) {
      void refreshInbox();
    }
  });

  render();

  if (state.session?.token) {
    setStatus('Restoring mailbox…');
    startPolling();
    void refreshInbox();
  }
})();
