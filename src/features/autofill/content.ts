import { prioritizeDobValues, resolveAutofillMatch, sexValues } from './matching';
import type { AutofillContentResponse, AutofillUndoResponse, GeneratedProfile } from './types';

type FillableElement = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;
const FILLABLE_SELECTOR = 'input, select, textarea';

const SIGN_UP_CUES = ['sign up', 'signup', 'create account', 'register', 'join', 'get started'];
const ACCOUNT_CUES = ['create profile', 'new customer', 'new account'];
const LOGIN_CUES = ['sign in', 'signin', 'log in', 'login'];
const PASSWORD_SETUP_CUES = [
  'set your password',
  'set password',
  'create password',
  'choose password',
  'confirm password',
];
const PASSWORD_RESET_CUES = [
  'reset password',
  'forgot password',
  'recover account',
  'recovery code',
  'reset your password',
  'change password',
  'update password',
];
const EMAIL_FIRST_AUTH_SUBMIT_CUES = ['next', 'continue'];
const EMAIL_FIRST_AUTH_CONTEXT_CUES = [
  'stay logged in',
  'remember me',
  'keep me logged in',
  'keep me signed in',
];
const NON_SIGNUP_ACCOUNT_CUES = [
  'my account',
  'account details',
  'profile',
  'settings',
  'preferences',
];
const LOW_INTENT_CUES = [
  'search',
  'subscribe',
  'newsletter',
  'contact us',
  'contact sales',
  'support',
  'checkout',
  'shipping',
  'billing',
  'payment',
  'delivery',
  'request demo',
  'request a demo',
  'book demo',
  'book a demo',
  'schedule demo',
  'schedule a demo',
  'talk to sales',
  'speak to sales',
  'sales demo',
  'request pricing',
];

const FIELD_WEIGHTS: Partial<Record<keyof GeneratedProfile, number>> = {
  email: 8,
  fullName: 7,
  businessName: 6,
  firstName: 5,
  lastName: 5,
  birthDateIso: 3,
  birthDay: 2,
  birthMonth: 2,
  birthYear: 2,
  sex: 1,
  addressLine1: 2,
  addressLine2: 1,
  city: 2,
  country: 2,
  state: 2,
  postalCode: 2,
};

export function isFillableElement(element: Element): element is FillableElement {
  return (
    element instanceof HTMLInputElement ||
    element instanceof HTMLSelectElement ||
    element instanceof HTMLTextAreaElement
  );
}

function getAssociatedForm(element: Element) {
  return isFillableElement(element) ? element.form : null;
}

function getActiveForm(doc: Document) {
  const activeElement = doc.activeElement;
  return activeElement ? getAssociatedForm(activeElement) : null;
}

function getReferencedText(element: Element, attribute: 'aria-labelledby' | 'aria-describedby') {
  const ids = element
    .getAttribute(attribute)
    ?.split(/\s+/)
    .map((id) => id.trim())
    .filter(Boolean);

  if (!ids?.length) return '';

  return ids
    .map((id) => element.ownerDocument.getElementById(id)?.textContent ?? '')
    .join(' ')
    .trim();
}

function getFieldsetLegendText(element: Element) {
  const fieldset = element.closest('fieldset');
  return fieldset?.querySelector('legend')?.textContent?.trim() ?? '';
}

function normalizeLooseText(text: string | null | undefined) {
  return (text ?? '').replace(/\s+/g, ' ').trim();
}

