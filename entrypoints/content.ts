import type {
  AutofillContentRequest,
  AutofillContentResponse,
  AutofillUndoRequest,
  AutofillUndoResponse,
  GeneratedProfile,
} from '../src/features/autofill/types';
import { fillProfile, undoLastFill } from '../src/features/autofill/content';
import { fillVerificationCode } from '../src/features/email/verification-code-fill';
import type { VerificationPopupPayload } from '../src/features/email/verification-popup';
import type { VerificationContentCommand } from '../src/features/email/types';
import { getWebExtensionApi } from '../src/lib/webext';

type VerificationPopupRequest = {
  type: 'verification:show-popup';
  payload: VerificationPopupPayload;
};

let activePopupDismiss: (() => void) | null = null;

function isGeneratedProfile(value: unknown): value is GeneratedProfile {
  if (!value || typeof value !== 'object') {
    return false;
  }

  const profile = value as Record<string, unknown>;

  return [
    'firstName',
    'lastName',
    'fullName',
    'email',
    'phone',
    'sex',
    'birthDateIso',
    'birthDay',
    'birthMonth',
    'birthYear',
    'addressLine1',
    'addressLine2',
    'city',
    'state',
    'stateName',
    'postalCode',
  ].every((key) => typeof profile[key] === 'string');
}

export default defineContentScript({
  matches: ['https://*/*'],
  main() {
    getWebExtensionApi().runtime.onMessage.addListener(
      (
        message:
          | AutofillContentRequest
          | AutofillUndoRequest
          | VerificationPopupRequest
          | VerificationContentCommand,
        _sender,
        sendResponse: (
          response:
            | AutofillContentResponse
            | AutofillUndoResponse
            | { ok: boolean; error?: string },
        ) => void,
      ) => {
        if (message.type === 'verification:fill-code') {
          const didFill = fillVerificationCode(message.code);
          sendResponse({ ok: didFill });
          return true;
        }

        if (message.type === 'autofill:undo') {
          sendResponse(undoLastFill());
          return true;
        }

        if (message.type !== 'autofill:fill-profile') {
          if (message.type !== 'verification:show-popup') {
            return false;
          }

          void showVerificationPopup(message.payload)
            .then(() => sendResponse({ ok: true }))
            .catch((error) => {
              console.error('showVerificationPopup failed', error);
              sendResponse({
                ok: false,
                error: error instanceof Error ? error.message : String(error),
              });
            });
          return true;
        }

        if (!isGeneratedProfile(message.profile)) {
          sendResponse({
            ok: false,
            filledCount: 0,
            fields: [],
            error: 'Malformed autofill profile payload.',
            reason: 'payload',
          });
          return true;
        }

        void (async () => {
          try {
            sendResponse(await fillProfile(message.profile));
          } catch (error) {
            sendResponse({
              ok: false,
              filledCount: 0,
              fields: [],
              error: error instanceof Error ? error.message : 'Autofill failed on this page.',
              reason: 'runtime',
            });
          }
        })();
        return true;
      },
    );
  },
});

