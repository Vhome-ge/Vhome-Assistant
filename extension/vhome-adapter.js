// Vhome-Assistant | Copyright (C) 2026 Virtual Home (Vhome.ge)
// SPDX-License-Identifier: GPL-3.0-only
(() => {
  if (!/(^|\.)(vhome|vrgeorgia)\.ge$/.test(location.hostname)) return;
  const text = value => String(value ?? '').replace(/\s+/g, ' ').trim();
  const key = value => text(value).replace(/^[^\p{L}\p{N}]+/u, '').replace(/\s*\*\s*$/, '').trim();
  // VHome keeps several currently visible controls inside aria-hidden wrappers.
  // Geometry, not that accessibility attribute, is the reliable signal here.
  const visible = el => !!el?.getClientRects().length && getComputedStyle(el).display !== 'none' && getComputedStyle(el).visibility !== 'hidden';
  const pause = ms => window.__SSLA_WAIT?.(ms) ?? new Promise(resolve => setTimeout(resolve, ms));
  const present = value => value !== null && value !== undefined && value !== '';
  const selected = el => el?.checked || el?.getAttribute('aria-pressed') === 'true' || el?.getAttribute('aria-checked') === 'true' || el?.getAttribute('data-state') === 'checked' || /(?:(?:bg|border|ring)-(?:blue|green|cyan|orange|purple|emerald|indigo)-(?:400|500|600|700))/.test(el?.className || '') || /\b(?:is-active|is-selected|selected)\b/.test(el?.className || '');

  async function until(read, timeout = 2500) {
    const end = Date.now() + timeout;
    do { const result = read(); if (result) return result; await pause(100); } while (Date.now() < end);
    return null;
  }

  function fieldGroup(root, aliases) {
    const labels = [...root.querySelectorAll('label,p,span,div')].filter(visible)
      .filter(el => aliases.some(alias => key(el.textContent) === alias || key(el.textContent).startsWith(alias + ' (')))
      .sort((a, b) => a.textContent.length - b.textContent.length);
    for (const label of labels) {
      for (let node = label; node && node !== root.parentElement; node = node.parentElement) {
        const controls = [...node.querySelectorAll('input:not([type="hidden"]):not([type="file"]),textarea,select')].filter(visible);
        if (controls.length === 1) return { node, control: controls[0] };
        if (controls.length > 1) break;
      }
    }
    return null;
  }

  function choiceGroup(root, label) {
    const labels = [...root.querySelectorAll('label,h4,p,span,div')].filter(visible)
      .filter(el => key(el.textContent) === label || key(el.textContent).startsWith(label + ' ('))
      .sort((a,b) => a.textContent.length - b.textContent.length);
    for (const el of labels) {
      for (let node = el.parentElement; node && node !== root.parentElement; node = node.parentElement) {
        if (node.querySelector('button,input[type="radio"]')) return node;
      }
    }
    return null;
  }

  function sectionRoot(button, main) {
    let node = button.parentElement;
    while (node && node !== main && node.querySelectorAll('h3').length > 1) node = node.parentElement;
    return node || main;
  }

  function sameChoice(element, value) {
    const target = text(value);
    const actual = text(element.textContent || element.value);
    return /^[\$₾]$/.test(target) ? actual === target : key(actual) === target;
  }

  function setValue(el, value, { keepFocus = false } = {}) {
    const proto = el.tagName === 'SELECT' ? HTMLSelectElement.prototype : el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    el.focus();
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, String(value));
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    // VHome removes the map autocomplete popup as soon as this input blurs.
    // Form fields retain the old behavior; the map search opts in to focus.
    if (!keepFocus) el.blur();
  }

  function activate(el) {
    if (!el) return;
    el.scrollIntoView?.({ block: 'center', inline: 'nearest' });
    el.focus?.({ preventScroll: true });
    const options = { bubbles: true, cancelable: true, view: window, pointerType: 'mouse', isPrimary: true };
    const Pointer = window.PointerEvent || MouseEvent;
    el.dispatchEvent(new Pointer('pointerover', options));
    el.dispatchEvent(new Pointer('pointerenter', options));
    el.dispatchEvent(new Pointer('pointerdown', options));
    el.dispatchEvent(new MouseEvent('mousedown', options));
    el.dispatchEvent(new Pointer('pointerup', options));
    el.dispatchEvent(new MouseEvent('mouseup', options));
    el.click();
  }

  function sameValue(actual, expected) {
    const a = text(actual), b = text(expected);
    if (a === b) return true;
    // VHome displays numbers such as 163500 as 163,500 after React reformats them.
    if (/^[\d\s,.'-]+$/.test(a) && /^[\d\s,.'-]+$/.test(b)) {
      const number = value => Number(value.replace(/[\s,']/g, ''));
      return Number.isFinite(number(a)) && number(a) === number(b);
    }
    return false;
  }

  function priceOf(listing) {
    const amount = Number(listing.priceUsd);
    return Number.isFinite(amount) && amount > 0 ? { currency: '$', amount } : null;
  }

  async function confirmField(root, aliases, expected) {
    // A detached input can retain the requested value even after React
    // replaces it with an empty one. Verify only the live control.
    return window.__SSLA_WAIT_STABLE(() => {
      const field = fieldGroup(root, aliases)?.control;
      return field?.isConnected && sameValue(field.value, expected) && field;
    }, 900, 150);
  }

  function propertyOf(listing) {
    const type = text(listing.propertyType);
    if (/ბინა/.test(type)) return 'ბინა';
    if (/კომერც/.test(type)) return 'კომერციული';
    if (/აგარაკ/.test(type)) return 'აგარაკი';
    if (/მიწ|ნაკვ/.test(type)) return 'მიწა';
    if (/სახლ/.test(type)) return 'კერძო სახლი';
    if (/გარაჟ|ავტოფარეხ/.test(type)) return 'ავტოფარეხი';
    if (/სასტუმრ/.test(type)) return 'სასტუმრო';
    return type;
  }

  async function fill(listing, media, review) {
    const main = document.querySelector('main');
    if (!main || !location.pathname.startsWith('/upload')) throw new Error('VHome: ატვირთვის ფორმა ვერ მოიძებნა');
    const filled = [], skipped = [], fields = [];
    // Opening the next accordion can unmount the current fields.
    const checks = [];
    async function reviewSection() {
      await review.verify({filled, skipped, fields}, checks.splice(0));
    }
    function record(name, expected, actual, ok, detail = '') {
      fields.push({ field: name, expected, actual, status: ok ? 'confirmed' : 'unfilled', detail });
      (ok ? filled : skipped).push(ok ? name + (present(actual) ? ': ' + actual : '') : name + ': ' + (detail || 'ვერ დადასტურდა'));
    }
    function recordCleared(name, previous, actual) {
      fields.push({ field: name, expected: '', actual, status: 'cleared', detail: 'წყაროში მონაცემი ცარიელია; წინა მნიშვნელობა გასუფთავდა' });
      filled.push(name + ': გასუფთავდა');
    }
    async function section(name) {
      const heading = [...main.querySelectorAll('h3')].find(el => key(el.textContent).replace(/\s*\*$/, '') === name);
      const button = heading?.closest('button');
      if (!button) { record(name, '', '', false, 'ველი ვერ მოიძებნა'); return null; }
      const contentIsVisible = root => [...root.querySelectorAll('input,textarea,select,h4,button')]
        .some(el => el !== button && visible(el));
      // The location panel is special: its surrounding React wrapper can also contain
      // controls from other open steps, so only the visible city control proves it opened.
      const locationIsVisible = () => [...main.querySelectorAll('label')]
        .some(el => visible(el) && key(el.textContent) === 'ქალაქი');
      const ready = () => name === 'მდებარეობა' ? locationIsVisible() : contentIsVisible(root);
      let root = sectionRoot(button, main);
      // VHome closes a previously open accordion step when another step opens.
      // The user-like event sequence is necessary on the current React build.
      for (let attempt = 0; attempt < 3 && !ready(); attempt += 1) {
        activate(button);
        await until(() => {
          root = sectionRoot(button, main);
          return ready();
        }, 1200 + attempt * 600);
      }
      return root;
    }
    async function write(root, aliases, value, name) {
      if (!root) return false;
      const group = fieldGroup(root, aliases);
      if (!group || group.control.disabled) {
        if (present(value)) record(name, value, '', false, 'ველი ვერ მოიძებნა');
        return false;
      }
      if (!present(value)) {
        const previous = text(group.control.value);
        if (!previous) return true;
        setValue(group.control, '');
        const cleared = await confirmField(root, aliases, '');
        const actual = text(fieldGroup(root, aliases)?.control.value);
        if (cleared) recordCleared(name, previous, actual);
        else record(name, '', actual, false, 'შეცდომა: ძველი მნიშვნელობა ვერ გასუფთავდა');
        return !!cleared;
      }
      setValue(group.control, value);
      const confirmed = !!await confirmField(root, aliases, value);
      const actual = fieldGroup(root, aliases)?.control.value ?? '';
      record(name, value, actual, confirmed);
      if (confirmed) checks.push({
        label:name, expected:value, find:() => fieldGroup(root, aliases)?.control,
        matches:el => sameValue(el.value, value),
        repair:name === 'ფასი' ? null : setValue
      });
      return confirmed;
    }
    async function clearChoice(root, label, name) {
      if (!root) return;
      const direct = label && fieldGroup(root, [label]);
      if (direct?.control && !direct.control.disabled && text(direct.control.value)) {
        const previous = text(direct.control.value);
        setValue(direct.control, '');
        const cleared = await confirmField(root, [label], '');
        const actual = text(fieldGroup(root, [label])?.control.value);
        if (cleared) recordCleared(name, previous, actual);
        else record(name, '', actual, false, 'ძველი მნიშვნელობა ვერ გასუფთავდა');
      }
      const group = label ? (choiceGroup(root, label) || await until(() => choiceGroup(root, label), 900)) : null;
      const candidates = group ? [...group.querySelectorAll('button,input[type="radio"]')].filter(visible) : [];
      const active = candidates.filter(selected);
      if (!active.length) return;
      const previous = active.map(el => text(el.textContent || el.value)).filter(Boolean).join(', ');
      // VHome's bathroom and balcony controls are radio-style chips: clicking a
      // selected number again does not unselect it. Their neutral dash is the
      // only reliable way to avoid carrying an old value into the next listing.
      const neutral = candidates.find(el => /^(?:—|-)$/u.test(text(el.textContent || el.value)));
      if (neutral) {
        if (!selected(neutral)) activate(neutral);
        const cleared = await until(() => selected(neutral), 1200);
        if (cleared) recordCleared(name, previous, '');
        else record(name, '', previous, false, 'შეცდომა: ძველი არჩევანი ვერ გაუქმდა');
        return;
      }
      active.forEach(activate);
      const cleared = await until(() => ![...group.querySelectorAll('button,input[type="radio"]')].filter(visible).some(selected), 1000);
      if (cleared) recordCleared(name, previous, '');
      else record(name, '', previous, false, 'შეცდომა: ძველი არჩევანი ვერ გაუქმდა');
    }
    async function choose(root, label, value, name = label) {
      if (!root) return;
      if (!present(value)) return clearChoice(root, label, name);
      const group = label ? (choiceGroup(root, label) || await until(() => choiceGroup(root, label), 1500)) : root;
      const candidates = group ? [...group.querySelectorAll('button,input[type="radio"]')].filter(visible) : [];
      const matches = candidates.filter(el => sameChoice(el, value));
      if (matches.length !== 1) {
        const direct = label && fieldGroup(root, [label]);
        if (direct && /^(number|text)$/.test(direct.control.type) && Number.isFinite(Number(value))) return write(root, [label], value, name);
        // Never leave a previously selected value in place when the new source
        // value cannot be mapped. A stale chip is worse than an empty field.
        await clearChoice(root, label, name);
        return record(name, value, '', false, 'შესაბამისობა ვერ მოიძებნა (' + value + '); წინა არჩევანი გასუფთავდა ან გადამოწმება სჭირდება');
      }
      if (!selected(matches[0])) activate(matches[0]);
      // React can swap the entire chip row after a selection.
      const confirmed = await until(() => {
        const current = label ? choiceGroup(root, label) : root;
        return current?.isConnected && [...current.querySelectorAll('button,input[type="radio"]')]
          .some(el => visible(el) && sameChoice(el, value) && selected(el));
      }, 2000);
      // Some VHome chips provide no ARIA-selected state. The click was delivered,
      // but without a reliable DOM state this is an orange verification item, not a fatal error.
      record(name, value, value, !!confirmed, 'მონიშვნა ხელით შესამოწმებელია');
      if (confirmed) checks.push({
        label:name, expected:value, matches:selected,
        find:() => {
          const live = label ? choiceGroup(root, label) : root;
          return live && [...live.querySelectorAll('button,input')].find(el => visible(el) && sameChoice(el, value) && selected(el));
        }
      });
      return !!confirmed;
    }
    async function syncToggle(root, target, enabled, name) {
      if (!root) return;
      const matches = [...root.querySelectorAll('button,input[type="radio"]')]
        .filter(visible)
        .filter(el => sameChoice(el, target));
      if (matches.length !== 1) return;
      const control = matches[0];
      if (enabled && !selected(control)) {
        activate(control);
        const confirmed = await until(() => selected(control), 900);
        record(name, target, target, !!confirmed, 'მონიშვნა ხელით შესამოწმებელია');
      } else if (!enabled && selected(control)) {
        activate(control);
        const cleared = await until(() => !selected(control), 900);
        if (cleared) recordCleared(name, target, '');
        else record(name, '', target, false, 'შეცდომა: ძველი არჩევანი ვერ გაუქმდა');
      }
    }

    // Inspect the restored draft before changing its category or map. Opening
    // the accordion is necessary when VHome unmounts collapsed inputs.
    const basics = await section('ძირითადი ინფორმაცია');
    const previousFields = [
      [['სათაური'], listing.title], [['აღწერა'], listing.description],
      [['სრული ფასი'], priceOf(listing)?.amount, true],
      [['სახლის ფართობი', 'ფართობი'], listing.houseAreaM2, true],
      [['მიწის ფართი', 'მიწის ფართობი'], listing.landAreaM2, true]
    ];
    if (!basics || !fieldGroup(basics, ['სათაური'])) {
      throw new Error('VHome: არსებული მონაცემები ვერ შემოწმდა. ფორმა უცვლელია.');
    }
    const conflict = previousFields.some(([labels, expected, numeric]) => {
      const current = text(fieldGroup(basics, labels)?.control.value);
      return current && !(numeric && current === '0') && !sameValue(current, expected);
    });
    const photoButton = [...main.querySelectorAll('h3')].find(el => key(el.textContent) === 'ფოტოები')?.closest('button');
    const gallery = photoButton && sectionRoot(photoButton, main);
    if (conflict || photoCount(gallery === main ? photoButton : gallery) > 0) {
      throw new Error('VHome: ფორმაში უკვე არის სხვა მონაცემები ან ფოტოები. გახსენით ცარიელი ფორმა.');
    }
    let root = await section('ტიპი და გარიგება');
    const deal = text(listing.dealType);
    await choose(root, 'გარიგების ტიპი', /ქირ/.test(deal) ? 'ქირავდება' : deal, 'გარიგების ტიპი');
    await choose(root, 'ქონების ტიპი', propertyOf(listing), 'ქონების ტიპი');
    await reviewSection();
    if (/დღიურ/.test(deal)) filled.push('ქირავდება დღიურად: ამ საიტზე ველი არ არის / არ მოითხოვება');

    function mapAutocompleteOptions(search) {
      const inputRect = search.getBoundingClientRect();
      // Do not include arbitrary divs here. The VHome page has many full-width
      // divs directly beneath this input; clicking one can leave the typed text
      // in place while looking like an autocomplete selection.
      const selector = '[role="option"], [role="listbox"] > *, [class*="autocomplete"], [class*="suggestion"], [class*="search-result"], button, a, li';
      const raw = [...document.querySelectorAll(selector)]
        .filter(visible)
        .filter(el => !el.closest('#kv-listing-assistant'))
        .filter(el => el !== search && !el.contains(search))
        .filter(el => !el.querySelector('input,textarea,select'))
        .filter(el => {
          const rect = el.getBoundingClientRect();
          const value = text(el.textContent);
          const fullWidthDropdownRow = rect.width >= Math.min(280, inputRect.width * 0.62)
            && Math.abs(rect.left - inputRect.left) <= 24
            && Math.abs(rect.right - inputRect.right) <= 36;
          return value.length >= 6 && value.length <= 240 && fullWidthDropdownRow
            && rect.top >= inputRect.bottom - 6 && rect.top <= inputRect.bottom + 260
            && !/^(?:zoom|რუკის გაფართოება|რაიონული და საუბნო საზღვრები|leaflet|openstreetmap)/iu.test(value);
        });
      // The portal can expose the same visual row through nested nodes. Keep
      // one row per screen position rather than treating one suggestion twice.
      return raw.filter((el, index) => {
        const rect = el.getBoundingClientRect();
        return !raw.slice(0, index).some(previous => {
          const other = previous.getBoundingClientRect();
          return Math.abs(other.top - rect.top) < 3 && Math.abs(other.left - rect.left) < 3
            && Math.abs(other.width - rect.width) < 3 && Math.abs(other.height - rect.height) < 3;
        });
      });
    }

    function selectMapAutocompleteOption(options, houseNumber, query) {
      if (!query) return options.length === 1 ? options[0] : null;
      const normalize = value => osmStreetKey(value).replace(/(\d)a(?=$|\s|,)/giu, '$1ა');
      const requested = normalize(query).split(/[^\p{L}\p{N}/-]+/u).filter(Boolean);
      options = options.filter(option => {
        const words = new Set(normalize(option.textContent).split(/[^\p{L}\p{N}/-]+/u).filter(Boolean));
        return requested.every(word => words.has(word));
      });
      const number = text(houseNumber);
      if (!number) return options.length === 1 ? options[0] : null;
      const escaped = number.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const numberPattern = new RegExp('(^|[^\\p{L}\\p{N}])' + escaped + '(?=$|[^\\p{L}\\p{N}])', 'u');
      const exactNumber = options.filter(option => numberPattern.test(text(option.textContent)) || normalize(option.textContent).split(/[^\p{L}\p{N}/-]+/u).includes(normalize(number)));
      if (exactNumber.length === 1) return exactNumber[0];
      // OSM can return both a building and a business at the same address.
      // Prefer only a uniquely identified building, never the first arbitrary POI.
      const buildings = exactNumber.filter(option => {
        const primary = option.querySelector?.('.text-sm.font-medium');
        const detail = option.querySelector?.('.text-xs');
        return primary && detail && normalize(primary.textContent) === normalize(query)
          && new RegExp('^' + escaped + '\\s*,', 'u').test(text(detail.textContent));
      });
      return buildings.length === 1 ? buildings[0] : null;
    }

    function mapAutocompleteFailure(options, houseNumber) {
      if (!options?.length) return 'გამოტოვა: რუკის autocomplete ვარიანტი ვერ მოიძებნა';
      const number = text(houseNumber);
      if (number) {
        const escaped = number.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const pattern = new RegExp('(^|[^\\p{L}\\p{N}])' + escaped + '(?=$|[^\\p{L}\\p{N}])', 'u');
        if (!options.some(option => pattern.test(text(option.textContent)))) {
          return 'გამოტოვა: OSM ძებნაში სახლის ნომერი ' + number + ' ვერ მოიძებნა; მხოლოდ ქუჩა არ შეირჩა';
        }
      }
      return 'გამოტოვა: ზუსტი მისამართი ერთმნიშვნელოვნად ვერ დადასტურდა; არაფერი შეირჩა';
    }

    function markerSignature(root) {
      return [...root.querySelectorAll('.leaflet-marker-icon, .leaflet-marker-shadow, [class*="marker"]')]
        .filter(visible)
        .map(marker => {
          const rect = marker.getBoundingClientRect();
          return [marker.className, Math.round(rect.left), Math.round(rect.top), Math.round(rect.width), Math.round(rect.height)].join(':');
        }).join('|');
    }

    function trailingHouseNumber(...values) {
      for (const value of values) {
        const match = text(value).match(/(?:^|[\s,#])(\d+[\p{L}-]*)\s*$/u);
        if (match) return match[1];
      }
      return '';
    }

    function osmMapStreetName(value) {
      // VHome's OSM search resolves `road + house_number` reliably, but treats
      // SS abbreviations such as `ქ.` and a `#6` suffix as a street-only query.
      // Keep the source name intact apart from expanding a final road type.
      return text(value)
        .replace(/\s+ქ\.?\s*$/u, ' ქუჩა')
        .replace(/\s+გამზ\.?\s*$/u, ' გამზირი')
        .replace(/\s+შეს\.?\s*$/u, ' შესახვევი')
        .replace(/\s+ჩიხ\.?\s*$/u, ' ჩიხი')
        .replace(/\s+/g, ' ')
        .trim();
    }

    function osmStreetKey(value) {
      return osmMapStreetName(value).toLowerCase()
        .replace(/[.,]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    }

    function osmMappedStreetName(value, source, city) {
      const raw = osmMapStreetName(value);
      const key = osmStreetKey(raw);
      if (!key) return raw;
      const db = window.__SSLA_ADDRESS_DB || {};
      if (source === 'myhome.ge' && city && Array.isArray(db.myhomeStreetMappings)) {
        const names = [...new Set(db.myhomeStreetMappings.filter(entry =>
          entry.status === 'gps_reconciled' && osmStreetKey(entry.city) === osmStreetKey(city)
          && osmStreetKey(entry.myhomeName) === key && text(entry.osmName)
        ).map(entry => osmMapStreetName(entry.osmName)))];
        if (names.length === 1) return names[0];
      }
      const records = [...(Array.isArray(db.knownAliases) ? db.knownAliases : []), ...(Array.isArray(db.canonicalNames) ? db.canonicalNames : [])];
      const matches = records.filter(record => {
        const candidates = [record?.canonicalName, ...(Array.isArray(record?.aliases) ? record.aliases.map(alias => alias?.value) : [])];
        return candidates.some(candidate => osmStreetKey(candidate) === key);
      });
      // Only expand an explicit initial. Full names and surname-only inputs
      // must not acquire a different person from a mixed alias record.
      const initial = raw.match(/^([ა-ჰ]{1,2})\.\s*(.+)$/u);
      if (!initial || !matches.length) return raw;
      const georgianOsmNames = matches.flatMap(match => match.aliases || [])
        .filter(alias => alias?.language === 'ka' && /(?:osm|vr_osm)/i.test(text(alias.source)))
        .map(alias => osmMapStreetName(alias.value))
        .filter(name => {
          const parts = name.split(' ');
          return parts[0].startsWith(initial[1]) && !parts[0].includes('.')
            && osmStreetKey(parts.slice(1).join(' ')) === osmStreetKey(initial[2]);
        });
      const names = [...new Set(georgianOsmNames)];
      return names.length === 1 ? names[0] : raw;
    }

    function mapSectionIsMarked(root) {
      const heading = [...root.querySelectorAll('h3')].find(el => key(el.textContent).replace(/\s*\*$/, '') === 'რუკაზე მონიშვნა');
      return /მონიშნულია/u.test(text(heading?.closest('button')?.textContent));
    }

    function tilePointForCoordinates(root, latitude, longitude) {
      const map = root.querySelector('.leaflet-container');
      if (!map || !Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
      const globalY = zoom => 256 * (1 - Math.log(Math.tan(latitude * Math.PI / 180) + 1 / Math.cos(latitude * Math.PI / 180)) / Math.PI) / 2 * (2 ** zoom);
      const globalX = zoom => 256 * (longitude + 180) / 360 * (2 ** zoom);
      const mapRect = map.getBoundingClientRect();
      for (const tile of map.querySelectorAll('img.leaflet-tile')) {
        const src = tile.currentSrc || tile.src || '';
        const match = src.match(/\/(\d+)\/(\d+)\/(\d+)(?:\.[a-z]+)(?:\?|$)/i);
        if (!match) continue;
        const [, zoomText, xText, yText] = match;
        const zoom = Number(zoomText), tileX = Number(xText), tileY = Number(yText);
        const rect = tile.getBoundingClientRect();
        const x = rect.left + globalX(zoom) - tileX * 256;
        const y = rect.top + globalY(zoom) - tileY * 256;
        if (x >= mapRect.left + 3 && x <= mapRect.right - 3 && y >= mapRect.top + 3 && y <= mapRect.bottom - 3) return { map, x, y };
      }
      return null;
    }

    async function placeExactMapPin(root, latitude, longitude) {
      const point = tilePointForCoordinates(root, latitude, longitude);
      if (!point) return false;
      const before = markerSignature(root);
      const wasMarked = mapSectionIsMarked(root);
      const target = document.elementFromPoint(point.x, point.y) || point.map;
      const options = { bubbles: true, cancelable: true, view: window, clientX: point.x, clientY: point.y, button: 0, buttons: 1, pointerType: 'mouse', isPrimary: true };
      const Pointer = window.PointerEvent || MouseEvent;
      target.dispatchEvent(new Pointer('pointerdown', options));
      target.dispatchEvent(new MouseEvent('mousedown', options));
      target.dispatchEvent(new Pointer('pointerup', options));
      target.dispatchEvent(new MouseEvent('mouseup', options));
      target.dispatchEvent(new MouseEvent('click', options));
      return !!(await until(() => {
        // VHome's own accordion summary is its durable saved-state signal.
        // Leaflet marker elements are internal implementation details and are
        // not consistently exposed in the DOM on the current site build.
        if (!wasMarked && mapSectionIsMarked(root)) return true;
        const signature = markerSignature(root);
        if (!signature || signature === before) return false;
        return [...root.querySelectorAll('.leaflet-marker-icon, [class*="marker"]')].filter(visible).some(marker => {
          const rect = marker.getBoundingClientRect();
          return Math.abs(rect.left + rect.width / 2 - point.x) <= 24 && Math.abs(rect.bottom - point.y) <= 30;
        });
      }, 2400));
    }

    async function placeMapFromGps(root) {
      if (!root) return false;
      const lat = Number(listing.latitude), lng = Number(listing.longitude);
      const hasCoords = lat >= 35 && lat <= 43.9 && lng >= 39 && lng <= 47.9;
      const query = hasCoords ? lat + ', ' + lng : '';
      const search = [...root.querySelectorAll('input')].find(el => visible(el) && /ქუჩა|მისამართი/.test(el.placeholder));
      const existingPair = root.textContent.match(/კოორდინატები[:：]?\s*([-+]?\d+\.\d+)[,\s]+([-+]?\d+\.\d+)/);
      if (!hasCoords) {
        // An address is not a verified map pin. Do not turn it into a map search,
        // and never silently retain a coordinate from the previous listing.
        if (search && text(search.value)) setValue(search, '');
        const existing = existingPair ? existingPair[0] : '';
        record('რუკა/GPS', '', existing, false, existing
          ? 'შეცდომა: წყაროს GPS არ არის და რუკაზე ძველი კოორდინატი დარჩა; ხელით გაასუფთავეთ'
          : 'გამოტოვა: წყაროს GPS არ აქვს; რუკა არ შეცვლილა; ხელით გადაამოწმეთ');
        return false;
      } else if (query && search) {
        setValue(search, query, { keepFocus: true });
        // VHome's map search displays an autocomplete row but does not commit it
        // when Enter is dispatched. Select one unique visible result only; when
        // there is no single result, leave the map untouched rather than guessing.
        const options = await until(() => {
          const candidates = mapAutocompleteOptions(search);
          return candidates.length ? candidates : null;
        }, 5000);
        const option = options && selectMapAutocompleteOption(options);
        if (!option) {
          const detail = options?.length > 1
            ? 'გამოტოვა: რუკაზე რამდენიმე autocomplete ვარიანტია; არაფერი შეირჩა'
            : 'გამოტოვა: რუკის autocomplete ვარიანტი ვერ მოიძებნა';
          record('რუკა/GPS', query, '', false, detail + '; ხელით გადაამოწმეთ');
          return false;
        } else {
          activate(option);
          await pause(180);
          const confirmed = await until(() => {
            const pair = root.textContent.match(/კოორდინატები[:：]?\s*([-+]?\d+\.\d+)[,\s]+([-+]?\d+\.\d+)/);
            if (!pair) return false;
            // VHome's geocoder snaps a precise source point to its nearest
            // routable map location. Accept only a small, measured distance,
            // not a loose latitude/longitude rectangle.
            const latDelta = (Number(pair[1]) - lat) * 111320;
            const lngDelta = (Number(pair[2]) - lng) * 111320 * Math.cos(lat * Math.PI / 180);
            return Math.hypot(latDelta, lngDelta) <= 35;
          }, 3500);
          record('რუკა/GPS', query, confirmed ? query : '', !!confirmed, confirmed ? '' : 'გამოტოვა: კოორდინატები ვერ დადასტურდა; რუკაზე ხელით გადაამოწმეთ');
          return !!confirmed;
        }
      } else {
        record('რუკა/GPS', query, '', false, 'ველი ვერ მოიძებნა');
        return false;
      }
    }

    async function placeMapFromText(root, query, sourceHouseNumber, latitude, longitude) {
      if (!root || !present(query)) return false;
      const search = [...root.querySelectorAll('input')].find(el => visible(el) && /ქუჩა|მისამართი/.test(el.placeholder));
      if (!search) {
        record('რუკის მისამართი', query, '', false, 'ველი ვერ მოიძებნა');
        return false;
      }
      setValue(search, query, { keepFocus: true });
      // The current VHome map component starts its geocoder from keyboard input
      // as well as React's input/change handlers. This harmless keyup mirrors a
      // real final keystroke without submitting the form or blurring the popup.
      search.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true, key: 'a' }));
      const options = await until(() => {
        const candidates = mapAutocompleteOptions(search);
        return candidates.length ? candidates : null;
      }, 5000);
      // A query alone is not evidence that its result is the requested address.
      const exactOption = options && selectMapAutocompleteOption(options, sourceHouseNumber, query);
      const option = exactOption;
      if (!option) {
        const detail = mapAutocompleteFailure(options, sourceHouseNumber);
        setValue(search, '');
        record('რუკის მისამართი', query, '', false, detail + '; ხელით გადაამოწმეთ');
        return false;
      }
      activate(option);
      const committed = await until(() => {
        return text(search.value) && mapSectionIsMarked(root)
          && mapAutocompleteOptions(search).length === 0
          && !!selectMapAutocompleteOption([{ textContent: search.value }], sourceHouseNumber, query);
      }, 3500);
      if (!committed) {
        record('რუკის მისამართი', query, text(search.value), false,
          'შეცდომა: autocomplete ვარიანტი არ დადასტურდა რუკაზე; მისამართი არ ჩაითვალა შევსებულად');
        return false;
      }
      record('რუკის მისამართი', query, text(search.value), true);
      return true;
    }

    // The location card owns a custom city picker, so it is handled separately
    // from the regular label/input fields below.
    let cityConfirmed = false;
    let addressConfirmed = false;
    // VHome's street field is not a whole-address field. Passing a raw source
    // string such as "თბილისი, ვაკე, ..." lets its autocomplete reinterpret it.
    // Use only the structured street and house number that the source parser has
    // already validated; if either is unavailable, leave the field unguessed.
    const unsupportedNumber = listing.raw?.sourceKind === 'korter_project' && listing.address?.raw &&
      listing.address.houseNumber && !text(listing.address.raw).includes(text(listing.address.houseNumber));
    const rawSourceStreet = unsupportedNumber ? '' : text(listing.street || listing.address?.sourceStreet);
    // Drafts saved by earlier extension versions kept "ქუჩა 6" in one field.
    // Split that legacy form here as well, so an updated VHome tab does not
    // require the source tab to have been refreshed before extraction.
    const embeddedHouseNumber = rawSourceStreet.match(/^(.*?)(?:\s+(\d+[\p{L}-]*))$/u);
    const sourceStreet = text(embeddedHouseNumber?.[1] || rawSourceStreet);
    const sourceHouseNumber = unsupportedNumber ? '' : text(
      listing.houseNumber
      || listing.address?.houseNumber
      || embeddedHouseNumber?.[2]
      || trailingHouseNumber(listing.address?.raw, listing.addressText, listing.raw?.addressRaw)
    );
    const addressValue = sourceStreet ? [sourceStreet, sourceHouseNumber].filter(Boolean).join(' ') : '';
    // VHome is backed by OSM road/house-number search. Send the complete road
    // type and a plain number, for example `მუხრან მაჭავარიანის ქუჩა 6`.
    const sourceCity = text(listing.location || listing.address?.city);
    const mapStreetValue = sourceStreet ? [osmMappedStreetName(sourceStreet, listing.source, sourceCity), sourceHouseNumber].filter(Boolean).join(' ') : '';
    const areaAddress = !sourceStreet && listing.source === 'myhome.ge'
      && /მ\s*\/\s*რ|მიკრორაიონ/u.test(text(listing.raw?.addressRaw))
      ? text(listing.raw.addressRaw) : '';
    const mapAddressValue = mapStreetValue || areaAddress
      ? [mapStreetValue || areaAddress, sourceCity].filter(Boolean).join(', ') : '';
    if (sourceHouseNumber) record('წყაროს სახლის ნომერი', sourceHouseNumber, sourceHouseNumber, true);
    // This is the authoritative VHome address control. Choosing its exact map
    // suggestion places the pin and synchronizes VHome's location state.
    root = await section('რუკაზე მონიშვნა');
    const mapSearchSelected = root && mapAddressValue
      ? await placeMapFromText(root, mapAddressValue, sourceHouseNumber, listing.latitude, listing.longitude)
      : false;
    // Choosing VHome's own autocomplete row is the committing action: the site
    // writes its location state and moves the pin itself. A synthetic Leaflet
    // click afterwards can race the portal's update and turn a valid address
    // into a false failure, so never compete with the text-address workflow.
    const mapAddressConfirmed = !!mapSearchSelected;
    if (mapAddressConfirmed && areaAddress) {
      skipped.push('ზუსტი მისამართი: წყაროში მხოლოდ მიკრორაიონია; შენობის მდებარეობა ხელით გადაამოწმეთ');
    }
    if (mapAddressConfirmed) {
      record('რუკის პინი', [listing.latitude, listing.longitude].filter(value => Number.isFinite(Number(value))).join(', '), addressValue, true);
    }
    // Selecting the exact map autocomplete row is the sole VHome address action.
    // It places the pin and synchronizes VHome's location state. The later
    // "მდებარეობა" accordion must stay untouched so it cannot overwrite this.
    cityConfirmed = !!mapAddressConfirmed;
    addressConfirmed = !!mapAddressConfirmed;
    if (mapAddressConfirmed) record('რუკის მისამართი', addressValue, addressValue, true);
    else if (!mapAddressValue) record('რუკის მისამართი', '', '', false, 'გამოტოვა: წყაროს ტექსტური მისამართი არ აქვს');

    // VHome places the map pin itself after a confirmed textual city/address.
    // GPS is therefore only a fallback, never a competing first choice.
    if (mapAddressConfirmed && addressConfirmed && addressValue) {
      filled.push('რუკა/GPS: რუკის ტექსტური მისამართით მონიშნა');
    } else if (!mapAddressValue) {
      root = await section('რუკაზე მონიშვნა');
      if (root) await placeMapFromGps(root);
    }

    root = await section('ძირითადი ინფორმაცია');
    if (root) {
      await write(root, ['სათაური'], listing.title, 'სათაური');
      await write(root, ['აღწერა'], listing.description, 'აღწერა');
      const price = priceOf(listing);
      if (price) {
        if (await choose(root, '', price.currency, 'ვალუტა')) {
          await write(root, ['სრული ფასი'], price.amount, 'ფასი');
        } else {
          record('ფასი', price.amount, '', false, 'USD ვალუტა ვერ დადასტურდა; თანხა არ ჩაიწერა');
        }
      } else {
        record('ფასი', '', '', false, 'წყაროს USD თანხა ვერ დადასტურდა; გამოტოვა');
      }
      // The land form deliberately has no house-area control. Never try to
      // place land area into a house field or report that missing field as an error.
      if (!/მიწ|ნაკვ/.test(text(listing.propertyType))) await write(root, ['სახლის ფართობი', 'ფართობი'], listing.houseAreaM2, 'სახლის ფართობი');
      await write(root, ['მიწის ფართი', 'მიწის ფართობი'], listing.landAreaM2, 'მიწის ფართობი');
      // Account contact fields are intentionally never read from the source or written.
      filled.push('საკონტაქტო მონაცემები: შენარჩუნებულია');
    }

    await reviewSection();
    root = await section('დეტალური ინფორმაცია');
    if (root) {
      for (const [label, value] of [['ოთახების რაოდენობა', listing.rooms], ['საძინებლების რაოდენობა', listing.bedrooms], ['სველი წერტილი', listing.bathrooms]]) await choose(root, label, value);
      const floor = Number(listing.floor);
      const totalFloors = Number(listing.totalFloors);
      const hasFloor = present(listing.floor) && Number.isFinite(floor);
      const hasTotalFloors = present(listing.totalFloors) && Number.isFinite(totalFloors);
      if (hasFloor && hasTotalFloors && floor > totalFloors) {
        await write(root, ['სულ სართულები', 'სართულიანობა'], listing.totalFloors, 'სართულიანობა');
        await write(root, ['რომელ სართულზეა'], null, 'სართული');
        record('სართული', listing.floor, '', false, 'წყაროს სართული მეტია სართულიანობაზე; არ შეივსო');
      } else {
        // The floor input validates against total floors synchronously. Writing
        // the total first prevents VHome from rejecting a correct apartment floor.
        await write(root, ['სულ სართულები', 'სართულიანობა'], listing.totalFloors, 'სართულიანობა');
        await pause(160);
        await write(root, ['რომელ სართულზეა'], listing.floor, 'სართული');
      }
      for (const [aliases, value, name] of [
        [['აშენების წელი'], listing.builtYear, 'აშენების წელი'],
        [['რემონტის წელი'], listing.renovationYear, 'რემონტის წელი']
      ]) await write(root, aliases, value, name);
      const status = { 'ახალი აშენებული': 'ახალაშენებული', 'ძველი აშენებული': 'ძველი აშენებული' }[listing.buildingStatus] || listing.buildingStatus;
      await choose(root, 'აშენების სტატუსი', status);
      const renovation = {
        'ახალი გარემონტებული': 'გარემონტებული',
        'ძველი გარემონტებული': 'გარემონტებული',
        'ახალი რემონტით': 'გარემონტებული',
        'სარემონტო': 'გასარემონტებელი'
      }[listing.renovation] || listing.renovation;
      await choose(root, 'რემონტი', renovation, 'რემონტი');
      const balcony = present(listing.balconyLoggiaCount) ? listing.balconyLoggiaCount : null;
      await choose(root, 'აივანი', balcony, 'აივანი');
      const featureAliases = [
        ['სარდაფი', ['სარდაფი']], ['სხვენი', ['სხვენი']], ['ლიფტი', ['ლიფტი']], ['ავეჯი', ['ავეჯი']],
        ['ავტოფარეხი', ['ავტოფარეხი', 'გარაჟი']], ['სათავსო', ['სათავსო']], ['კონდიციონერი', ['კონდიციონერი']],
        ['ბუხარი', ['ბუხარი']], ['აუზი', ['აუზი']], ['ბაღი/ეზო', ['ბაღი/ეზო', 'ბაღი', 'ეზო']], ['ტერასა', ['ტერასა']],
        ['დაცვა', ['დაცვა']], ['იზოლ. სამზარეულო', ['იზოლ. სამზარეულო', 'ჩაშენებული სამზარეულო']],
        ['ცენტრ. გათბობა', ['ცენტ. გათბობა', 'ცენტრ. გათბობა', 'ცენტრალური გათბობა']], ['გათბობა/გაგრილება', ['გათბობა/გაგრილება']],
        ['ბუნებრივი აირი', ['ბუნებრივი აირი']], ['ინტერნეტი', ['ინტერნეტი']], ['ელექტროობა', ['ელექტროობა']], ['წყალი', ['წყალი']]
      ];
      const sourceFeatures = Object.entries(listing.features || {}).filter(([, enabled]) => enabled).map(([name]) => key(name));
      for (const [target, aliases] of featureAliases) {
        const enabled = aliases.some(alias => sourceFeatures.includes(key(alias)));
        await syncToggle(root, target, enabled, target);
      }
    }

    await reviewSection();
    root = await section('ფოტოები');
    window.__SSLA_DRAFT?.phase?.('photos');
    if (root) await uploadPhotos(root, listing, media, record);
    return { filled, skipped, fields };
  }

  function photoCount(root) {
    const tiles = root?.querySelectorAll('[data-photo-index] img');
    if (tiles?.length) return tiles.length;
    const local = text(root?.textContent).match(/(\d+)\s*\/\s*30/);
    if (local) return Number(local[1]);
    // The photo counter is rendered in the section's toolbar on some VHome builds.
    const toolbar = [...document.querySelectorAll('button')].filter(visible)
      .map(el => text(el.textContent)).find(value => /ფოტო/.test(value) && /\d+\s*\/\s*30/.test(value));
    const count = toolbar?.match(/(\d+)\s*\/\s*30/);
    if (count) return Number(count[1]);
    const previews = [...document.querySelectorAll('img')].filter(visible)
      .filter(img => /ფოტო\s*\d+/i.test(text(img.alt || img.getAttribute('aria-label')))).length;
    return previews || null;
  }

  async function uploadPhotos(root, listing, media, record) {
    const urls = media.normalizeImageUrls(listing.images || [], listing);
    if (!urls.length) return record('ფოტოები', 0, photoCount(root), false, 'მონაცემი ცარიელია');
    const before = photoCount(root);
    if (before > 0) return record('ფოტოები', urls.length, before, false, 'გამოტოვა: არსებული ფოტოები შენარჩუნებულია');
    const input = root.querySelector('input[type="file"][multiple]');
    if (!input) return record('ფოტოები', urls.length, '', false, 'input ვერ მოიძებნა');
    const selectedUrls = urls.slice(0, 30), files = new Array(selectedUrls.length), errors = [];
    let cursor = 0;
    async function worker() {
      while (cursor < selectedUrls.length) {
        const index = cursor++;
        try {
          let blob = await media.fetchImageBlob(selectedUrls[index]);
          blob = await media.prepareImageFileBlob(blob);
          if (!blob?.size || !/^image\/(jpeg|png|webp|gif|avif)$/.test(blob.type)) throw new Error('ფაილი სურათი არ არის');
          const ext = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif', 'image/avif': 'avif' }[blob.type];
          files[index] = new File([blob], String(index + 1).padStart(2, '0') + '.' + ext, { type: blob.type });
        } catch (error) { errors.push((index + 1) + ': ' + error.message); }
      }
    }
    await Promise.all([worker(), worker(), worker()]);
    if (errors.length) return record('ფოტოები', selectedUrls.length, photoCount(root), false,
      'ატვირთვა არ დაწყებულა: ' + errors.join('; '));
    const transfer = new DataTransfer();
    files.filter(Boolean).forEach(file => transfer.items.add(file));
    let confirmed = false;
    if (transfer.files.length) {
      await window.__SSLA_DRAFT.assertCurrent(listing);
      if (!input.isConnected || input.disabled || input.files.length || photoCount(root)) {
        return record('ფოტოები', urls.length, photoCount(root), false, 'ფორმა ან გალერეა შეიცვალა; ატვირთვა გამოტოვებულია');
      }
      input.files = transfer.files;
      // One delivery path only; change plus drop duplicates uploads on React forms.
      input.dispatchEvent(new Event('change', { bubbles: true }));
      // The portal clears the live FileList after reading it. Compare its
      // gallery with the immutable request, never with the reset input.
      confirmed = await window.__SSLA_WAIT_STABLE(() => photoCount(root) === selectedUrls.length, 20000, 250);
    }
    const actual = photoCount(root);
    const ok = !!confirmed && actual === selectedUrls.length;
    record('ფოტოები', selectedUrls.length, actual, ok, ok ? '' : 'ვერ დადასტურდა: ' + actual + '/' + selectedUrls.length);
    if (urls.length > 30) record('ფოტოების ლიმიტი', urls.length, actual, false, 'გამოტოვა: VHome-ის ლიმიტია 30');
  }

  window.__SSLA_VHOME_ADAPTER = { fill, priceOf, propertyOf };
})();
