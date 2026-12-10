// MAIN world: decides which window origins are Sona call sites, for code that
// talks across frames. The isolated bridge supplies the manifest's match
// patterns in the 'sona-audio-config' event, so the site list lives only in
// manifest.json. Until that arrives, no origin is trusted (fail closed).
const SonaCallSites = (() => {
  let patterns = [];

  // Does a window origin such as "https://acme.freshdesk.com" fall under a
  // Chrome match pattern such as "https://*.freshdesk.com/*"?
  // An origin has no path, so only the scheme and host parts of the pattern apply.
  function originMatchesPattern(origin, pattern) {
    const [patternScheme, patternRest] = pattern.split('://');
    const [originScheme, originHost] = origin.split('://');
    const patternHost = patternRest.split('/')[0];

    if (originScheme !== patternScheme) return false;

    if (patternHost.startsWith('*.')) {
      const domain = patternHost.slice(2);
      if (domain === originHost || originHost.endsWith('.' + domain)) return true;
    }
    return originHost === patternHost;
  }

  function configure(list) {
    if (Array.isArray(list) && list.every(item => typeof item === 'string')) patterns = [...list];
  }

  function isTrustedOrigin(origin) {
    return typeof origin === 'string' && patterns.some(pattern => originMatchesPattern(origin, pattern));
  }

  // The top frame's real origin, readable even when it is cross-origin.
  function topOrigin() {
    const ancestors = window.location?.ancestorOrigins;
    return ancestors?.length ? ancestors[ancestors.length - 1] : window.location?.origin;
  }

  // True if source is a frame nested somewhere inside this window.
  function isDescendantFrame(source) {
    let frame = source;
    for (let depth = 0; frame && depth < 10; depth += 1) {
      const parent = frame.parent;
      if (parent === window) return true;
      if (!parent || parent === frame) return false; // reached a top window
      frame = parent;
    }
    return false;
  }

  window.addEventListener('sona-audio-config', event => configure(event?.detail?.callSites));

  return Object.freeze({ originMatchesPattern, isTrustedOrigin, topOrigin, isDescendantFrame });
})();
