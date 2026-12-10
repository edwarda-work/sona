// User settings, stored in chrome.storage.sync under one key. Loaded by the
// isolated bridge and the popup so both agree on defaults.
const SonaSettings = (() => {
  const STORAGE_KEY = 'settings';
  const DEFAULTS = Object.freeze({
    noiseSuppression: true,
    autoClosePopup: true,
    incomingClarity: false // beta: off until piloted
  });

  // Fill gaps with defaults and drop anything that is not a known boolean.
  function normalise(raw) {
    const result = { ...DEFAULTS };
    if (raw && typeof raw === 'object') {
      for (const key of Object.keys(DEFAULTS)) {
        if (typeof raw[key] === 'boolean') result[key] = raw[key];
      }
    }
    return Object.freeze(result);
  }

  async function load() {
    const stored = await chrome.storage.sync.get(STORAGE_KEY);
    return normalise(stored[STORAGE_KEY]);
  }

  async function save(values) {
    await chrome.storage.sync.set({ [STORAGE_KEY]: normalise(values) });
  }

  // Calls listener(settings) whenever another context changes them.
  function onChange(listener) {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === 'sync' && changes[STORAGE_KEY]) listener(normalise(changes[STORAGE_KEY].newValue));
    });
  }

  return Object.freeze({ DEFAULTS, normalise, load, save, onChange });
})();
