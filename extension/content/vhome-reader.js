// Vhome-Assistant | Copyright (C) 2026 Virtual Home (Vhome.ge)
// SPDX-License-Identifier: GPL-3.0-only
window.__SSLA_VHOME_READER = function ({
  clean, normalizeListing, normalizeImageUrls, extractFeatureFlags,
  inferPropertyType, inferCommercialType, inferDealType, meta, firstMatch, numberFrom,
  vrSourceDomain, streetOnly, houseNumberFromStreet, normalizeStreetName, addressDb,
  korterStreetType, addressKey, streetAliasNeedles, englishStreetToGeorgianVariants, phone, num
}) {
  function extractVrGeorgiaListing() {
    const schema = readVrListingSchema();
    const text = clean((document.querySelector('main') || document.body).innerText.split('Vhome-Assistant-')[0]);
    const listingText = vrListingText(text);
    const detailText = textBetween(listingText, 'დეტალური ინფორმაცია', 'კომფორტი და კომუნიკაციები') || listingText;
    const featureText = textBetween(listingText, 'კომფორტი და კომუნიკაციები', 'ადგილმდებარეობა');
    const headerText = textBetween(listingText, document.querySelector('h1')?.innerText || '', 'აღწერა') || listingText.slice(0, 1200);
    const title = clean(document.querySelector('h1')?.innerText || meta('og:title') || document.title).replace(/\s+\|\s+.*$/g, '');
    const description = vrDescription();
    const headerPrice = extractPrice(headerText || listingText);
    const offerPrice = Number(schema?.offers?.price);
    const offerCurrency = schema?.offers?.priceCurrency;
    const verifiedOffer = Number.isFinite(offerPrice) && offerPrice > 0;
    const priceUsd = verifiedOffer && offerCurrency === 'USD' ? offerPrice : headerPrice.currency === 'USD' ? headerPrice.value : null;
    const priceGel = verifiedOffer && offerCurrency === 'GEL' ? offerPrice : headerPrice.currency === 'GEL' ? headerPrice.value : null;
    const fullAddressLine = schema?.address?.streetAddress
      ? [schema.address.streetAddress, schema.address.addressLocality].filter(Boolean).join(', ')
      : extractVrFullAddressLine();
    const address = extractVrAddress(fullAddressLine || listingText || headerText, title);
    const topStats = extractVrTopStats(headerText);
    const floors = schema ? extractVrLabeledFloors(detailText) : extractFloors(detailText);
    const coords = extractCoordinates(listingText);
    const images = extractVrImages(listingText, schema);
    const propertyType = inferPropertyType(schema?.category || [title, detailText].join(' '));
    const commercialType = propertyType.includes('კომერც') ? inferCommercialType(title + ' ' + detailText) : '';
    const extractedArea = extractArea(detailText || headerText, propertyType) || topStats.area;
    const isLandListing = /მიწ|ნაკვ/.test(propertyType);
    return normalizeListing({
      source: vrSourceDomain,
      sourceUrl: location.href,
      sourceListingId: firstMatch(listingText, /ID:\s*(\d{4,})/i) || firstMatch(location.pathname, /(?:-|\/)(\d{4,})\/?$/) || firstMatch(location.href, /(\d{4,})/),
      propertyType,
      commercialType,
      dealType: inferDealType(title + ' ' + detailText),
      title,
      description,
      region: address.region,
      location: address.city || address.region,
      district: address.district,
      street: address.street,
      houseNumber: address.houseNumber,
      addressText: address.addressText,
      address: address.address,
      latitude: coords?.latitude,
      longitude: coords?.longitude,
      currency: priceUsd ? 'USD' : priceGel ? 'GEL' : '',
      priceUsd,
      priceGel,
      houseAreaM2: extractedArea,
      landAreaM2: extractVrLandArea(detailText, propertyType) || (isLandListing ? extractedArea : null),
      rooms: exactNumberAfter(detailText, 'ოთახები') || numberFrom(schema?.numberOfRooms) || (schema ? null : topStats.rooms),
      bedrooms: exactNumberAfter(detailText, 'საძინებლები') || exactNumberAfter(detailText, 'საძინებელი') || extractCount(description, ['საძინებელი', 'საძინებლები']) || topStats.bedrooms,
      bathrooms: exactNumberAfter(detailText, 'სველი წერტილი') || exactNumberAfter(detailText, 'აბაზანა'),
      floor: floors.floor || topStats.floor,
      totalFloors: floors.totalFloors || topStats.totalFloors,
      balconyLoggiaCount: exactNumberAfter(detailText, 'აივანი') || exactNumberAfter(detailText, 'ლოჯია'),
      builtYear: extractYearNear(detailText, ['აშენების წელი', 'მშენებლობის წელი']),
      renovationYear: extractYearNear(detailText, ['რემონტის წელი']),
      buildingStatus: inferBuildingStatus(title + ' ' + detailText + ' ' + description),
      renovation: inferVrRenovation(detailText + ' ' + description),
      project: clean(firstMatch(detailText, /პროექტი\s+([ა-ჰA-Za-z .-]{2,40})/u)),
      contactName: firstMatch(headerText, /([A-Zა-ჰ][A-Za-zა-ჰ]+(?:\s+[A-Zა-ჰ][A-Za-zა-ჰ]+)+)\s+🏢/) || '',
      contactPhone: firstMatch(headerText, /(\+?995[\s-]?\d[\d\s-]{7,})/) || firstMatch(listingText, /(?:ტელეფონი|დარეკეთ|phone)[:\s]*([+()\d\s-]{7,})/i),
      contactEmail: firstMatch(listingText, /([A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,})/i),
      features: extractFeatureFlags(featureText || detailText, Boolean(schema)),
      images,
      raw: {
        extractedAt: new Date().toISOString(),
        postedAt: schema?.datePosted || '',
        addressRaw: address.raw,
        addressLine: fullAddressLine,
        coordinatesRaw: coords?.raw || '',
        detailText,
        headerText,
        extractor: 'vr-vhome-baseline-0.2',
        photoCount: numberFrom(firstMatch(listingText, /ფოტოები\s*\((\d+)\)/u))
      }
    });
  }

  function vrListingText(text) {
    let source = clean(text);
    source = source.replace(/\s*მსგავსი ობიექტები[\s\S]*$/u, '');
    source = source.replace(/🔒\s*პირადი ჩანაწერები[\s\S]*?(?=დეტალური ინფორმაცია)/u, '');
    return clean(source);
  }

  function readVrListingSchema() {
    const currentPath = location.pathname.replace(/\/$/, '');
    const candidates = Array.from(document.querySelectorAll('script[type="application/ld+json"]')).flatMap((script) => {
      try {
        const data = JSON.parse(script.textContent);
        return Array.isArray(data) ? data : data?.['@graph'] || [data];
      } catch { return []; }
    });
    return candidates.find((item) => {
      if (![].concat(item?.['@type']).includes('RealEstateListing') || !item.url) return false;
      try {
        const url = new URL(item.url, location.href);
        return url.hostname.replace(/^www\./, '') === location.hostname.replace(/^www\./, '')
          && url.pathname.replace(/\/$/, '') === currentPath;
      } catch { return false; }
    }) || null;
  }

  function extractVrImages(listingText, schema) {
    const expectedCount = numberFrom(firstMatch(listingText, /ფოტოები\s*\((\d+)\)/u));
    // Desktop and mobile strips may render different URLs for the same slot.
    const slots = new Map();
    for (const img of (document.querySelector('main') || document).querySelectorAll('img[alt]')) {
      const index = Number(img.alt.match(/^Photo\s+(\d+)$/i)?.[1]);
      if (!index || (expectedCount && index > expectedCount)) continue;
      const url = img.currentSrc || img.src;
      if (!window.__SSLA_VR_PHOTO_KEY(url)) continue;
      if (!slots.has(index) || (!slots.get(index).naturalWidth && img.naturalWidth)) slots.set(index, img);
    }
    const gallery = [...slots.keys()].sort((a, b) => a - b).map(i => slots.get(i).currentSrc || slots.get(i).src);
    const schemaImages = [].concat(schema?.image || []).map((image) => typeof image === 'string' ? image : image?.contentUrl || image?.url);
    const urls = schema ? schemaImages : [
      ...Array.from(document.querySelectorAll('meta[property="og:image"], meta[name="twitter:image"]')).map((m) => m.content),
      ...Array.from(document.querySelectorAll('img')).map((img) => img.currentSrc || img.src)
    ];
    // Prefer the current gallery (including its watermarks) over metadata.
    const images = normalizeImageUrls(gallery.length ? gallery : urls, { source: vrSourceDomain });
    return expectedCount ? images.slice(0, expectedCount) : images;
  }

  function textBetween(text, start, end) {
    const source = clean(text);
    const from = start ? source.indexOf(clean(start)) : 0;
    if (from < 0) return '';
    const body = source.slice(from + clean(start).length);
    const to = end ? body.indexOf(clean(end)) : -1;
    return clean(to >= 0 ? body.slice(0, to) : body);
  }

  function vrDescription() {
    const pageText = vrListingText(clean(document.body.innerText || ''));
    const direct = textBetween(pageText, 'აღწერა', 'დეტალური ინფორმაცია');
    if (direct && direct.length >= 20) return direct;
    const candidates = Array.from(document.querySelectorAll('[class*="description"], [class*="Description"]'))
      .map((el) => clean(el.innerText || el.textContent))
      .filter((text) => text.length >= 20 && text.length <= 2200)
      .map(vrListingText)
      .filter((text) => !/SS \+ MyHome Assistant|პროგრესი|გამოქვეყნება|ფორმის გასუფთავება|მსგავსი ობიექტები|დეტალური ინფორმაცია|კომფორტი და კომუნიკაციები/.test(text))
      .sort((a, b) => b.length - a.length);
    return candidates[0] || '';
  }

  function extractPrice(text) {
    const source = clean(text);
    const usd = firstMatchAny(source, /(?:\$|USD|დოლარი)\s*([\d][\d\s,.]{2,})/i) || firstMatchAny(source, /(?:^|\s)([\d][\d\s,.]{2,})\s*(?:\$|USD|დოლარი)(?:\s|$)/i);
    const gel = firstMatchAny(source, /(?:₾|GEL|ლარი)\s*([\d][\d\s,.]{2,})/i) || firstMatchAny(source, /(?:^|\s)([\d][\d\s,.]{2,})\s*(?:₾|GEL|ლარი)(?:\s|$)/i);
    const usdNum = numberFrom(usd);
    if (usdNum) return { value: usdNum, currency: 'USD' };
    const gelNum = numberFrom(gel);
    if (gelNum) return { value: gelNum, currency: 'GEL' };
    return { value: null, currency: '' };
  }

  function extractVrAddress(text, title = '', {structuredOnly = false} = {}) {
    const source = clean(text);
    const addressSource = structuredOnly ? source : clean(vrAddressScopedText() || text);
    const region = firstKnown(source, ['თბილისი', 'აჭარა', 'იმერეთი', 'კახეთი', 'შიდა ქართლი', 'ქვემო ქართლი', 'სამეგრელო-ზემო სვანეთი', 'გურია', 'რაჭა-ლეჩხუმი', 'მცხეთა-მთიანეთი', 'სამცხე-ჯავახეთი', 'აფხაზეთი']);
    let city = firstKnown(source, ['თბილისი', 'ბათუმი', 'ქუთაისი', 'რუსთავი', 'გორი', 'ზუგდიდი', 'ბაკურიანი', 'გუდაური', 'მცხეთა']) || (region === 'თბილისი' ? 'თბილისი' : '');
    let district = firstKnown(source, ['ვერა', 'ვაკე', 'საბურთალო', 'ლისი', 'დიდი დიღომი', 'დიღომი', 'გლდანი', 'ვარკეთილი', 'ისანი', 'სამგორი', 'ნაძალადევი', 'ორთაჭალა', 'ჩუღურეთი', 'მთაწმინდა', 'ავლაბარი']);
    // A Korter project can list unrelated streets in nearby developments.
    let rawStreet = vrFullAddressCandidateFromText(text) ||
      (!structuredOnly && (vrAddressCandidateFromAnchor() || vrAddressCandidateFromPage())) || vrAddressCandidateFromText(addressSource);
    if (!rawStreet) rawStreet = firstMatch(addressSource, /(?:ქუჩა|მისამართი)[:\s]*([ა-ჰA-Za-z0-9 .'-]{3,80})/u);
    rawStreet = normalizeVrAddressLine(rawStreet, true);
    if (isBadVrStreet(rawStreet)) rawStreet = '';
    const parsed = parseVrFullAddress(rawStreet);
    if (parsed.city) city = parsed.city;
    const sourceStreet = parsed.street || streetOnly(rawStreet);
    const resolved = window.__SSLA_SS_ADDRESS.districtStreet(sourceStreet, city, district, title) ||
      resolveCanonicalAddressStreet(sourceStreet, city, district);
    const myHomeResolved = resolveMyHomeAddressStreet(sourceStreet);
    if (!city && resolved.city) city = resolved.city;
    if (!city && myHomeResolved?.city) city = myHomeResolved.city;
    if (!district && resolved.district) district = resolved.district;
    let street = sourceStreet || normalizeStreetName(rawStreet);
    if (isBadVrStreet(street)) street = '';
    const houseNumber = parsed.houseNumber || houseNumberFromStreet(street) || firstMatch(source, /(?:სახლის ნომერი|ნომერი)[:\s]*(\d+[\wა-ჰ-]*)/u);
    const onlyStreet = sourceStreet || streetOnly(street);
    const addressText = [city || region, district, onlyStreet, houseNumber].filter(Boolean).join(', ');
    const canonicalAddress = {
      raw: rawStreet || clean(text),
      city: city || region,
      district,
      sourceStreet: onlyStreet,
      houseNumber,
      ssStreet: resolved.ssStreet,
      ssStreetStatus: resolved.status,
      ssStreetConfidence: resolved.confidence,
      ssCity: resolved.city || '',
      myhomeStreet: myHomeResolved?.myhomeName || '',
      myhomeStreetStatus: myHomeResolved ? 'matched' : sourceStreet ? 'unmatched' : 'missing_source_street',
      myhomeStreetConfidence: myHomeResolved ? 1 : 0,
      myhomeCity: myHomeResolved?.city || '',
      ssFillText: [resolved.ssStreet || onlyStreet, houseNumber].filter(Boolean).join(' '),
      matchNote: resolved.note
    };
    return { region, city, district, street: onlyStreet, houseNumber, addressText, raw: rawStreet || street, address: canonicalAddress };
  }

  function extractVrFullAddressLine() {
    return vrAddressCandidateFromAnchor() || vrAddressCandidateFromPage();
  }

  function vrAddressScopedText() {
    const out = [];
    const lines = String(document.body?.innerText || '').split(/\n+/).map(clean).filter(Boolean);
    for (const line of lines) {
      if (/^(?:კოორდინატები|მსგავსი ობიექტები)/u.test(line)) break;
      if (/Leaflet|OpenStreetMap|contributors|არჩეული ლოკაცია/iu.test(line)) continue;
      out.push(line);
    }
    return out.join('\n');
  }

  function vrAddressCandidateFromAnchor() {
    const anchors = Array.from(document.querySelectorAll('a[href*="#property-map-section"], a[href*="property-map-section"]'));
    const suffix = /(?:ქუჩა|ქ\.|გამზირი|გამზ\.|ჩიხი|შესახვევი|Street|Avenue|Road|Lane|Square)/iu;
    for (const anchor of anchors) {
      const text = clean(anchor.innerText || anchor.textContent);
      if (!text || text.length > 120) continue;
      if (!suffix.test(text) && !/(?:თბილისი|ბათუმი|ქუთაისი|რუსთავი|გორი|ზუგდიდი|ბაკურიანი|გუდაური|მცხეთა)/u.test(text)) continue;
      const candidate = normalizeVrAddressLine(text);
      if (candidate && !isBadVrStreet(candidate)) return candidate;
    }
    return '';
  }

  function vrFullAddressCandidateFromText(text) {
    const value = clean(text);
    if (!value) return '';
    if (looksLikeVrAddressLine(value)) return value;
    return '';
  }

  function looksLikeVrAddressLine(value) {
    const line = clean(value);
    if (!line || line.length > 140) return false;
    if (!/(?:თბილისი|ბათუმი|ქუთაისი|რუსთავი|გორი|ზუგდიდი|ბაკურიანი|გუდაური|მცხეთა)(?:\s*$|,)/u.test(line)) return false;
    return /(?:ქუჩა|ქ\.|გამზირი|გამზ\.|ჩიხი|შესახვევი|Street|Avenue|Road|Lane|Square|\s+\d+[\wა-ჰ-]*\s*,)/iu.test(line);
  }

  function parseVrFullAddress(value) {
    let raw = clean(value);
    if (!raw) return { city: '', street: '', houseNumber: '' };
    const city = firstKnown(raw, ['თბილისი', 'ბათუმი', 'ქუთაისი', 'რუსთავი', 'გორი', 'ზუგდიდი', 'ბაკურიანი', 'გუდაური', 'მცხეთა']);
    const districts = new Set(['ვერა', 'ვაკე', 'საბურთალო', 'ლისი', 'დიდი დიღომი', 'დიღომი', 'გლდანი', 'ვარკეთილი', 'ისანი', 'სამგორი', 'ნაძალადევი', 'ორთაჭალა', 'ჩუღურეთი', 'მთაწმინდა', 'ავლაბარი']);
    const parts = raw.split(',').map(clean).filter(Boolean);
    if (city && parts[0] === city) {
      parts.shift();
      if (districts.has(parts[0])) parts.shift();
      raw = parts.join(', ');
    }
    if (city) raw = raw.replace(new RegExp('\\s*,\\s*' + city + '\\s*$', 'u'), '').trim();
    raw = raw.replace(/[,.]+$/g, '').trim();
    if (!raw || isBadVrStreet(raw)) return { city, street: '', houseNumber: '' };
    const building = raw.match(/\s+(\d+[\wა-ჰ-]*)\s+((?:კორპ\.?|კორპუსი|ბლოკი|block)\s*[\wა-ჰ-]+)$/iu);
    const houseNumber = building?.[1] || houseNumberFromStreet(raw);
    const street = clean((building ? raw.slice(0, building.index) : raw.replace(/\s+\d+[\wა-ჰ-]*$/u, '')).replace(/[,.]+$/g, ''));
    if (!street || isBadVrStreet(street)) return { city, street: '', houseNumber };
    return { city, street, houseNumber };
  }

  function resolveCanonicalAddressStreet(sourceStreet, city, district) {
    const street = clean(sourceStreet);
    if (!street) return { ssStreet: '', status: 'missing_source_street', confidence: 0, note: 'VR ქუჩა ვერ წაიკითხა.' };
    const needles = streetAliasNeedles(street);
    const db = addressDb();
    const aliases = Array.isArray(db.knownAliases) ? db.knownAliases : [];
    const kind = korterStreetType(street);
    const compatible = item => {
      const target = item.sites?.ss?.value || item.canonicalName;
      return (!city || !item.city || clean(city) === clean(item.city)) &&
        (!kind || kind === korterStreetType(target));
    };
    // Exact names must win before transliteration, which can flatten street types.
    const exact = aliases.filter(item => compatible(item) &&
      [item.canonicalName, ...(item.aliases || []).map(a => a.value)]
        .some(name => clean(name).toLowerCase() === street.toLowerCase()));
    if (exact.length === 1) {
      const alias = (exact[0].aliases || []).find(a => clean(a.value).toLowerCase() === street.toLowerCase());
      return addressResolution(exact[0], alias ? Number(alias.confidence) || 0.8 : 1, 'exact_typed_name');
    }
    if (exact.length > 1) return { ssStreet: '', status: 'ambiguous_candidates', confidence: 0, note: 'SS: რამდენიმე ზუსტი დამთხვევაა.' };
    for (const item of aliases) {
      if (!compatible(item)) continue;
      const canonicalKey = addressKey(item.canonicalName);
      if (needles.includes(canonicalKey)) {
        return addressResolution(item, 1, 'canonical_or_alias_exact');
      }
      const alias = (item.aliases || []).find((candidate) => streetAliasNeedles(candidate.value).some((key) => needles.includes(key)));
      if (alias) return addressResolution(item, Number(alias.confidence) || 0.8, alias.source || 'alias');
    }
    const canonical = (Array.isArray(db.canonicalNames) ? db.canonicalNames : []).find((item) => compatible(item) && needles.includes(addressKey(item.canonicalName)));
    if (canonical) return addressResolution(canonical, 1, 'ss_canonical_exact');
    const fuzzy = findCanonicalStreetCandidates(street, city, district);
    if (fuzzy.length === 1) {
      return {
        ssStreet: '',
        status: 'needs_review_candidate',
        confidence: 0,
        note: 'სავარაუდო SS კანდიდატია, მაგრამ ავტომატურად არ შეივსება: ' + fuzzy[0].canonicalName
      };
    }
    if (fuzzy.length > 1) {
      return {
        ssStreet: '',
        status: 'ambiguous_candidates',
        confidence: 0,
        note: 'SS-ში რამდენიმე მსგავსი ქუჩაა: ' + fuzzy.slice(0, 5).map((item) => item.canonicalName).join(' / ')
      };
    }
    return { ssStreet: '', status: 'unmatched', confidence: 0, note: 'SS ქუჩების სიაში შესაბამისობა ვერ მოიძებნა.' };
  }

  function addressResolution(item, confidence, source) {
    const ssStreet = clean(item?.sites?.ss?.value || item?.canonicalName);
    return {
      ssStreet,
      city: clean(item?.city),
      district: clean(item?.district),
      status: confidence >= 0.95 ? 'matched' : 'needs_review',
      confidence,
      note: source + (item?.status ? '; ' + item.status : '')
    };
  }

  function resolveMyHomeAddressStreet(value) {
    const db = addressDb();
    const mappings = Array.isArray(db.myhomeStreetMappings) ? db.myhomeStreetMappings : [];
    const typed = db.myhomeStreetLookup?.typed || {};
    const generic = db.myhomeStreetLookup?.generic || {};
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

  function findCanonicalStreetCandidates(sourceStreet, city, district) {
    const tokens = streetImportantAddressTokens(sourceStreet);
    if (!tokens.length) return [];
    const db = addressDb();
    const canonical = Array.isArray(db.canonicalNames) ? db.canonicalNames : [];
    const matches = canonical.filter((item) => {
      const key = addressKey(item.canonicalName);
      return tokens.some((token) => key.includes(token));
    });
    const sameCity = matches.filter((item) => !city || item.city === city);
    const sameDistrict = sameCity.filter((item) => district && item.district === district);
    return sameDistrict.length ? sameDistrict : sameCity.length ? sameCity : matches;
  }

  function streetImportantAddressTokens(value) {
    return clean(value)
      .replace(/\s+\d+[\wა-ჰ-]*$/u, '')
      .split(/\s+/)
      .map((token) => addressKey(token))
      .filter((token) => token.length >= 4 && !isStreetFuzzyStopToken(token));
  }

  function isStreetFuzzyStopToken(token) {
    return /^(?:ქ|ქუჩა|street|st|avenue|road|lane|square|შესახვევი|ჩიხი|გამზირი|irakli|iakob|revaz|akaki|alexander|archil|davit|david|giorgi|george|grigol|ilia|irakli|kote|lado|levan|mikhail|mikheil|niko|otar|petre|ramaz|shota|sandro|sergo|sulkhan|tamara|vazha|vakhtang|zurab|აკაკი|ალექსანდრე|არჩილ|გიორგი|დავით|ვაჟა|ვახტანგ|ზურაბ|თამარ|ილია|ირაკლი|იაკობ|კოტე|ლადო|ლევან|მიხეილ|ნიკო|ოთარ|პეტრე|რამაზ|რევაზ|სანდრო|სერგო|სოლომონ|სულხან|შოთა|ცოტნე)$/i.test(token);
  }

  function vrAddressCandidateFromPage() {
    const rawLines = String(document.body?.innerText || '').split(/\n+/).map(clean).filter(Boolean);
    const title = clean(document.querySelector('h1')?.innerText || '');
    const suffix = /(?:ქუჩა|ქ\.|გამზირი|გამზ\.|ჩიხი|შესახვევი|Street|Avenue|Road|Lane|Square)/iu;
    const blocked = /^(?:აღწერა|დეტალური ინფორმაცია|კომფორტი|ადგილმდებარეობა|მსგავსი ობიექტები|ID:|ფოტოები|\$|₾|Nana|Anri|ტელ:|კოორდინატები)/u;
    const out = [];
    for (const line of rawLines) {
      if (/^(?:კოორდინატები|მსგავსი ობიექტები)/u.test(line)) break;
      if (line === title || blocked.test(line) || line.length > 100 || line.length < 3 || !suffix.test(line)) continue;
      if (/Leaflet|OpenStreetMap|contributors|არჩეული ლოკაცია/iu.test(line)) continue;
      if (/მის\.:/u.test(line) && line.length > 70) continue;
      const candidate = normalizeVrAddressLine(line);
      if (!candidate || isBadVrStreet(candidate)) continue;
      out.push(candidate);
      if (out.length >= 5) break;
    }
    return out[0] || '';
  }

  function vrAddressCandidateFromText(text) {
    const suffix = /(?:ქუჩა|ქ\.|გამზირი|გამზ\.|ჩიხი|შესახვევი|Street|Avenue|Road|Lane|Square)/iu;
    const lines = String(text || '').split(/\n+/).map(clean).filter(Boolean);
    for (const line of lines) {
      if (!suffix.test(line)) continue;
      const direct = normalizeVrAddressLine(line);
      if (direct && !isBadVrStreet(direct)) return direct;
      const match = line.match(/^(?:.*?[,;|]\s*)?([ა-ჰA-Za-z0-9][ა-ჰA-Za-z0-9 .'-]{1,90}?(?:ქუჩა|ქ\.|გამზირი|გამზ\.|ჩიხი|შესახვევი|Street|Avenue|Road|Lane|Square)\s*\d*[ა-ჰA-Za-z0-9-]*)(?:\s*,|$)/iu);
      const candidate = normalizeVrAddressLine(match?.[1] || '');
      if (candidate && !isBadVrStreet(candidate)) return candidate;
    }
    return '';
  }

  function normalizeVrAddressLine(line, keepCity = false) {
    let value = clean(line)
      .replace(/^[,:\-\s]+/, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (!value) return '';
    if (!keepCity) value = value.replace(/\s*,\s*(?:თბილისი|ბათუმი|ქუთაისი|რუსთავი|გორი|ზუგდიდი|ბაკურიანი|გუდაური|მცხეთა)\s*$/u, '');
    value = value
      .replace(/[,.]+$/g, '')
      .trim();
    if (/^(?:მდებარეობა|მისამართი|ქუჩა)[:\s]+/u.test(value)) {
      value = value.replace(/^(?:მდებარეობა|მისამართი|ქუჩა)[:\s]+/u, '').trim();
    }
    return value;
  }

  function isBadVrStreet(street) {
    const value = clean(street);
    if (!value) return false;
    if (/Leaflet|OpenStreetMap|contributors|არჩეული ლოკაცია|კოორდინატები|მდებარეობა/iu.test(value)) return true;
    if (/^(?:თბილისი|ბათუმი|ქუთაისი|რუსთავი|გორი|ზუგდიდი|ბაკურიანი|გუდაური|მცხეთა)\s*,\s*[ა-ჰ]{1,2}(?:\s*,|\s+\d|$)/u.test(value)) return true;
    if (/^[ა-ჰ]{1,2}\s*,?\s*\d+[\wა-ჰ-]*$/u.test(value)) return true;
    if (/^[ა-ჰ]{1,2}\s+(?:[IVX]+|[0-9]+)?\s*(?:შესახვევი|ჩიხი)(?:\s|$)/iu.test(value)) return true;
    if (/^[ა-ჰ]{1,2}\s+(?:ქ\.?|ქუჩა)(?:\s|$)/iu.test(value)) return true;
    return value.length < 3 || /^[ა-ჰ]{1,2}$/u.test(value);
  }

  function extractVrTopStats(text) {
    const source = clean(text);
    const match = source.match(/([\d.,]+)\s*მ²\s+(\d+)\s*\/\s*(\d+)\s+(\d+)(?:\s+(\d+))?/);
    if (!match) return {};
    return {
      area: numberFrom(match[1]),
      floor: numberFrom(match[2]),
      totalFloors: numberFrom(match[3]),
      rooms: numberFrom(match[4]),
      bedrooms: numberFrom(match[5])
    };
  }

  function firstKnown(text, values) {
    const source = clean(text);
    return values.find((value) => {
      const escaped = value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      return new RegExp('(^|[^ა-ჰA-Za-z])' + escaped + '([^ა-ჰA-Za-z]|$)', 'u').test(source);
    }) || '';
  }

  function firstMatchAny(text, regex) {
    const match = clean(text).match(regex);
    if (!match) return '';
    return clean(match.slice(1).find(Boolean) || '');
  }

  function extractCoordinates(text) {
    const source = clean(text);
    const patterns = [
      /კოორდინატები[:\s]*([-+]?\d{1,2}\.\d{3,})[,;\s]+([-+]?\d{1,2}\.\d{3,})/,
      /"lat(?:itude)?"\s*:\s*"?([-+]?\d{1,2}\.\d{3,})"?[\s\S]{0,80}"(?:lng|lon|longitude)"\s*:\s*"?([-+]?\d{1,2}\.\d{3,})"?/i,
      /"(?:lng|lon|longitude)"\s*:\s*"?([-+]?\d{1,2}\.\d{3,})"?[\s\S]{0,80}"lat(?:itude)?"\s*:\s*"?([-+]?\d{1,2}\.\d{3,})"?/i,
      /(?:coordinates|coord)[^[]*\[\s*([-+]?\d{1,2}\.\d{3,})\s*,\s*([-+]?\d{1,2}\.\d{3,})\s*\]/i,
      /@([-+]?\d{1,2}\.\d{3,}),([-+]?\d{1,2}\.\d{3,})/
    ];
    for (let i = 0; i < patterns.length; i++) {
      const match = source.match(patterns[i]);
      if (!match) continue;
      let a = Number(match[1]);
      let b = Number(match[2]);
      if (i === 2 || (a >= 39 && a <= 47.9 && b >= 35 && b <= 43.9)) [a, b] = [b, a];
      if (validGeorgiaCoordinates(a, b)) return { latitude: a, longitude: b, raw: match[0] };
    }
    return null;
  }

  function validGeorgiaCoordinates(latitude, longitude) {
    return Number.isFinite(latitude) && Number.isFinite(longitude) && latitude >= 35 && latitude <= 43.9 && longitude >= 39 && longitude <= 47.9;
  }

  function extractArea(text, propertyType) {
    const source = clean(text);
    const labeled = firstNumberNear(source, ['სახლის ფართობი', 'სრული ფართი', 'ფართობი', 'ფართი']);
    if (labeled) return labeled;
    return numberFrom(firstMatch(source, /([\d.,]+)\s*(?:კვ\.?\s*მ|მ²)/i));
  }

  function extractLandArea(text) {
    const source = clean(text);
    return firstNumberNear(source, ['მიწის ფართობი', 'ეზოს ფართი', 'ნაკვეთის ფართობი', 'მიწის ნაკვეთი'])
      || num(firstMatch(source, /მიწის\s+ნაკვეთი\s*[:\-]?\s*(\d+(?:[.,]\d+)?)\s*(?:მ²|მ2|კვ\.?\s*მ)/iu))
      || num(firstMatch(source, /ნაკვეთი\s*[:\-]?\s*(\d+(?:[.,]\d+)?)\s*(?:მ²|მ2|კვ\.?\s*მ)/iu));
  }

  function extractVrLandArea(text, propertyType) {
    const explicit = extractLandArea(text);
    if (explicit) return explicit;
    if (!/სახლ|აგარაკ/i.test(clean(propertyType))) return null;
    const source = clean(text);
    if (!/სახლის ფართობი/u.test(source)) return null;
    return firstNumberNear(source, ['სრული ფართი', 'ფართი']);
  }

  function inferBuildingStatus(text) {
    const source = clean(text);
    const labeled = clean(source.match(/(?:აშენების|მშენებლობის)\s+სტატუსი\s+(ახალ(?:ი)?\s*აშენ(?:ებული)?|ძველ(?:ი)?\s*აშენ(?:ებული)?|მშენებარე)/u)?.[1] || '');
    const candidate = labeled || source;
    if (/მშენებარე/u.test(candidate)) return 'მშენებარე';
    if (/ძველ(?:ი)?\s*აშენ/u.test(candidate)) return 'ძველი აშენებული';
    if (/ახალ(?:ი)?\s*აშენ/u.test(candidate)) return 'ახალი აშენებული';
    return '';
  }

  function inferVrRenovation(text) {
    const source = clean(text);
    if (/თეთრი\s+კარკასი/u.test(source)) return 'თეთრი კარკასი';
    if (/შავი\s+კარკასი/u.test(source)) return 'შავი კარკასი';
    if (/მწვანე\s+კარკასი/u.test(source)) return 'მწვანე კარკასი';
    if (/სარემონტ/u.test(source)) return 'სარემონტო';
    if (/ძველ(?:ი)?\s+(?:რემონტ|გარემონტ)/u.test(source)) return 'ძველი გარემონტებული';
    if (/ახალ(?:ი)?\s+(?:რემონტ|გარემონტ|შენებულ|აშენ)|გარემონტ/u.test(source)) return 'ახალი გარემონტებული';
    return '';
  }

  function extractCount(text, labels) {
    return firstNumberNear(clean(text), labels);
  }

  function exactNumberAfter(text, label) {
    const escaped = clean(label).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return numberFrom(firstMatch(clean(text), new RegExp(escaped + '\\s+([\\d.,]+)', 'i')));
  }

  function firstNumberNear(text, labels) {
    const source = clean(text);
    for (const label of labels) {
      const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const after = numberFrom(firstMatch(source, new RegExp(escaped + '[^\\d]{0,40}([\\d.,]+)', 'i')));
      if (after) return after;
      const before = numberFrom(firstMatch(source, new RegExp('([\\d.,]+)[^\\d]{0,25}' + escaped, 'i')));
      if (before) return before;
    }
    return null;
  }

  function extractFloors(text) {
    const source = clean(text);
    const slash = source.match(/(\d+)\s*\/\s*(\d+)/);
    if (slash) return { floor: numberFrom(slash[1]), totalFloors: numberFrom(slash[2]) };
    return {
      floor: firstNumberNear(source, ['რომელ სართულზეა', 'სართული']),
      totalFloors: firstNumberNear(source, ['სულ სართულები', 'სართულების რაოდენობა', 'სართულიანობა'])
    };
  }

  function extractVrLabeledFloors(text) {
    const pair = clean(text).match(/(?:^|\s)სართული\s+(-?\d+)\s*\/\s*(\d+)/u);
    if (pair) return { floor: Number(pair[1]), totalFloors: Number(pair[2]) };
    return {
      floor: exactNumberAfter(text, 'სართული'),
      totalFloors: exactNumberAfter(text, 'სართულიანობა') || exactNumberAfter(text, 'სართულების რაოდენობა') || exactNumberAfter(text, 'სულ სართულები')
    };
  }

  function extractYearNear(text, labels) {
    const source = clean(text);
    for (const label of labels) {
      const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const year = Number(firstMatch(source, new RegExp(escaped + '[^\\d]{0,40}((?:19|20)\\d{2})', 'i')));
      if (Number.isFinite(year) && year >= 1900 && year <= 2100) return year;
    }
    return null;
  }

  return { extractVrGeorgiaListing, readVrListingSchema, extractVrAddress, resolveCanonicalAddressStreet, inferBuildingStatus, inferVrRenovation };
};
