const toggle = document.getElementById('noiseSuppression');
const autoCloseToggle = document.getElementById('autoClosePopup');
const incomingToggle = document.getElementById('incomingClarity');
const status = document.getElementById('status');
const incomingStatus = document.getElementById('incomingStatus');
const prefix = 'sona.status.';
const incomingPrefix = 'sona.incoming.';
const labels = {
  off: 'Off',
  ready: 'Ready for a call or meeting',
  starting: 'Starting microphone filter…',
  filtering: 'Filtering your microphone',
  fallback: 'Using original microphone — filtering stopped'
};

const incomingLabels = {
  off: 'Off',
  listening: 'Waiting for a caller',
  starting: 'Starting customer audio filter…',
  filtering: 'Clearing the caller\'s audio',
  fallback: 'Using original customer audio — filtering stopped',
  uncaught: 'This call site plays audio in a way Sona can\'t filter yet'
};

// Each frame of the call tab reports its own customer-audio phase.
// Pick the one phase that best describes the whole tab for the agent.
// A failure always shows. A frame that is filtering the customer outranks an
// "uncaught" frame, which is usually unrelated page audio (ringtones, widgets).
function pickIncomingPhase(phases) {
  return ['fallback', 'filtering', 'uncaught', 'starting', 'listening', 'off']
    .find(phase => phases.includes(phase));
}

async function phasesFor(tabPrefix) {
  const stored = await chrome.storage.session.get(null);
  return Object.entries(stored)
    .filter(([key]) => key.startsWith(tabPrefix))
    .map(([, phase]) => phase);
}

async function refreshStatus() {
  let tab;
  try {
    [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id) throw new Error('No active tab');
  } catch (_error) {
    status.textContent = incomingStatus.textContent = 'Status unavailable — reload the call tab';
    return;
  }
  try {
    if (!toggle.checked) {
      status.textContent = labels.off;
    } else {
      const phases = await phasesFor(`${prefix}${tab.id}.`);
      const phase = ['fallback', 'filtering', 'starting', 'ready'].find(item => phases.includes(item));
      status.textContent = phase ? labels[phase] : 'Open a supported call or meeting tab';
    }
    if (!incomingToggle?.checked) {
      incomingStatus.textContent = incomingLabels.off;
    } else {
      const phase = pickIncomingPhase(await phasesFor(`${incomingPrefix}${tab.id}.`));
      incomingStatus.textContent = incomingLabels[phase] || 'Open a supported call or meeting tab';
    }
  } catch (_error) {
    status.textContent = incomingStatus.textContent = 'Status unavailable — reload the call tab';
  }
}

chrome.storage.sync.get('settings', ({ settings = {} }) => {
  toggle.checked = settings.noiseSuppression !== false;
  if (autoCloseToggle) autoCloseToggle.checked = settings.autoClosePopup !== false;
  if (incomingToggle) incomingToggle.checked = settings.incomingClarity === true;
  void refreshStatus();
});

async function saveSettings() {
  await chrome.storage.sync.set({
    settings: {
      noiseSuppression: toggle.checked,
      autoClosePopup: autoCloseToggle ? autoCloseToggle.checked : true,
      incomingClarity: incomingToggle ? incomingToggle.checked : false
    }
  });
}

toggle.addEventListener('change', async () => {
  const enabled = toggle.checked;
  status.textContent = enabled ? labels.starting : labels.off;
  try {
    await saveSettings();
    await refreshStatus();
  } catch (error) {
    toggle.checked = !enabled;
    status.textContent = `Could not save setting: ${error.message}`;
  }
});

for (const extra of [autoCloseToggle, incomingToggle]) {
  extra?.addEventListener('change', async () => {
    const enabled = extra.checked;
    try {
      await saveSettings();
      await refreshStatus();
    } catch (error) {
      extra.checked = !enabled;
      status.textContent = `Could not save setting: ${error.message}`;
    }
  });
}

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'session' && Object.keys(changes).some(key => key.startsWith(prefix) || key.startsWith(incomingPrefix))) {
    void refreshStatus();
  }
  if (area === 'sync' && changes.settings) {
    toggle.checked = changes.settings.newValue?.noiseSuppression !== false;
    if (autoCloseToggle) autoCloseToggle.checked = changes.settings.newValue?.autoClosePopup !== false;
    if (incomingToggle) incomingToggle.checked = changes.settings.newValue?.incomingClarity === true;
    void refreshStatus();
  }
});
