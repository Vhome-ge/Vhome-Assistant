// Vhome-Assistant | Copyright (C) 2026 Virtual Home (Vhome.ge)
// SPDX-License-Identifier: GPL-3.0-only
(() => {
  const clean = value => String(value ?? '').replace(/\s+/g, ' ').trim();
  // SS uses district-qualified street names for this avenue. Never apply
  // this exception to a surname alone, or to Vasil Tamarashvili.
  const aliases = new Map([
    ['მიხეილ თამარაშვილის გამზირი', 'თამარაშვილის ქ.'],
    ['მიხეილ თამარაშვილის გამზ.', 'თამარაშვილის ქ.'],
    ['მიხეილ თამარაშვილის ქუჩა', 'თამარაშვილის ქ.']
  ]);
  const districtForms = new Map([['ვაკეში','ვაკე'], ['საბურთალოზე','საბურთალო']]);

  function districtStreet(street, city, district, title) {
    const base = aliases.get(clean(street));
    if (!base) return null;
    // Only the listing heading is scoped to this property. Other page
    // sections contain recommendations and links to unrelated districts.
    const heading = clean(title);
    const suffix = heading.match(/(?:^|\s)(?:ბინა|სახლი|ფართი|ნაკვეთი) (ვაკეში|საბურთალოზე)$/u);
    const fromTitle = districtForms.get(suffix?.[1]);
    const area = clean(district) || fromTitle;
    const conflict = (fromTitle && area !== fromTitle) ||
      /(?:^|[^ა-ჰ])(?:ვაკე(?:ში)?|საბურთალო(?:ზე)?)(?=[^ა-ჰ]|$)/u.test(heading.slice(0, suffix?.index ?? heading.length));
    const unresolved = {ssStreet:'', status:'ambiguous_candidates', confidence:0, note:'SS: გადაამოწმეთ ქალაქი და უბანი.'};
    if (clean(city) !== 'თბილისი' || !area || conflict) return unresolved;
    const name = base + ' (' + area + ')';
    const matches = window.__SSLA_ADDRESS_DB?.canonicalNames?.filter(item =>
      item.city === city && item.district === area && item.canonicalName === name);
    if (matches?.length !== 1) return unresolved;
    return {ssStreet:name, status:'matched', confidence:1, city, district:area, note:'ss_district_alias'};
  }
  window.__SSLA_SS_ADDRESS = { districtStreet };
})();
