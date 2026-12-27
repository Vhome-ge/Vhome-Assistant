// Vhome-Assistant | Copyright (C) 2026 Virtual Home (Vhome.ge)
// SPDX-License-Identifier: GPL-3.0-only
if (typeof importScripts === 'function') importScripts('updates.js');

// Keep the local logo private to the extension without exposing resources to sites.
let brandIcon;
function readBrandIcon() {
  if (!brandIcon) {
    brandIcon = fetch(chrome.runtime.getURL('vhome.png'))
      .then(response => {
        if (!response.ok) throw new Error('Missing brand icon');
        return response.arrayBuffer();
      })
      .then(buffer => 'data:image/png;base64,' + arrayBufferToBase64(buffer))
      .catch(() => { brandIcon = null; return ''; });
  }
  return brandIcon;
}

function arrayBufferToBase64(buffer) {
  let binary = '';
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

// Cache the exact downloaded bytes. Never reuse a thumbnail, converted copy or
// another URL that merely has a similar filename.
const photoCache = new Map();
const downloads = new Map();
const maxPhotoBytes = 128 * 1024 * 1024;
const sessionKey = 'assistant.gallery';
let photoBytes = 0, draftGeneration = 0;
let restored;

function removePhoto(url) {
  const entry = photoCache.get(url);
  if (!entry) return;
  photoBytes -= entry.buffer.byteLength;
  photoCache.delete(url);
}

chrome.storage?.onChanged?.addListener((changes, area) => {
  if (area !== 'local' || !('ssListingAssistantDraft' in changes || 'ssListingAssistantClearedAt' in changes)) return;
  draftGeneration++;
  downloads.clear();
  photoCache.clear();
  photoBytes = 0;
  restored = Promise.resolve();
  chrome.storage.session?.remove(sessionKey).catch(() => {});
});

function photoHost(url) {
  try {
    const u = new URL(url);
    if (u.protocol !== 'https:' || u.username || u.password || u.port || u.hash) return '';
    for (const name of u.searchParams.keys()) {
      if (/signature|token|auth|expires|signed|^sig$|^x-(amz|goog)-/i.test(name)) return '';
    }
    const h = u.hostname;
    if (h === 'static.ss.ge') return 'ss.ge';
    if (h.endsWith('.tnet.ge')) return 'myhome.ge';
    if (h === 'storage.googleapis.com' || /(^|\.)korter\.(ge|com)$/.test(h)) return 'korter.ge';
    if (h === 'media.vhome.ge' || h === 'res.cloudinary.com' ||
        (h === 'vrgeorgia-api.onrender.com' && u.pathname === '/api/media/watermarked')) return 'vhome.ge';
  } catch {}
  return '';
}

function remember(url, entry) {
  if (entry.buffer.byteLength > maxPhotoBytes || entry.expires <= Date.now()) return;
  removePhoto(url);
  while (photoBytes + entry.buffer.byteLength > maxPhotoBytes) removePhoto(photoCache.keys().next().value);
  photoCache.set(url, entry);
  photoBytes += entry.buffer.byteLength;
}

// Chrome may suspend the worker between copy and fill. Keep a bounded snapshot
// in RAM only, leaving session quota for form references. Never block a fill
// on a quota error or write image data to local storage.
async function snapshot(draft, urls) {
  const items = [];
  let budget = 4 * 1024 * 1024;
  for (const url of urls) {
    const entry = photoCache.get(url);
    if (!entry || entry.expires <= Date.now() || Math.ceil(entry.buffer.byteLength / 3) * 4 + url.length + 150 > budget) continue;
    const data = arrayBufferToBase64(entry.buffer);
    budget -= data.length + url.length + 150;
    items.push({url, data, type:entry.type, expires:entry.expires});
  }
  if (items.length) await chrome.storage.session.set({[sessionKey]:{stamp:draft.raw.extractedAt, id:draft.sourceListingId, items}});
}

async function restore(generation) {
  const saved = (await chrome.storage.session.get(sessionKey))[sessionKey];
  if (!saved) return;
  const state = await chrome.storage.local.get(['ssListingAssistantDraft','ssListingAssistantClearedAt']);
  const draft = state.ssListingAssistantDraft;
  if (generation !== draftGeneration || saved.id !== draft?.sourceListingId ||
      saved.stamp !== draft.raw?.extractedAt || Date.parse(saved.stamp) <= state.ssListingAssistantClearedAt) return;
  for (const {url, data, type, expires} of saved.items) {
    if (expires <= Date.now() || !draft.images.includes(url)) continue;
    const binary = atob(data);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    remember(url, {buffer:bytes.buffer, type, expires});
  }
}

async function download(url, timeout, share, generation) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    const options = {credentials:'omit', cache:'no-store', signal:controller.signal};
    let res = await fetch(url, options);
    // During VHome's v3 rollout the gallery can point to a missing rendition.
    // Only try the exact same digest on the previous watermarked CDN path.
    if (res.status === 404 && !res.redirected &&
        /^https:\/\/media\.vhome\.ge\/vrgeorgia\/wm\/v3\/[a-f0-9]{40}\.webp$/.test(url)) {
      res = await fetch(url.replace('/wm/v3/', '/wm/v2/'), {...options,redirect:'error'});
    }
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const type = (res.headers.get('content-type') || 'image/jpeg').split(';')[0].trim().toLowerCase();
    const buffer = await res.arrayBuffer();
    const policy = res.headers.get('cache-control') || '';
    const entry = {buffer, type};
    if (share && generation === draftGeneration && !res.redirected && res.status !== 206 &&
        !/no-store|no-cache|private/i.test(policy) && /^image\/(jpeg|png|webp|avif|gif)$/.test(type) &&
        buffer.byteLength && buffer.byteLength <= maxPhotoBytes) {
      const maxAge = policy.match(/(?:^|,)\s*max-age\s*=\s*"?(\d+)/i)?.[1];
      const now = Date.now();
      const expires = Date.parse(res.headers.get('expires') || '');
      const lifetime = maxAge !== undefined ? (Number(maxAge) - Number(res.headers.get('age') || 0)) * 1000
        : Number.isFinite(expires) ? expires - now : 300000;
      entry.expires = now + Math.min(1800000, lifetime);
      if (!(entry.expires > now)) return entry;
      try {
        const bitmap = await createImageBitmap(new Blob([buffer], {type}));
        bitmap.close();
        if (generation === draftGeneration) remember(url, entry);
      } catch { /* A decode failure must not poison the cache. The caller can retry. */ }
    }
    return entry;
  } catch (error) {
    if (controller.signal.aborted) throw new Error('Image timeout');
    throw error;
  } finally { clearTimeout(timer); }
}

