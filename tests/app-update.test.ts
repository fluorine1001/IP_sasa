import { describe, expect, it } from 'vitest';
// @ts-expect-error plain ESM module of the desktop app (no types)
import * as release from '../desktop/update/release.mjs';
// @ts-expect-error plain ESM script (no types)
import { buildManifest } from '../scripts/release-manifest.mjs';

const {
  compareVersions,
  createSource,
  readManifest,
  manifestFromGitHub,
  installMethod,
  assetKind,
  MANIFEST_NAME,
} = release;
const sha = 'a'.repeat(64);

describe('app update: versions', () => {
  it('orders numbers part by part and puts a pre-release before its release', () => {
    expect(compareVersions('1.3.10', '1.3.9')).toBe(1);
    expect(compareVersions('v1.3.1', '1.3.1')).toBe(0);
    expect(compareVersions('1.3.0-beta', '1.3.0')).toBe(-1);
    expect(compareVersions('1.4', '1.3.9')).toBe(1);
    expect(compareVersions('1.2.1', '1.3.0')).toBe(-1);
  });
});

describe('app update: manifest', () => {
  it('resolves file names against the manifest address and keeps only https', () => {
    const m = readManifest(
      {
        format: 1,
        version: '1.4.0',
        notes: '고침',
        assets: {
          'win-setup': { file: 'Apollo-Setup-1.4.0.exe', size: 10, sha256: sha },
          'mac-dmg': { file: 'http://insecure.example/a.dmg', sha256: sha },
          'linux-appimage': { file: 'https://cdn.example/x/Apollo-1.4.0-linux.AppImage' },
        },
      },
      'https://host.example/apollo/latest.json',
    );
    expect(m.version).toBe('1.4.0');
    expect(m.assets.map((a: { kind: string }) => a.kind)).toEqual(['win-setup', 'linux-appimage']);
    expect(m.assets[0].url).toBe('https://host.example/apollo/Apollo-Setup-1.4.0.exe');
    expect(m.assets[0].sha256).toBe(sha);
    expect(m.assets[1].sha256).toBe('');
  });
  it('a manifest may only say where it moved', () => {
    const m = readManifest({ moved: 'https://new.example/latest.json' }, 'https://old.example/');
    expect(m.moved).toBe('https://new.example/latest.json');
    expect(m.version).toBeUndefined();
  });
  it('rejects a manifest without a version', () => {
    expect(() => readManifest({ assets: {} }, 'https://x.example/')).toThrow();
  });
});

