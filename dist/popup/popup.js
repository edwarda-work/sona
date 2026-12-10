// Popup: three switches and two status lines for the active tab.
// Needs shared/settings.js and shared/status-phases.js loaded first.
const statusUnavailable = 'Status unavailable — reload the call tab';
const noCallTab = 'Open a supported call or meeting tab';

// Each switch maps to one stored setting.
const switches = {
  noiseSuppression: document.getElementById('noiseSuppression'),
  incomingClarity: document.getElementById('incomingClarity'),
  autoClosePopup: document.getElementById('autoClosePopup')
};

// Each status line shows one channel, only while its setting is on.
const statusLines = [
  { element: document.getElementById('status'), channel: SonaStatus.channels.microphone, setting: 'noiseSuppression' },
  { element: document.getElementById('incomingStatus'), channel: SonaStatus.channels.incoming, setting: 'incomingClarity' }
];

// Which dot color a status phase gets: 'active', 'pending', 'warning' or 'idle'
// (see the --tone-* colors in popup.css).
function toneFor(phase) {
  const tones = {
    filtering: 'active',   // green: working
    fallback:  'warning',  // amber: something went wrong
    starting:  'pending',  // pulsing pink: getting ready
    ready:     'idle',     // grey: waiting for a call
    listening: 'idle',     // grey: waiting for a caller
    uncaught:  'warning'   // amber: Sona can't filter this site's audio
  };
  return tones[phase] ?? 'idle';
}

function showStatus(element, text, tone) {
  element.textContent = text;
  element.dataset.tone = tone;
}

function currentSettings() {
  return Object.fromEntries(Object.entries(switches).map(([key, input]) => [key, input.checked]));
}

function showSettings(settings) {
  for (const [key, input] of Object.entries(switches)) input.checked = settings[key];
}

async function activeTabId() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!Number.isInteger(tab?.id)) throw new Error('No active tab');
  return tab.id;
}

async function refreshStatus() {
  try {
    const tabId = await activeTabId();
    const stored = await chrome.storage.session.get(null);
    for (const { element, channel, setting } of statusLines) {
      if (!switches[setting].checked) {
        showStatus(element, channel.labels.off, 'off');
        continue;
      }
      const tabPrefix = `${channel.prefix}${tabId}.`;
      const phases = Object.entries(stored).filter(([key]) => key.startsWith(tabPrefix)).map(([, phase]) => phase);
      const phase = SonaStatus.summarise(channel, phases);
      showStatus(element, channel.labels[phase] ?? noCallTab, phase ? toneFor(phase) : 'idle');
    }
  } catch (_error) {
    for (const { element } of statusLines) showStatus(element, statusUnavailable, 'warning');
  }
}

for (const [key, input] of Object.entries(switches)) {
  input.addEventListener('change', async () => {
    const line = statusLines.find(item => item.setting === key);
    if (line) {
      if (input.checked) showStatus(line.element, line.channel.labels.starting, 'pending');
      else showStatus(line.element, line.channel.labels.off, 'off');
    }
    try {
      await SonaSettings.save(currentSettings());
      await refreshStatus();
    } catch (error) {
      input.checked = !input.checked;
      showStatus(statusLines[0].element, `Could not save setting: ${error.message}`, 'warning');
    }
  });
}

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'session') return;
  const prefixes = statusLines.map(({ channel }) => channel.prefix);
  if (Object.keys(changes).some(key => prefixes.some(prefix => key.startsWith(prefix)))) void refreshStatus();
});
SonaSettings.onChange(settings => {
  showSettings(settings);
  void refreshStatus();
});

SonaSettings.load()
  .then(showSettings)
  .catch(() => showSettings(SonaSettings.DEFAULTS))
  .finally(refreshStatus);