function normalizeCueText(text: string | null | undefined) {
  return normalizeLooseText(text)
    .toLowerCase()
    .replace(/[-_/|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function isLikelyFieldLabelText(text: string) {
  const normalized = normalizeLooseText(text).toLowerCase();

  if (!normalized || normalized.length > 80) return false;

  return /(first|last|full|given|family|sur|mail|email|phone|mobile|birth|dob|date|day|month|year|gender|sex|address|city|state|province|country|zip|postal|name)/.test(
    normalized,
  );
}

function getStandaloneText(node: Node | null | undefined) {
  if (!node) return '';

  if (node.nodeType === Node.TEXT_NODE) {
    return normalizeLooseText(node.textContent);
  }

  if (!(node instanceof Element)) return '';
  if (node.matches('input, select, textarea, button')) return '';
  if (node.querySelector('input, select, textarea, button')) return '';

  return normalizeLooseText(node.textContent);
}

function collectNearbyLabelText(container: Element | null, blockedNode: Node | null) {
  if (!container) return '';

  if (container.querySelectorAll('input, select, textarea').length > 1) {
    return '';
  }

  const parts = [...container.childNodes]
    .filter((node) => node !== blockedNode)
    .map((node) => getStandaloneText(node))
    .filter((text) => isLikelyFieldLabelText(text));

  return [...new Set(parts)].join(' ');
}

function getNearbyLabelText(element: FillableElement) {
  const parent = element.parentElement;
  const parts = [
    getStandaloneText(element.previousSibling as Node | null),
    getStandaloneText(element.previousElementSibling),
    collectNearbyLabelText(parent, element),
    collectNearbyLabelText(parent?.parentElement ?? null, parent),
    getStandaloneText(parent?.previousElementSibling ?? null),
  ].filter((text) => isLikelyFieldLabelText(text));

  return [...new Set(parts)].join(' ');
}

function getNearbyDobGroupingText(element: FillableElement) {
  const placeholder =
    element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement
      ? element.placeholder
      : '';
  const nameLike = [
    element instanceof HTMLInputElement || element instanceof HTMLSelectElement ? element.name : '',
    element.id,
    element.getAttribute('aria-label') ?? '',
    element.getAttribute('autocomplete') ?? '',
    placeholder,
  ]
    .join(' ')
    .toLowerCase();

  if (!/(month|day|year|\bmm\b|\bdd\b|\byyyy\b)/.test(nameLike)) return '';

  const container = element.closest('div, li, section, article, fieldset');
  if (!container) return '';

  const text = [
    container.getAttribute('aria-label') ?? '',
    getReferencedText(container, 'aria-labelledby'),
  ]
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();

  return /birth|dob|date of birth|birthday/.test(text) ? text : '';
}

function getAssociatedLabelText(element: FillableElement) {
  return element.labels
    ? [...element.labels].map((label) => label.textContent ?? '').join(' ')
    : '';
}

export function buildFieldKey(element: FillableElement) {
  const placeholder =
    element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement
      ? element.placeholder
      : '';
  const labelledByText = getReferencedText(element, 'aria-labelledby');
  const describedByText = getReferencedText(element, 'aria-describedby');
  const legendText = getFieldsetLegendText(element);
  const nearbyLabelText = getNearbyLabelText(element);
  const dobGroupingText = getNearbyDobGroupingText(element);

  return [
    element.name,
    element.id,
    element.autocomplete,
    element.getAttribute('aria-label') ?? '',
    labelledByText,
    describedByText,
    placeholder,
    getAssociatedLabelText(element),
    nearbyLabelText,
    legendText,
    dobGroupingText,
  ]
    .join(' ')
    .trim()
    .toLowerCase();
}

export function hasExistingUserValue(element: FillableElement) {
  if (element instanceof HTMLInputElement && element.type === 'radio') {
    return element.checked;
  }

  return element.value.trim().length > 0;
}

function isUsernameLikeField(element: FillableElement) {
  const keyText = buildFieldKey(element);
  return /(^|[^a-z])(user(name)?|login|handle|screen name|account name)([^a-z]|$)/.test(keyText);
}

export function isReadonlyElement(element: FillableElement) {
  return element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement
    ? element.readOnly
    : false;
}

export function isVisibleFillableElement(element: FillableElement, doc = document) {
  if (element instanceof HTMLInputElement && element.type === 'hidden') return false;
  if (element.hidden) return false;
  if (element.getAttribute('aria-hidden') === 'true') return false;

  const view = doc.defaultView ?? window;
  const style = view.getComputedStyle(element);
  if (style.display === 'none' || style.visibility === 'hidden') return false;

  return element.getClientRects().length > 0 || style.position === 'fixed';
}

function queryFillableElementsDeep(root: Document | ShadowRoot | Element): FillableElement[] {
  const results: FillableElement[] = [];

  const visit = (node: Document | ShadowRoot | Element) => {
    const children = 'children' in node ? node.children : [];

    for (const child of children) {
      if (child.matches(FILLABLE_SELECTOR) && isFillableElement(child)) {
        results.push(child);
      }

      if (child.shadowRoot) {
        visit(child.shadowRoot);
      }

      visit(child);
    }
  };

  visit(root);
  return results;
}

function queryFillableElements(doc: Document) {
  return queryFillableElementsDeep(doc);
}

function getVisibleEditableFillableElements(doc: Document) {
  return queryFillableElements(doc).filter(
    (element) => isVisibleFillableElement(element, doc) && !isReadonlyElement(element),
  );
}

function getElementContext(element: FillableElement) {
  const placeholder =
    element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement
      ? element.placeholder
      : '';
  const labelledByText = getReferencedText(element, 'aria-labelledby');
  const legendText = getFieldsetLegendText(element);
  const nearbyLabelText = getNearbyLabelText(element);
  const dobGroupingText = getNearbyDobGroupingText(element);

  return {
    inputType: element instanceof HTMLInputElement ? element.type : undefined,
    placeholder,
    labelText: [
      getAssociatedLabelText(element),
      nearbyLabelText,
      labelledByText,
      legendText,
      dobGroupingText,
    ]
      .join(' ')
      .trim(),
    keyText: buildFieldKey(element),
  };
}

function hasCheckedRadioSibling(element: HTMLInputElement) {
  if (!element.name) {
    return element.checked;
  }

  const scopeNode = element.form ?? element.getRootNode();
  const candidates =
    scopeNode instanceof Document ||
    scopeNode instanceof ShadowRoot ||
    scopeNode instanceof HTMLElement
      ? [...scopeNode.querySelectorAll('input[type="radio"]')]
      : [];

  return candidates.some(
    (candidate) =>
      candidate instanceof HTMLInputElement && candidate.name === element.name && candidate.checked,
  );
}

function getSexRadioMatch(element: HTMLInputElement, profile: GeneratedProfile) {
  if (profile.sex === 'unspecified' || hasCheckedRadioSibling(element)) {
    return null;
  }

  const groupMatch = resolveAutofillMatch(buildFieldKey(element), profile);
  if (groupMatch?.field !== 'sex') {
    return null;
  }

  const allowedValues = sexValues(profile.sex);
  const optionCandidates = [
    element.value,
    getAssociatedLabelText(element),
    element.getAttribute('aria-label') ?? '',
  ]
    .map((candidate) => candidate.trim().toLowerCase())
    .filter(Boolean);

  if (!allowedValues.some((allowed) => optionCandidates.includes(allowed))) {
    return null;
  }

  return groupMatch;
}

function getFieldMatch(element: FillableElement, profile: GeneratedProfile, allowPassword = false) {
  if (element.disabled) return null;
  if (
    element instanceof HTMLInputElement &&
    ['hidden', 'submit', 'button', 'checkbox'].includes(element.type)
  ) {
    return null;
  }
  if (hasExistingUserValue(element)) return null;

  if (element instanceof HTMLInputElement && element.type === 'radio') {
    return getSexRadioMatch(element, profile);
  }

  const match = resolveAutofillMatch(buildFieldKey(element), profile, {
    allowPassword,
    inputType: element instanceof HTMLInputElement ? element.type.toLowerCase() : undefined,
  });
  return match?.values.some(Boolean) ? match : null;
}

function inferUsernameFromExistingValues(
  doc: Document,
  profile: GeneratedProfile,
  targetRoot: HTMLElement | null,
) {
  const elements = getVisibleEditableFillableElements(doc).filter((element) =>
    isElementInTargetScope(element, targetRoot),
  );

  for (const element of elements) {
    if (!isUsernameLikeField(element)) continue;
    if (!hasExistingUserValue(element)) continue;

    const candidate = element.value.trim();
    if (!candidate || candidate.toLowerCase() === profile.email.toLowerCase()) continue;
    if (candidate.includes('@')) continue;
    if (!/^[\w.-]{3,}$/.test(candidate)) continue;

    return candidate;
  }

  return undefined;
}

type TargetScopeSelection = {
  targetRoot: HTMLElement | null;
  targetAnalysis: ScopeAnalysis;
};

function getScopeMatchSummary(elements: FillableElement[], profile: GeneratedProfile) {
  const matchedFields = new Map<keyof GeneratedProfile, number>();
  let matchingFieldCount = 0;

  for (const element of elements) {
    const match = getFieldMatch(element, profile);
    if (!match) continue;

    matchingFieldCount += 1;
    matchedFields.set(match.field, FIELD_WEIGHTS[match.field] ?? 1);
  }

  return { matchedFields, matchingFieldCount };
}

type ScopeAnalysis = {
  root: HTMLElement | null;
  elements: FillableElement[];
  text: string;
  matchedFields: Map<keyof GeneratedProfile, number>;
  matchingFieldCount: number;
  hasPassword: boolean;
  passwordFieldCount: number;
  hasSubmit: boolean;
  hasLowIntentCue: boolean;
  hasExplicitSignupCue: boolean;
  hasNonSignupAccountCue: boolean;
  identityFieldCount: number;
  emailFirstAuthFlow: boolean;
  strongSignupIntent: boolean;
  hasPasswordSetupCue: boolean;
  hasPasswordResetCue: boolean;
  richIdentityScope: boolean;
};

function getValueSetter(element: FillableElement) {
  let prototype = Object.getPrototypeOf(element);

  while (prototype) {
    const descriptor = Object.getOwnPropertyDescriptor(prototype, 'value');
    if (descriptor?.set) {
      return descriptor.set;
    }

    prototype = Object.getPrototypeOf(prototype);
  }

  return null;
}

type HighlightRestoreEntry = {
  boxShadow: string;
  transition: string;
  timerId: ReturnType<typeof setTimeout>;
};

const highlightRestoreMap = new WeakMap<HTMLElement, HighlightRestoreEntry>();

function highlightFilledElement(element: FillableElement) {
  if (
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches
  ) {
    return;
  }

  const existing = highlightRestoreMap.get(element);
  if (existing) {
    clearTimeout(existing.timerId);
  }

  const originalBoxShadow = existing ? existing.boxShadow : element.style.boxShadow;
  const originalTransition = existing ? existing.transition : element.style.transition;

  element.style.transition = originalTransition
    ? `${originalTransition}, box-shadow 180ms ease`
    : 'box-shadow 180ms ease';
  element.style.boxShadow = '0 0 0 2px rgba(229, 72, 77, 0.55)';

  const timerId = setTimeout(() => {
    element.style.boxShadow = originalBoxShadow;
    element.style.transition = originalTransition;
    highlightRestoreMap.delete(element);
  }, 1200);

  highlightRestoreMap.set(element, {
    boxShadow: originalBoxShadow,
    transition: originalTransition,
    timerId,
  });
}

function dispatchFillEvents(element: FillableElement, value: string, isTextInput: boolean) {
  const inputEvent =
    isTextInput && typeof InputEvent === 'function'
      ? new InputEvent('input', {
          bubbles: true,
          composed: true,
          inputType: 'insertText',
          data: value,
        })
      : new Event('input', { bubbles: true, composed: true });

  element.dispatchEvent(inputEvent);
  element.dispatchEvent(new Event('change', { bubbles: true, composed: true }));
}

function assignValue(element: FillableElement, values: string[]) {
  if (element instanceof HTMLInputElement && element.type === 'radio') {
    element.checked = true;
    dispatchFillEvents(element, element.value, false);
    return true;
  }

  if (element instanceof HTMLSelectElement) {
    const matchingOption = values
      .map((value) => value.trim().toLowerCase())
      .find((candidate) =>
        [...element.options].some((option) => {
          const optionValue = option.value.trim().toLowerCase();
          const optionLabel = option.text.trim().toLowerCase();
          return optionValue === candidate || optionLabel === candidate;
        }),
      );

    if (matchingOption) {
      const option = [...element.options].find((nextOption) => {
        const optionValue = nextOption.value.trim().toLowerCase();
        const optionLabel = nextOption.text.trim().toLowerCase();
        return optionValue === matchingOption || optionLabel === matchingOption;
      });

      if (!option) {
        return false;
      }

      element.value = option.value;
      dispatchFillEvents(element, option.value, false);
      return true;
    }

    return false;
  }

  const setter = getValueSetter(element);
  if (!setter) {
    return false;
  }

  const nextValue = values[0] ?? '';
  setter.call(element, nextValue);
  dispatchFillEvents(element, nextValue, true);
  return true;
}

function prioritizeValuesForElement(
  element: FillableElement,
  field: keyof GeneratedProfile,
  values: string[],
) {
  if (field !== 'birthDateIso') return values;
  return prioritizeDobValues(values, getElementContext(element));
}

function getScopeText(root: HTMLElement | null) {
  if (!root) return '';

  return normalizeCueText(
    [
      root.getAttribute('aria-label') ?? '',
      getReferencedText(root, 'aria-labelledby'),
      root.id,
      root.getAttribute('name') ?? '',
      root.matches('fieldset') ? (root.querySelector('legend')?.textContent ?? '') : '',
      root.textContent ?? '',
    ].join(' '),
  );
}

function getDocumentIntentText(doc: Document) {
  return normalizeCueText([doc.title, doc.location?.pathname ?? ''].join(' '));
}

function hasCue(text: string, cues: string[]) {
  return cues.some((cue) => text.includes(cue));
}

function hasPasswordField(elements: FillableElement[]) {
  return elements.some(
    (element) => element instanceof HTMLInputElement && element.type === 'password',
  );
}

function countPasswordFields(elements: FillableElement[]) {
  return elements.filter(
    (element) => element instanceof HTMLInputElement && element.type === 'password',
  ).length;
}

function hasSubmitControl(root: HTMLElement | null) {
  if (!root) return false;

  return Boolean(
    root.querySelector(
      'button[type="submit"], input[type="submit"], button:not([type]), button[type="button"]',
    ),
  );
}

function getSubmitControlText(root: HTMLElement | null) {
  if (!root) return '';

  return normalizeCueText(
    [
      ...root.querySelectorAll(
        'button[type="submit"], input[type="submit"], input[type="button"], button:not([type]), button[type="button"]',
      ),
    ]
      .map((control) =>
        control instanceof HTMLInputElement
          ? [control.value, control.getAttribute('aria-label') ?? ''].join(' ')
          : [control.textContent ?? '', control.getAttribute('aria-label') ?? ''].join(' '),
      )
      .join(' '),
  );
}

function countContainedFillables(root: HTMLElement) {
  return queryFillableElementsDeep(root).length;
}

function getParentHostOrElement(node: HTMLElement): HTMLElement | null {
  if (node.parentElement) {
    return node.parentElement;
  }

  const root = node.getRootNode();
  if (
    typeof ShadowRoot !== 'undefined' &&
    root instanceof ShadowRoot &&
    root.host instanceof HTMLElement
  ) {
    return root.host;
  }

  return null;
}

function getScopeRoot(element: HTMLElement) {
  let fallbackRoot: HTMLElement | null = null;
  const ownerBody = element.ownerDocument?.body ?? document.body;

  for (
    let current = getParentHostOrElement(element);
    current;
    current = getParentHostOrElement(current)
  ) {
    if (current === ownerBody) break;

    const text = getScopeText(current);
    const hasEnoughFields = countContainedFillables(current) >= 2;

    if (!hasEnoughFields) continue;
    fallbackRoot ??= current;

    if (current.matches('form, [role="form"], fieldset, section, article, main')) {
      return current;
    }

    if (
      current.matches('div') &&
      (hasSubmitControl(current) ||
        hasCue(text, SIGN_UP_CUES) ||
        hasCue(text, ACCOUNT_CUES) ||
        hasCue(text, LOW_INTENT_CUES))
    ) {
      return current;
    }
  }

  return fallbackRoot;
}

function getActiveScopeRoot(doc: Document) {
  const activeElement = doc.activeElement;
  if (!(activeElement instanceof HTMLElement)) return null;

  return getScopeRoot(activeElement);
}

function analyzeScope(
  root: HTMLElement | null,
  elements: FillableElement[],
  profile: GeneratedProfile,
  doc: Document,
) {
  const text = getScopeText(root);
  const { matchedFields, matchingFieldCount } = getScopeMatchSummary(elements, profile);
  const hasPassword = hasPasswordField(elements);
  const passwordFieldCount = countPasswordFields(elements);
  const hasSubmit = hasSubmitControl(root);
  const hasLowIntentCue = hasCue(text, LOW_INTENT_CUES);
  const hasExplicitSignupCue = hasCue(text, [...SIGN_UP_CUES, ...ACCOUNT_CUES]);
  const hasNonSignupAccountCue = hasCue(text, NON_SIGNUP_ACCOUNT_CUES);
  const identityFieldCount = ['email', 'firstName', 'lastName', 'fullName'].filter((field) =>
    matchedFields.has(field as keyof GeneratedProfile),
  ).length;
  const authContextText = [text, getDocumentIntentText(doc)].filter(Boolean).join(' ');
  const submitText = getSubmitControlText(root);
  const passwordContextText = [text, getDocumentIntentText(doc), submitText]
    .filter(Boolean)
    .join(' ');
  const hasAuthStepCue =
    hasCue(submitText, EMAIL_FIRST_AUTH_SUBMIT_CUES) || hasCue(text, EMAIL_FIRST_AUTH_CONTEXT_CUES);
  const hasPasswordSetupCue = hasCue(passwordContextText, PASSWORD_SETUP_CUES);
  const hasPasswordResetCue = hasCue(passwordContextText, PASSWORD_RESET_CUES);
  const emailFirstAuthFlow =
    Boolean(root) &&
    !hasPassword &&
    hasSubmit &&
    matchingFieldCount === 1 &&
    matchedFields.size === 1 &&
    matchedFields.has('email') &&
    hasCue(authContextText, LOGIN_CUES) &&
    hasAuthStepCue &&
    !hasNonSignupAccountCue &&
    !hasLowIntentCue;
  const strongSignupIntent =
    (hasExplicitSignupCue && !hasLowIntentCue) || (hasPassword && identityFieldCount >= 2);
  const richIdentityScope = identityFieldCount >= 3;

  return {
    root,
    elements,
    text,
    matchedFields,
    matchingFieldCount,
    hasPassword,
    passwordFieldCount,
    hasSubmit,
    hasLowIntentCue,
    hasExplicitSignupCue,
    hasNonSignupAccountCue,
    identityFieldCount,
    emailFirstAuthFlow,
    strongSignupIntent,
    hasPasswordSetupCue,
    hasPasswordResetCue,
    richIdentityScope,
  } satisfies ScopeAnalysis;
}

function scoreScope(analysis: ScopeAnalysis) {
  const {
    text,
    matchedFields,
    matchingFieldCount,
    identityFieldCount,
    emailFirstAuthFlow,
    hasLowIntentCue,
    hasExplicitSignupCue,
    strongSignupIntent,
    richIdentityScope,
    hasPassword,
    passwordFieldCount,
    hasPasswordSetupCue,
    hasPasswordResetCue,
  } = analysis;
  const uniqueFieldScore = [...matchedFields.values()].reduce((sum, value) => sum + value, 0);
  const totalMatchScore = matchingFieldCount * 2;

  let score = uniqueFieldScore + totalMatchScore;

  if (identityFieldCount >= 2) score += 6;
  if (richIdentityScope) score += 4;
  if (emailFirstAuthFlow) score += 4;
  if (hasExplicitSignupCue && !hasLowIntentCue) score += 8;
  if (hasCue(text, LOGIN_CUES) && !emailFirstAuthFlow) score -= 8;
  if (analysis.hasNonSignupAccountCue) score -= 10;
  if (hasPasswordSetupCue && !hasPasswordResetCue) score += 8;
  if (passwordFieldCount >= 2 && !hasPasswordResetCue) score += 5;
  if (hasPasswordResetCue) score -= 12;
  if (matchedFields.size < 2 && !emailFirstAuthFlow) score -= 8;
  if (hasLowIntentCue && !strongSignupIntent) score -= 14;
  if (hasPassword && identityFieldCount >= 2) score += 3;
  if (!strongSignupIntent && identityFieldCount < 3 && !emailFirstAuthFlow) score -= 4;
  if (!strongSignupIntent && !analysis.hasSubmit && !emailFirstAuthFlow) score -= 4;

  return score;
}

function isEligibleScope(analysis: ScopeAnalysis) {
  // Password-bearing account flows need to stay eligible even when the page copy is sparse.
  const hasStrongSignupCue =
    analysis.strongSignupIntent ||
    (analysis.hasPasswordSetupCue && !analysis.hasPasswordResetCue) ||
    (analysis.passwordFieldCount >= 2 && !analysis.hasPasswordResetCue) ||
    analysis.hasPassword ||
    (analysis.matchingFieldCount >= 3 &&
      !analysis.hasNonSignupAccountCue &&
      !analysis.hasLowIntentCue);

  return (
    hasStrongSignupCue ||
    analysis.emailFirstAuthFlow ||
    (analysis.root === null && analysis.elements.length >= 3)
  );
}

function buildTargetScopes(visibleElements: FillableElement[]) {
  const scopes = new Map<HTMLElement | null, FillableElement[]>();

  for (const element of visibleElements) {
    const root = element.form ?? getScopeRoot(element);
    const group = scopes.get(root);
    if (group) group.push(element);
    else scopes.set(root, [element]);
  }

  return [...scopes.entries()].map(([root, elements]) => ({ root, elements }));
}

function containsElementDeep(root: HTMLElement, element: HTMLElement) {
  for (
    let current: HTMLElement | null = element;
    current;
    current = getParentHostOrElement(current)
  ) {
    if (current === root) {
      return true;
    }
  }

  return false;
}

function isElementInTargetScope(element: FillableElement, targetRoot: HTMLElement | null) {
  if (targetRoot) {
    return element.form === targetRoot || containsElementDeep(targetRoot, element);
  }

  return element.form === null && getScopeRoot(element) === null;
}

function selectTargetScope(
  visibleElements: FillableElement[],
  profile: GeneratedProfile,
  doc: Document,
): TargetScopeSelection {
  const activeForm = getActiveForm(doc);
  const activeScopeRoot = getActiveScopeRoot(doc);

  const scoredScopes = buildTargetScopes(visibleElements)
    .map((scope) => {
      const analysis = analyzeScope(scope.root, scope.elements, profile, doc);

      return {
        ...scope,
        analysis,
        score:
          scoreScope(analysis) +
          (activeForm && scope.root === activeForm ? 5 : 0) +
          (activeScopeRoot && scope.root === activeScopeRoot ? 3 : 0),
      };
    })
    .filter((candidate) => candidate.score > 0 && isEligibleScope(candidate.analysis))
    .sort((left, right) => right.score - left.score);

  const bestScope = scoredScopes[0];

  if (bestScope) {
    return {
      targetRoot: bestScope.root,
      targetAnalysis: bestScope.analysis,
    };
  }

  const targetRoot = null;
  return {
    targetRoot,
    targetAnalysis: analyzeScope(
      targetRoot,
      visibleElements.filter((element) => isElementInTargetScope(element, targetRoot)),
      profile,
      doc,
    ),
  };
}

interface FillUndoRecord {
  element: FillableElement;
  previousValue: string;
  previousChecked: boolean;
  isRadio: boolean;
}

const lastFillUndoByDocument = new WeakMap<Document, FillUndoRecord[]>();

function captureUndoRecord(element: FillableElement): FillUndoRecord {
  const isRadio = element instanceof HTMLInputElement && element.type === 'radio';
  return {
    element,
    previousValue: element.value,
    previousChecked: isRadio ? element.checked : false,
    isRadio,
  };
}

function restoreFillRecord(record: FillUndoRecord): boolean {
  const { element } = record;
  if (!element.isConnected) {
    return false;
  }

  if (element instanceof HTMLInputElement && record.isRadio) {
    element.checked = record.previousChecked;
    dispatchFillEvents(element, element.value, false);
    return true;
  }

  if (element instanceof HTMLSelectElement) {
    element.value = record.previousValue;
    dispatchFillEvents(element, record.previousValue, false);
    return true;
  }

  const setter = getValueSetter(element);
  if (setter) {
    setter.call(element, record.previousValue);
  } else {
    element.value = record.previousValue;
  }
  dispatchFillEvents(element, record.previousValue, true);
  return true;
}

/**
 * Restores field values changed during the most recent autofill run in a document.
 */
export function undoLastFill(doc: Document = document): AutofillUndoResponse {
  const records = lastFillUndoByDocument.get(doc) ?? [];
  lastFillUndoByDocument.delete(doc);

  let restoredCount = 0;
  for (let index = records.length - 1; index >= 0; index -= 1) {
    if (restoreFillRecord(records[index]!)) {
      restoredCount += 1;
    }
  }

  return {
    ok: restoredCount > 0,
    restoredCount,
    error: restoredCount > 0 ? undefined : 'No recent autofill changes to undo.',
  };
}

async function yieldToNextTick() {
  await new Promise<void>((resolve) => setTimeout(resolve, 100));
}

export async function fillProfile(
  profile: GeneratedProfile,
  doc: Document = document,
): Promise<AutofillContentResponse> {
  const visibleElements = getVisibleEditableFillableElements(doc);
  const { targetRoot, targetAnalysis } = selectTargetScope(visibleElements, profile, doc);
  const inferredUsername = inferUsernameFromExistingValues(doc, profile, targetRoot);
  const allowPasswordFill =
    Boolean(profile.password) &&
    !targetAnalysis.emailFirstAuthFlow &&
    !targetAnalysis.hasNonSignupAccountCue &&
    !targetAnalysis.hasPasswordResetCue &&
    (targetAnalysis.strongSignupIntent ||
      (targetAnalysis.hasPassword && targetAnalysis.identityFieldCount >= 2) ||
      (targetAnalysis.hasPassword &&
        targetAnalysis.hasPasswordSetupCue &&
        !hasCue(targetAnalysis.text, LOGIN_CUES)) ||
      (targetAnalysis.passwordFieldCount >= 2 &&
        !hasCue(targetAnalysis.text, LOGIN_CUES) &&
        (targetAnalysis.strongSignupIntent || targetAnalysis.hasPasswordSetupCue)));

  const filledFields = new Set<string>();
  const undoRecords: FillUndoRecord[] = [];
  let filledCount = 0;
  // Bounded rescans catch dependent selects like country -> state without turning
  // autofill into an open-ended DOM watcher.
  const maxPasses = 6;
  let remainingSelectRescans = 0;

  for (let pass = 0; pass < maxPasses; pass += 1) {
    const prioritizedElements = getVisibleEditableFillableElements(doc).filter((element) =>
      isElementInTargetScope(element, targetRoot),
    );

    let didFillAny = false;
    let didFillSelect = false;

    for (const element of prioritizedElements) {
      const match = getFieldMatch(element, profile, allowPasswordFill);
      if (!match) continue;

      const snapshotRecord = captureUndoRecord(element);
      const didFill = assignValue(
        element,
        prioritizeValuesForElement(element, match.field, match.values.filter(Boolean)),
      );
      if (!didFill) continue;

      undoRecords.push(snapshotRecord);
      highlightFilledElement(element);
      filledCount += 1;
      filledFields.add(match.field);
      didFillAny = true;
      if (element instanceof HTMLSelectElement) {
        didFillSelect = true;
      }
    }

    if (didFillSelect) {
      remainingSelectRescans = 2;
    } else if (!didFillAny) {
      if (remainingSelectRescans <= 0) {
        break;
      }
      remainingSelectRescans -= 1;
    }

    if (pass < maxPasses - 1 && (didFillSelect || remainingSelectRescans > 0)) {
      await yieldToNextTick();
    }
  }

  if (undoRecords.length > 0) {
    lastFillUndoByDocument.set(doc, undoRecords);
  }

  return {
    ok: filledCount > 0,
    filledCount,
    fields: [...filledFields],
    inferredUsername,
    error: filledCount > 0 ? undefined : 'No supported fields found on this page.',
    reason: filledCount > 0 ? undefined : 'no-fields',
  };
}

export function getTargetRootForTesting(
  profile: GeneratedProfile,
  doc: Document = document,
): HTMLElement | null {
  return selectTargetScope(getVisibleEditableFillableElements(doc), profile, doc).targetRoot;
}

export function getTargetFormForTesting(
  profile: GeneratedProfile,
  doc: Document = document,
): HTMLFormElement | null {
  const targetRoot = getTargetRootForTesting(profile, doc);
  return targetRoot instanceof HTMLFormElement ? targetRoot : null;
}
