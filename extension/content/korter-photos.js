// Vhome-Assistant | Copyright (C) 2026 Virtual Home (Vhome.ge)
// SPDX-License-Identifier: GPL-3.0-only
window.__SSLA_KORTER_PHOTOS = function ({
  wait, clean, isKorterCreate, panel, status, updateButtonHints, getDraft,
  transfer, normalizeImageUrls, sourceImageLimit, imageKey, shouldSkipImageUrl, isVisible
}) {
  function photoFailure(error) {
    const reason = String(error?.message || error);
    if (/^HTTP \d{3}$/.test(reason)) return reason;
    if (/abort|timeout|deadline/i.test(reason)) return 'timeout';
    if (/bitmap|canvas|decode|invalid photo|conversion/i.test(reason)) return 'image format';
    if (/message|receiving end|extension context/i.test(reason)) return 'extension connection';
    return 'network';
  }

  // Keep only this tab's unfinished downloads, never replay an upload event.
  let photoRetry = null;
  function clearPhotoRetry() {
    clearTimeout(photoRetry?.timer);
    photoRetry = null;
    const button = document.getElementById('kvla-photo-retry');
    if (button) button.hidden = true;
  }
  globalThis.chrome?.storage?.onChanged?.addListener((changes, area) => {
    if (area === 'local' && 'ssListingAssistantDraft' in changes) clearPhotoRetry();
  });

  function photoSignature(listing) {
    return JSON.stringify([listing.source, listing.sourceListingId, listing.raw?.extractedAt, listing.images]);
  }

  async function retryKorterPhotos() {
    if (transfer.busy || !photoRetry) return;
    transfer.busy = true;
    try {
      const listing = await getDraft();
      if (!isKorterCreate() || !listing || !photoRetry || photoSignature(listing) !== photoRetry.signature ||
          !clean(listing.sourceListingId) || clean(document.getElementById('externalId')?.value) !== clean(listing.sourceListingId) ||
          korterImagePreviewCount()) {
        clearPhotoRetry();
        return status('Korter: განცხადება ან გალერეა შეიცვალა; ფოტოები არ გაგზავნილა', 'warning');
      }
      const filled = [], skipped = [];
      await setImages(listing, filled, skipped, {max:sourceImageLimit(listing, 30)});
      status([...filled, ...skipped].join('\n'), skipped.length ? 'warning' : 'success');
    } catch (error) {
      status('შეცდომა: ' + error.message, 'error');
    } finally { transfer.busy = false; }
  }

  function prepareKorterPhotos(listing, max) {
    const sourceUrls = normalizeImageUrls(Array.isArray(listing.images) ? listing.images : [], listing);
    const urls = sourceUrls.slice(0, max);
    const cache = photoRetry?.signature === photoSignature(listing) ? photoRetry.downloads : null;
    clearPhotoRetry();
    const start = Date.now();
    const deadline = start + 45000;
    let completed = 0;
    const progress = { active:true };
    if (urls.length) status('ფოტოების ჩამოტვირთვა: 0/' + urls.length, 'working');
    const pending = window.__SSLA_PHOTOS.mapWithConcurrency(urls, 4, async (url, index) => {
      try {
        if (cache?.[index]?.blob) return cache[index];
        const blob = await window.__SSLA_PHOTO_FILE(listing, url, 3, deadline);
        return { index, blob };
      } catch (error) {
        return { index, reason: photoFailure(error) };
      } finally {
        if (progress.active) status('ფოტოები დამუშავდა: ' + (++completed) + '/' + urls.length, 'working');
      }
    }).then(downloads => retryFreshPhotos(listing, urls, downloads, start, progress));
    return { urls, sourceUrls, pending, progress };
  }

  // New listings can precede their watermarked media. Probe just one
  // missing photo before retrying a whole set of temporary CDN 404s.
  async function retryFreshPhotos(listing, urls, downloads, start, progress) {
    const age = start - Date.parse(listing.raw?.postedAt);
    if (listing.source !== 'vhome.ge' || !(age >= -60000 && age < 300000)) return downloads;
    const deadline = start + 90000;
    const missing = () => downloads.filter(item => item.reason === 'HTTP 404' &&
      window.__SSLA_VR_PHOTO_KEY(urls[item.index]).startsWith('wm/'));
    async function retry(item) {
      try {
        item.blob = await window.__SSLA_PHOTO_FILE(listing, urls[item.index], 3, deadline);
        delete item.reason;
      } catch (error) { item.reason = photoFailure(error); }
    }
    for (let pause = 2000; progress.active && Date.now() + pause < deadline; pause = Math.min(pause * 2, 8000)) {
      const [probe, ...rest] = missing();
      if (!probe) break;
      progress.delayed = true;
      status('VHome: ველოდები ფოტოების მომზადებას (' + downloads.filter(d => d.blob).length + '/' + urls.length + ')', 'working');
      await wait(pause);
      if (!progress.active || !isKorterCreate() || korterImagePreviewCount() || Date.now() >= deadline) break;
      await retry(probe);
      if (probe.blob) await window.__SSLA_PHOTOS.mapWithConcurrency(rest, 4, retry);
    }
    return downloads;
  }

  async function setImages(listing, filled, skipped, options = {}) {
    window.__SSLA_DRAFT?.phase?.('photos');
    if (korterImagePreviewCount()) {
      if (options.photos) options.photos.progress.active = false;
      clearPhotoRetry();
      skipped.push('ფოტოები: ფორმაში უკვე არის ფოტოები; ახალი ატვირთვის წინ გაასუფთავეთ ფორმა');
      skipped.push(...korterPhotoWarnings());
      return;
    }
    const { urls, sourceUrls, pending, progress } = options.photos || prepareKorterPhotos(listing, options.max || sourceImageLimit(listing, 16));
    if (!urls.length) return skipped.push('ფოტოები: არ არის');
    if (sourceUrls.length > urls.length) skipped.push('ფოტოები: ლიმიტით გამოტოვებულია ' + (sourceUrls.length - urls.length));
    try {
      const files = [];
      const downloads = await pending;
      await window.__SSLA_DRAFT.assertCurrent(listing);
      const failed = [];
      for (const item of downloads) {
        if (!item.blob) { failed.push((item.index + 1) + ': ' + item.reason); continue; }
        const ext = item.blob.type === 'image/png' ? 'png' : 'jpg';
        files.push(new File([item.blob], String(item.index + 1).padStart(2, '0') + '.' + ext, { type: item.blob.type || 'image/jpeg' }));
      }
      if (failed.length) {
        // A partial upload blocks another attempt and can change the cover.
        if (isKorterCreate() && clean(listing.sourceListingId) &&
            clean(document.getElementById('externalId')?.value) === clean(listing.sourceListingId) &&
            !korterImagePreviewCount()) {
          photoRetry = {signature:photoSignature(listing), downloads, timer:setTimeout(clearPhotoRetry, 300000)};
          panel().querySelector('#kvla-photo-retry').hidden = false;
        }
        skipped.push('შეცდომა: ფოტოები: ჩამოიტვირთა ' + files.length + '/' + urls.length +
          '; ატვირთვა არ დაწყებულა. სცადეთ ხელახლა (' + failed.join(', ') + ')');
        return;
      }
      const expectedCount = files.length;
      const upload = await sendKorterPhotos(files, listing);
      skipped.push(...korterPhotoWarnings());
      if (!upload.ok) {
        skipped.push('შეცდომა: ფოტოები: Korter-მა დაადასტურა ' + upload.count + '/' + expectedCount + (upload.detail ? ' (' + upload.detail + ')' : ''));
        return;
      }
      filled.push('ფოტოები (' + upload.count + ')');
    } catch (error) {
      skipped.push('შეცდომა: ფოტოები: ' + (error.message || error));
    }
  }

  function findKorterPhotoTarget() {
    const inputs = Array.from(document.querySelectorAll('input[type="file"]')).filter(input =>
      !input.disabled && (!input.accept || /image|\.jpe?g|\.png|\.webp/i.test(input.accept)));
    const labels = Array.from(document.querySelectorAll('label, button, [role="button"], div, p, span'))
      .filter(el => isVisible(el) && !el.closest('#kv-listing-assistant') &&
        /^(?:დაამატეთ ან ჩააგდეთ სურათი აქ|add or drop (?:an? )?(?:image|photo) here)$/iu.test(clean(el.innerText || el.textContent)));
    // Dispatch from the visible empty photo tile. The site's drop handler is
    // on that tile or an ancestor, not necessarily on the hidden file input.
    const prompts = labels.filter(el => !labels.some(child => child !== el && el.contains(child)));
    if (prompts.length === 1) {
      const drop = prompts[0];
      for (let scope = drop.parentElement; scope && scope !== document.body; scope = scope.parentElement) {
        const matches = inputs.filter(input => scope.contains(input));
        if (matches.length === 1) return { drop, input: matches[0] };
      }
      return { drop, input: null };
    }
    const multiple = inputs.filter(input => input.multiple);
    const input = multiple.length === 1 ? multiple[0] : inputs.length === 1 ? inputs[0] : null;
    return input ? { input } : null;
  }

  function korterImagePreviewCount() {
    return document.querySelectorAll('[data-is-upload-error]').length;
  }

  const coverPattern = /მთავარ ფოტოზე თავად ბინა|main photo (?:should|must)|главном фото/i;
  const collagePattern = /ფოტო კოლაჟია|photos? (?:are|look like) collages?|фотографи[ий].{0,30}коллаж/i;

  function visibleKorterWarnings(root) {
    const warnings = new Set();
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const node = walker.currentNode;
      const message = clean(node.nodeValue);
      if (!coverPattern.test(message) && !collagePattern.test(message)) continue;
      const el = node.parentElement;
      if (el.closest('#kv-listing-assistant,script,style,[hidden],[aria-hidden="true"]') || !isVisible(el)) continue;
      if (el.checkVisibility && !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
      warnings.add(message.slice(0, 300));
    }
    return [...warnings];
  }

  function korterPhotoWarnings() {
    return visibleKorterWarnings(document.body).map(text => 'ფოტოები: შესამოწმებელია, Korter: ' + text);
  }

  function chooseKorterCover() {
    const box = panel();
    const choices = box.querySelector('#kvla-choices');
    if (choices.style.display === 'grid') { choices.style.display = 'none'; return; }
    const cards = Array.from(document.querySelectorAll('[data-is-upload-error]'));
    const urls = cards.map(card => card.querySelector('img')?.src);
    if (cards.length < 2 || cards.some((card, i) => card.dataset.isUploadError !== 'false' || !urls[i]?.startsWith('https://'))) {
      return status('Korter: გალერეა ჯერ არ არის მზად.', 'warning');
    }
    choices.replaceChildren();
    choices.style.display = 'grid';
    for (const [i, url] of urls.entries()) {
      if (!i) continue;
      const button = document.createElement('button');
      button.type = 'button';
      button.title = 'მთავარი ფოტო #' + (i + 1);
      button.style.cssText = 'padding:0;cursor:pointer;border:0;background:transparent';
      const preview = new Image();
      preview.src = url;
      preview.alt = button.title;
      preview.style.cssText = 'display:block;width:100%;height:76px;object-fit:contain';
      button.append(preview);
      button.onclick = window.__SSLA_LOG_UI.command(() => moveKorterCover(cards, urls, i));
      choices.append(button);
    }
  }

  // Move the selected sortable tile only. Never delete, rotate, or re-upload photos.
  async function moveKorterCover(cards, urls, index) {
    const box = panel();
    if (box.dataset.moving || box.classList.contains('kvla-working')) return;
    box.querySelector('#kvla-choices').style.display = 'none';
    const handle = cards[index].querySelector('[aria-roledescription="sortable"]');
    const current = () => Array.from(document.querySelectorAll('[data-is-upload-error]'), card => card.querySelector('img')?.src);
    if (!isKorterCreate() || !handle || !isVisible(handle) || current().join() !== urls.join() ||
        !visibleKorterWarnings(cards[0]).some(text => coverPattern.test(text))) {
      return status('Korter: გალერეა შეიცვალა, გადაამოწმე მთავარი ფოტო.', 'warning');
    }
    box.dataset.moving = '1';
    try {
      cards[0].scrollIntoView({ block: 'start', behavior: 'instant' });
      await wait(120);
      const center = el => {
        const r = el.getBoundingClientRect();
        return { clientX: r.left + r.width / 2, clientY: r.top + Math.min(180, r.height / 2) };
      };
      const start = center(handle), end = center(cards[0]);
      // Sortable uses a mouse sensor on desktop. Its initial move starts the
      // drag; only subsequent moves change the hovered destination.
      const send = (el, type, point) => el.dispatchEvent(new MouseEvent(type, {
        bubbles: true, cancelable: true, view: window, button: 0, buttons: type === 'mouseup' ? 0 : 1, ...point
      }));
      send(handle, 'mousedown', start);
      try {
        await wait(260);
        for (const fraction of [.05, .25, .5, .75, 1]) {
          send(document, 'mousemove', {
            clientX: start.clientX + fraction * (end.clientX - start.clientX),
            clientY: start.clientY + fraction * (end.clientY - start.clientY)
          });
          await wait(65);
        }
        await wait(220);
      } finally { send(document, 'mouseup', end); }
      await wait(1200);
      const after = current();
      if (after[0] !== urls[index] || after.slice().sort().join() !== urls.slice().sort().join()) {
        return status('Korter: მთავარი ფოტო ვერ დადასტურდა. გადაიტანე ინტერიერის ფოტო პირველ ადგილზე.', 'warning');
      }
      const warnings = korterPhotoWarnings();
      status(warnings.length ? warnings.join('\n') : 'Korter: მთავარი ფოტო შეიცვალა. ფოტოები: ' + after.length, warnings.length ? 'warning' : 'success');
    } finally {
      delete box.dataset.moving;
      updateButtonHints();
    }
  }

  function dispatchKorterPhotoDrop(target, dataTransfer) {
    for (const type of ['dragenter', 'dragover', 'drop']) {
      target.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer }));
    }
  }

  function korterGalleryState() {
    const cards = Array.from(document.querySelectorAll('[data-is-upload-error]'));
    const ready = cards.filter(card => card.dataset.isUploadError === 'false').map(card =>
      Array.from(card.querySelectorAll('img')).find(img => {
        const url = img.currentSrc || img.src;
        if (!/^https:\/\//i.test(url) || shouldSkipImageUrl(url)) return false;
        // Offscreen lazy thumbnails can otherwise wait forever for a scroll.
        if (!img.complete && img.loading === 'lazy') img.loading = 'eager';
        return img.complete && img.naturalWidth > 0;
      })).filter(Boolean);
    const keys = new Set(ready.map(img => imageKey(img.currentSrc || img.src)));
    const errors = cards.filter(card => card.dataset.isUploadError === 'true').length;
    const local = cards.map(card => card.querySelector('img')?.src || '').filter(src => /^data:image\/(?:jpeg|png);base64,/i.test(src));
    return { keys, local, count: keys.size, duplicate: keys.size !== ready.length, total: cards.length, errors };
  }

  async function sendKorterPhotos(files, listing) {
    const sourceId = clean(listing.sourceListingId);
    let previous = new Set();
    let sent = 0, held = [];
    const deadline = Date.now() + 180000;
    let originalId;
    // A change event queues files, not confirmations. Never replay a batch:
    // Korter may still be processing it when the first preview is delayed.
    while (sent < files.length) {
      await window.__SSLA_DRAFT.assertCurrent(listing);
      const target = findKorterPhotoTarget();
      const gallery = korterGalleryState();
      if (!target && !previous.size) return {ok:false, count:gallery.count, detail:'ფოტოების ატვირთვის ველი ვერ მოიძებნა'};
      if (Date.now() >= deadline) return {ok:false, count:gallery.count, detail:'ატვირთვის დრო ამოიწურა'};
      const id = clean(document.getElementById('externalId')?.value);
      if (originalId === undefined) originalId = id;
      if (!isKorterCreate() || !target || id !== originalId || (sourceId && id !== sourceId) ||
          gallery.total !== sent || gallery.duplicate || gallery.errors || held.some(src => !gallery.local.includes(src)) ||
          [...previous].some(key => !gallery.keys.has(key))) {
        return { ok:false, count:gallery.count, detail:'ფორმა ან გალერეა შეიცვალა; ატვირთვა შეჩერდა' };
      }
      const picker = target.input && (!target.drop || (target.input.multiple && /image\/(?:jpeg|png)/i.test(target.input.accept)));
      const size = picker && !target.input.multiple ? 1 : 5;
      const batch = files.slice(sent, sent + size);
      const dt = new DataTransfer();
      for (const file of batch) dt.items.add(file);
      if (picker) {
        target.input.files = dt.files;
        target.input.dispatchEvent(new Event('change', { bubbles: true }));
      } else dispatchKorterPhotoDrop(target.drop, dt);
      const first = sent;
      sent += batch.length;
      const result = await waitForKorterImageUpload(previous, sent, files.length, deadline, id, listing, first);
      if (!result.ok) return result;
      previous = result.keys;
      held = result.held || [];
    }
    return { ok:true, count:previous.size };
  }

  function retryControl(card) {
    // Do not guess by position: rotate and delete can occupy the same toolbar.
    const options = [...card.querySelectorAll('button,[role="button"]')].filter(el => {
      if (!isVisible(el) || el.disabled || el.matches('[aria-disabled="true"],a,[type="submit"]') ||
          (el.form && el.type !== 'button')) return false;
      const label = clean(el.getAttribute('aria-label') || el.title || el.innerText ||
        el.querySelector('svg title')?.textContent);
      if (label) return /^(?:retry(?: upload)?|try again|upload again|ხელახლა (?:ცდა|ატვირთვა)|სცადეთ ხელახლა|განმეორება|повторить(?: загрузку)?|загрузить повторно)$/iu.test(label);
      const icon = el.querySelector('svg use');
      return /#(?:icon-)?(?:retry|reload|refresh|reupload)$/i.test(icon?.getAttribute('href') || icon?.getAttribute('xlink:href') || '');
    });
    if (options.length) return options.length === 1 ? options[0] : null;
    // Korter's icon-only error toolbar is two sibling divs. Identify the
    // trash glyph positively and exclude the rotate tool on accepted cards.
    const trash = 'M13 3h-2v2H5v2h14V5h-6zM5.921 8H18.08l-.985 13H6.906zm2.158 2 .681 9h6.48l.681-9z';
    const paths = [...card.querySelectorAll('div > svg > path')];
    if (card.dataset.isUploadError !== 'true' || paths.length !== 2) return null;
    const [action, remove] = paths.map(path => path.parentElement.parentElement);
    const shape = paths[0].getAttribute('d');
    if (action.nextElementSibling !== remove || action.parentElement.children.length !== 2 ||
        paths[1].getAttribute('d') !== trash || !shape || shape === trash ||
        shape.startsWith('M10.293 1.707 11.707.293') || action.innerText.trim() ||
        action.closest('a,button,[aria-disabled="true"]') || action.hasAttribute('title') ||
        action.hasAttribute('aria-label') || !isVisible(action)) return null;
    return action;
  }

  async function waitForKorterImageUpload(previous, expected, total, deadline, initialId, listing, first) {
    let lastProgress = Date.now();
    let highWater = previous.size;
    let displayed = -1;
    let stableSince = 0;
    let stableKeys;
    let failedSince = 0;
    const retried = new Set();
    while (true) {
      const gallery = korterGalleryState();
      const { count, keys, errors } = gallery;
      if (!isKorterCreate()) return { ok:false, count, detail:'Korter-ის ფორმა დაიხურა' };
      if (initialId && clean(document.getElementById('externalId')?.value) !== initialId) {
        return {ok:false, count, detail:'განცხადების ID შეიცვალა; ატვირთვა შეჩერდა'};
      }
      if (gallery.total > expected || gallery.duplicate) return { ok: false, count, detail: 'გალერეაში ზედმეტი ან დუბლირებული ფოტოა' };
      if (errors && count + errors === expected) {
        // Give transient errors time to settle. Only retry a rejected slot
        // in this batch, never replay a file input or an earlier batch.
        if (!failedSince) failedSince = Date.now();
        if (Date.now() - failedSince >= 1200 && Date.now() < deadline) {
          await window.__SSLA_DRAFT.assertCurrent(listing);
          const current = korterGalleryState();
          const cards = [...document.querySelectorAll('[data-is-upload-error]')];
          if (!isKorterCreate() || clean(document.getElementById('externalId')?.value) !== initialId ||
              cards.length !== expected || current.duplicate || [...keys].some(key => !current.keys.has(key)) ||
              [...previous].some(key => !current.keys.has(key))) {
            return {ok:false,count,detail:'ფორმა ან გალერეა შეიცვალა; ატვირთვა შეჩერდა'};
          }
          if (current.errors !== errors) { failedSince = 0; continue; }
          const actions = cards.map((card,i) => i >= first && !retried.has(i) &&
            card.dataset.isUploadError === 'true' && retryControl(card));
          const slot = actions.findIndex(Boolean);
          const action = actions[slot];
          if (!action || !initialId) {
            return {ok:false,count,detail:'საიტმა უარყო ' + errors + ' ფოტო; არ გაგზავნილა ' + (total-expected) +
              (retried.size ? '; განმეორებითი ცდა ვერ დადასტურდა' : '; შეამოწმეთ წითლად მონიშნული ფოტოები')};
          }
          retried.add(slot);
          action.click();
          failedSince = 0;
          status('Korter: ფოტოს ხელახალი ცდა · ' + (slot + 1) + '/' + total, 'working');
        }
      } else failedSince = 0;
      if (count > highWater) { highWater = count; lastProgress = Date.now(); }
      if (count !== displayed) {
        status('Korter-ზე დადასტურდა ' + count + '/' + total + ' ფოტო', 'working');
        displayed = count;
      }
      if (count === expected) {
        if ([...previous].some(key => !keys.has(key))) return {ok:false, count, detail:'გალერეა შეიცვალა'};
        if (stableKeys && [...stableKeys].some(key => !keys.has(key))) {
          return {ok:false, count, detail:'გალერეა შეიცვალა'};
        }
        stableKeys = keys;
        if (!stableSince) stableSince = Date.now();
        if (Date.now() - stableSince >= (expected === total ? 1000 : 500)) return { ok:true, keys };
      } else stableSince = 0;
      // Korter can leave a collage as a local preview indefinitely, without
      // an error flag. Advance only past accounted slots, never resend them.
      if (!errors && gallery.total === expected && count > previous.size && count < expected &&
          count + gallery.local.length === expected && Date.now() - lastProgress >= 5000 &&
          [...previous].every(key => keys.has(key)) && visibleKorterWarnings(document.body).some(text => collagePattern.test(text))) {
        if (expected < total) return {ok:true, keys, held:gallery.local};
        return {ok:false, count, detail:'გაგზავნილია ' + expected + '; დაუდასტურებელია ' + (expected-count) + '; Korter აფრთხილებს კოლაჟის შესახებ'};
      }
      if (Date.now() >= deadline || Date.now() - lastProgress >= 60000) {
        return { ok:false, count, detail:'გაგზავნილია ' + expected + '; დადასტურებას ელოდება ' +
          (expected - count) + '; არ გაგზავნილა ' + (total - expected) + '; გადაამოწმეთ გალერეა' };
      }
      await wait(250);
    }
  }

  return { retryKorterPhotos, prepareKorterPhotos, setImages, korterImagePreviewCount, coverPattern, visibleKorterWarnings, chooseKorterCover };
};
