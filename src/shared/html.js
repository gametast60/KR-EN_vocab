/* Escape text for existing HTML templates; preserves null/undefined handling. */
(function (root) {
  'use strict';
  const escape = (value) =>
    String(value ?? '').replace(
      /[&<>"']/g,
      (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
    );
  root.AppHtml = Object.freeze({ escape });
})(typeof window !== 'undefined' ? window : globalThis);