async function getPhoto(url, timeout, share) {
  const generation = draftGeneration;
  if (!share || !photoHost(url)) return download(url, timeout, false, generation);
  restored ||= restore(generation).catch(() => {});
  await restored;
  if (generation !== draftGeneration) throw new Error('Draft changed');
  const cached = photoCache.get(url);
  if (cached) {
    removePhoto(url);
    if (cached.expires > Date.now()) {
      remember(url, cached);
      return cached;
    }
  }
  if (downloads.has(url)) return downloads.get(url);
  const request = download(url, timeout, true, generation).finally(() => {
    if (downloads.get(url) === request) downloads.delete(url);
  });
  downloads.set(url, request);
  return request;
}

async function prefetch(draft, source) {
  const generation = draftGeneration;
  const urls = [...new Set(draft.images || [])];
  let next = 0;
  async function run() {
    while (generation === draftGeneration && next < urls.length) {
      const url = urls[next++];
      if (photoHost(url) !== source) continue;
      try { await getPhoto(url, 15000, true); } catch { /* Retry on demand during fill. */ }
    }
  }
  await Promise.all(Array.from({length:Math.min(4, urls.length)}, run));
  if (generation !== draftGeneration) return {stale:true};
  const ready = urls.filter(url => photoCache.get(url)?.expires > Date.now()).length;
  await snapshot(draft, urls).catch(() => {});
  return generation === draftGeneration ? {ok:true, ready, total:urls.length} : {stale:true};
}

