const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { read } = require('../helpers/sources.cjs');

function load() {
  const window = new EventTarget();
  window.location = { origin: 'https://meet.google.com' };
  const context = vm.createContext({ window });
  vm.runInContext(read('content/main/call-sites.js') + '\nthis.SonaCallSites = SonaCallSites;', context);
  return context.SonaCallSites;
}

const cases = [
  // [origin, pattern, expected]
  ['https://meet.google.com', 'https://meet.google.com/*', true],
  ['https://acme.freshdesk.com', 'https://*.freshdesk.com/*', true],
  ['https://a.b.freshdesk.com', 'https://*.freshdesk.com/*', true],
  ['https://freshdesk.com', 'https://*.freshdesk.com/*', true], // Chrome: *. also matches the bare domain
  ['https://52.49.51.30', 'https://52.49.51.30/*', true],
  ['http://meet.google.com', 'https://meet.google.com/*', false], // scheme must match
  ['https://evilfreshdesk.com', 'https://*.freshdesk.com/*', false], // not a subdomain
  ['https://freshdesk.com.evil.io', 'https://*.freshdesk.com/*', false], // suffix trick
  ['https://meet.google.com.evil.io', 'https://meet.google.com/*', false],
  ['https://52.49.51.300', 'https://52.49.51.30/*', false],
  ['https://meet.google.com:8443', 'https://meet.google.com/*', false], // origin with a port
  ['null', 'https://meet.google.com/*', false], // sandboxed / opaque origin
  ['https://MEET.google.com', 'https://meet.google.com/*', false] // browsers always lower-case origins
];

for (const [origin, pattern, expected] of cases) {
  test(`${expected ? 'trusts' : 'rejects'} ${origin} for ${pattern}`, () => {
    assert.equal(load().originMatchesPattern(origin, pattern), expected);
  });
}

test('trusts nothing until the bridge supplies call sites', () => {
  assert.equal(load().isTrustedOrigin('https://meet.google.com'), false);
});
