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

// Only immutable VHome WebPs are shared across destination tabs. Keep the
// original bytes, not a site's resized preview or an already-converted JPEG.
const photoCache = new Map();
const maxPhotoBytes = 24 * 1024 * 1024;
const maxPhotoAge = 5 * 60 * 1000;
let photoBytes = 0, draftGeneration = 0;

function removePhoto(key) {
  const entry = photoCache.get(key);
  if (!entry) return;
  clearTimeout(entry.timer);
  photoBytes -= entry.buffer.byteLength;
  photoCache.delete(key);
}

chrome.storage?.onChanged?.addListener((changes, area) => {
  if (area !== 'local' || !('ssListingAssistantDraft' in changes || 'ssListingAssistantClearedAt' in changes)) return;
  draftGeneration++;
  for (const key of photoCache.keys()) removePhoto(key);
});

function stagePhoto(key, buffer, type) {
  if (!buffer.byteLength || buffer.byteLength > maxPhotoBytes || !/^image\/webp(?:;|$)/i.test(type)) return;
  removePhoto(key);
  while (photoCache.size >= 32 || photoBytes + buffer.byteLength > maxPhotoBytes) {
    removePhoto(photoCache.keys().next().value);
  }
  const token = crypto.randomUUID();
  const timer = setTimeout(() => removePhoto(key), maxPhotoAge);
  photoCache.set(key, { token, buffer, type, timer, decoded: false, expires: Date.now() + maxPhotoAge });
  photoBytes += buffer.byteLength;
  return token;
}

function sendImage(send, buffer, type, token) {
  send({ ok: true, dataUrl: 'data:' + type + ';base64,' + arrayBufferToBase64(buffer), token });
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
chrome.tabs?.onRemoved?.addListener(id => chrome.storage.session.remove(formKey(id)));

async function formRequest(message, sender) {
  const tab = sender.tab;
  if (sender.id !== chrome.runtime.id || sender.frameId !== 0 || !Number.isInteger(tab?.id)) return {ok:false};
  if (message.type === 'VHOME_FORM_REFERENCE') {
    const key = formKey(tab.id);
    const ref = (await chrome.storage.session.get(key))[key];
    if (!ref) return {ok:true};
    const target = new URL(forms.get(ref.site));
    const current = new URL(sender.url);
    return {ok:true, ref:target.origin === current.origin && target.pathname === current.pathname ? ref : null};
  }
  const draft = (await chrome.storage.local.get('ssListingAssistantDraft')).ssListingAssistantDraft;
  if (!draft?.sourceListingId || !draft.raw?.extractedAt || draft.raw.extractedAt !== message.stamp ||
      draft.sourceUrl !== sender.url || draft.sourceListingId !== message.id) return {ok:false, stale:true};
  const source = draft.source === 'vrgeorgia.ge' ? 'vhome.ge' : draft.source;
  const sites = [...forms.keys()].filter(site => site !== source && (message.site === 'all' || message.site === site));
  if (!sites.length || !forms.has(source)) return {ok:false};
  const opened = [];
  for (const site of sites) {
    const form = await chrome.tabs.create({url:forms.get(site), windowId:tab.windowId, active:false});
    const ref = {site, source:draft.source, id:draft.sourceListingId, stamp:draft.raw.extractedAt};
    await chrome.storage.session.set({[formKey(form.id)]:ref});
    opened.push(site);
  }
  return {ok:true, opened};
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message) return false;
  if (message.type === 'VHOME_OPEN_FORM' || message.type === 'VHOME_FORM_REFERENCE') {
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

  if (message.type === 'VHOME_PHOTO_DECODED') {
    if (sender.id !== chrome.runtime.id || sender.tab?.incognito) return false;
    const entry = photoCache.get(message.url);
    if (entry && entry.token === message.token) entry.decoded = true;
    return false;
  }
  if (message.type !== 'FETCH_IMAGE_AS_DATA_URL') return false;

  (async () => {
    const remaining = Math.min(15000, Number.isFinite(message.deadline) ? message.deadline - Date.now() : 15000);
    if (remaining <= 0) {
      sendResponse({ ok: false, error: 'Image download deadline expired' });
      return;
    }
    const immutable = /^https:\/\/media\.vhome\.ge\/vrgeorgia\/wm\/v\d+\/[a-f0-9]{40}\.webp$/i.test(message.url);
    const share = immutable && sender.id === chrome.runtime.id && sender.tab && !sender.tab.incognito;
    const generation = draftGeneration;
    const cached = share && photoCache.get(message.url);
    if (cached?.decoded && cached.expires > Date.now()) {
      sendImage(sendResponse, cached.buffer, cached.type);
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), remaining);
    try {
      const res = await fetch(message.url, { credentials: 'omit', cache: immutable ? 'default' : 'no-store', signal: controller.signal });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const contentType = res.headers.get('content-type') || 'image/jpeg';
      const buffer = await res.arrayBuffer();
      let token;
      if (share && generation === draftGeneration && !res.redirected &&
          !/no-store|no-cache|private/i.test(res.headers.get('cache-control') || '')) {
        token = stagePhoto(message.url, buffer, contentType);
      }
      sendImage(sendResponse, buffer, contentType, token);
    } catch (error) {
      sendResponse({ ok: false, error: controller.signal.aborted ? 'Image timeout' : error.message || String(error) });
    } finally {
      clearTimeout(timer);
    }
  })();

  return true;
});
