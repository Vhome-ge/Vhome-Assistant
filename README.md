# Vhome-Assistant | Virtual Home

[![Windows checks](https://github.com/Vhome-ge/Vhome-Assistant/actions/workflows/release.yml/badge.svg)](https://github.com/Vhome-ge/Vhome-Assistant/actions)
[Virtual Home](https://vhome.ge/) · [Releases](https://github.com/Vhome-ge/Vhome-Assistant/releases) · [Changelog](CHANGELOG.md) · [License](LICENSE)

Vhome-Assistant helps transfer real-estate listing drafts between Vhome, SS.ge, MyHome.ge and Korter.ge. Always review the destination form before publishing. The Assistant does not publish your listing.

## Windows installation

1. Download **[Vhome-Assistant-Setup.exe](https://github.com/Vhome-ge/Vhome-Assistant/releases/latest/download/Vhome-Assistant-Setup.exe)** from the latest stable release. A prerelease is only available from its own release page.
2. Open Setup, review the selected browsers, and click **Install**. Save unfinished work first. Setup minimizes while working. Browser windows and the Windows folder picker still need focus; avoid typing until Setup returns. Check the verified count before choosing **Finish**. For partial results, **Retry** runs only the browsers still checked.
3. The assistant attaches to open listing tabs without reloading their pages. Use the toolbar popup to check the version and control automatic updates.

For an existing installation, automatic updates normally need no Setup. **Install** is the default and verifies the selected browsers. When compatible older files exist, **Background update** can update only the shared files without opening browser windows. It cannot restore an extension removed from a browser.

This is an unpacked developer-mode installation, not a browser-store release. The target is Windows 10/11 with .NET Framework 4.8, on supported Chromium browsers. Setup detects Chrome, Edge, Brave and Opera variants. Edge is off by default. Browser rules, enterprise policy, language, Windows security prompts or changes to browser controls can prevent automated installation. Do not disable Windows security. There is no guarantee of unattended installation. The ZIP alone does not register the helper.

**Repair:** select the affected browsers and click **Install**. Removing the extension from one browser leaves shared files on disk. Setup uses its bundled version or verifies a newer compatible signed release already installed, first using the local repair package and then GitHub. If neither can verify the newer release, use its matching Setup or a newer one.

**Focus:** if Windows blocks the initial switch to a browser, dismiss any open dialog in that browser and choose **Retry**. **Cancel** skips that browser. Setup will not send keystrokes to a different window.

**Remove:** use the popup's uninstall control and confirm in each browser, or remove the extension through that browser's extensions page. Removing the browser extension does not delete the shared helper, files, repair packages, backups or logs.

## Updates

**Upgrading from 1.0.2 or earlier:** run the current Windows Setup once with your browsers selected. Older clients cannot grant the new scripting permission automatically. Wait for active assistant work to finish before running Setup.

With automatic updates enabled, the toolbar checks on browser startup and every six hours; failed downloads retry after 30 minutes. From 1.0.3 onward, open listing tabs do not block updates. If the assistant is copying a listing, filling a form or uploading photos, automatic updates wait for the last command in this browser to finish. The new panel replaces the old one without closing tabs or refreshing the site. Multiple browsers can share the installed folder.

The helper uses the public GitHub Releases endpoint. It validates the pinned publisher signature, version, archive hash, names and manifest policy. It preserves a backup before swapping files and attempts to restore the old folder if the swap fails. A signed release is not a Windows Authenticode signature. Updates that change browser permissions, the approved file list or the Windows helper require a new Setup. A private repository or blocked GitHub connection prevents anonymous updates.

## Local data and permissions

- Copying a listing starts up to four background downloads at once for public photos from VHome, SS, MyHome or Korter. The panel reports how many photos were verified and cached, not how many were uploaded. Fills share exact URLs and in-flight requests within a regular browser profile. Private, non-cacheable and invalid responses are not retained.
- Photo bytes stay in memory: a 128 MiB worker cache and a small memory-only session snapshot (up to 4 MiB encoded) for worker restarts. Entries expire after five minutes by default, or according to server max-age up to 30 minutes. Changing or deleting the draft clears the cache. Missing photos are requested again at fill time. Only URLs, not image bytes, go into the saved draft and clipboard.

- The extension uses browser storage and the clipboard to transfer drafts. Copying a listing can replace clipboard contents. Do not copy sensitive information on shared computers.
- Site access covers listing pages and photo hosts. Uploading a draft sends the selected data and images to the destination site. No listing data is needed for GitHub update checks.
- The debugger permission supports precise clicks for SS and Korter controls. Alarms and native messaging support update checks.
- The scripting permission reconnects the bundled panel to already-open matching tabs after installation and extension reload.
- The installed files, logs and backups live in Documents\Assistant. Helper registrations are per-user and stored under LocalAppData\Assistant\updates. Do not post raw logs containing profile information.

## Test and build

Reliability comes before speed. For asynchronous forms, proceed only after the live control confirms a stable result. Keep the full timeout for slow responses and recheck fields that the site may recalculate. Test delayed, reverted and missing confirmations before shortening a wait. Never replay an upload just because a preview is late.

Edit the scripts in `extension/content/`. The source manifest loads them in order, so the development folder works unpacked. The Windows build combines them into the original `content.js` and restores the installed script list. This keeps existing update helpers compatible without changing permissions. Never edit the generated bundle.

On Windows with PowerShell 7, .NET Framework 4.8, Node.js 24, npm and Google Chrome:

```powershell
npm install --ignore-scripts
npm test
npx playwright install chromium --no-shell
node tests/open-tabs.cjs
node tests/transfer.cjs
node tests/korter-photos.cjs
npm run test:windows
pwsh -File installer/Build.ps1
node tests/open-tabs.cjs --packed
```

The Chrome tests intercept pages with local fixtures. The Windows tests use a separate temporary signing identity and installation directory. No listing is published. Building Setup uses the existing public channel file and does not require a private key.

After extraction, choosing one destination opens its form for manual filling. “ყველას შევსება” opens the other three sites and attempts to fill each empty form once, without publishing. Yellow means pending, green means a confirmed fill, orange means review or skipped, and red means an error. Check each tab for login prompts, restored drafts or verification warnings. Refreshing does not repeat a claimed automatic fill.

The optional replacement checkbox applies to one Fill All operation. It can discard work and photos restored by the destination sites. With it off, use the replacement button on a specific occupied form instead. Replacement requires a recognized site reset control and an empty form. Some sites require their own confirmation or manual clearing. A manual fill can reuse an empty tab for a new draft. Links are session-only: after restarting or reloading the extension, preview the current draft again.

Optional transfer check: `node tests/transfer.cjs --live` opens VHome listing 100678 and the SS create page in a disposable profile, verifies Preview, then replaces the local draft to test rejection. It never clicks Fill or Publish.

Optional photo integration check: `node tests/korter-photos.cjs --live` downloads VHome listing 100678 and its 15 photos in a disposable profile, then forces the fallback path. The Korter destination stays simulated. This check depends on the public listing remaining available and unchanged.

Optional live checks: `node tests/live-listings.cjs` reads public listings and opens previews in a disposable Chrome profile. `node tests/live-listings.cjs --ss-form 100588` checks the live SS form using VHome listing 100588 (also supports 100675 and 100678). It blocks navigation and non-GET/HEAD page requests during filling, so photo uploads are expected to fail. Neither command publishes a listing. Expired listings, login requirements or site access restrictions can prevent live checks.

Optional live upgrade test: after building, run `pwsh -File tests/live-update.ps1 -From 1.0.3 -To 1.0.4`, substituting the latest public version for the target. Requires the approved older ZIP in dist, both approvals, matching permissions, Chrome for Testing and network access. It registers a temporary per-user Chrome native host for a disposable extension ID, waits for the real two-minute alarm and checks four open fixture forms, the installed version and the backup. It removes the test host and directory on exit.

## Publish an official version

1. Update the three-part version and matching name in `extension/manifest.json`. Update `CHANGELOG.md`, review the diff and run both test suites.
2. From the original Windows publisher account run `pwsh -File release/Prepare.ps1 -Approve`. This creates assets under `dist/` and a signed approval in `release/approved/`. Never replace an existing approval or distribute a test installer.
3. Commit the code and signed approval, then push main and the matching tag, e.g. `v1.0.0`. GitHub Actions runs the tests, rebuilds the ZIP and Setup, verifies the ZIP against the offline signature and publishes the release. Tags beginning with v0. are prereleases. Only a stable release becomes the automatic update target.
4. Verify an anonymous download and test on a separate Windows profile. Never ship a GitHub token in the client.

The publisher key is protected by Windows DPAPI under %LOCALAPPDATA%\AssistantPublisher outside the checkout. Retain access to that account and key. Forks must use their own release identity and channel and change the workflow repository guard. A clean publisher can create a new channel with `release/New-Channel.ps1 -Repository OWNER/REPO` only when no channel or key already exists. Replacing a production key requires redistributing Setup.

## Open source

Copyright (C) 2026 Virtual Home (Vhome.ge). Licensed under [GPL-3.0-only](LICENSE) with the attribution term in [NOTICE.txt](NOTICE.txt). Retain the original attribution and identify modified versions. Distribute corresponding source with covered binaries under the applicable GPL terms. No warranty. Third-party listings and photos are not part of this license.
