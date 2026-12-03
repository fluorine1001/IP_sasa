// Where new versions of the app come from, independent of the host (user, 2026-12-04:
// "GitHub for now, but it must be possible to move it anywhere later").
//
// Every source ends in the same shape, the update manifest (docs/updates.md):
//   { format: 1, version, date?, notes?, page?, moved?,
//     assets: { 'win-setup' | 'win-portable' | 'mac-dmg' | 'linux-appimage':
//               { file, size?, sha256? } } }
// `file` may be a full https URL or a name next to the manifest. The release workflow
// writes this file (apollo-update.json) into every release, so moving host means
// uploading the same files somewhere else and pointing the app there.
//
// Pure functions only (no Electron): the tests run them with a fake fetch.

export const MANIFEST_NAME = 'apollo-update.json';
export const ASSET_KINDS = ['win-setup', 'win-portable', 'mac-dmg', 'linux-appimage'];

/** 1.2.10 > 1.2.9; a pre-release (1.3.0-beta) is older than its release (1.3.0). */
export function compareVersions(a, b) {
  const parse = (v) => {
    const [core, pre = ''] = String(v).trim().replace(/^v/i, '').split('-', 2);
    return { parts: core.split('.').map((n) => Number.parseInt(n, 10) || 0), pre };
  };
  const x = parse(a),
    y = parse(b);
  for (let i = 0; i < Math.max(x.parts.length, y.parts.length, 3); i++) {
    const d = (x.parts[i] ?? 0) - (y.parts[i] ?? 0);
    if (d) return Math.sign(d);
  }
  if (x.pre === y.pre) return 0;
  if (!x.pre) return 1;
  if (!y.pre) return -1;
  return x.pre < y.pre ? -1 : 1;
}

const httpsUrl = (value, base) => {
  try {
    const url = new URL(value, base);
    return url.protocol === 'https:' ? url.href : undefined;
  } catch {
    return undefined;
  }
};
const hex64 = (s) => (typeof s === 'string' && /^[0-9a-f]{64}$/i.test(s) ? s.toLowerCase() : '');

/** A manifest read from `base` (its own URL): checked, with every file made a full URL. */
export function readManifest(json, base) {
  if (!json || typeof json !== 'object') throw new Error('업데이트 정보 형식이 아닙니다.');
  const moved = json.moved ? httpsUrl(json.moved, base) : undefined;
  if (moved && !json.version) return { moved, assets: [] };
  if (typeof json.version !== 'string' || !/^v?\d+(\.\d+)*/.test(json.version))
    throw new Error('업데이트 정보에 버전이 없습니다.');
  const assets = [];
  for (const kind of ASSET_KINDS) {
    const a = json.assets?.[kind];
    const url = a && typeof a.file === 'string' ? httpsUrl(a.file, base) : undefined;
    if (!url) continue;
    assets.push({
      kind,
      name: decodeURIComponent(new URL(url).pathname.split('/').pop() ?? ''),
      url,
      size: Number.isFinite(a.size) ? a.size : undefined,
      sha256: hex64(a.sha256),
    });
  }
  return {
    version: json.version.replace(/^v/i, ''),
    date: typeof json.date === 'string' ? json.date : undefined,
    notes: typeof json.notes === 'string' ? json.notes.slice(0, 4000) : '',
    page: json.page ? httpsUrl(json.page, base) : undefined,
    moved,
    assets,
  };
}

/** Which installer file is which, by name (a release without a manifest). */
export function assetKind(name) {
  if (/setup.*\.exe$/i.test(name)) return 'win-setup';
  if (/portable.*\.exe$/i.test(name)) return 'win-portable';
  if (/\.dmg$/i.test(name)) return 'mac-dmg';
  if (/\.appimage$/i.test(name)) return 'linux-appimage';
  return undefined;
}

/** A GitHub "latest release" answer as a manifest, for releases made before the manifest. */
export function manifestFromGitHub(release) {
  const assets = {};
  for (const a of release.assets ?? []) {
    const kind = assetKind(a.name);
    if (!kind || assets[kind]) continue;
    assets[kind] = {
      file: a.browser_download_url,
      size: a.size,
      // GitHub reports each asset's digest as "sha256:<hex>".
      sha256: typeof a.digest === 'string' ? a.digest.replace(/^sha256:/, '') : undefined,
    };
  }
  return {
    format: 1,
    version: String(release.tag_name ?? '').replace(/^v/i, ''),
    date: release.published_at,
    notes: '',
    page: release.html_url,
    assets,
  };
}

/**
 * A source reads the newest published version. `config` is one of
 *   { kind: 'github', owner, repo }     GitHub's latest published release
 *   { kind: 'manifest', url }           any https address serving the manifest
 * `fetchJson(url)` is supplied by the caller (Electron's network stack in the app).
 */
export function createSource(config, fetchJson) {
  if (config?.kind === 'manifest') {
    const url = httpsUrl(config.url);
    if (!url) throw new Error('업데이트 주소가 https가 아닙니다.');
    return {
      describe: () => url,
      async latest() {
        return readManifest(await fetchJson(url), url);
      },
    };
  }
  if (config?.kind === 'github') {
    const owner = String(config.owner ?? ''),
      repo = String(config.repo ?? '');
    if (!/^[\w.-]+$/.test(owner) || !/^[\w.-]+$/.test(repo))
      throw new Error('GitHub 저장소 이름이 올바르지 않습니다.');
    const api = `https://api.github.com/repos/${owner}/${repo}/releases/latest`;
    return {
      describe: () => `github:${owner}/${repo}`,
      async latest() {
        const release = await fetchJson(api);
        if (!release) return undefined;
        const own = (release.assets ?? []).find((a) => a.name === MANIFEST_NAME);
        if (own) {
          const manifest = readManifest(
            await fetchJson(own.browser_download_url),
            own.browser_download_url,
          );
          return { ...manifest, page: manifest.page ?? release.html_url };
        }
        return readManifest(manifestFromGitHub(release), api);
      },
    };
  }
  throw new Error('알 수 없는 업데이트 출처입니다.');
}

/** How this copy of the app replaces itself, from how it was installed. */
export function installMethod({ platform, packaged, portableFile, appImage }) {
  if (!packaged) return 'none';
  if (platform === 'win32') return portableFile ? 'portable' : 'nsis';
  if (platform === 'linux') return appImage ? 'appimage' : 'none';
  if (platform === 'darwin') return 'dmg';
  return 'none';
}

export const METHOD_ASSET = {
  nsis: 'win-setup',
  portable: 'win-portable',
  appimage: 'linux-appimage',
  dmg: 'mac-dmg',
};