async function showVerificationPopup(payload: VerificationPopupPayload) {
  activePopupDismiss?.();
  document.getElementById('sudofill-verification-popup')?.remove();

  const host = document.documentElement;
  const rootHost = document.createElement('div');
  rootHost.id = 'sudofill-verification-popup';
  rootHost.style.all = 'initial';
  rootHost.style.position = 'fixed';
  rootHost.style.top = '16px';
  rootHost.style.right = '16px';
  rootHost.style.left = 'auto';
  rootHost.style.width = 'min(360px, calc(100vw - 32px))';
  rootHost.style.zIndex = '2147483647';

  const shadow = rootHost.attachShadow({ mode: 'open' });
  const container = document.createElement('div');
  container.innerHTML = `
    <style>
      :host, * { box-sizing: border-box; }
      :host {
        color: #f4f4f5;
        font-family: -apple-system, BlinkMacSystemFont, 'Inter', 'Segoe UI', system-ui, sans-serif;
      }
      @keyframes sf-toast-in {
        from { opacity: 0; transform: translateY(-6px); }
        to { opacity: 1; transform: translateY(0); }
      }
      .card {
        overflow: hidden;
        border: 1px solid #27272a;
        border-radius: 12px;
        background: #111114;
        box-shadow: 0 20px 48px rgba(0, 0, 0, 0.55), 0 0 0 1px rgba(255, 255, 255, 0.03);
        animation: sf-toast-in 160ms ease-out both;
      }
      @media (prefers-reduced-motion: reduce) {
        .card { animation: none; }
      }
      .shell { padding: 14px; }
      .top { display: flex; justify-content: space-between; gap: 12px; align-items: flex-start; }
      .meta { min-width: 0; flex: 1; }
      .badge-row { display: flex; align-items: center; gap: 6px; }
      .badge-dot {
        width: 6px;
        height: 6px;
        border-radius: 999px;
        background: #e5484d;
        flex: 0 0 auto;
      }
      .sender {
        font-size: 11px;
        font-weight: 600;
        letter-spacing: 0.06em;
        text-transform: uppercase;
        color: #a1a1aa;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .subject {
        margin-top: 6px;
        font-size: 14px;
        line-height: 1.35;
        font-weight: 600;
        color: #f4f4f5;
        word-break: break-word;
      }
      .actions { display: grid; gap: 8px; margin-top: 12px; }
      button, a {
        appearance: none;
        border: 0;
        border-radius: 8px;
        font-family: inherit;
        font-size: 12px;
        font-weight: 600;
        padding: 8px 12px;
        cursor: pointer;
        text-decoration: none;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        transition: background-color 140ms ease, border-color 140ms ease, color 140ms ease;
      }
      button:focus-visible, a:focus-visible {
        outline: 2px solid #e5484d;
        outline-offset: 2px;
      }
      .primary {
        background: #e5484d;
        color: #ffffff;
      }
      .primary:hover { background: #dc3e42; }
      .secondary {
        background: #18181b;
        color: #f4f4f5;
        border: 1px solid #2a2a32;
      }
      .secondary:hover {
        border-color: #3f3f46;
        background: #222228;
      }
      .secondary.is-copied {
        border-color: rgba(52, 211, 153, 0.4);
        background: rgba(52, 211, 153, 0.12);
        color: #34d399;
      }
      .dismiss {
        width: 28px;
        height: 28px;
        border-radius: 8px;
        background: #18181b;
        border: 1px solid #27272a;
        color: #a1a1aa;
        padding: 0;
        font-size: 16px;
        line-height: 1;
        flex: 0 0 auto;
      }
      .dismiss:hover {
        border-color: #3f3f46;
        color: #f4f4f5;
        background: #222228;
      }
      .code {
        margin-top: 10px;
        display: flex;
        justify-content: space-between;
        gap: 10px;
        align-items: center;
        padding: 10px 12px;
        border-radius: 10px;
        border: 1px solid #27272a;
        background: #18181b;
      }
      .codeMeta { min-width: 0; }
      .codeLabel {
        font-size: 10px;
        font-weight: 600;
        letter-spacing: 0.1em;
        text-transform: uppercase;
        color: #71717a;
      }
      .codeValue {
        margin-top: 3px;
        font-family: 'SF Mono', ui-monospace, SFMono-Regular, Menlo, monospace;
        font-size: 17px;
        font-weight: 600;
        letter-spacing: 0.06em;
        font-variant-numeric: tabular-nums;
        color: #f4f4f5;
        word-break: break-word;
      }
      .codeActions { display: flex; gap: 6px; flex-shrink: 0; }
      .hint {
        margin-top: 8px;
        font-size: 11px;
        line-height: 1.4;
        color: #fbbf24;
      }
    </style>
    <div class="card" role="dialog" aria-label="SudoFill verification assist">
      <div class="shell">
        <div class="top">
          <div class="meta">
            <div class="badge-row">
              <span class="badge-dot" aria-hidden="true"></span>
              <div class="sender"></div>
            </div>
            <div class="subject"></div>
          </div>
          <button class="dismiss" type="button" aria-label="Dismiss">×</button>
        </div>
        <div class="actions"></div>
        <div class="code" hidden>
          <div class="codeMeta">
            <div class="codeLabel"></div>
            <div class="codeValue"></div>
          </div>
          <div class="codeActions">
            <button class="secondary fill" type="button">Use code</button>
            <button class="secondary copy" type="button">Copy</button>
          </div>
        </div>
        <div class="hint" hidden></div>
      </div>
    </div>`;
  shadow.appendChild(container);
  host.appendChild(rootHost);

  let copyTimeout: number | null = null;
  const dismiss = () => {
    if (copyTimeout !== null) {
      window.clearTimeout(copyTimeout);
      copyTimeout = null;
    }
    window.removeEventListener('keydown', handleKeyDown);
    if (activePopupDismiss === dismiss) {
      activePopupDismiss = null;
    }
    rootHost.remove();
  };

  function handleKeyDown(event: KeyboardEvent) {
    if (event.key === 'Escape') {
      dismiss();
    }
  }

  activePopupDismiss = dismiss;
  window.addEventListener('keydown', handleKeyDown);

  shadow.querySelector('.sender')!.textContent = payload.senderLabel;
  shadow.querySelector('.subject')!.textContent = payload.subject;

  const actions = shadow.querySelector('.actions') as HTMLElement;
  const hint = shadow.querySelector('.hint') as HTMLElement;

  if (payload.link) {
    const link = document.createElement('a');
    link.className = 'primary';
    link.textContent = payload.link.label;
    link.href = payload.link.url;
    link.addEventListener('click', (event) => {
      event.preventDefault();
      void getWebExtensionApi()
        .runtime.sendMessage({ type: 'mailbox:open-link', url: payload.link?.url })
        .catch(() => {
          window.open(payload.link?.url, '_blank', 'noopener,noreferrer');
        });
      dismiss();
    });
    actions.appendChild(link);
  } else {
    actions.hidden = true;
  }

  if (payload.code) {
    const codeRow = shadow.querySelector('.code') as HTMLElement;
    codeRow.hidden = false;
    shadow.querySelector('.codeLabel')!.textContent = payload.code.label;
    shadow.querySelector('.codeValue')!.textContent = payload.code.code;

    shadow.querySelector('.fill')!.addEventListener('click', () => {
      const didFill = fillVerificationCode(payload.code!.code);
      if (didFill) {
        dismiss();
        return;
      }

      hint.textContent = 'No code input detected on this page — use Copy instead.';
      hint.hidden = false;
    });

    const copyButton = shadow.querySelector('.copy') as HTMLButtonElement;
    copyButton.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(payload.code!.code);
        copyButton.textContent = 'Copied!';
        copyButton.classList.add('is-copied');
        if (copyTimeout !== null) {
          window.clearTimeout(copyTimeout);
        }
        copyTimeout = window.setTimeout(() => {
          copyButton.textContent = 'Copy';
          copyButton.classList.remove('is-copied');
          copyTimeout = null;
        }, 1500);
      } catch {
        hint.textContent = 'Could not access clipboard on this page.';
        hint.hidden = false;
      }
    });
  }

  shadow.querySelector('.dismiss')!.addEventListener('click', dismiss);
}
