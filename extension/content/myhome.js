// Vhome-Assistant | Copyright (C) 2026 Virtual Home (Vhome.ge)
// SPDX-License-Identifier: GPL-3.0-only
(() => {
  if (!location.hostname.includes('statements.myhome.ge') && !location.hostname.includes('www.myhome.ge')) return;
  if (window.__myhomeListingAssistantV0520) return;
  window.__myhomeListingAssistantV0520 = true;
  document.getElementById('myhome-listing-assistant')?.remove();

  const { saveDraft, getDraft } = window.__SSLA_DRAFT;
  const wait = window.__SSLA_WAIT || (ms => new Promise(resolve => setTimeout(resolve, ms)));
  const clean = (value) => String(value ?? '').replace(/\s+/g, ' ').trim();

  function panel() {
    let box = document.getElementById('myhome-listing-assistant');
    if (box) return box;
    box = document.createElement('div');
    box.id = 'myhome-listing-assistant';
    box.style.cssText = ['position:fixed','z-index:2147483647','right:18px','bottom:18px','width:330px','background:#0f172a','color:white','border-radius:8px','box-shadow:0 12px 34px rgba(0,0,0,.32)','font:13px Arial,sans-serif','padding:12px','box-sizing:border-box'].join(';');
    box.innerHTML = '' +
      '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px">' +
      '<strong>Vhome-Assistant</strong><div style="display:flex;align-items:center;gap:7px"><span id="mhla-state" class="mhla-state-icon" title="Status"></span><button id="mhla-min" style="border:0;background:#334155;color:white;border-radius:5px;padding:3px 7px;cursor:pointer">_</button></div></div>' +
      '<div id="mhla-body">' +
      '<button id="mhla-extract" class="mhla-btn primary">MyHome განცხადების აღება</button>' +
      '<button id="mhla-fill" class="mhla-btn primary">MyHome ფორმის შევსება</button>' +
      '<button id="mhla-preview" class="mhla-btn">Draft Preview</button>' +
      '<pre id="mhla-status">მზადაა</pre>' +
      '</div>';
    const style = document.createElement('style');
    style.textContent = '.mhla-btn{width:100%;border:0;border-radius:6px;background:#334155;color:white;padding:8px 10px;font-weight:700;cursor:pointer;margin-top:7px}.mhla-btn.primary{background:#16a34a}.mhla-state-icon{display:inline-flex;align-items:center;justify-content:center;width:18px;height:18px;box-sizing:border-box;border-radius:50%;font:700 14px/1 Arial,sans-serif;color:transparent}.mhla-state-success{color:#22c55e}.mhla-state-warning{color:#f59e0b}.mhla-state-error{color:#ef4444}.mhla-state-working{border:2px solid #475569;border-top-color:#fbbf24;animation:mhla-rot .8s linear infinite}#mhla-status{white-space:pre-wrap;margin:9px 0 0;line-height:1.35;color:#d1d5db;background:#020617;border:1px solid #334155;border-radius:6px;padding:8px;max-height:230px;overflow:auto;font:12px Consolas,monospace}.mhla-working #mhla-status,.mhla-warning #mhla-status{border-color:#f59e0b}.mhla-success #mhla-status{border-color:#22c55e}.mhla-error #mhla-status{border-color:#ef4444}.mhla-log-line{display:block;min-height:1.35em}.mhla-log-success{color:#86efac}.mhla-log-warning{color:#fdba74}.mhla-log-error{color:#fca5a5}.mhla-log-neutral{color:#d1d5db}.mhla-spin{display:inline-block;width:10px;height:10px;border:2px solid #94a3b8;border-top-color:#fbbf24;border-radius:50%;animation:mhla-rot .8s linear infinite;margin-right:6px}@keyframes mhla-rot{to{transform:rotate(360deg)}}';
    box.appendChild(style);
    document.documentElement.appendChild(box);
    window.__SSLA_LOG_UI.installPanelBehavior(box, { bodySelector: '#mhla-body', minimizeSelector: '#mhla-min' });
    box.querySelector('#mhla-extract').addEventListener('click', window.__SSLA_LOG_UI.command(extractMyHomeAndSave));
    box.querySelector('#mhla-fill').addEventListener('click', window.__SSLA_LOG_UI.command(fillMyHomeFromDraft));
    box.querySelector('#mhla-preview').addEventListener('click', window.__SSLA_LOG_UI.command(previewDraft));
    updateMyHomeButtonHints();
    return box;
  }

  function isMyHomeCreatePage() { return location.hostname.includes('statements.myhome.ge') && location.pathname.includes('/statement/create'); }
  function myHomeListingId() { return firstMatch(location.pathname, /\/udzravi-qoneba\/(?:[^/]+-)?(\d{6,})\/?$/u); }
  function isMyHomeListingPage() { return location.hostname === 'www.myhome.ge' && Boolean(myHomeListingId()); }
  function updateMyHomeButtonHints() {
    const box = document.getElementById('myhome-listing-assistant');
    if (!box) return;
    box.querySelector('#mhla-extract').style.display = isMyHomeListingPage() ? 'block' : 'none';
    box.querySelector('#mhla-fill').style.display = isMyHomeCreatePage() ? 'block' : 'none';
  }
  function status(message, state) {
    const box = panel();
    const text = typeof message === 'string' ? message : JSON.stringify(message, null, 2);
    const ui = window.__SSLA_LOG_UI;
    const mode = state || ui.statusMode(text, /ვავსებ|იტვირთ|ველოდები/);
    box.classList.remove('mhla-working', 'mhla-success', 'mhla-warning', 'mhla-error');
    if (mode) box.classList.add('mhla-' + mode);
    setStateIcon(box, mode, 'mhla');
    box.querySelector('#mhla-status').innerHTML = (mode === 'working' ? '<span class="mhla-spin"></span>' : '') + ui.render(text, 'mhla');
  }
  function setStateIcon(box, mode, prefix) { const icon = box.querySelector('#' + prefix + '-state'); if (!icon) return; icon.className = prefix + '-state-icon' + (mode ? ' ' + prefix + '-state-' + mode : ''); icon.textContent = mode === 'success' ? '✓' : mode === 'warning' ? '!' : mode === 'error' ? '✕' : ''; icon.title = mode === 'success' ? 'წარმატებით დასრულდა' : mode === 'warning' ? 'გამოტოვებულია / შესამოწმებელია' : mode === 'error' ? 'შეცდომა' : mode === 'working' ? 'მუშავდება' : 'Status'; }
  function statusMode(text, workingPattern) { return window.__SSLA_LOG_UI.statusMode(text, workingPattern); }
  function escapeHtml(value) { return String(value).replace(/[&<>]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[ch])); }

  async function previewDraft() {
    let draft;
    try { draft = await getDraft({box:panel(), status}); }
    catch (error) { return status('შეცდომა: ' + error.message, 'error'); }
    status(draft ? summary(draft) + '\n\n' + JSON.stringify(draft, null, 2).slice(0, 2600) : 'Draft არ არის შენახული. ჯერ SS/MyHome listing-ზე დააჭირე “განცხადების აღება”.');
  }
  function summary(listing) {
    const street = listing.raw?.addressRaw || [listing.street, listing.houseNumber].filter(Boolean).join(' ');
    const includesCity = street.split(',').some(part => clean(part) === clean(listing.location));
    const address = [!includesCity && listing.location, street].filter(Boolean).join(', ');
    return ['წყარო: ' + (listing.source || '-'), 'ID: ' + (listing.sourceListingId || '-'), 'სათაური: ' + (listing.title || '-'), 'ფასი: ' + (listing.priceUsd || '-') + ' USD / ' + (listing.priceGel || '-') + ' GEL', 'ფართი: ' + (listing.houseAreaM2 || '-') + ' მ2', 'ოთახები: ' + (listing.rooms || '-') + ', საძინებელი: ' + (listing.bedrooms || '-'), 'სტატუსი: ' + (listing.buildingStatus || '-'), 'მისამართი: ' + address, 'ფოტოები: ' + (listing.images?.length || 0)].join('\n');
  }

  async function extractMyHomeAndSave() {
    try {
      if (!isMyHomeListingPage()) throw new Error('ჯერ გახსენი MyHome-ის განცხადების გვერდი.');
      const listing = extractMyHomeListingFromPage();
      const validationError = validateMyHomeListing(listing);
      if (validationError) throw new Error(validationError);
      await saveDraft(listing);
      const missing = [];
      if (!(listing.priceUsd > 0)) missing.push('ფასი (USD)');
      if (listing.propertyType === 'ბინა' && !(listing.houseAreaM2 > 0)) missing.push('ფართი');
      if (listing.propertyType === 'ბინა' && !(listing.rooms > 0)) missing.push('ოთახები');
      status(summary(listing) + '\n\nDraft შენახულია.' +
        (missing.length ? '\nწყაროში ვერ დადასტურდა: ' + missing.join(', ') : ''), missing.length ? 'warning' : 'success');
      window.__SSLA_LOG_UI.destinations(panel(), listing, next => status(summary(next)));
    } catch (error) { status('შეცდომა: ' + (error.message || error)); }
  }

  function extractMyHomeListingFromPage() {
    const rawText = document.body.innerText || '';
    const text = clean(rawText);
    const listingId = myHomeListingId();
    const primary = parseMyHomePrimaryFacts(rawText, listingId);
    const title = clean(document.querySelector('h1')?.innerText || document.title).replace(/\s+-\s+myhome.*$/i, '');
    const priceText = primary.priceText;
    const priceNum = numberFrom(priceText);
    const priceUsd = priceText.includes('$') ? priceNum : myHomePublishedUsd(listingId);
    const detailsText = listingDetailsText(text);
    const desc = extractMyHomeDescription(detailsText) || clean(document.querySelector('[data-testid*="description"]')?.innerText || '');
    const area = primary.area;
    const rooms = primary.rooms;
    const bedrooms = primary.bedrooms;
    const bathrooms = extractDetailCount(detailsText, 'სვ.წერტილები') || extractDetailCount(detailsText, 'სველი წერტილი');
    const balconyLoggiaCount = parseMyHomeBalconyCount(rawText);
    const landArea = extractDetailArea(detailsText, 'ეზოს ფართი') || extractDetailArea(detailsText, 'მიწის ფართი');
    const phone = firstMatch(text, /(5\d{8})/);
    const addressSeed = sanitizeMyHomeAddressSeed(primary.address || extractMyHomeHeaderAddressSeed());
    // Never infer an address from the full page: related listings and navigation
    // can contain an unrelated district and corrupt the source address.
    const address = inferMyHomeAddress(addressSeed);
    if (!address.location) address.location = inferMyHomeCity(title + ' ' + addressSeed);
    if (!address.street && addressSeed && isMyHomeStreetAddress(addressSeed)) {
      const fallbackStreet = sanitizeMyHomeAddressSeed(addressSeed)
        .replace(/^(?:თბილისი|ბათუმი|ქუთაისი|რუსთავი)\s*,?\s*/u, '')
        .replace(/\s+ფართი\b.*$/u, '');
      if (fallbackStreet && !/^(?:თბილისი|ბათუმი|ქუთაისი|რუსთავი)$/u.test(fallbackStreet)) {
        address.street = streetOnly(fallbackStreet);
        address.houseNumber = address.houseNumber || houseNumberFromStreet(fallbackStreet);
        address.raw = fallbackStreet;
      }
    }
    if (!address.street && addressSeed) {
      // MyHome's compact listing header often omits the street-type suffix
      // (for example, "კარტოზიას 10"). It is still an explicit address field,
      // unlike the description or related-listings text.
      const compactAddress = parseMyHomeCompactAddress(addressSeed);
      if (compactAddress) {
        address.street = compactAddress.street;
        address.houseNumber = address.houseNumber || compactAddress.houseNumber;
        address.raw = compactAddress.raw;
      }
    }
    const imgs = collectMyHomeImageUrls();
    const floors = primary.floors;
    return normalizeListing({ source: 'myhome.ge', sourceUrl: location.href, sourceListingId: listingId, propertyType: inferPropertyType(title), commercialType: inferCommercialType(title + ' ' + detailsText), dealType: inferDealType(title), title, description: desc, location: address.location, street: address.street, houseNumber: address.houseNumber, priceUsd, priceGel: priceText.includes('₾') ? priceNum : null, houseAreaM2: area, landAreaM2: landArea, rooms, bedrooms, bathrooms, balconyLoggiaCount, floor: floors.floor, totalFloors: floors.totalFloors, buildingStatus: extractKnownValue(detailsText, ['ახალი აშენებული', 'ძველი აშენებული', 'მშენებარე']), project: extractProject(detailsText), renovation: extractKnownValue(detailsText, ['ახალი გარემონტებული', 'ძველი გარემონტებული', 'თეთრი კარკასი', 'შავი კარკასი', 'მწვანე კარკასი', 'სარემონტო']), contactPhone: phone, features: extractMyHomeFeatures(detailsText + ' ' + desc), images: imgs, raw: { extractedAt: new Date().toISOString(), addressRaw: address.raw } });
  }

  function myHomePublishedUsd(id) {
    // The listing SEO title publishes the USD total even when the UI shows GEL.
    const titles = [document.title, metaContent('title')];
    const prices = new Set();
    for (const title of titles) {
      const match = clean(title).match(/,\s*(\d[\d ,]*)\s*\$,\s*(?:[\d.,]+\s*(?:მ[²2]|m[²2]),\s*)?(\d{6,})\s*\|\s*myhome(?:\.ge)?$/iu);
      if (match?.[2] === id) {
        const amount = numberFrom(match[1]);
        if (amount) prices.add(amount);
      }
    }
    return prices.size === 1 ? [...prices][0] : null;
  }

  function parseMyHomeBalconyCount(rawText) {
    const section = String(rawText).split('დამატებითი პარამეტრები')[1]?.split(/ღირებულების შკალა|მსგავსი განცხადებები/)[0] || '';
    // MyHome renders count / area. Area-only values must not become a count.
    const match = clean(section).match(/(?:^|\s)აივანი\s+(\d{1,2})\s*\/\s*\d+(?:[.,]\d+)?\s*მ[²2](?=\s|$)/u);
    return match && Number(match[1]) > 0 ? Number(match[1]) : null;
  }

  function parseMyHomePrimaryFacts(rawText, id) {
    // Keep line boundaries: the house number, gallery counter and price must not merge.
    const lines = String(rawText).split(/\r?\n/).map(clean).filter(Boolean);
    const end = lines.findIndex(line => ['მოკლე აღწერა', 'დამატებითი პარამეტრები', 'მსგავსი განცხადებები'].includes(line));
    const header = end >= 0 ? lines.slice(0, end) : lines.slice(0, 60);
    const joined = header.join('\n');
    const adjacent = (label, offset) => {
      const index = header.indexOf(label);
      return index >= 0 ? header[index + offset] || '' : '';
    };
    const areaPattern = /^(\d+(?:[.,]\d+)?)\s*მ[²2]$/u;
    const floorPattern = /^(\d+)\s*\/\s*(\d+)$/u;
    // The desktop cards place labels before their values; older layouts do the
    // reverse. Use typed anchors so a neighboring room count cannot become bedrooms.
    const hasAnchor = offset => areaPattern.test(adjacent('ფართი', offset)) || floorPattern.test(adjacent('სართული', offset));
    const before = hasAnchor(-1);
    const after = hasAnchor(1);
    const direction = before === after ? 0 : before ? -1 : 1;
    const labeled = (label, pattern, allowEither = false) => {
      const inline = header.flatMap(line => {
        if (line.startsWith(label + ':') || line.startsWith(label + ' ')) return [clean(line.slice(label.length).replace(/^:/, ''))];
        if (line.endsWith(' ' + label)) return [clean(line.slice(0, -label.length))];
        return [];
      });
      const neighbors = direction ? [adjacent(label, direction)]
        : allowEither ? [adjacent(label, -1), adjacent(label, 1)] : [];
      const matches = [...inline, ...neighbors].map(value => value.match(pattern)).filter(Boolean);
      const values = new Set(matches.map(match => match.slice(1).join('|').replace(',', '.')));
      return values.size === 1 ? matches[0] : null;
    };
    const count = label => {
      const match = labeled(label, /^(\d+)\+?$/u);
      return match ? Number(match[1]) : null;
    };
    const idIndex = header.findIndex((line, index) => line === 'ID: ' + id || line === 'ID:' + id ||
      (line === id && header[index - 1] === 'ID:'));
    const priceBlock = idIndex >= 0 ? header.slice(idIndex + 1).join('\n') : joined;
    const prices = [...priceBlock.matchAll(/(?:^|\n)(\d[\d,. ]*)\s*\n?([$₾])(?=\n|$)/g)];
    const price = prices.find(match => match[2] === '$') || prices[0];
    const areaMatch = labeled('ფართი', areaPattern, true);
    const floorMatch = labeled('სართული', floorPattern, true);
    const address = idIndex >= 0 ? header[idIndex + 1] || '' : '';
    return { priceText: price ? clean(price[1] + ' ' + price[2]) : '', area: areaMatch ? Number(areaMatch[1].replace(',', '.')) : null,
      rooms: count('ოთახი'), bedrooms: count('საძინებელი'), address,
      floors: { floor: floorMatch ? Number(floorMatch[1]) : null, totalFloors: floorMatch ? Number(floorMatch[2]) : null } };
  }

  function listingDetailsText(text) {
    return clean(text).split('მსგავსი განცხადებები')[0] || clean(text);
  }

  function extractMyHomeDescription(text) {
    const raw = clean(text);
    const match = raw.match(/მოკლე აღწერა\s+(.+?)(?:\s+(?:მეტის ნახვა|ნაკლების ნახვა|დამატებითი პარამეტრები|ქონების გადაფორმება|\d[\d\s,.]*\s*[₾$]\s+ფართი:))/);
    return clean(match?.[1] || '');
  }

  function extractMyHomeAddressSeed(text) {
    const raw = clean(text);
    const id = firstMatch(location.href, /(\d{6,})/);
    const escapedId = id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const pattern = id ? new RegExp('ID:\\s*' + escapedId + '\\s+(.+?)\\s+ფართი(?=\\s|$)') : /ID:\s*\d+\s+(.+?)\s+ფართი(?=\s|$)/;
    let value = firstMatch(raw, pattern);
    value = value
      .replace(/\s+ს\/კ:.*$/i, '')
      .replace(/\s+კოდის ნახვა.*$/i, '')
      .replace(/^\d+\s*/, '');
    return clean(value);
  }

  function sanitizeMyHomeAddressSeed(value) {
    return clean(value)
      .replace(/\s+(?:იყიდება|ქირავდება(?:\s+დღიურად)?|გირავდება)(?=\s|$).*$/u, '')
      .replace(/\s+(?:ფართი|ID:)(?=\s|$).*$/u, '')
      .replace(/[,.]+$/u, '')
      .trim();
  }

  function isSafeMyHomeAddressText(value) {
    const raw = clean(value);
    return Boolean(raw) && raw.length <= 80 && !/(?:უძრავი ქონების პორტალი|\d+\s*ოთახ|ბინა|ფართი|მ²|სართული|იყიდება|ქირავდება|გირავდება)/u.test(raw);
  }

  function isMyHomeStreetAddress(value) {
    const raw = clean(value);
    return isSafeMyHomeAddressText(raw) && /(?:ქ\.?|ქუჩა|გამზირი|გამზ\.?|ჩიხი|შესახვევი)(?=\s|,|$)/u.test(raw);
  }

  function parseMyHomeCompactAddress(value) {
    const raw = sanitizeMyHomeAddressSeed(value)
      .replace(/^(?:თბილისი|ბათუმი|ქუთაისი|რუსთავი)\s*,?\s*/u, '')
      .trim();
    if (!isSafeMyHomeAddressText(raw)) return null;
    if (/(?:მ\/რ|მიკრორაიონ|რაიონ|დასახლება|უბანი)/u.test(raw)) return null;
    const match = raw.match(/^([ა-ჰA-Za-z][ა-ჰA-Za-z.\-\s]{1,55}?)\s*,?\s*(\d{1,5}[ა-ჰA-Za-z-]?)$/u);
    if (!match) return null;
    const street = clean(match[1]);
    const houseNumber = clean(match[2]);
    if (!street || !houseNumber) return null;
    return { street, houseNumber, raw: street + ' ' + houseNumber };
  }

  function validateMyHomeListing(listing) {
    const title = clean(listing?.title);
    if (!title || /უძრავი ქონების პორტალი საქართველოში|ბინები, ყიდვა გაყიდვა გაქირავება/u.test(title)) {
      return 'MyHome-ის ინდივიდუალური განცხადება ვერ დადასტურდა; გენერიკული გვერდი გამოვლინდა და Draft არ განახლდა.';
    }
    if (!clean(listing?.dealType)) return 'გარიგების ტიპი წყაროდან ვერ დადასტურდა; Draft არ განახლდა.';
    if (!clean(listing?.propertyType)) return 'ქონების ტიპი წყაროდან ვერ დადასტურდა; Draft არ განახლდა.';
    if (clean(listing?.street) && !isSafeMyHomeAddressText(listing.street)) {
      return 'მისამართის ტექსტი არაზუსტია; Draft არ განახლდა, რომ არასწორი ქუჩა არ შეივსოს.';
    }
    return '';
  }

  function extractMyHomeHeaderAddressSeed() {
    const title = document.querySelector('h1');
    if (!title) return '';
    for (let scope = title.parentElement, depth = 0; scope && depth < 6; scope = scope.parentElement, depth += 1) {
      const buttons = Array.from(scope.querySelectorAll('button'))
        .filter(isVisibleForMyHomeClick)
        .map((button) => clean(button.innerText || button.textContent))
        .filter((value) => value && value.length <= 80 && !/^(?:იყიდება|ქირავდება|გირავდება|ბინა|კერძო სახლი|კომერციული ფართი)$/u.test(value));
      const cityIndex = buttons.findIndex((value) => /^(?:თბილისი|ბათუმი|ქუთაისი|რუსთავი)$/u.test(value));
      if (cityIndex < 0) continue;
      const afterCity = buttons.slice(cityIndex + 1, cityIndex + 4)
        .filter((value) => !/^(?:ვაკე-საბურთალო|ძველი თბილისი|დიდუბე-ჩუღურეთი|გლდანი-ნაძალადევი|ისანი-სამგორი)$/u.test(value));
      if (afterCity.length) return afterCity[afterCity.length - 1];
    }
    return '';
  }

  function extractFloorPair(text) {
    const match = clean(text).match(/სართული\s*(\d+)\s*\/\s*(\d+)/);
    return {
      floor: match ? Number(match[1]) : null,
      totalFloors: match ? Number(match[2]) : null
    };
  }

  function extractDetailNumber(text, label) {
    const pattern = new RegExp(label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*(\\d+)', 'i');
    return numberFrom(firstMatch(text, pattern));
  }

  function countToken(value) {
    const text = clean(value);
    if (!text) return null;
    if (text.includes('+')) return 10;
    return numberFrom(text);
  }

  function extractDetailCount(text, label) {
    const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const direct = clean(text).match(new RegExp(escaped + '\\s*(\\d+\\+?)', 'i'));
    if (direct) return countToken(direct[1]);
    const before = clean(text).match(new RegExp('(\\d+\\+?)\\s*' + escaped, 'i'));
    return before ? countToken(before[1]) : null;
  }

  function extractCountBeforeWord(text, word) {
    const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = clean(text).match(new RegExp('(\\d+\\+?)\\s*' + escaped, 'i'));
    return match ? countToken(match[1]) : null;
  }

  function extractDetailArea(text, label) {
    const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = clean(text).match(new RegExp(escaped + '\\s*(\\d+(?:[.,]\\d+)?)\\s*მ²', 'i'));
    return match ? numberFrom(match[1]) : null;
  }

  function extractKnownValue(text, values) {
    const cleanText = clean(text);
    return values.find((value) => cleanText.includes(value)) || '';
  }

  function extractProject(text) {
    return extractKnownValue(text, ['არასტანდარტული', 'ჩეხური', 'ხრუშოვის', 'იტალიური ეზო', 'დუპლექსი', 'ტრიპლექსი']);
  }

  function extractMyHomeFeatures(text) {
    const source = clean(text);
    const labels = ['კონდიციონერი', 'აივანი', 'სარდაფი', 'საკაბელო ტელევიზია', 'მაცივარი', 'ავეჯი', 'ჩაშენებული სამზარეულო', 'გარაჟი', 'მინა-პაკეტი', 'ცენტ. გათბობა', 'ცენტრალური გათბობა', 'ინტერნეტი', 'რკინის კარი', 'ბუნებრივი აირი', 'სიგნალიზაცია', 'სათავსო', 'ტელეფონი', 'ტელევიზორი', 'ლიფტი', 'ცხელი წყალი'];
    const features = {};
    for (const label of labels) if (source.includes(label)) features[label === 'ცენტრალური გათბობა' ? 'ცენტ. გათბობა' : label] = true;
    return features;
  }

  function collectMyHomeImageUrls() {
    const urls = [];
    const push = (value) => {
      if (!value) return;
      if (Array.isArray(value)) return value.forEach(push);
      let url = clean(value);
      if (!url) return;
      if (url.startsWith('//')) url = 'https:' + url;
      if (url.startsWith('/')) url = location.origin + url;
      urls.push(url);
    };

    for (const img of Array.from(document.images || [])) {
      const rect = img.getBoundingClientRect();
      const alt = clean(img.alt).toLowerCase();
      const src = img.currentSrc || img.src;
      const looksLikeMainGallery = rect.top < window.innerHeight + 250 && (rect.width > 500 || rect.height <= 110 || alt === 'image');
      if (looksLikeMainGallery) push(src);
    }
    const direct = normalizeImageUrls(urls, 20);
    if (direct.length > 1) return direct;

    for (const img of Array.from(document.images || [])) push(img.currentSrc || img.src);
    for (const source of Array.from(document.querySelectorAll('source[srcset], img[srcset]'))) {
      const srcset = source.getAttribute('srcset') || '';
      srcset.split(',').forEach((part) => push(part.trim().split(/\s+/)[0]));
    }
    for (const node of Array.from(document.querySelectorAll('meta[property="og:image"], meta[name="twitter:image"], link[rel="preload"][as="image"]'))) {
      push(node.content || node.href);
    }

    const html = document.documentElement.innerHTML || '';
    const htmlMatches = html.match(/https?:\/\/static-statements\.tnet\.ge\/[^"'<>\s\)\]}]+/g) || [];
    htmlMatches.forEach(push);

    return normalizeImageUrls(urls, 16);
  }

  function inferMyHomeAddress(text) {
    const raw = clean(text);
    const city = inferMyHomeCity(raw);
    let street = isMyHomeStreetAddress(raw) ? firstMatch(raw, /(?:^|[,\s])([^,.]{2,45}?(?:ქ\.|ქუჩა|გამზირი|გამზ\.|ჩიხი|შესახვევი)\s*\d*[ა-ჰA-Za-z-]*)/) : '';
    if (!street) street = firstMatch(raw, /([ა-ჰA-Za-z.\s-]{2,35}იბერის\s+ქ\.?\s*\d*)/);
    street = clean(street).replace(/^,/, '').trim();
    if (!isSafeMyHomeAddressText(street)) street = '';
    const houseNumber = houseNumberFromStreet(street);
    return { location: city, street: streetOnly(street), houseNumber, raw: isSafeMyHomeAddressText(raw) ? raw : street };
  }

  function inferMyHomeCity(raw) {
    const value = clean(raw);
    if (/თბილის(?:ი|ში)/u.test(value) || /(დიდი?\s*დიღომ|დიღომ|საბურთალ|ვაკე|ვერა|გლდან|ვარკეთილ|ისან|სამგორ|ნაძალადევ|ორთაჭალ|მთაწმინდა|ავლაბარ|დიდუბ)/u.test(value)) return 'თბილისი';
    if (/ბათუმ(?:ი|ში)/u.test(value)) return 'ბათუმი';
    if (/ქუთაის(?:ი|ში)/u.test(value)) return 'ქუთაისი';
    if (/რუსთავ(?:ი|ში)/u.test(value)) return 'რუსთავი';
    if (/გორ(?:ი|ში)/u.test(value)) return 'გორი';
    if (/ზუგდიდ(?:ი|ში)/u.test(value)) return 'ზუგდიდი';
    if (/ბაკურიან(?:ი|ში)/u.test(value)) return 'ბაკურიანი';
    if (/გუდაურ(?:ი|ში)/u.test(value)) return 'გუდაური';
    return '';
  }

  function myHomeCityForListing(listing, inferredAddress, mapping) {
    const candidates = [
      listing.address?.city,
      listing.location,
      listing.address?.ssCity,
      listing.address?.myhomeCity,
      listing.address?.region,
      inferredAddress?.location,
      mapping?.city
    ];
    for (const candidate of candidates) {
      const city = normalizeMyHomeCity(candidate);
      if (city) return city;
    }
    const byCoordinates = myHomeCityFromCoordinates(listing.latitude, listing.longitude);
    if (byCoordinates) return byCoordinates;
    const context = clean([listing.address?.raw, listing.title, listing.description, listing.district].filter(Boolean).join(' '));
    return /დიდი დიღომ|დიღომ|საბურთალ|ვაკე|ვერა|გლდან|ვარკეთილ|ისან|სამგორ|ნაძალადევ|ორთაჭალ|მთაწმინდა|ავლაბარ/.test(context) ? 'თბილისი' : '';
  }

  function normalizeMyHomeCity(value) {
    const text = clean(value);
    if (!text) return '';
    if (/თბილისის შემოგარენი/i.test(text)) return 'თბილისის შემოგარენი';
    if (/თბილის|tbilisi/i.test(text)) return 'თბილისი';
    if (/ბათუმ|batumi/i.test(text)) return 'ბათუმი';
    if (/ქუთაის|kutaisi/i.test(text)) return 'ქუთაისი';
    if (/რუსთავ|rustavi/i.test(text)) return 'რუსთავი';
    if (/ზუგდიდ|zugdidi/i.test(text)) return 'ზუგდიდი';
    if (/გორი|gori/i.test(text)) return 'გორი';
    if (/მცხეთ|mtskheta/i.test(text)) return 'მცხეთა';
    if (/ბაკურიან|bakuriani/i.test(text)) return 'ბაკურიანი';
    if (/გუდაურ|gudauri/i.test(text)) return 'გუდაური';
    return '';
  }

  function myHomeCityFromCoordinates(latitude, longitude) {
    const lat = Number(latitude);
    const lng = Number(longitude);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return '';
    if (lat >= 41.55 && lat <= 42.08 && lng >= 44.5 && lng <= 45.2) return 'თბილისი';
    if (lat >= 41.55 && lat <= 41.78 && lng >= 41.48 && lng <= 41.9) return 'ბათუმი';
    if (lat >= 42.1 && lat <= 42.4 && lng >= 42.55 && lng <= 42.95) return 'ქუთაისი';
    if (lat >= 41.45 && lat <= 41.65 && lng >= 44.7 && lng <= 45.15) return 'რუსთავი';
    return '';
  }

  function normalizeImageUrls(urls, listing = null, limit = 30) {
    if (typeof listing === 'number') {
      limit = listing;
      listing = null;
    }
    const isKorterSource = clean(listing?.source).toLowerCase() === 'korter.ge';
    const isVrSource = /^(?:vrgeorgia|vhome)\.ge$/i.test(clean(listing?.source));
    const map = new Map();
    for (let url of urls || []) {
      url = clean(url);
      if (!url || shouldSkipImageUrl(url)) continue;
      const vrKey = window.__SSLA_VR_PHOTO_KEY(url);
      if (isVrSource && !vrKey) continue;
      const isKnownHost = vrKey || /static-statements\.tnet\.ge|static\.ss\.ge|uploads|statements/i.test(url);
      const isKorterPropertyImage = isKorterSource && /storage\.googleapis\.com\/[^?#]*\/realty\//i.test(url);
      if (!isKnownHost && !isKorterPropertyImage) continue;
      const full = vrKey ? url : url.replace('_thumb.', '.');
      const key = vrKey ? 'vr-vhome/property/' + vrKey : imageDedupeKey(full);
      const current = map.get(key);
      if (!current || (!vrKey && imageQualityScore(full) > imageQualityScore(current))) map.set(key, full);
    }
    return Array.from(map.values()).slice(0, limit);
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

  function shouldSkipImageUrl(url) { return /authuser|avatar|logo|placeholder|no-image|icon|sprite|_blur(?=\.)|\/blur\/|google_map|nearby_places/i.test(clean(url)); }

  function normalizeListing(input) {
    const street = clean(input.street);
    const houseNumber = clean(input.houseNumber);
    const location = clean(input.location);
    const raw = input.raw && typeof input.raw === 'object' ? input.raw : {};
    const suppliedAddress = input.address && typeof input.address === 'object' ? input.address : {};
    const addressRaw = clean(suppliedAddress.raw || raw.addressRaw || [street, houseNumber].filter(Boolean).join(' '));
    const address = {
      ...suppliedAddress,
      raw: addressRaw,
      city: clean(suppliedAddress.city || location),
      sourceStreet: clean(suppliedAddress.sourceStreet || street),
      houseNumber: clean(suppliedAddress.houseNumber || houseNumber)
    };
    return { source: input.source || 'myhome.ge', sourceUrl: input.sourceUrl || location.href, sourceListingId: input.sourceListingId || '', propertyType: clean(input.propertyType), commercialType: clean(input.commercialType), dealType: clean(input.dealType), title: clean(input.title), description: clean(input.description), location, street, houseNumber, addressText: clean(input.addressText || addressRaw), address, latitude: num(input.latitude), longitude: num(input.longitude), priceGel: num(input.priceGel), priceUsd: num(input.priceUsd), houseAreaM2: num(input.houseAreaM2), landAreaM2: num(input.landAreaM2), kitchenAreaM2: num(input.kitchenAreaM2), rooms: num(input.rooms), bedrooms: num(input.bedrooms), bathrooms: num(input.bathrooms), floor: num(input.floor), totalFloors: num(input.totalFloors), balconyLoggiaCount: num(input.balconyLoggiaCount), buildingStatus: clean(input.buildingStatus), project: clean(input.project), renovation: clean(input.renovation), contactName: clean(input.contactName), contactPhone: clean(input.contactPhone), features: input.features && typeof input.features === 'object' ? input.features : {}, images: Array.isArray(input.images) ? input.images : [], raw }; }
  function num(value) { return value === undefined || value === null || value === '' ? null : Number(value); }
  function inferPropertyType(title) { return title.includes('სახლ') ? 'კერძო სახლი' : title.includes('აგარაკ') ? 'აგარაკი' : title.includes('მიწის') ? 'მიწის ნაკვეთი' : title.includes('კომერც') ? 'კომერციული ფართი' : title.includes('ბინა') ? 'ბინა' : ''; }
  function inferDealType(title) { return title.includes('ქირავდება დღიურად') ? 'ქირავდება დღიურად' : title.includes('ქირავდება') ? 'ქირავდება' : title.includes('გირავდება') ? 'გირავდება' : title.includes('იყიდება') ? 'იყიდება' : ''; }
  function metaContent(name) { return document.querySelector('meta[name="' + name + '"], meta[property="og:' + name + '"]')?.content || ''; }
  function firstMatch(text, regex) { return clean(String(text || '').match(regex)?.[1] || ''); }
  function numberFrom(text) { const n = Number(clean(text).replace(/[^\d.,]/g, '').replace(/,/g, '')); return Number.isFinite(n) && n > 0 ? n : null; }

  async function fillMyHomeFromDraft(event, auto) {
    const box = panel();
    if (box.dataset.filling) return;
    box.dataset.filling = '1';
    try {
      if (!isMyHomeCreatePage()) throw new Error('ჯერ გახსენი MyHome-ის განცხადების დამატების გვერდი.');
      if (myHomeNeedsLogin()) return showMyHomeLogin();
      const listing = await getDraft({box:panel(), status, auto, inspect:myHomeAutoState});
      if (!listing) throw new Error('Draft ვერ მოიძებნა. ჯერ SS/MyHome listing-ზე დააჭირე “განცხადების აღება”.');
      status('ვავსებ MyHome ფორმას...\n' + summary(listing));
      if (!await myHomeOptionsReady(listing)) {
        if (myHomeNeedsLogin()) return showMyHomeLogin();
        return status('MyHome: ქონების ან გარიგების ტიპის არჩევა ჯერ შეუძლებელია. ფორმა უცვლელია.', 'warning');
      }
      if (myHomeAutoState() === 'occupied') {
        const prices = [findInputByLabel('სრული ფასი'), findInputByLabel('კვ. ფასი')];
        if (auto || myHomePhotoState().count || window.__SSLA_DRAFT.hasValues(document.querySelector('main') || document,
            el => myHomeDefault(el) || prices.includes(el))) {
          return window.__SSLA_DRAFT.offerReplace(status, listing, myHomeAutoState, ref => fillMyHomeFromDraft(null, ref), auto);
        }
      }
      if (auto && (!await getDraft({auto}) || myHomeAutoState() !== 'ready')) return status('MyHome: ფორმა შეიცვალა. შევსება გამოტოვებულია.', 'warning');
      const result = await window.__SSLA_REVIEW(review => fillMyHome(listing, review));
      return window.__SSLA_LOG_UI.showResult(result, status, panel());
    } catch (error) { status('შეცდომა: ' + (error.message || error)); }
    finally { delete box.dataset.filling; }
  }

  function myHomeNeedsLogin() {
    return Array.from(document.querySelectorAll('article, [role="dialog"], [aria-modal="true"]')).some(el =>
      isVisibleForMyHomeClick(el) && /გაიარე[თ]? ავტორიზაცია|sign in to|log in to|войдите/i.test(clean(el.innerText)) &&
      Array.from(el.querySelectorAll('button, a')).some(b => isVisibleForMyHomeClick(b) &&
        /^(ავტორიზაცია|შესვლა|log in|sign in|войти)$/i.test(clean(b.innerText))));
  }

  function showMyHomeLogin() {
    status('MyHome: საჭიროა ავტორიზაცია. შედი ანგარიშში და ხელახლა დააჭირე ფორმის შევსებას. Draft შენახულია.', 'warning');
  }

  async function myHomeOptionsReady(listing) {
    const required = [['უძრავი ქონების ტიპი', mapPropertyType(listing.propertyType)], ['გარიგების ტიპი', mapDealType(listing.dealType)]];
    for (let i = 0; i < 25; i++) {
      if (myHomeNeedsLogin()) return false;
      if (required.every(([label, value]) => {
        const section = sectionByHeading(label);
        return section && Array.from(section.querySelectorAll('button, [role="button"], div, span, label')).some(el =>
          !el.closest('[disabled],[aria-disabled="true"]') && clean(el.innerText) === value && isVisibleForMyHomeClick(el));
      })) return true;
      await wait(200);
    }
    return false;
  }


  async function fillMyHome(listing, review) {
    const filled = [], skipped = [];
    const checks = [];
    function write(label, expected, find, {numeric=true, optional=false, retry=true} = {}) {
      if (expected == null || expected === '') return;
      const input = find();
      if (!input || input.disabled || input.readOnly) {
        if (!optional) skipped.push(label + ': ველი ვერ მოიძებნა ან გამორთულია');
        return;
      }
      writeMyHomeValue(input, expected);
      filled.push(label);
      // A remount can make the site's label fallback point at a sibling input.
      const identity = ['id', 'name', 'aria-label', 'placeholder'].find(key => clean(input.getAttribute(key)));
      const token = identity && input.getAttribute(identity);
      checks.push({label, expected, numeric, repair:retry ? writeMyHomeValue : null, find:() => {
        const current = find();
        if (current === input) return current;
        return identity && current?.tagName === input.tagName && current.getAttribute(identity) === token ? current : null;
      }});
    }
    const byLabels = (...labels) => () => labels.map(findInputByLabel).find(el => el && !el.disabled);
    const sourceUrls = normalizeImageUrls(Array.isArray(listing.images) ? listing.images : [], listing);
    const urls = sourceUrls.slice(0, 16);
    // Prepare files while the form resolves its address. Upload only after
    // checking the current draft and the freshly rendered gallery below.
    const pending = window.__SSLA_PHOTOS.prepareFiles(listing, urls)
      .catch(() => ({error:'ფოტოები: მომზადება ვერ მოხერხდა'}));
    const isCommercial = /კომერც/.test(clean(listing.propertyType) + ' ' + clean(listing.title));
    clickChip('უძრავი ქონების ტიპი', mapPropertyType(listing.propertyType), 'უძრავი ქონების ტიპი', filled, skipped);
    clickChip('გარიგების ტიპი', mapDealType(listing.dealType), 'გარიგების ტიპი', filled, skipped);
    await wait(450);
    if (isCommercial) clickCommercialStatus(mapMyHomeCommercialType(listing.commercialType || listing.title), filled, skipped);
    else {
      const myHomeStatus = mapStatus(listing.buildingStatus);
      if (myHomeStatus) clickChip('სტატუსი', myHomeStatus, 'სტატუსი', filled, skipped);
      else skipped.push('სტატუსი: წყაროდან მონაცემი ცარიელია');
    }
    const myHomeCondition = mapCondition(listing.renovation);
    if (myHomeCondition) clickChip('მდგომარეობა', myHomeCondition, 'მდგომარეობა', filled, skipped);
    else skipped.push('მდგომარეობა: წყაროდან ზუსტი შესაბამისობა ვერ განისაზღვრა');
    const inferredAddress = inferMyHomeAddress([listing.title, listing.description, listing.street].join(' '));
    const sourceStreet = clean(listing.street || inferredAddress.raw || inferredAddress.street);
    const myHomeStreetMapping = resolveMyHomeStreetAlias(sourceStreet);
    const myHomeStreet = clean(myHomeStreetMapping?.myhomeName || streetOnly(sourceStreet));
    const houseNumber = clean(listing.houseNumber || houseNumberFromStreet(sourceStreet) || inferredAddress.houseNumber);
    const city = myHomeCityForListing(listing, inferredAddress, myHomeStreetMapping);
    if (myHomeStreetMapping) {
      filled.push('MyHome შესაბამისობა: ' + sourceStreet + ' → ' + myHomeStreetMapping.myhomeName + ' (matched)');
    } else if (sourceStreet) {
      skipped.push('MyHome ქუჩა: შესაბამისობა ვერ მოიძებნა (' + sourceStreet + ')');
    }
    const cityFilled = city
      ? await fillAutocomplete('მდებარეობა', city, 'მდებარეობა', filled, skipped, { variants: [city], confirm: () => waitForMyHomeFieldEnabled('ქუჩა') })
      : (skipped.push('მდებარეობა: წყაროდან ქალაქი ვერ განისაზღვრა'), false);
    const streetEnabled = cityFilled && await waitForMyHomeFieldEnabled('ქუჩა');
    if (streetEnabled) {
      window.__SSLA_DRAFT.phase?.('street');
      const streetFilled = await fillMyHomeStreet(myHomeStreet, houseNumber, filled, skipped);
      window.__SSLA_DRAFT.phase?.('fields');
      if (streetFilled && await waitForMyHomeFieldEnabled('ქუჩის ნომერი')) {
        write('ქუჩის ნომერი', houseNumber, byLabels('ქუჩის ნომერი'), {numeric:false, retry:false});
      } else if (houseNumber) {
        skipped.push('ქუჩის ნომერი: ქუჩა ვერ დადასტურდა; ნომერი არ ჩაწერილა');
      }
    } else {
      if (myHomeStreet) skipped.push('ქუჩა: მდებარეობა ვერ დადასტურდა, ველი დაბლოკილია');
      if (houseNumber) skipped.push('ქუჩის ნომერი: მდებარეობა ვერ დადასტურდა, ველი დაბლოკილია');
    }
    const price = await fillMyHomeUsdPrice(listing, skipped);
    write('ფართი', listing.houseAreaM2, () => sectionByHeading('ფართი')?.querySelector('input:not([type="hidden"]):not([disabled])'));
    write('ეზოს / მიწის ფართი', listing.landAreaM2, byLabels('ეზოს ფართი', 'მიწის ფართი', 'ნაკვეთის ფართი'), {optional:true});
    clickChip('ოთახები', normalizeRooms(listing.rooms), 'ოთახები', filled, skipped);
    await wait(350);
    clickChipAny(['საძინებელი', 'საძინებლები'], normalizeRooms(listing.bedrooms), 'საძინებელი', filled, skipped);
    write('სართული', listing.floor, byLabels('სართული'));
    write('სართულიანობა', listing.totalFloors, byLabels('სართულები სულ', 'სართულების რაოდენობა', 'სართულიანობა', 'სულ სართული'));
    if (listing.project) await selectOptionalDropdownByLabel('პროექტის ტიპი', mapProject(listing.project), 'პროექტის ტიპი', filled);
    if (Number(listing.bathrooms) > 0) clickChip('სველი წერტილი', normalizeBathroom(listing.bathrooms), 'სველი წერტილი', filled, skipped);
    write('აივნის რაოდენობა', listing.balconyLoggiaCount, byLabels('აივნის რაოდენობა'));
    write('აღწერა', listing.description, () => {
      const inputs = [...document.querySelectorAll('textarea')].filter(el => el.offsetParent);
      return inputs.find(el => clean(el.placeholder || el.getAttribute('aria-label')).includes('დაწერეთ დამატებითი აღწერა')) ||
        (inputs.length === 1 ? inputs[0] : null);
    }, {numeric:false});
    const features = await clickMyHomeFeatures(listing, skipped);
    await setImages(listing, filled, skipped, {sourceUrls, urls, pending});
    checks.push(
      {label:'მდებარეობა', expected:city, find:byLabels('მდებარეობა'), matches:el => !!clean(el.value) && normalizeMyHomeCity(el.value) === normalizeMyHomeCity(city)},
      {label:'ქუჩა', expected:myHomeStreet, find:byLabels('ქუჩა'),
        matches:el => myHomeStreetOptionMatches(el.value, normalizeAutocompleteText(myHomeStreet))}
    );
    await review.verify({filled, skipped}, checks);
    for (const [label, option] of features) {
      if (myHomeFeatureSelected(myHomeFeatureControl(option))) filled.push(label + ': ' + option);
      else skipped.push(label + ': მონიშვნა ვერ დადასტურდა');
    }
    if (price && !verifyMyHomeUsdPrice(price) && !await window.__SSLA_WAIT_STABLE(() => verifyMyHomeUsdPrice(price), 2500, 250)) {
      skipped.push('შეცდომა: USD ფასი საბოლოო გადამოწმებაზე შეიცვალა; გადაამოწმეთ თანხა და ვალუტა');
    } else if (price) filled.push('ფასი: ' + price + ' USD');
    return { filled, skipped };
  }

  function myHomePricePrefix(input, controls) {
    // Prefixes belong to the amount itself, not the nearby currency switch.
    for (let node = input.parentElement, depth = 0; node && depth < 5; node = node.parentElement, depth++) {
      if (node.querySelectorAll('input').length !== 1) break;
      const label = clean(input.getAttribute('aria-label') || '');
      const symbols = [label, ...Array.from(node.querySelectorAll('span, label, div'))
        .filter(el => !el.children.length && !el.closest('button, [role="button"]') &&
          !controls?.usd.contains(el) && !controls?.gel.contains(el) && isVisibleForMyHomeClick(el))
        .map(el => clean(el.textContent))].filter(value => /^(?:\$|₾)$/.test(value));
      if (new Set(symbols).size === 1) return symbols[0];
    }
    return '';
  }

  function myHomePriceControls(input) {
    const toggle = input.closest('[data-test-id="add-statement-price-inputs"]')
      ?.querySelector('[data-test-id="add-statement-currency-toggle"]');
    for (let node = toggle || input.parentElement, depth = 0; node && depth < 8; node = toggle ? null : node.parentElement, depth++) {
      const choices = Array.from(node.querySelectorAll('button, [role="button"], label, span, div'))
        .filter(el => isVisibleForMyHomeClick(el) && /^(?:\$|₾)$/.test(clean(el.textContent)))
        .map(el => el.closest('button, [role="button"], label') ||
          (getComputedStyle(el).cursor === 'pointer' ? el : null))
        .filter(el => el && /^(?:\$|₾)$/.test(clean(el.textContent)));
      const usd = [...new Set(choices.filter(el => clean(el.textContent) === '$'))];
      const gel = [...new Set(choices.filter(el => clean(el.textContent) === '₾'))];
      if (usd.length === 1 && gel.length === 1 && usd[0].parentElement === gel[0].parentElement) {
        return { usd: usd[0], gel: gel[0], toggle };
      }
      if (usd.length > 1 || gel.length > 1) return null;
    }
    return null;
  }

  function myHomeSlidingCurrency({ usd, gel, toggle }) {
    if (!toggle) return null;
    const sliders = Array.from(usd.parentElement.children).filter(el =>
      el !== usd && el !== gel && el.classList.contains('absolute') && !clean(el.textContent));
    if (sliders.length !== 1) return null;
    // In the current form the green pill slides behind two transparent controls.
    const options = [usd, gel].filter(el => el.classList.contains('text-white'));
    if (options.length !== 1) return '';
    // In a background tab Chrome can freeze the transition at its GEL
    // coordinates. Read the explicit endpoint and selected label together.
    const pill = sliders[0].classList;
    const right = pill.contains('left-[calc(100%-40px)]');
    const left = pill.contains('left-0');
    if (document.hidden && (right || left)) {
      if (right === left || (right ? usd : gel) !== options[0]) return '';
      return clean(options[0].textContent);
    }
    const slider = sliders[0].getBoundingClientRect();
    const option = options[0].getBoundingClientRect();
    const offset = Math.abs(slider.left + slider.width / 2 - option.left - option.width / 2);
    return slider.width > 0 && offset < option.width / 4 ? clean(options[0].textContent) : '';
  }

  function myHomeCurrencySelected(control) {
    const radio = control.matches('input[type="radio"]') ? control : control.querySelector('input[type="radio"]');
    if (radio) return radio.checked;
    for (const attribute of ['aria-pressed', 'aria-checked', 'aria-selected', 'data-selected']) {
      const value = control.getAttribute(attribute);
      if (value === 'true' || value === 'false') return value === 'true';
    }
    if (control.matches('.active, .selected, [data-state="checked"], [data-state="on"], [data-state="active"]')) return true;
    // Some older layouts style the controls directly.
    const match = getComputedStyle(control).backgroundColor.match(/^rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)$/);
    if (!match) return false;
    const [red, green, blue] = match.slice(1, 4).map(Number);
    return Number(match[4] ?? 1) >= 0.8 && green >= 90 && green - red >= 30 && green - blue >= 20;
  }

  function myHomePriceCurrency(input) {
    if (!input) return '';
    const controls = myHomePriceControls(input);
    const prefix = myHomePricePrefix(input, controls);
    if (!controls) return prefix;
    const sliding = myHomeSlidingCurrency(controls);
    if (sliding !== null) return !prefix || prefix === sliding ? sliding : '';
    const usd = myHomeCurrencySelected(controls.usd);
    const gel = myHomeCurrencySelected(controls.gel);
    if (usd && gel) return '';
    if (!usd && !gel) return prefix;
    const selected = usd ? '$' : '₾';
    return !prefix || prefix === selected ? selected : '';
  }

  function writeMyHomeValue(input, value) {
    if (!input || input.disabled) return;
    setNativeValue(input, String(value));
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }

  function verifyMyHomeUsdPrice(amount) {
    const input = findInputByLabel('სრული ფასი');
    return !!input && myHomePriceCurrency(input) === '$' && Number(clean(input.value).replace(/[,\s]/g, '')) === amount;
  }

  async function fillMyHomeUsdPrice(listing, skipped) {
    const amount = Number(listing.priceUsd);
    if (!Number.isFinite(amount) || amount <= 0) {
      skipped.push('ფასი: წყაროს USD თანხა ვერ დადასტურდა; გამოტოვა');
      return null;
    }
    let input = findInputByLabel('სრული ფასი');
    if (!input || input.disabled) { skipped.push('ფასი: ველი ვერ მოიძებნა ან გამორთულია'); return null; }
    const previous = input.value;
    const currency = myHomePriceCurrency(input);
    if (clean(previous) && !currency) {
      skipped.push('ფასი: არსებული ვალუტა ვერ დადასტურდა; გამოტოვა');
      return null;
    }
    if (currency !== '$') {
      const usd = myHomePriceControls(input)?.usd;
      if (!usd) { skipped.push('ფასი: USD ვალუტა ვერ დადასტურდა; გამოტოვა'); return null; }
      // Leave the original amount in place until USD is confirmed. MyHome
      // may convert it on toggle; replace that conversion with the source USD.
      mouseClick(usd);
    }
    const confirmedUsd = await window.__SSLA_WAIT_STABLE(() => {
      const field = findInputByLabel('სრული ფასი');
      return field && !field.disabled && !field.readOnly && myHomePriceCurrency(field) === '$' && field;
    }, 4500, 200);
    if (!confirmedUsd) {
      input = findInputByLabel('სრული ფასი');
      if (input && !input.value && previous && currency && myHomePriceCurrency(input) === currency) {
        writeMyHomeValue(input, previous);
      }
      skipped.push('ფასი: USD ვალუტა ვერ დადასტურდა; გამოტოვა');
      return null;
    }
    input = confirmedUsd;
    const beforeWrite = input.value;
    writeMyHomeValue(input, amount);
    if (await window.__SSLA_WAIT_STABLE(() => verifyMyHomeUsdPrice(amount), 1200, 300)) return amount;
    input = findInputByLabel('სრული ფასი');
    if (input && !input.value && beforeWrite && myHomePriceCurrency(input) === '$') {
      writeMyHomeValue(input, beforeWrite);
    }
    skipped.push('შეცდომა: USD ფასი საბოლოო გადამოწმებაზე შეიცვალა; გადაამოწმეთ თანხა და ვალუტა');
    return null;
  }

  function mapPropertyType(v) { return mapText(v, {'ბინა':'ბინა','კერძო სახლი':'კერძო სახლი','აგარაკი':'აგარაკი','მიწის ნაკვეთი':'მიწის ნაკვეთი','კომერციული':'კომერციული ფართი','სასტუმრო':'სასტუმრო'}, 'ბინა'); }
  function mapDealType(v) { return mapText(v, {'იყიდება':'იყიდება','ქირავდება დღიურად':'ქირავდება დღიურად','ქირავდება':'ქირავდება','გირავდება':'გირავდება'}, 'იყიდება'); }
  function mapStatus(v) { const s = clean(v); if (/მშენებარე/.test(s)) return 'მშენებარე'; if (/ძველ/.test(s)) return 'ძველი აშენებული'; if (/ახალ/.test(s)) return 'ახალი აშენებული'; return ''; }
  function mapCondition(v) { const s = clean(v); if (s.includes('ახალი')) return 'ახალი გარემონტებული'; if (s.includes('ძველი')) return 'ძველი გარემონტებული'; if (s.includes('თეთრი')) return 'თეთრი კარკასი'; if (s.includes('შავი')) return 'შავი კარკასი'; if (s.includes('მწვანე')) return 'მწვანე კარკასი'; if (s.includes('სარემონტ')) return 'სარემონტო'; return ''; }
  function mapProject(v) { return mapText(v, {'არასტანდარტული':'არასტანდარტული','ჩეხური':'ჩეხური','ხრუშოვის':'ხრუშოვის','იტალიური':'იტალიური ეზო','დუპლექსი':'დუპლექსი','ტრიპლექსი':'ტრიპლექსი'}, 'არასტანდარტული'); }
  function mapText(value, table, fallback) { const s = clean(value); for (const [k, v] of Object.entries(table)) if (s.includes(k)) return v; return s || fallback; }
  function normalizeRooms(value) { if (value === undefined || value === null || value === '') return ''; const n = Number(value); return Number.isFinite(n) ? (n <= 0 ? '' : n >= 10 ? '10+' : String(n)) : clean(value); }
  function normalizeBathroom(value) { if (value === undefined || value === null || value === '') return ''; const n = Number(value); return Number.isFinite(n) ? (n <= 0 ? '' : n >= 3 ? '3+' : String(n)) : clean(value); }
  function inferCommercialType(text) { const value = clean(text); if (/საოფის|ოფის/.test(value)) return 'საოფისე ფართი'; if (/სავაჭრ|მაღაზ/.test(value)) return 'სავაჭრო ობიექტი'; if (/კვებ|კაფე|რესტორ/.test(value)) return 'კვების ობიექტი'; if (/გარაჟ|ავტოფარეხ/.test(value)) return 'გარაჟი'; if (/სარდაფ/.test(value)) return 'სარდაფი'; if (/საწყობ|სასაწყ/.test(value)) return 'სასაწყობე ფართი'; if (/საწარმო/.test(value)) return 'საწარმოო ფართი'; return ''; }
  function mapCommercialType(value) { const text = inferCommercialType(value) || clean(value); if (/საოფის/.test(text)) return 'საოფისე ფართი'; if (/სავაჭრ/.test(text)) return 'სავაჭრო ობიექტი'; if (/კვებ/.test(text)) return 'კვების ობიექტი'; if (/გარაჟ/.test(text)) return 'გარაჟი'; if (/სარდაფ/.test(text)) return 'სარდაფი'; if (/სასაწყ|საწყობ/.test(text)) return 'სასაწყობე ფართი'; if (/საწარმო/.test(text)) return 'საწარმოო ფართი'; return text; }
  function mapMyHomeCommercialType(value) { const text = inferCommercialType(value) || clean(value); if (/საოფის/.test(text)) return 'საოფისე'; if (/სავაჭრ/.test(text)) return 'სავაჭრო'; if (/კვებ/.test(text)) return 'კვების ობიექტი'; if (/გარაჟ/.test(text)) return 'ავტოფარეხი'; if (/სარდაფ/.test(text)) return 'სარდაფი'; if (/სასაწყ|საწყობ/.test(text)) return 'სასაწყობე'; if (/საწარმო/.test(text)) return 'საწარმოო'; return text; }
  function clickCommercialStatus(optionText, filled, skipped) {
    if (!optionText) return;
    const localFilled = [], localSkipped = [];
    clickChip('სტატუსი', optionText, 'კომერციული ფართის ტიპი', localFilled, localSkipped);
    if (localFilled.length) {
      filled.push(...localFilled);
      return;
    }
    const target = Array.from(document.querySelectorAll('label, span, div, button'))
      .filter((el) => isVisibleForMyHomeClick(el) && !el.closest('#myhome-listing-assistant') && clean(el.innerText || el.textContent) === optionText)
      .sort((a, b) => area(a) - area(b))[0];
    if (!target) return skipped.push('კომერციული ფართის ტიპი: ვარიანტი ვერ მოიძებნა (' + optionText + ')');
    mouseClick(target);
    filled.push('კომერციული ფართის ტიპი: ' + optionText);
  }
  function mapMyHomeFeature(label) {
    const text = clean(label);
    if (text === 'ელექტროობა') return 'ელექტროენერგია';
    if (text === 'ცენტ. გათბობა') return 'ცენტრალური გათბობა';
    if (text === 'კონდიციონერი') return 'კონდინციონერი';
    if (text === 'გარაჟი') return 'ავტოფარეხი';
    if (text === 'ტელევიზორი') return 'ტელევიზია';
    if (text === 'საკაბელო ტელევიზია') return 'ტელევიზია';
    return text;
  }
  function myHomeFeatureControl(option) {
    const root = document.querySelector('[data-test-id="add-statement-optional-features"]') ||
      sectionByHeading('დამატებითი ინფორმაცია') || document;
    const matches = [...root.querySelectorAll('.checkbox-button, label, [role="checkbox"], [role="radio"], button[type="button"]')]
      .filter(el => !el.closest('#myhome-listing-assistant') && isVisibleForMyHomeClick(el) &&
        clean(el.innerText) === option)
      .map(el => el.closest('.checkbox-button') || el);
    return new Set(matches).size === 1 ? matches[0] : null;
  }
  function myHomeFeatureSelected(el) {
    return !!el && (el.matches('[aria-checked="true"],[aria-pressed="true"],[data-state="checked"]') ||
      !!el.querySelector('input:checked') || el.classList.contains('myhome:luk-border-primary-col-green-100') ||
      el.classList.contains('luk-border-primary-col-blue-100'));
  }
  async function clickMyHomeFeatures(listing, skipped) {
    const features = new Map();
    for (const [label, enabled] of Object.entries(listing.features || {})) {
      if (!enabled || (label === 'აივანი' && Number(listing.balconyLoggiaCount) > 0)) continue;
      const option = mapMyHomeFeature(label);
      const control = myHomeFeatureControl(option);
      if (!control) {
        skipped.push(label + ': ზუსტი არჩევანი არ არის ან დამატებითი მონაცემია საჭირო; შესამოწმებელია');
        continue;
      }
      features.set(label, option);
      if (myHomeFeatureSelected(control)) continue;
      mouseClick(control);
      // MyHome rewrites the selected array on every click. Wait for its
      // render before changing the next item; never toggle an uncertain one twice.
      const end = performance.now() + 1600;
      while (!myHomeFeatureSelected(myHomeFeatureControl(option)) && performance.now() < end) {
        await wait(40);
      }
    }
    return features;
  }
  function streetOnly(v) { return normalizeStreetName(clean(v).replace(/ქ\.?$/,'ქ.').replace(/\s+\d+[\wა-ჰ-]*$/u, '').replace(/[,.]+$/g, '').replace(/\s+ქ$/,' ქ.')); }
  function houseNumberFromStreet(v) { return clean(v).match(/\s+(\d+[\wა-ჰ-]*)$/u)?.[1] || ''; }
  function normalizeStreetName(value) {
    let street = clean(value);
    if (!street) return '';
    const number = houseNumberFromStreet(street) || firstMatch(street, /\b(\d+[\wა-ჰ-]*)$/u);
    const myHomeMapping = resolveMyHomeStreetAlias(street);
    if (myHomeMapping?.myhomeName && canUseStreetAlias(street, myHomeMapping.myhomeName)) {
      let mappedStreet = clean(myHomeMapping.myhomeName);
      if (number && !houseNumberFromStreet(mappedStreet)) mappedStreet = clean(mappedStreet + ' ' + number);
      return mappedStreet;
    }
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
  function canUseStreetAlias(source, canonical) { return !isLaneStreet(source) || isLaneStreet(canonical); }
  function isLaneStreet(value) { return /შესახვევ|ჩიხ|lane/i.test(clean(value)); }
  function isVisibleForMyHomeClick(el) { const r = el.getBoundingClientRect(); if (r.width <= 0 || r.height <= 0) return false; const style = getComputedStyle(el); return style.display !== 'none' && style.visibility !== 'hidden' && style.opacity !== '0'; }
  function sectionByHeading(label) { const headings = Array.from(document.querySelectorAll('h1,h2,h3,p')).filter((el) => isVisibleForMyHomeClick(el) && clean(el.innerText || el.textContent).includes(label)); for (const h of headings) { let el = h; for (let i = 0; el && i < 6; i++, el = el.parentElement) { const text = clean(el.innerText || el.textContent); if (isVisibleForMyHomeClick(el) && text.includes(label) && el.querySelectorAll('input, textarea, button, [role="button"], div').length) return el; } } return null; }
  function clickChip(sectionLabel, optionText, label, filled, skipped) { if (!optionText) return; const section = sectionByHeading(sectionLabel) || document.body; const target = Array.from(section.querySelectorAll('button, [role="button"], div, span, label')).filter((el) => isVisibleForMyHomeClick(el) && !el.closest('#myhome-listing-assistant') && clean(el.innerText || el.textContent) === String(optionText)).sort((a, b) => area(a) - area(b))[0]; if (!target) return skipped.push(label + ': ვარიანტი ვერ მოიძებნა (' + optionText + ')'); target.scrollIntoView({ block: 'center', inline: 'center' }); mouseClick(target); filled.push(label + ': ' + optionText); }
  function clickChipAny(sectionLabels, optionText, label, filled, skipped) { if (!optionText) return; for (const sectionLabel of sectionLabels) { const localFilled = []; const localSkipped = []; clickChip(sectionLabel, optionText, label, localFilled, localSkipped); if (localFilled.length) { filled.push(...localFilled); return; } } skipped.push(label + ': ვარიანტი ვერ მოიძებნა (' + optionText + ')'); }
  async function selectDropdownByLabel(sectionLabel, optionText, label, filled, skipped) {
    if (!optionText) return;
    const section = sectionByHeading(sectionLabel);
    if (!section) return skipped.push(label + ': სექცია ვერ მოიძებნა');
    const dd = Array.from(section.querySelectorAll('.luk-custom-select, [class*="custom-select"], div,button,[role="button"]'))
      .filter((el) => el.offsetParent && !el.closest('#myhome-listing-assistant'))
      .filter((el) => clean(el.innerText || el.textContent).includes(sectionLabel) || clean(el.innerText || el.textContent).includes('აირჩიეთ') || clean(el.innerText || el.textContent).includes(optionText))
      .sort((a, b) => area(a) - area(b))[0];
    if (!dd) return skipped.push(label + ': dropdown ვერ მოიძებნა');
    dd.scrollIntoView({ block: 'center', inline: 'center' });
    mouseClick(dd);
    await wait(450);
    const option = findMyHomeDropdownOption(optionText);
    if (!option) return skipped.push(label + ': option ვერ მოიძებნა (' + optionText + ')');
    mouseClick(option);
    filled.push(label + ': ' + optionText);
    await wait(250);
  }

  async function selectOptionalDropdownByLabel(sectionLabel, optionText, label, filled) {
    if (!optionText) return;
    const section = sectionByHeading(sectionLabel);
    if (!section) return;
    const dd = Array.from(section.querySelectorAll('.luk-custom-select, [class*="custom-select"], div,button,[role="button"]'))
      .filter((el) => el.offsetParent && !el.closest('#myhome-listing-assistant'))
      .filter((el) => clean(el.innerText || el.textContent).includes(sectionLabel) || clean(el.innerText || el.textContent).includes('აირჩიეთ') || clean(el.innerText || el.textContent).includes(optionText))
      .sort((a, b) => area(a) - area(b))[0];
    if (!dd) return;
    dd.scrollIntoView({ block: 'center', inline: 'center' });
    mouseClick(dd);
    await wait(450);
    const option = findMyHomeDropdownOption(optionText);
    if (!option) {
      document.body.click();
      return;
    }
    mouseClick(option);
    filled.push(label + ': ' + optionText);
    await wait(250);
  }

  function openMyHomeSearch(input, query) {
    input.focus();
    // Inactive tabs can set activeElement without dispatching focusin.
    if (!document.hasFocus()) input.dispatchEvent(new FocusEvent('focusin', { bubbles:true }));
    input.click();
    setNativeValue(input, query);
    input.dispatchEvent(new InputEvent('input', { bubbles:true, data:query, inputType:'insertText' }));
    input.dispatchEvent(new Event('change', { bubbles:true }));
  }

  async function fillAutocomplete(label, value, niceLabel, filled, skipped, options = {}) {
    const input = findInputByLabel(label);
    if (!input || input.disabled) {
      skipped.push(niceLabel + ': ველი ვერ მოიძებნა ან disabled არის');
      return false;
    }
    if (!value) {
      skipped.push(niceLabel + ': მონაცემი ცარიელია');
      return false;
    }
    input.scrollIntoView({ block: 'center', inline: 'center' });
    const variants = Array.isArray(options.variants) && options.variants.length ? options.variants : autocompleteVariants(String(value));
    const queries = variants.map(clean).filter(Boolean);
    if (queries.length === 1 && !input.value) queries.push(queries[0]);
    let edited = false;
    const watch = event => { if (event.isTrusted) edited = true; };
    input.addEventListener('input', watch);
    try {
      for (const [index, variant] of queries.entries()) {
        if (index) {
          if (edited || !input.isConnected || clean(input.value) !== queries[index-1]) break;
          input.blur();
          await wait(100);
          if (edited || !input.isConnected || (input.value && clean(input.value) !== queries[index-1])) break;
        }
        openMyHomeSearch(input, variant);
        const option = await window.__SSLA_WAIT_STABLE(() => {
          if (!input.isConnected || clean(input.value) !== variant) return null;
          return options.findOption ? options.findOption(input, variant, String(value)) :
            findMyHomeAutocompleteOption(input, variant) || findMyHomeAutocompleteOption(input, String(value));
        }, 7500, 100);
        if (edited) break;
        if (option) {
          mouseClick(option);
          if (typeof options.confirm === 'function' && !(await options.confirm())) continue;
          if (normalizeAutocompleteText(findInputByLabel(label)?.value) !== normalizeAutocompleteText(value)) continue;
          filled.push(niceLabel + ': ' + value);
          return true;
        }
      }
    } finally {
      input.removeEventListener('input', watch);
    }
    skipped.push(niceLabel + ': ვარიანტი ვერ მოიძებნა/ვერ დადასტურდა (' + value + ')');
    return false;
  }

  async function waitForMyHomeFieldEnabled(label) {
    for (let attempt = 0; attempt < 12; attempt += 1) {
      const input = findInputByLabel(label);
      if (input && !input.disabled) return true;
      await wait(250);
    }
    return false;
  }

  async function fillMyHomeStreet(street, houseNumber, filled, skipped) {
    const input = findInputByLabel('ქუჩა');
    if (!input || input.disabled) {
      skipped.push('ქუჩა: ველი ვერ მოიძებნა ან disabled არის');
      return false;
    }
    if (!street) {
      skipped.push('ქუჩა: მონაცემი ცარიელია');
      return false;
    }
    input.scrollIntoView({ block: 'center', inline: 'center' });
    const field = input.closest('[data-test-id="add-statement-street-id"]');
    const variants = autocompleteVariants(street);
    const choices = () => Array.from(field?.querySelectorAll('li,[role="option"]') || [])
      .filter(isVisibleForMyHomeClick).map(myHomeStreetOptionLabel).join('\n');
    for (const [index,variant] of variants.entries()) {
      const before = choices();
      openMyHomeSearch(input, variant);
      let last = '', since = 0;
      const nextQuery = {};
      const option = await window.__SSLA_WAIT_STABLE(() => {
        if (!input.isConnected || clean(input.value) !== variant) return null;
        const match = findMyHomeStreetOption(input, variant, houseNumber);
        if (match) return match;
        // Advance only after a new, settled response for this search.
        // Keep the full timeout for stale, empty, slow or final responses.
        if (!field || index === variants.length-1) return null;
        const current = choices();
        if (current !== last) { last = current; since = performance.now(); }
        return current && current !== before && performance.now()-since >= 900 &&
          normalizeAutocompleteText(current).includes(normalizeAutocompleteText(variant)) ? nextQuery : null;
      }, 5000, 100);
      if (!input.isConnected || clean(input.value) !== variant) break;
      if (option === nextQuery) continue;
      if (option) {
        mouseClick(option);
        if (!await waitForMyHomeFieldEnabled('ქუჩის ნომერი') ||
            !myHomeStreetOptionMatches(findInputByLabel('ქუჩა')?.value, normalizeAutocompleteText(street))) break;
        filled.push('ქუჩა: ' + street);
        return true;
      }
    }
    const numberContext = houseNumber ? ' (ნომერი: ' + houseNumber + ')' : ' (ნომერი არ არის)';
    skipped.push('ქუჩა: ზუსტი MyHome ვარიანტი ვერ დადასტურდა' + numberContext);
    return false;
  }

  function findMyHomeStreetOption(input, street, houseNumber) {
    const wanted = normalizeAutocompleteText(street);
    if (!wanted) return null;
    const inputRect = input.getBoundingClientRect();
    const field = input.closest('[data-test-id="add-statement-street-id"]');
    const lists = Array.from((field || document).querySelectorAll('ul, [role="listbox"]'))
      .filter((el) => el.offsetParent && !el.closest('#myhome-listing-assistant'))
      .filter((el) => normalizeAutocompleteText(clean(el.innerText || el.textContent)).includes(wanted))
      .sort((a, b) => Math.abs(a.getBoundingClientRect().top - inputRect.bottom) - Math.abs(b.getBoundingClientRect().top - inputRect.bottom));
    const scope = lists[0] || field || document;
    const candidates = Array.from(scope.querySelectorAll('[role="option"], li, div, span'))
      .filter((el) => el.offsetParent && !el.closest('#myhome-listing-assistant'))
      .map((el) => ({ el, text: myHomeStreetOptionLabel(el) }))
      .filter(({ text }) => text && text.length <= 120 && myHomeStreetOptionMatches(text, wanted))
      .sort((left, right) => area(left.el) - area(right.el));
    const exact = candidates.find(({ text }) => normalizeAutocompleteText(text) === wanted);
    if (exact) return exact.el;
    if (!houseNumber) return null;
    return candidates.find(({ text }) => myHomeStreetNumberMatches(text, houseNumber))?.el || null;
  }

  function myHomeStreetOptionLabel(el) {
    return clean((el.innerText || el.textContent || '').split(/\n/)[0]);
  }

  function myHomeStreetOptionMatches(optionText, wanted) {
    const base = clean(optionText).replace(/\s*#\s*.*$/, '');
    return normalizeAutocompleteText(base) === wanted;
  }

  function myHomeStreetNumberMatches(optionText, houseNumber) {
    const source = clean(houseNumber).replace(/^#/, '');
    const sourceMatch = /^(\d+)([A-Za-zა-ჰ-]*)$/u.exec(source);
    if (!sourceMatch) return false;
    const sourceNumber = Number(sourceMatch[1]);
    const sourceSuffix = clean(sourceMatch[2]).toLowerCase();
    const rangeText = clean(optionText).match(/#\s*([^\n]+)/)?.[1] || '';
    for (const token of rangeText.split(',').map(clean).filter(Boolean)) {
      const range = /^(\d+)(?:\s*-\s*(\d+))?([A-Za-zა-ჰ-]*)$/u.exec(token);
      if (!range) continue;
      const start = Number(range[1]);
      const end = Number(range[2] || range[1]);
      const suffix = clean(range[3]).toLowerCase();
      if (sourceNumber >= start && sourceNumber <= end && (!sourceSuffix || !suffix || sourceSuffix === suffix)) return true;
    }
    return false;
  }
  function findMyHomeAutocompleteOption(input, text) {
    const value = clean(text).toLowerCase();
    const normalized = normalizeAutocompleteText(value);
    const field = input.closest('[data-test-id="add-statement-location-id"]');
    if (field) {
      // District rows also contain the city as a subtitle.
      const matches = [...field.querySelectorAll('li,[role="option"]')].filter(row =>
        isVisibleForMyHomeClick(row) &&
        normalizeAutocompleteText(row.querySelector('span')?.innerText || row.innerText) === normalized);
      return matches.length === 1 ? matches[0] : null;
    }
    const inputRect = input.getBoundingClientRect();
    const lists = Array.from(document.querySelectorAll('ul, [role="listbox"]'))
      .filter((el) => el.offsetParent && !el.closest('#myhome-listing-assistant'))
      .filter((el) => normalizeAutocompleteText(clean(el.innerText || el.textContent).toLowerCase()).includes(normalized))
      .sort((a, b) => Math.abs(a.getBoundingClientRect().top - inputRect.bottom) - Math.abs(b.getBoundingClientRect().top - inputRect.bottom));
    const scope = lists[0] || document;
    const options = Array.from(scope.querySelectorAll('[role="option"], li, div, span'))
      .filter((el) => el.offsetParent && !el.closest('#myhome-listing-assistant'))
      .filter((el) => {
        const t = clean(el.innerText || el.textContent).toLowerCase();
        const nt = normalizeAutocompleteText(t);
        return t && t.length <= 80 && (t === value || nt === normalized || t.startsWith(value + ' ') || nt.startsWith(normalized));
      })
      .sort((a, b) => area(a) - area(b));
    return options[0] || null;
  }
  function findMyHomeDropdownOption(text) {
    const value = clean(text).toLowerCase();
    const normalized = normalizeAutocompleteText(value);
    return Array.from(document.querySelectorAll('[role="option"], li, div, span'))
      .filter((el) => el.offsetParent && !el.closest('#myhome-listing-assistant'))
      .filter((el) => {
        const current = clean(el.innerText || el.textContent).toLowerCase();
        const normalizedCurrent = normalizeAutocompleteText(current);
        return current && current.length <= 100 && (current === value || normalizedCurrent === normalized || current.includes(value));
      })
      .sort((a, b) => area(a) - area(b))[0] || null;
  }

  function autocompleteVariants(value) {
    const raw = normalizeStreetName(value);
    const myHomeMatched = resolveMyHomeStreetAlias(value) || resolveMyHomeStreetAlias(raw);
    const legacyMatched = myHomeMatched ? null : resolveStreetAlias(raw);
    const preferred = myHomeMatched?.myhomeName || legacyMatched?.canonicalName || raw;
    const variants = [
      preferred,
      raw,
      ...englishStreetToGeorgianVariants(value),
      ...englishStreetToGeorgianVariants(raw),
      dropStreetFirstName(preferred),
      raw.replace(/\s+ქ\.?$/u, ' ქუჩა'),
      raw.replace(/\s+ქუჩა$/u, ' ქ.'),
      raw.replace(/\s+(?:ქ\.?|ქუჩა)$/u, ''),
      raw.replace(/[.,]+$/g, '')
    ].map(clean).filter(Boolean);
    for (const alias of myHomeMatched?.aliases || legacyMatched?.aliases || []) variants.push(clean(alias.value || alias));
    return Array.from(new Set(variants));
  }

  function addressDb() {
    return window.__SSLA_ADDRESS_DB || {};
  }

  function resolveMyHomeStreetAlias(value) {
    const db = addressDb();
    const mappings = Array.isArray(db.myhomeStreetMappings) ? db.myhomeStreetMappings : [];
    const lookup = db.myhomeStreetLookup || {};
    const typed = lookup.typed || {};
    const generic = lookup.generic || {};
    const variants = [clean(value), ...englishStreetToGeorgianVariants(value)].filter(Boolean);
    for (const variant of variants) {
      const key = myHomeAddressKey(variant);
      const typedIndex = typed[myHomeStreetType(variant) + '|' + key];
      if (Number.isInteger(typedIndex) && mappings[typedIndex]) return mappings[typedIndex];
      const genericIndex = generic[key];
      if (Number.isInteger(genericIndex) && mappings[genericIndex]) return mappings[genericIndex];
    }
    return null;
  }

  function myHomeAddressKey(value) {
    return clean(value).toLowerCase()
      .replace(/[.,;:()[\]{}"'`-]/g, ' ')
      .replace(/\b(?:street|st|avenue|ave|road|rd|lane|ln|square|sq|passage|alley|dead end)\b/gi, ' ')
      .replace(/(?:^|\s)(?:ქ|ქუჩა|გამზ|გამზირი|ჩიხი|ჩიხ|შეს|შესახვევი|გას|გასასვლელი|მოედანი|აღმართი)(?:\.|\s|$)/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function myHomeStreetType(value) {
    const text = clean(value).toLowerCase();
    if (/(?:^|\s)(?:ჩიხი|ჩიხ\.?)(?:\s|$)|\bdead end\b/u.test(text)) return 'dead_end';
    if (/(?:^|\s)(?:შესახვევი|შეს\.?)(?:\s|$)|\b(?:lane|turn)\b/u.test(text)) return 'lane';
    if (/(?:^|\s)(?:გასასვლელი|გას\.?)(?:\s|$)|\b(?:passage|alley)\b/u.test(text)) return 'passage';
    if (/(?:^|\s)(?:გამზირი|გამზ\.?)(?:\s|$)|\b(?:avenue|ave\.?)\b/u.test(text)) return 'avenue';
    if (/(?:^|\s)მოედანი(?:\s|$)|\b(?:square|sq\.?)\b/u.test(text)) return 'square';
    if (/(?:^|\s)(?:ქ\.?|ქუჩა)(?:\s|$)|\b(?:street|st\.?)\b/u.test(text)) return 'street';
    return 'other';
  }

  function resolveStreetAlias(value) {
    const needles = streetAliasNeedles(value);
    const db = addressDb();
    const sourceType = myHomeStreetType(value);
    const sourcePerson = streetPersonTokens(value);
    const records = [...(Array.isArray(db.knownAliases) ? db.knownAliases : []), ...(Array.isArray(db.canonicalNames) ? db.canonicalNames : [])];
    const matches = records.filter((item) => {
      const nameMatches = needles.includes(addressKey(item.canonicalName))
        || (item.aliases || []).some((alias) => streetAliasNeedles(alias.value).some((key) => needles.includes(key)));
      const conflictingPerson = (item.aliases || []).some((alias) => streetPersonConflicts(sourcePerson, streetPersonTokens(alias.value)));
      return nameMatches && !conflictingPerson && (sourceType === 'other' || myHomeStreetType(item.canonicalName) === sourceType);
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

  function normalizeAutocompleteText(value) {
    return clean(value).toLowerCase()
      .replace(/[.,]/g, ' ')
      .replace(/\b(?:ქ|ქუჩა|გამზ|გამზირი|გზატკეცილი)\b/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function clearMyHomeDefaultCoordinates(listing, skipped) {
    const place = clean([listing.location, listing.street, listing.title].join(' '));
    if (!place || /თბილის/.test(place)) return;
    const stale = new Set(['41.6934047', '44.7993241']);
    let cleared = 0;
    for (const input of Array.from(document.querySelectorAll('input:not([type="hidden"])'))) {
      if (stale.has(clean(input.value))) {
        setNativeValue(input, '');
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.dispatchEvent(new Event('change', { bubbles: true }));
        cleared++;
      }
    }
    if (cleared) skipped.push('მდებარეობის კოორდინატები: თბილისის default გასუფთავდა');
  }

  function findInputByLabel(label) { const direct = Array.from(document.querySelectorAll('input, textarea')).find((el) => el.offsetParent && !el.disabled && clean(el.getAttribute('aria-label') || el.placeholder) === label); if (direct) return direct; const labelled = Array.from(document.querySelectorAll('label')).find((el) => el.offsetParent && clean(el.innerText || el.textContent) === label); const byFor = labelled?.htmlFor ? document.getElementById(labelled.htmlFor) : null; if (byFor instanceof HTMLInputElement || byFor instanceof HTMLTextAreaElement) return byFor.disabled ? null : byFor; const box = labelled?.parentElement; const labelledInput = box?.querySelector('input:not([type="hidden"]):not([disabled]), textarea:not([disabled])'); if (labelledInput) return labelledInput; const candidates = Array.from(document.querySelectorAll('div')).filter((el) => el.offsetParent && clean(el.innerText || el.textContent).includes(label)).map((el) => ({ el, input: el.querySelector('input:not([type="hidden"]):not([disabled]), textarea:not([disabled])') })).filter((item) => item.input && clean(item.el.innerText || item.el.textContent).length <= 100).sort((a, b) => area(a.el) - area(b.el)); return candidates[0]?.input || null; }
  async function setImages(listing, filled, skipped, {sourceUrls, urls, pending}) {
    window.__SSLA_DRAFT.phase?.('photos');
    if (!urls.length) return skipped.push('ფოტოები: არ არის');
    if (myHomeNeedsLogin()) return skipped.push('ფოტოები: საჭიროა MyHome-ის ავტორიზაცია');
    const input = findFileInput();
    if (input) {
      if (myHomePhotoState().count) return skipped.push('ფოტოები: გალერეა ცარიელი არ არის; დუბლირების თავიდან ასაცილებლად ატვირთვა გამოტოვებულია');
      const dt = new DataTransfer();
      const {files, error} = await pending;
      if (error) return skipped.push(error);
      for (const file of files) dt.items.add(file);
      await window.__SSLA_DRAFT.assertCurrent(listing);
      const target = findFileInput();
      if (myHomeNeedsLogin() || !target || target.disabled || target.files?.length || myHomePhotoState().count) {
        return skipped.push('ფოტოები: MyHome-ის ფორმა შეიცვალა. ატვირთვა გამოტოვებულია');
      }
      target.files = dt.files;
      target.dispatchEvent(new Event('change', { bubbles: true }));
      let confirmed = false;
      const deadline = performance.now() + 30000;
      while (true) {
        if (myHomeNeedsLogin()) return skipped.push('ფოტოები: საჭიროა MyHome-ის ავტორიზაცია');
        const state = myHomePhotoState();
        if (state.count > dt.files.length || state.duplicates) break;
        if (state.count === dt.files.length && state.ready === state.count) { confirmed = true; break; }
        if (performance.now() >= deadline) break;
        await window.__SSLA_PHOTOS.waitForImage(target.closest('[data-test-id="add-statement-photo-upload"]') || document,500);
      }
      if (confirmed) filled.push('ფოტოები (' + dt.files.length + ')');
      else skipped.push('ფოტოები: გალერეაში ატვირთვა ვერ დადასტურდა (' + myHomePhotoState().ready + '/' + dt.files.length + '); ავტომატური გამეორება გამორთულია');
      if (sourceUrls.length > urls.length) skipped.push('ფოტოები: MyHome-ის 16-სურათიანი ლიმიტით გამოტოვებულია ' + (sourceUrls.length - urls.length));
      return;
    }
    return skipped.push('ფოტოები: input ვერ მოიძებნა');
  }
  function findFileInput() {
    const gallery = document.querySelector('[data-test-id="add-statement-photo-upload"]');
    const candidates = Array.from((gallery || document).querySelectorAll('input[type="file"]'))
      .filter(input => !input.disabled && input.multiple && (!input.accept || /image|\.jpe?g|\.png/i.test(input.accept)));
    if (candidates.length === 1) return candidates[0];
    const fallback = document.querySelectorAll('input[type="file"]');
    return !candidates.length && fallback.length === 1 && fallback[0].multiple && /image|\.jpe?g|\.png/i.test(fallback[0].accept) ? fallback[0] : null;
  }

  function myHomePhotoState() {
    const tiles = Array.from(document.querySelectorAll('[data-test-id="add-statement-photo-upload"] [aria-roledescription="sortable"]'));
    const images = tiles.map(tile => tile.querySelector('img'));
    const ready = images.filter(image => image?.complete && image.naturalWidth > 0 && /^https:/.test(image.src));
    const urls = ready.map(image => image.src.split(/[?#]/)[0]);
    return { count: tiles.length, ready: ready.length, duplicates: new Set(urls).size !== urls.length };
  }

  function dispatchFileDrop(input, files) {
    try {
      const dt = new DataTransfer();
      Array.from(files || []).forEach((file) => dt.items.add(file));
      for (const target of findFileDropTargets(input)) {
        for (const type of ['dragenter', 'dragover', 'drop']) {
          target.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: dt }));
        }
      }
    } catch {}
  }

  function dispatchFilePaste(input, files) {
    try {
      const dt = new DataTransfer();
      Array.from(files || []).forEach((file) => dt.items.add(file));
      for (const target of findFileDropTargets(input)) {
        target.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: dt }));
      }
    } catch {}
  }

  function findFileDropTargets(input) {
    const targets = new Set([input, input.closest('label'), input.closest('form'), input.closest('section'), input.parentElement, document.body].filter(Boolean));
    for (const el of Array.from(document.querySelectorAll('label, button, div, section')).filter(isVisibleForMyHomeClick)) {
      const text = clean(el.innerText || el.textContent);
      if (/ფოტო|სურათ|ატვირთ|upload|drag|drop/i.test(text) && area(el) > 400) targets.add(el);
    }
    return Array.from(targets);
  }

  function clickVisibleText(text, label, filled, skipped) { const target = Array.from(document.querySelectorAll('button, [role="button"], div, span')).filter((el) => el.offsetParent && clean(el.innerText || el.textContent) === text).sort((a,b)=>area(a)-area(b))[0]; if (!target) return skipped.push(label + ': ვერ მოიძებნა'); mouseClick(target); filled.push(label); }
  function setNativeValue(el, value) { const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype; const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set; setter ? setter.call(el, value) : (el.value = value); }
  function mouseClick(el) { el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, view: window })); el.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true, view: window })); el.click(); }
  function area(el) { const r = el.getBoundingClientRect(); return r.width * r.height; }
  panel();
  window.addEventListener('popstate', () => setTimeout(updateMyHomeButtonHints, 300));
  setInterval(updateMyHomeButtonHints, 1500);
  function myHomeDefault(el) {
    if (el.tagName !== 'INPUT' || el.type !== 'text') return false;
    const section = el.closest('[data-test-id]')?.getAttribute('data-test-id');
    if (section === 'add-statement-contact-phone') return true;
    if (el.getBoundingClientRect().width > 0) return false;
    const label = clean(el.parentElement?.textContent);
    return (section === 'add-statement-section-location' &&
        /^mainInformationSection:(latitude|longitude|duration)$/.test(label)) ||
      (section === 'add-statement-section-price-and-area' && label.startsWith('ფასი შეთანხმებით ფილდი დამალული'));
  }
  function myHomeAutoState() {
    if (myHomeNeedsLogin()) return 'login';
    if (!sectionByHeading('გარიგების ტიპი') || !sectionByHeading('უძრავი ქონების ტიპი')) return;
    if (myHomePhotoState().count || window.__SSLA_DRAFT.hasValues(document.querySelector('main') || document, myHomeDefault)) return 'occupied';
    return 'ready';
  }
  if (isMyHomeCreatePage()) window.__SSLA_DRAFT.autoFill(status, myHomeAutoState, auto => fillMyHomeFromDraft(null, auto));
})();
