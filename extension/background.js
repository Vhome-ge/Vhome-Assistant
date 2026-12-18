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

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message) return false;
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

  if (message.type !== 'FETCH_IMAGE_AS_DATA_URL') return false;

  (async () => {
    const remaining = Math.min(15000, Number.isFinite(message.deadline) ? message.deadline - Date.now() : 15000);
    if (remaining <= 0) {
      sendResponse({ ok: false, error: 'Image download deadline expired' });
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), remaining);
    try {
      const immutable = /^https:\/\/media\.vhome\.ge\/vrgeorgia\/wm\/v\d+\/[a-f0-9]{40}\.webp$/i.test(message.url);
      const res = await fetch(message.url, { credentials: 'omit', cache: immutable ? 'default' : 'no-store', signal: controller.signal });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const contentType = res.headers.get('content-type') || 'image/jpeg';
      const buffer = await res.arrayBuffer();
      sendResponse({ ok: true, dataUrl: 'data:' + contentType + ';base64,' + arrayBufferToBase64(buffer) });
    } catch (error) {
      sendResponse({ ok: false, error: controller.signal.aborted ? 'Image timeout' : error.message || String(error) });
    } finally {
      clearTimeout(timer);
    }
  })();

  return true;
});
