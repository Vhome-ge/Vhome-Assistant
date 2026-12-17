# Vhome-Assistant

Windows installer and browser extension for transferring real-estate listing drafts between VHome, SS, MyHome and Korter. Review a draft before publishing. The extension and Windows Setup have separate version numbers.

## Repository and releases

Keep the repository name stable (for example, `Vhome-Assistant`). Use `v0.6.84` for the first release tag and `Vhome-Assistant-0.6.84` as its title. The local tag `v0.6.83` preserves the extension before updates were added.

This checkout has no production release channel. The publisher chooses a GitHub release repository before building a distributable installer. The current downloader expects anonymously accessible release assets. A private development repo can be separate, but a public extension ZIP exposes the extension source. Do not ship a GitHub token. A fully private channel needs an authenticated distribution mechanism first.

## Test locally

On Windows with .NET Framework 4.8, PowerShell 7, Node.js 22+ and Google Chrome:

```powershell
npm install
npm test
npm run test:windows
```

Or, with Playwright already available to Node, run `node --test tests/browser-updates.cjs`, `node tests/forms.cjs` and `pwsh -NoProfile -File tests/updates.ps1`. The form tests use intercepted Chrome pages and the update tests use a temporary signing identity, a simulated release and an isolated install folder. They do not publish listings or create GitHub releases.

## Prepare a release

1. Once the release location is chosen, run the following once on the publishing PC. Substitute the actual release repository. Commit only the public channel configuration, never a private key.

   ```powershell
   pwsh -File release/New-Channel.ps1 -Repository OWNER/REPO
   ```

   This writes `release/channel.json` (repo and public key) and protects a private key with Windows DPAPI under `%LOCALAPPDATA%\AssistantPublisher`. Retain access to that Windows account and key. Losing the key or changing the pinned channel requires a new Setup for existing users.

2. On each subsequent release, increase the three-part version and set the matching name in `extension/manifest.json`. Run the tests, then run `pwsh -File release/Prepare.ps1` as the publishing user. This builds and signs locally. It does **not** publish or install anything.

3. Review the three output files in `dist/`. For 0.6.84, attach `assistant.json`, `Vhome-Assistant-0.6.84.zip` and `Vhome-Assistant-0.6.84-Setup-1.0.24.exe` to a draft GitHub Release tagged `v0.6.84`. Use the exact generated ZIP, not GitHub's source archive. Only publish as the latest stable release when ready. Never overwrite an existing version. The release signature covers the extension ZIP hash, version and repository, not the Windows EXE.

## Installed behavior

Existing 0.6.83 and earlier installations need the new Setup once for the Windows helper and browser permissions. Loading the extension folder alone does not register the helper. The existing Documents\Assistant\extension path and draft keys are retained.

The popup allows automatic updates to be switched off and provides a manual update check. With updates on, the extension checks at browser startup and every six hours. A pending update waits for supported listing tabs in that browser to close. Browsers sharing the same installation can pick up an already applied update on their next check.

The helper validates the release signature, version, archive hash, file list and manifest policy before replacing the installed extension. The previous directory is retained in Documents\Assistant\backups. Updates requiring new permissions or a native helper change require a new Setup. Test real downloads and browser registration on a separate profile before distributing to users.
