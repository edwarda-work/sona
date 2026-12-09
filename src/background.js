// Keep status per tab and frame so embedded call pages are represented accurately.
// Two channels: the agent's microphone and the incoming customer audio.
const channels = {
  'sona.status': {
    prefix: 'sona.status.',
    phases: new Set(['off', 'ready', 'starting', 'filtering', 'fallback'])
  },
  'sona.incoming': {
    prefix: 'sona.incoming.',
    phases: new Set(['off', 'listening', 'starting', 'filtering', 'fallback', 'uncaught'])
  }
};

async function clearTab(tabId) {
  const all = await chrome.storage.session.get(null);
  const prefixes = Object.values(channels).map(channel => `${channel.prefix}${tabId}.`);
  const keys = Object.keys(all).filter(key => prefixes.some(prefix => key.startsWith(prefix)));
  if (keys.length) await chrome.storage.session.remove(keys);
}

chrome.runtime.onMessage.addListener((message, sender) => {
  const channel = channels[message?.type];
  if (!channel || !Number.isInteger(sender.tab?.id)) return;
  const key = `${channel.prefix}${sender.tab.id}.${sender.frameId ?? 0}`;
  if (message.phase === 'closed') {
    void chrome.storage.session.remove(key);
  } else if (channel.phases.has(message.phase)) {
    void chrome.storage.session.set({ [key]: message.phase });
  }
});

chrome.tabs.onRemoved.addListener(tabId => { void clearTab(tabId); });
chrome.tabs.onUpdated.addListener((tabId, change) => {
  if (change.status === 'loading') void clearTab(tabId);
});
