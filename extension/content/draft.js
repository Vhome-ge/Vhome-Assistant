// Vhome-Assistant | Copyright (C) 2026 Virtual Home (Vhome.ge)
// SPDX-License-Identifier: GPL-3.0-only
// One authoritative store across all portals. Only fresh Assistant clipboard
// transfers from another browser may supersede a stored draft or a deletion.
(() => {
  const key = 'ssListingAssistantDraft';
  const cleared = 'ssListingAssistantClearedAt';
  const store = globalThis.chrome?.storage?.local;
  if (store) {
    // Remove the old per-site replica without importing page-controlled data.
    try { localStorage.removeItem(key); } catch {}
  }
  async function saveDraft(listing) {
    if (!store) throw new Error('Draft: განაახლეთ გვერდი');
    if (!listing) {
      await store.set({ [key]: null, [cleared]: Date.now() });
      return;
    }
    listing.raw = { ...listing.raw, extractedAt: new Date().toISOString() };
    await store.set({ [key]: listing });
    try { await navigator.clipboard.writeText(JSON.stringify(listing, null, 2)); } catch {}
  }

  async function getDraft() {
    if (!store) throw new Error('Draft: განაახლეთ გვერდი');
    if (globalThis.chrome?.runtime?.id) {
      const response = await chrome.runtime.sendMessage({type:'VHOME_FORM_REFERENCE'});
      if (!response?.ok) throw new Error('ფორმის შემოწმება ვერ მოხერხდა. განაახლეთ გვერდი.');
      if (response.ref) {
        const {source, id, stamp} = response.ref;
        const draft = (await store.get(key))[key];
        if (draft?.source !== source || draft.sourceListingId !== id || draft.raw?.extractedAt !== stamp) {
          throw new Error('Draft შეიცვალა. გახსენით ახალი ფორმა განცხადებიდან.');
        }
        return draft;
      }
    }
    let transfer;
    try {
      const data = JSON.parse(await navigator.clipboard.readText());
      const candidate = data?.listing || data;
      if (candidate?.sourceListingId && Array.isArray(candidate.images) &&
          /^(?:ss|myhome|vhome|vrgeorgia|korter)\.ge$/.test(candidate.source)) transfer = candidate;
    } catch {}
    const state = await store.get([key, cleared]);
    const current = state[key];
    const saved = Date.parse(current?.raw?.extractedAt || current?.extractedAt) || 0;
    const incoming = Date.parse(transfer?.raw?.extractedAt);
    if (incoming > Math.max(saved, state[cleared] || 0) && incoming <= Date.now()) return transfer;
    return current || null;
  }
  window.__SSLA_DRAFT = { saveDraft, getDraft };
})();
