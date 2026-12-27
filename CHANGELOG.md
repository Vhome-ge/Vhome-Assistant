# Vhome-Assistant | Virtual Home

## 1.3.2 - Parallel form filling, shared photo cache and draft recovery

This release includes the development builds 1.1.3 through 1.3.1 below. Fill All opens the other three sites and reports their results separately. Review the address, price, photo count and warnings before publishing. The extension does not publish.

Known limitations: VHome can require a confirmation for an old form. Inactive tabs can still be slower. Korter may restore a previous draft or reject collage photos. SS previews do not guarantee server storage when signed out.

### Restored VHome forms and Korter gallery progress

* Show the site's own VHome confirmation for authorized replacements while the source tab is still selected.
* Continue past local previews with a visible Korter collage warning without counting them as successful uploads.

## 1.3.1 - Background form timing (unreleased)

* Use worker timers for short waits in hidden create tabs, retaining local fallback and field stability checks.

## 1.3.0 - Korter photo controls (unreleased)

- Support the icon-only failed-upload toolbar, excluding rotation and deletion. Stop on unknown layouts.

## 1.2.9 - Source navigation and Korter upload recovery (unreleased)

- Check the live tab and clicked listing after in-page navigation. Refresh matching recaptures, and distinguish a page mismatch from a changed draft.
- Retry explicitly failed Korter photos once via identifiable native retry buttons. Never replay batches or click ambiguous controls.
- Report Korter batch elapsed time alongside form fill time and show street and field progress.

## 1.2.8 - MyHome fill time (unreleased)

- Prepare MyHome files during field entry. Show street search separately and move to the next spelling on fresh, settled nonmatching suggestions.

## 1.2.7 - Fill progress and preferences (unreleased)

- Remember the Fill All replacement checkbox in the current browser profile. Default off; only a user click starts a new batch.
- Show gallery and field checks during parallel fills, overall elapsed time, and yellow for partial results. Missing price or failed photos are errors.
- Wake SS and MyHome gallery checks on image load while retaining the final verification and timeout safeguards.

## 1.2.6 - SS recovery checks (unreleased)

- Keep the replacement prompt for local previews. Report mismatched saved galleries and incompatible form data instead of silently stopping.

## 1.2.5 - Retry in a fresh form (unreleased)

- On SS and MyHome, when the current page has no safe reset button, an explicit retry starts one fresh form for the same site and draft. No automatic retry loop.

## 1.2.4 - VHome reset (unreleased)

- Recognize the exact icon-prefixed clear-form label on VHome upload pages and exercise it in both replacement flows.

## 1.2.3 - SS restored listing (unreleased)

- Recognize the current SS start-new button only in the unfinished listing prompt. Test both manual and automatic replacement.
- Report a skipped house number on MyHome without assuming the control was disabled.

## 1.2.2 - Draft and gallery isolation (unreleased)

- Recheck the current source, capture time and image list before file delivery and each Korter batch. Stop when the draft changes.
- Offer one-time replacement on create pages using a recognized site reset control. Require an empty, stable form before filling again.
- Restore recent VHome captures on page reload, retire stale actions, and keep clipboard writes off the critical path.
- Preserve Georgian street names with Roman lane numbers and match the first Tabori Mountain lane in Ortachala.

## 1.2.1 - Background MyHome search (unreleased)

- Open the city and street menus in inactive tabs, with one bounded retry for initially blank city fields.

## 1.2.0 - MyHome amenities (unreleased)

- Sequence amenity selections, re-read them after photos, and report missing controls rather than clicking headings. Map electricity to the current label.

## 1.1.9 - MyHome address confirmation (unreleased)

- Wait for a stable city and street suggestion, ignore district subtitles, and verify dependent controls before reporting a match.

## 1.1.8 - Automatic and direct filling (unreleased)

- Ignore MyHome account phone and hidden initialization fields and Korter's default city and promotion rank during empty-form checks. Retain draft and gallery guards.
- Verify MyHome's selected currency and slider destination in background tabs and re-read VHome choice groups after React replaces them.
- Compare direct and automatic values on the live SS page with network writes blocked via `node tests/fill-all-live.cjs --compare`.

## 1.1.7 - SS gallery readback (unreleased)

- Recognize icon-only photo controls and tolerate replacement of the file input. Report local previews separately from confirmed gallery images.

## 1.1.6 - Confirmed multi-site fill (unreleased)

- Show pending, verified, skipped and failed results from destination tabs. Opening a tab is never a completed fill.
- Wait for the actual form before claiming a one-shot job; skip occupied forms and preserve the draft after a user edit.
- Select and verify SS wizard tiles in their own groups, including when scrolled off screen.

## 1.1.5 - VHome photo verification and Korter project addresses (unreleased)

- Check VHome gallery tiles against the original photo count even if the site resets its file input. Ignore default contact placeholders when checking for an empty VHome form.
- Do not infer a street from neighboring Korter projects when only a district is provided.

## 1.1.4 - Fill empty forms and retry linked drafts (unreleased)

- Open all other portals and start a one-time fill on eligible empty forms. Never publish or repeat on refresh.
- Allow retry after copying the same listing again. Offer an explicit relink for a different listing.
- On a missing VHome v3 gallery photo, try the matching watermarked v2 image only for a verified CDN path and HTTP 404.

## 1.1.3 - In-memory gallery preparation (unreleased)

- Start preparing public photos when a listing is copied. Report the ready count separately from upload confirmation.
- Share verified downloads between destination tabs and retain a small RAM-only snapshot across worker restarts. Discard it on draft replacement or deletion.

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
