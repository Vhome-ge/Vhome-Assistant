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
  // Cross-browser clipboard transfers are optional. Never wait for a browser
  // permission prompt before exposing the draft saved in this profile.
  const imported = new WeakMap();
  function identity(listing) {
    return JSON.stringify([listing?.source, listing?.sourceListingId, listing?.raw?.extractedAt, listing?.images]);
  }
  async function assertCurrent(listing) {
    if (!store) throw new Error('Draft: განაახლეთ გვერდი');
    const state = await store.get([key, cleared]);
    const expected = imported.get(listing);
    if (expected ? expected !== JSON.stringify([identity(state[key]), state[cleared]]) :
        !state[key] || identity(state[key]) !== identity(listing)) {
      throw new Error('Draft შეიცვალა. ძველი შევსება შეჩერდა. გადაამოწმეთ ფორმა და შეავსეთ ახალი მონახაზით.');
    }
  }

  async function saveDraft(listing) {
    if (!store) throw new Error('Draft: განაახლეთ გვერდი');
    if (!listing) {
      await store.set({ [key]: null, [cleared]: Date.now() });
      return;
    }
    listing.raw = { ...listing.raw, extractedAt: new Date().toISOString() };
    await store.set({ [key]: listing });
    try { navigator.clipboard.writeText(JSON.stringify(listing)).catch(() => {}); } catch {}
  }

  function offerRelink(box, status, draft) {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.relink = '';
    button.style.cssText = 'width:100%;padding:8px;border:0;border-radius:5px;background:#334155;color:white;cursor:pointer';
    button.textContent = 'ამ ფორმასთან დაკავშირება: ' + draft.source + ' #' + draft.sourceListingId;
    button.addEventListener('click', window.__SSLA_LOG_UI.command(async event => {
      if (!event.isTrusted || button.disabled) return;
      button.disabled = true;
      const result = await chrome.runtime.sendMessage({
        type:'VHOME_RELINK_FORM',source:draft.source,id:draft.sourceListingId,stamp:draft.raw.extractedAt
      }).catch(() => null);
      button.remove();
      if (!result?.ok) return status('Draft შეიცვალა. ხელახლა შეამოწმეთ მონახაზი.', 'warning');
      status('მიბმულია #' + draft.sourceListingId + '. შეამოწმეთ, რომ ფორმა ცარიელია და დააჭირეთ შევსებას.', 'success');
    }));
    box.querySelector('pre[id$="-status"]')?.before(button);
  }

  async function getDraft({box, status, auto, inspect} = {}) {
    box?.querySelector('[data-relink]')?.remove();
    box?.querySelector('[data-replace-draft]')?.remove();
    if (!store) throw new Error('Draft: განაახლეთ გვერდი');
    if (globalThis.chrome?.runtime?.id) {
      const response = await chrome.runtime.sendMessage({type:'VHOME_FORM_REFERENCE'});
      if (!response?.ok) throw new Error('ფორმის შემოწმება ვერ მოხერხდა. განაახლეთ გვერდი.');
      if (auto || response.ref) {
        const draft = (await store.get(key))[key];
        const ref = response.ref;
        if (!draft) return null;
        // Manual retry may use a fresher capture of the same property. Never
        // silently redirect a background job to a new capture or another tab.
        if (auto && (!ref || ref.stamp !== auto.stamp || draft.raw?.extractedAt !== auto.stamp ||
            ref.source !== auto.source || ref.id !== auto.id)) {
          throw new Error('Draft შეიცვალა. ავტომატური შევსება გაუქმდა.');
        }
        if (draft.source !== ref.source || String(draft.sourceListingId) !== String(ref.id)) {
          if (!auto && inspect?.() === 'ready' && draft.sourceListingId && draft.raw?.extractedAt) {
            const link = await chrome.runtime.sendMessage({
              type:'VHOME_RELINK_FORM',source:draft.source,id:draft.sourceListingId,stamp:draft.raw.extractedAt
            });
            if (link?.ok && inspect() === 'ready') return draft;
          }
          if (!auto && box && draft.sourceListingId && draft.raw?.extractedAt) offerRelink(box, status, draft);
          throw new Error('Draft შეიცვალა. ეს ჩანართი მიბმულია ' + ref.source + ' #' + ref.id +
            '-ზე. მიმდინარე განცხადებაა ' + draft.source + ' #' + draft.sourceListingId + '.');
        }
        return draft;
      }
    }
    let transfer;
    try {
      const data = JSON.parse(await Promise.race([
        navigator.clipboard.readText(), new Promise(resolve => setTimeout(() => resolve('null'), 350))
      ]));
      const candidate = data?.listing || data;
      if (candidate?.sourceListingId && Array.isArray(candidate.images) &&
          /^(?:ss|myhome|vhome|vrgeorgia|korter)\.ge$/.test(candidate.source)) transfer = candidate;
    } catch {}
    const state = await store.get([key, cleared]);
    const current = state[key];
    const saved = Date.parse(current?.raw?.extractedAt || current?.extractedAt) || 0;
    const incoming = Date.parse(transfer?.raw?.extractedAt);
    if (incoming > Math.max(saved, state[cleared] || 0) && incoming <= Date.now()) {
      imported.set(transfer, JSON.stringify([identity(current), state[cleared]]));
      return transfer;
    }
    return current || null;
  }
  function hasValues(root, isDefault) {
    return [...root.querySelectorAll('input,textarea,[contenteditable="true"]')].some(el => {
      if (el.closest('[data-ssla-panel-behavior],header,nav,footer')) return false;
      if (el.type === 'file') return !!el.files?.length;
      if (isDefault?.(el)) return false;
      // VHome renders account defaults as text fields, not tel/email.
      if (location.hostname.endsWith('vhome.ge') && el.type === 'text' &&
          /^(?:\+995\s*\.{3}|email@example\.co(?:m)?)$/i.test(el.placeholder.trim())) return false;
      if (/^(hidden|radio|checkbox|submit|button|tel|email|search|range)$/.test(el.type)) return false;
      if (el.disabled && el.readOnly && el.id === 'buildingYear') return false;
      return !!String(el.value ?? el.textContent).trim();
    });
  }

  // Only the site's own reset operation can clear a server-restored gallery.
  // Never emulate this by removing thumbnails or overwriting individual inputs.
  function resetControl() {
    const ss = location.hostname === 'home.ss.ge';
    const labels = ['ფორმის გასუფთავება','Clear form','Reset form','Очистить форму'];
    if (/^(?:www\.)?vhome\.ge$/.test(location.hostname)) labels.push('✕ ფორმის გასუფთავება');
    if (ss && [...document.querySelectorAll('button')].some(el =>
      el.innerText.trim() === 'გააგრძელე განთავსება' && el.getClientRects().length)) {
      labels.push('დაამატე ახალი განცხადება','დაიწყე თავიდან','თავიდან დაწყება','ახლის დაწყება','ახალი განცხადების დამატება');
    }
    const controls = [...document.querySelectorAll('button,[role="button"],span,div')].filter(el =>
      !el.closest('header,nav,footer,[data-ssla-panel-behavior],a,[disabled],[aria-disabled="true"]') &&
      el.childElementCount < 5 && labels.includes(el.textContent.trim()) && el.getClientRects().length &&
      getComputedStyle(el).visibility !== 'hidden' && (el.matches('button,[role="button"]') || getComputedStyle(el).cursor === 'pointer'));
    const roots = controls.filter(el => !controls.some(parent => parent !== el && parent.contains(el)));
    return roots.length === 1 && !(roots[0].type === 'submit' && roots[0].form) ? roots[0] : null;
  }

  function offerReplace(status, listing, inspect, fill, auto, approved) {
    const box = document.querySelector('[data-ssla-panel-behavior]');
    if (!box || !listing?.sourceListingId) return 'occupied';
    box.querySelector('[data-replace-draft]')?.remove();
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.replaceDraft = '';
    button.style.cssText = 'width:100%;padding:8px;border:0;border-radius:5px;background:#fbbf24;color:#231800;cursor:pointer';
    const canReopen = ['home.ss.ge','statements.myhome.ge'].includes(location.hostname);
    const newTab = canReopen && !resetControl();
    button.textContent = (newTab ? 'ახალ ფორმაში შევსება #' : 'გასუფთავება და შევსება #') + listing.sourceListingId;
    const initialUrl = location.origin + location.pathname + location.search;
    const createPage = /^https:\/\/(?:(?:www\.)?korter\.ge\/property\/create|(?:www\.)?(?:vhome|vrgeorgia)\.ge\/upload|home\.ss\.ge\/ka\/udzravi-qoneba\/create|statements\.myhome\.ge\/ka\/statement\/create)\/?$/;
    const samePage = () => initialUrl === location.origin + location.pathname + location.search &&
      createPage.test(location.origin + location.pathname) && [...new URLSearchParams(location.search).keys()].every(key => key === 'referrer');
    if (!samePage()) {
      status('ჩანაცვლება შესაძლებელია მხოლოდ ახალი განცხადების ფორმაზე.', 'warning');
      return 'occupied';
    }
    const replace = window.__SSLA_LOG_UI.command(async event => {
      const automatic = !event && approved;
      if ((!automatic && !event?.isTrusted) || button.disabled || !button.isConnected || !samePage()) return 'occupied';
      button.disabled = true;
      try {
        await assertCurrent(listing);
        if (!samePage() || !button.isConnected || (automatic && !approved())) return 'cancelled';
        if (inspect() === 'occupied') {
          const control = newTab ? null : resetControl();
          if (!control && canReopen && !automatic && newTab) {
            const result = await chrome.runtime.sendMessage({
              type:'VHOME_REOPEN_FORM', source:listing.source, id:listing.sourceListingId, stamp:listing.raw?.extractedAt
            });
            if (!result?.ok) return status('ახალი ფორმა ვერ გაიხსნა. შეამოწმეთ მიმდინარე მონახაზი.', 'warning');
            button.remove();
            return status('შევსება გაგრძელდება ახალ ჩანართში. შედეგი შეამოწმეთ იქ.', 'warning');
          }
          if (!control) return status('საიტის გასუფთავების ღილაკი ვერ მოიძებნა. გაასუფთავეთ ფორმა და დააჭირეთ შევსებას. მონახაზი შენახულია.', 'warning');
          status('ველოდები ფორმისა და ფოტოების გასუფთავებას. საჭიროების შემთხვევაში დაადასტურეთ საიტის შეკითხვა.', 'working');
          const nativeReset = location.hostname === 'vhome.ge' && location.pathname === '/upload';
          if (nativeReset && automatic && document.hidden) {
            const focused = await chrome.runtime.sendMessage({type:'VHOME_FILL_STATE',batch:auto.batch,state:'confirmReset'});
            if (!focused?.ok || !await window.__SSLA_WAIT_STABLE(() => !document.hidden, 2000, 100)) {
              return status('VHome: გახსენით ფორმა და დაადასტურეთ ძველი მონახაზის გასუფთავება.', 'warning');
            }
            await assertCurrent(listing);
            if (!approved() || !samePage() || document.hidden || !button.isConnected ||
                resetControl() !== control || inspect() !== 'occupied') return 'cancelled';
          }
          control.click();
          if (nativeReset && !await window.__SSLA_WAIT_STABLE(() => samePage() && inspect() !== 'occupied', 2500, 100)) {
            return status('VHome: ძველი ფორმა არ გასუფთავდა. ჩანაცვლებისთვის დაადასტურეთ საიტის შეკითხვა.', 'warning');
          }
        }
        const ready = await window.__SSLA_WAIT_STABLE(() => samePage() && inspect() === 'ready', 15000, 900);
        if (!ready) return status('გასუფთავება ვერ დადასტურდა. ახალი მონაცემები არ ჩაწერილა.', 'warning');
        await assertCurrent(listing);
        if (!button.isConnected || !samePage() || inspect() !== 'ready') return;
        button.remove();
        if (automatic) return await fill(auto);
        if (auto?.batch) await chrome.runtime.sendMessage({type:'VHOME_FILL_STATE',batch:auto.batch,state:'replacing'});
        let outcome = 'error';
        try { outcome = await fill(auto) || 'error'; }
        finally {
          if (auto?.batch) await chrome.runtime.sendMessage({type:'VHOME_FILL_STATE',batch:auto.batch,state:outcome}).catch(()=>{});
        }
      } catch(error) { status('შეცდომა: ' + error.message, 'error'); }
      finally { button.disabled = false; }
    });
    button.addEventListener('click', replace);
    box.querySelector('pre[id$="-status"]')?.before(button);
    if (approved) return replace();
    if (newTab) {
      status('ფორმა ცარიელი არ არის. ახალი ფორმის შევსებისას საიტმა შეიძლება ძველი მონახაზი და ფოტოები ჩაანაცვლოს.', 'warning');
      return 'occupied';
    }
    status('ფორმა ცარიელი არ არის. ჩანაცვლება წაშლის ამ ფორმის ძველ მონაცემებსა და ფოტოებს.', 'warning');
    return 'occupied';
  }

  let activeBatch;
  function phase(state) {
    if (!activeBatch) return;
    chrome.runtime.sendMessage({type:'VHOME_FILL_STATE',batch:activeBatch,state}).catch(()=>{});
  }

  async function autoFill(status, inspect, fill) {
    if (!globalThis.chrome?.runtime?.id || !store) return;
    const events = ['pointerdown','keydown','input','change'];
    let touched = false;
    const cancel = event => { if (event.isTrusted) touched = true; };
    for (const name of events) document.addEventListener(name, cancel, true);
    let auto, outcome = 'error';
    const claim = async () => {
      const job = await chrome.runtime.sendMessage({type:'VHOME_CLAIM_FILL'});
      auto = job?.ref;
      activeBatch = auto?.batch;
      return auto;
    };
    try {
      // A loading shell may be replaced by a fresh document (VHome, login
      // redirects). Consume the one-shot job only when the form settles.
      const reference = await chrome.runtime.sendMessage({type:'VHOME_FORM_REFERENCE'});
      const pending = reference?.ref;
      if (!pending?.autoUntil || pending.autoUntil <= Date.now()) return;
      if (!reference.exact) return;
      // MyHome updates its step hash without navigating away from the form.
      const formUrl = () => location.origin + location.pathname + location.search;
      const start = Date.now(), url = formUrl();
      let readySince = 0;
      status('მოწმდება ცარიელი ფორმა · #' + pending.id, 'working');
      while (!touched && formUrl() === url && Date.now() - start < 45000) {
        const state = inspect();
        if (state === 'login' || state === 'occupied') {
          if (state === 'occupied' && Date.now() - start < 1200) {
            readySince = 0;
            await window.__SSLA_WAIT(200);
            continue;
          }
          if (!await claim()) return;
          outcome = state;
          if (state === 'login') return status('საჭიროა ავტორიზაცია. შესვლის შემდეგ დააჭირეთ ფორმის შევსებას.', 'warning');
          const listing = await getDraft({auto});
          if (listing && !touched) {
            const approved = auto.replaceExisting ? () => !touched && formUrl() === url : null;
            outcome = await offerReplace(status, listing, inspect, fill, auto, approved) || 'occupied';
            return;
          }
          return status('ფორმა შეიცვალა. შევსება შეჩერდა.', 'warning');
        }
        if (state !== 'ready') readySince = 0;
        else if (!readySince) readySince = Date.now();
        else if (Date.now() - readySince >= 900) {
          if (!await claim()) return status('ავტომატური შევსება მიუწვდომელია. გადაამოწმეთ ფორმა.', 'warning');
          const result = await window.__SSLA_LOG_UI.command(async () => {
            if (touched || formUrl() !== url || inspect() !== 'ready') {
              status('ფორმა შეიცვალა. ავტომატური შევსება გამოტოვებულია.', 'warning');
              return 'cancelled';
            }
            return await fill(auto);
          })();
          outcome = result || 'error';
          return;
        }
        await window.__SSLA_WAIT(200);
      }
      if (!await claim()) return;
      outcome = touched ? 'cancelled' : 'timeout';
      if (!touched) status('ფორმა ჯერ მზად არ არის. შეამოწმეთ და დააჭირეთ შევსებას.', 'warning');
      else if (document.querySelector('[data-ssla-panel-behavior] pre')?.innerText.startsWith('მოწმდება ცარიელი ფორმა')) {
        status('ავტომატური შევსება შეჩერდა. შევსების გასაგრძელებლად გამოიყენეთ ღილაკი.', 'warning');
      }
    } catch (error) { status('შეცდომა: ' + error.message, 'error'); }
    finally {
      activeBatch = null;
      for (const name of events) document.removeEventListener(name, cancel, true);
      if (auto?.batch) await chrome.runtime.sendMessage({
        type:'VHOME_FILL_STATE',batch:auto.batch,state:outcome
      }).catch(()=>{});
    }
  }
  window.__SSLA_DRAFT = { saveDraft, getDraft, autoFill, hasValues, assertCurrent, offerReplace, phase };
})();
