// Vhome-Assistant | Copyright (C) 2026 Virtual Home (Vhome.ge)
// SPDX-License-Identifier: GPL-3.0-only
(() => {
  if (!/(\.|^)korter\.ge$|(\.|^)vrgeorgia\.ge$|(\.|^)vhome\.ge$/.test(location.hostname)) return;
  if (window.__korterVrListingAssistantV0520) return;
  window.__korterVrListingAssistantV0520 = true;
  document.getElementById('kv-listing-assistant')?.remove();

  const { saveDraft, getDraft } = window.__SSLA_DRAFT;
  const wait = window.__SSLA_WAIT || (ms => new Promise(resolve => setTimeout(resolve, ms)));
  const clean = (value) => String(value ?? '').replace(/\s+/g, ' ').trim();
  const host = location.hostname;
  const isKorter = host.includes('korter.ge');
  const isVr = /(^|\.)(?:vrgeorgia|vhome)\.ge$/.test(host);
  const vrSourceDomain = /(^|\.)vhome\.ge$/.test(host) ? 'vhome.ge' : 'vrgeorgia.ge';
  const isVrSourceName = (value) => /^(?:vrgeorgia|vhome)\.ge$/i.test(clean(value));
  const isKorterCreate = () => isKorter && location.pathname.includes('/property/create');
  const isVrUpload = () => isVr && location.pathname.includes('/upload');
  const isCreatePage = () => isKorterCreate() || isVrUpload();

  const transfer = { busy: false };
  const reader = {
    clean, normalizeListing, normalizeImageUrls, extractFeatureFlags,
    inferPropertyType, inferCommercialType, inferDealType, meta, firstMatch, numberFrom
  };

  const { extractVrGeorgiaListing, readVrListingSchema, extractVrAddress, resolveCanonicalAddressStreet, inferBuildingStatus, inferVrRenovation } =
    window.__SSLA_VHOME_READER({
      ...reader,
      vrSourceDomain, streetOnly, houseNumberFromStreet, normalizeStreetName, addressDb,
      korterStreetType, addressKey, streetAliasNeedles, englishStreetToGeorgianVariants, phone, num
    });

  const { isKorterListingPage, isKorterProjectPage, extractKorterListing, extractKorterProject } =
    window.__SSLA_KORTER_READER({
      ...reader,
      isKorter, isKorterCreate, extractVrAddress, inferBuildingStatus, inferVrRenovation
    });

  const { retryKorterPhotos, prepareKorterPhotos, setImages, korterImagePreviewCount, coverPattern, visibleKorterWarnings, chooseKorterCover } =
    window.__SSLA_KORTER_PHOTOS({
      wait, clean, isKorterCreate, panel, status, updateButtonHints, getDraft,
      transfer, normalizeImageUrls, sourceImageLimit, imageKey, shouldSkipImageUrl, isVisible
    });

  const isVrListingPage = () => isVr && !isVrUpload() && /\/property\/[^/?#]+\/?$/.test(location.pathname);
  const isListingPage = () => isVrListingPage() || isKorterListingPage() || isKorterProjectPage();

  let persistentPanel = null;

  function keepPanelMounted(box) {
    const extensionId = globalThis.chrome?.runtime?.id;
    let queued = false;
    let stopped = false;
    const stop = () => {
      stopped = true;
      observer.disconnect();
      window.removeEventListener('pageshow', remount);
    };
    const remount = () => {
      queued = false;
      if (stopped) return;
      try {
        if (extensionId && globalThis.chrome?.runtime?.id !== extensionId) return stop();
      } catch { return stop(); }
      const current = document.getElementById(box.id);
      if (current && current !== box) return stop();
      if (!box.isConnected && document.documentElement) document.documentElement.appendChild(box);
    };
    // VHome hydration can remove nodes injected before its initial render.
    // Reattach the same panel so its handlers, log and saved layout survive.
    const observer = new MutationObserver(() => {
      if (box.isConnected || queued || stopped) return;
      queued = true;
      queueMicrotask(remount);
    });
    observer.observe(document, { childList: true, subtree: true });
    window.addEventListener('pageshow', remount);
  }

  function panel() {
    let box = document.getElementById('kv-listing-assistant');
    if (box) return box;
    if (isVr && persistentPanel) {
      document.documentElement?.appendChild(persistentPanel);
      return persistentPanel;
    }
    box = document.createElement('div');
    box.id = 'kv-listing-assistant';
    box.style.cssText = [
      'position:fixed', 'z-index:2147483647', 'right:18px', 'bottom:18px', 'width:330px',
      'background:#111827', 'color:white', 'border-radius:8px', 'box-shadow:0 12px 34px rgba(0,0,0,.32)',
      'font:13px Arial,sans-serif', 'padding:12px', 'box-sizing:border-box'
    ].join(';');
    box.innerHTML = '' +
      '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px">' +
      '<strong>Vhome-Assistant</strong><div style="display:flex;align-items:center;gap:7px"><span id="kvla-state" class="kvla-state-icon" title="Status"></span><button id="kvla-min" style="border:0;background:#334155;color:white;border-radius:5px;padding:3px 7px;cursor:pointer">_</button></div></div>' +
      '<div id="kvla-body">' +
      '<button id="kvla-extract" class="kvla-btn primary">განცხადების აღება</button>' +
      '<button id="kvla-fill" class="kvla-btn primary">ფორმის შევსება / ატვირთვა</button>' +
      '<button id="kvla-photo-retry" type="button" class="kvla-btn" hidden>მხოლოდ ფოტოების ხელახლა ცდა</button>' +
      '<button id="kvla-preview" class="kvla-btn">Draft Preview</button>' +
      '<button id="kvla-cover" type="button" class="kvla-btn" hidden>მთავარი ფოტოს შეცვლა</button>' +
      '<div id="kvla-choices" style="display:none;grid-template-columns:repeat(3,1fr);gap:5px;max-height:170px;overflow:auto;margin-top:6px"></div>' +
      '<pre id="kvla-status">მზადაა</pre>' +
      '</div>';
    const style = document.createElement('style');
    style.textContent = '.kvla-btn{width:100%;border:0;border-radius:6px;background:#374151;color:white;padding:8px 10px;font-weight:700;cursor:pointer;margin-top:7px}.kvla-btn.primary{background:#2563eb}.kvla-state-icon{display:inline-flex;align-items:center;justify-content:center;width:18px;height:18px;box-sizing:border-box;border-radius:50%;font:700 14px/1 Arial,sans-serif;color:transparent}.kvla-state-success{color:#22c55e}.kvla-state-warning{color:#f59e0b}.kvla-state-error{color:#ef4444}.kvla-state-working{border:2px solid #4b5563;border-top-color:#fbbf24;animation:kvla-rot .8s linear infinite}#kvla-status{white-space:pre-wrap;margin:9px 0 0;line-height:1.35;color:#d1d5db;background:#0b1220;border:1px solid #334155;border-radius:6px;padding:8px;max-height:230px;overflow:auto;font:12px Consolas,monospace}.kvla-working #kvla-status,.kvla-warning #kvla-status{border-color:#f59e0b}.kvla-success #kvla-status{border-color:#22c55e}.kvla-error #kvla-status{border-color:#ef4444}.kvla-log-line{display:block;min-height:1.35em}.kvla-log-success{color:#86efac}.kvla-log-warning{color:#fdba74}.kvla-log-error{color:#fca5a5}.kvla-log-neutral{color:#d1d5db}.kvla-spin{display:inline-block;width:10px;height:10px;border:2px solid #94a3b8;border-top-color:#fbbf24;border-radius:50%;animation:kvla-rot .8s linear infinite;margin-right:6px}@keyframes kvla-rot{to{transform:rotate(360deg)}}';
    box.appendChild(style);
    document.documentElement.appendChild(box);
    window.__SSLA_LOG_UI.installPanelBehavior(box, { bodySelector: '#kvla-body', minimizeSelector: '#kvla-min' });
    box.querySelector('#kvla-extract').addEventListener('click', window.__SSLA_LOG_UI.command(extractAndSave));
    box.querySelector('#kvla-fill').addEventListener('click', window.__SSLA_LOG_UI.command(fillFromDraft));
    box.querySelector('#kvla-photo-retry').addEventListener('click', window.__SSLA_LOG_UI.command(retryKorterPhotos));
    box.querySelector('#kvla-preview').addEventListener('click', window.__SSLA_LOG_UI.command(previewDraft));
    box.querySelector('#kvla-cover').addEventListener('click', chooseKorterCover);
    if (isVr) {
      persistentPanel = box;
      keepPanelMounted(box);
      if (isVrListingPage()) {
        const take = box.querySelector('#kvla-extract');
        const label = take.textContent;
        take.disabled = true;
        take.textContent = 'განცხადება იტვირთება...';
        // A server-rendered page can be replaced by a second document while
        // the worker is starting. Do not offer capture on the transient shell.
        window.__SSLA_WAIT_STABLE(() =>
          document.readyState === 'complete' && document.querySelector('h1'), 4500, 500)
          .then(() => { take.disabled = false; take.textContent = label; });
      }
    }
    updateButtonHints();
    return box;
  }

  function status(message, state) {
    const box = panel();
    const text = typeof message === 'string' ? message : JSON.stringify(message, null, 2);
    const ui = window.__SSLA_LOG_UI;
    const mode = state || ui.statusMode(text, /ვავსებ|იტვირთება|ვაგროვებ|ვირჩევ/);
    box.classList.remove('kvla-working', 'kvla-success', 'kvla-warning', 'kvla-error');
    if (mode) box.classList.add('kvla-' + mode);
    const icon = box.querySelector('#kvla-state');
    icon.className = 'kvla-state-icon' + (mode ? ' kvla-state-' + mode : '');
    icon.textContent = mode === 'success' ? '✓' : mode === 'warning' ? '!' : mode === 'error' ? '✕' : '';
    icon.title = mode === 'success' ? 'წარმატებით დასრულდა' : mode === 'warning' ? 'გამოტოვებულია / შესამოწმებელია' : mode === 'error' ? 'შეცდომა' : mode === 'working' ? 'მუშაობს' : 'Status';
    box.querySelector('#kvla-status').innerHTML = (mode === 'working' ? '<span class="kvla-spin"></span>' : '') + ui.render(text, 'kvla');
  }

  function statusMode(text) { return window.__SSLA_LOG_UI.statusMode(text, /ვავსებ|იტვირთება|ვაგროვებ|ვირჩევ/); }

  function escapeHtml(value) {
    return String(value).replace(/[&<>]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[ch]));
  }

  function updateButtonHints() {
    const box = document.getElementById('kv-listing-assistant');
    if (!box) return;
    box.querySelector('#kvla-extract').style.display = isListingPage() ? 'block' : 'none';
    box.querySelector('#kvla-fill').style.display = isCreatePage() ? 'block' : 'none';
    if (isKorter && !box.dataset.moving) {
      const first = document.querySelector('[data-is-upload-error="false"]');
      const rejected = isKorterCreate() && first && visibleKorterWarnings(first).some(text => coverPattern.test(text));
      box.querySelector('#kvla-cover').hidden = !rejected;
      if (!rejected) box.querySelector('#kvla-choices').style.display = 'none';
    }
  }


  let capturing = false;
  async function extractAndSave() {
    if (capturing) return;
    capturing = true;
    panel().querySelector('[data-form-links]')?.remove();
    try {
      if (!isListingPage()) throw new Error('ჯერ გახსენი Korter/VRGeorgia/VHome განცხადების გვერდი.');
      status('ვაგროვებ განცხადებას...', 'working');
      const listing = extractGenericListing();
      const page = location.pathname;
      const pageId = isVr && page.match(/(?:-|\/)(\d{4,})\/?$/)?.[1];
      if (pageId && String(listing.sourceListingId) !== pageId) throw new Error('გვერდზე ჯერ სხვა განცხადების მონაცემებია. დაელოდეთ ჩატვირთვას.');
      if (isVr && listing.images.length) {
        const retries = await window.__SSLA_VR_RETRIES(listing.images, readVrListingSchema()).catch(() => ({}));
        if (Object.keys(retries).length) listing.raw.photoRetries = retries;
      }
      if (page !== location.pathname) throw new Error('განცხადება შეიცვალა. აირჩიეთ მიმდინარე განცხადება.');
      await saveDraft(listing);
      const projectNotice = listing.raw?.sourceKind === 'korter_project'
        ? '\n\nშესამოწმებელია: ეს Korter-ის პროექტის გვერდია. ფასი, ფართი და ოთახები აღებულია ყველაზე იაფი ხელმისაწვდომი ტიპის „-დან“ მნიშვნელობებიდან.'
        : '';
      const photoNotice = listing.raw?.photoCount > listing.images.length
        ? '\n\nშესამოწმებელია: აღებულია ' + listing.images.length + '/' + listing.raw.photoCount + ' ფოტო.' : '';
      status(summary(listing) + projectNotice + photoNotice + '\n\nDraft შენახულია.', projectNotice || photoNotice ? 'warning' : 'success');
      window.__SSLA_LOG_UI.destinations(panel(), listing, next => status(summary(next)));
    } catch (error) {
      status('შეცდომა: ' + (error.message || error), 'error');
    } finally { capturing = false; }
  }

  async function previewDraft() {
    let draft;
    try { draft = await getDraft({box:panel(), status}); }
    catch (error) { return status('შეცდომა: ' + error.message, 'error'); }
    status(draft ? summary(draft) + '\n\n' + JSON.stringify(draft, null, 2).slice(0, 2500) : 'Draft არ არის შენახული');
  }

  async function fillFromDraft(event, auto) {
    if (transfer.busy) return;
    transfer.busy = true;
    try {
      if (!isCreatePage()) throw new Error('ჯერ გახსენი Korter create ან VRGeorgia/VHome upload გვერდი.');
      const listing = await getDraft({box:panel(), status, auto, inspect:formState});
      if (!listing) throw new Error('Draft ვერ მოიძებნა. ჯერ რომელიმე listing-ზე დააჭირე "განცხადების აღება".');
      if (formState() === 'occupied') return window.__SSLA_DRAFT.offerReplace(status, listing, formState, ref => fillFromDraft(null, ref), auto);
      status('ვავსებ ფორმას...\n' + summary(listing), 'working');
      const result = await window.__SSLA_REVIEW(review => isVr ? fillVrGeorgia(listing, review) : fillKorter(listing, review));
      if (!isVr && auto?.startedAt) result.totalMs = Date.now() - auto.startedAt;
      return window.__SSLA_LOG_UI.showResult(result, status, panel());
    } catch (error) {
      status('შეცდომა: ' + (error.message || error), 'error');
    } finally {
      transfer.busy = false;
    }
  }


  function extractGenericListing() {
    if (isVr) return extractVrGeorgiaListing();
    if (isKorterListingPage()) return extractKorterListing();
    if (isKorterProjectPage()) return extractKorterProject();
    throw new Error('ამ საიტიდან განცხადების აღება არ არის მხარდაჭერილი.');
  }

  async function fillVrGeorgia(listing, review) {
    if (!window.__SSLA_VHOME_ADAPTER) throw new Error('VHome adapter ვერ ჩაიტვირთა. განაახლეთ ექსტენშენი და გვერდი.');
    return window.__SSLA_VHOME_ADAPTER.fill(listing, { normalizeImageUrls, fetchImageBlob: window.__SSLA_FETCH_IMAGE, prepareImageFileBlob }, review);
  }

  async function fillKorter(listing, review) {
    const filled = [], skipped = [];
    const previousId = clean(document.getElementById('externalId')?.value);
    const sourceId = clean(listing.sourceListingId);
    if (korterImagePreviewCount() || (previousId && sourceId !== previousId)) {
      throw new Error('Korter: შესაძლოა სხვა განცხადების მონაცემებია. ჯერ გაასუფთავეთ ფორმა.');
    }
    const propertyType = mapKorterPropertyType(listing);
    await ensureKorterCategory(listing, filled, skipped);
    // Only prepare files here. Dispatch still requires the final form and gallery checks.
    const photos = korterImagePreviewCount() ? null : prepareKorterPhotos(listing, sourceImageLimit(listing, 30));
    await window.__SSLA_WAIT_STABLE(() => {
      const city = document.querySelector('input[name="custom.geoObjectSearch"]');
      return city && isVisible(city) && !city.disabled && city;
    }, 1200, 250);
    const citySelected = await fillKorterCity(listing.location || 'თბილისი', filled, skipped);
    const korterAddress = resolveKorterMappedAddress(listing);
    const houseNumber = normalizeKorterHouseNumber(listing.houseNumber || houseNumberFromStreet(listing.street));
    window.__SSLA_DRAFT.phase?.('street');
    const streetSelected = citySelected && await fillKorterMappedStreet(korterAddress, filled, skipped, review.canRecover);
    if (streetSelected && houseNumber && korterHasHouseNumber(houseNumber)) {
      filled.push('სახლის ნომერი: ' + houseNumber);
    } else if (streetSelected) {
      // Let Korter refresh its map-backed house-number index after the street
      // autocomplete is committed; otherwise a valid number can be rejected.
      const automatic = houseNumber && await window.__SSLA_WAIT_STABLE(() => korterHasHouseNumber(houseNumber), 1800, 300);
      if (automatic) filled.push('სახლის ნომერი: ' + houseNumber);
      else await fillKorterHouseNumber(houseNumber, filled, skipped);
    } else if (houseNumber) {
      skipped.push('სახლის ნომერი: ქუჩის დადასტურებას ელოდება');
    }
    window.__SSLA_DRAFT.phase?.('fields');
    if (propertyType === 'ბინა') openKorterApartmentSection();
    await wait(350);
    if (propertyType === 'ბინა') {
      await fillKorterField(['floorNumber'], ['სართული'], listing.floor, 'სართული', filled, skipped);
      await fillKorterField(['floorCount'], ['სართულიანობა', 'სართულები'], listing.totalFloors, 'სართულიანობა', filled, skipped);
    } else if (propertyType === 'სახლი') {
      skipped.push('სართული: ამ ტიპზე ველი არ მოითხოვება');
      await fillKorterField(['floorCount'], ['სართულიანობა', 'სართულები'], listing.totalFloors, 'სართულიანობა', filled, skipped);
    } else {
      skipped.push('სართული: ამ ტიპზე ველი არ მოითხოვება');
      skipped.push('სართულიანობა: ამ ტიპზე ველი არ მოითხოვება');
    }
    if (propertyType !== 'ნაკვეთი') {
      await selectKorterRadio('roomCount', listing.rooms, 5, 'ოთახები', filled, skipped, ['ოთახების რაოდენობა', 'ოთახები']);
      await selectKorterRadio('bedroomCount', listing.bedrooms, 4, 'საძინებლები', filled, skipped, ['საძინებლების რაოდენობა', 'საძინებლები']);
      await selectKorterRadio('bathroomCount', listing.bathrooms, 3, 'სველი წერტილი', filled, skipped, ['სველი წერტილი', 'სააბაზანო']);
    }
    const areaField = propertyType === 'ნაკვეთი' ? ['landArea'] : ['area'];
    await fillKorterField(areaField, ['ფართი', 'ნაკვეთის ფართი'], listing.houseAreaM2 || listing.landAreaM2, 'ფართი', filled, skipped);
    await fillKorterField(['description.ka-GE'], ['აღწერა'], listing.description, 'აღწერა', filled, skipped);
    await fillKorterField(['externalId'], ['განცხადების ID', 'ID'], listing.sourceListingId, 'განცხადების ID', filled, skipped);
    const price = await fillKorterPrice(listing, skipped);
    await setImages(listing, filled, skipped, { max: sourceImageLimit(listing, 30), photos });
    const sameId = () => !sourceId || clean(findKorterControl(['externalId'], ['განცხადების ID'])?.value) === sourceId;
    const canRepair = () => review.canRecover() && sameId();
    if (propertyType === 'ბინა') await verifyKorterFloors(listing, filled, skipped, canRepair);
    const field = (name, label, expected, numeric) => ({
      label, expected, numeric, find:() => findKorterControl([name], [label]),
      repair: (el, value) => {
        if (canRepair() && (el.name === name || el.id === name)) setField(el, value);
      }
    });
    const checks = [
      field(areaField[0], 'ფართი', listing.houseAreaM2 || listing.landAreaM2, true),
      field('description.ka-GE', 'აღწერა', listing.description, false),
      {label:'განცხადების ID', expected:sourceId, find:() => findKorterControl(['externalId'], ['განცხადების ID'])},
      {label:'ქალაქი', expected:listing.location || 'თბილისი', find:() => findKorterControl(['custom.geoObjectSearch'], ['ქალაქი'])}
    ];
    if (propertyType === 'სახლი') checks.push(field('floorCount', 'სართულიანობა', listing.totalFloors, true));
    for (const [name, label, value, limit] of [
      ['roomCount','ოთახები',listing.rooms,5], ['bedroomCount','საძინებლები',listing.bedrooms,4],
      ['bathroomCount','სველი წერტილი',listing.bathrooms,3]
    ]) {
      const selector = 'input[type="radio"][name="' + name + '"]';
      if (document.querySelector(selector)) checks.push({
        label, expected:Math.min(limit, Math.round(Number(value))), numeric:true,
        find:() => document.querySelector(selector + ':checked')
      });
    }
    await review.verify({filled, skipped}, checks);
    if (streetSelected && !korterHasStreet(korterAddress.mapping.korterAddress)) {
      const index = filled.findIndex(line => line.startsWith('ქუჩა:'));
      if (index >= 0) filled.splice(index, 1);
      skipped.push('შეცდომა: Korter-მა ქუჩა საბოლოოდ ვერ დაადასტურა');
    }
    const numberIndex = filled.findIndex(line => line.startsWith('სახლის ნომერი:'));
    if (numberIndex >= 0 && !korterHasHouseNumber(houseNumber)) {
      filled.splice(numberIndex, 1);
      skipped.push('შეცდომა: Korter-მა სახლის ნომერი საბოლოოდ ვერ დაადასტურა');
    }
    if (price) {
      if (korterPriceMatches(price)) filled.push('ფასი: ' + price.amount + ' ' + price.currency);
      else {
        skipped.push('შეცდომა: ფასი/ვალუტა საბოლოო გადამოწმებაზე შეიცვალა; გადაამოწმეთ თანხა');
      }
    }
    collectKorterValidationErrors(skipped);
    return { filled, skipped };
  }

  async function verifyKorterFloors(listing, filled, skipped, canRepair = () => true) {
    // A linked complex may supply its own floor count after the street lookup.
    const fields = [
      ['floorCount', 'სართულიანობა', listing.totalFloors],
      ['floorNumber', 'სართული', listing.floor]
    ].filter(([, label, value]) => filled.includes(label) && Number.isInteger(Number(value)) && Number(value) > 0);
    const matches = (input, value) => !!input && input.getAttribute('data-invalid') !== 'true' && Number(input.value) === Number(value);
    for (const [id,, value] of fields) {
      const input = document.getElementById(id);
      if (input && !input.disabled && !input.readOnly && input !== document.activeElement && !matches(input, value) && canRepair()) setField(input, String(value));
    }
    if (fields.length) await wait(650);
    for (const [id, label, value] of fields) {
      if (matches(document.getElementById(id), value)) continue;
      filled.splice(filled.indexOf(label), 1);
      skipped.push('შეცდომა: Korter: ' + label + ' ვერ დადასტურდა (' + value + ')');
    }
  }

  function korterPriceForListing(listing) {
    const amount = Number(listing.priceUsd);
    return Number.isFinite(amount) && amount > 0 ? { currency: 'USD', amount } : null;
  }

  function korterPriceControls() {
    const input = findKorterControl(['price'], ['ფასი']);
    const root = input?.closest('[data-numeric-input-wrapper="true"]');
    const choices = root ? Array.from(root.querySelectorAll('[data-selected]'))
      .filter(el => isVisible(el) && /^(?:GEL|USD)$/.test(clean(el.textContent))) : [];
    return { input, choices };
  }

  function korterPriceMatches(price) {
    const { input, choices } = korterPriceControls();
    const active = choices.filter(el => el.getAttribute('data-selected') === 'true');
    return !!input && !input.disabled && input.getAttribute('data-invalid') !== 'true'
      && numberFrom(input.value) === price.amount
      && active.length === 1 && clean(active[0].textContent) === price.currency;
  }

  async function fillKorterPrice(listing, skipped) {
    const price = korterPriceForListing(listing);
    const { input, choices } = korterPriceControls();
    if (!input || input.disabled) {
      skipped.push('ფასი: ველი ვერ მოიძებნა ან გამორთულია');
      return null;
    }
    if (!price) {
      skipped.push('ფასი: წყაროს USD თანხა ვერ დადასტურდა; გამოტოვა');
      return null;
    }
    const target = choices.filter(el => clean(el.textContent) === price.currency);
    if (target.length !== 1) {
      skipped.push('შეცდომა: ფასი: ' + price.currency + ' ვალუტის კონტროლი ვერ დადასტურდა; თანხა არ ჩაიწერა');
      return null;
    }
    const previousAmount = input.value;
    const previousCurrency = choices.filter(el => el.getAttribute('data-selected') === 'true');
    if (target[0].getAttribute('data-selected') !== 'true') {
      // The portal converts any retained amount on switch.
      setField(input, '');
      mouseClick(target[0]);
    }
    const ready = await window.__SSLA_WAIT_STABLE(() => {
      const controls = korterPriceControls();
      const active = controls.choices.filter(el => el.getAttribute('data-selected') === 'true');
      return active.length === 1 && clean(active[0].textContent) === price.currency &&
        controls.input && !controls.input.disabled && !controls.input.readOnly && controls.input;
    }, 1500, 200);
    if (!ready) {
      const current = korterPriceControls();
      const active = current.choices.filter(el => el.getAttribute('data-selected') === 'true');
      if (previousAmount && current.input === input && !input.value && !input.disabled && !input.readOnly &&
          previousCurrency.length === 1 && active.length === 1 && active[0] === previousCurrency[0]) {
        setField(input, previousAmount);
      }
      skipped.push('შეცდომა: ფასი: ' + price.currency + ' ვალუტა არ შენარჩუნდა; თანხა არ ჩაიწერა');
      return null;
    }
    setField(ready, String(price.amount));
    if (!await window.__SSLA_WAIT_STABLE(() => korterPriceMatches(price), 1200, 300)) {
      skipped.push('შეცდომა: ფასი/ვალუტა ვერ დადასტურდა; გადაამოწმეთ თანხა');
      return null;
    }
    return price;
  }

  async function ensureKorterCategory(listing, filled, skipped) {
    const deal = mapKorterDeal(listing.dealType);
    const propertyType = mapKorterPropertyType(listing);
    const commercialType = mapKorterCommercialType(listing.commercialType || listing.title);
    await chooseKorterDropdown('გარიგება', deal, 'გარიგება', filled, skipped);
    await wait(250);
    await chooseKorterDropdown('ობიექტის ტიპი', propertyType, 'ობიექტის ტიპი', filled, skipped);
    await wait(350);
    if (propertyType === 'სახლი') {
      await chooseKorterDropdown('სახლის ტიპი', mapKorterHouseType(listing), 'სახლის subtype', filled, skipped);
      await wait(450);
    }
    if (propertyType === 'კომერციული უძრავი ქონება') {
      await chooseKorterDropdown('უძრავი ქონების ტიპი', commercialType, 'კომერციული subtype', filled, skipped);
    }
  }

  async function chooseKorterDropdown(label, option, niceLabel, filled, skipped) {
    if (!option) return;
    if (clean(document.body.innerText).includes(label + ' ' + option)) return;
    const button = Array.from(document.querySelectorAll('button')).filter(isVisible).find((el) => clean(el.innerText || el.textContent).includes(label));
    if (!button) {
      if (label === 'უძრავი ქონების ტიპი') return;
      skipped.push(niceLabel + ': dropdown ვერ მოიძებნა');
      return;
    }
    mouseClick(button);
    await wait(350);
    const buttonRect = button.getBoundingClientRect();
    const target = findVisibleTextOption(option, { minLeft: buttonRect.left - 40, minTop: buttonRect.bottom - 4 });
    if (!target) {
      skipped.push(niceLabel + ': ვარიანტი ვერ მოიძებნა (' + option + ')');
      return;
    }
    mouseClick(target);
    filled.push(niceLabel + ': ' + option);
  }

  function findVisibleTextOption(text, bounds = {}) {
    const value = clean(text);
    const minLeft = typeof bounds === 'number' ? bounds : (bounds.minLeft || 0);
    const minTop = typeof bounds === 'object' ? (bounds.minTop || -Infinity) : -Infinity;
    return Array.from(document.querySelectorAll('div, span, li, button'))
      .filter(isVisible)
      .filter((el) => !el.closest('#kv-listing-assistant'))
      .filter((el) => clean(el.innerText || el.textContent) === value)
      .filter((el) => {
        const r = el.getBoundingClientRect();
        return r.left >= minLeft && r.top >= minTop;
      })
      .sort((a, b) => area(a) - area(b))[0] || null;
  }

  function openVrSection(keyword) {
    const buttons = Array.from(document.querySelectorAll('button')).filter(isVisible)
      .filter((el) => !el.closest('#kv-listing-assistant') && clean(el.innerText || el.textContent).includes(keyword))
      .sort((a, b) => vrSectionButtonScore(b, keyword) - vrSectionButtonScore(a, keyword));
    if (buttons[0]) mouseClick(buttons[0]);
  }

  function vrSectionButtonScore(button, keyword) {
    const text = clean(button.innerText || button.textContent);
    const r = button.getBoundingClientRect();
    let score = r.width;
    if (keyword.includes('რუკ') && text.includes('მიუთითეთ ზუსტი ადგილმდებარეობა')) score += 10000;
    if (keyword.includes('მდებარეობ') && text.includes('სად მდებარეობს')) score += 10000;
    if (keyword.includes('ძირითადი') && text.includes('ქონების აღწერა')) score += 10000;
    if (keyword.includes('დეტალური') && text.includes('არასავალდებულო')) score += 10000;
    if (keyword.includes('ფოტო') && text.includes('ატვირთეთ ქონების ფოტოები')) score += 10000;
    if (text.includes('პროგრესი') || r.left > window.innerWidth * 0.65) score -= 5000;
    return score;
  }

  async function markVrMapAddress(listing, filled, skipped) {
    const coords = listingCoordinates(listing);
    const query = [streetOnly(listing.street), listing.houseNumber || houseNumberFromStreet(listing.street), listing.location || inferRegion(listing)]
      .filter(Boolean).join(' ');
    const searchText = coords ? (coords.latitude + ', ' + coords.longitude) : query;
    const mapSection = sectionByHeading('რუკაზე მონიშვნა') || document;
    let inputs = Array.from(mapSection.querySelectorAll('input:not([type="hidden"]), textarea')).filter(isVisible)
      .filter((el) => clean(el.placeholder).includes('ქუჩა') || clean(el.placeholder).includes('მისამართი'));
    if (!inputs.length && mapSection !== document) {
      inputs = Array.from(document.querySelectorAll('input:not([type="hidden"]), textarea')).filter(isVisible)
        .filter((el) => !el.closest('#kv-listing-assistant'))
        .filter((el) => clean(el.placeholder).includes('ქუჩა') || clean(el.placeholder).includes('მისამართი'));
    }
    if (!inputs.length) {
      forceOpenVrSection('რუკაზე მონიშვნა');
      await wait(1200);
      inputs = Array.from(document.querySelectorAll('input:not([type="hidden"]), textarea')).filter(isVisible)
        .filter((el) => !el.closest('#kv-listing-assistant'))
        .filter((el) => clean(el.placeholder).includes('ქუჩა') || clean(el.placeholder).includes('მისამართი'));
    }
    if (searchText && inputs[0]) {
      setField(inputs[0], searchText);
      inputs[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true, cancelable: true }));
      inputs[0].dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter', code: 'Enter', bubbles: true, cancelable: true }));
      await wait(900);
      const option = nearestTextOption(searchText, inputs[0]) || (query ? nearestTextOption(query, inputs[0]) : null) || firstAutocompleteOption(inputs[0]);
      if (option) {
        mouseClick(option);
        if (!coords) filled.push('რუკის მისამართი');
        await wait(500);
      } else {
        skipped.push((coords ? 'რუკის GPS' : 'რუკის მისამართი') + ': ვარიანტი ვერ დადასტურდა');
      }
    }
    let map = Array.from(mapSection.querySelectorAll('.leaflet-container, [class*="map"], [id*="map"]')).filter(isVisible)
      .filter((el) => !el.closest('#kv-listing-assistant'))
      .filter(looksLikeMap)
      .sort((a, b) => area(b) - area(a))[0];
    if (!map && mapSection !== document) {
      map = Array.from(document.querySelectorAll('.leaflet-container, [class*="map"], [id*="map"]')).filter(isVisible)
        .filter((el) => !el.closest('#kv-listing-assistant'))
        .filter(looksLikeMap)
        .sort((a, b) => area(b) - area(a))[0];
    }
    if (!map) {
      if (!inputs[0]) skipped.push('რუკა/მისამართი: ველი ვერ მოიძებნა');
      return;
    }
    if (coords) {
      const confirmed = vrCoordinatesMatch(coords);
      if (confirmed) filled.push('რუკის GPS დადასტურდა');
      else skipped.push('რუკა/GPS: კოორდინატები ვერ დადასტურდა (' + coords.latitude + ', ' + coords.longitude + ')');
      return;
    }
    clickMapCenter(map);
    filled.push('რუკაზე მონიშვნა');
    await wait(500);
  }

  function vrCoordinatesMatch(coords) {
    const current = visibleCoordinatePair();
    if (!current) return false;
    return coordinatesClose(current.latitude, Number(coords.latitude)) && coordinatesClose(current.longitude, Number(coords.longitude));
  }

  function visibleCoordinatePair() {
    const text = clean(document.body.innerText || '');
    const match = text.match(/კოორდინატები[:：]?\s*([-+]?\d+(?:\.\d+)?)[,\s]+([-+]?\d+(?:\.\d+)?)/);
    if (!match) return null;
    const latitude = Number(match[1]);
    const longitude = Number(match[2]);
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
    return { latitude, longitude };
  }

  function coordinatesClose(a, b) {
    return Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) <= 0.0008;
  }

  function looksLikeMap(el) {
    const r = el.getBoundingClientRect();
    const text = clean(el.innerText || el.textContent);
    return r.width >= 240 && r.height >= 160 && !/SS \+ MyHome Assistant/.test(text);
  }

  function listingCoordinates(listing) {
    const latitude = Number(listing?.latitude);
    const longitude = Number(listing?.longitude);
    if (Number.isFinite(latitude) && Number.isFinite(longitude) && latitude >= 35 && latitude <= 43.9 && longitude >= 39 && longitude <= 47.9) {
      return { latitude: String(latitude), longitude: String(longitude) };
    }
    return null;
  }

  function forceOpenVrSection(keyword) {
    const heading = Array.from(document.querySelectorAll('h1,h2,h3,h4,button,div,span')).filter(isVisible)
      .filter((el) => !el.closest('#kv-listing-assistant') && clean(el.innerText || el.textContent).includes(keyword))
      .sort((a, b) => area(a) - area(b))[0];
    const button = heading?.closest('button') || null;
    if (button) strongClick(button);
  }

  function sectionByHeading(text) {
    const heading = Array.from(document.querySelectorAll('button, h1, h2, h3, h4, div, section')).filter(isVisible)
      .filter((el) => !el.closest('#kv-listing-assistant') && clean(el.innerText || el.textContent).includes(text))
      .sort((a, b) => area(a) - area(b))[0];
    if (!heading) return null;
    return heading.closest('section, form, article, [class*="accordion"], [class*="collapse"], [class*="step"]') || heading.parentElement || null;
  }

  function nearestTextOption(query, input) {
    const q = clean(query).split(/\s+/).filter((p) => p.length > 2).slice(0, 3);
    if (!q.length) return null;
    const r = input.getBoundingClientRect();
    return Array.from(document.querySelectorAll('div, span, li, button')).filter(isVisible)
      .filter((el) => !el.closest('#kv-listing-assistant'))
      .filter((el) => {
        const t = clean(el.innerText || el.textContent);
        if (t.length < 3 || t.length > 180) return false;
        return q.some((part) => t.includes(part));
      })
      .filter((el) => {
        const er = el.getBoundingClientRect();
        return er.top >= r.bottom - 8 && er.top < r.bottom + 260 && Math.abs(er.left - r.left) < 480;
      })
      .sort((a, b) => area(a) - area(b))[0] || null;
  }

  function firstAutocompleteOption(input) {
    const r = input.getBoundingClientRect();
    return Array.from(document.querySelectorAll('[role="option"], li, div, button')).filter(isVisible)
      .filter((el) => !el.closest('#kv-listing-assistant'))
      .filter((el) => {
        const er = el.getBoundingClientRect();
        const t = clean(el.innerText || el.textContent);
        return t && er.top >= r.bottom - 8 && er.top < r.bottom + 260 && Math.abs(er.left - r.left) < 480;
      })
      .sort((a, b) => area(a) - area(b))[0] || null;
  }

  function clickMapCenter(map) {
    const r = map.getBoundingClientRect();
    const x = Math.round(r.left + r.width / 2);
    const y = Math.round(r.top + r.height / 2);
    for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']) {
      const EventCtor = type.startsWith('pointer') && window.PointerEvent ? PointerEvent : MouseEvent;
      map.dispatchEvent(new EventCtor(type, { bubbles: true, cancelable: true, view: window, clientX: x, clientY: y, pointerId: 1, pointerType: 'mouse' }));
    }
  }

  function clickExact(text, label, filled, skipped) {
    if (!text) return;
    const target = findVisibleTextOption(text);
    if (!target) {
      if (skipped) skipped.push(label + ': ვარიანტი ვერ მოიძებნა (' + text + ')');
      return false;
    }
    mouseClick(target);
    if (filled) filled.push(label + ': ' + text);
    return true;
  }

  function fillAllByPlaceholder(placeholder, value, label, filled) {
    if (!value) return;
    const inputs = Array.from(document.querySelectorAll('input, textarea')).filter(isVisible)
      .filter((el) => clean(el.placeholder).includes(placeholder));
    for (const input of inputs) setField(input, value);
    if (inputs.length) filled.push(label);
  }

  function fillAfterLabel(label, value, niceLabel, filled, skipped) {
    if (value === undefined || value === null || value === '') return;
    const input = controlAfterLabel(label);
    if (!input) {
      if (skipped) skipped.push(niceLabel + ': ველი ვერ მოიძებნა');
      return false;
    }
    setField(input, String(value));
    if (filled) filled.push(niceLabel);
    return true;
  }

  function controlAfterLabel(label) {
    const needle = clean(label);
    const labels = Array.from(document.querySelectorAll('label, p, div, span')).filter(isVisible)
      .filter((el) => clean(el.innerText || el.textContent).includes(needle))
      .sort((a, b) => area(a) - area(b));
    for (const labelEl of labels) {
      const r = labelEl.getBoundingClientRect();
      const controls = Array.from(document.querySelectorAll('input:not([type="hidden"]):not([type="file"]), textarea, select')).filter(isVisible)
        .filter((el) => {
          const cr = el.getBoundingClientRect();
          return cr.top >= r.top - 4 && cr.top < r.bottom + 140 && cr.left >= r.left - 20 && cr.left < r.right + 520;
        })
        .sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top || a.getBoundingClientRect().left - b.getBoundingClientRect().left);
      if (controls[0]) return controls[0];
    }
    return null;
  }

  function clickOptionAfterLabel(label, value, niceLabel, filled) {
    if (value === undefined || value === null || value === '') return;
    const n = Number(value);
    const text = Number.isFinite(n) ? String(Math.max(1, Math.min(5, n))) : clean(value);
    const labelEl = Array.from(document.querySelectorAll('label, p, div, span')).filter(isVisible)
      .filter((el) => clean(el.innerText || el.textContent).includes(label))
      .sort((a, b) => area(a) - area(b))[0];
    if (!labelEl) return;
    const r = labelEl.getBoundingClientRect();
    const target = Array.from(document.querySelectorAll('button, input')).filter(isVisible)
      .filter((el) => {
        const cr = el.getBoundingClientRect();
        const t = clean(el.innerText || el.textContent || el.value || el.placeholder);
        return cr.top > r.bottom - 8 && cr.top < r.bottom + 95 && t === text;
      })
      .sort((a, b) => area(a) - area(b))[0];
    if (!target) {
      const input = Array.from(document.querySelectorAll('input')).filter(isVisible).find((el) => {
        const cr = el.getBoundingClientRect();
        return cr.top > r.bottom - 8 && cr.top < r.bottom + 95;
      });
      if (input) {
        setField(input, String(value));
        filled.push(niceLabel);
      }
      return;
    }
    mouseClick(target);
    filled.push(niceLabel + ': ' + text);
  }

  function fillByName(name, value, niceLabel, filled, skipped) {
    if (value === undefined || value === null || value === '') return;
    const input = Array.from(document.querySelectorAll('input, textarea, select')).find((el) => el.name === name || el.id === name);
    if (!input || input.disabled) {
      if (skipped) skipped.push(niceLabel + ': ველი ვერ მოიძებნა');
      return false;
    }
    input.scrollIntoView({ block: 'center', inline: 'center' });
    setField(input, String(value));
    filled.push(niceLabel);
    return true;
  }

  function korterHasStreet(value) {
    const input = findKorterStreetAutocomplete();
    return !!clean(value) && korterLabelKey(input?.value) === korterLabelKey(value) &&
      input.dataset.invalid === 'false' && !hasOpenKorterSuggestionList(input);
  }

  function korterHasHouseNumber(value) {
    const input = findKorterControl(['houseNumber'], ['სახლის ნომერი', 'ნომერი']);
    return !!value && !!input && normalizeKorterHouseNumber(input.value) === value &&
      input.dataset.invalid === 'false' && !hasOpenKorterSuggestionList(input);
  }

  async function fillKorterMappedStreet(address, filled, skipped, canRetry = () => true) {
    const source = clean(address?.source);
    const mapping = address?.mapping;
    if (!mapping) {
      skipped.push('ქუჩა: Korter-ის შესაბამისობა ვერ მოიძებნა' + (source ? ' (' + source + ')' : ''));
      return false;
    }
    if (korterHasStreet(mapping.korterAddress)) {
      filled.push('ქუჩა: ' + mapping.korterAddress + ' (matched)');
      return true;
    }
    const input = await window.__SSLA_WAIT_STABLE(() => {
      const field = findKorterStreetAutocomplete();
      return field && isVisible(field) && !field.disabled && field;
    }, 2500, 120);
    if (!input) {
      skipped.push('ქუჩა: ველი ვერ მოიძებნა');
      return false;
    }
    const expected = clean(mapping.korterAddress);
    // A shorter query can return the full street when the complete query
    // yields no rows. Never shorten the expected option or the final check.
    const short = expected.replace(/\s+(?:ქუჩა|გამზირი|ქ\.|გამზ\.)$/u, '');
    const queries = short !== expected && short.length >= 4 ? [expected, short] : [expected];
    let query;
    for (const next of queries) {
      if (query && (!canRetry() || clean(input.value) !== query || input !== findKorterStreetAutocomplete())) break;
      query = next;
      setKorterAutocompleteValue(input, query);
      const option = await waitForKorterSuggestion(input, expected);
      if (!option) continue;
      if (clean(input.value) !== query || input !== findKorterStreetAutocomplete()) break;
      await confirmKorterAutocomplete(input, option);
      if (await window.__SSLA_WAIT_STABLE(() => korterHasStreet(expected), 1800, 300)) {
        filled.push('ქუჩა: ' + expected + ' (matched)');
        return true;
      }
      break;
    }
    if (canRetry() && input.isConnected && clean(input.value) === query && input.dataset.invalid === 'true') setField(input, '');
    skipped.push('შეცდომა: ქუჩა: Korter-ის ვარიანტი ვერ დადასტურდა (' + expected + ')');
    return false;
  }

  function findKorterStreetAutocomplete() {
    const geoSearches = Array.from(document.querySelectorAll('input[name="custom.geoObjectSearch"]')).filter(isVisible);
    // Korter's current form renders city and street as identical custom-autocomplete
    // controls. The street is the second visible control; the `street` field is
    // only a form-state helper and never opens the suggestions list.
    if (geoSearches.length >= 2) return geoSearches[geoSearches.length - 1];
    return findKorterControl(['street'], ['ქუჩა', 'მისამართი']);
  }

  async function fillKorterCity(value, filled, skipped) {
    const city = clean(value) || 'თბილისი';
    const input = findKorterControl(['custom.geoObjectSearch'], ['ქალაქი', 'მდებარეობა']);
    if (!input || input.disabled) {
      skipped.push('ქალაქი: ველი ვერ მოიძებნა');
      return false;
    }
    if (clean(input.value) === city && input.getAttribute('data-invalid') === 'false' && !hasOpenKorterSuggestionList(input)) {
      filled.push('ქალაქი: ' + city);
      return true;
    }
    setKorterAutocompleteValue(input, '');
    setKorterAutocompleteValue(input, city);
    const option = await waitForKorterSuggestion(input, city);
    if (!option || !korterSuggestionMatches(option, city)) {
      setField(input, '');
      skipped.push('ქალაქი: Korter-ის ზუსტი ვარიანტი ვერ მოიძებნა (' + city + ')');
      return false;
    }
    if (!await confirmKorterAutocomplete(input, option)) {
      setField(input, '');
      skipped.push('ქალაქი: Korter-ის ვარიანტი ვერ აირჩა (' + city + ')');
      return false;
    }
    filled.push('ქალაქი: ' + city);
    return true;
  }

  async function fillKorterHouseNumber(value, filled, skipped) {
    const input = findKorterControl(['houseNumber'], ['სახლის ნომერი', 'ნომერი']);
    const number = normalizeKorterHouseNumber(value);
    if (!input || input.disabled) {
      skipped.push('სახლის ნომერი: ველი ვერ მოიძებნა');
      return false;
    }
    if (!number) {
      skipped.push('სახლის ნომერი: მონაცემი არ არის');
      return false;
    }

    setKorterAutocompleteValue(input, number);
    await wait(1100);
    input.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true, key: '0', code: 'Digit0' }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
    input.blur?.();
    await wait(850);

    // Korter may clear this controlled field after the map rejects the number.
    // Treat the site's retained value, rather than the dispatched input event,
    // as the source of truth for completion.
    const retainedNumber = normalizeKorterHouseNumber(input.value);
    if (retainedNumber !== number) {
      skipped.push('სახლის ნომერი: Korter-მა მნიშვნელობა ვერ შეინარჩუნა (' + number + ')');
      return false;
    }

    const validation = visibleShortTexts()
      .filter((text) => /რუკაზე ასეთი სახლი ვერ ვიპოვეთ|სახლის ნომერი სავალდებულოა|ნომერი სავალდებულოა/.test(text));
    if (validation.length) {
      skipped.push('სახლის ნომერი: Korter-მა ვერ დაადასტურა (' + uniqueMessages(validation).join('; ') + ')');
      return false;
    }
    filled.push('სახლის ნომერი: ' + number);
    return true;
  }

  function normalizeKorterHouseNumber(value) {
    return clean(value)
      // VR commonly stores Georgian letter suffixes with Latin A/a (125a, 5A).
      // Korter's map index expects the Georgian suffix instead (125ა, 5ა).
      .replace(/(\d)\s*[aA](?=\s|$)/g, '$1ა');
  }

  async function waitForKorterSuggestion(input, address) {
    return window.__SSLA_WAIT_STABLE(() => input.isConnected && findKorterSuggestionByAddress(input, address), 4500, 150);
  }

  function korterLabelKey(value) {
    return clean(value).toLowerCase().replace(/\s+ქ\.?$/u, ' ქუჩა').replace(/\s+გამზ\.?$/u, ' გამზირი');
  }

  function findKorterSuggestionByAddress(input, address) {
    const rect = input.getBoundingClientRect();
    // Select actual dropdown rows, including lists that open above the input.
    const lists = Array.from(document.querySelectorAll('[data-select-list="true"], [role="listbox"]')).filter(isVisible);
    const candidates = new Set();
    let hasList = false;
    for (const list of lists) {
      const r = list.getBoundingClientRect();
      if (Math.abs(r.left - rect.left) > 40 || Math.min(Math.abs(r.top - rect.bottom), Math.abs(r.bottom - rect.top)) > 40) continue;
      hasList = true;
      const rows = list.querySelectorAll('[role="option"]');
      for (const row of rows.length ? rows : list.children) {
        if (isVisible(row) && korterSuggestionMatches(row, address)) candidates.add(row);
      }
    }
    if (!hasList) {
      for (const row of document.querySelectorAll('[role="option"], li')) {
        if (!isVisible(row) || row.closest('#kv-listing-assistant') || !korterSuggestionMatches(row,address)) continue;
        const r = row.getBoundingClientRect();
        if (Math.abs(r.left - rect.left) <= 40 && Math.min(Math.abs(r.top - rect.bottom), Math.abs(r.bottom - rect.top)) < 300) candidates.add(row);
      }
    }
    return candidates.size === 1 ? [...candidates][0] : null;
  }

  function korterSuggestionMatches(option, expected) {
    const title = String(option?.innerText || option?.textContent || '').trim().split(/[,\r\n]/)[0];
    return !!clean(expected) && option?.getAttribute('aria-disabled') !== 'true' &&
      korterLabelKey(title) === korterLabelKey(expected);
  }

  // Korter closes its suggestion list when this controlled input loses focus.
  // Keep focus until an item from the site's list has been selected.
  function setKorterAutocompleteValue(input, value) {
    const nextValue = String(value);
    input.scrollIntoView({ block: 'center', inline: 'center' });
    input.focus();
    input.select?.();
    // Korter starts its address search only for the browser's native text edit.
    // execCommand keeps the input event in that path, unlike a constructed InputEvent.
    if (window.__SSLA_INSERT_TEXT(input, nextValue) && clean(input.value) === clean(nextValue)) return;
    const proto = input.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
    setter ? setter.call(input, nextValue) : (input.value = nextValue);
    input.dispatchEvent(new InputEvent('input', { bubbles: true, data: nextValue, inputType: 'insertText' }));
  }

  function korterSuggestionClickTarget(option, input) {
    const inputRect = input.getBoundingClientRect();
    let current = option;
    while (current && current !== document.body) {
      const rect = current.getBoundingClientRect();
      const text = clean(current.innerText || current.textContent);
      if (isVisible(current) && text && rect.top >= inputRect.bottom - 8 && rect.top < inputRect.bottom + 300 &&
          Math.abs(rect.left - inputRect.left) < 520 && rect.width >= Math.min(140, inputRect.width * 0.65) &&
          rect.height >= 36 && rect.height <= 110) {
        return current;
      }
      current = current.parentElement;
    }
    return option;
  }

  function hasOpenKorterSuggestionList(input) {
    const inputRect = input.getBoundingClientRect();
    return Array.from(document.querySelectorAll('[data-select-list="true"], [role="listbox"], [role="option"]')).some((el) => {
      if (!isVisible(el) || el.closest('#kv-listing-assistant')) return false;
      const rect = el.getBoundingClientRect();
      const text = clean(el.innerText || el.textContent);
      const near = Math.min(Math.abs(rect.top - inputRect.bottom), Math.abs(rect.bottom - inputRect.top)) <= 40;
      return text && near && Math.abs(rect.left - inputRect.left) <= 40;
    });
  }

  async function fillKorterField(names, labels, value, niceLabel, filled, skipped, options = {}) {
    const input = findKorterControl(names, labels);
    if (!input || input.disabled) {
      if (skipped) skipped.push(niceLabel + ': ველი ვერ მოიძებნა');
      return false;
    }
    if (value === undefined || value === null || value === '') {
      setField(input, '');
      if (skipped) skipped.push(niceLabel + ': მონაცემი ცარიელია (ველი გასუფთავდა)');
      return false;
    }
    const variants = options.variants?.length ? options.variants : [String(value)];
    let picked = false;
    for (const variant of variants) {
      if (options.pickSuggestion) setKorterAutocompleteValue(input, String(variant));
      else setField(input, String(variant));
      if (!options.pickSuggestion) {
        picked = true;
        break;
      }
      await wait(500);
      const option = nearestTextOption(String(variant), input) || firstAutocompleteOption(input);
      if (option) {
        picked = await confirmKorterAutocomplete(input, option);
        break;
      }
    }
    if (options.pickSuggestion) {
      await wait(250);
      if (!picked) {
        input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', code: 'ArrowDown', bubbles: true, cancelable: true }));
        input.dispatchEvent(new KeyboardEvent('keyup', { key: 'ArrowDown', code: 'ArrowDown', bubbles: true, cancelable: true }));
        input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true, cancelable: true }));
        input.dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter', code: 'Enter', bubbles: true, cancelable: true }));
        await wait(450);
        picked = !hasOpenKorterSuggestionList(input);
      }
      if (!picked) {
        setField(input, String(value));
        if (skipped) skipped.push(niceLabel + ': autocomplete ვერ დადასტურდა');
        return false;
      }
    }
    filled.push(niceLabel);
    return true;
  }

  async function confirmKorterAutocomplete(input, option) {
    const target = korterSuggestionClickTarget(option, input);
    mouseClick(target);
    await wait(300);
    if (!hasOpenKorterSuggestionList(input) && clean(input.value) && input.getAttribute('data-invalid') === 'false') {
      input.dispatchEvent(new Event('change', { bubbles: true }));
      input.blur?.();
      return true;
    }
    strongClick(target);
    await wait(350);
    if (!hasOpenKorterSuggestionList(input) && clean(input.value) && input.getAttribute('data-invalid') === 'false') {
      input.dispatchEvent(new Event('change', { bubbles: true }));
      input.blur?.();
      return true;
    }
    const trustedClick = await requestKorterAutocompleteClick(target);
    if (trustedClick) {
      await wait(600);
      if (!hasOpenKorterSuggestionList(input) && clean(input.value) && input.getAttribute('data-invalid') === 'false') {
        input.dispatchEvent(new Event('change', { bubbles: true }));
        input.blur?.();
        return true;
      }
    }
    return false;
  }

  function requestKorterAutocompleteClick(target) {
    if (!chrome?.runtime?.sendMessage) return Promise.resolve(false);
    const point = mousePoint(target);
    return new Promise((resolve) => {
      try {
        chrome.runtime.sendMessage({
          type: 'KORTER_AUTOCOMPLETE_CLICK',
          x: Math.round(point.clientX),
          y: Math.round(point.clientY)
        }, (response) => {
          resolve(Boolean(response?.ok) && !chrome.runtime.lastError);
        });
      } catch (_) {
        resolve(false);
      }
    });
  }

  function collectKorterValidationErrors(skipped) {
    const messages = visibleShortTexts()
      // Persistent manual-mode hints are not validation failures.
      .filter((text) => /აირჩიეთ ქუჩა სიიდან|რუკაზე ასეთი სახლი ვერ ვიპოვეთ|მონიშნეთ ადგილი/.test(text));
    for (const message of uniqueMessages(messages)) {
      skipped.push('Korter validation: ' + message);
    }
  }

  function visibleShortTexts() {
    return Array.from(document.querySelectorAll('p, span, div, label, a, button'))
      .filter(isVisible)
      .filter((el) => !el.closest('#kv-listing-assistant'))
      .filter((el) => !Array.from(el.children || []).some((child) => isVisible(child) && clean(child.innerText || child.textContent)))
      .map((el) => clean(el.innerText || el.textContent))
      .filter((text) => text && text.length <= 180);
  }

  function uniqueMessages(messages) {
    const seen = new Set();
    const result = [];
    for (const message of messages) {
      if (seen.has(message)) continue;
      seen.add(message);
      result.push(message);
    }
    return result;
  }

  function setAnyInputByName(name, value) {
    const input = Array.from(document.querySelectorAll('input, textarea, select')).find((el) => el.name === name || el.id === name);
    if (!input || input.disabled) return false;
    const proto = input.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
    setter ? setter.call(input, String(value)) : (input.value = String(value));
    input.dispatchEvent(new InputEvent('input', { bubbles: true, data: String(value), inputType: 'insertText' }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  }

  function korterRadioClickTarget(input) {
    const sibling = input?.nextElementSibling;
    if (sibling && isVisible(sibling) && (sibling.classList.contains('chip-wrapper') || sibling.classList.contains('radio-chip'))) {
      return sibling;
    }
    const linkedLabel = input?.id && document.querySelector('label[for="' + input.id + '"]');
    return (linkedLabel && isVisible(linkedLabel) && linkedLabel) || input?.closest('label, [role="radio"], button') || input?.parentElement || input;
  }

  async function selectKorterRadio(name, value, maxValue, label, filled, skipped, labelVariants = []) {
    if (value === undefined || value === null || value === '') return false;
    const n = Number(value);
    if (!Number.isFinite(n) || n <= 0) return false;
    const targetValue = String(Math.min(maxValue, Math.max(1, Math.round(n))));
    const input = Array.from(document.querySelectorAll('input[type="radio"]')).find((el) => el.name === name && clean(el.value) === targetValue);
    if (!input && selectKorterVisibleOption(labelVariants.length ? labelVariants : [label], targetValue, label, filled)) {
      return true;
    }
    if (!input) {
      if (skipped) skipped.push(label + ': radio ვერ მოიძებნა (' + targetValue + ')');
      return false;
    }
    const target = korterRadioClickTarget(input);
    for (let attempt = 0; attempt < 3 && !input.checked; attempt += 1) {
      mouseClick(target);
      await wait(250);
      if (!input.checked && target !== input) {
        strongClick(input);
        await wait(250);
      }
    }
    if (!input.checked) {
      if (skipped) skipped.push(label + ': არჩევანი ვერ დადასტურდა (' + targetValue + ')');
      return false;
    }
    filled.push(label + ': ' + targetValue + (n > maxValue ? '+' : ''));
    return true;
  }

  function openKorterApartmentSection() {
    const targets = ['ბინის შესახებ', 'ოთახების რაოდენობა', 'საძინებლების რაოდენობა'];
    const button = Array.from(document.querySelectorAll('button, [role="button"], div, span'))
      .filter(isVisible)
      .filter((el) => !el.closest('#kv-listing-assistant'))
      .filter((el) => targets.some((text) => clean(el.innerText || el.textContent).includes(text)))
      .sort((a, b) => area(a) - area(b))[0];
    if (button) mouseClick(button);
  }

  function selectKorterVisibleOption(labels, targetValue, niceLabel, filled) {
    const labelEl = Array.from(document.querySelectorAll('label, p, div, span, h2, h3'))
      .filter(isVisible)
      .filter((el) => !el.closest('#kv-listing-assistant'))
      .filter((el) => labels.some((label) => clean(el.innerText || el.textContent).includes(label)))
      .sort((a, b) => area(a) - area(b))[0];
    const scope = labelEl?.closest('section, form, article, [class*="field"], [class*="group"], [class*="row"]') || document;
    const labelRect = labelEl?.getBoundingClientRect();
    const target = Array.from(scope.querySelectorAll('button, [role="button"], label, div, span'))
      .filter(isVisible)
      .filter((el) => !el.closest('#kv-listing-assistant'))
      .filter((el) => clean(el.innerText || el.textContent || el.getAttribute('aria-label')) === targetValue || clean(el.textContent).startsWith(targetValue + '+'))
      .filter((el) => {
        if (!labelRect) return true;
        const r = el.getBoundingClientRect();
        return r.top >= labelRect.top - 10 && r.top < labelRect.bottom + 160;
      })
      .sort((a, b) => area(a) - area(b))[0];
    if (!target) return false;
    mouseClick(target);
    filled.push(niceLabel + ': ' + targetValue);
    return true;
  }

  function findKorterControl(names, labels) {
    const nameList = Array.isArray(names) ? names : [names];
    const labelList = Array.isArray(labels) ? labels : [labels];
    let input = Array.from(document.querySelectorAll('input, textarea, select'))
      .filter(isVisible)
      .find((el) => nameList.some((name) => el.name === name || el.id === name || clean(el.getAttribute('name')).includes(name)));
    if (input) return input;
    input = Array.from(document.querySelectorAll('input, textarea, select')).filter(isVisible).find((el) => {
      const text = clean([el.placeholder, el.getAttribute('aria-label'), el.name, el.id].join(' '));
      return labelList.some((label) => text.includes(clean(label)));
    });
    if (input) return input;
    for (const label of labelList) {
      const found = controlAfterLabel(label);
      if (found) return found;
    }
    return null;
  }

  function selectByOptionText(select, optionText, niceLabel, filled) {
    if (!select || !optionText) return;
    const option = Array.from(select.options || []).find((opt) => clean(opt.textContent).includes(optionText));
    if (!option) return;
    select.value = option.value;
    select.dispatchEvent(new Event('input', { bubbles: true }));
    select.dispatchEvent(new Event('change', { bubbles: true }));
    filled.push(niceLabel + ': ' + optionText);
  }

  function findVisibleSelect() {
    return Array.from(document.querySelectorAll('select')).filter(isVisible)[0] || null;
  }

  function findVrRegionSelect() {
    const regionOptions = ['თბილისი', 'აჭარა', 'იმერეთი', 'კახეთი', 'შიდა ქართლი', 'ქვემო ქართლი'];
    return Array.from(document.querySelectorAll('select')).filter(isVisible).find((select) => {
      const texts = Array.from(select.options || []).map((opt) => clean(opt.textContent));
      return regionOptions.filter((option) => texts.some((text) => text.includes(option))).length >= 3;
    }) || findVisibleSelect();
  }

  function clickFeatureButtons(listing, filled) {
    const names = Object.keys(listing.features || {}).filter((name) => listing.features[name]);
    const extra = ['ელექტროობა', 'წყალი'];
    for (const label of [...names, ...extra]) {
      const mapped = mapVrFeature(label);
      const target = Array.from(document.querySelectorAll('button')).filter(isVisible)
        .filter((el) => clean(el.innerText || el.textContent).includes(mapped))
        .sort((a, b) => area(a) - area(b))[0];
      if (target) {
        mouseClick(target);
        filled.push('დამატებითი: ' + mapped);
      }
    }
  }

  async function prepareImageFileBlob(blob) {
    if (!blob || !blob.type.includes('webp')) return blob;
    try {
      const bitmap = await createImageBitmap(blob);
      const canvas = document.createElement('canvas');
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      canvas.getContext('2d').drawImage(bitmap, 0, 0);
      bitmap.close?.();
      return await new Promise((resolve, reject) => canvas.toBlob((out) => out ? resolve(out) : reject(new Error('WEBP -> JPG ვერ გადაკეთდა')), 'image/jpeg', 0.92));
    } catch {
      return blob;
    }
  }

  function dispatchFileDrop(input, files) {
    try {
      const dt = new DataTransfer();
      Array.from(files || []).forEach((file) => dt.items.add(file));
      const target = input.closest('section, form, div') || document.body;
      for (const type of ['dragenter', 'dragover', 'drop']) {
        target.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: dt }));
      }
    } catch {}
  }

  function normalizeListing(input) {
    return {
      source: input.source || (isKorter ? 'korter.ge' : vrSourceDomain),
      sourceUrl: input.sourceUrl || location.href,
      sourceListingId: clean(input.sourceListingId),
      propertyType: clean(input.propertyType) || 'ბინა',
      commercialType: clean(input.commercialType),
      dealType: clean(input.dealType) || 'იყიდება',
      title: clean(input.title),
      description: clean(input.description),
      region: clean(input.region),
      location: clean(input.location),
      district: clean(input.district),
      street: clean(input.street),
      houseNumber: clean(input.houseNumber),
      addressText: clean(input.addressText),
      address: input.address && typeof input.address === 'object' ? input.address : {},
      latitude: num(input.latitude),
      longitude: num(input.longitude),
      currency: clean(input.currency),
      priceGel: num(input.priceGel),
      priceUsd: num(input.priceUsd),
      houseAreaM2: num(input.houseAreaM2),
      landAreaM2: num(input.landAreaM2),
      kitchenAreaM2: num(input.kitchenAreaM2),
      rooms: num(input.rooms),
      bedrooms: num(input.bedrooms),
      bathrooms: num(input.bathrooms),
      floor: num(input.floor),
      totalFloors: num(input.totalFloors),
      balconyLoggiaCount: num(input.balconyLoggiaCount),
      builtYear: num(input.builtYear),
      renovationYear: num(input.renovationYear),
      buildingStatus: clean(input.buildingStatus),
      project: clean(input.project),
      renovation: clean(input.renovation),
      contactName: clean(input.contactName),
      contactPhone: clean(input.contactPhone),
      contactEmail: clean(input.contactEmail),
      features: input.features && typeof input.features === 'object' ? input.features : {},
      images: Array.isArray(input.images) ? input.images : [],
      raw: input.raw || {}
    };
  }

  function summary(l) {
    const showMappings = isVrSourceName(l.source);
    const korter = showMappings ? resolveKorterMappedAddress(l) : null;
    const korterStatus = korter?.mapping
      ? (/^observed[_ ]autocomplete/i.test(clean(korter.mapping.status)) ? 'matched / Korter autocomplete' : (korter.mapping.status || 'matched'))
      : 'unmatched';
    return [
      'წყარო: ' + (l.source || '-'),
      'ID: ' + (l.sourceListingId || '-'),
      'სათაური: ' + (l.title || '-'),
      'ტიპი: ' + (l.propertyType || '-') + (l.commercialType ? ' / ' + l.commercialType : ''),
      'გარიგება: ' + (l.dealType || '-'),
      'ფასი: ' + (l.priceUsd ? l.priceUsd + ' $' : l.priceGel ? l.priceGel + ' ₾' : '-'),
      'ფართი: ' + (l.houseAreaM2 || l.landAreaM2 || '-'),
      'ოთახები/საძინებლები: ' + (l.rooms || '-') + ' / ' + (l.bedrooms || '-'),
      'სართული: ' + (l.floor || '-') + '/' + (l.totalFloors || '-'),
      'სტატუსი: ' + (l.buildingStatus || '-'),
      'მისამართი: ' + (l.address?.raw || l.addressText || [l.location, l.district, l.street, l.houseNumber].filter(Boolean).join(', ') || '-'),
      ...(showMappings ? [
        'SS ქუჩა: ' + (l.address?.ssStreet ? l.address.ssStreet + ' (' + (l.address.ssStreetStatus || '-') + ')' : '- (' + (l.address?.ssStreetStatus || 'missing_source_street') + ')'),
        'MyHome ქუჩა: ' + (l.address?.myhomeStreet ? l.address.myhomeStreet + ' (' + (l.address.myhomeStreetStatus || '-') + ')' : '- (' + (l.address?.myhomeStreetStatus || 'missing_source_street') + ')'),
        'Korter ქუჩა: ' + (korter?.mapping ? korter.mapping.korterAddress + ' (' + korterStatus + ')' : '- (unmatched)')
      ] : []),
      'ფოტოები: ' + (l.images?.length || 0)
    ].join('\n');
  }

  function normalizeImageUrls(urls, listing = null) {
    const seen = new Set();
    const out = [];
    const source = clean(listing?.source || '');
    for (const raw of urls || []) {
      const url = clean(raw);
      if (!url || shouldSkipImageUrl(url)) continue;
      let absolute;
      try { absolute = new URL(url, location.href).href; } catch { continue; }
      if (!/^https?:\/\//i.test(absolute)) continue;
      const vrKey = window.__SSLA_VR_PHOTO_KEY(absolute);
      if (isVrSourceName(source) && !vrKey) continue;
      if ((source === 'ss.ge' || source === 'myhome.ge') && !/static-statements\.tnet\.ge|static\.ss\.ge|uploads|statements/i.test(absolute)) continue;
      const key = vrKey ? 'vr-vhome/property/' + vrKey : imageKey(absolute);
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(absolute);
    }
    return out;
  }

  function sourceImageLimit(listing, fallback = 16) {
    const rawCount = Number(listing?.raw?.photoCount || listing?.raw?.imageCount || 0);
    if (Number.isFinite(rawCount) && rawCount > 0) return Math.min(rawCount, fallback);
    if (isVrSourceName(listing?.source)) return Math.min(30, fallback);
    return fallback;
  }

  function imageKey(url) {
    const value = clean(url).replace(/[?#].*$/, '');
    return value.replace(/(?:[_-]\d{2,5}x\d{2,5}|[_-]w\d{2,5}|[_-]\d{2,5}w|[_-]\d+x)(?=\.)/g, '').replace(/\.(?:jpg|jpeg|png|webp)$/i, '');
  }

  function shouldSkipImageUrl(url) {
    if (/with-logo\/construction-state/i.test(url)) return false;
    return /authuser|avatar|logo|placeholder|no-image|(?:^|\/)icons?(?:\/|[._-])|sprite|google_map|maps\.google|maps\.googleapis|favicon|tile\.openstreetmap|leaflet|marker-icon|marker-shadow|unpkg\.com/i.test(url);
  }

  function extractFeatureFlags(text, includeVrUtilities = false) {
    const source = clean(text);
    const labels = ['კონდიციონერი', 'ავეჯი', 'ლიფტი', 'სათავსო', 'ბუნებრივი აირი', 'ინტერნეტი', 'ცენტ. გათბობა', 'ცენტრალური გათბობა', 'აივანი', 'ტერასა', 'ბაღი', 'ეზო', 'ავტოფარეხი'];
    const features = {};
    for (const label of labels) if (source.includes(label)) features[label === 'ცენტრალური გათბობა' ? 'ცენტ. გათბობა' : label] = true;
    if (includeVrUtilities) {
      for (const label of ['ელექტროობა', 'წყალი', 'დაცვა']) if (source.includes(label)) features[label] = true;
      if (source.includes('ცენტრ. გათბობა')) features['ცენტ. გათბობა'] = true;
    }
    return features;
  }

  function inferPropertyType(text) {
    const value = clean(text);
    if (/ბინა/.test(value)) return 'ბინა';
    if (/კომერც|ოფის|საოფის|სავაჭრ|საწყობ|მაღაზ|კაფე|სასტუმრ/.test(value)) return 'კომერციული ფართი';
    if (/კერძო\s+სახლ|იყიდება\s+სახლ|ქირავდება\s+სახლ|სახლი/.test(value)) return 'კერძო სახლი';
    if (/აგარაკ/.test(value)) return 'აგარაკი';
    if (/მიწ|ნაკვ/.test(value)) return 'მიწის ნაკვეთი';
    if (/გარაჟ|ავტოფარეხ|პარკინგ/.test(value)) return 'გარაჟი';
    return 'ბინა';
  }

  function inferCommercialType(text) {
    const value = clean(text);
    if (/საოფის|ოფის/.test(value)) return 'საოფისე ფართი';
    if (/სავაჭრ|მაღაზ/.test(value)) return 'სავაჭრო ობიექტი';
    if (/კაფე|რესტორ|კვებ/.test(value)) return 'კვების ობიექტი';
    if (/საწყობ|სასაწყ/.test(value)) return 'სასაწყობე ფართი';
    if (/სასტუმრ/.test(value)) return 'სასტუმრო';
    if (/გარაჟ|ავტოფარეხ|პარკინგ/.test(value)) return 'გარაჟი';
    return '';
  }

  function inferDealType(text) {
    const value = clean(text);
    if (/დღიურ/.test(value)) return 'ქირავდება დღიურად';
    if (/ქირ/.test(value)) return 'ქირავდება';
    if (/გირავ/.test(value)) return 'გირავდება';
    return 'იყიდება';
  }

  function mapVrDeal(value) {
    const text = clean(value);
    if (text.includes('ქირ')) return 'ქირავდება';
    if (text.includes('გირ')) return 'გირავდება';
    return 'იყიდება';
  }

  function mapVrPropertyType(listing) {
    const text = clean(listing.propertyType + ' ' + listing.commercialType + ' ' + listing.title);
    if (/კომერც|ოფის|სავაჭრ|საწყობ/.test(text)) return 'კომერციული';
    if (/სახლ|კერძო/.test(text)) return 'კერძო სახლი';
    if (/აგარაკ/.test(text)) return 'აგარაკი';
    if (/მიწ|ნაკვ/.test(text)) return 'მიწა';
    if (/სასტუმრ/.test(text)) return 'სასტუმრო';
    if (/გარაჟ|ავტოფარეხ/.test(text)) return 'ავტოფარეხი';
    return 'ბინა';
  }

  function mapKorterDeal(value) {
    const text = clean(value);
    if (text.includes('დღიურ')) return 'დღიური ქირა';
    if (text.includes('ქირ')) return 'გრძელვადიანი ქირა';
    return 'გაყიდვა';
  }

  function mapKorterPropertyType(listing) {
    const text = clean(listing.propertyType + ' ' + listing.commercialType + ' ' + listing.title);
    if (/კომერც|ოფის|სავაჭრ|საწყობ|მაღაზ|კაფე/.test(text)) return 'კომერციული უძრავი ქონება';
    if (/სახლ|კერძო/.test(text)) return 'სახლი';
    if (/მიწ|ნაკვ/.test(text)) return 'ნაკვეთი';
    if (/გარაჟ|ავტოფარეხ|პარკინგ/.test(text)) return 'გარაჟები და პარკინგის ადგილები';
    return 'ბინა';
  }

  function mapKorterHouseType(listing) {
    const text = clean([listing.propertyType, listing.title, listing.description].join(' '));
    if (/აგარაკ/.test(text)) return 'აგარაკი';
    if (/კოტეჯ/.test(text)) return 'კოტეჯი';
    if (/დუპლექს/.test(text)) return 'დუპლექსი';
    return 'კერძო სახლი';
  }

  function mapKorterCommercialType(value) {
    const text = inferCommercialType(value) || clean(value);
    if (/საოფის/.test(text)) return 'ოფისი';
    if (/საწყობ|სასაწყ/.test(text)) return 'საფონდო';
    if (/სავაჭრ|მაღაზ/.test(text)) return 'Მაღაზია';
    if (/კაფე|კვებ/.test(text)) return 'კაფე';
    if (/სასტუმრ/.test(text)) return 'Სასტუმრო';
    return 'კომერციული ფართი';
  }

  function mapVrFeature(label) {
    const text = clean(label);
    if (text === 'ცენტ. გათბობა') return 'ცენტრ. გათბობა';
    if (text === 'გარაჟი') return 'ავტოფარეხი';
    if (text === 'ბაღი') return 'ბაღი/ეზო';
    return text;
  }

  function inferRegion(listing) {
    const text = clean([listing.location, listing.street, listing.title, listing.description].join(' '));
    if (/თბილის/.test(text)) return 'თბილისი';
    if (/ბათუმ|აჭარ/.test(text)) return 'აჭარა';
    if (/ქუთაის|იმერ/.test(text)) return 'იმერეთი';
    if (/რუსთავ|ქვემო/.test(text)) return 'ქვემო ქართლი';
    return 'თბილისი';
  }

  function inferStreet(text) {
    const match = clean(text).match(/(?:ქუჩა|ქ\.|გამზირი|გამზ\.)\s*([ა-ჰA-Za-z0-9 .-]{3,60})/u);
    return match ? clean(match[0]) : '';
  }

  function streetOnly(value) {
    return normalizeStreetName(clean(value).replace(/\s+\d+[\wა-ჰ-]*$/u, '').replace(/[,.]+$/g, ''));
  }

  function houseNumberFromStreet(value) {
    return clean(value).match(/\s+(\d+[\wა-ჰ-]*)$/u)?.[1] || '';
  }

  function normalizeStreetName(value) {
    let street = clean(value);
    if (!street) return '';
    const number = houseNumberFromStreet(street) || firstMatch(street, /\b(\d+[\wა-ჰ-]*)$/u);
    const resolved = resolveStreetAlias(street);
    if (resolved?.canonicalName && canUseStreetAlias(street, resolved.canonicalName)) street = resolved.canonicalName;
    else {
      const georgianFallback = englishStreetToGeorgianVariants(street)[0];
      if (georgianFallback) street = georgianFallback;
    }
    street = street
      .replace(/^(?:ოთარ|შოთა|ილია|აკაკი|გიორგი|დავით|ნიკო|პეტრე|სანდრო|ზურაბ|მიხეილ|ალექსანდრე|რამაზ|ვახტანგ|კახაბერ|სარგის|ლეო|ირაკლი|იაკობ|რევაზ)\s+(.+)$/u, '$1')
      .replace(/\s+ქუჩა$/u, ' ქ.')
      .replace(/\s+ქ$/u, ' ქ.')
      .replace(/\s+/g, ' ')
      .trim();
    if (number && !houseNumberFromStreet(street)) street = clean(street + ' ' + number);
    return street;
  }

  function streetAutocompleteVariants(value) {
    const raw = normalizeStreetName(value);
    const noNumber = streetOnly(raw);
    const matched = resolveStreetAlias(raw) || resolveStreetAlias(noNumber);
    const noPrefix = dropStreetFirstName(matched?.canonicalName || noNumber);
    const variants = [
      matched?.canonicalName,
      noNumber,
      ...englishStreetToGeorgianVariants(value),
      ...englishStreetToGeorgianVariants(noNumber),
      noPrefix,
      noPrefix.replace(/\s+(?:ქ\.?|ქუჩა)$/u, ''),
      noNumber.replace(/\s+ქ\.?$/u, ' ქუჩა'),
      noNumber.replace(/\s+ქუჩა$/u, ' ქ.')
    ].map(clean).filter(Boolean);
    for (const alias of matched?.aliases || []) variants.push(clean(alias.value));
    return Array.from(new Set(variants));
  }

  function rawStreetOnly(value) {
    return clean(value)
      .replace(/\s+\d+[\wა-ჰ-]*$/u, '')
      .replace(/[,.]+$/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function korterStreetSource(listing) {
    return rawStreetOnly(listing?.address?.sourceStreet || listing?.street || listing?.address?.raw || '');
  }

  function korterAddressDb() {
    return window.__SSLA_KORTER_ADDRESS_DB || {};
  }

  function korterAddressLookupKey(value) {
    return clean(value).toLowerCase()
      .replace(/[.,]/g, ' ')
      .replace(/(?:^|\s)(?:street|st|avenue|ave|road|rd|lane|square|ქ|ქუჩა|გამზ|გამზირი|გზატკეცილი)(?=\s|$)/giu, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function resolveKorterMappedAddress(listing) {
    const source = korterStreetSource(listing);
    const db = korterAddressDb();
    const directCanonical = clean(db.bySource?.[korterAddressLookupKey(source)]);
    if (directCanonical && db.byCanonical?.[directCanonical]) {
      return { source, canonical: directCanonical, mapping: db.byCanonical[directCanonical] };
    }
    const alias = resolveStreetAlias(source);
    const canonical = resolveCanonicalAddressStreet(source, listing?.location, listing?.district);
    const candidates = uniqueMessages([
      clean(alias?.canonicalName),
      clean(canonical?.ssStreet),
      clean(source)
    ]);
    const byCanonical = db.byCanonical || {};
    for (const candidate of candidates) {
      if (byCanonical[candidate]) return { source, canonical: candidate, mapping: byCanonical[candidate] };
      const candidateKey = addressKey(candidate);
      const matchedKey = Object.keys(byCanonical).find((key) => addressKey(key) === candidateKey);
      if (matchedKey) return { source, canonical: matchedKey, mapping: byCanonical[matchedKey] };
    }
    return { source, canonical: clean(canonical?.ssStreet || alias?.canonicalName), mapping: null };
  }

  function korterStreetAutocompleteVariants(listing) {
    const source = korterStreetSource(listing);
    const matched = resolveStreetAlias(source);
    const osmGeorgianAliases = (matched?.aliases || [])
      .filter((alias) => alias?.language === 'ka' && alias?.source !== 'ss')
      .map((alias) => rawStreetOnly(alias.value));
    const variants = [
      source,
      ...englishStreetToGeorgianVariants(source).map(rawStreetOnly),
      ...osmGeorgianAliases,
      source.replace(/\s+ქ\.?$/u, ' ქუჩა'),
      source.replace(/\s+ქუჩა$/u, ' ქ.'),
      source.replace(/\s+გამზ\.?$/u, ' გამზირი'),
      source.replace(/\s+გამზირი$/u, ' გამზ.')
    ].map(clean).filter(Boolean);
    return Array.from(new Set(variants));
  }

  function canUseStreetAlias(source, canonical) { return !isLaneStreet(source) || isLaneStreet(canonical); }
  function isLaneStreet(value) { return /შესახვევ|ჩიხ|lane/i.test(clean(value)); }

  function addressDb() {
    return window.__SSLA_ADDRESS_DB || {};
  }

  function korterStreetType(value) {
    const text = clean(value).toLowerCase();
    if (/(?:^|\s)(?:მოედანი|მოედ\.?|square|sq\.?|площадь)(?=\s|$)/iu.test(text)) return 'square';
    if (/(?:^|\s)(?:ჩიხი|ჩიხ\.?|შესახვევი|შეს\.?)(?:\s|$)|\b(?:lane|turn)\b/u.test(text)) return 'lane';
    if (/(?:^|\s)(?:გასასვლელი|გას\.?)(?:\s|$)|\b(?:passage|alley)\b/u.test(text)) return 'passage';
    if (/(?:^|\s)(?:გამზირი|გამზ\.?)(?:\s|$)|\b(?:avenue|ave\.?)\b/u.test(text)) return 'avenue';
    if (/(?:^|\s)(?:ქ\.?|ქუჩა)(?:\s|$)|\b(?:street|st\.?)\b/u.test(text)) return 'street';
    return '';
  }

  function resolveStreetAlias(value) {
    const needles = streetAliasNeedles(value);
    const db = addressDb();
    const sourceType = korterStreetType(value);
    const sourcePerson = streetPersonTokens(value);
    const records = [...(Array.isArray(db.knownAliases) ? db.knownAliases : []), ...(Array.isArray(db.canonicalNames) ? db.canonicalNames : [])];
    const matches = records.filter((item) => {
      const nameMatches = needles.includes(addressKey(item.canonicalName))
        || (item.aliases || []).some((alias) => streetAliasNeedles(alias.value).some((key) => needles.includes(key)));
      const conflictingPerson = (item.aliases || []).some((alias) => streetPersonConflicts(sourcePerson, streetPersonTokens(alias.value)));
      return nameMatches && !conflictingPerson && (!sourceType || korterStreetType(item.canonicalName) === sourceType);
    });
    const unique = [...new Map(matches.map(item => [clean(item.canonicalName), item])).values()];
    return unique.length === 1 ? unique[0] : null;
  }

  function addressKey(value) {
    return clean(value).toLowerCase()
      .replace(/[.,]/g, ' ')
      .replace(/\b(?:street|st|avenue|ave|road|rd|lane|square)\b/gi, ' ')
      .replace(/\b(?:ქ|ქუჩა|გამზ|გამზირი|გზატკეცილი)\b/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function streetPersonTokens(value) {
    const words = clean(value).toLowerCase().replace(/\d+[\p{L}-]*/gu, '').replace(/[.,]/g, ' ')
      .replace(/(?:^|\s)(?:ქ|ქუჩა|გამზ|გამზირი|ჩიხ|ჩიხი|შეს|შესახვევი|გას|გასასვლელი|street|st|avenue|ave|lane|passage|alley)(?=\s|$)/giu, ' ')
      .replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
    return words.length >= 2 && words[0].length > 1 ? words : null;
  }

  function streetPersonConflicts(source, candidate) {
    return !!source && !!candidate && source[0] !== candidate[0] && source.slice(1).join(' ') === candidate.slice(1).join(' ');
  }

  function streetAliasNeedles(value) {
    const raw = clean(value);
    const noNumber = raw.replace(/\s+\d+[\wა-ჰ-]*$/u, '');
    return Array.from(new Set([
      addressKey(raw),
      addressKey(noNumber),
      ...englishStreetToGeorgianVariants(raw).map(addressKey),
      ...englishStreetToGeorgianVariants(noNumber).map(addressKey)
    ].filter(Boolean)));
  }

  function dropEnglishStreetFirstName(value) {
    return clean(value).replace(/^([A-Za-z.'-]+)\s+([A-Za-z.'-]+\s+(?:Street|St\.?|Avenue|Ave\.?|Road|Rd\.?|Lane|Square)\b.*)$/i, '$2');
  }

  function englishStreetToGeorgianVariants(value) {
    const raw = clean(value);
    // Roman lane numbers do not make a Georgian street name English.
    if (!/[A-Za-z]/.test(raw) || /[ა-ჰ]/u.test(raw)) return [];
    const noNumber = raw.replace(/\s+\d+[\wა-ჰ-]*$/u, '');
    const bases = [dropEnglishStreetSuffix(noNumber)];
    const out = [];
    for (const base of bases) {
      const words = clean(base).split(/\s+/).filter(Boolean);
      const candidates = [base].filter(Boolean);
      for (const candidate of candidates) {
        const geo = georgianStreetPossessive(transliterateEnglishToGeorgian(candidate));
        if (!geo || /[A-Za-z]/.test(geo)) continue;
        out.push(geo, geo + ' ქ.', geo + ' ქუჩა');
      }
    }
    return Array.from(new Set(out.map(clean).filter(Boolean)));
  }

  function dropEnglishStreetSuffix(value) {
    return clean(value).replace(/\b(?:Street|St\.?|Avenue|Ave\.?|Road|Rd\.?|Lane|Square)\b\.?/ig, '').replace(/\s+/g, ' ').trim();
  }

  function transliterateEnglishToGeorgian(value) {
    let text = clean(value).toLowerCase().replace(/[^a-z\s'-]/g, ' ');
    const wordOverrides = {
      chavchavadze: 'ჭავჭავაძე', kvachadze: 'კვაჭაძე', chikovani: 'ჩიქოვანი',
      gorgasali: 'გორგასალი', abuladze: 'აბულაძე', oniashvili: 'ონიაშვილი',
      tabukashvili: 'თაბუკაშვილი', gogebashvili: 'გოგებაშვილი', baye: 'ბაი',
      bochorma: 'ბოჭორმის', kobuleti: 'ქობულეთის', marabda: 'მარაბდის',
      mitskevich: 'მიცკევიჩის', politkovskaya: 'პოლიტკოვსკაიას', takaishvili: 'თაყაიშვილის',
      kvachadze: 'კვაჭაძის', kavtaradze: 'ქავთარაძის', ghambashidze: 'ღამბაშიძის'
    };
    text = text.split(/\s+/).map((word) => wordOverrides[word] || word).join(' ');
    const pairs = [
      ['tch', 'ჭ'], ['ch', 'ჩ'], ['sh', 'შ'], ['zh', 'ჟ'], ['gh', 'ღ'], ['kh', 'ხ'],
      ['ts', 'ც'], ['dz', 'ძ'], ['ia', 'ია']
    ];
    for (const [latin, geo] of pairs) text = text.replace(new RegExp(latin, 'g'), geo);
    const letters = { a: 'ა', b: 'ბ', c: 'კ', d: 'დ', e: 'ე', f: 'ფ', g: 'გ', h: 'ჰ', i: 'ი', j: 'ჯ', k: 'კ', l: 'ლ', m: 'მ', n: 'ნ', o: 'ო', p: 'პ', q: 'ქ', r: 'რ', s: 'ს', t: 'ტ', u: 'უ', v: 'ვ', w: 'ვ', x: 'ქს', y: 'ი', z: 'ზ' };
    return text.replace(/[a-z]/g, (ch) => letters[ch] || ch).replace(/\s+/g, ' ').trim();
  }
  function georgianStreetPossessive(value) {
    const base = clean(value);
    if (!base || /ს$/u.test(base)) return base;
    if (/ძე$/u.test(base)) return base.replace(/ძე$/u, 'ძის');
    if (/შვილი$/u.test(base)) return base + 'ს';
    if (/ე$/u.test(base)) return base.replace(/ე$/u, 'ის');
    return base + 'ს';
  }
  function dropStreetFirstName(value) {
    return clean(value).replace(/^(?:ოთარ|შოთა|ილია|აკაკი|გიორგი|დავით|ნიკო|პეტრე|სანდრო|ზურაბ|მიხეილ|ალექსანდრე|რამაზ|ვახტანგ|კახაბერ|სარგის|ლეო|ირაკლი|იაკობ|რევაზ)\s+(.+)$/u, '$1');
  }

  function phone(value) {
    return clean(value).replace(/[^\d+]/g, '');
  }

  function meta(name) {
    return document.querySelector('meta[name="' + name + '"], meta[property="' + name + '"], meta[property="og:' + name + '"]')?.content || '';
  }

  function longestText(selectors) {
    return selectors.flatMap((selector) => Array.from(document.querySelectorAll(selector))).map((el) => clean(el.innerText || el.textContent)).sort((a, b) => b.length - a.length)[0] || '';
  }

  function firstMatch(text, regex) {
    return clean(String(text || '').match(regex)?.[1] || '');
  }

  function numberFrom(text) {
    const n = Number(clean(text).replace(/[^\d.,]/g, '').replace(/,/g, ''));
    return Number.isFinite(n) && n > 0 ? n : null;
  }

  function num(value) {
    return value === undefined || value === null || value === '' ? null : Number(value);
  }

  function setField(el, value) {
    el.scrollIntoView({ block: 'center', inline: 'center' });
    el.focus();
    const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
    setter ? setter.call(el, value) : (el.value = value);
    el.dispatchEvent(new InputEvent('input', { bubbles: true, data: String(value), inputType: 'insertText' }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    el.blur?.();
  }

  function mouseClick(el) {
    el.scrollIntoView({ block: 'center', inline: 'center' });
    const point = mousePoint(el);
    dispatchPointerMouse(el, 'pointerover');
    dispatchMouse(el, 'mouseover', point, 0);
    dispatchPointerMouse(el, 'pointermove');
    dispatchMouse(el, 'mousemove', point, 0);
    dispatchPointerMouse(el, 'pointerdown');
    dispatchMouse(el, 'mousedown', point, 1);
    dispatchPointerMouse(el, 'pointerup');
    dispatchMouse(el, 'mouseup', point, 0);
    dispatchMouse(el, 'click', point, 0);
  }

  function strongClick(el) {
    mouseClick(el);
    el.focus?.();
    el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true, cancelable: true }));
    el.dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter', code: 'Enter', bubbles: true, cancelable: true }));
  }

  function mousePoint(el) {
    const rect = el.getBoundingClientRect();
    return { clientX: rect.left + rect.width / 2, clientY: rect.top + rect.height / 2 };
  }

  function dispatchMouse(el, type, point, buttons) {
    el.dispatchEvent(new MouseEvent(type, {
      bubbles: true,
      cancelable: true,
      view: window,
      clientX: point.clientX,
      clientY: point.clientY,
      screenX: window.screenX + point.clientX,
      screenY: window.screenY + point.clientY,
      button: 0,
      buttons,
      detail: type === 'click' ? 1 : 0
    }));
  }

  function dispatchPointerMouse(el, type) {
    if (!window.PointerEvent) return;
    const r = el.getBoundingClientRect();
    el.dispatchEvent(new PointerEvent(type, {
      bubbles: true,
      cancelable: true,
      view: window,
      pointerId: 1,
      pointerType: 'mouse',
      clientX: r.left + r.width / 2,
      clientY: r.top + r.height / 2
    }));
  }

  function isVisible(el) {
    if (!el) return false;
    const r = el.getBoundingClientRect();
    const style = getComputedStyle(el);
    return r.width > 0 && r.height > 0 && style.display !== 'none' && style.visibility !== 'hidden' && style.opacity !== '0';
  }

  function area(el) {
    const r = el.getBoundingClientRect();
    return r.width * r.height;
  }

  function cssEscape(value) {
    return globalThis.CSS?.escape ? CSS.escape(value) : String(value).replace(/["\\#.;:[\],>+~*'=]/g, '\\$&');
  }

  panel();
  // VHome can reload the document during hydration after a successful capture.
  // Restore only this exact listing, never auto-run an earlier command.
  if (isListingPage() && globalThis.chrome?.runtime?.id) {
    const restore = draft => {
      if (capturing || !draft?.sourceUrl || !draft.raw?.extractedAt || !isListingPage()) return;
      if (draft.sourceUrl.split('#')[0] !== location.href.split('#')[0]) return;
      if (isVr && !location.pathname.endsWith(String(draft.sourceListingId))) return;
      status(summary(draft) + '\n\nDraft შენახულია.', 'success');
      window.__SSLA_LOG_UI.destinations(panel(), draft, next => status(summary(next)));
    };
    chrome.storage.local.get('ssListingAssistantDraft').then(state => {
      if (Date.now() - Date.parse(state.ssListingAssistantDraft?.raw?.extractedAt) < 120000 &&
          !panel().querySelector('[data-form-links]')) restore(state.ssListingAssistantDraft);
    });
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === 'local') restore(changes.ssListingAssistantDraft?.newValue);
    });
  }
  window.addEventListener('popstate', () => setTimeout(updateButtonHints, 300));
  setInterval(updateButtonHints, 1500);
  function formState() {
    if (!isCreatePage()) return;
    const root = document.querySelector('main') || document.body;
    if (/ავტორიზაცია საჭიროა|შედით ანგარიშში|sign in to continue/i.test(root.innerText)) return 'login';
    if (isVr) {
      if (!/ტიპი და გარიგება/.test(root.innerText) || !/ძირითადი ინფორმაცია/.test(root.innerText)) return;
      if (/[1-9]\d*\s*\/\s*7\b|[1-9]\d*\s*ფოტო/.test(root.innerText)) return 'occupied';
    } else {
      if (korterImagePreviewCount() || document.querySelector('#externalId')?.value) return 'occupied';
      if (!document.querySelector('input[name="custom.geoObjectSearch"],#area,#externalId') &&
          ![...root.querySelectorAll('button')].some(el => /ობიექტის ტიპი/.test(el.innerText))) return;
    }
    // Korter seeds Tbilisi and the promotion rank even on a new blank form.
    const defaults = el => !isVr && el.tagName === 'INPUT' &&
      ((el.name === 'custom.geoObjectSearch' && clean(el.value) === 'თბილისი') ||
       (el.name === 'position' && /^\d+$/.test(el.value) && clean(el.parentElement.innerText) === 'ადგილი'));
    return window.__SSLA_DRAFT.hasValues(root, defaults) ? 'occupied' : 'ready';
  }
  if (isCreatePage()) window.__SSLA_DRAFT.autoFill(status, formState, auto => fillFromDraft(null, auto));
})();
