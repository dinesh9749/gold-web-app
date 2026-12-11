/**
 * Converts a string to Title Case while preserving whitespace and punctuation
 * so live typing in controlled inputs and textareas feels natural.
 */
export function toTitleCase(value) {
  if (typeof value !== 'string' || !value) return value;
  return value
    .toLowerCase()
    .replace(/(^|[\s(\[/\-",.:;])([^\s(\[/\-",.:;])/g, (_, prefix, char) => {
      return prefix + char.toUpperCase();
    });
}

function isTitleCaseEligible(el) {
  if (!(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement)) {
    return false;
  }
  if (el.readOnly || el.disabled) {
    return false;
  }
  if (el.hasAttribute('data-no-titlecase') && el.getAttribute('data-no-titlecase') !== 'false') {
    return false;
  }
  if (el instanceof HTMLInputElement) {
    const type = (el.type || 'text').toLowerCase();
    return type === 'text' || type === 'search';
  }
  return true;
}

function setNativeValue(el, value) {
  const proto =
    el instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : HTMLInputElement.prototype;
  const nativeSetter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
  if (nativeSetter) {
    nativeSetter.call(el, value);
  } else {
    el.value = value;
  }
}

function applyTitleCaseToElement(el) {
  if (!isTitleCaseEligible(el)) return false;

  const raw = el.value;
  const formatted = toTitleCase(raw);
  if (formatted === raw) return false;

  let selStart = null;
  let selEnd = null;
  try {
    selStart = el.selectionStart;
    selEnd = el.selectionEnd;
  } catch {
    // Ignore elements that do not expose selection range
  }

  // Use native prototype setter so React's _valueTracker still fires onChange with the formatted value.
  setNativeValue(el, formatted);

  if (selStart !== null && selEnd !== null) {
    const diff = formatted.length - raw.length;
    const nextStart = Math.max(0, Math.min(selStart + diff, formatted.length));
    const nextEnd = Math.max(0, Math.min(selEnd + diff, formatted.length));
    try {
      el.setSelectionRange(nextStart, nextEnd);
    } catch {
      // Ignore selection restoration errors
    }
  }

  return true;
}

let isInstalled = false;

/**
 * Installs document-level capture listeners so every text input and textarea
 * automatically formats typed or pasted text into Title Case.
 * Elements with `data-no-titlecase` (e.g., login slugs, codes) are skipped.
 */
export function installGlobalTitleCase() {
  if (typeof document === 'undefined' || isInstalled) {
    return () => {};
  }

  const handleInput = (event) => {
    if (event.isComposing) return;
    applyTitleCaseToElement(event.target);
  };

  const handleCompositionEnd = (event) => {
    const changed = applyTitleCaseToElement(event.target);
    if (changed && event.target) {
      event.target.dispatchEvent(new Event('input', { bubbles: true }));
    }
  };

  const handleChange = (event) => {
    applyTitleCaseToElement(event.target);
  };

  document.addEventListener('input', handleInput, true);
  document.addEventListener('compositionend', handleCompositionEnd, true);
  document.addEventListener('change', handleChange, true);
  isInstalled = true;

  return () => {
    document.removeEventListener('input', handleInput, true);
    document.removeEventListener('compositionend', handleCompositionEnd, true);
    document.removeEventListener('change', handleChange, true);
    isInstalled = false;
  };
}
