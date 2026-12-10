// ISOLATED world: the only Sona code on the page that can reach chrome.* APIs.
// Treat everything arriving from the MAIN world as untrusted page input: only
// allow-listed phases cross into the extension, and only settings and the
// packaged asset location cross into the page.
// Needs shared/settings.js and shared/status-phases.js loaded first.
(() => {
  const callSites = chrome.runtime.getManifest().content_scripts[0].matches;

  function publish(settings) {
    window.dispatchEvent(new CustomEvent('sona-audio-config', {
      detail: {
        enabled: settings.noiseSuppression,
        autoClosePopup: settings.autoClosePopup,
        incomingEnabled: settings.incomingClarity,
        baseUrl: chrome.runtime.getURL('/'),
        // Lets MAIN-world code tell call-site frames from other embedded frames.
        callSites
      }
    }));
  }
  const publishCurrent = () => SonaSettings.load().then(publish).catch(console.warn);

  function forward(eventName, channel) {
    window.addEventListener(eventName, ({ detail }) => {
      const phase = detail?.phase;
      if (phase !== SonaStatus.CLOSED && !channel.phases.has(phase)) return;
      void chrome.runtime.sendMessage({ type: channel.type, phase }).catch(() => {});
    });
  }

  window.addEventListener('sona-audio-config-request', publishCurrent);
  forward('sona-audio-state', SonaStatus.channels.microphone);
  forward('sona-incoming-state', SonaStatus.channels.incoming);
  window.dispatchEvent(new CustomEvent('sona-audio-state-request'));
  SonaSettings.onChange(publish);
  publishCurrent();
})();
