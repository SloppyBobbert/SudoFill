import { createElement, useMemo } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { BadgeCheck, Check, Copy, ExternalLink, KeyRound } from 'lucide-react';

import { copyTextToClipboard, useCopiedFlash } from './mailbox-shared';
import type { MailboxLink, MailboxMessageDetail, MailboxVerificationCode } from './types';

const LINK_URL_PATTERN = /https?:\/\/[^\s"'<>]+/gi;

const BLOCK_TAG_CLASSNAMES: Record<string, string> = {
  blockquote: 'my-3 border-l-2 border-border pl-3.5 text-ink-muted',
  code: 'rounded bg-surface-raised px-1.5 py-0.5 font-mono text-[0.85em] text-ink',
  h1: 'my-3 text-lg font-semibold leading-tight text-ink',
  h2: 'my-3 text-base font-semibold leading-tight text-ink',
  h3: 'my-3 text-sm font-semibold leading-tight text-ink',
  h4: 'my-3 text-sm font-semibold leading-tight text-ink',
  h5: 'my-3 text-xs font-semibold leading-tight text-ink',
  h6: 'my-3 text-xs font-semibold uppercase tracking-wider text-ink-muted',
  hr: 'my-4 border-border-dim',
  li: 'my-1',
  ol: 'my-3 ml-5 list-decimal space-y-1',
  p: 'mb-3 last:mb-0',
  pre: 'my-3 overflow-x-auto rounded-lg border border-border-dim bg-surface-raised px-3 py-2.5 font-mono text-xs leading-6 text-ink-secondary',
  table: 'my-3 w-full table-fixed border-collapse text-left text-xs',
  td: 'border border-border-dim px-2.5 py-2 align-top break-words',
  th: 'border border-border-dim bg-surface-raised px-2.5 py-2 align-top font-semibold text-ink break-words',
  ul: 'my-3 ml-5 list-disc space-y-1',
};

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

const SAFE_STYLE_PROPERTIES = new Set([
  'border',
  'border-bottom',
  'border-bottom-color',
  'border-bottom-style',
  'border-bottom-width',
  'border-color',
  'border-left',
  'border-radius',
  'border-right',
  'border-top',
  'display',
  'font-size',
  'font-style',
  'font-weight',
  'letter-spacing',
  'line-height',
  'margin',
  'margin-bottom',
  'margin-top',
  'max-width',
  'padding',
  'padding-bottom',
  'padding-left',
  'padding-right',
  'padding-top',
  'text-align',
  'text-decoration',
  'vertical-align',
  'white-space',
]);

function countCharacter(value: string, character: string) {
  return [...value].filter((candidate) => candidate === character).length;
}

function trimTrailingLinkPunctuation(url: string) {
  let trimmed = url.replace(/[,.]+$/, '');

  while (trimmed.endsWith(')')) {
    const openingParentheses = countCharacter(trimmed, '(');
    const closingParentheses = countCharacter(trimmed, ')');

    if (closingParentheses <= openingParentheses) {
      break;
    }

    trimmed = trimmed.slice(0, -1).replace(/[,.]+$/, '');
  }

  return trimmed;
}

function normalizeHost(url: string) {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

function sanitizeUrl(url: string) {
  try {
    const parsed = new URL(
      url,
      typeof window !== 'undefined' ? window.location.href : 'https://example.invalid',
    );
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed.href : null;
  } catch {
    return null;
  }
}

function sanitizeInlineStyle(styleText: string): CSSProperties | undefined {
  const style: Record<string, string> = {};

  for (const declaration of styleText.split(';')) {
    const [rawProperty = '', ...rawValueParts] = declaration.split(':');
    const property = rawProperty.trim().toLowerCase();
    const value = rawValueParts.join(':').trim();

    if (!property || !value || !SAFE_STYLE_PROPERTIES.has(property)) {
      continue;
    }

    if (/url\s*\(|expression\s*\(|javascript:/i.test(value)) {
      continue;
    }

    const camelProperty = property.replace(/-([a-z])/g, (_, letter: string) =>
      letter.toUpperCase(),
    );
    style[camelProperty] = value;
  }

  return Object.keys(style).length > 0 ? (style as unknown as CSSProperties) : undefined;
}

function getElementClassName(tagName: string) {
  return BLOCK_TAG_CLASSNAMES[tagName] ?? '';
}

function renderTextWithLinks(value: string, onOpenLink: (url: string) => void) {
  const nodes: ReactNode[] = [];
  let lastIndex = 0;

  for (const match of value.matchAll(new RegExp(LINK_URL_PATTERN))) {
    const matchIndex = match.index ?? 0;
    const rawUrl = match[0] ?? '';
    const matchedUrl = trimTrailingLinkPunctuation(rawUrl);
    const trailingPunctuation = rawUrl.slice(matchedUrl.length);

    if (matchIndex > lastIndex) {
      nodes.push(value.slice(lastIndex, matchIndex));
    }

    nodes.push(
      <a
        key={`${matchIndex}-${matchedUrl}`}
        className='break-all text-accent underline decoration-accent/40 underline-offset-2 transition-colors hover:decoration-accent'
        href={matchedUrl}
        onClick={(event) => {
          event.preventDefault();
          onOpenLink(matchedUrl);
        }}
        rel='noreferrer noopener'
        title={matchedUrl}
      >
        {matchedUrl}
      </a>,
    );

    if (trailingPunctuation) {
      nodes.push(trailingPunctuation);
    }

    lastIndex = matchIndex + rawUrl.length;
  }

  if (lastIndex < value.length) {
    nodes.push(value.slice(lastIndex));
  }

  return nodes;
}

function renderEmailNode(node: Node, key: string, onOpenLink: (url: string) => void): ReactNode {
  if (node.nodeType === Node.TEXT_NODE) {
    return renderTextWithLinks(node.textContent ?? '', onOpenLink);
  }

  if (node.nodeType !== Node.ELEMENT_NODE) {
    return null;
  }

  const element = node as Element;
  const tagName = element.tagName.toLowerCase();

  if (BLOCKED_HTML_TAGS.has(tagName)) {
    return null;
  }

  const children = Array.from(element.childNodes).map((child, index) =>
    renderEmailNode(child, `${key}.${index}`, onOpenLink),
  );

  if (tagName === 'br') {
    return <br key={key} />;
  }

  if (tagName === 'a') {
    const href = sanitizeUrl(element.getAttribute('href') ?? '');

    if (!href) {
      return <span key={key}>{children}</span>;
    }

    return (
      <a
        key={key}
        className='break-words text-accent underline decoration-accent/40 underline-offset-2 transition-colors hover:decoration-accent'
        href={href}
        onClick={(event) => {
          event.preventDefault();
          onOpenLink(href);
        }}
        rel='noreferrer noopener'
        title={href}
      >
        {children}
      </a>
    );
  }

  const props: { className?: string; style?: CSSProperties } = {};
  const className = getElementClassName(tagName);

  if (className) {
    props.className = className;
  }

  const inlineStyle = element.getAttribute('style');
  if (inlineStyle) {
    props.style = sanitizeInlineStyle(inlineStyle);
  }

  const align = element.getAttribute('align');
  if (align && !props.style) {
    props.style = { textAlign: align as CSSProperties['textAlign'] };
  } else if (align) {
    props.style = { ...props.style, textAlign: align as CSSProperties['textAlign'] };
  }

  if (
    tagName === 'span' ||
    tagName === 'div' ||
    tagName === 'section' ||
    tagName === 'article' ||
    tagName === 'header' ||
    tagName === 'footer' ||
    tagName === 'main' ||
    tagName === 'aside' ||
    tagName === 'nav' ||
    tagName === 'center' ||
    tagName === 'small' ||
    tagName === 'strong' ||
    tagName === 'b' ||
    tagName === 'em' ||
    tagName === 'i' ||
    tagName === 'u' ||
    tagName === 's' ||
    tagName === 'del' ||
    tagName === 'sup' ||
    tagName === 'sub' ||
    tagName === 'font' ||
    tagName === 'p' ||
    tagName === 'blockquote' ||
    tagName === 'pre' ||
    tagName === 'code' ||
    tagName === 'ul' ||
    tagName === 'ol' ||
    tagName === 'li' ||
    tagName === 'table' ||
    tagName === 'thead' ||
    tagName === 'tbody' ||
    tagName === 'tfoot' ||
    tagName === 'tr' ||
    tagName === 'th' ||
    tagName === 'td' ||
    tagName === 'h1' ||
    tagName === 'h2' ||
    tagName === 'h3' ||
    tagName === 'h4' ||
    tagName === 'h5' ||
    tagName === 'h6' ||
    tagName === 'hr'
  ) {
    return createElement(tagName, { key, ...props }, tagName === 'hr' ? null : children);
  }

  return <span key={key}>{children}</span>;
}

function hasMeaningfulRenderedContent(node: Node): boolean {
  if (node.nodeType === Node.TEXT_NODE) {
    return (node.textContent ?? '').trim().length > 0;
  }

  if (node.nodeType !== Node.ELEMENT_NODE) {
    return false;
  }

  const element = node as Element;
  const tagName = element.tagName.toLowerCase();

  if (BLOCKED_HTML_TAGS.has(tagName)) {
    return false;
  }

  return Array.from(element.childNodes).some(hasMeaningfulRenderedContent);
}

function renderSanitizedHtml(html: string, onOpenLink: (url: string) => void) {
  if (typeof DOMParser === 'undefined') {
    return [];
  }

  const document = new DOMParser().parseFromString(html, 'text/html');
  const nodes = Array.from(document.body.childNodes);

  if (!nodes.some(hasMeaningfulRenderedContent)) {
    return [];
  }

  return nodes.map((node, index) => renderEmailNode(node, `html-${index}`, onOpenLink));
}

function CopyableCode({ code, label }: { code: string; label?: string }) {
  const { copied, flash } = useCopiedFlash();

  async function handleCopy() {
    try {
      await copyTextToClipboard(code);
      flash();
    } catch {
      // ignore clipboard errors
    }
  }

  return (
    <button
      className='group flex w-full cursor-pointer items-center justify-between gap-3 rounded-lg border border-border bg-surface-raised px-3 py-2.5 text-left transition-colors hover:border-border hover:bg-surface-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent'
      onClick={() => void handleCopy()}
      type='button'
    >
      <div className='min-w-0'>
        <p className='text-[10px] font-medium uppercase tracking-wider text-ink-muted'>
          {label || 'Code'}
        </p>
        <p className='mt-0.5 break-all font-mono text-base font-semibold tracking-wider text-ink tabular-nums'>
          {code}
        </p>
      </div>
      <span
        className={`inline-flex shrink-0 items-center gap-1 rounded-md border px-2 py-1 text-xs font-medium transition-colors ${
          copied
            ? 'border-success-border bg-success-bg text-success'
            : 'border-border bg-surface text-ink-secondary group-hover:text-ink'
        }`}
      >
        {copied ? <Check className='h-3 w-3' /> : <Copy className='h-3 w-3' />}
        {copied ? 'Copied' : 'Copy'}
      </span>
    </button>
  );
}

function FillableCode({
  code,
  label,
  onFillCode,
  fillContext,
}: {
  code: string;
  label?: string;
  onFillCode: (
    code: string,
    context?: { preferredUrl?: string; preferredHostname?: string },
  ) => void;
  fillContext?: { preferredUrl?: string; preferredHostname?: string };
}) {
  const { copied, flash } = useCopiedFlash();

  async function handleCopy() {
    try {
      await copyTextToClipboard(code);
      flash();
    } catch {
      // ignore clipboard errors
    }
  }

  return (
    <div className='flex items-stretch gap-1.5'>
      <button
        className='group flex min-w-0 flex-1 cursor-pointer items-center justify-between gap-2.5 rounded-lg border border-border bg-surface-raised px-3 py-2 text-left transition-colors hover:bg-surface-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent'
        onClick={() => void handleCopy()}
        type='button'
      >
        <div className='min-w-0'>
          <p className='text-[10px] font-medium uppercase tracking-wider text-ink-muted'>
            {label || 'Code'}
          </p>
          <p className='mt-0.5 break-all font-mono text-base font-semibold tracking-wider text-ink tabular-nums'>
            {code}
          </p>
        </div>
        <span
          className={`inline-flex shrink-0 items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium transition-colors ${
            copied
              ? 'border-success-border bg-success-bg text-success'
              : 'border-border bg-surface text-ink-secondary group-hover:text-ink'
          }`}
        >
          {copied ? <Check className='h-3 w-3' /> : <Copy className='h-3 w-3' />}
          {copied ? 'Copied' : 'Copy'}
        </span>
      </button>

      <button
        className='inline-flex shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-accent/30 bg-accent-bg px-3 py-2 text-xs font-semibold text-accent transition-colors hover:border-accent/50 hover:bg-accent-bg-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent'
        onClick={() => onFillCode(code, fillContext)}
        type='button'
      >
        <KeyRound className='h-3.5 w-3.5' />
        Fill
      </button>
    </div>
  );
}

function LinkAction({
  link,
  onOpenLink,
}: {
  link: MailboxLink;
  onOpenLink: (url: string) => void;
}) {
  const host = normalizeHost(link.url);

  return (
    <button
      className='group flex w-full cursor-pointer items-center gap-3 rounded-lg border border-accent/30 bg-accent-bg px-3 py-2.5 text-left transition-colors hover:border-accent/50 hover:bg-accent-bg-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent'
      onClick={() => onOpenLink(link.url)}
      type='button'
    >
      <span className='inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-accent text-white'>
        <ExternalLink className='h-4 w-4' />
      </span>
      <span className='min-w-0 flex-1'>
        <span className='block break-words text-sm font-semibold leading-snug text-ink'>
          {link.label}
        </span>
        {host && <span className='mt-0.5 block truncate text-xs text-ink-secondary'>{host}</span>}
      </span>
    </button>
  );
}

function SecondaryCodeChip({ code }: { code: MailboxVerificationCode }) {
  const { copied, flash } = useCopiedFlash();

  async function handleCopy() {
    try {
      await copyTextToClipboard(code.code);
      flash();
    } catch {
      // ignore clipboard errors
    }
  }

  return (
    <button
      className={`inline-flex cursor-pointer items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
        copied
          ? 'border-success-border bg-success-bg text-success'
          : 'border-border bg-surface-raised text-ink-secondary hover:bg-surface-hover hover:text-ink'
      }`}
      onClick={() => void handleCopy()}
      type='button'
    >
      {copied ? <Check className='h-3 w-3' /> : <KeyRound className='h-3 w-3' />}
      <span>{copied ? `Copied ${code.code}` : `${code.label}: ${code.code}`}</span>
    </button>
  );
}

function secondaryCodeKey(code: MailboxVerificationCode) {
  return `${code.code}::${code.label}`;
}

export function MailboxVerificationActions({
  verification,
  onOpenLink,
  onFillCode,
}: {
  verification: MailboxMessageDetail['verification'];
  onOpenLink: (url: string) => void;
  onFillCode?: (
    code: string,
    context?: { preferredUrl?: string; preferredHostname?: string },
  ) => void;
}) {
  const bestLink = verification.bestLink;
  const bestCode = verification.bestCode;

  const secondaryCodes = verification.codeCandidates.filter((code) => code.code !== bestCode?.code);
  const hasPrimaryAction = Boolean(bestLink || bestCode);

  if (!bestLink && !bestCode && secondaryCodes.length === 0) {
    return null;
  }

  return (
    <div className='border-b border-border-dim bg-surface/60 px-4 py-3.5'>
      <div className='flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-ink-muted'>
        <BadgeCheck className='h-3.5 w-3.5 text-accent' />
        <span>Recommended actions</span>
      </div>

      {hasPrimaryAction && (
        <div className='mt-2.5 grid gap-2.5 @lg:grid-cols-2 lg:grid-cols-2'>
          {bestLink ? (
            <div className={bestCode ? '' : 'lg:col-span-2'}>
              <LinkAction link={bestLink} onOpenLink={onOpenLink} />
            </div>
          ) : null}

          {bestCode ? (
            <div className={bestLink ? '' : 'lg:col-span-2'}>
              {onFillCode ? (
                <FillableCode
                  code={bestCode.code}
                  fillContext={
                    bestLink
                      ? {
                          preferredUrl: bestLink.url,
                          preferredHostname: normalizeHost(bestLink.url),
                        }
                      : undefined
                  }
                  label={bestCode.label}
                  onFillCode={onFillCode}
                />
              ) : (
                <CopyableCode code={bestCode.code} label={bestCode.label} />
              )}
            </div>
          ) : null}
        </div>
      )}

      {secondaryCodes.length > 0 && (
        <div className='mt-3 border-t border-border-dim pt-2.5'>
          <p className='text-[10px] font-medium uppercase tracking-wider text-ink-muted'>
            Secondary actions
          </p>

          <div className='mt-2 flex flex-wrap gap-1.5'>
            {secondaryCodes.map((code) => (
              <SecondaryCodeChip key={secondaryCodeKey(code)} code={code} />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export function MailboxMessageBody({
  message,
  onOpenLink,
  mode = 'formatted',
}: {
  message: Pick<MailboxMessageDetail, 'text' | 'html'>;
  onOpenLink: (url: string) => void;
  mode?: 'formatted' | 'plain';
}) {
  const htmlContent = useMemo(
    () =>
      mode === 'formatted' && message.html ? renderSanitizedHtml(message.html, onOpenLink) : [],
    [message.html, mode, onOpenLink],
  );

  if (mode === 'formatted' && htmlContent.length > 0) {
    return <div className='space-y-1 break-words'>{htmlContent}</div>;
  }

  if (message.text) {
    return (
      <div className='whitespace-pre-wrap break-words font-sans'>
        {renderTextWithLinks(message.text, onOpenLink)}
      </div>
    );
  }

  return <p className='text-ink-muted'>No readable body.</p>;
}

export { renderSanitizedHtml, renderTextWithLinks };
