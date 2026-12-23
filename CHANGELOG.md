# Vhome-Assistant | Virtual Home

## 1.1.2 - Korter address and photo confirmation

- Wait for a unique, stable street suggestion. Retry with a shorter search while requiring the full mapped street after selection, before filling the house number.
- Load offscreen gallery thumbnails for confirmation. Allow delayed batches to finish without resending them; report the pending and unsent counts on timeout.
- For new VHome listings with missing watermarked photos, probe for media readiness for up to 90 seconds. Recheck the draft and ID before sending the files.

### Also included: district-aware SS addresses and linked forms

- Resolve Mikheil Tamarashvili only with a matching Tbilisi district. Check the selected SS label before filling the building number.
- Open one or all destination forms from a saved listing. During the session, stop a linked form if another listing replaces the draft. Never fill on open.

### Also included: form verification and modular site code

- Check live fields after site updates. Recover eligible empty fields once and report unresolved changes first.
- Show elapsed time, recovered fields and expandable fill details in the completion panel.
- Split the content script into site readers, handlers and common draft, panel and photo code. Keep the existing installed package layout.
- Reuse successfully decoded, versioned VHome WebPs across tabs in the same browser. Clear cached photos on draft changes.
- Retry failed SS and MyHome downloads before sending the batch. Keep incomplete batches out of SS, MyHome and VHome galleries.
- Ignore unrelated initial state scripts when reading Korter listings.
- Use the Assistant version for Setup as well.

## Setup 1.1.6 - Browser focus recovery

- Offer one retry for a blocked browser window before opening a setup tab. Do not treat a focus failure as a reason to restart Opera Air.
- Require both Windows Server 2022 and 2025 test jobs before publishing. These automated checks do not simulate every desktop or browser policy.

## Setup 1.1.5 - Edge and Opera Air

- Recognize Edge's Developer mode, extensions menu and list controls. Verify the selected directory and check the Details URL against the extension ID.
- Request Opera Air accessibility after navigation and wait for renderers together. Reuse the first verified card until navigation invalidates it.
- Add a manual Windows Server 2022/2025 test matrix without a release step.

## Setup 1.1.4 - Single installation and repair

- Reuse a newer signed release when repairing a browser. Distinguish a file preparation failure from a failed browser check.
- Default to Install for selected browsers, using a single shared folder with automatic updates.
- Avoid rewriting unchanged update helpers, verify the exact installation folder, and cache signed repair packages for offline retries.

## 1.0.9 - Verify live controls before continuing

- Confirm SS city and street selections after blur and recheck the address after filling. Skip dependent fields if the city is unconfirmed.
- Wait for stable currency and price values on SS, MyHome and Korter. Recheck prices after photo handling and flag later edits.
- Verify VHome fields after replacement and wait for a stable gallery count. Avoid overwriting manually selected photos.
- Test late responses, temporary selections, replaced fields and gallery counter resets in Chrome.

## 1.0.8 - Faster photo recovery and safer batch confirmation

- Use the verified watermarked alternative immediately on a VHome CDN 404. Keep backoff on transient errors.
- Prepare SS photos alongside form entry, preserve manual file selections, and proceed sooner on an exact, stable city option.
- Check the listing ID and confirmed image identities during Korter gallery confirmation, including the final batch.

## 1.0.7 - Draft safety and SS field checks

- Protect restored VHome data, avoid concurrent fills and prevent stale drafts from returning after deletion.
- Preserve MyHome prices when USD selection fails or the amount changes during filling.
- Match exact SS amenity labels, check selection state and report unavailable choices. Avoid duplicate city names and irrelevant street warnings in previews.
- Add optional live extraction and SS readback tests in a temporary browser profile.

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
