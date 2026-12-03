// Writes the update manifest (apollo-update.json) for a folder of release files:
//   node scripts/release-manifest.mjs <folder> <version> [notes]
// The release workflow attaches it to every release; the app reads it to find, verify
// and install new versions (desktop/update/release.mjs, docs/updates.md). File names are
// relative, so the same folder can be served from any host.
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { readdir, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assetKind, MANIFEST_NAME } from '../desktop/update/release.mjs';

/** files: [{ name, size, sha256 }] → manifest object. */
export function buildManifest({ version, notes = '', date, files }) {
  const assets = {};
  for (const f of files) {
    const kind = assetKind(f.name);
    if (kind && !assets[kind]) assets[kind] = { file: f.name, size: f.size, sha256: f.sha256 };
  }
  return {
    format: 1,
    version: String(version).replace(/^v/i, ''),
    date: date ?? new Date().toISOString(),
    notes: String(notes).trim(),
    assets,
  };
}

const sha256 = (file) =>
  new Promise((resolve, reject) => {
    const hash = createHash('sha256');
    createReadStream(file)
      .on('data', (d) => hash.update(d))
      .on('end', () => resolve(hash.digest('hex')))
      .on('error', reject);
  });

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [folder, version, notes = ''] = process.argv.slice(2);
  if (!folder || !version) {
    console.error('usage: node scripts/release-manifest.mjs <folder> <version> [notes]');
    process.exit(1);
  }
  const files = [];
  for (const name of await readdir(folder)) {
    if (!assetKind(name)) continue;
    const file = path.join(folder, name);
    files.push({ name, size: (await stat(file)).size, sha256: await sha256(file) });
  }
  const manifest = buildManifest({ version, notes, files });
  await writeFile(path.join(folder, MANIFEST_NAME), JSON.stringify(manifest, null, 2) + '\n');
  console.log(`${MANIFEST_NAME}: ${Object.keys(manifest.assets).join(', ')}`);
}
