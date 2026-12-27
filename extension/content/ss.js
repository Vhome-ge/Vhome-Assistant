// Vhome-Assistant | Copyright (C) 2026 Virtual Home (Vhome.ge)
// SPDX-License-Identifier: GPL-3.0-only
(() => {
  if (!location.hostname.includes('home.ss.ge')) return;
  if (window.__ssListingAssistantV0520) return;
  window.__ssListingAssistantV0520 = true;
  document.getElementById('ss-listing-assistant')?.remove();

  const { saveDraft, getDraft } = window.__SSLA_DRAFT;
  const wait = window.__SSLA_WAIT || (ms => new Promise(resolve => setTimeout(resolve, ms)));
  const clean = (value) => String(value ?? '').replace(/\s+/g, ' ').trim();
  const isListingPage = () => location.href.includes('/udzravi-qoneba/') && !location.href.includes('/create') && Boolean(inferListingId(location.href));
  const isCreatePage = () => !isListingPage() && looksLikeRealPlacementPage();

  function panel() {
    let box = document.getElementById('ss-listing-assistant');
    if (box) return box;
    box = document.createElement('div');
    box.id = 'ss-listing-assistant';
    box.style.cssText = [
      'position:fixed', 'z-index:2147483647', 'right:18px', 'bottom:18px', 'width:320px',
      'background:#111827', 'color:white', 'border-radius:8px', 'box-shadow:0 12px 34px rgba(0,0,0,.32)',
      'font:13px Arial,sans-serif', 'padding:12px', 'box-sizing:border-box'
    ].join(';');
    box.innerHTML = '' +
      '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px">' +
      '<strong>Vhome-Assistant</strong><div style="display:flex;align-items:center;gap:7px"><span id="ssla-state" class="ssla-state-icon" title="Status"></span><button id="ssla-min" style="border:0;background:#374151;color:white;border-radius:5px;padding:3px 7px;cursor:pointer">_</button></div></div>' +
      '<div id="ssla-body">' +
      '<button id="ssla-extract" class="ssla-btn primary">განცხადების აღება</button>' +
      '<button id="ssla-fill" class="ssla-btn primary">ფორმის შევსება</button>' +
      '<button id="ssla-restore" class="ssla-btn" hidden></button>' +
      '<button id="ssla-open" class="ssla-btn">ატვირთვის გვერდი</button>' +
      '<button id="ssla-preview" class="ssla-btn">Preview</button>' +
      '<button id="ssla-clear" class="ssla-btn danger">Draft წაშლა</button>' +
      '<pre id="ssla-status">მზადაა</pre>' +
      '</div>';
    const style = document.createElement('style');
    style.textContent = '.ssla-btn{width:100%;border:0;border-radius:6px;background:#374151;color:white;padding:8px 10px;font-weight:700;cursor:pointer;margin-top:7px}.ssla-btn.primary{background:#2563eb}.ssla-btn.danger{background:#7f1d1d}.ssla-state-icon{display:inline-flex;align-items:center;justify-content:center;width:18px;height:18px;box-sizing:border-box;border-radius:50%;font:700 14px/1 Arial,sans-serif;color:transparent}.ssla-state-success{color:#22c55e}.ssla-state-warning{color:#f59e0b}.ssla-state-error{color:#ef4444}.ssla-state-working{border:2px solid #4b5563;border-top-color:#fbbf24;animation:ssla-rot .8s linear infinite}#ssla-status{white-space:pre-wrap;margin:9px 0 0;line-height:1.35;color:#d1d5db;background:#0b1220;border:1px solid #334155;border-radius:6px;padding:8px;max-height:220px;overflow:auto;font:12px Consolas,monospace}.ssla-working #ssla-status,.ssla-warning #ssla-status{border-color:#f59e0b}.ssla-success #ssla-status{border-color:#22c55e}.ssla-error #ssla-status{border-color:#ef4444}.ssla-log-line{display:block;min-height:1.35em}.ssla-log-success{color:#86efac}.ssla-log-warning{color:#fdba74}.ssla-log-error{color:#fca5a5}.ssla-log-neutral{color:#d1d5db}.ssla-spin{display:inline-block;width:10px;height:10px;border:2px solid #94a3b8;border-top-color:#fbbf24;border-radius:50%;animation:ssla-rot .8s linear infinite;margin-right:6px}@keyframes ssla-rot{to{transform:rotate(360deg)}}';
    box.appendChild(style);
    document.documentElement.appendChild(box);
    window.__SSLA_LOG_UI.installPanelBehavior(box, { bodySelector: '#ssla-body', minimizeSelector: '#ssla-min' });
    box.querySelector('#ssla-extract').addEventListener('click', window.__SSLA_LOG_UI.command(extractAndSave));
    box.querySelector('#ssla-fill').addEventListener('click', window.__SSLA_LOG_UI.command(fillFromDraft));
    box.querySelector('#ssla-open').addEventListener('click', () => status('უსაფრთხოების გამო ავტომატური გადასვლა გამორთულია. SS-ზე ხელით გახსენი ატვირთვის ფორმა და მერე დააჭირე ფორმის შევსებას.'));
    box.querySelector('#ssla-preview').addEventListener('click', window.__SSLA_LOG_UI.command(previewDraft));
    box.querySelector('#ssla-clear').addEventListener('click', window.__SSLA_LOG_UI.command(async () => {
      await saveDraft(null);
      box.querySelector('[data-form-links]')?.remove();
      const restore = box.querySelector('#ssla-restore');
      restore.hidden = true;
      restore.onclick = null;
      status('Draft წაიშალა');
    }));
    updateButtonHints();
    return box;
  }

  function status(message, state) {
    const box = panel();
    const text = typeof message === 'string' ? message : JSON.stringify(message, null, 2);
    const ui = window.__SSLA_LOG_UI;
    const mode = state || ui.statusMode(text, /ვავსებ|ვირჩევ|გადავდივარ|იტვირთ/);
    box.classList.remove('ssla-working', 'ssla-success', 'ssla-warning', 'ssla-error');
    if (mode) box.classList.add('ssla-' + mode);
    setStateIcon(box, mode, 'ssla');
    box.querySelector('#ssla-status').innerHTML = (mode === 'working' ? '<span class="ssla-spin"></span>' : '') + ui.render(text, 'ssla');
  }

  function setStateIcon(box, mode, prefix) {
    const icon = box.querySelector('#' + prefix + '-state');
    if (!icon) return;
    icon.className = prefix + '-state-icon' + (mode ? ' ' + prefix + '-state-' + mode : '');
    icon.textContent = mode === 'success' ? '✓' : mode === 'warning' ? '!' : mode === 'error' ? '✕' : '';
    icon.title = mode === 'success' ? 'წარმატებით დასრულდა' : mode === 'warning' ? 'გამოტოვებულია / შესამოწმებელია' : mode === 'error' ? 'შეცდომა' : mode === 'working' ? 'მუშავდება' : 'Status';
  }

  function statusMode(text, workingPattern) { return window.__SSLA_LOG_UI.statusMode(text, workingPattern); }

  function escapeHtml(value) { return String(value).replace(/[&<>]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[ch])); }

  function updateButtonHints() {
    const box = document.getElementById('ss-listing-assistant');
    if (!box) return;
    box.querySelector('#ssla-extract').style.display = isListingPage() ? 'block' : 'none';
    box.querySelector('#ssla-fill').style.display = isCreatePage() ? 'block' : 'none';
    box.querySelector('#ssla-open').style.display = 'none';
  }


  async function extractAndSave() {
    try {
      if (!isListingPage()) throw new Error('ჯერ გახსენი SS-ის განცხადების გვერდი');
      const listing = await extractSsListingFromPage();
      await saveDraft(listing);
      status(summary(listing) + '\n\nDraft შენახულია.');
      window.__SSLA_LOG_UI.destinations(panel(), listing, next => status(summary(next)));
    } catch (error) {
      status('შეცდომა: ' + (error.message || error));
    }
  }

  async function previewDraft() {
    let draft;
    try { draft = await getDraft({box:panel(), status}); }
    catch (error) { return status('შეცდომა: ' + error.message, 'error'); }
    status(draft ? summary(draft) + '\n\n' + JSON.stringify(draft, null, 2).slice(0, 2500) : 'Draft არ არის შენახული');
  }

  async function extractSsListingFromPage() {
    // SS keeps headline/address fragments on expired records, but no longer exposes a reliable listing.
    // Refuse to turn those stale fragments into a reusable draft.
    if (isExpiredSsListingPage()) {
      throw new Error('ეს SS განცხადება ვადაგასულია ან წაშლილია; დრაფტი არ შეიქმნა.');
    }
    const data = await readCurrentSsData();
    const app = data?.props?.pageProps?.applicationData;
    if (!app) throw new Error('SS page data ვერ მოიძებნა. სცადე გვერდის refresh და თავიდან.');
    const listing = normalizeListing({
      source: 'ss.ge',
      sourceUrl: location.href,
      sourceListingId: app.applicationId || inferListingId(location.href),
      propertyType: app.realEstateType || 'ბინა',
      commercialType: app.commercialTypeText || inferCommercialType(app.title || app.metaTitle || ''),
      dealType: app.realEstateDealType || 'იყიდება',
      title: app.title || app.metaTitle || document.title,
      description: app.description?.ka || app.description?.text || app.description?.allLanguageTogather || '',
      location: app.address?.cityTitle || '',
      // Preserve SS's structured address fields. Targets that use an address
      // autocomplete need a street name and a house number, not one opaque string.
      street: app.address?.streetTitle || '',
      houseNumber: app.address?.streetNumber || '',
      address: {
        raw: [app.address?.cityTitle, app.address?.streetTitle, app.address?.streetNumber].filter(Boolean).join(', '),
        city: app.address?.cityTitle || '',
        sourceStreet: app.address?.streetTitle || '',
        houseNumber: app.address?.streetNumber || ''
      },
      latitude: app.locationLatitude ?? app.streetLocationLatitude ?? null,
      longitude: app.locationLongitude ?? app.streetLocationLongitude ?? null,
      priceGel: app.price?.priceGeo ?? null,
      priceUsd: app.price?.priceUsd ?? null,
      houseAreaM2: app.totalArea || app.areaOfHouse || null,
      landAreaM2: app.landArea || app.areaOfYard || null,
      kitchenAreaM2: app.kitchenArea ?? null,
      rooms: app.rooms ?? null,
      bedrooms: app.bedrooms ?? null,
      bathrooms: app.toilet ?? null,
      floor: app.floor ?? null,
      totalFloors: app.floors ?? null,
      balconyLoggiaCount: app.balcony_Loggia ?? null,
      buildingStatus: app.realEstateStatus || '',
      project: app.project || '',
      renovation: app.state || '',
      contactName: app.contactPerson || '',
      contactPhone: app.applicationPhones?.find((p) => p.isMain)?.phoneNumber || app.applicationPhones?.[0]?.phoneNumber || '',
      images: collectSsImageUrls(app, data),
      features: extractSsFeatures(app),
      raw: { extractedAt: new Date().toISOString(), hasNextData: true }
    });
    return listing;
  }

  function isExpiredSsListingPage() {
    const pageText = clean(document.body?.innerText || '');
    return /განცხადება\s+ვადაგასულია\s+ან\s+წაშლილია/u.test(pageText);
  }

  function extractSsFeatures(app) {
    const map = {
      airConditioning: 'კონდიციონერი',
      balcony: 'აივანი',
      basement: 'სარდაფი',
      cableTelevision: 'საკაბელო ტელევიზია',
      fridge: 'მაცივარი',
      furniture: 'ავეჯი',
      withBuiltInKitchen: 'ჩაშენებული სამზარეულო',
      garage: 'გარაჟი',
      glazedWindows: 'მინა-პაკეტი',
      heating: 'ცენტ. გათბობა',
      internet: 'ინტერნეტი',
      ironDoor: 'რკინის კარი',
      naturalGas: 'ბუნებრივი აირი',
      securityAlarm: 'სიგნალიზაცია',
      storage: 'სათავსო',
      telephone: 'ტელეფონი',
      tv: 'ტელევიზორი',
      hotWater: 'ცხელი წყალი',
      elevator: 'ლიფტი'
    };
    return Object.fromEntries(Object.entries(map).filter(([key]) => Boolean(app?.[key])).map(([, label]) => [label, true]));
  }

  function collectSsImageUrls(app, data) {
    const urls = [];
    const push = (value) => {
      if (!value) return;
      if (Array.isArray(value)) return value.forEach(push);
      if (typeof value === 'object') {
        for (const key of ['fileName', 'fileNameThumb', 'url', 'src', 'image', 'imageUrl', 'large', 'medium', 'original']) push(value[key]);
        return;
      }
      let url = clean(value);
      if (!url) return;
      if (url.startsWith('//')) url = 'https:' + url;
      if (/^static\.ss\.ge\//i.test(url)) url = 'https://' + url;
      if (!/^https?:\/\//i.test(url) && /\.(?:jpg|jpeg|png|webp)(?:\?|$)/i.test(url)) {
        url = 'https://static.ss.ge/' + url.replace(/^\/+/, '').replace(/^static\.ss\.ge\//i, '');
      }
      if (url.startsWith('/')) url = location.origin + url;
      if (/static\.ss\.ge/i.test(url) && !shouldSkipImageUrl(url)) urls.push(url.replace('_thumb.', '.'));
    };

    push(app?.appImages);
    push(app?.images);
    push(app?.gallery);
    push(meta('og:image'));
    const direct = dedupeImageUrls(urls, 20);
    if (direct.length > 1) return direct;

    for (const img of Array.from(document.images || [])) push(img.currentSrc || img.src);
    for (const source of Array.from(document.querySelectorAll('source[srcset], img[srcset]'))) {
      const srcset = source.getAttribute('srcset') || '';
      srcset.split(',').forEach((part) => push(part.trim().split(/\s+/)[0]));
    }

    const scriptText = Array.from(document.scripts || []).map((script) => script.textContent || '').join(' ');
    const scanText = scriptText.replace(/\\\//g, '/');
    const matches = scanText.match(/https?:\/\/static\.ss\.ge\/[^"'\s\)\]}]+/g) || [];
    matches.forEach(push);

    try {
      const seen = new Set();
      const walk = (value) => {
        if (!value || typeof value !== 'object' || seen.has(value)) return;
        seen.add(value);
        if (Array.isArray(value)) return value.forEach(walk);
        for (const [key, val] of Object.entries(value)) {
          if (/image|photo|file|thumb|gallery|appImages|picture/i.test(key)) push(val);
          if (typeof val === 'string' && /\.(?:jpg|jpeg|png|webp)(?:\?|$)/i.test(val)) push(val);
          if (val && typeof val === 'object') walk(val);
        }
      };
      walk(data);
    } catch {}

    return dedupeImageUrls(urls, 20);
  }

  function dedupeImageUrls(urls, limit) {
    const byKey = new Map();
    for (const url of urls) {
      const key = imageDedupeKey(url);
      const current = byKey.get(key);
      if (!current || imageQualityScore(url) > imageQualityScore(current)) byKey.set(key, url);
    }
    return Array.from(byKey.values()).slice(0, limit);
  }

  function shouldSkipImageUrl(url) {
    return /authuser|avatar|logo|placeholder|no-image|icon|sprite|_blur(?=\.)|\/blur\/|google_map|nearby_places/i.test(clean(url));
  }

  function imageDedupeKey(url) {
    let path = clean(url).split('#')[0].split('?')[0];
    try { path = new URL(path, location.href).pathname; } catch {}
    try { path = decodeURIComponent(path); } catch {}
    path = path.toLowerCase()
      .replace(/\\/g, '/')
      .replace(/\/(?:thumb|thumbs|thumbnail|small|medium|large|original|resize|resized|crop|cropped)\//g, '/')
      .replace(/\/\d{2,5}x\d{2,5}\//g, '/')
      .replace(/(?:_thumb|-thumb|_thumbnail|-thumbnail)(?=\.)/g, '');
    const name = path.split('/').filter(Boolean).pop() || path;
    return name
      .replace(/(?:[_-]\d{2,5}x\d{2,5}|[_-]w\d{2,5}|[_-]\d{2,5}w|[_-]\d+x)(?=\.)/g, '')
      .replace(/\.(?:jpg|jpeg|png|webp)$/i, '');
  }

  function imageQualityScore(url) {
    const value = clean(url).toLowerCase();
    let score = value.length;
    if (/thumb|thumbnail|small|crop/.test(value)) score -= 10000;
    if (/large|original|full/.test(value)) score += 1000;
    if (/\.webp(?:\?|$)/.test(value)) score -= 50;
    return score;
  }

  function readNextData() {
    const node = document.querySelector('script#__NEXT_DATA__');
    if (!node) return null;
    try { return JSON.parse(node.textContent || '{}'); } catch { return null; }
  }

  function currentSsSlug() {
    return decodeURIComponent(location.pathname).split('/').filter(Boolean).at(-1) || '';
  }

  function readNextDataFromHtml(html) {
    const marker = '<script id="__NEXT_DATA__" type="application/json">';
    const start = html.indexOf(marker);
    if (start < 0) return null;
    const end = html.indexOf('</script>', start + marker.length);
    if (end < 0) return null;
    try { return JSON.parse(html.slice(start + marker.length, end)); } catch { return null; }
  }

  function isCurrentSsPage(data, slug = currentSsSlug()) {
    return !!data?.props?.pageProps?.applicationData && (!slug || data?.query?.slug === slug);
  }

  async function readCurrentSsData() {
    const slug = currentSsSlug();
    try {
      // SS uses client-side navigation. Its live DOM changes, but the original
      // __NEXT_DATA__ script can still describe the prior listing. Fetching the
      // current URL gives the authoritative server-rendered record instead.
      const response = await fetch(location.href, { credentials: 'same-origin', cache: 'no-store' });
      const remote = response.ok ? readNextDataFromHtml(await response.text()) : null;
      if (isCurrentSsPage(remote, slug)) return remote;
    } catch {}
    const embedded = readNextData();
    if (isCurrentSsPage(embedded, slug)) return embedded;
    throw new Error('SS-ის მიმდინარე განცხადების მონაცემები ვერ მოიძებნა. გვერდი დაარეფრეშე და ხელახლა სცადე.');
  }

  function meta(property) {
    return document.querySelector('meta[property="' + property + '"]')?.content || '';
  }

  function inferListingId(url) {
    return String(url).match(/(\d+)(?:\/?$)/)?.[1] || '';
  }

  function normalizeListing(input) {
    const numberOrNull = (value) => value === undefined || value === null || value === '' ? null : Number(value);
    return {
      source: input.source || 'ss.ge', sourceUrl: input.sourceUrl || location.href, sourceListingId: input.sourceListingId || '',
      propertyType: input.propertyType || 'ბინა', dealType: input.dealType || 'იყიდება', title: clean(input.title), description: clean(input.description),
      location: clean(input.location), street: clean(input.street), houseNumber: clean(input.houseNumber),
      address: input.address && typeof input.address === 'object' ? input.address : {},
      latitude: numberOrNull(input.latitude), longitude: numberOrNull(input.longitude),
      currency: clean(input.currency).toUpperCase(), priceGel: numberOrNull(input.priceGel), priceUsd: numberOrNull(input.priceUsd), houseAreaM2: numberOrNull(input.houseAreaM2),
      landAreaM2: numberOrNull(input.landAreaM2), kitchenAreaM2: numberOrNull(input.kitchenAreaM2), rooms: numberOrNull(input.rooms),
      bedrooms: numberOrNull(input.bedrooms), bathrooms: numberOrNull(input.bathrooms), floor: numberOrNull(input.floor), totalFloors: numberOrNull(input.totalFloors),
      balconyLoggiaCount: numberOrNull(input.balconyLoggiaCount), buildingStatus: clean(input.buildingStatus), project: clean(input.project), renovation: clean(input.renovation),
      commercialType: clean(input.commercialType), contactName: clean(input.contactName), contactPhone: clean(input.contactPhone),
      features: input.features && typeof input.features === 'object' ? input.features : {}, images: Array.isArray(input.images) ? input.images : [], raw: input.raw || {}
    };
  }

  function summary(listing) {
    return [
      'ID: ' + (listing.sourceListingId || '-'),
      'სათაური: ' + (listing.title || '-'),
      'ფასი: ' + (listing.priceUsd || '-') + ' USD / ' + (listing.priceGel || '-') + ' GEL',
      'ფართი: ' + (listing.houseAreaM2 || '-') + ' მ²',
      'ოთახები: ' + (listing.rooms || '-') + ', საძინებელი: ' + (listing.bedrooms || '-'),
      'სტატუსი: ' + (listing.buildingStatus || '-'),
      'მისამართი: ' + (listing.address?.raw || listing.addressText || [listing.location, listing.street, listing.houseNumber].filter(Boolean).join(', ')),
      'ფოტოები: ' + (listing.images?.length || 0)
    ].join('\n');
  }

  function ssGallery() {
    return Array.from(document.images).filter(img => {
      const tile = img.parentElement;
      if (!tile) return false;
      const actions = tile.querySelector('.action-list');
      if (actions?.querySelector('.icon-rotate_right') && actions.querySelector('.icon-delete')) return true;
      const controls = tile.textContent || '';
      return controls.includes('rotate_right') && controls.includes('delete');
    });
  }

  function ssHasUnfinishedDraft() {
    return Array.from(document.querySelectorAll('button')).some(b =>
      clean(b.innerText) === 'გააგრძელე განთავსება' && isVisibleForSsClick(b));
  }

  function ssDetailsEmpty(listing) {
    const city = clean(listing.address?.city || listing.location);
    for (const selected of document.querySelectorAll('[class*="singleValue"], .select__single-value')) {
      if (selected.parentElement.querySelector('input')?.id !== 'react-select-2-input' ||
          !city || clean(selected.innerText) !== city) return false;
    }
    return !Array.from(document.querySelectorAll('input[name="house-number"],input[name="totalArea"],input[name="areaOfHouse"],input[name="landArea"],input[name="floor"],input[name="floors"],label.active input[type="number"],textarea'))
      .some(field => clean(field.value));
  }

  function ssGalleryKey() {
    return ssGallery().map(img => img.currentSrc || img.src);
  }

  // SS sometimes resumes a photo-only draft. Restoring must never start a new
  // listing, upload a second batch or silently pair a gallery with another source.
  function offerSsRestore(listing, gallery) {
    if (gallery.length !== Math.min(listing.images?.length || 0, 15) ||
        gallery.some(src => !/^https:\/\/static\.ss\.ge\//i.test(src)) ||
        !ssDetailsEmpty(listing) || !listing.sourceListingId) {
      // Local previews cannot be reused, but a confirmed replacement can
      // still start over. Never silently stop on a late or mismatched gallery.
      if (gallery.length === Math.min(listing.images?.length || 0, 15) &&
          gallery.every(src => /^(data|blob):/i.test(src)) && panel().querySelector('[data-replace-draft]')) return;
      throw new Error('SS-ის ფოტოები ან ველები არ ემთხვევა მონახაზს. ძველი ფოტოები არ გამოყენებულა. შევსებისთვის აირჩიეთ ახალი ფორმა ან ჩანაცვლება.');
    }
    const button = panel().querySelector('#ssla-restore');
    status('SS: შენახულია ' + gallery.length + ' ფოტო. გადაამოწმე, რომ ეს იმავე განცხადების ფოტოებია:\n' +
      clean(listing.title) + '\n' + clean(listing.street) + ' ' + clean(listing.houseNumber) + '\n' +
      (listing.priceUsd ? listing.priceUsd + ' USD' : ''), 'warning');
    button.textContent = 'მონაცემების აღდგენა #' + listing.sourceListingId + ' (ფოტოების გარეშე)';
    button.hidden = false;
    button.onclick = window.__SSLA_LOG_UI.command(() => fillFromDraft({ listing, gallery }));
  }

  async function fillFromDraft(restore, auto) {
    const box = panel();
    if (box.dataset.filling) return;
    box.dataset.filling = '1';
    box.querySelector('#ssla-restore').hidden = true;
    try {
      const listing = await getDraft({box:panel(), status, auto, inspect:ssAutoState});
      if (restore?.gallery && (listing?.source !== restore.listing.source ||
          listing?.sourceListingId !== restore.listing.sourceListingId ||
          listing?.raw?.extractedAt !== restore.listing.raw?.extractedAt)) {
        throw new Error('SS: Draft შეიცვალა. ხელახლა შეამოწმეთ ფოტოები.');
      }
      if (!listing) throw new Error('Draft ვერ მოიძებნა. ჯერ listing გვერდზე დააჭირე განცხადების აღებას.');
      if (!isCreatePage()) throw new Error('ჯერ ხელით გახსენი SS-ის ატვირთვის ფორმა. ავტომატური გადასვლა გამორთულია, რომ help გვერდები/ახალი ფანჯრები აღარ გაიხსნას.');
      status('ვავსებ ფორმას...\n' + summary(listing));
      if (restore?.gallery && ssHasUnfinishedDraft()) {
        if (!clickExactVisibleControl(['გააგრძელე განთავსება'])) throw new Error('SS: ჯერ გახსენი შენახული განცხადება.');
        await wait(900);
      }
      if (!restore?.gallery && ssAutoState() === 'occupied') {
        const state = window.__SSLA_DRAFT.offerReplace(status, listing, ssAutoState, ref => fillFromDraft(null, ref), auto);
        if (ssGallery().length) offerSsRestore(listing, ssGalleryKey());
        return state;
      }
      await ensureCreateForm(listing);
      if (auto && (!await getDraft({auto}) || ssAutoState() !== 'ready')) return status('SS: ფორმა შეიცვალა. შევსება გამოტოვებულია.', 'warning');
      if (restore?.gallery) {
        const current = ssGalleryKey();
        if (!ssDetailsEmpty(listing) || current.length !== restore.gallery.length || current.some((url, i) => url !== restore.gallery[i])) {
          throw new Error('SS: ფორმა შეიცვალა. მონაცემები და ფოტოები უცვლელია.');
        }
      } else if (ssGallery().length) return offerSsRestore(listing, ssGalleryKey());
      const result = await window.__SSLA_REVIEW(review => fillForm(listing, !!restore?.gallery, review));
      return window.__SSLA_LOG_UI.showResult(result, status, panel());
    } catch (error) {
      status('შეცდომა: ' + (error.message || error));
    } finally {
      delete box.dataset.filling;
    }
  }


  async function ensureCreateForm(listing) {
    await wait(500);
    if (!looksLikeRealPlacementPage()) {
      throw new Error('ეს SS-ის ატვირთვის რეალურ ფორმას არ ჰგავს. თუ მთავარ/საძიებო გვერდზე ხარ, ჯერ ყვითელი „+ განცხადება / განათავსე“ ღილაკით გახსენი ატვირთვის გვერდი და მერე დააჭირე ფორმის შევსებას.');
    }
    for (let step = 0; step < 10; step++) {
      if (ssHasUnfinishedDraft()) throw new Error('SS: აირჩიე არსებული განცხადების გაგრძელება ან ახალი განცხადების დამატება.');
      if (detailsReady()) return;
      const text = clean(document.body.innerText || '');

      if (text.includes('აირჩიე კატეგორია') || text.includes('აირჩიეთ უძრავი ქონების ტიპი') || text.includes('აირჩიე უძრავი ქონების ტიპი') || text.includes('აირჩიეთ გარიგების ტიპი') || text.includes('აირჩიე გარიგების ტიპი')) {
        status('ვავსებ პირველ ნაბიჯს...');
        await fillSsFirstWizardPage(listing);
        if (await waitForDetailsOrAdvance(5)) return;
        if (clean(document.body.innerText || '').includes('კატეგორია ტიპი')) {
          status('ვაგრძელებ დეტალურ ფორმაზე...');
          await selectSsCategoryTypeIfVisible(listing);
          if (await waitForDetailsOrAdvance(5)) return;
        }
        break;
      }

      if (text.includes('კატეგორია ტიპი')) {
        status('ვაგრძელებ დეტალურ ფორმაზე...');
        await selectSsCategoryTypeIfVisible(listing);
        if (await waitForDetailsOrAdvance(5)) return;
        continue;
      }

      if (looksLikeSsSearchOrHomePage()) {
        throw new Error('SS ისევ მთავარ/საძიებო გვერდზეა. გახსენი ყვითელი „+ განცხადება / განათავსე“ ღილაკით ის გვერდი, სადაც მარცხნივ ნაბიჯებია და ჩანს ატვირთვის wizard.');
      }
      const clicked = clickWizardNext();
      if (!clicked) scrollTowardDealAndDetails(step);
      await wait(1000);
      if (!looksLikeRealPlacementPage() && !detailsReady()) {
        throw new Error('SS-მა მთავარ გვერდზე გადაგვიყვანა. სავარაუდოდ არასწორ ელემენტზე მოხდა დაჭერა ან ავტორიზაციაა საჭირო. შევაჩერე შევსება, რომ აღარ გააგრძელოს მთავარ გვერდზე.');
      }
    }

    throw new Error('SS: დეტალური ფორმა არ გამოჩნდა. გადაამოწმეთ ქონების და გარიგების ტიპები.');
  }

  async function waitForDetailsOrAdvance(maxClicks = 4) {
    for (let i = 0; i < maxClicks; i++) {
      await wait(i === 0 ? 350 : 550);
      if (detailsReady()) return true;
      clickWizardNext();
    }
    await wait(450);
    return detailsReady();
  }

  function ssMappedStreet(listing) {
    const source = clean(listing.address?.sourceStreet || listing.street);
    const scoped = window.__SSLA_SS_ADDRESS.districtStreet(source, listing.address?.city || listing.location,
      listing.address?.district || listing.district, listing.title);
    if (scoped) {
      if (listing.location && listing.location !== scoped.city) return '';
      if (listing.district && listing.district !== scoped.district) return '';
      return scoped.ssStreet;
    }
    const mapped = clean(listing.address ? listing.address.ssStreet : (listing.ssStreet || listing.street));
    const kind = ssStreetKind(source);
    // Old drafts can contain a high-confidence mapping to a different street type.
    if (kind && mapped && kind !== ssStreetKind(mapped)) {
      const match = resolveStreetAlias(source);
      if (!match || (listing.address?.city && match.city && listing.address.city !== match.city)) return '';
      return clean(match.canonicalName);
    }
    return mapped;
  }

  async function fillForm(listing, keepPhotos = false, review) {
    const filled = [];
    const skipped = [];
    // Overlap downloads only. Recheck the live picker and gallery before dispatch.
    const photos = !keepPhotos && findSsFileInput() && !ssGallery().length ? prepareSsPhotos(listing) : null;
    const isCommercial = /კომერც/.test(clean(listing.propertyType) + ' ' + clean(listing.title));
    const ssStreet = ssMappedStreet(listing);
    const ssHouseNumber = clean(listing.address?.houseNumber || listing.houseNumber);
    const streetParts = splitStreet(ssStreet);
    const city = listing.location || 'თბილისი';
    await selectReact('#react-select-2-input', city, 'ქალაქი', filled, skipped, 0);
    if (!filled.includes('ქალაქი')) {
      skipped.push('ქუჩა: ქალაქი ვერ დადასტურდა');
    } else if (streetParts.street || ssStreet) {
      await selectReact('#react-select-3-input', streetParts.street || ssStreet, 'ქუჩა', filled, skipped, 1);
    } else if (listing.address) {
      skipped.push('ქუჩა: SS შესაბამისობა ვერ მოიძებნა (' + (listing.address.sourceStreet || listing.address.raw || '-') + ')');
    }
    if (filled.includes('ქუჩა')) {
      fillInput('input[name="house-number"]', ssHouseNumber || streetParts.houseNumber, 'სახლის ნომერი', filled, skipped);
    } else if (ssHouseNumber || streetParts.houseNumber) skipped.push('სახლის ნომერი: ქუჩა ვერ დადასტურდა');
    if (!isCommercial) {
      clickOptionInSection('ოთახები', normalizeCount(listing.rooms), 'ოთახები', filled, skipped);
      await waitForOptionInAnySection(['საძინებელი', 'საძინებლები'], normalizeCount(listing.bedrooms), 1600);
      clickOptionInAnySection(['საძინებელი', 'საძინებლები'], normalizeCount(listing.bedrooms), 'საძინებელი', filled, skipped);
    }
    const areaFields = [
      ['input[name="totalArea"], input[name="areaOfHouse"]', listing.houseAreaM2, 'საერთო ფართი'],
      ['input[name="landArea"], input[name="yardArea"], input[name="land-area"], input[name="areaOfYard"]', listing.landAreaM2, 'ეზოს / მიწის ფართი'],
      ['input[name="kitchenArea"]', listing.kitchenAreaM2, 'სამზარეულოს ფართი']
    ];
    if (isCommercial) {
      fillOptionalInput('input[name="floor"]', listing.floor, 'სართული', filled);
      fillOptionalInput('input[name="floors"]', listing.totalFloors, 'სართულიანობა', filled);
    } else {
      fillInput('input[name="floor"]', listing.floor, 'სართული', filled, skipped);
      fillInput('input[name="floors"]', listing.totalFloors, 'სართულიანობა', filled, skipped);
      clickOptionInSection('აივანი / ლოჯია', normalizeCountOrNone(listing.balconyLoggiaCount), 'აივანი / ლოჯია', filled, skipped);
      clickOptionInSection('სველი წერტილი', normalizeBathroom(listing.bathrooms), 'სველი წერტილი', filled, skipped);
    }
    const ssBuildingStatus = mapSsBuildingStatus(listing.buildingStatus, listing);
    if (ssBuildingStatus) clickOptionInSection('სტატუსი', ssBuildingStatus, 'სტატუსი', filled, skipped);
    else skipped.push('სტატუსი: წყაროდან მონაცემი ცარიელია');
    const ssProject = mapSsProject(listing.project);
    if (!isCommercial && ssProject) clickOptionInSection('პროექტი', ssProject, 'პროექტი', filled, skipped);
    else if (!isCommercial && listing.project) skipped.push('პროექტი: SS-ის ზუსტი შესაბამისობა ვერ მოიძებნა (' + listing.project + ')');
    if (isCommercial) clickOptionInAnySection(['კომერციული ფართის ტიპი', 'კომერციული ტიპი', 'ფართის ტიპი'], mapCommercialType(listing.commercialType || listing.title), 'კომერციული ფართის ტიპი', filled, skipped);
    clickFirstOptionInSection('მდგომარეობა', mapSsRenovationOptions(listing.renovation), 'მდგომარეობა', filled, skipped);
    await clickFeatures(listing, filled, skipped);
    fillByPlaceholder('ჩაწერე აქ...', listing.description, 'აღწერა', filled, skipped);
    // SS keeps the authenticated account's contact details; source contact data must not overwrite them.
    filled.push('კონტაქტი: ანგარიშის არსებული მონაცემები შენარჩუნდა');
    // SS can round the total from its unit price when the area changes.
    for (const [selector, value, label] of areaFields) {
      await fillSsAreaInput(selector, value, label, filled, skipped, review);
    }
    await fillSsPrice(listing, filled, skipped);
    if (keepPhotos) filled.push('ფოტოები: შენარჩუნდა ' + ssGallery().length);
    else await setImages(listing, filled, skipped, photos);
    await review.verify({filled, skipped}, [
      {label:'სართული', expected:listing.floor, numeric:true, find:() => document.querySelector('input[name="floor"]'), repair:writePlainInput},
      {label:'სართულიანობა', expected:listing.totalFloors, numeric:true, find:() => document.querySelector('input[name="floors"]'), repair:writePlainInput},
      {label:'აღწერა', expected:listing.description, find:() => document.querySelector('textarea[placeholder="ჩაწერე აქ..."],input[placeholder="ჩაწერე აქ..."]'), repair:writePlainInput}
    ]);
    const cityOk = ssCityConfirmed(city);
    const streetOk = cityOk && ssStreetConfirmed(streetParts.street || ssStreet);
    const numberOk = streetOk && clean(document.querySelector('input[name="house-number"]')?.value) === clean(ssHouseNumber || streetParts.houseNumber);
    for (const [label, valid] of [['ქალაქი', cityOk], ['ქუჩა', streetOk], ['სახლის ნომერი', numberOk]]) {
      const index = filled.indexOf(label);
      if (index >= 0 && !valid) {
        filled.splice(index, 1);
        skipped.push('შეცდომა: SS: ' + label + ' საბოლოოდ ვერ დადასტურდა');
      }
    }
    if (filled.includes('ფასი') && (!ssTotalSelected() || Number(findActiveSsPriceInput('USD')?.value) !== Number(listing.priceUsd))) {
      filled.splice(filled.indexOf('ფასი'), 1);
      skipped.push('შეცდომა: SS-ის ფორმამ USD ფასი ვერ შეინარჩუნა');
    }
    if (Array.from(document.querySelectorAll('header button')).some(b => clean(b.innerText).endsWith('შესვლა'))) {
      skipped.push('SS: შესვლის გარეშე მონახაზში შეიძლება მხოლოდ ფოტოები დარჩეს. შესამოწმებელია.');
    }
    for (const [selector, value, label] of areaFields) {
      const index = filled.indexOf(label);
      if (index >= 0 && !ssAreaIsAccepted(document.querySelector(selector), ssAreaValue(value))) {
        filled.splice(index, 1);
        skipped.push(label + ': SS-ის ფორმამ ' + value + ' მ² საბოლოოდ ვერ დაადასტურა; შესამოწმებელია');
      }
    }
    return { filled, skipped };
  }

  function prepareSsPhotos(listing) {
    const sourceUrls = Array.isArray(listing.images) ? listing.images : [];
    const urls = sourceUrls.slice(0, 15);
    return {sourceUrls, urls, pending:window.__SSLA_PHOTOS.prepareFiles(listing, urls)};
  }

  async function setImages(listing, filled, skipped, prepared) {
    window.__SSLA_DRAFT.phase?.('photos');
    if (ssGallery().length) return skipped.push('ფოტოები: გალერეა ცარიელი არ არის; ატვირთვა გამოტოვებულია');
    if (!listing.images?.length) return skipped.push('ფოტოები: არ არის');
    const input = await waitForSsFileInput();
    if (!input) return skipped.push('ფოტოები: input ვერ მოიძებნა');
    try {
      const dt = new DataTransfer();
      const {sourceUrls, urls, pending} = prepared || prepareSsPhotos(listing);
      const {files, error} = await pending;
      if (error) return skipped.push(error);
      for (const file of files) dt.items.add(file);
      await window.__SSLA_DRAFT.assertCurrent(listing);
      if (!input.isConnected || input.disabled || input.files?.length || ssGallery().length) return skipped.push('ფოტოები: ფორმა შეიცვალა; ატვირთვა გამოტოვებულია');
      input.files = dt.files;
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
      let count = 0;
      const deadline = performance.now() + 12000;
      while (true) {
        const photos = ssGallery();
        count = new Set(photos.filter(img => img.complete && img.naturalWidth > 0).map(img => img.currentSrc || img.src)).size;
        // SS can remount the file input before rendering its gallery.
        if (photos.length > dt.files.length || count === dt.files.length || performance.now() >= deadline) break;
        await window.__SSLA_PHOTOS.waitForImage(document,250);
      }
      const gallery = ssGallery();
      if (count > 0 && count === dt.files.length && gallery.length === count) {
        if (gallery.some(img => /^(data|blob):/i.test(img.currentSrc || img.src))) {
          skipped.push('ფოტოები: ფორმაში ჩანს ' + count + '/' + dt.files.length + '; სერვერზე შენახვა შესამოწმებელია');
        } else filled.push('ფოტოები (' + count + ')');
      }
      else skipped.push('ფოტოები: SS-ის გალერეაში ვერ დადასტურდა (' + count + '/' + dt.files.length + ')');
      if (sourceUrls.length > urls.length) skipped.push('ფოტოები: SS-ის 15-სურათიანი ლიმიტის გამო გამოტოვებულია ' + (sourceUrls.length - urls.length) + ' ფოტო');
    } catch (error) {
      skipped.push('ფოტოები: ' + (error.message || error));
    }
  }

  function findSsFileInput() {
    return document.querySelector('input[type="file"]') || Array.from(document.querySelectorAll('input')).find((el) => String(el.type).toLowerCase() === 'file') || null;
  }

  async function waitForSsFileInput() {
    for (let attempt = 0; attempt < 12; attempt++) {
      const input = findSsFileInput();
      if (input) return input;
      const media = Array.from(document.querySelectorAll('label, h2, h3, p, div'))
        .find((el) => isVisible(el) && /ფოტო|სურათ|ატვირთ/i.test(clean(el.innerText || el.textContent)));
      media?.scrollIntoView?.({ block: 'center', behavior: 'instant' });
      await wait(350);
    }
    return null;
  }

  async function waitForSsCity(input, city) {
    // Only fast-track a unique exact city in this input's own open list.
    // Street results may arrive in waves and are deliberately not expedited.
    return window.__SSLA_WAIT_STABLE(() => {
      const list = document.getElementById(input.getAttribute('aria-controls') || input.id.replace(/-input$/, '-listbox'));
      if (!list || input.getAttribute('aria-expanded') === 'false' || input.value !== city) return null;
      const matches = Array.from(list.querySelectorAll('[role="option"], [id*="-option-"]'))
        .filter(el => clean(el.innerText) === city && el.getAttribute('aria-disabled') !== 'true' && isVisibleForSsClick(el));
      return matches.length === 1 ? matches[0] : null;
    }, 1500, 200);
  }

  async function selectReact(selector, value, label, filled, skipped, fallbackIndex = 0) {
    if (!value) return;
    const input = findSsReactInput(selector, fallbackIndex);
    if (!input) return skipped.push(label + ': ველი ვერ მოიძებნა');
    const attempts = ssAutocompleteAttempts(String(value), label);
    input.scrollIntoView({ block: 'center', inline: 'center' });
    for (const attempt of attempts) {
      await wait(180);
      input.focus();
      mouseClick(input);
      await wait(120);
      setNativeValue(input, '');
      input.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'deleteContentBackward' }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
      await wait(160);
      setNativeValue(input, attempt);
      input.dispatchEvent(new InputEvent('input', { bubbles: true, data: attempt, inputType: 'insertText' }));
      const city = label === 'ქალაქი' ? await waitForSsCity(input, attempt) : null;
      if (label !== 'ქალაქი') await wait(1200);
      const option = label === 'ქალაქი' ? city : findAutocompleteOption(attempt, label, value);
      if (option) {
        mouseClick(option);
        const selected = () => label === 'ქალაქი' ? ssCityConfirmed(value) : ssStreetConfirmed(value);
        await window.__SSLA_WAIT_STABLE(selected, 400);
        input.dispatchEvent(new Event('blur', { bubbles: true }));
        if (await window.__SSLA_WAIT_STABLE(selected, 1050, 250)) {
          filled.push(label);
          return;
        }
      }
    }
    input.dispatchEvent(new Event('blur', { bubbles: true }));
    skipped.push(label + ': ვარიანტი ვერ მოიძებნა/ვერ დადასტურდა (' + attempts[0] + ')');
    await wait(650);
  }

  function ssCityConfirmed(expected) {
    const input = findSsReactInput('#react-select-2-input', 0);
    const selected = input?.parentElement?.parentElement?.querySelector('.select__single-value, [class*="singleValue"]');
    return !!selected && input.getAttribute('aria-expanded') !== 'true' &&
      clean(selected.innerText) === clean(expected);
  }

  function ssStreetConfirmed(expected) {
    const hidden = document.querySelector('input[name="choose-street"]');
    const input = findSsReactInput('#react-select-3-input', 1);
    const selection = input?.parentElement?.parentElement?.querySelector('.select__single-value, [class*="singleValue"]');
    const actual = clean(selection?.querySelector('.street-name')?.textContent || selection?.innerText?.split('\n')[0]);
    return !!clean(hidden?.value) && !!actual && streetOptionMatchesExpected(actual, expected);
  }

  function ssAutocompleteAttempts(value, label) {
    const raw = label === 'ქუჩა' ? normalizeStreetName(value) : clean(value);
    // Search the shared name but still verify the entire selected label.
    if (label === 'ქუჩა' && /\s+ქ\. \([ა-ჰ ]+\)$/u.test(raw)) {
      return [raw.replace(/\s+ქ\. \([ა-ჰ ]+\)$/u, ''), raw];
    }
    const out = label === 'ქუჩა' ? addressStreetVariants(value) : [raw];
    if (label === 'ქუჩა') {
      const lane = raw.match(/^(.+?)\s+[IVXL]+\s+(?:ჩიხი|შესახვევი)$/u);
      if (lane) out.unshift(lane[1]);
      const kind = ssStreetKind(raw);
      const base = raw
        .replace(/^(?:ოთარ|შოთა|ილია|აკაკი|გიორგი|დავით|ნიკო|პეტრე|სანდრო|ზურაბ|მიხეილ|ალექსანდრე)\s+([ა-ჰ]+შვილის(?:\s+(?:ქ\.?|ქუჩა))?)/u, '$1')
        .replace(/\bქუჩა\b/g, '')
        .replace(/\bქ\.?\b/g, '')
        .replace(/[,.]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      if (base && !out.includes(base)) out.push(base);
      if ((!kind || kind === 'street') && base && !out.includes(base + ' ქ.')) out.push(base + ' ქ.');
      if ((!kind || kind === 'street') && base && !out.includes(base + ' ქუჩა')) out.push(base + ' ქუჩა');
    }
    return out.filter(Boolean);
  }

  function addressDb() {
    return window.__SSLA_ADDRESS_DB || {};
  }

  function ssStreetKind(value) {
    const text = clean(value).toLowerCase();
    if (/(?:^|\s)(?:მოედანი|მოედ\.?|square|sq\.?|площадь)(?=\s|$)/iu.test(text)) return 'square';
    if (/(?:^|\s)(?:გამზ\.?|გამზირი|avenue|ave\.?)(?=\s|$)/iu.test(text)) return 'avenue';
    if (/(?:^|\s)(?:გზატკეცილი|highway)(?=\s|$)/iu.test(text)) return 'highway';
    if (/(?:^|\s)(?:შესახვევი?|ჩიხი?|lane)(?=\s|$)/iu.test(text)) return 'lane';
    if (/(?:^|\s)(?:ქ\.?|ქუჩა|street|st\.?)(?=\s|$)/iu.test(text)) return 'street';
    return '';
  }

  function addressStreetVariants(value) {
    const raw = normalizeStreetName(value);
    const matched = resolveStreetAlias(raw);
    const base = matched?.canonicalName || raw;
    const variants = [base, raw];
    for (const alias of matched?.aliases || []) variants.push(alias.value);
    for (const alias of englishStreetToGeorgianVariants(value)) variants.push(alias);
    for (const alias of englishStreetToGeorgianVariants(raw)) variants.push(alias);
    const kind = ssStreetKind(base);
    variants.push(dropStreetFirstName(base));
    if (!kind) variants.push(dropStreetSuffix(dropStreetFirstName(base)));
    if (kind === 'street') variants.push(base.replace(/\s+ქ\.?$/u, ' ქუჩა'));
    if (kind === 'street') variants.push(base.replace(/\s+ქუჩა$/u, ' ქ.'));
    variants.push(base.replace(/[.,]+$/g, ''));
    return Array.from(new Set(variants.map(clean).filter(Boolean)));
  }

  function resolveStreetAlias(value) {
    const needles = streetAliasNeedles(value);
    const db = addressDb();
    const sourceKind = ssStreetKind(value);
    const sourcePerson = streetPersonTokens(value);
    const records = [...(Array.isArray(db.knownAliases) ? db.knownAliases : []), ...(Array.isArray(db.canonicalNames) ? db.canonicalNames : [])];
    const matches = records.filter((item) => {
      const nameMatches = needles.includes(addressKey(item.canonicalName))
        || (item.aliases || []).some((alias) => streetAliasNeedles(alias.value).some((key) => needles.includes(key)));
      const conflictingPerson = (item.aliases || []).some((alias) => streetPersonConflicts(sourcePerson, streetPersonTokens(alias.value)));
      return nameMatches && !conflictingPerson && (!sourceKind || ssStreetKind(item.canonicalName) === sourceKind);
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

  function dropStreetSuffix(value) {
    return clean(value).replace(/\s+(?:ქ\.?|ქუჩა|გამზ\.?|გამზირი|გზატკეცილი)$/u, '');
  }

  function findSsReactInput(selector, fallbackIndex) {
    const exact = document.querySelector(selector);
    if (exact && exact.offsetParent && !exact.disabled) return exact;
    const candidates = Array.from(document.querySelectorAll('input[id^="react-select-"], input[role="combobox"], input[aria-autocomplete]'))
      .filter((el) => el.offsetParent && !el.disabled && !isAssistantElement(el))
      .filter((el) => {
        const type = String(el.type || '').toLowerCase();
        return !type || type === 'text' || type === 'search';
      })
      .sort((a, b) => {
        const ar = a.getBoundingClientRect();
        const br = b.getBoundingClientRect();
        return ar.top - br.top || ar.left - br.left;
      });
    return candidates[fallbackIndex] || candidates[0] || null;
  }

  function writePlainInput(input, value) {
    setNativeValue(input, String(value));
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }

  function fillInput(selector, value, label, filled, skipped) {
    if (value === undefined || value === null || value === '') return;
    const input = document.querySelector(selector);
    if (!input) return skipped.push(label + ': ველი ვერ მოიძებნა');
    writePlainInput(input, value);
    filled.push(label);
  }

  function ssAreaValue(value) {
    const text = clean(value).replace(',', '.');
    const number = Number(text);
    return /^\d+(?:\.\d+)?$/.test(text) && Number.isFinite(number) && number > 0 ? text : '';
  }

  function ssAreaIsAccepted(input, exactValue) {
    return !!(input && !input.disabled && exactValue &&
      Number(ssAreaValue(input.value)) === Number(exactValue) && input.checkValidity() &&
      !input.closest('.field-error, [aria-invalid="true"]'));
  }

  async function writeSsAreaInput(selector, input, value) {
    // SS starts its debounced change handler on digits. Enter the decimal suffix in
    // the same turn so the handler reads the exact final value, just as when typing.
    const dot = value.indexOf('.');
    const parts = dot < 0 ? [value] : [value.slice(0, dot), value.slice(dot)];
    input.focus({ preventScroll: true });
    let edited = false;
    if (value && document.activeElement === input && input.type === 'text') {
      input.select();
      edited = parts.every(part => window.__SSLA_INSERT_TEXT(input, part));
    }
    if (!edited) {
      let typed = '';
      for (const part of parts) {
        typed += part;
        setNativeValue(input, typed);
        input.dispatchEvent(new Event('input', { bubbles: true }));
      }
      input.dispatchEvent(new Event('change', { bubbles: true }));
    }
    await wait(0);
    const current = document.querySelector(selector);
    if (document.activeElement === input) input.blur();
    else if (current && current !== input && document.activeElement === current) current.blur();
    await wait(100);
    return document.querySelector(selector);
  }

  async function fillSsAreaInput(selector, value, label, filled, skipped, review) {
    if (value === undefined || value === null || value === '') return;
    const exactValue = ssAreaValue(value);
    let input = document.querySelector(selector);
    if (!input || input.disabled) return skipped.push(label + ': ველი ვერ მოიძებნა ან გამორთულია');
    if (exactValue) {
      for (let attempt = 0; attempt < 2 && input && !input.disabled; attempt++) {
        if (attempt && !review.canRecover()) break;
        input = await writeSsAreaInput(selector, input, exactValue);
        for (let check = 0; check < 8 && input?.closest('.field-error, [aria-invalid="true"]'); check++) {
          await wait(90);
          input = document.querySelector(selector);
        }
        if (ssAreaIsAccepted(input, exactValue)) {
          filled.push(label);
          return;
        }
      }
      if (input && Number(ssAreaValue(input.value)) === Number(exactValue)) {
        skipped.push(label + ': SS-ის ფორმამ ' + value + ' მ² ვერ დაადასტურა; შესამოწმებელია');
        return;
      }
    }
    skipped.push('შეცდომა: ' + label + ': SS-ის ფორმამ ' + value + ' მ² ვერ დაადასტურა; შეამოწმეთ ველი');
  }

  function fillOptionalInput(selector, value, label, filled) {
    if (value === undefined || value === null || value === '') return false;
    const input = document.querySelector(selector);
    if (!input || input.disabled) return false;
    writePlainInput(input, value);
    filled.push(label);
    return true;
  }

  function fillByPlaceholder(placeholder, value, label, filled, skipped) {
    if (value === undefined || value === null || value === '') return;
    const input = Array.from(document.querySelectorAll('input, textarea')).find((el) => el.placeholder === placeholder);
    if (!input) return skipped.push(label + ': ველი ვერ მოიძებნა');
    input.scrollIntoView({ block: 'center' });
    writePlainInput(input, value);
    filled.push(label);
  }

  function ssPriceModes() {
    return Array.from(document.querySelectorAll('#create-app-price .radio-button, #create-app-price [role="radio"]'))
      .filter(isVisibleForSsClick);
  }

  function ssTotalSelected() {
    const modes = ssPriceModes();
    if (!modes.length) return true;
    // SS draws a selected radio with an inner dot, but older forms use ARIA.
    const selected = modes.filter(el => el.getAttribute('aria-checked') === 'true' ||
      el.querySelector('input:checked') || el.querySelectorAll('svg circle').length === 2);
    return selected.length === 1 && clean(selected[0].innerText) === 'სრული ფასი';
  }

  async function ensureSsTotal() {
    const modes = ssPriceModes();
    if (!modes.length) return true;
    const total = modes.filter(el => clean(el.innerText) === 'სრული ფასი');
    if (total.length !== 1) return false;
    if (!ssTotalSelected()) total[0].click();
    for (let i = 0; i < 15; i++) {
      if (ssTotalSelected() && document.querySelector('#create-app-price input[type="number"]')) return true;
      await wait(100);
    }
    return false;
  }

  function clickSsCurrency(currency) {
    const symbol = currency === 'USD' ? '$' : currency === 'GEL' ? '₾' : '';
    if (!symbol) return false;
    const root = document.querySelector('#create-app-price') || document;
    const candidates = Array.from(root.querySelectorAll('button, label, [role="button"], div, span'))
      .filter((el) => el.offsetParent && !el.closest('#ss-listing-assistant'))
      .filter((el) => clean(el.innerText || el.textContent) === symbol)
      .map((el) => el.closest('button, label, [role="button"]') || el);
    const target = Array.from(new Set(candidates)).sort((a, b) => area(a) - area(b))[0];
    if (!target || target.hasAttribute('disabled')) return false;
    target.scrollIntoView({ block: 'center', inline: 'center' });
    mouseClick(target);
    return true;
  }

  function isSsPriceInputForCurrency(input, currency) {
    const symbol = currency === 'USD' ? '$' : currency === 'GEL' ? '₾' : '';
    if (!symbol) return false;
    // The parent row contains BOTH currencies. Only the active label owns the input.
    const label = input.closest('label[role="button"]');
    if (label) return label.classList.contains('active') &&
      Array.from(label.children).some(child => clean(child.textContent) === symbol);
    const directLabel = clean(input.getAttribute('aria-label') || input.getAttribute('title'));
    if (directLabel.includes(symbol)) return true;
    let node = input.parentElement;
    for (let depth = 0; node && depth < 5; depth++, node = node.parentElement) {
      const text = clean(node.innerText || node.textContent);
      if (text.includes(symbol) && text.includes('გამოჩნდეს საიტზე')) return !text.includes(symbol === '$' ? '₾' : '$');
    }
    return false;
  }

  function findActiveSsPriceInput(currency) {
    const root = document.querySelector('#create-app-price') || document;
    return Array.from(root.querySelectorAll('input[type="number"]'))
      .filter((input) => input.offsetParent && !input.disabled && !input.closest('#ss-listing-assistant'))
      .find((input) => isSsPriceInputForCurrency(input, currency)) || null;
  }

  function fillSsNumberInput(input, value) {
    setNativeValue(input, String(value));
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
    input.dispatchEvent(new Event('blur', { bubbles: true }));
  }

  async function fillSsPrice(listing, filled, skipped) {
    const currency = 'USD';
    const value = Number(listing.priceUsd);
    if (!Number.isFinite(value) || value <= 0) {
      skipped.push('ფასი: წყაროს USD თანხა ვერ დადასტურდა; გამოტოვა');
      return;
    }
    if (!await ensureSsTotal()) {
      skipped.push('შეცდომა: SS-ის სრული ფასის რეჟიმი ვერ დადასტურდა');
      return;
    }
    if (!findActiveSsPriceInput(currency) && !clickSsCurrency(currency)) {
      skipped.push('ვალუტა: ' + currency + ' არჩევა ვერ მოხერხდა');
      return;
    }
    const input = await window.__SSLA_WAIT_STABLE(() => ssTotalSelected() && findActiveSsPriceInput(currency), 1500);
    if (!input) {
      skipped.push('ფასი: აქტიური ' + currency + ' ველი ვერ დადასტურდა');
      return;
    }
    fillSsNumberInput(input, value);
    // The input accepts a write immediately, even before SS recalculates.
    const accepted = await window.__SSLA_WAIT_STABLE(() => {
      const current = findActiveSsPriceInput(currency);
      return current && ssTotalSelected() && Number(current.value) === value && current.checkValidity() && current;
    }, 1500, 1000);
    if (!accepted) {
      skipped.push('შეცდომა: ფასი: USD თანხა ვერ დადასტურდა; გადაამოწმეთ ფასი და ვალუტა');
      return;
    }
    filled.push('ვალუტა: USD', 'ფასი');
  }

  function setNativeValue(el, value) {
    const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
    setter ? setter.call(el, value) : (el.value = value);
  }

  function clickExact(text) {
    if (!text) return false;
    const target = Array.from(document.querySelectorAll('button, div, span, label'))
      .filter((el) => el.offsetParent && clean(el.innerText || el.textContent) === String(text))
      .sort((a, b) => area(a) - area(b))[0];
    if (!target) return false;
    target.scrollIntoView({ block: 'center', inline: 'center' });
    mouseClick(target);
    return true;
  }

  function looksLikeRealPlacementPage() {
    if (detailsReady()) return true;
    if (looksLikeSsSearchOrHomePage()) return false;
    return looksLikePlacementFlow();
  }

  function looksLikeSsSearchOrHomePage() {
    const text = clean(document.body.innerText || '');
    const href = location.href;
    const hasSearchShell = text.includes('იპოვე') && text.includes('ფასი') && text.includes('ფართი');
    const hasListingGrid = /\(\d+\)/.test(text) && (text.includes('იყიდება 1 ოთახიანი ბინა') || text.includes('ქირავდება 1 ოთახიანი ბინა'));
    const plainCategoryUrl = /\/ka\/udzravi-qoneba\/?(?:[?#].*)?$/.test(href) || /\/ka\/?(?:[?#].*)?$/.test(href);
    return !text.includes('კატეგორია ტიპი') && (plainCategoryUrl || hasSearchShell || hasListingGrid);
  }

  function looksLikePlacementFlow() {
    const text = clean(document.body.innerText || '');
    const hasCreateHeading = text.includes('აირჩიე კატეგორია') ||
      text.includes('აირჩიეთ უძრავი ქონების ტიპი') ||
      text.includes('აირჩიე უძრავი ქონების ტიპი') ||
      text.includes('აირჩიეთ გარიგების ტიპი') ||
      text.includes('აირჩიე გარიგების ტიპი') ||
      text.includes('კატეგორია ტიპი') ||
      text.includes('კატეგორია ტიპი') ||
      text.includes('დეტალური ინფორმაცია') ||
      text.includes('სურათები');
    const hasCreateControls = Boolean(
      document.querySelector('input[type="file"]') ||
      document.querySelector('#react-select-2-input') ||
      document.querySelector('input[id^="react-select-"], input[role="combobox"]') ||
      document.querySelector('input[name="totalArea"]') ||
      document.querySelector('textarea[placeholder]')
    );
    const hasCreateUrlHint = /create|statement|add|place|publish|ganacxadeba|gancxadeba|new/i.test(location.href);
    return hasCreateControls || (hasCreateHeading && hasCreateUrlHint);
  }

  async function openPlacementPage() {
    status('ავტომატური გადასვლა გამორთულია. ატვირთვის ფორმა ხელით გახსენი.');
    return false;
  }

  function detailsReady() {
    return Boolean(
      document.querySelector('input[type="file"]') ||
      document.querySelector('#react-select-2-input') ||
      document.querySelector('input[name="totalArea"]') ||
      document.querySelector('input[name="floor"]') ||
      document.querySelector('input[name="floors"]') ||
      document.querySelector('textarea[placeholder]')
    );
  }

  function assertStillPlacementFlow() {
    if (looksLikeRealPlacementPage() || detailsReady()) return;
    throw new Error('SS-მა მთავარ გვერდზე გადაგვიყვანა. სავარაუდოდ არასწორ ელემენტზე მოხდა დაჭერა ან ავტორიზაციაა საჭირო. შევაჩერე შევსება, რომ აღარ გააგრძელოს მთავარ გვერდზე.');
  }

  function clickWizardCard(text) {
    if (!text) return false;
    const target = findWizardCard(text);
    if (!target) return false;
    target.scrollIntoView({ block: 'center', inline: 'center' });
    mouseClick(target);
    return true;
  }

  function ssWizardCardLabel(el) {
    const copy = el.cloneNode(true);
    copy.querySelectorAll('[aria-hidden="true"], svg, .material-icons, .material-symbols-outlined').forEach(icon => icon.remove());
    return clean(copy.textContent);
  }

  function findWizardCard(text) {
    const value = String(text);
    const bases = Array.from(document.querySelectorAll('button, [role="button"], label, span, p, div'))
      .filter((el) => {
        if (!isVisibleForSsClick(el) || isAssistantElement(el) || isHeaderElement(el) || el.closest('a[href]')) return false;
        const r = el.getBoundingClientRect();
        if (r.top < 70 || r.left < 20) return false;
        return ssWizardCardLabel(el) === value;
      });

    const cards = [];
    for (const base of bases) {
      let el = base;
      for (let depth = 0; el && depth < 5; depth++, el = el.parentElement) {
        if (isAssistantElement(el) || isHeaderElement(el)) continue;
        const r = el.getBoundingClientRect();
        const a = r.width * r.height;
        const label = ssWizardCardLabel(el);
        const cardLike = r.top >= 70 && r.left >= 20 && r.width >= 120 && r.width <= 380 && r.height >= 50 && r.height <= 220 && a >= 5000 && a <= 80000;
        if (cardLike && label.includes(value)) cards.push(el);
      }
    }

    return uniqueElements(cards).sort((a, b) => {
      const ar = a.getBoundingClientRect();
      const br = b.getBoundingClientRect();
      return Math.abs(area(a) - 18000) - Math.abs(area(b) - 18000) || ar.top - br.top;
    })[0] || null;
  }

  function isAssistantElement(el) {
    return Boolean(el.closest?.('#ss-listing-assistant'));
  }

  function isHeaderElement(el) {
    return Boolean(el.closest?.('header, nav')) || el.getBoundingClientRect().top < 80;
  }

  function isVisibleForSsClick(el) {
    const r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return false;
    const style = getComputedStyle(el);
    return style.display !== 'none' && style.visibility !== 'hidden' && style.opacity !== '0';
  }

  function uniqueElements(items) {
    return Array.from(new Set(items));
  }

  function clickCardText(text) {
    if (!text) return false;
    const value = String(text);
    const selectors = 'button, [role="button"], label, div';
    const target = Array.from(document.querySelectorAll(selectors))
      .filter((el) => {
        if (!isVisibleForSsClick(el)) return false;
        const label = clean(el.innerText || el.textContent);
        if (label !== value) return false;
        const r = el.getBoundingClientRect();
        return r.width > 40 && r.height > 25;
      })
      .sort((a, b) => area(a) - area(b))[0];
    if (!target) return false;
    target.scrollIntoView({ block: 'center', inline: 'center' });
    mouseClick(target);
    return true;
  }

  // The current SS wizard keeps all three groups in one container. Select
  // within the heading's own row, even in a scrolled or background tab.
  function ssChoice(heading, value) {
    const root = document.getElementById('create-app-type');
    const title = [...(root?.children || [])].find(el =>
      clean(el.textContent).replace(/^აირჩიეთ? /,'') === heading && isVisibleForSsClick(el));
    const row = title?.nextElementSibling;
    const options = [...(row?.children || [])].filter(el => isVisibleForSsClick(el) &&
      !el.matches('a, [type="submit"]') && !el.querySelector('a, input, button[type="submit"]'));
    const matches = options.filter(el => ssWizardCardLabel(el) === value);
    if (matches.length !== 1) return null;
    const card = matches[0];
    const flag = card.getAttribute('aria-pressed') ?? card.getAttribute('aria-checked');
    // SS uses a distinct class for its selected tile; no hardcoded CSS hashes.
    const selected = flag != null ? flag === 'true' : options.length >= 3 &&
      options.every(el => el === card || el.className !== card.className) &&
      new Set(options.filter(el => el !== card).map(el => el.className)).size === 1;
    return {card, selected};
  }

  async function selectSsChoice(heading, value) {
    const read = () => ssChoice(heading, value);
    const choice = await window.__SSLA_WAIT_STABLE(() => read()?.card, 4500, 150);
    if (!choice) throw new Error('SS: ვერ მოიძებნა ' + heading + ': ' + value);
    const confirmed = () => detailsReady() || read()?.selected;
    if (!confirmed()) mouseClick(choice);
    if (await window.__SSLA_WAIT_STABLE(confirmed, 1800, 160)) return;
    const retry = read();
    if (retry && !retry.selected && !ssHasUnfinishedDraft()) await clickSsWizardCard(value,retry.card);
    if (!await window.__SSLA_WAIT_STABLE(confirmed, 3000, 160)) {
      throw new Error('SS: ვერ დადასტურდა ' + heading + ': ' + value);
    }
  }

  async function fillSsFirstWizardPage(listing) {
    const propertyType = mapSsFirstStepPropertyType(listing.propertyType || 'ბინა');
    if (document.querySelector('#create-app-type .icon-domain, #create-app-type .icon-home_work')) {
      if (!ssChoice('უძრავი ქონების ტიპი',propertyType) && ssChoice('კატეგორია','უძრავი ქონება')) {
        await selectSsChoice('კატეგორია','უძრავი ქონება');
      }
      await selectSsChoice('უძრავი ქონების ტიპი',propertyType);
      if (!detailsReady()) await selectSsChoice('გარიგების ტიპი',listing.dealType || 'იყიდება');
      if (!detailsReady() && !ssHasUnfinishedDraft()) clickWizardNext();
      return;
    }
    const text = clean(document.body.innerText || '');
    if (text.includes('აირჩიე კატეგორია')) {
      await clickSsWizardCard('უძრავი ქონება') || clickSectionCard('აირჩიე კატეგორია', 'უძრავი ქონება');
      await wait(400);
    }
    if (clean(document.body.innerText || '').includes('აირჩიეთ უძრავი ქონების ტიპი') || clean(document.body.innerText || '').includes('აირჩიე უძრავი ქონების ტიპი')) {
      await clickSsWizardCard(propertyType) || clickSectionCard('აირჩიეთ უძრავი ქონების ტიპი', propertyType) || clickSectionCard('აირჩიე უძრავი ქონების ტიპი', propertyType);
      await wait(500);
    }
    if (clean(document.body.innerText || '').includes('აირჩიეთ გარიგების ტიპი') || clean(document.body.innerText || '').includes('აირჩიე გარიგების ტიპი')) {
      await clickSsWizardCard(listing.dealType || 'იყიდება') || clickSectionCard('აირჩიეთ გარიგების ტიპი', listing.dealType || 'იყიდება') || clickSectionCard('აირჩიე გარიგების ტიპი', listing.dealType || 'იყიდება');
      await wait(500);
    }
    const next = clickWizardNext();
    if (next) await wait(700);
  }

  function clickSectionCard(sectionTitle, cardText) {
    const section = findSectionByHeading(sectionTitle);
    if (!section) return false;
    const value = clean(cardText);
    const target = Array.from(section.querySelectorAll('button, [role="button"], label, div, span, p'))
      .filter((el) => {
        if (!isVisibleForSsClick(el) || isAssistantElement(el) || isHeaderElement(el) || el.closest('a[href]')) return false;
        const label = clean(el.innerText || el.textContent);
        if (label !== value) return false;
        const r = el.getBoundingClientRect();
        const a = r.width * r.height;
        return r.top >= 70 && r.left > 20 && r.width > 40 && r.height > 16 && a < 150000;
      })
      .sort((a, b) => area(a) - area(b))[0];
    if (!target) return false;
    target.scrollIntoView({ block: 'center', inline: 'center' });
    mouseClick(target);
    return true;
  }

  async function clickSsWizardCard(value, scopedCard) {
    const card = scopedCard || findWizardCard(value);
    if (!card) {
      window.__SSLA_WIZARD_CLICK_ERROR = 'Card not found: ' + value;
      return false;
    }
    card.scrollIntoView({ block: 'center', inline: 'center' });
    await wait(120);
    const panel = document.getElementById('ss-listing-assistant');
    const previousVisibility = panel?.style.visibility;
    try {
      if (panel) panel.style.visibility = 'hidden';
      const rect = card.getBoundingClientRect();
      let point = null;
      for (const fy of [0.5, 0.25, 0.75]) {
        for (const fx of [0.5, 0.15, 0.85]) {
          const x = Math.round(rect.left + rect.width * fx);
          const y = Math.round(rect.top + rect.height * fy);
          if (card.contains(document.elementFromPoint(x, y))) {
            point = { x, y };
            break;
          }
        }
        if (point) break;
      }
      if (!point) {
        window.__SSLA_WIZARD_CLICK_ERROR = 'Card occluded: ' + value;
        return false;
      }
      const result = await chrome.runtime.sendMessage({ type: 'SS_WIZARD_CLICK', ...point });
      if (!result?.ok) window.__SSLA_WIZARD_CLICK_ERROR = value + ': ' + (result?.error || 'unknown click failure');
      return !!result?.ok;
    } catch (error) {
      window.__SSLA_WIZARD_CLICK_ERROR = value + ': ' + (error?.message || String(error));
      return false;
    } finally {
      if (panel) panel.style.visibility = previousVisibility;
    }
  }

  function findSectionByHeading(sectionTitle) {
    const heading = Array.from(document.querySelectorAll('h1,h2,h3,p,span,div'))
      .filter((el) => isVisibleForSsClick(el) && clean(el.innerText || el.textContent) === sectionTitle)
      .sort((a, b) => area(a) - area(b))[0];
    if (!heading) return null;
    let node = heading;
    let best = null;
    for (let i = 0; node && i < 7; i++, node = node.parentElement) {
      if (!isVisibleForSsClick(node) || isAssistantElement(node)) continue;
      const text = clean(node.innerText || node.textContent);
      const r = node.getBoundingClientRect();
      if (text.includes(sectionTitle) && r.width > 250 && r.height > 90 && r.left > 20) best = node;
    }
    return best;
  }

  async function selectSsCategoryTypeIfVisible(listing) {
    const text = clean(document.body.innerText || '');
    if (!text.includes('კატეგორია ტიპი')) return false;
    const deal = clean(listing.dealType || 'იყიდება');
    const rooms = Number(listing.rooms);
    const property = mapSsWizardPropertyType(listing.propertyType || 'ბინა');
    const labels = [];
    if (Number.isFinite(rooms) && rooms > 0 && property.includes('ბინა')) labels.push(deal + ' ' + rooms + ' ოთახიანი ბინა');
    if (property) labels.push(deal + ' ' + property);
    labels.push(deal);

    for (const label of labels) {
      if (clickCategoryTypeCard(label)) {
        status('ვირჩევ კატეგორიის ტიპს: ' + label);
        await wait(900);
        if (detailsReady()) return true;
        if (clickWizardNext()) await wait(900);
        return true;
      }
    }
    if (clickCategoryTypeFallbackCard(listing)) {
      status('ვირჩევ კატეგორიის ტიპს fallback-ით');
      await wait(600);
      if (detailsReady()) return true;
      if (clickWizardNext()) await wait(700);
      return true;
    }
    status('კატეგორიის ტიპის card ვერ ვიპოვე, ვცდი გაგრძელებას...');
    if (clickWizardNext()) {
      await wait(700);
      return true;
    }
    return false;
  }

  function clickCategoryTypeCard(text) {
    const value = clean(text);
    if (!value) return false;
    const all = Array.from(document.querySelectorAll('button, [role="button"], label, div, span, p'))
      .filter((el) => {
        if (!isVisibleForSsClick(el) || isAssistantElement(el) || isHeaderElement(el)) return false;
        const label = clean(el.innerText || el.textContent);
        if (label !== value) return false;
        const r = el.getBoundingClientRect();
        const a = r.width * r.height;
        // Accept the central wizard/form area. Reject footer/search columns and giant containers.
        return r.top > 90 && r.top < window.innerHeight - 40 && r.left > 180 && r.width > 45 && r.height > 16 && a < 120000;
      })
      .map((el) => {
        const r = el.getBoundingClientRect();
        const tagScore = /^(BUTTON|LABEL)$/i.test(el.tagName) || el.getAttribute('role') === 'button' ? 0 : 20000;
        const sizeScore = Math.abs((r.width * r.height) - 14000);
        const centerScore = Math.abs((r.left + r.width / 2) - window.innerWidth / 2);
        return { el, score: tagScore + sizeScore + centerScore };
      })
      .sort((a, b) => a.score - b.score);
    const target = all[0]?.el;
    if (!target) return false;
    target.scrollIntoView({ block: 'center', inline: 'center' });
    mouseClick(target);
    return true;
  }

  function clickCategoryTypeFallbackCard(listing) {
    const rooms = Number(listing.rooms);
    const property = mapSsWizardPropertyType(listing.propertyType || 'ბინა');
    const deal = clean(listing.dealType || 'იყიდება');
    const candidates = Array.from(document.querySelectorAll('button, [role="button"], label, div, span, p'))
      .filter((el) => {
        if (!isVisibleForSsClick(el) || isAssistantElement(el) || isHeaderElement(el)) return false;
        const text = clean(el.innerText || el.textContent);
        if (!text || text.length > 80) return false;
        if (!text.includes(deal)) return false;
        if (property.includes('ბინა') && !text.includes('ბინა')) return false;
        if (property.includes('სახლ') && !text.includes('სახლ')) return false;
        if (property.includes('კომერც') && !text.includes('კომერც')) return false;
        if (property.includes('აგარაკ') && !text.includes('აგარაკ')) return false;
        if (property.includes('ბინა') && Number.isFinite(rooms) && rooms > 0 && !text.includes(String(rooms))) return false;
        const r = el.getBoundingClientRect();
        return r.top > 90 && r.top < window.innerHeight - 40 && r.left > 180 && r.width > 45 && r.height > 16;
      })
      .sort((a, b) => area(a) - area(b));
    const target = candidates[0];
    if (!target) return false;
    target.scrollIntoView({ block: 'center', inline: 'center' });
    mouseClick(target);
    return true;
  }

  function mapSsWizardPropertyType(value) {
    const text = clean(value);
    if (/კომერც/.test(text)) return 'კომერციული ფართი';
    if (/სახლ/.test(text)) return 'კერძო სახლი';
    if (/აგარაკ/.test(text)) return 'აგარაკი';
    if (/მიწ/.test(text)) return 'მიწის ნაკვეთი';
    return text || 'ბინა';
  }

  function mapSsFirstStepPropertyType(value) {
    const text = clean(value);
    if (/კომერც/.test(text)) return 'კომერციული';
    if (/სახლ/.test(text)) return 'კერძო სახლი';
    if (/აგარაკ/.test(text)) return 'აგარაკი';
    if (/მიწ/.test(text)) return 'მიწის ნაკვეთი';
    return text || 'ბინა';
  }

  function nearestUsefulContainer(el) {
    let node = el;
    let best = null;
    for (let i = 0; node && i < 8; i++, node = node.parentElement) {
      if (!isVisibleForSsClick(node) || isAssistantElement(node)) continue;
      const r = node.getBoundingClientRect();
      const text = clean(node.innerText || node.textContent);
      if (text.includes('კატეგორია ტიპი') && r.width > 250 && r.height > 120 && r.top >= 70 && r.left >= 180) best = node;
    }
    return best;
  }

  function clickWizardNext() {
    if (detailsReady() || ssHasUnfinishedDraft()) return false;
    const labels = ['გაგრძელება', 'შემდეგი'];
    const target = Array.from(document.querySelectorAll('button, [role="button"]'))
      .filter((el) => {
        if (!isVisibleForSsClick(el) || el.disabled || el.getAttribute('aria-disabled') === 'true' || isAssistantElement(el)) return false;
        return !el.closest('a,header,nav,footer') && labels.includes(ssWizardCardLabel(el));
      })
      .sort((a, b) => {
        const ar = a.getBoundingClientRect();
        const br = b.getBoundingClientRect();
        return (br.top - ar.top) || (br.left - ar.left);
      })[0];
    if (!target) return false;
    target.scrollIntoView({ block: 'center', inline: 'center' });
    mouseClick(target);
    return true;
  }

  function clickExactVisibleControl(labels) {
    const values = labels.map(clean).filter(Boolean);
    const target = Array.from(document.querySelectorAll('button, [role="button"], label, div, span'))
      .filter((el) => {
        if (!isVisibleForSsClick(el) || el.disabled || el.getAttribute('aria-disabled') === 'true' || isAssistantElement(el) || isHeaderElement(el) || el.closest('a[href]')) return false;
        const label = clean(el.innerText || el.textContent);
        if (!values.includes(label)) return false;
        const r = el.getBoundingClientRect();
        const a = r.width * r.height;
        return r.top > 70 && r.left > 150 && r.width > 45 && r.height > 18 && a < 100000;
      })
      .map((el) => {
        const r = el.getBoundingClientRect();
        const tagScore = /^(BUTTON|LABEL)$/i.test(el.tagName) || el.getAttribute('role') === 'button' ? 0 : 10000;
        const sizeScore = Math.abs((r.width * r.height) - 9000);
        return { el, score: tagScore + sizeScore };
      })
      .sort((a, b) => a.score - b.score)[0]?.el;
    if (!target) return false;
    target.scrollIntoView({ block: 'center', inline: 'center' });
    mouseClick(target);
    return true;
  }

  function scrollTowardDealAndDetails(attempt) {
    const needles = ['აირჩიეთ გარიგების ტიპი', 'იყიდება', 'დეტალური ინფორმაცია', 'სურათები'];
    const target = Array.from(document.querySelectorAll('h1,h2,h3,p,span,div'))
      .filter((el) => isVisibleForSsClick(el) && needles.some((needle) => clean(el.innerText || el.textContent).includes(needle)))
      .sort((a, b) => area(a) - area(b))[0];
    if (target) target.scrollIntoView({ block: 'center', inline: 'center' });
    else window.scrollBy({ top: attempt % 2 ? -500 : 700, behavior: 'smooth' });
  }

  function visibleSmallTexts() {
    return Array.from(document.querySelectorAll('button, [role="button"], h1, h2, h3, label, span'))
      .filter((el) => isVisibleForSsClick(el))
      .map((el) => clean(el.innerText || el.textContent))
      .filter((text) => text && text.length < 80);
  }

  function clickOptionInSection(sectionLabel, optionText, label, filled, skipped) {
    if (!optionText) return;
    const expected = clean(optionText);
    const sections = Array.from(document.querySelectorAll('div, section'))
      .filter((el) => isVisibleForSsClick(el) && area(el) > 2000 && clean(el.innerText).includes(sectionLabel) && clean(el.innerText).includes(expected))
      .sort((a, b) => area(a) - area(b));
    for (const section of sections) {
      const target = Array.from(section.querySelectorAll('button, div, span, label'))
        .filter((el) => isVisibleForSsClick(el) && optionTextMatches(el, expected))
        .sort((a, b) => area(a) - area(b))[0];
      if (target) {
        target.scrollIntoView({ block: 'center', inline: 'center' });
        mouseClick(target);
        filled.push(label);
        return;
      }
    }
    skipped.push(label + ': ვარიანტი ვერ მოიძებნა');
  }

  function clickFirstOptionInSection(sectionLabel, optionTexts, label, filled, skipped) {
    const options = Array.from(new Set((Array.isArray(optionTexts) ? optionTexts : [optionTexts]).map(clean).filter(Boolean)));
    if (!options.length) return;
    for (const option of options) {
      const localFilled = [];
      const localSkipped = [];
      clickOptionInSection(sectionLabel, option, label, localFilled, localSkipped);
      if (localFilled.length) {
        filled.push(...localFilled);
        return;
      }
    }
    skipped.push(label + ': ვარიანტი ვერ მოიძებნა (' + options.join(' / ') + ')');
  }

  function optionTextMatches(el, expected) {
    const text = clean(el.innerText || el.textContent);
    return text === expected || text.replace(/\s+/g, '').includes(expected.replace(/\s+/g, ''));
  }

  function mapSsBuildingStatus(value, listing = {}) {
    const text = clean(value);
    if (!text && /კერძო\s+სახლ|სახლ/i.test(clean(listing.propertyType) + ' ' + clean(listing.title))) return 'ძველი აშენებული';
    if (!text) return '';
    if (/მშენებ/.test(text)) return 'მშენებარე';
    if (/ძველ/.test(text)) return 'ძველი აშენებული';
    if (/ახალ/.test(text)) return 'ახალი აშენებული';
    return text;
  }

  function mapSsProject(value) {
    const source = clean(value);
    const options = [
      ['არასტანდარტ', 'არასტანდარტული'], ['ლენინგრად', 'ლენინგრადის'], ['ლვოვ', 'ლვოვის'],
      ['კიევ', 'კიევი'], ['თბილისურ', 'თბილისური ეზო'], ['მოსკოვ', 'მოსკოვის'],
      ['ქალაქურ', 'ქალაქური'], ['ჩეხ', 'ჩეხური'], ['ხრუშჩოვ', 'ხრუშჩოვის'],
      ['თუხარელ', 'თუხარელის'], ['ვეძის', 'ვეძისი'], ['იუგოსლავ', 'იუგოსლავიის'],
      ['მეტრომშენ', 'მეტრომშენის'], ['ყავლაშვილ', 'ყავლაშვილის']
    ];
    return options.find(([needle]) => source.includes(needle))?.[1] || '';
  }

  function mapSsRenovationOptions(value) {
    const text = clean(value);
    if (!text) return [];
    if (/თეთრ/.test(text)) return ['თეთრი კარკასი'];
    if (/შავ/.test(text)) return ['შავი კარკასი'];
    if (/მწვან/.test(text)) return ['მწვანე კარკასი'];
    if (/სარემონტ/.test(text)) return ['სარემონტო'];
    if (/ძველ/.test(text)) return ['ძველი რემონტით', 'ძველი გარემონტებული', text];
    if (/ახალ|გარემონტ/.test(text)) return ['ახალი რემონტით', 'ახალი გარემონტებული', text];
    return [text];
  }

  async function waitForOptionInAnySection(sectionLabels, optionText, timeoutMs = 1200) {
    if (!optionText) return false;
    const started = Date.now();
    while (Date.now() - started < timeoutMs) {
      const found = sectionLabels.some((sectionLabel) => Array.from(document.querySelectorAll('div, section'))
        .some((el) => isVisibleForSsClick(el) && area(el) > 2000 && clean(el.innerText).includes(sectionLabel) && clean(el.innerText).includes(String(optionText))));
      if (found) return true;
      await wait(120);
    }
    return false;
  }

  function clickOptionInAnySection(sectionLabels, optionText, label, filled, skipped) {
    if (!optionText) return;
    for (const sectionLabel of sectionLabels) {
      const localFilled = [];
      const localSkipped = [];
      clickOptionInSection(sectionLabel, optionText, label, localFilled, localSkipped);
      if (localFilled.length) {
        filled.push(...localFilled);
        return;
      }
    }
    skipped.push(label + ': ვარიანტი ვერ მოიძებნა');
  }

  function mouseClick(el) {
    el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, view: window }));
    el.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true, view: window }));
    el.click();
  }

  function area(el) {
    const r = el.getBoundingClientRect();
    return r.width * r.height;
  }

  function ssFeatureCards() {
    const cards = new Map();
    for (const icon of document.querySelectorAll('main span[aria-hidden="true"]')) {
      const state = clean(icon.textContent);
      if (state !== 'add_circle' && state !== 'check_circle') continue;
      const card = icon.parentElement;
      const label = clean(card.querySelector(':scope > p')?.textContent);
      if (!label || !isVisibleForSsClick(card)) continue;
      // A duplicate label is ambiguous. Never toggle both controls.
      cards.set(label, cards.has(label) ? null : {card, active:state === 'check_circle'});
    }
    return cards;
  }

  async function clickFeatures(listing, filled, skipped) {
    const text = String([listing.description, listing.title, listing.commercialType].filter(Boolean).join(' ')).toLowerCase();
    const rules = [
      ['ავეჯი', ['ავეჯ']],
      ['ცენტ. გათბობა', ['ცენტრალური გათბობა']],
      ['ჩაშენებული სამზარეულო', ['ჩაშენებული', 'სამზარეულო']],
      ['აივანი', ['აივანი']],
      ['ლიფტი', ['ლიფტ']],
      ['ბუნებრივი აირი', ['ბუნებრივი აირი']]
    ];
    const features = new Set(Object.keys(listing.features || {}).filter(label => listing.features[label])
      .map(label => label === 'ავტოფარეხი' ? 'გარაჟი' : label));
    for (const [label, needles] of rules) {
      if (needles.every((needle) => text.includes(needle))) features.add(label);
    }
    if (!features.size) return;
    // Sale and rental forms expose different amenities. In particular, water
    // and hot water are not equivalent, and clicking a selected card clears it.
    const requested = [];
    for (const label of features) {
      const option = ssFeatureCards().get(label);
      if (!option) {
        skipped.push(label + ': SS-ზე ზუსტი ვარიანტი არ არის; გამოტოვა');
        continue;
      }
      if (!option.active) mouseClick(option.card);
      requested.push(label);
    }
    if (!requested.length) return;
    let cards = ssFeatureCards();
    for (let i=0; i<5 && requested.some(label => !cards.get(label)?.active); i++) {
      await wait(80);
      cards = ssFeatureCards();
    }
    for (const label of requested) {
      if (cards.get(label)?.active) filled.push(label);
      else skipped.push(label + ': SS-ზე მონიშვნა ვერ დადასტურდა');
    }
  }

  function findAutocompleteOption(text, label, expectedValue = text) {
    const value = normalizeAutocompleteText(text);
    if (label === 'ქუჩა' && value.length < 3) return null;
    const exactValue = clean(text).toLowerCase();
    const primary = Array.from(document.querySelectorAll('[role="option"], [id*="-option-"]'))
      .filter((el) => isVisibleForSsClick(el) && !isAssistantElement(el));
    const source = primary.length ? primary : Array.from(document.querySelectorAll('[role="option"], [id*="option"], li, div, span'))
      .filter((el) => isVisibleForSsClick(el) && !isAssistantElement(el));
    const options = source
      .map((el) => {
        const rawText = String(el.innerText || el.textContent || '');
        const firstLine = clean(el.querySelector('.street-name')?.textContent || rawText.split('\n')[0] || rawText);
        return {
          el,
          text: clean(rawText),
          firstLine,
          lineNorm: normalizeAutocompleteText(firstLine),
          area: area(el),
          isOption: el.getAttribute('role') === 'option' || /-option-/.test(el.id || '')
        };
      })
      .filter((item) => item.text && item.text.length < 120)
      .filter((item) => label !== 'ქუჩა' || streetOptionMatchesExpected(item.firstLine || item.text, expectedValue))
      .filter((item) => {
        const t = item.text.toLowerCase();
        const nt = normalizeAutocompleteText(item.text);
        return item.firstLine.toLowerCase() === exactValue ||
          item.lineNorm === value ||
          item.lineNorm.includes(value) ||
          t.includes(exactValue) ||
          nt.includes(value);
      })
      .sort((a, b) => optionMatchScore(a, value, exactValue) - optionMatchScore(b, value, exactValue) || a.area - b.area);
    return options[0]?.el || null;
  }

  function streetOptionMatchesExpected(optionText, expectedValue) {
    const option = streetComparable(optionText);
    const expected = streetComparable(expectedValue);
    if (!option || !expected) return false;

    const expectedKind = ssStreetKind(expectedValue);
    const optionKind = ssStreetKind(optionText);
    if (expectedKind && expectedKind !== optionKind) return false;

    const expectedHasLane = /შესახვევ|ჩიხ|lane/i.test(clean(expectedValue));
    if (expectedHasLane && !/შესახვევ|ჩიხ|lane/i.test(clean(optionText))) return false;
    if (option === expected) return true;
    // Substrings are unsafe here: "გულიას" is also part of "გურგულიას".
    if (expectedKind && optionKind) {
      const stripInitial = text => text.replace(/^[ა-ჰa-z]\s+/iu, '');
      return stripInitial(option) === stripInitial(expected) &&
        !(option.match(/^[ა-ჰa-z]\s/iu) && expected.match(/^[ა-ჰa-z]\s/iu));
    }

    const optionTokens = streetImportantTokens(option);
    const expectedTokens = streetImportantTokens(expected);
    if (!optionTokens.length || !expectedTokens.length) return false;
    return expectedTokens.some((token) => optionTokens.includes(token));
  }

  function streetComparable(value) {
    return normalizeAutocompleteText(dropStreetFirstName(clean(value)))
      .replace(/\b(?:street|st|avenue|ave|road|rd|lane|square)\b/gi, ' ')
      .replace(/\s+\d+[\wა-ჰ-]*$/u, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function streetImportantTokens(value) {
    return clean(value)
      .split(/\s+/)
      .map((token) => token.replace(/[^\wა-ჰ]/g, ''))
      .filter((token) => token.length >= 3 && !/^(?:ქ|ქუჩა|street|avenue|road|lane|square)$/i.test(token));
  }

  function optionMatchScore(item, value, exactValue) {
    if (item.firstLine.toLowerCase() === exactValue || item.lineNorm === value) return 0;
    if (item.isOption && item.lineNorm.includes(value)) return 1;
    if (item.lineNorm.includes(value)) return 2;
    return item.isOption ? 3 : 4;
  }

  function normalizeAutocompleteText(text) {
    return clean(text).toLowerCase()
      .replace(/ქუჩა/g, '')
      .replace(/ქ\./g, '')
      .replace(/\bქ\b/g, '')
      .replace(/[.,]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function splitStreet(street) {
    const normalized = normalizeStreetName(street);
    const match = normalized.match(/^(.*?)(?:\s+(\d+[\wა-ჰ-]*))$/u);
    return match ? { street: normalizeStreetName(match[1].replace(/[,.]+$/g, '').trim()), houseNumber: match[2] } : { street: normalized, houseNumber: '' };
  }

  function normalizeStreetName(value) {
    let street = clean(value);
    if (!street) return '';
    const number = clean(street).match(/\s+(\d+[\wა-ჰ-]*)$/u)?.[1] || clean(street).match(/\b(\d+[\wა-ჰ-]*)$/u)?.[1] || '';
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
    if (number && !/\s+\d+[\wა-ჰ-]*$/u.test(street)) street = clean(street + ' ' + number);
    return street;
  }
  function normalizeCount(value) { if (value === undefined || value === null || value === '') return ''; const n = Number(value); return Number.isFinite(n) ? (n <= 0 ? '' : n > 8 ? '8+' : String(n)) : clean(value); }
  function korterStreetType(value) {
    const text = clean(value).toLowerCase();
    if (/(?:^|\s)(?:მოედანი|მოედ\.?|square|sq\.?|площадь)(?=\s|$)/iu.test(text)) return 'square';
    if (/(?:^|\s)(?:ჩიხი|ჩიხ\.?|შესახვევი|შეს\.?)(?:\s|$)|\b(?:lane|turn)\b/u.test(text)) return 'lane';
    if (/(?:^|\s)(?:გასასვლელი|გას\.?)(?:\s|$)|\b(?:passage|alley)\b/u.test(text)) return 'passage';
    if (/(?:^|\s)(?:გამზირი|გამზ\.?)(?:\s|$)|\b(?:avenue|ave\.?)\b/u.test(text)) return 'avenue';
    if (/(?:^|\s)(?:ქ\.?|ქუჩა)(?:\s|$)|\b(?:street|st\.?)\b/u.test(text)) return 'street';
    return '';
  }
  function canUseStreetAlias(source, canonical) {
    const sourceType = korterStreetType(source);
    return !sourceType || korterStreetType(canonical) === sourceType;
  }
  function isLaneStreet(value) { return korterStreetType(value) === 'lane'; }
  function normalizeCountOrNone(value) { if (value === undefined || value === null || value === '') return ''; const n = Number(value); return Number.isFinite(n) ? (n <= 0 ? 'არ აქვს' : n > 5 ? '5+' : String(n)) : clean(value); }
  function normalizeBathroom(value) { if (value === undefined || value === null || value === '') return ''; const n = Number(value); return Number.isFinite(n) ? (n <= 0 ? 'არ აქვს' : n >= 5 ? '5+' : String(n)) : clean(value); }
  function inferCommercialType(text) {
    const value = clean(text);
    if (/საოფის|ოფის/.test(value)) return 'საოფისე ფართი';
    if (/სავაჭრ|მაღაზ/.test(value)) return 'სავაჭრო ობიექტი';
    if (/კვებ|კაფე|რესტორ/.test(value)) return 'კვების ობიექტი';
    if (/გარაჟ/.test(value)) return 'გარაჟი';
    if (/სარდაფ/.test(value)) return 'სარდაფი';
    if (/საწყობ|სასაწყ/.test(value)) return 'სასაწყობე ფართი';
    if (/საწარმო/.test(value)) return 'საწარმოო ფართი';
    return '';
  }
  function mapCommercialType(value) {
    const text = inferCommercialType(value) || clean(value);
    if (/საოფის/.test(text)) return 'საოფისე ფართი';
    if (/სავაჭრ/.test(text)) return 'სავაჭრო ობიექტი';
    if (/კვებ/.test(text)) return 'კვების ობიექტი';
    if (/გარაჟ/.test(text)) return 'გარაჟი';
    if (/სარდაფ/.test(text)) return 'სარდაფი';
    if (/სასაწყ|საწყობ/.test(text)) return 'სასაწყობე ფართი';
    if (/საწარმო/.test(text)) return 'საწარმოო ფართი';
    return text;
  }

  panel();
  window.addEventListener('popstate', () => setTimeout(updateButtonHints, 300));
  setInterval(updateButtonHints, 1500);
  function ssAutoState() {
    if (ssHasUnfinishedDraft() || ssGallery().length) return 'occupied';
    if (!isCreatePage() || !(detailsReady() || /აირჩიე(?:თ)? (?:კატეგორია|უძრავი ქონების ტიპი|გარიგების ტიპი)/.test(document.body.innerText))) return;
    return window.__SSLA_DRAFT.hasValues(document.querySelector('main') || document) ? 'occupied' : 'ready';
  }
  if (location.pathname === '/ka/udzravi-qoneba/create') window.__SSLA_DRAFT.autoFill(status, ssAutoState, auto => fillFromDraft(null, auto));
  try { sessionStorage.removeItem('ssListingAssistantPendingFill'); } catch {}
})();
