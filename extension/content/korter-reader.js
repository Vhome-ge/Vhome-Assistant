// Vhome-Assistant | Copyright (C) 2026 Virtual Home (Vhome.ge)
// SPDX-License-Identifier: GPL-3.0-only
window.__SSLA_KORTER_READER = function ({
  clean, normalizeListing, normalizeImageUrls, extractFeatureFlags,
  inferPropertyType, inferCommercialType, inferDealType, meta, firstMatch, numberFrom,
  isKorter, isKorterCreate, extractVrAddress, inferBuildingStatus, inferVrRenovation
}) {
  let korterStateScript = '';
  let korterStateValue = null;

  function readKorterInitialState() {
    if (!isKorter) return null;
    for (const script of document.scripts) {
      const text = script.textContent || '';
      if (!text) continue;
      if (text === korterStateScript) return korterStateValue;
      const assignment = /\bwindow\.INITIAL_STATE\s*=\s*(?=\{)/.exec(text);
      if (!assignment) continue;
      const value = readStateObject(text, assignment.index + assignment[0].length);
      if (!value?.layoutLandingStore && !value?.buildingLandingStore) continue;
      korterStateScript = text;
      korterStateValue = value;
      return value;
    }
    return null;
  }

  function readStateObject(text, jsonStart) {
    let depth = 0;
    let inString = false;
    let escaped = false;
    let jsonEnd = -1;
    for (let index = jsonStart; index < text.length; index += 1) {
      const char = text[index];
      if (inString) {
        if (escaped) escaped = false;
        else if (char === '\\') escaped = true;
        else if (char === '"') inString = false;
        continue;
      }
      if (char === '"') inString = true;
      else if (char === '{') depth += 1;
      else if (char === '}' && --depth === 0) {
        jsonEnd = index + 1;
        break;
      }
    }
    if (jsonEnd < 0) return null;
    try { return JSON.parse(text.slice(jsonStart, jsonEnd)); } catch { return null; }
  }

  function korterListingStore() {
    return readKorterInitialState()?.layoutLandingStore || null;
  }

  function korterProjectStore() {
    return readKorterInitialState()?.buildingLandingStore || null;
  }

  function isKorterListingPage() {
    if (!isKorter || isKorterCreate()) return false;
    const store = korterListingStore();
    if (store?.objectType === 'realty' && store.layout && store.objectId) return true;
    return /\/\d{5,}\/?$/.test(location.pathname) && /განცხადების\s*ID\s*:\s*\d+/u.test(document.body?.innerText || '');
  }

  const isKorterProjectPage = () => {
    const store = korterProjectStore();
    return isKorter && !isKorterCreate() && Boolean(store?.buildingId && store?.main);
  };

  function extractKorterListing() {
    const store = korterListingStore();
    const layout = store?.layout;
    if (!isKorterListingPage() || !layout) {
      throw new Error('ჯერ გახსენი Korter-ის ინდივიდუალური განცხადება. პროექტის ან განცხადებების სიის გვერდიდან აღება არ ხდება.');
    }

    const building = store.building || {};
    const title = clean(document.querySelector('h1')?.innerText || store?.seoStore?.h1 || meta('og:title') || document.title).replace(/\s+\|\s+.*$/g, '');
    const description = clean(layout.description || '');
    const city = clean(building.city || building.geoObjects?.find((item) => item?.isMain)?.nominative);
    const districtFromKorter = clean(building.geoObjects?.find((item) => !item?.isMain)?.nominative);
    const rawAddress = clean(layout.address || building.address);
    const mappedAddress = mapKorterSourceAddress(rawAddress, city, districtFromKorter, layout.osmHouseId);
    const district = districtFromKorter || mappedAddress.district;

    const propertyLabel = clean([layout.propertyType?.name, layout.propertyType?.propertyTypeRoomCountLabel, layout.propertyCategory, layout.objectType, title].join(' '));
    const propertyType = inferPropertyType(propertyLabel);
    const commercialType = propertyType.includes('კომერც') ? inferCommercialType(propertyLabel + ' ' + description) : '';
    const isLand = /მიწ|ნაკვ|land/i.test(propertyLabel);
    const currency = normalizeKorterCurrency(layout.currency);
    const floorInfo = Array.isArray(layout.floorsByHouse) ? layout.floorsByHouse.find((item) => item?.floorNumbers?.length || item?.floorCount) : null;
    const floor = numberFrom(floorInfo?.floorNumbers?.[0]);
    const totalFloors = numberFrom(floorInfo?.floorCount);
    const featureText = clean([title, description, layout.hasBalcony ? 'აივანი' : '', layout.hasTerrace ? 'ტერასა' : '', layout.parking ? 'ავტოფარეხი' : ''].join(' '));
    const layoutImages = (layout.images || [])
      .map((image) => image?.mediaSrc?.default?.x2 || image?.mediaSrc?.default?.x1 || image?.mediaSrc?.mobile?.x2 || image?.mediaSrc?.mobile?.x1)
      .filter(Boolean);
    const images = normalizeImageUrls(layoutImages.length ? layoutImages : [meta('og:image')].filter(Boolean), { source: 'korter.ge' });

    return normalizeListing({
      source: 'korter.ge',
      sourceUrl: location.href,
      sourceListingId: store.objectId || firstMatch(location.pathname, /(\d{5,})\/?$/),
      propertyType,
      commercialType,
      dealType: korterSourceDealType(layout.section, title),
      title,
      description,
      region: city,
      location: city,
      district,
      street: mappedAddress.street,
      houseNumber: mappedAddress.houseNumber,
      addressText: mappedAddress.addressText,
      address: mappedAddress.address,
      latitude: store.map?.lat,
      longitude: store.map?.lng,
      currency,
      priceUsd: currency === 'USD' ? layout.price : Number(layout.priceUsd) > 0 ? Number(layout.priceUsd) : null,
      priceGel: currency === 'GEL' ? layout.price : null,
      houseAreaM2: isLand ? null : layout.area,
      landAreaM2: layout.landArea || (isLand ? layout.area : null),
      kitchenAreaM2: layout.kitchenArea,
      rooms: layout.roomCount,
      bedrooms: layout.bedroomCount,
      bathrooms: layout.bathroomCount,
      balconyLoggiaCount: numberFrom(firstMatch(description, /(?:^|[^\d])(\d{1,2})\s+აივანი/u)),
      floor,
      totalFloors,
      builtYear: layout.builtYear,
      buildingStatus: korterListingBuildingStatus(building) || inferBuildingStatus(title + ' ' + description),
      renovation: inferVrRenovation(title + ' ' + description),
      project: clean(building.name),
      features: extractFeatureFlags(featureText),
      images,
      raw: {
        extractedAt: new Date().toISOString(),
        extractor: 'korter-initial-state-0.2',
        objectType: store.objectType,
        propertyCategory: layout.propertyCategory,
        section: layout.section,
        osmHouseId: layout.osmHouseId || null,
        photoCount: images.length,
        ceilingHeight: layout.ceilingHeight || null,
        livingAreaM2: layout.livingArea || null,
        hasBalcony: Boolean(layout.hasBalcony),
        hasTerrace: Boolean(layout.hasTerrace)
      }
    });
  }

  function extractKorterProject() {
    const store = korterProjectStore();
    if (!isKorterProjectPage() || !store) throw new Error('Korter-ის პროექტის მონაცემები ვერ მოიძებნა.');

    const main = store.main || {};
    const availableUnit = korterProjectUnit(store.prices?.unitTypes);
    const city = clean(main.mainGeoObjectNominative);
    const districtFromKorter = clean(main.subLocality?.nominative || main.subLocality);
    const rawAddress = clean(main.address || store.houses?.houses?.[0]?.address);
    const mappedAddress = mapKorterSourceAddress(rawAddress, city, districtFromKorter, null);
    const district = mappedAddress.district;
    const title = clean(main.name || document.querySelector('h1')?.innerText || meta('og:title') || document.title).replace(/\s+\|\s+.*$/g, '');
    const fullDescription = plainTextFromHtml(store.description || readKorterInitialState()?.seoStore?.description || '');
    const description = fullDescription.length > 3500
      ? fullDescription.slice(0, 3497).replace(/\s+\S*$/u, '') + '...'
      : fullDescription;
    const attributesText = [...(store.attributes?.flat || []), ...(store.attributes?.house || [])]
      .map((item) => plainTextFromHtml(clean(item?.name) + ': ' + clean(item?.value)))
      .join(' ');
    const propertyLabel = clean([availableUnit?.propertyCategory, availableUnit?.propertyType, main.minPricePropertyTypeLabel, title].join(' '));
    const propertyType = inferPropertyType(propertyLabel);
    const commercialType = propertyType.includes('კომერც') ? inferCommercialType(propertyLabel + ' ' + description) : '';
    const currency = normalizeKorterCurrency(main.currency || readKorterInitialState()?.currencyStore?.currency);
    const price = availableUnit?.price?.minPrice || main.minPrice || null;
    const area = availableUnit?.area?.minArea || null;
    const house = (store.houses?.houses || []).find((item) => item?.salesStatus === 'available') || store.houses?.houses?.[0] || {};
    const galleryImages = (store.gallery?.images || [])
      .map((image) => image?.src || image?.mediaSrc?.default?.x2 || image?.mediaSrc?.default?.x1)
      .filter(Boolean);
    const projectFallbackImages = [readKorterInitialState()?.seoStore?.pageImage, meta('og:image')].filter(Boolean);
    const images = normalizeImageUrls(galleryImages.length ? galleryImages : projectFallbackImages, { source: 'korter.ge' });
    const featureText = clean([title, description, attributesText].join(' '));

    return normalizeListing({
      source: 'korter.ge',
      sourceUrl: location.href,
      sourceListingId: store.buildingId,
      propertyType,
      commercialType,
      dealType: 'იყიდება',
      title,
      description,
      region: city,
      location: city,
      district,
      street: mappedAddress.street,
      houseNumber: mappedAddress.houseNumber,
      addressText: mappedAddress.addressText,
      address: mappedAddress.address,
      latitude: store.map?.lat,
      longitude: store.map?.lng,
      currency,
      priceUsd: currency === 'USD' ? price : null,
      priceGel: currency === 'GEL' ? price : null,
      houseAreaM2: area,
      rooms: availableUnit?.roomCount,
      totalFloors: house.floorCount || numberFrom(firstMatch(attributesText, /სართულიანობა:\s*([\d.,]+)/u)),
      builtYear: house.endYear,
      buildingStatus: korterProjectBuildingStatus(main.constructionStatus),
      renovation: clean(main.renovation) || inferVrRenovation(attributesText + ' ' + description),
      project: title,
      features: extractFeatureFlags(featureText),
      images,
      raw: {
        extractedAt: new Date().toISOString(),
        extractor: 'korter-building-state-0.1',
        sourceKind: 'korter_project',
        buildingId: store.buildingId,
        developer: clean(main.developers?.[0]?.name),
        selectedUnitMode: availableUnit ? 'cheapest_available_unit_type' : 'project_only',
        minPricePerM2: availableUnit?.minPriceSqm || main.minPriceSqm || null,
        areaRange: availableUnit?.area || null,
        priceRange: availableUnit?.price || null,
        availableRoomTypes: (store.prices?.unitTypes || []).filter((unit) => !unit?.allSold).map((unit) => unit?.roomCount).filter(Boolean),
        constructionStatus: clean(main.constructionStatus),
        completionQuarter: house.endQuarter || null,
        completionYear: house.endYear || null,
        photoCount: images.length
      }
    });
  }

  function mapKorterSourceAddress(rawAddress, city, districtFromKorter, osmHouseId) {
    const addressForMapping = clean(rawAddress)
      .replace(/\s*\((?:ბლოკი|block|блок)[^)]*\)\s*$/iu, '')
      .replace(/\s+(?:ბლოკი|block|блок)\s+[^,]+$/iu, '');
    const mappedAddress = extractVrAddress([addressForMapping, city].filter(Boolean).join(', '), '', {structuredOnly:true});
    const district = districtFromKorter || mappedAddress.district;
    mappedAddress.district = district;
    mappedAddress.raw = rawAddress || mappedAddress.raw;
    mappedAddress.addressText = [city || mappedAddress.city, district, mappedAddress.street, mappedAddress.houseNumber].filter(Boolean).join(', ');
    mappedAddress.address = {
      ...(mappedAddress.address || {}),
      raw: rawAddress || mappedAddress.address?.raw || '',
      city: city || mappedAddress.address?.city || '',
      district,
      korterOsmHouseId: osmHouseId || null
    };
    return mappedAddress;
  }

  function korterProjectUnit(unitTypes) {
    const requestedRooms = numberFrom(new URLSearchParams(location.search).get('room_counts'));
    const available = (Array.isArray(unitTypes) ? unitTypes : []).filter((unit) => !unit?.allSold && unit?.price?.minPrice);
    const requested = requestedRooms ? available.filter((unit) => Number(unit.roomCount) === requestedRooms) : [];
    return (requested.length ? requested : available).sort((a, b) => Number(a.price?.minPrice || Infinity) - Number(b.price?.minPrice || Infinity))[0] || null;
  }

  function plainTextFromHtml(value) {
    const container = document.createElement('div');
    container.innerHTML = String(value || '');
    return clean(container.textContent || '');
  }

  function normalizeKorterCurrency(value) {
    const text = clean(value).toUpperCase();
    if (/\$|USD/.test(text)) return 'USD';
    if (/₾|GEL/.test(text)) return 'GEL';
    return text;
  }

  function korterProjectBuildingStatus(value) {
    const text = clean(value).toLowerCase();
    if (/ready|complete|finished|commission/.test(text)) return 'ახალი აშენებული';
    if (/construct|building|progress/.test(text)) return 'მშენებარე';
    return '';
  }

  function korterListingBuildingStatus(building) {
    const structured = korterProjectBuildingStatus(building.constructionStatus);
    if (structured) return structured;
    const heading = Array.from(document.querySelectorAll('h2')).find(el => clean(el.textContent) === 'სახლი და მდებარეობა');
    if (!heading) return '';
    const parts = [];
    for (let el = heading.nextElementSibling; el && !el.querySelector('h2') && el.tagName !== 'H2'; el = el.nextElementSibling) parts.push(el.textContent);
    const value = clean(parts.join(' '));
    if (/შენდება|მშენებარე/.test(value)) return 'მშენებარე';
    if (/ჩაბარებულია|აშენებულია/.test(value)) return 'ახალი აშენებული';
    return '';
  }

  function korterSourceDealType(section, title) {
    const value = clean(section).toLowerCase();
    if (/daily|short/.test(value)) return 'ქირავდება დღიურად';
    if (/rent|lease/.test(value)) return 'ქირავდება';
    return inferDealType(title);
  }

  return { isKorterListingPage, isKorterProjectPage, extractKorterListing, extractKorterProject };
};
