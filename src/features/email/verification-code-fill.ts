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

function getAssociatedLabelText(element: HTMLInputElement | HTMLTextAreaElement) {
  return element.labels
    ? [...element.labels].map((label) => label.textContent ?? '').join(' ')
    : '';
}

function getFieldDescriptorText(element: HTMLInputElement | HTMLTextAreaElement) {
  return [
    element.name,
    element.id,
    element.placeholder,
    element.getAttribute('aria-label') ?? '',
    element.getAttribute('autocomplete') ?? '',
    element.getAttribute('inputmode') ?? '',
    getReferencedText(element, 'aria-labelledby'),
    getReferencedText(element, 'aria-describedby'),
    getAssociatedLabelText(element),
  ]
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function getNormalizedFieldDescriptorText(element: HTMLInputElement | HTMLTextAreaElement) {
  return getFieldDescriptorText(element).toLowerCase();
}

function getReferencedGroupText(element: Element) {
  const group = element.closest('fieldset, [role="group"], [aria-label], [aria-labelledby]');
  if (!group) return '';

  return [
    group.getAttribute('aria-label') ?? '',
    getReferencedText(group, 'aria-labelledby' as const),
    group.textContent ?? '',
  ]
    .join(' ')
    .replace(/\n+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function getNearbyVerificationContextText(element: HTMLInputElement | HTMLTextAreaElement) {
  return [getReferencedGroupText(element), element.parentElement?.textContent ?? '']
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function isLikelyVerificationCodeField(element: HTMLInputElement | HTMLTextAreaElement) {
  const descriptorText = getNormalizedFieldDescriptorText(element);
  const nearbyText = getNearbyVerificationContextText(element);
  const autocomplete = element.getAttribute('autocomplete')?.toLowerCase() ?? '';

  if (autocomplete === 'one-time-code') return true;

  const strongPhrases = [
    'verification code',
    'security code',
    'one-time code',
    'one time code',
    'sign-in code',
    'signin code',
    'login code',
    'passcode',
    'otp',
    '2fa code',
    'mfa code',
    'auth code',
    'authentication code',
    'verification token',
    'security token',
  ];

  const weakCodePhrase = 'code';
  const hasStrongCue = strongPhrases.some(
    (phrase) => descriptorText.includes(phrase) || nearbyText.includes(phrase),
  );

  if (hasStrongCue) return true;

  return (
    (descriptorText.includes(weakCodePhrase) || nearbyText.includes(weakCodePhrase)) &&
    /\b(verification|security|one-time|one time|sign-in|signin|login|otp|2fa|mfa|auth|authentication)\b/.test(
      `${descriptorText} ${nearbyText}`,
    )
  );
}

function getValueSetter(element: HTMLInputElement | HTMLTextAreaElement) {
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

type GroupedVerificationFillResult = 'filled' | 'not-applicable' | 'refused';

function getGroupedVerificationInputs(
  target: HTMLInputElement | HTMLTextAreaElement,
): HTMLInputElement[] {
  const rootNode = target.getRootNode();
  const group: Element | ShadowRoot | null =
    target.closest('fieldset, [role="group"]') ??
    target.parentElement?.closest('div, label, section, form') ??
    (typeof ShadowRoot !== 'undefined' && rootNode instanceof ShadowRoot ? rootNode : null);

  if (!group) return [];

  return [...group.querySelectorAll('input, textarea')].filter(
    (element): element is HTMLInputElement => {
      if (!(element instanceof HTMLInputElement)) return false;
      if (element.readOnly || element.disabled) return false;
      if (element === target) return true;

      const type = element.type.toLowerCase();
      const maxLength = element.maxLength;
      return (
        ['text', 'tel', 'number', 'search', 'password'].includes(type) &&
        (maxLength === 1 || element.size === 1 || element.getAttribute('inputmode') === 'numeric')
      );
    },
  );
}

function dispatchVerificationInputEvents(
  element: HTMLInputElement | HTMLTextAreaElement,
  value: string,
) {
  const inputEvent =
    typeof InputEvent === 'function'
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

function fillGroupedVerificationCode(
  code: string,
  target: HTMLInputElement | HTMLTextAreaElement,
): GroupedVerificationFillResult {
  if (code.length < 2 || !(target instanceof HTMLInputElement)) return 'not-applicable';

  const groupedInputs = getGroupedVerificationInputs(target);
  const compactCode = code.replace(/[\s-]+/g, '');
  const effectiveCode =
    groupedInputs.length === code.length
      ? code
      : compactCode.length >= 2 && groupedInputs.length === compactCode.length
        ? compactCode
        : null;

  if (!effectiveCode || !groupedInputs.includes(target)) {
    return 'not-applicable';
  }

  const existingValues = groupedInputs.map((input) => input.value.trim());

  if (existingValues.some((value) => value.length > 1)) {
    return 'not-applicable';
  }

  for (const [index, value] of existingValues.entries()) {
    if (value && value !== effectiveCode[index]) {
      return 'refused';
    }
  }

  groupedInputs.forEach((input, index) => {
    if (input.value.trim().length > 0) {
      return;
    }

    const setter = getValueSetter(input);
    if (!setter) return;
    const char = effectiveCode[index] ?? '';
    setter.call(input, char);
    dispatchVerificationInputEvents(input, char);
  });

  return 'filled';
}

export function scoreVerificationCodeField(element: HTMLInputElement | HTMLTextAreaElement) {
  if (!isLikelyVerificationCodeField(element)) return 0;

  let score = 0;
  const descriptorText = getNormalizedFieldDescriptorText(element);
  const doc = element.ownerDocument ?? document;

  if (element === doc.activeElement) score += 40;
  if (descriptorText.includes('verification') || descriptorText.includes('security')) score += 30;
  if (descriptorText.includes('one-time') || descriptorText.includes('one time')) score += 30;
  if (
    descriptorText.includes('sign-in') ||
    descriptorText.includes('signin') ||
    descriptorText.includes('login')
  )
    score += 20;
  if (descriptorText.includes('otp') || descriptorText.includes('passcode')) score += 20;
  if ((element.getAttribute('autocomplete') ?? '').toLowerCase() === 'one-time-code') score += 50;
  if (
    element instanceof HTMLInputElement &&
    ['text', 'tel', 'number', 'search'].includes(element.type)
  ) {
    score += 8;
  }
  if (element.value.trim().length === 0) score += 6;

  return score;
}

function queryCodeInputsDeep(
  root: Document | ShadowRoot | Element,
): Array<HTMLInputElement | HTMLTextAreaElement> {
  const results: Array<HTMLInputElement | HTMLTextAreaElement> = [];

  const visit = (node: Document | ShadowRoot | Element) => {
    const children = 'children' in node ? node.children : [];

    for (const child of children) {
      if (child instanceof HTMLInputElement || child instanceof HTMLTextAreaElement) {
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

function getDeepActiveElement(doc: Document): Element | null {
  let active = doc.activeElement;

  while (active?.shadowRoot?.activeElement) {
    active = active.shadowRoot.activeElement;
  }

  return active;
}

export function fillVerificationCode(code: string, doc: Document = document) {
  const activeElement = getDeepActiveElement(doc);
  const candidates = [
    activeElement instanceof HTMLInputElement || activeElement instanceof HTMLTextAreaElement
      ? activeElement
      : null,
    ...queryCodeInputsDeep(doc),
  ].filter(Boolean) as Array<HTMLInputElement | HTMLTextAreaElement>;

  const target =
    candidates
      .filter((element) => !element.readOnly && !element.disabled)
      .sort(
        (left, right) => scoreVerificationCodeField(right) - scoreVerificationCodeField(left),
      )[0] ?? null;

  if (!target || scoreVerificationCodeField(target) <= 0) return false;

  const valueSetter = getValueSetter(target);
  if (!valueSetter) return false;

  const groupedFillResult = fillGroupedVerificationCode(code, target);
  if (groupedFillResult === 'filled') {
    target.focus();
    return true;
  }

  if (groupedFillResult === 'refused') {
    return false;
  }

  target.focus();
  valueSetter.call(target, code);
  dispatchVerificationInputEvents(target, code);
  return true;
}
