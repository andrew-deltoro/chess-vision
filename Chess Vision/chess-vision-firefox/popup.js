/* Chess Vision — popup settings. Persists to storage.local; the content
 * script listens for storage changes and re-renders live. */
(function () {
  'use strict';
  const api = typeof browser !== 'undefined' ? browser : chrome;
  const DEFAULTS = {
    enabled: true,
    myVision: true,
    oppVision: true,
    contested: true,
    hanging: true,
    rays: true,
    opacity: 0.45,
  };

  const inputs = document.querySelectorAll('[data-key]');

  api.storage.local.get(DEFAULTS, (stored) => {
    const settings = Object.assign({}, DEFAULTS, stored || {});
    inputs.forEach((input) => {
      const key = input.dataset.key;
      if (input.type === 'checkbox') input.checked = !!settings[key];
      else input.value = settings[key];
    });
  });

  inputs.forEach((input) => {
    input.addEventListener('input', () => {
      const key = input.dataset.key;
      const value = input.type === 'checkbox' ? input.checked : parseFloat(input.value);
      api.storage.local.set({ [key]: value });
    });
  });
})();
