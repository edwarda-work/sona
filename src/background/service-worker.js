// Keep status per tab and frame so embedded call pages are represented accurately.
// Two channels: the agent's microphone and the incoming customer audio.
importScripts('/shared/status-phases.js');

async function clearTab(tabId) {
  const all = await chrome.storage.session.get(null);
  const prefixes = Object.values(SonaStatus.channels).map(channel => `${channel.prefix}${tabId}.`);
  const keys = Object.keys(all).filter(key => prefixes.some(prefix => key.startsWith(prefix)));
  if (keys.length) await chrome.storage.session.remove(keys);
}

chrome.runtime.onMessage.addListener((message, sender) => {
  // Only our own content scripts may report status, and only for a real tab.
  if (sender.id !== chrome.runtime.id) return;
  const channel = SonaStatus.byType[message?.type];
  if (!channel || !Number.isInteger(sender.tab?.id)) return;
  const frameId = Number.isInteger(sender.frameId) ? sender.frameId : 0;
  const key = `${channel.prefix}${sender.tab.id}.${frameId}`;
  if (message.phase === SonaStatus.CLOSED) {
    void chrome.storage.session.remove(key);
  } else if (channel.phases.has(message.phase)) {
    void chrome.storage.session.set({ [key]: message.phase });
  }
});

chrome.tabs.onRemoved.addListener(tabId => { void clearTab(tabId); });
chrome.tabs.onUpdated.addListener((tabId, change) => {
  if (change.status === 'loading') void clearTab(tabId);
});