describe('app update: sources', () => {
  const ghRelease = (assets: object[]) => ({
    tag_name: 'v1.4.0',
    html_url: 'https://github.com/o/r/releases/tag/v1.4.0',
    published_at: '2026-12-04T00:00:00Z',
    assets,
  });
  it('GitHub: reads the release manifest when the release has one', async () => {
    const manifestUrl = 'https://github.com/o/r/releases/download/v1.4.0/' + MANIFEST_NAME;
    const answers: Record<string, unknown> = {
      'https://api.github.com/repos/o/r/releases/latest': ghRelease([
        { name: MANIFEST_NAME, browser_download_url: manifestUrl },
      ]),
      [manifestUrl]: {
        format: 1,
        version: '1.4.0',
        notes: '새 임무',
        assets: { 'win-setup': { file: 'Apollo-Setup-1.4.0.exe', sha256: sha } },
      },
    };
    const source = createSource(
      { kind: 'github', owner: 'o', repo: 'r' },
      async (u: string) => answers[u],
    );
    const m = await source.latest();
    expect(m.notes).toBe('새 임무');
    expect(m.page).toBe('https://github.com/o/r/releases/tag/v1.4.0');
    expect(m.assets[0].url).toBe(
      'https://github.com/o/r/releases/download/v1.4.0/Apollo-Setup-1.4.0.exe',
    );
  });
  it('GitHub: an older release without a manifest is read from its file names and digests', async () => {
    const source = createSource({ kind: 'github', owner: 'o', repo: 'r' }, async () =>
      ghRelease([
        {
          name: 'Apollo-Setup-1.4.0.exe',
          browser_download_url:
            'https://github.com/o/r/releases/download/v1.4.0/Apollo-Setup-1.4.0.exe',
          size: 5,
          digest: 'sha256:' + sha,
        },
        {
          name: 'Apollo-Portable-1.4.0.exe',
          browser_download_url:
            'https://github.com/o/r/releases/download/v1.4.0/Apollo-Portable-1.4.0.exe',
        },
      ]),
    );
    const m = await source.latest();
    expect(m.version).toBe('1.4.0');
    expect(m.assets.map((a: { kind: string; sha256: string }) => [a.kind, a.sha256])).toEqual([
      ['win-setup', sha],
      ['win-portable', ''],
    ]);
  });
  it('GitHub: no published release yet', async () => {
    const source = createSource({ kind: 'github', owner: 'o', repo: 'r' }, async () => undefined);
    expect(await source.latest()).toBeUndefined();
  });
  it('any host: a manifest URL', async () => {
    const source = createSource(
      { kind: 'manifest', url: 'https://cdn.example/apollo/latest.json' },
      async () => ({
        version: '2.0.0',
        assets: { 'win-portable': { file: 'p.exe', sha256: sha } },
      }),
    );
    const m = await source.latest();
    expect(m.assets[0].url).toBe('https://cdn.example/apollo/p.exe');
    expect(() =>
      createSource({ kind: 'manifest', url: 'http://x.example/' }, async () => 0),
    ).toThrow();
    expect(() => createSource({ kind: 'ftp' }, async () => 0)).toThrow();
  });
});

describe('app update: install methods and files', () => {
  it('picks how this copy replaces itself', () => {
    expect(installMethod({ platform: 'win32', packaged: true })).toBe('nsis');
    expect(installMethod({ platform: 'win32', packaged: true, portableFile: 'C:/A.exe' })).toBe(
      'portable',
    );
    expect(installMethod({ platform: 'linux', packaged: true, appImage: '/a.AppImage' })).toBe(
      'appimage',
    );
    expect(installMethod({ platform: 'linux', packaged: true })).toBe('none');
    expect(installMethod({ platform: 'darwin', packaged: true })).toBe('dmg');
    expect(installMethod({ platform: 'win32', packaged: false })).toBe('none');
  });
  it('names the release workflow builds map to kinds', () => {
    expect(assetKind('Apollo-Setup-1.3.1.exe')).toBe('win-setup');
    expect(assetKind('Apollo-Portable-1.3.1.exe')).toBe('win-portable');
    expect(assetKind('Apollo-1.3.1-mac.dmg')).toBe('mac-dmg');
    expect(assetKind('Apollo-1.3.1-linux.AppImage')).toBe('linux-appimage');
    expect(assetKind('apollo-update.json')).toBeUndefined();
  });
  it('the workflow manifest reads back as the same release', () => {
    const json = buildManifest({
      version: '1.4.0',
      notes: '바뀐 점',
      date: '2026-12-04T00:00:00Z',
      files: [
        { name: 'Apollo-Setup-1.4.0.exe', size: 3, sha256: sha },
        { name: 'Apollo-1.4.0-mac.dmg', size: 4, sha256: sha },
        { name: 'notes.txt', size: 1, sha256: sha },
      ],
    });
    const m = readManifest(json, 'https://any.example/dir/' + MANIFEST_NAME);
    expect(m.assets.map((a: { kind: string }) => a.kind)).toEqual(['win-setup', 'mac-dmg']);
    expect(m.notes).toBe('바뀐 점');
    expect(manifestFromGitHub({ tag_name: 'v1.4.0', assets: [] }).version).toBe('1.4.0');
  });
});
