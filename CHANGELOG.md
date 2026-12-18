# Vhome-Assistant | Virtual Home

## 1.0.6 - Korter photo recovery
- Match VHome's watermarked fallback links beyond the first 12 photos and prepare images while filling the form.
- Validate files before sending the gallery. Report failed photo numbers and reasons instead of silently dropping photos.
- Retry missing downloads for five minutes in the same tab without filling the form again. Do not replay an upload into a changed gallery.

## 1.0.5 - Background updates and check times
- Setup 1.1.2 offers Background update for compatible existing files. First installs, browser repairs and permission changes still require the visible Install flow.
- Show the last check and next scheduled check or retry in the toolbar popup.
- Add a Windows integration test for the real scheduled update from a public GitHub release.

## 1.0.4 - Korter photo batches
- Send up to five photos at a time. Verify each group before continuing, including when Korter replaces its file picker.
- Allow delayed previews and report confirmed versus submitted counts. Stop on rejected or unexpected cards without replaying files.
- Upgrading from 1.0.2 or earlier still requires Setup once for open-tab updates.

## 1.0.3 - Updates with open tabs
- Run Setup once to upgrade from 1.0.2 or earlier. This adds the scripting permission to reconnect the assistant without refreshing a site.
- Automatic updates wait for active assistant commands, not for users to close their listing tabs.
- Reattach panels to open pages after installation and updates, leaving unsaved forms in place.

## 1.0.2 - Opera setup and Vhome links
- Setup 1.1.1 verifies the current folder in standard Opera just as it does for Chrome and Opera Air.
- Setup minimizes while working and returns with Finish selected. Partial results identify unverified browsers and allow a targeted retry.
- Click the Vhome logo in a listing panel or the toolbar popup to open Vhome.ge in a separate tab.
- Rerun Setup for installer changes. Automatic extension updates do not replace the Windows installer.

## 1.0.1 - Stable Windows release
- Correct Windows argument handling for the stable GitHub release. The 1.0.0 tag built successfully but was not published by the release job.

## 1.0.0 - Virtual Home for Windows
- Download Vhome-Assistant-Setup.exe for the initial install or repair. Review the browsers and choose Install.
- Signed extension updates check at startup and every six hours. Close supported listing tabs to apply pending updates.
- Requires public access to GitHub release assets for automatic delivery. Setup changes and new permissions may require user approval.
- Includes the original Vhome attribution, GPLv3 notices and local test tools.

## 0.9.9 - Windows release candidate
- Validate the release build, signing process and native updater before stable distribution.
- For this initial installation run Vhome-Assistant-Setup.exe, not the source ZIP.

## 0.9.5 - Release automation
- Build the Windows installer and verify the extension package against a signed checksum before publication.
- Run Chrome form fixtures and Windows checks before releasing a tagged version.

## 0.9.0 - Signed delivery
- Pin the publisher and GitHub channel. Retry failed checks and wait for listing tabs to close.
- Reject modified ZIPs, incompatible manifest changes and downgrades.

## 0.8.0 - Windows setup
- Package the Windows helper, branding and license notices together.
- Add browser-confirmed removal and repair by rerunning Setup.

## 0.7.0 - Virtual Home
- Add Vhome branding, GPLv3 notices and a narrower list of permitted hosts.

## 0.6.84 - Development baseline
- Introduce the update popup and Windows native messaging host.