// Open only known blank forms. A tab stores a draft reference, never its
// contents or a listing identifier in the destination URL.
const forms = new Map([
  ['ss.ge', 'https://home.ss.ge/ka/udzravi-qoneba/create'],
  ['myhome.ge', 'https://statements.myhome.ge/ka/statement/create?referrer=myhome'],
  ['korter.ge', 'https://korter.ge/property/create'],
  ['vhome.ge', 'https://vhome.ge/upload']
]);
const formKey = id => 'assistant.form.' + id;
async function notifySource(ref, state) {
  if (!ref?.batch || !Number.isInteger(ref.originTab)) return;
  await chrome.tabs.sendMessage(ref.originTab, {
    type:'VHOME_FILL_PROGRESS', batch:ref.batch, site:ref.site, state
  }, {frameId:0}).catch(() => {});
}
chrome.tabs?.onRemoved?.addListener(async id => {
  const key = formKey(id);
  const ref = (await chrome.storage.session.get(key))[key];
  await chrome.storage.session.remove(key);
  if (ref?.autoUntil || ref?.running) await notifySource(ref,'closed');
});

function sameSourcePage(draft, url) {
  if (draft.sourceUrl === url) return true;
  if (draft.sourceUrl && draft.sourceUrl.split('#')[0] === url.split('#')[0]) return true;
  // VHome may replace the slug during hydration without changing the listing.
  if (draft.source !== 'vhome.ge') return false;
  const property = /^https:\/\/(?:www\.)?vhome\.ge\/property\/(?:[^/?#]+-)?(\d+)\/?(?:[?#].*)?$/;
  return [url,draft.sourceUrl].every(value => property.exec(value)?.[1] === String(draft.sourceListingId));
}

async function formRequest(message, sender) {
  const tab = sender.tab;
  if (sender.id !== chrome.runtime.id || sender.frameId !== 0 || !Number.isInteger(tab?.id)) return {ok:false};
  if (['VHOME_FORM_REFERENCE','VHOME_CLAIM_FILL','VHOME_RELINK_FORM','VHOME_FILL_STATE'].includes(message.type)) {
    const key = formKey(tab.id);
    const ref = (await chrome.storage.session.get(key))[key];
    if (!ref) return {ok:message.type !== 'VHOME_RELINK_FORM'};
    const target = new URL(forms.get(ref.site));
    const current = new URL(sender.url);
    if (target.origin !== current.origin || target.pathname !== current.pathname) {
      return {ok:message.type === 'VHOME_FORM_REFERENCE'};
    }
    if (message.type === 'VHOME_FORM_REFERENCE') return {ok:true, ref, exact:current.search === target.search};
    if (message.type === 'VHOME_FILL_STATE') {
      if (message.state === 'confirmReset') {
        // VHome's native confirmation is suppressed in background tabs. Only
        // leave the source tab, never interrupt a user who navigated elsewhere.
        if (ref.site !== 'vhome.ge' || !ref.running || !ref.replaceExisting || !ref.batch ||
            ref.batch !== message.batch || current.search || !Number.isInteger(ref.originTab)) return {ok:false};
        const [active] = await chrome.tabs.query({windowId:tab.windowId, active:true});
        if (active?.id !== ref.originTab && active?.id !== tab.id) return {ok:false};
        if (active.id !== tab.id) await chrome.tabs.update(tab.id, {active:true});
        return {ok:true};
      }
      if (ref.running && ref.batch && ref.batch === message.batch && ['street','fields','photos','verifying'].includes(message.state)) {
        await notifySource(ref,message.state);
        return {ok:true};
      }
      if (ref.occupied && message.state === 'replacing' && ref.batch && ref.batch === message.batch) {
        await chrome.storage.session.set({[key]:{...ref,running:true,occupied:false}});
        await notifySource(ref,'filling');
        return {ok:true};
      }
      if (!ref.running || !ref.batch || ref.batch !== message.batch ||
          !['success','warning','error','occupied','login','cancelled','timeout'].includes(message.state)) return {ok:false};
      await chrome.storage.session.set({[key]:{...ref,running:false,occupied:message.state === 'occupied'}});
      await notifySource(ref,message.state);
      return {ok:true};
    }
    if (message.type === 'VHOME_CLAIM_FILL') {
      // A temporary access check can change the query before redirecting to
      // the real form. It must neither consume the request nor receive data.
      if (!ref.autoUntil || current.search !== target.search) return {ok:true};
      const {autoUntil,...link} = ref;
      const accepted = autoUntil > Date.now();
      link.running = accepted;
      await chrome.storage.session.set({[key]:link});
      await notifySource(link,accepted ? 'filling' : 'cancelled');
      return {ok:true,ref:accepted ? link : null};
    }
    const draft = (await chrome.storage.local.get('ssListingAssistantDraft')).ssListingAssistantDraft;
    if (!draft?.sourceListingId || !draft.raw?.extractedAt || draft.source !== message.source ||
        draft.sourceListingId !== message.id || draft.raw.extractedAt !== message.stamp) return {ok:false};
    const link = {site:ref.site,source:draft.source,id:draft.sourceListingId,stamp:draft.raw.extractedAt};
    await chrome.storage.session.set({[key]:link});
    return {ok:true};
  }
  const generation = draftGeneration;
  const draft = (await chrome.storage.local.get('ssListingAssistantDraft')).ssListingAssistantDraft;
  // A confirmed retry may only reopen the same create page, never an edit
  // page, and only with the exact draft the user saw on the retry button.
  const retry = message.type === 'VHOME_REOPEN_FORM';
  const current = retry && new URL(sender.url);
  const retrySite = retry && ['ss.ge','myhome.ge'].find(site => {
    const target = new URL(forms.get(site));
    return current.origin === target.origin && current.pathname === target.pathname &&
      (!current.search || current.search === target.search);
  });
  if (!draft?.sourceListingId || !draft.raw?.extractedAt || draft.raw.extractedAt !== message.stamp ||
      (message.source && message.source !== draft.source) ||
      draft.sourceListingId !== message.id) return {ok:false, stale:true};
  // After pushState the document URL in sender can still point at the
  // previous listing. Check the live top-level tab and the click together.
  if (retry) {
    if (!retrySite || draft.source !== message.source) return {ok:false, stale:true};
  } else {
    const page = message.pageUrl || sender.url;
    if (new URL(page).origin !== new URL(sender.url).origin ||
        !sameSourcePage(draft,page) || !sameSourcePage(draft,tab.url || sender.url)) {
      return {ok:false, wrongPage:true};
    }
  }
  const source = draft.source === 'vrgeorgia.ge' ? 'vhome.ge' : draft.source;
  if (message.type === 'VHOME_PREFETCH_DRAFT') {
    if (generation !== draftGeneration || tab.incognito || !forms.has(source)) return {ok:false};
    return prefetch(draft, source);
  }
  const sites = [...forms.keys()].filter(site => site !== source &&
    (retry ? site === retrySite : message.site === 'all' || message.site === site));
  if (!sites.length || !forms.has(source)) return {ok:false};
  // Serialize tab creation only. Each portal fills independently as soon
  // as navigation starts, without waiting for another site's result.
  const opened = [], failed = [], startedAt = Date.now();
  for (const site of sites) {
    let form;
    try {
      // Bind before navigation: even a cached page may claim a job at document_idle.
      form = await chrome.tabs.create({url:'about:blank', windowId:tab.windowId, active:false});
      const ref = {site, source:draft.source, id:draft.sourceListingId, stamp:draft.raw.extractedAt};
      if (retry) {
        ref.autoUntil = Date.now() + 90000;
        ref.replaceExisting = site === 'ss.ge';
      } else if (message.site === 'all' && message.fillEmpty === true) {
        ref.autoUntil = Date.now() + 90000;
        ref.replaceExisting = message.replaceExisting === true;
        ref.originTab = tab.id;
        ref.startedAt = startedAt;
        ref.batch = message.batch;
      }
      await chrome.storage.session.set({[formKey(form.id)]:ref});
      await chrome.tabs.update(form.id,{url:forms.get(site), ...(retry ? {active:true} : {})});
      opened.push(site);
    } catch {
      failed.push(site);
      if (form) await chrome.storage.session.remove(formKey(form.id)).catch(() => {});
    }
  }
  return {ok:opened.length > 0, opened, failed};
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message) return false;
  if (message.type === 'VHOME_FORM_DELAY') {
    const page = (sender.tab?.url || sender.url || '').split(/[?#]/)[0];
    const allowed = sender.id === chrome.runtime.id && sender.frameId === 0 &&
      Number.isInteger(sender.tab?.id) && [...forms.values()].some(url => url.split('?')[0] === page);
    if (!allowed || !Number.isInteger(message.ms) || message.ms < 1 || message.ms > 1800) {
      sendResponse({ok:false});
      return false;
    }
    setTimeout(() => sendResponse({ok:true}), message.ms);
    return true;
  }
  if (['VHOME_OPEN_FORM','VHOME_REOPEN_FORM','VHOME_FORM_REFERENCE','VHOME_PREFETCH_DRAFT','VHOME_CLAIM_FILL','VHOME_RELINK_FORM','VHOME_FILL_STATE'].includes(message.type)) {
    formRequest(message, sender).then(sendResponse, () => sendResponse({ok:false}));
    return true;
  }
  if (message.type === 'VHOME_BRAND_ICON' && sender.id === chrome.runtime.id) {
    readBrandIcon().then(sendResponse);
    return true;
  }

  if (message.type === 'KORTER_AUTOCOMPLETE_CLICK' || message.type === 'SS_WIZARD_CLICK') {
    (async () => {
      const tabId = sender?.tab?.id;
      const tabUrl = sender?.tab?.url || '';
      const x = Number(message.x);
      const y = Number(message.y);
      const allowedUrl = message.type === 'SS_WIZARD_CLICK'
        ? /^https:\/\/home\.ss\.ge\/ka\/udzravi-qoneba\/create(?:[?#]|$)/.test(tabUrl)
        : /^https:\/\/korter\.ge\//.test(tabUrl);
      if (!Number.isInteger(tabId) || !allowedUrl || !Number.isFinite(x) || !Number.isFinite(y)) {
        sendResponse({ ok: false, error: 'Invalid site click request' });
        return;
      }

      const target = { tabId };
      let attached = false;
      try {
        await chrome.debugger.attach(target, '1.3');
        attached = true;
        const point = { x: Math.round(x), y: Math.round(y) };
        await chrome.debugger.sendCommand(target, 'Input.dispatchMouseEvent', {
          type: 'mouseMoved', ...point, button: 'none', buttons: 0
        });
        await chrome.debugger.sendCommand(target, 'Input.dispatchMouseEvent', {
          type: 'mousePressed', ...point, button: 'left', buttons: 1, clickCount: 1
        });
        await chrome.debugger.sendCommand(target, 'Input.dispatchMouseEvent', {
          type: 'mouseReleased', ...point, button: 'left', buttons: 0, clickCount: 1
        });
        sendResponse({ ok: true });
      } catch (error) {
        sendResponse({ ok: false, error: error?.message || String(error) });
      } finally {
        if (attached) {
          try { await chrome.debugger.detach(target); } catch (_) { /* already detached */ }
        }
      }
    })();
    return true;
  }

  if (message.type !== 'FETCH_IMAGE_AS_DATA_URL' || sender.id !== chrome.runtime.id || !sender.tab) return false;
  const remaining = Math.min(15000, Number.isFinite(message.deadline) ? message.deadline - Date.now() : 15000);
  if (remaining <= 0) {
    sendResponse({ok:false, error:'Image download deadline expired'});
    return false;
  }
  getPhoto(message.url, remaining, !sender.tab.incognito)
    .then(({buffer,type}) => sendResponse({ok:true, dataUrl:'data:' + type + ';base64,' + arrayBufferToBase64(buffer)}))
    .catch(error => sendResponse({ok:false, error:error.message || String(error)}));

  return true;
});
