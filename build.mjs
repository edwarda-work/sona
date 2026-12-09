// Builds dist/ from src/ and refuses to build an extension that would load broken.
import { access, cp, readFile, rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));
const source = join(root, 'src');
const output = join(root, 'dist');
// Files that never ship (editor and OS clutter).
const IGNORED = /(^|\/)(\.DS_Store|Thumbs\.db|.*~)$/;

const manifest = JSON.parse(await readFile(join(source, 'manifest.json'), 'utf8'));
const pkg = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));

function check(condition, message) {
  if (!condition) throw new Error(`Build check failed: ${message}`);
}

check(manifest.manifest_version === 3, 'manifest_version must be 3');
check(manifest.version === pkg.version, `manifest version ${manifest.version} != package.json ${pkg.version}`);

// Every content script and the audio assets must cover exactly the same sites,
// or a frame could run the hooks without being able to load the worklet.
const sites = JSON.stringify(manifest.content_scripts[0].matches);
check(manifest.content_scripts.every(script => JSON.stringify(script.matches) === sites) &&
  manifest.web_accessible_resources.every(entry => JSON.stringify(entry.matches) === sites),
'content scripts and web-accessible audio assets must cover the same call sites');

// Keep the permission surface reviewed: adding one must be a deliberate edit here.
const ALLOWED_PERMISSIONS = ['storage'];
check((manifest.permissions || []).every(p => ALLOWED_PERMISSIONS.includes(p)),
  `unexpected permission in ${JSON.stringify(manifest.permissions)}`);
check(!manifest.host_permissions && !manifest.externally_connectable,
  'host_permissions and externally_connectable are not expected');

const referenced = [
  manifest.background.service_worker,
  manifest.action.default_popup,
  ...Object.values(manifest.icons),
  ...manifest.content_scripts.flatMap(script => script.js),
  ...manifest.web_accessible_resources.flatMap(entry => entry.resources)
];

await rm(output, { recursive: true, force: true });
await cp(source, output, { recursive: true, filter: path => !IGNORED.test(path) });

for (const file of referenced) {
  await access(join(output, file)).catch(() => check(false, `manifest references missing file ${file}`));
}
console.log(`Built Sona ${manifest.version} at ${output}`);
