// Vhome-Assistant | Copyright (C) 2026 Virtual Home (Vhome.ge)
// SPDX-License-Identifier: GPL-3.0-only
(() => {
  if (window.__SSLA_VR_PHOTO_KEY) return;
  const watermarked = /^\/vrgeorgia\/wm\/v\d+\/([a-f0-9]{40})\.webp$/i;
  // Identify the underlying photo without changing the URL sent to the uploader.
  window.__SSLA_VR_PHOTO_KEY = (value) => {
    try {
      let url = new URL(value);
      const isHttps = (u) => u.protocol === 'https:' && !u.username && !u.password && !u.port;
      if (!isHttps(url)) return '';
      if (url.hostname === 'vrgeorgia-api.onrender.com' && url.pathname === '/api/media/watermarked') {
        url = new URL(url.searchParams.get('url'));
        if (!isHttps(url)) return '';
      }
      if (url.hostname !== 'res.cloudinary.com' && url.hostname !== 'media.vhome.ge') return '';
      const digest = url.hostname === 'media.vhome.ge' && url.pathname.match(watermarked)?.[1];
      if (digest) return 'wm/' + digest.toLowerCase();
      if (url.hostname === 'media.vhome.ge' && !/^\/(?:vrgeorgia|vhome)\/properties\//i.test(url.pathname)) return '';
      const photo = url.pathname.match(/\/(?:vrgeorgia|vhome)\/properties\/(.+)$/i)?.[1];
      if (!photo || /logo|avatar|placeholder|no-image|(?:^|\/)icons?(?:\/|[._-])/i.test(decodeURIComponent(photo))) return '';
      return photo.replace(/(?:_thumb|-thumb|_thumbnail|-thumbnail)(?=\.)/gi, '')
        .replace(/\.(?:avif|jpg|jpeg|png|webp)$/i, '');
    } catch { return ''; }
  };

  async function watermarkKey(source) {
    if (typeof source !== 'string' || !source.startsWith('https://media.vhome.ge/vrgeorgia/properties/') ||
        !window.__SSLA_VR_PHOTO_KEY(source) || !globalThis.crypto?.subtle) return '';
    const hash = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(source));
    return 'wm/' + Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, '0')).join('');
  }

  // VHome can return 404 while its watermarked WebP is being generated. The
  // page's retry URL is usable only if it identifies this exact gallery photo.
  window.__SSLA_VR_RETRIES = async (images, schema) => {
    const needed = new Set(images.map(window.__SSLA_VR_PHOTO_KEY).filter(key => key.startsWith('wm/')));
    if (!needed.size || !globalThis.crypto?.subtle) return {};
    const candidates = new Set([].concat(schema?.image || []).map(item =>
      typeof item === 'string' ? item : item?.contentUrl || item?.url));
    // VHome caps JSON-LD at 12. Its streamed gallery includes the remaining
    // media references. Never trust their order or use an unmatched reference.
    for (const script of document.querySelectorAll('script:not([src])')) {
      const text = script.textContent;
      if (!text.includes('media.vhome.ge/vrgeorgia/properties/')) continue;
      for (const match of text.matchAll(/https:\/\/media\.vhome\.ge\/vrgeorgia\/properties\/[\w./-]+\.(?:jpe?g|webp|png|avif)\b/gi)) {
        candidates.add(match[0]);
      }
    }
    for (const { name } of performance.getEntriesByType('resource')) {
      if (name.startsWith('https://vrgeorgia-api.onrender.com/api/media/watermarked?')) {
        candidates.add(new URL(name).searchParams.get('url'));
      }
    }
    const retries = {};
    await Promise.all(Array.from(candidates, async source => {
      const key = await watermarkKey(source);
      if (needed.has(key)) retries[key] = source;
    }));
    return retries;
  };

  // All destination adapters consult the same worker first, even when the
  // page could download the image itself. Keep the page fallback for CORS sites.
  window.__SSLA_FETCH_IMAGE = async (url, timeout = 15000) => {
    const deadline = Date.now() + timeout;
    const worker = globalThis.chrome?.runtime?.sendMessage;
    const vr = window.__SSLA_VR_PHOTO_KEY(url);
    async function fromWorker() {
      let timer;
      const reply = await Promise.race([
        chrome.runtime.sendMessage({type:'FETCH_IMAGE_AS_DATA_URL', url, deadline}),
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error('Image timeout')), Math.max(0, deadline - Date.now()));
        })
      ]).finally(() => clearTimeout(timer));
      if (!reply?.ok || !reply.dataUrl) throw new Error(reply?.error || 'Image download failed');
      const comma = reply.dataUrl.indexOf(',');
      const type = reply.dataUrl.slice(5, comma).split(';')[0].trim().toLowerCase();
      const binary = atob(reply.dataUrl.slice(comma + 1));
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
      return new Blob([bytes], {type});
    }
    const workerFirst = worker && (vr || chrome.runtime.id);
    if (workerFirst) {
      try { return await fromWorker(); }
      catch (error) {
        if (vr || Date.now() >= deadline || /^HTTP (?!401|403)/.test(error.message)) throw error;
      }
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), Math.max(0, deadline - Date.now()));
    try {
      const res = await fetch(url, {signal:controller.signal, cache:'no-store'});
      if (res.ok) return await res.blob();
    } catch (error) {
      if (controller.signal.aborted) throw error;
    } finally { clearTimeout(timer); }
    if (worker && !workerFirst) return fromWorker();
    throw new Error('ფოტო ვერ ჩამოიტვირთა: ' + url);
  };

  async function mapWithConcurrency(items, limit, worker) {
    const results = new Array(items.length);
    let next = 0;
    const run = async () => {
      while (next < items.length) {
        const index = next++;
        results[index] = await worker(items[index], index);
      }
    };
    await Promise.all(Array.from({ length: Math.min(Math.max(1, limit), items.length) }, run));
    return results;
  }

  // Prepare in parallel, but only hand a complete, ordered batch to the site.
  async function prepareFiles(listing, urls) {
    const files = await mapWithConcurrency(urls, 6, async (url, index) => {
      try {
        const blob = await window.__SSLA_PHOTO_FILE(listing, url, 2);
        const ext = blob.type === 'image/png' ? 'png' : 'jpg';
        return new File([blob], String(index + 1).padStart(2, '0') + '.' + ext, {type:blob.type || 'image/jpeg'});
      } catch { return null; }
    });
    const missing = files.flatMap((file, index) => file ? [] : [index + 1]);
    if (missing.length) return {error:'ფოტოები: ატვირთვა არ დაწყებულა. ვერ ჩამოიტვირთა: ' + missing.join(', ')};
    return {files};
  }

  // React to a gallery image becoming ready, with a timer for cached images
  // and portals that update thumbnails in place without another load event.
  function waitForImage(root, timeout) {
    return new Promise(resolve => {
      const done = event => {
        if (event && event.target.tagName !== 'IMG') return;
        clearTimeout(timer);
        root.removeEventListener('load',done,true);
        resolve();
      };
      const timer = setTimeout(done,timeout);
      root.addEventListener('load',done,true);
    });
  }
  window.__SSLA_PHOTOS = {mapWithConcurrency, prepareFiles, waitForImage};
  window.__SSLA_PHOTO_FILE = async (listing, url, attempts = 1, deadline = Infinity) => {
    const key = window.__SSLA_VR_PHOTO_KEY(url);
    const source = key.startsWith('wm/') && listing.raw?.photoRetries?.[key];
    let backup = '';
    if (key.startsWith('wm/')) attempts = Math.max(attempts, 3);
    for (let i = 0; i < attempts; i++) {
      try {
        const remaining = deadline - Date.now();
        if (remaining <= 0) throw new Error('Image timeout');
        const timeout = Math.min(remaining, Number.isFinite(deadline) && i === 0 ? 8000 : 15000);
        const blob = await window.__SSLA_FETCH_IMAGE(i === 1 && backup ? backup : url, timeout);
        if (!blob?.size || !/^image\/(?:jpeg|png|webp|avif|gif)$/i.test(blob.type)) throw new Error('Invalid photo');
        const native = /^image\/(?:jpeg|png)$/i.test(blob.type);
        const bitmap = await createImageBitmap(blob);
        if (native) { bitmap.close(); return blob; }
        const canvas = document.createElement('canvas');
        try {
          canvas.width = bitmap.width;
          canvas.height = bitmap.height;
          const ctx = canvas.getContext('2d');
          ctx.fillStyle = '#fff';
          ctx.fillRect(0, 0, bitmap.width, bitmap.height);
          ctx.drawImage(bitmap, 0, 0);
        } finally { bitmap.close(); }
        return await new Promise((resolve, reject) => canvas.toBlob(
          out => out?.size ? resolve(out) : reject(new Error('Photo conversion failed')), 'image/jpeg', 0.92));
      } catch (error) {
        if (i + 1 === attempts || Date.now() >= deadline) throw error;
        if (i === 0 && source && await watermarkKey(source) === key) {
          backup = 'https://vrgeorgia-api.onrender.com/api/media/watermarked?url=' + encodeURIComponent(source);
          // A missing CDN object has a separate, validated watermarked endpoint.
          // Retain backoff on throttling, timeouts and server errors.
          if (error.message === 'HTTP 404') continue;
        }
        await new Promise(resolve => setTimeout(resolve, 450 * (i + 1)));
      }
    }
  };
})();
