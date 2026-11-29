export function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

export function formatDuration(ms) {
  const safeMs = Math.max(0, Math.round(ms));
  const totalSeconds = Math.floor(safeMs / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  const tenths = Math.floor((safeMs % 1000) / 100);
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}.${tenths}`;
}

const NON_TEXT_INPUT_TYPES = new Set([
  'range',
  'button',
  'submit',
  'reset',
  'checkbox',
  'radio',
  'color',
  'file',
  'image',
  'hidden',
]);

export function isEditableElement(target) {
  if (!target || !(target instanceof Element)) return false;
  const tagName = target.tagName.toLowerCase();
  if (tagName === 'textarea' || tagName === 'select') {
    return true;
  }
  if (tagName === 'input') {
    const inputType = (target.getAttribute('type') || 'text').toLowerCase();
    return !NON_TEXT_INPUT_TYPES.has(inputType);
  }
  return target.isContentEditable === true;
}

export function debounce(fn, delayMs = 150) {
  let timerId = null;
  return (...args) => {
    if (timerId !== null) clearTimeout(timerId);
    timerId = setTimeout(() => {
      timerId = null;
      fn(...args);
    }, delayMs);
  };
}

export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
