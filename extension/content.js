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

  // VHome's CDN has no CORS header. Use the existing extension worker directly
  // on these hosts rather than transferring the same image twice per attempt.
  window.__SSLA_FETCH_IMAGE = async (url, timeout = 15000) => {
    const deadline = Date.now() + timeout;
    const worker = globalThis.chrome?.runtime?.sendMessage;
    if (!worker || !window.__SSLA_VR_PHOTO_KEY(url)) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeout);
      try {
        const res = await fetch(url, { signal: controller.signal });
        if (res.ok) return await res.blob();
      } catch (error) {
        if (controller.signal.aborted) throw error;
      } finally { clearTimeout(timer); }
    }
    if (worker) {
      let timer;
      const reply = await Promise.race([
        chrome.runtime.sendMessage({ type: 'FETCH_IMAGE_AS_DATA_URL', url, deadline }),
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error('Image timeout')), Math.max(0, deadline - Date.now()));
        })
      ]).finally(() => clearTimeout(timer));
      if (reply?.ok && reply.dataUrl) {
        // Do not issue a second fetch(data:...) in the destination page.
        const comma = reply.dataUrl.indexOf(',');
        const type = reply.dataUrl.slice(5, comma).split(';')[0].trim().toLowerCase();
        const binary = atob(reply.dataUrl.slice(comma + 1));
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
        return new Blob([bytes], {type});
      }
      if (reply?.error) throw new Error(reply.error);
    }
    throw new Error('ფოტო ვერ ჩამოიტვირთა: ' + url);
  };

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
        if (native && !Number.isFinite(deadline)) return blob;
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

(() => {
  if (window.__SSLA_LOG_UI) return;

  // A late match still gets its full stability window. Returning a control
  // instead of true restarts confirmation if the site replaces the element.
  window.__SSLA_WAIT_STABLE = async (read, timeout, stableMs = 150) => {
    const deadline = performance.now() + timeout;
    let candidate = null, since = 0;
    while (true) {
      const value = read();
      const now = performance.now();
      if (!value || value !== candidate) {
        if (now > deadline) return null;
        candidate = value;
        since = now;
      } else if (now - since >= stableMs) return value;
      await new Promise(resolve => setTimeout(resolve, 50));
    }
  };

  const clean = (value) => String(value ?? '').replace(/\s+/g, ' ').trim();
  const escapeHtml = (value) => String(value).replace(/[&<>]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[ch]));

  function isNotApplicable(line) {
    const text = clean(line);
    if (!text) return false;
    if (/^(?:ტერასა|ვერანდა|ლოჯია|მოსაცდელი სივრცე|სამზარეულოს ფართი|ეზოს \/ მიწის ფართი|მინა-პაკეტი).*ველი ვერ მოიძებნა/.test(text)) return true;
    return /(?:ამ საიტზე|არ მოითხოვება|არასავალდებულო).*?(?:ველი არ არის|არ არის საჭირო)/.test(text);
  }

  function isWarning(line) {
    const text = clean(line);
    return /შესაბამისობა ვერ მოიძებნა|\b(?:unmatched|needs_review|ambiguous|missing_source_street)\b|წყაროდან ქალაქი ვერ განისაზღვრა|მონაცემი ცარიელია|ფოტოები:\s*არ არის$|ნომერი არ არის|რუკა\/GPS:.*ვერ დადასტურდა|გამოტოვა|ვერ შეივსო|შესამოწმებელია|^(?:კონდიციონერი|ინტერნეტი|ელექტროობა|წყალი|ბაღი(?:\/ეზო)?|ეზო|სათავსო|სარდაფი|ავტოფარეხი):\s*ვარიანტი ვერ მოიძებნა/i.test(text);
  }

  function isFatal(line) {
    const text = clean(line);
    if (!text || isNotApplicable(text) || isWarning(text)) return false;
    return /^შეცდომა(?:\s|:|-|$)|\b(?:error|failed)\b|(?:input|ველი|dropdown|textarea) ვერ მოიძებნა|disabled|ვარიანტი ვერ მოიძებნა|ვერ დადასტურდა|ვერ აირჩა|ვერ ჩამოიტვირთა|validation|არ შესრულდა/i.test(text);
  }

  function classify(line) {
    const text = clean(line);
    if (!text) return 'neutral';
    if (/^შეცდომა(?:\s|:|-|$)/.test(text)) return 'error';
    if (/^(?:შეივსო:|ყველაფერი შეივსო|ამ საიტზე ველი არ არის|ამ საიტზე არ მოითხოვება)/.test(text) || /(?:SS ქუჩა|MyHome ქუჩა|MyHome შესაბამისობა|Korter ქუჩა):.*\((?:matched|observed[_ ]autocomplete)/i.test(text)) return 'success';
    if (isFatal(text)) return 'error';
    if (isWarning(text)) return 'warning';
    return 'neutral';
  }

  function resultGroups(result) {
    const skipped = (result?.skipped || []).filter(Boolean);
    return {
      filled: (result?.filled || []).filter(Boolean),
      notApplicable: skipped.filter(isNotApplicable),
      errors: skipped.filter(isFatal),
      warnings: skipped.filter((line) => !isNotApplicable(line) && !isFatal(line))
    };
  }

  function completionMessage(result) {
    const groups = resultGroups(result);
    const lines = ['დასრულდა.', '', 'შეივსო:', ...(groups.filled.length ? groups.filled : ['-'])];
    if (groups.notApplicable.length) lines.push('', 'ამ საიტზე ველი არ არის / არ მოითხოვება:', ...groups.notApplicable);
    if (groups.errors.length) lines.push('', 'შეცდომა - ვერ შეივსო:', ...groups.errors);
    if (groups.warnings.length) lines.push('', 'გამოტოვა / შესამოწმებელია:', ...groups.warnings);
    if (!groups.notApplicable.length && !groups.errors.length && !groups.warnings.length) lines.push('', 'ყველაფერი შეივსო ✓');
    return lines.join('\n');
  }

  function completionMode(result) {
    const groups = resultGroups(result);
    return groups.errors.length ? 'error' : groups.warnings.length ? 'warning' : 'success';
  }

  function statusMode(text, workingPattern) {
    if (workingPattern?.test(text)) return 'working';
    const lines = String(text || '').split(/\n+/);
    if (lines.some(isFatal)) return 'error';
    if (lines.some(isWarning)) return 'warning';
    if (/დასრულდა|შენახულია/.test(text)) return 'success';
    return '';
  }

  function render(text, prefix) {
    let section = 'neutral';
    return String(text || '').split('\n').map((line) => {
      const value = clean(line);
      if (/^(?:შეივსო:|ყველაფერი შეივსო|ამ საიტზე ველი არ არის|ამ საიტზე არ მოითხოვება)/.test(value)) section = 'success';
      else if (/^შეცდომა/.test(value)) section = 'error';
      else if (/^(?:გამოტოვა|ვერ შეივსო)/.test(value)) section = 'warning';
      const explicit = classify(value);
      const kind = explicit === 'neutral' ? section : explicit;
      return '<span class="' + prefix + '-log-line ' + prefix + '-log-' + kind + '">' + escapeHtml(line || ' ') + '</span>';
    }).join('');
  }

  function installPanelBehavior(box, options = {}) {
    if (!box || box.dataset.sslaPanelBehavior === '1') return;
    box.dataset.sslaPanelBehavior = '1';

    const body = box.querySelector(options.bodySelector || '[data-assistant-body]');
    if (body) {
      const credit = document.createElement('a');
      credit.href = 'https://vhome.ge/';
      credit.target = '_blank';
      credit.rel = 'noopener noreferrer';
      credit.style.cssText = 'display:block;color:#86efac;font:12px/1.5 Arial,sans-serif;margin-top:7px;text-decoration:none';
      credit.textContent = 'Virtual Home | Vhome.ge';
      body.append(credit);
    }
    if (body && globalThis.chrome?.storage?.local && chrome.storage.onChanged) {
      const notice = document.createElement('div');
      notice.style.cssText = 'color:#93c5fd;font:12px/1.4 Arial,sans-serif;margin:4px 0';
      body.prepend(notice);
      const updateNotice = (state, auto) => {
        const v = state?.version;
        const text = state?.state === 'pending' && auto !== false
          ? 'განახლება ' + v + ' გაგრძელდება მიმდინარე მოქმედების დასრულების შემდეგ.'
          : state?.state === 'setup' ? 'განახლებისთვის საჭიროა Vhome-Assistant Setup.'
          : state?.state === 'updated' && v === chrome.runtime.getManifest().version &&
            Date.now() - state.checked < 86400000 ? 'განახლდა: ' + v : '';
        notice.textContent = text;
        notice.hidden = !text;
      };
      const refreshNotice = () => chrome.storage.local.get(['updateStatus', 'autoUpdate'],
        data => updateNotice(data?.updateStatus, data?.autoUpdate));
      chrome.storage.onChanged.addListener((changes, scope) => {
        if (scope === 'local' && (changes.updateStatus || changes.autoUpdate)) refreshNotice();
      });
      refreshNotice();
    }
    const minimizeButton = box.querySelector(options.minimizeSelector || '[data-assistant-minimize]');
    const header = box.firstElementChild;
    const title = header?.querySelector('strong');
    if (title) {
      title.textContent = globalThis.chrome?.runtime?.getManifest?.().name || 'Vhome-Assistant';
      title.style.cssText = 'display:flex;align-items:center;gap:7px;min-width:0;line-height:1.3';
      const link = document.createElement('a');
      link.href = 'https://vhome.ge/';
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.title = 'Vhome.ge | Virtual Home';
      link.setAttribute('aria-label', link.title);
      link.draggable = false;
      link.style.cssText = 'display:block;flex:0 0 24px;width:24px;height:24px;cursor:pointer';
      const icon = document.createElement('img');
      icon.alt = 'Vhome';
      icon.draggable = false;
      icon.style.cssText = 'display:block;width:24px;height:24px;object-fit:contain;border-radius:4px';
      link.append(icon);
      globalThis.chrome?.runtime?.sendMessage?.({ type: 'VHOME_BRAND_ICON' }, src => {
        if (chrome.runtime.lastError || typeof src !== 'string' || !src.startsWith('data:image/png;base64,')) return;
        icon.onload = () => title.prepend(link);
        icon.src = src;
      });
    }
    const stateIcon = header?.querySelector('span[id$="-state"]');
    const actions = minimizeButton?.parentElement;
    if (!body || !minimizeButton || !header) return;

    const storageKey = 'ssla-panel-layout:' + box.id;
    const expanded = {
      width: box.style.width || '320px',
      padding: box.style.padding || '12px',
      height: box.style.height || '',
      minHeight: box.style.minHeight || '',
      headerMargin: header.style.marginBottom || '8px',
      headerMinHeight: header.style.minHeight || '',
      headerJustify: header.style.justifyContent || 'space-between',
      actionGap: actions?.style.gap || '7px',
      buttonPadding: minimizeButton.style.padding || '3px 7px',
      buttonWidth: minimizeButton.style.width || '',
      buttonHeight: minimizeButton.style.height || '',
      buttonFontSize: minimizeButton.style.fontSize || '',
      buttonLineHeight: minimizeButton.style.lineHeight || ''
    };
    let collapsed = false;
    let interacted = false;
    let drag = null;

    const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
    const save = () => {
      const rect = box.getBoundingClientRect();
      const value = {
        left: Math.round(rect.left),
        top: Math.round(rect.top),
        collapsed
      };
      try { localStorage.setItem(storageKey, JSON.stringify(value)); } catch {}
      if (globalThis.chrome?.storage?.local) {
        try { chrome.storage.local.set({ [storageKey]: value }); } catch {}
      }
    };

    const applyPosition = (value) => {
      if (!Number.isFinite(value?.left) || !Number.isFinite(value?.top)) return;
      const rect = box.getBoundingClientRect();
      const maxLeft = Math.max(6, window.innerWidth - rect.width - 6);
      const maxTop = Math.max(6, window.innerHeight - rect.height - 6);
      box.style.left = clamp(value.left, 6, maxLeft) + 'px';
      box.style.top = clamp(value.top, 6, maxTop) + 'px';
      box.style.right = 'auto';
      box.style.bottom = 'auto';
    };

    const keepVisible = () => {
      const rect = box.getBoundingClientRect();
      const maxLeft = Math.max(6, window.innerWidth - rect.width - 6);
      const maxTop = Math.max(6, window.innerHeight - rect.height - 6);
      const left = clamp(rect.left, 6, maxLeft);
      const top = clamp(rect.top, 6, maxTop);
      if (Math.abs(left - rect.left) < 1 && Math.abs(top - rect.top) < 1) return;
      box.style.left = left + 'px';
      box.style.top = top + 'px';
      box.style.right = 'auto';
      box.style.bottom = 'auto';
      save();
    };

    const setCollapsed = (next, persist = true) => {
      const anchor = box.getBoundingClientRect();
      collapsed = Boolean(next);
      const targetWidth = collapsed ? 55 : (Number.parseFloat(expanded.width) || anchor.width);
      const targetHeight = collapsed ? 55 : (Number.parseFloat(expanded.height || expanded.minHeight) || anchor.height);
      const maxLeft = Math.max(6, window.innerWidth - targetWidth - 6);
      const maxTop = Math.max(6, window.innerHeight - targetHeight - 6);
      body.style.display = collapsed ? 'none' : '';
      box.style.width = collapsed ? '55px' : expanded.width;
      box.style.height = collapsed ? '55px' : expanded.height;
      box.style.padding = collapsed ? '5px' : expanded.padding;
      box.style.minHeight = collapsed ? '55px' : expanded.minHeight;
      header.style.marginBottom = collapsed ? '0' : expanded.headerMargin;
      header.style.minHeight = collapsed ? '45px' : expanded.headerMinHeight;
      header.style.justifyContent = collapsed ? 'center' : expanded.headerJustify;
      if (title) title.style.display = collapsed ? 'none' : 'flex';
      if (stateIcon) stateIcon.style.display = collapsed ? 'none' : '';
      if (actions) actions.style.gap = collapsed ? '4px' : expanded.actionGap;
      minimizeButton.style.padding = collapsed ? '0' : expanded.buttonPadding;
      minimizeButton.style.width = collapsed ? '34px' : expanded.buttonWidth;
      minimizeButton.style.height = collapsed ? '34px' : expanded.buttonHeight;
      minimizeButton.style.fontSize = collapsed ? '22px' : expanded.buttonFontSize;
      minimizeButton.style.lineHeight = collapsed ? '1' : expanded.buttonLineHeight;
      minimizeButton.style.background = collapsed ? '#16a34a' : '#2563eb';
      minimizeButton.textContent = collapsed ? '+' : '-';
      minimizeButton.title = collapsed ? 'ასისტენტის გახსნა' : 'ასისტენტის ჩაკეცვა';
      minimizeButton.setAttribute('aria-label', minimizeButton.title);
      box.style.left = clamp(anchor.right - targetWidth, 6, maxLeft) + 'px';
      box.style.top = clamp(anchor.top, 6, maxTop) + 'px';
      box.style.right = 'auto';
      box.style.bottom = 'auto';
      if (persist) save();
    };

    box.style.transition = '';
    header.style.cursor = 'grab';
    header.style.userSelect = 'none';
    header.addEventListener('pointerdown', (event) => {
      if (event.button !== 0 || event.target.closest('button, a')) return;
      const rect = box.getBoundingClientRect();
      drag = { offsetX: event.clientX - rect.left, offsetY: event.clientY - rect.top };
      header.style.cursor = 'grabbing';
      event.preventDefault();
    });
    window.addEventListener('pointermove', (event) => {
      if (!drag) return;
      const rect = box.getBoundingClientRect();
      const maxLeft = Math.max(6, window.innerWidth - rect.width - 6);
      const maxTop = Math.max(6, window.innerHeight - rect.height - 6);
      box.style.left = clamp(event.clientX - drag.offsetX, 6, maxLeft) + 'px';
      box.style.top = clamp(event.clientY - drag.offsetY, 6, maxTop) + 'px';
      box.style.right = 'auto';
      box.style.bottom = 'auto';
      interacted = true;
    });
    window.addEventListener('pointerup', () => {
      if (!drag) return;
      drag = null;
      header.style.cursor = 'grab';
      save();
    });
    window.addEventListener('resize', keepVisible);
    minimizeButton.addEventListener('click', (event) => {
      event.stopPropagation();
      interacted = true;
      setCollapsed(!collapsed);
    });

    setCollapsed(false, false);
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem(storageKey) || 'null'); } catch {}
    if (saved) {
      setCollapsed(saved.collapsed, false);
      applyPosition(saved);
      keepVisible();
    }
    if (!saved && globalThis.chrome?.storage?.local) {
      try {
        chrome.storage.local.get([storageKey], (data) => {
          if (interacted || !data?.[storageKey]) return;
          setCollapsed(data[storageKey].collapsed, false);
          applyPosition(data[storageKey]);
        });
      } catch {}
    }
  }

  function command(action) {
    return async function (...args) {
      if (!globalThis.chrome?.runtime?.id) return action(...args);
      const port = chrome.runtime.connect({ name: 'assistant.job' });
      const ready = await new Promise(resolve => {
        port.onMessage.addListener(message => resolve(message === 'ready'));
        port.onDisconnect.addListener(() => resolve(false));
      });
      if (!ready) return;
      try { return await action(...args); }
      finally { port.disconnect(); }
    };
  }
  window.__SSLA_LOG_UI = { completionMessage, completionMode, statusMode, render, installPanelBehavior, command };
})();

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

(() => {
  if (!location.hostname.includes('home.ss.ge')) return;
  if (window.__ssListingAssistantV0520) return;
  window.__ssListingAssistantV0520 = true;
  document.getElementById('ss-listing-assistant')?.remove();

  const { saveDraft, getDraft } = window.__SSLA_DRAFT;
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const clean = (value) => String(value ?? '').replace(/\s+/g, ' ').trim();
  const isListingPage = () => location.href.includes('/udzravi-qoneba/') && !location.href.includes('/create') && Boolean(inferListingId(location.href));
  const isCreatePage = () => !isListingPage() && looksLikeRealPlacementPage();

  function panel() {
    let box = document.getElementById('ss-listing-assistant');
    if (box) return box;
    box = document.createElement('div');
    box.id = 'ss-listing-assistant';
    box.style.cssText = [
      'position:fixed', 'z-index:2147483647', 'right:18px', 'bottom:18px', 'width:320px',
      'background:#111827', 'color:white', 'border-radius:8px', 'box-shadow:0 12px 34px rgba(0,0,0,.32)',
      'font:13px Arial,sans-serif', 'padding:12px', 'box-sizing:border-box'
    ].join(';');
    box.innerHTML = '' +
      '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px">' +
      '<strong>Vhome-Assistant</strong><div style="display:flex;align-items:center;gap:7px"><span id="ssla-state" class="ssla-state-icon" title="Status"></span><button id="ssla-min" style="border:0;background:#374151;color:white;border-radius:5px;padding:3px 7px;cursor:pointer">_</button></div></div>' +
      '<div id="ssla-body">' +
      '<button id="ssla-extract" class="ssla-btn primary">განცხადების აღება</button>' +
      '<button id="ssla-fill" class="ssla-btn primary">ფორმის შევსება</button>' +
      '<button id="ssla-restore" class="ssla-btn" hidden></button>' +
      '<button id="ssla-open" class="ssla-btn">ატვირთვის გვერდი</button>' +
      '<button id="ssla-preview" class="ssla-btn">Preview</button>' +
      '<button id="ssla-clear" class="ssla-btn danger">Draft წაშლა</button>' +
      '<pre id="ssla-status">მზადაა</pre>' +
      '</div>';
    const style = document.createElement('style');
    style.textContent = '.ssla-btn{width:100%;border:0;border-radius:6px;background:#374151;color:white;padding:8px 10px;font-weight:700;cursor:pointer;margin-top:7px}.ssla-btn.primary{background:#2563eb}.ssla-btn.danger{background:#7f1d1d}.ssla-state-icon{display:inline-flex;align-items:center;justify-content:center;width:18px;height:18px;box-sizing:border-box;border-radius:50%;font:700 14px/1 Arial,sans-serif;color:transparent}.ssla-state-success{color:#22c55e}.ssla-state-warning{color:#f59e0b}.ssla-state-error{color:#ef4444}.ssla-state-working{border:2px solid #4b5563;border-top-color:#fbbf24;animation:ssla-rot .8s linear infinite}#ssla-status{white-space:pre-wrap;margin:9px 0 0;line-height:1.35;color:#d1d5db;background:#0b1220;border:1px solid #334155;border-radius:6px;padding:8px;max-height:220px;overflow:auto;font:12px Consolas,monospace}.ssla-working #ssla-status,.ssla-warning #ssla-status{border-color:#f59e0b}.ssla-success #ssla-status{border-color:#22c55e}.ssla-error #ssla-status{border-color:#ef4444}.ssla-log-line{display:block;min-height:1.35em}.ssla-log-success{color:#86efac}.ssla-log-warning{color:#fdba74}.ssla-log-error{color:#fca5a5}.ssla-log-neutral{color:#d1d5db}.ssla-spin{display:inline-block;width:10px;height:10px;border:2px solid #94a3b8;border-top-color:#fbbf24;border-radius:50%;animation:ssla-rot .8s linear infinite;margin-right:6px}@keyframes ssla-rot{to{transform:rotate(360deg)}}';
    box.appendChild(style);
    document.documentElement.appendChild(box);
    window.__SSLA_LOG_UI.installPanelBehavior(box, { bodySelector: '#ssla-body', minimizeSelector: '#ssla-min' });
    box.querySelector('#ssla-extract').addEventListener('click', window.__SSLA_LOG_UI.command(extractAndSave));
    box.querySelector('#ssla-fill').addEventListener('click', window.__SSLA_LOG_UI.command(fillFromDraft));
    box.querySelector('#ssla-open').addEventListener('click', () => status('უსაფრთხოების გამო ავტომატური გადასვლა გამორთულია. SS-ზე ხელით გახსენი ატვირთვის ფორმა და მერე დააჭირე ფორმის შევსებას.'));
    box.querySelector('#ssla-preview').addEventListener('click', window.__SSLA_LOG_UI.command(previewDraft));
    box.querySelector('#ssla-clear').addEventListener('click', window.__SSLA_LOG_UI.command(async () => {
      await saveDraft(null);
      const restore = box.querySelector('#ssla-restore');
      restore.hidden = true;
      restore.onclick = null;
      status('Draft წაიშალა');
    }));
    updateButtonHints();
    return box;
  }

  function status(message, state) {
    const box = panel();
    const text = typeof message === 'string' ? message : JSON.stringify(message, null, 2);
    const ui = window.__SSLA_LOG_UI;
    const mode = state || ui.statusMode(text, /ვავსებ|ვირჩევ|გადავდივარ|იტვირთ/);
    box.classList.remove('ssla-working', 'ssla-success', 'ssla-warning', 'ssla-error');
    if (mode) box.classList.add('ssla-' + mode);
    setStateIcon(box, mode, 'ssla');
    box.querySelector('#ssla-status').innerHTML = (mode === 'working' ? '<span class="ssla-spin"></span>' : '') + ui.render(text, 'ssla');
  }

  function setStateIcon(box, mode, prefix) {
    const icon = box.querySelector('#' + prefix + '-state');
    if (!icon) return;
    icon.className = prefix + '-state-icon' + (mode ? ' ' + prefix + '-state-' + mode : '');
    icon.textContent = mode === 'success' ? '✓' : mode === 'warning' ? '!' : mode === 'error' ? '✕' : '';
    icon.title = mode === 'success' ? 'წარმატებით დასრულდა' : mode === 'warning' ? 'გამოტოვებულია / შესამოწმებელია' : mode === 'error' ? 'შეცდომა' : mode === 'working' ? 'მუშავდება' : 'Status';
  }

  function statusMode(text, workingPattern) { return window.__SSLA_LOG_UI.statusMode(text, workingPattern); }

  function escapeHtml(value) { return String(value).replace(/[&<>]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[ch])); }

  function updateButtonHints() {
    const box = document.getElementById('ss-listing-assistant');
    if (!box) return;
    box.querySelector('#ssla-extract').style.display = isListingPage() ? 'block' : 'none';
    box.querySelector('#ssla-fill').style.display = isCreatePage() ? 'block' : 'none';
    box.querySelector('#ssla-open').style.display = 'none';
  }


  async function extractAndSave() {
    try {
      if (!isListingPage()) throw new Error('ჯერ გახსენი SS-ის განცხადების გვერდი');
      const listing = await extractSsListingFromPage();
      await saveDraft(listing);
      status(summary(listing) + '\n\nDraft შენახულია. ახლა გახსენი ატვირთვის გვერდი და დააჭირე ფორმის შევსებას.');
    } catch (error) {
      status('შეცდომა: ' + (error.message || error));
    }
  }

  async function previewDraft() {
    const draft = await getDraft();
    status(draft ? summary(draft) + '\n\n' + JSON.stringify(draft, null, 2).slice(0, 2500) : 'Draft არ არის შენახული');
  }

  async function extractSsListingFromPage() {
    // SS keeps headline/address fragments on expired records, but no longer exposes a reliable listing.
    // Refuse to turn those stale fragments into a reusable draft.
    if (isExpiredSsListingPage()) {
      throw new Error('ეს SS განცხადება ვადაგასულია ან წაშლილია; დრაფტი არ შეიქმნა.');
    }
    const data = await readCurrentSsData();
    const app = data?.props?.pageProps?.applicationData;
    if (!app) throw new Error('SS page data ვერ მოიძებნა. სცადე გვერდის refresh და თავიდან.');
    const listing = normalizeListing({
      source: 'ss.ge',
      sourceUrl: location.href,
      sourceListingId: app.applicationId || inferListingId(location.href),
      propertyType: app.realEstateType || 'ბინა',
      commercialType: app.commercialTypeText || inferCommercialType(app.title || app.metaTitle || ''),
      dealType: app.realEstateDealType || 'იყიდება',
      title: app.title || app.metaTitle || document.title,
      description: app.description?.ka || app.description?.text || app.description?.allLanguageTogather || '',
      location: app.address?.cityTitle || '',
      // Preserve SS's structured address fields. Targets that use an address
      // autocomplete need a street name and a house number, not one opaque string.
      street: app.address?.streetTitle || '',
      houseNumber: app.address?.streetNumber || '',
      address: {
        raw: [app.address?.cityTitle, app.address?.streetTitle, app.address?.streetNumber].filter(Boolean).join(', '),
        city: app.address?.cityTitle || '',
        sourceStreet: app.address?.streetTitle || '',
        houseNumber: app.address?.streetNumber || ''
      },
      latitude: app.locationLatitude ?? app.streetLocationLatitude ?? null,
      longitude: app.locationLongitude ?? app.streetLocationLongitude ?? null,
      priceGel: app.price?.priceGeo ?? null,
      priceUsd: app.price?.priceUsd ?? null,
      houseAreaM2: app.totalArea || app.areaOfHouse || null,
      landAreaM2: app.landArea || app.areaOfYard || null,
      kitchenAreaM2: app.kitchenArea ?? null,
      rooms: app.rooms ?? null,
      bedrooms: app.bedrooms ?? null,
      bathrooms: app.toilet ?? null,
      floor: app.floor ?? null,
      totalFloors: app.floors ?? null,
      balconyLoggiaCount: app.balcony_Loggia ?? null,
      buildingStatus: app.realEstateStatus || '',
      project: app.project || '',
      renovation: app.state || '',
      contactName: app.contactPerson || '',
      contactPhone: app.applicationPhones?.find((p) => p.isMain)?.phoneNumber || app.applicationPhones?.[0]?.phoneNumber || '',
      images: collectSsImageUrls(app, data),
      features: extractSsFeatures(app),
      raw: { extractedAt: new Date().toISOString(), hasNextData: true }
    });
    return listing;
  }

  function isExpiredSsListingPage() {
    const pageText = clean(document.body?.innerText || '');
    return /განცხადება\s+ვადაგასულია\s+ან\s+წაშლილია/u.test(pageText);
  }

  function extractSsFeatures(app) {
    const map = {
      airConditioning: 'კონდიციონერი',
      balcony: 'აივანი',
      basement: 'სარდაფი',
      cableTelevision: 'საკაბელო ტელევიზია',
      fridge: 'მაცივარი',
      furniture: 'ავეჯი',
      withBuiltInKitchen: 'ჩაშენებული სამზარეულო',
      garage: 'გარაჟი',
      glazedWindows: 'მინა-პაკეტი',
      heating: 'ცენტ. გათბობა',
      internet: 'ინტერნეტი',
      ironDoor: 'რკინის კარი',
      naturalGas: 'ბუნებრივი აირი',
      securityAlarm: 'სიგნალიზაცია',
      storage: 'სათავსო',
      telephone: 'ტელეფონი',
      tv: 'ტელევიზორი',
      hotWater: 'ცხელი წყალი',
      elevator: 'ლიფტი'
    };
    return Object.fromEntries(Object.entries(map).filter(([key]) => Boolean(app?.[key])).map(([, label]) => [label, true]));
  }

  function collectSsImageUrls(app, data) {
    const urls = [];
    const push = (value) => {
      if (!value) return;
      if (Array.isArray(value)) return value.forEach(push);
      if (typeof value === 'object') {
        for (const key of ['fileName', 'fileNameThumb', 'url', 'src', 'image', 'imageUrl', 'large', 'medium', 'original']) push(value[key]);
        return;
      }
      let url = clean(value);
      if (!url) return;
      if (url.startsWith('//')) url = 'https:' + url;
      if (/^static\.ss\.ge\//i.test(url)) url = 'https://' + url;
      if (!/^https?:\/\//i.test(url) && /\.(?:jpg|jpeg|png|webp)(?:\?|$)/i.test(url)) {
        url = 'https://static.ss.ge/' + url.replace(/^\/+/, '').replace(/^static\.ss\.ge\//i, '');
      }
      if (url.startsWith('/')) url = location.origin + url;
      if (/static\.ss\.ge/i.test(url) && !shouldSkipImageUrl(url)) urls.push(url.replace('_thumb.', '.'));
    };

    push(app?.appImages);
    push(app?.images);
    push(app?.gallery);
    push(meta('og:image'));
    const direct = dedupeImageUrls(urls, 20);
    if (direct.length > 1) return direct;

    for (const img of Array.from(document.images || [])) push(img.currentSrc || img.src);
    for (const source of Array.from(document.querySelectorAll('source[srcset], img[srcset]'))) {
      const srcset = source.getAttribute('srcset') || '';
      srcset.split(',').forEach((part) => push(part.trim().split(/\s+/)[0]));
    }

    const scriptText = Array.from(document.scripts || []).map((script) => script.textContent || '').join(' ');
    const scanText = scriptText.replace(/\\\//g, '/');
    const matches = scanText.match(/https?:\/\/static\.ss\.ge\/[^"'\s\)\]}]+/g) || [];
    matches.forEach(push);

    try {
      const seen = new Set();
      const walk = (value) => {
        if (!value || typeof value !== 'object' || seen.has(value)) return;
        seen.add(value);
        if (Array.isArray(value)) return value.forEach(walk);
        for (const [key, val] of Object.entries(value)) {
          if (/image|photo|file|thumb|gallery|appImages|picture/i.test(key)) push(val);
          if (typeof val === 'string' && /\.(?:jpg|jpeg|png|webp)(?:\?|$)/i.test(val)) push(val);
          if (val && typeof val === 'object') walk(val);
        }
      };
      walk(data);
    } catch {}

    return dedupeImageUrls(urls, 20);
  }

  function dedupeImageUrls(urls, limit) {
    const byKey = new Map();
    for (const url of urls) {
      const key = imageDedupeKey(url);
      const current = byKey.get(key);
      if (!current || imageQualityScore(url) > imageQualityScore(current)) byKey.set(key, url);
    }
    return Array.from(byKey.values()).slice(0, limit);
  }

  function shouldSkipImageUrl(url) {
    return /authuser|avatar|logo|placeholder|no-image|icon|sprite|_blur(?=\.)|\/blur\/|google_map|nearby_places/i.test(clean(url));
  }

  function imageDedupeKey(url) {
    let path = clean(url).split('#')[0].split('?')[0];
    try { path = new URL(path, location.href).pathname; } catch {}
    try { path = decodeURIComponent(path); } catch {}
    path = path.toLowerCase()
      .replace(/\\/g, '/')
      .replace(/\/(?:thumb|thumbs|thumbnail|small|medium|large|original|resize|resized|crop|cropped)\//g, '/')
      .replace(/\/\d{2,5}x\d{2,5}\//g, '/')
      .replace(/(?:_thumb|-thumb|_thumbnail|-thumbnail)(?=\.)/g, '');
    const name = path.split('/').filter(Boolean).pop() || path;
    return name
      .replace(/(?:[_-]\d{2,5}x\d{2,5}|[_-]w\d{2,5}|[_-]\d{2,5}w|[_-]\d+x)(?=\.)/g, '')
      .replace(/\.(?:jpg|jpeg|png|webp)$/i, '');
  }

  function imageQualityScore(url) {
    const value = clean(url).toLowerCase();
    let score = value.length;
    if (/thumb|thumbnail|small|crop/.test(value)) score -= 10000;
    if (/large|original|full/.test(value)) score += 1000;
    if (/\.webp(?:\?|$)/.test(value)) score -= 50;
    return score;
  }

  function readNextData() {
    const node = document.querySelector('script#__NEXT_DATA__');
    if (!node) return null;
    try { return JSON.parse(node.textContent || '{}'); } catch { return null; }
  }

  function currentSsSlug() {
    return decodeURIComponent(location.pathname).split('/').filter(Boolean).at(-1) || '';
  }

  function readNextDataFromHtml(html) {
    const marker = '<script id="__NEXT_DATA__" type="application/json">';
    const start = html.indexOf(marker);
    if (start < 0) return null;
    const end = html.indexOf('</script>', start + marker.length);
    if (end < 0) return null;
    try { return JSON.parse(html.slice(start + marker.length, end)); } catch { return null; }
  }

  function isCurrentSsPage(data, slug = currentSsSlug()) {
    return !!data?.props?.pageProps?.applicationData && (!slug || data?.query?.slug === slug);
  }

  async function readCurrentSsData() {
    const slug = currentSsSlug();
    try {
      // SS uses client-side navigation. Its live DOM changes, but the original
      // __NEXT_DATA__ script can still describe the prior listing. Fetching the
      // current URL gives the authoritative server-rendered record instead.
      const response = await fetch(location.href, { credentials: 'same-origin', cache: 'no-store' });
      const remote = response.ok ? readNextDataFromHtml(await response.text()) : null;
      if (isCurrentSsPage(remote, slug)) return remote;
    } catch {}
    const embedded = readNextData();
    if (isCurrentSsPage(embedded, slug)) return embedded;
    throw new Error('SS-ის მიმდინარე განცხადების მონაცემები ვერ მოიძებნა. გვერდი დაარეფრეშე და ხელახლა სცადე.');
  }

  function meta(property) {
    return document.querySelector('meta[property="' + property + '"]')?.content || '';
  }

  function inferListingId(url) {
    return String(url).match(/(\d+)(?:\/?$)/)?.[1] || '';
  }

  function normalizeListing(input) {
    const numberOrNull = (value) => value === undefined || value === null || value === '' ? null : Number(value);
    return {
      source: input.source || 'ss.ge', sourceUrl: input.sourceUrl || location.href, sourceListingId: input.sourceListingId || '',
      propertyType: input.propertyType || 'ბინა', dealType: input.dealType || 'იყიდება', title: clean(input.title), description: clean(input.description),
      location: clean(input.location), street: clean(input.street), houseNumber: clean(input.houseNumber),
      address: input.address && typeof input.address === 'object' ? input.address : {},
      latitude: numberOrNull(input.latitude), longitude: numberOrNull(input.longitude),
      currency: clean(input.currency).toUpperCase(), priceGel: numberOrNull(input.priceGel), priceUsd: numberOrNull(input.priceUsd), houseAreaM2: numberOrNull(input.houseAreaM2),
      landAreaM2: numberOrNull(input.landAreaM2), kitchenAreaM2: numberOrNull(input.kitchenAreaM2), rooms: numberOrNull(input.rooms),
      bedrooms: numberOrNull(input.bedrooms), bathrooms: numberOrNull(input.bathrooms), floor: numberOrNull(input.floor), totalFloors: numberOrNull(input.totalFloors),
      balconyLoggiaCount: numberOrNull(input.balconyLoggiaCount), buildingStatus: clean(input.buildingStatus), project: clean(input.project), renovation: clean(input.renovation),
      commercialType: clean(input.commercialType), contactName: clean(input.contactName), contactPhone: clean(input.contactPhone),
      features: input.features && typeof input.features === 'object' ? input.features : {}, images: Array.isArray(input.images) ? input.images : [], raw: input.raw || {}
    };
  }

  function summary(listing) {
    return [
      'ID: ' + (listing.sourceListingId || '-'),
      'სათაური: ' + (listing.title || '-'),
      'ფასი: ' + (listing.priceUsd || '-') + ' USD / ' + (listing.priceGel || '-') + ' GEL',
      'ფართი: ' + (listing.houseAreaM2 || '-') + ' მ²',
      'ოთახები: ' + (listing.rooms || '-') + ', საძინებელი: ' + (listing.bedrooms || '-'),
      'სტატუსი: ' + (listing.buildingStatus || '-'),
      'მისამართი: ' + (listing.address?.raw || listing.addressText || [listing.location, listing.street, listing.houseNumber].filter(Boolean).join(', ')),
      'ფოტოები: ' + (listing.images?.length || 0)
    ].join('\n');
  }

  function ssGallery() {
    return Array.from(document.images).filter(img => {
      const controls = img.parentElement?.textContent || '';
      return controls.includes('rotate_right') && controls.includes('delete');
    });
  }

  function ssHasUnfinishedDraft() {
    return Array.from(document.querySelectorAll('main button')).some(b =>
      clean(b.innerText) === 'გააგრძელე განთავსება' && isVisibleForSsClick(b));
  }

  function ssDetailsEmpty(listing) {
    const city = clean(listing.address?.city || listing.location);
    for (const selected of document.querySelectorAll('[class*="singleValue"], .select__single-value')) {
      if (selected.parentElement.querySelector('input')?.id !== 'react-select-2-input' ||
          !city || clean(selected.innerText) !== city) return false;
    }
    return !Array.from(document.querySelectorAll('input[name="house-number"],input[name="totalArea"],input[name="areaOfHouse"],input[name="landArea"],input[name="floor"],input[name="floors"],label.active input[type="number"],textarea'))
      .some(field => clean(field.value));
  }

  function ssGalleryKey() {
    return ssGallery().map(img => img.currentSrc || img.src);
  }

  // SS sometimes resumes a photo-only draft. Restoring must never start a new
  // listing, upload a second batch or silently pair a gallery with another source.
  function offerSsRestore(listing, gallery) {
    if (gallery.length !== Math.min(listing.images?.length || 0, 15) ||
        gallery.some(src => !/^https:\/\/static\.ss\.ge\//i.test(src)) ||
        !ssDetailsEmpty(listing) || !listing.sourceListingId) {
      throw new Error('SS-ში უკვე არის მონაცემები. სხვა განცხადების შესავსებად ჯერ გახსენი ცარიელი ფორმა.');
    }
    const button = panel().querySelector('#ssla-restore');
    status('SS: შენახულია ' + gallery.length + ' ფოტო. გადაამოწმე, რომ ეს იმავე განცხადების ფოტოებია:\n' +
      clean(listing.title) + '\n' + clean(listing.street) + ' ' + clean(listing.houseNumber) + '\n' +
      (listing.priceUsd ? listing.priceUsd + ' USD' : ''), 'warning');
    button.textContent = 'მონაცემების აღდგენა #' + listing.sourceListingId + ' (ფოტოების გარეშე)';
    button.hidden = false;
    button.onclick = window.__SSLA_LOG_UI.command(() => fillFromDraft({ listing, gallery }));
  }

  async function fillFromDraft(restore) {
    const box = panel();
    if (box.dataset.filling) return;
    box.dataset.filling = '1';
    box.querySelector('#ssla-restore').hidden = true;
    try {
      const listing = await getDraft();
      if (restore?.gallery && (listing?.source !== restore.listing.source ||
          listing?.sourceListingId !== restore.listing.sourceListingId ||
          listing?.raw?.extractedAt !== restore.listing.raw?.extractedAt)) {
        throw new Error('SS: Draft შეიცვალა. ხელახლა შეამოწმეთ ფოტოები.');
      }
      if (!listing) throw new Error('Draft ვერ მოიძებნა. ჯერ listing გვერდზე დააჭირე განცხადების აღებას.');
      if (!isCreatePage()) throw new Error('ჯერ ხელით გახსენი SS-ის ატვირთვის ფორმა. ავტომატური გადასვლა გამორთულია, რომ help გვერდები/ახალი ფანჯრები აღარ გაიხსნას.');
      status('ვავსებ ფორმას...\n' + summary(listing));
      if (restore?.gallery && ssHasUnfinishedDraft()) {
        if (!clickExactVisibleControl(['გააგრძელე განთავსება'])) throw new Error('SS: ჯერ გახსენი შენახული განცხადება.');
        await wait(900);
      }
      if (!restore?.gallery && ssGallery().length) return offerSsRestore(listing, ssGalleryKey());
      await ensureCreateForm(listing);
      if (restore?.gallery) {
        const current = ssGalleryKey();
        if (!ssDetailsEmpty(listing) || current.length !== restore.gallery.length || current.some((url, i) => url !== restore.gallery[i])) {
          throw new Error('SS: ფორმა შეიცვალა. მონაცემები და ფოტოები უცვლელია.');
        }
      } else if (ssGallery().length) return offerSsRestore(listing, ssGalleryKey());
      const result = await fillForm(listing, !!restore?.gallery);
      status(completionMessage(result), window.__SSLA_LOG_UI.completionMode(result));
    } catch (error) {
      status('შეცდომა: ' + (error.message || error));
    } finally {
      delete box.dataset.filling;
    }
  }

  function completionMessage(result) { return window.__SSLA_LOG_UI.completionMessage(result); }

  async function ensureCreateForm(listing) {
    await wait(500);
    if (!looksLikeRealPlacementPage()) {
      throw new Error('ეს SS-ის ატვირთვის რეალურ ფორმას არ ჰგავს. თუ მთავარ/საძიებო გვერდზე ხარ, ჯერ ყვითელი „+ განცხადება / განათავსე“ ღილაკით გახსენი ატვირთვის გვერდი და მერე დააჭირე ფორმის შევსებას.');
    }
    for (let step = 0; step < 10; step++) {
      if (ssHasUnfinishedDraft()) throw new Error('SS: აირჩიე არსებული განცხადების გაგრძელება ან ახალი განცხადების დამატება.');
      if (detailsReady()) return;
      const text = clean(document.body.innerText || '');

      if (text.includes('აირჩიე კატეგორია') || text.includes('აირჩიეთ უძრავი ქონების ტიპი') || text.includes('აირჩიე უძრავი ქონების ტიპი') || text.includes('აირჩიეთ გარიგების ტიპი') || text.includes('აირჩიე გარიგების ტიპი')) {
        status('ვავსებ პირველ ნაბიჯს...');
        await fillSsFirstWizardPage(listing);
        if (await waitForDetailsOrAdvance(5)) return;
        if (clean(document.body.innerText || '').includes('კატეგორია ტიპი')) {
          status('ვაგრძელებ დეტალურ ფორმაზე...');
          await selectSsCategoryTypeIfVisible(listing);
          if (await waitForDetailsOrAdvance(5)) return;
        }
        break;
      }

      if (text.includes('კატეგორია ტიპი')) {
        status('ვაგრძელებ დეტალურ ფორმაზე...');
        await selectSsCategoryTypeIfVisible(listing);
        if (await waitForDetailsOrAdvance(5)) return;
        continue;
      }

      if (looksLikeSsSearchOrHomePage()) {
        throw new Error('SS ისევ მთავარ/საძიებო გვერდზეა. გახსენი ყვითელი „+ განცხადება / განათავსე“ ღილაკით ის გვერდი, სადაც მარცხნივ ნაბიჯებია და ჩანს ატვირთვის wizard.');
      }
      const clicked = clickWizardNext();
      if (!clicked) scrollTowardDealAndDetails(step);
      await wait(1000);
      if (!looksLikeRealPlacementPage() && !detailsReady()) {
        throw new Error('SS-მა მთავარ გვერდზე გადაგვიყვანა. სავარაუდოდ არასწორ ელემენტზე მოხდა დაჭერა ან ავტორიზაციაა საჭირო. შევაჩერე შევსება, რომ აღარ გააგრძელოს მთავარ გვერდზე.');
      }
    }

    const seen = visibleSmallTexts().slice(0, 80).join(' | ');
    throw new Error('დეტალური ფორმა ჯერ არ გამოჩნდა. ჩანს: ' + seen + (window.__SSLA_WIZARD_CLICK_ERROR ? ' | Wizard click: ' + window.__SSLA_WIZARD_CLICK_ERROR : ''));
  }

  async function waitForDetailsOrAdvance(maxClicks = 4) {
    for (let i = 0; i < maxClicks; i++) {
      await wait(i === 0 ? 350 : 550);
      if (detailsReady()) return true;
      clickWizardNext();
    }
    await wait(450);
    return detailsReady();
  }

  function ssMappedStreet(listing) {
    const source = clean(listing.address?.sourceStreet || listing.street);
    const mapped = clean(listing.address ? listing.address.ssStreet : (listing.ssStreet || listing.street));
    const kind = ssStreetKind(source);
    // Old drafts can contain a high-confidence mapping to a different street type.
    if (kind && mapped && kind !== ssStreetKind(mapped)) {
      const match = resolveStreetAlias(source);
      if (!match || (listing.address?.city && match.city && listing.address.city !== match.city)) return '';
      return clean(match.canonicalName);
    }
    return mapped;
  }

  async function fillForm(listing, keepPhotos = false) {
    const filled = [];
    const skipped = [];
    // Overlap downloads only. Recheck the live picker and gallery before dispatch.
    const photos = !keepPhotos && findSsFileInput() && !ssGallery().length ? prepareSsPhotos(listing) : null;
    const isCommercial = /კომერც/.test(clean(listing.propertyType) + ' ' + clean(listing.title));
    const ssStreet = ssMappedStreet(listing);
    const ssHouseNumber = clean(listing.address?.houseNumber || listing.houseNumber);
    const streetParts = splitStreet(ssStreet);
    const city = listing.location || 'თბილისი';
    await selectReact('#react-select-2-input', city, 'ქალაქი', filled, skipped, 0);
    if (!filled.includes('ქალაქი')) {
      skipped.push('ქუჩა: ქალაქი ვერ დადასტურდა');
    } else if (streetParts.street || ssStreet) {
      await selectReact('#react-select-3-input', streetParts.street || ssStreet, 'ქუჩა', filled, skipped, 1);
    } else if (listing.address) {
      skipped.push('ქუჩა: SS შესაბამისობა ვერ მოიძებნა (' + (listing.address.sourceStreet || listing.address.raw || '-') + ')');
    }
    if (filled.includes('ქუჩა')) {
      fillInput('input[name="house-number"]', ssHouseNumber || streetParts.houseNumber, 'სახლის ნომერი', filled, skipped);
    } else if (ssHouseNumber || streetParts.houseNumber) skipped.push('სახლის ნომერი: ქუჩა ვერ დადასტურდა');
    if (!isCommercial) {
      clickOptionInSection('ოთახები', normalizeCount(listing.rooms), 'ოთახები', filled, skipped);
      await waitForOptionInAnySection(['საძინებელი', 'საძინებლები'], normalizeCount(listing.bedrooms), 1600);
      clickOptionInAnySection(['საძინებელი', 'საძინებლები'], normalizeCount(listing.bedrooms), 'საძინებელი', filled, skipped);
    }
    const areaFields = [
      ['input[name="totalArea"], input[name="areaOfHouse"]', listing.houseAreaM2, 'საერთო ფართი'],
      ['input[name="landArea"], input[name="yardArea"], input[name="land-area"], input[name="areaOfYard"]', listing.landAreaM2, 'ეზოს / მიწის ფართი'],
      ['input[name="kitchenArea"]', listing.kitchenAreaM2, 'სამზარეულოს ფართი']
    ];
    if (isCommercial) {
      fillOptionalInput('input[name="floor"]', listing.floor, 'სართული', filled);
      fillOptionalInput('input[name="floors"]', listing.totalFloors, 'სართულიანობა', filled);
    } else {
      fillInput('input[name="floor"]', listing.floor, 'სართული', filled, skipped);
      fillInput('input[name="floors"]', listing.totalFloors, 'სართულიანობა', filled, skipped);
      clickOptionInSection('აივანი / ლოჯია', normalizeCountOrNone(listing.balconyLoggiaCount), 'აივანი / ლოჯია', filled, skipped);
      clickOptionInSection('სველი წერტილი', normalizeBathroom(listing.bathrooms), 'სველი წერტილი', filled, skipped);
    }
    const ssBuildingStatus = mapSsBuildingStatus(listing.buildingStatus, listing);
    if (ssBuildingStatus) clickOptionInSection('სტატუსი', ssBuildingStatus, 'სტატუსი', filled, skipped);
    else skipped.push('სტატუსი: წყაროდან მონაცემი ცარიელია');
    const ssProject = mapSsProject(listing.project);
    if (!isCommercial && ssProject) clickOptionInSection('პროექტი', ssProject, 'პროექტი', filled, skipped);
    else if (!isCommercial && listing.project) skipped.push('პროექტი: SS-ის ზუსტი შესაბამისობა ვერ მოიძებნა (' + listing.project + ')');
    if (isCommercial) clickOptionInAnySection(['კომერციული ფართის ტიპი', 'კომერციული ტიპი', 'ფართის ტიპი'], mapCommercialType(listing.commercialType || listing.title), 'კომერციული ფართის ტიპი', filled, skipped);
    clickFirstOptionInSection('მდგომარეობა', mapSsRenovationOptions(listing.renovation), 'მდგომარეობა', filled, skipped);
    await clickFeatures(listing, filled, skipped);
    fillByPlaceholder('ჩაწერე აქ...', listing.description, 'აღწერა', filled, skipped);
    // SS keeps the authenticated account's contact details; source contact data must not overwrite them.
    filled.push('კონტაქტი: ანგარიშის არსებული მონაცემები შენარჩუნდა');
    // SS can round the total from its unit price when the area changes.
    for (const [selector, value, label] of areaFields) {
      await fillSsAreaInput(selector, value, label, filled, skipped);
    }
    await fillSsPrice(listing, filled, skipped);
    if (keepPhotos) filled.push('ფოტოები: შენარჩუნდა ' + ssGallery().length);
    else await setImages(listing, filled, skipped, photos);
    const cityOk = ssCityConfirmed(city);
    const streetOk = cityOk && ssStreetConfirmed(streetParts.street || ssStreet);
    const numberOk = streetOk && clean(document.querySelector('input[name="house-number"]')?.value) === clean(ssHouseNumber || streetParts.houseNumber);
    for (const [label, valid] of [['ქალაქი', cityOk], ['ქუჩა', streetOk], ['სახლის ნომერი', numberOk]]) {
      const index = filled.indexOf(label);
      if (index >= 0 && !valid) {
        filled.splice(index, 1);
        skipped.push('შეცდომა: SS: ' + label + ' საბოლოოდ ვერ დადასტურდა');
      }
    }
    if (filled.includes('ფასი') && (!ssTotalSelected() || Number(findActiveSsPriceInput('USD')?.value) !== Number(listing.priceUsd))) {
      filled.splice(filled.indexOf('ფასი'), 1);
      skipped.push('შეცდომა: SS-ის ფორმამ USD ფასი ვერ შეინარჩუნა');
    }
    if (Array.from(document.querySelectorAll('header button')).some(b => clean(b.innerText).endsWith('შესვლა'))) {
      skipped.push('SS: შესვლის გარეშე მონახაზში შეიძლება მხოლოდ ფოტოები დარჩეს. შესამოწმებელია.');
    }
    for (const [selector, value, label] of areaFields) {
      const index = filled.indexOf(label);
      if (index >= 0 && !ssAreaIsAccepted(document.querySelector(selector), ssAreaValue(value))) {
        filled.splice(index, 1);
        skipped.push(label + ': SS-ის ფორმამ ' + value + ' მ² საბოლოოდ ვერ დაადასტურა; შესამოწმებელია');
      }
    }
    return { filled, skipped };
  }

  function prepareSsPhotos(listing) {
    const sourceUrls = Array.isArray(listing.images) ? listing.images : [];
    const urls = sourceUrls.slice(0, 15);
    const files = new Array(urls.length);
    let cursor = 0;
    async function worker() {
      while (cursor < urls.length) {
        const i = cursor++;
        try {
          const blob = await window.__SSLA_PHOTO_FILE(listing, urls[i]);
          const ext = blob.type === 'image/png' ? 'png' : 'jpg';
          files[i] = new File([blob], String(i + 1).padStart(2, '0') + '.' + ext, { type: blob.type || 'image/jpeg' });
        } catch {
          files[i] = null;
        }
      }
    }
    const pending = Promise.all(Array.from({ length: Math.min(6, urls.length) }, worker));
    return {sourceUrls, urls, files, pending};
  }

  async function setImages(listing, filled, skipped, prepared) {
    if (ssGallery().length) return skipped.push('ფოტოები: გალერეა ცარიელი არ არის; ატვირთვა გამოტოვებულია');
    if (!listing.images?.length) return skipped.push('ფოტოები: არ არის');
    const input = await waitForSsFileInput();
    if (!input) return skipped.push('ფოტოები: input ვერ მოიძებნა');
    try {
      const dt = new DataTransfer();
      const {sourceUrls, urls, files, pending} = prepared || prepareSsPhotos(listing);
      await pending;
      for (const file of files) {
        if (file) dt.items.add(file);
      }
      if (!dt.files.length) throw new Error('ფოტოები ვერ ჩამოიტვირთა');
      if (!input.isConnected || input.disabled || input.files?.length || ssGallery().length) return skipped.push('ფოტოები: ფორმა შეიცვალა; ატვირთვა გამოტოვებულია');
      input.files = dt.files;
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
      let count = 0;
      for (let check = 0; check < 48; check++) {
        await wait(250);
        const photos = ssGallery();
        count = new Set(photos.filter(img => img.complete && img.naturalWidth > 0).map(img => img.currentSrc || img.src)).size;
        if (photos.length > dt.files.length || count === dt.files.length || !input.isConnected && !photos.length) break;
      }
      if (count === dt.files.length && ssGallery().length === count) filled.push('ფოტოები (' + count + ')');
      else skipped.push('ფოტოები: SS-ის გალერეაში ვერ დადასტურდა (' + count + '/' + dt.files.length + ')');
      if (dt.files.length < urls.length) skipped.push('ფოტოები: ვერ ჩამოიტვირთა ' + (urls.length - dt.files.length) + ' ფოტო');
      if (sourceUrls.length > urls.length) skipped.push('ფოტოები: SS-ის 15-სურათიანი ლიმიტის გამო გამოტოვებულია ' + (sourceUrls.length - urls.length) + ' ფოტო');
    } catch (error) {
      skipped.push('ფოტოები: ' + (error.message || error));
    }
  }

  function findSsFileInput() {
    return document.querySelector('input[type="file"]') || Array.from(document.querySelectorAll('input')).find((el) => String(el.type).toLowerCase() === 'file') || null;
  }

  async function waitForSsFileInput() {
    for (let attempt = 0; attempt < 12; attempt++) {
      const input = findSsFileInput();
      if (input) return input;
      const media = Array.from(document.querySelectorAll('label, h2, h3, p, div'))
        .find((el) => isVisible(el) && /ფოტო|სურათ|ატვირთ/i.test(clean(el.innerText || el.textContent)));
      media?.scrollIntoView?.({ block: 'center', behavior: 'instant' });
      await wait(350);
    }
    return null;
  }

  async function waitForSsCity(input, city) {
    // Only fast-track a unique exact city in this input's own open list.
    // Street results may arrive in waves and are deliberately not expedited.
    return window.__SSLA_WAIT_STABLE(() => {
      const list = document.getElementById(input.getAttribute('aria-controls') || input.id.replace(/-input$/, '-listbox'));
      if (!list || input.getAttribute('aria-expanded') === 'false' || input.value !== city) return null;
      const matches = Array.from(list.querySelectorAll('[role="option"], [id*="-option-"]'))
        .filter(el => clean(el.innerText) === city && el.getAttribute('aria-disabled') !== 'true' && isVisibleForSsClick(el));
      return matches.length === 1 ? matches[0] : null;
    }, 1500, 200);
  }

  async function selectReact(selector, value, label, filled, skipped, fallbackIndex = 0) {
    if (!value) return;
    const input = findSsReactInput(selector, fallbackIndex);
    if (!input) return skipped.push(label + ': ველი ვერ მოიძებნა');
    const attempts = ssAutocompleteAttempts(String(value), label);
    input.scrollIntoView({ block: 'center', inline: 'center' });
    for (const attempt of attempts) {
      await wait(180);
      input.focus();
      mouseClick(input);
      await wait(120);
      setNativeValue(input, '');
      input.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'deleteContentBackward' }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
      await wait(160);
      setNativeValue(input, attempt);
      input.dispatchEvent(new InputEvent('input', { bubbles: true, data: attempt, inputType: 'insertText' }));
      const city = label === 'ქალაქი' ? await waitForSsCity(input, attempt) : null;
      if (label !== 'ქალაქი') await wait(1200);
      const option = label === 'ქალაქი' ? city : findAutocompleteOption(attempt, label, value);
      if (option) {
        mouseClick(option);
        const selected = () => label === 'ქალაქი' ? ssCityConfirmed(value) : ssStreetConfirmed(value);
        await window.__SSLA_WAIT_STABLE(selected, 400);
        input.dispatchEvent(new Event('blur', { bubbles: true }));
        if (await window.__SSLA_WAIT_STABLE(selected, 1050, 250)) {
          filled.push(label);
          return;
        }
      }
    }
    input.dispatchEvent(new Event('blur', { bubbles: true }));
    skipped.push(label + ': ვარიანტი ვერ მოიძებნა/ვერ დადასტურდა (' + attempts[0] + ')');
    await wait(650);
  }

  function ssCityConfirmed(expected) {
    const input = findSsReactInput('#react-select-2-input', 0);
    const selected = input?.parentElement?.parentElement?.querySelector('.select__single-value, [class*="singleValue"]');
    return !!selected && input.getAttribute('aria-expanded') !== 'true' &&
      clean(selected.innerText) === clean(expected);
  }

  function ssStreetConfirmed(expected) {
    const hidden = document.querySelector('input[name="choose-street"]');
    const input = findSsReactInput('#react-select-3-input', 1);
    const selection = input?.parentElement?.parentElement?.querySelector('.select__single-value, [class*="singleValue"]');
    const actual = clean(selection?.querySelector('.street-name')?.textContent || selection?.innerText?.split('\n')[0]);
    return !!clean(hidden?.value) && !!actual && streetOptionMatchesExpected(actual, expected);
  }

  function ssAutocompleteAttempts(value, label) {
    const raw = label === 'ქუჩა' ? normalizeStreetName(value) : clean(value);
    const out = label === 'ქუჩა' ? addressStreetVariants(value) : [raw];
    if (label === 'ქუჩა') {
      const kind = ssStreetKind(raw);
      const base = raw
        .replace(/^(?:ოთარ|შოთა|ილია|აკაკი|გიორგი|დავით|ნიკო|პეტრე|სანდრო|ზურაბ|მიხეილ|ალექსანდრე)\s+([ა-ჰ]+შვილის(?:\s+(?:ქ\.?|ქუჩა))?)/u, '$1')
        .replace(/\bქუჩა\b/g, '')
        .replace(/\bქ\.?\b/g, '')
        .replace(/[,.]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      if (base && !out.includes(base)) out.push(base);
      if ((!kind || kind === 'street') && base && !out.includes(base + ' ქ.')) out.push(base + ' ქ.');
      if ((!kind || kind === 'street') && base && !out.includes(base + ' ქუჩა')) out.push(base + ' ქუჩა');
    }
    return out.filter(Boolean);
  }

  function addressDb() {
    return window.__SSLA_ADDRESS_DB || {};
  }

  function ssStreetKind(value) {
    const text = clean(value).toLowerCase();
    if (/(?:^|\s)(?:მოედანი|მოედ\.?|square|sq\.?|площадь)(?=\s|$)/iu.test(text)) return 'square';
    if (/(?:^|\s)(?:გამზ\.?|გამზირი|avenue|ave\.?)(?=\s|$)/iu.test(text)) return 'avenue';
    if (/(?:^|\s)(?:გზატკეცილი|highway)(?=\s|$)/iu.test(text)) return 'highway';
    if (/(?:^|\s)(?:შესახვევი?|ჩიხი?|lane)(?=\s|$)/iu.test(text)) return 'lane';
    if (/(?:^|\s)(?:ქ\.?|ქუჩა|street|st\.?)(?=\s|$)/iu.test(text)) return 'street';
    return '';
  }

  function addressStreetVariants(value) {
    const raw = normalizeStreetName(value);
    const matched = resolveStreetAlias(raw);
    const base = matched?.canonicalName || raw;
    const variants = [base, raw];
    for (const alias of matched?.aliases || []) variants.push(alias.value);
    for (const alias of englishStreetToGeorgianVariants(value)) variants.push(alias);
    for (const alias of englishStreetToGeorgianVariants(raw)) variants.push(alias);
    const kind = ssStreetKind(base);
    variants.push(dropStreetFirstName(base));
    if (!kind) variants.push(dropStreetSuffix(dropStreetFirstName(base)));
    if (kind === 'street') variants.push(base.replace(/\s+ქ\.?$/u, ' ქუჩა'));
    if (kind === 'street') variants.push(base.replace(/\s+ქუჩა$/u, ' ქ.'));
    variants.push(base.replace(/[.,]+$/g, ''));
    return Array.from(new Set(variants.map(clean).filter(Boolean)));
  }

  function resolveStreetAlias(value) {
    const needles = streetAliasNeedles(value);
    const db = addressDb();
    const sourceKind = ssStreetKind(value);
    const sourcePerson = streetPersonTokens(value);
    const records = [...(Array.isArray(db.knownAliases) ? db.knownAliases : []), ...(Array.isArray(db.canonicalNames) ? db.canonicalNames : [])];
    const matches = records.filter((item) => {
      const nameMatches = needles.includes(addressKey(item.canonicalName))
        || (item.aliases || []).some((alias) => streetAliasNeedles(alias.value).some((key) => needles.includes(key)));
      const conflictingPerson = (item.aliases || []).some((alias) => streetPersonConflicts(sourcePerson, streetPersonTokens(alias.value)));
      return nameMatches && !conflictingPerson && (!sourceKind || ssStreetKind(item.canonicalName) === sourceKind);
    });
    const unique = [...new Map(matches.map(item => [clean(item.canonicalName), item])).values()];
    return unique.length === 1 ? unique[0] : null;
  }

  function addressKey(value) {
    return clean(value).toLowerCase()
      .replace(/[.,]/g, ' ')
      .replace(/\b(?:street|st|avenue|ave|road|rd|lane|square)\b/gi, ' ')
      .replace(/\b(?:ქ|ქუჩა|გამზ|გამზირი|გზატკეცილი)\b/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function streetPersonTokens(value) {
    const words = clean(value).toLowerCase().replace(/\d+[\p{L}-]*/gu, '').replace(/[.,]/g, ' ')
      .replace(/(?:^|\s)(?:ქ|ქუჩა|გამზ|გამზირი|ჩიხ|ჩიხი|შეს|შესახვევი|გას|გასასვლელი|street|st|avenue|ave|lane|passage|alley)(?=\s|$)/giu, ' ')
      .replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
    return words.length >= 2 && words[0].length > 1 ? words : null;
  }

  function streetPersonConflicts(source, candidate) {
    return !!source && !!candidate && source[0] !== candidate[0] && source.slice(1).join(' ') === candidate.slice(1).join(' ');
  }

  function streetAliasNeedles(value) {
    const raw = clean(value);
    const noNumber = raw.replace(/\s+\d+[\wა-ჰ-]*$/u, '');
    return Array.from(new Set([
      addressKey(raw),
      addressKey(noNumber),
      ...englishStreetToGeorgianVariants(raw).map(addressKey),
      ...englishStreetToGeorgianVariants(noNumber).map(addressKey)
    ].filter(Boolean)));
  }

  function dropEnglishStreetFirstName(value) {
    return clean(value).replace(/^([A-Za-z.'-]+)\s+([A-Za-z.'-]+\s+(?:Street|St\.?|Avenue|Ave\.?|Road|Rd\.?|Lane|Square)\b.*)$/i, '$2');
  }

  function englishStreetToGeorgianVariants(value) {
    const raw = clean(value);
    if (!/[A-Za-z]/.test(raw)) return [];
    const noNumber = raw.replace(/\s+\d+[\wა-ჰ-]*$/u, '');
    const bases = [dropEnglishStreetSuffix(noNumber)];
    const out = [];
    for (const base of bases) {
      const words = clean(base).split(/\s+/).filter(Boolean);
      const candidates = [base].filter(Boolean);
      for (const candidate of candidates) {
        const geo = georgianStreetPossessive(transliterateEnglishToGeorgian(candidate));
        if (!geo || /[A-Za-z]/.test(geo)) continue;
        out.push(geo, geo + ' ქ.', geo + ' ქუჩა');
      }
    }
    return Array.from(new Set(out.map(clean).filter(Boolean)));
  }

  function dropEnglishStreetSuffix(value) {
    return clean(value).replace(/\b(?:Street|St\.?|Avenue|Ave\.?|Road|Rd\.?|Lane|Square)\b\.?/ig, '').replace(/\s+/g, ' ').trim();
  }

  function transliterateEnglishToGeorgian(value) {
    let text = clean(value).toLowerCase().replace(/[^a-z\s'-]/g, ' ');
    const wordOverrides = {
      chavchavadze: 'ჭავჭავაძე', kvachadze: 'კვაჭაძე', chikovani: 'ჩიქოვანი',
      gorgasali: 'გორგასალი', abuladze: 'აბულაძე', oniashvili: 'ონიაშვილი',
      tabukashvili: 'თაბუკაშვილი', gogebashvili: 'გოგებაშვილი', baye: 'ბაი',
      bochorma: 'ბოჭორმის', kobuleti: 'ქობულეთის', marabda: 'მარაბდის',
      mitskevich: 'მიცკევიჩის', politkovskaya: 'პოლიტკოვსკაიას', takaishvili: 'თაყაიშვილის',
      kvachadze: 'კვაჭაძის', kavtaradze: 'ქავთარაძის', ghambashidze: 'ღამბაშიძის'
    };
    text = text.split(/\s+/).map((word) => wordOverrides[word] || word).join(' ');
    const pairs = [
      ['tch', 'ჭ'], ['ch', 'ჩ'], ['sh', 'შ'], ['zh', 'ჟ'], ['gh', 'ღ'], ['kh', 'ხ'],
      ['ts', 'ც'], ['dz', 'ძ'], ['ia', 'ია']
    ];
    for (const [latin, geo] of pairs) text = text.replace(new RegExp(latin, 'g'), geo);
    const letters = { a: 'ა', b: 'ბ', c: 'კ', d: 'დ', e: 'ე', f: 'ფ', g: 'გ', h: 'ჰ', i: 'ი', j: 'ჯ', k: 'კ', l: 'ლ', m: 'მ', n: 'ნ', o: 'ო', p: 'პ', q: 'ქ', r: 'რ', s: 'ს', t: 'ტ', u: 'უ', v: 'ვ', w: 'ვ', x: 'ქს', y: 'ი', z: 'ზ' };
    return text.replace(/[a-z]/g, (ch) => letters[ch] || ch).replace(/\s+/g, ' ').trim();
  }
  function georgianStreetPossessive(value) {
    const base = clean(value);
    if (!base || /ს$/u.test(base)) return base;
    if (/ძე$/u.test(base)) return base.replace(/ძე$/u, 'ძის');
    if (/შვილი$/u.test(base)) return base + 'ს';
    if (/ე$/u.test(base)) return base.replace(/ე$/u, 'ის');
    return base + 'ს';
  }
  function dropStreetFirstName(value) {
    return clean(value).replace(/^(?:ოთარ|შოთა|ილია|აკაკი|გიორგი|დავით|ნიკო|პეტრე|სანდრო|ზურაბ|მიხეილ|ალექსანდრე|რამაზ|ვახტანგ|კახაბერ|სარგის|ლეო|ირაკლი|იაკობ|რევაზ)\s+(.+)$/u, '$1');
  }

  function dropStreetSuffix(value) {
    return clean(value).replace(/\s+(?:ქ\.?|ქუჩა|გამზ\.?|გამზირი|გზატკეცილი)$/u, '');
  }

  function findSsReactInput(selector, fallbackIndex) {
    const exact = document.querySelector(selector);
    if (exact && exact.offsetParent && !exact.disabled) return exact;
    const candidates = Array.from(document.querySelectorAll('input[id^="react-select-"], input[role="combobox"], input[aria-autocomplete]'))
      .filter((el) => el.offsetParent && !el.disabled && !isAssistantElement(el))
      .filter((el) => {
        const type = String(el.type || '').toLowerCase();
        return !type || type === 'text' || type === 'search';
      })
      .sort((a, b) => {
        const ar = a.getBoundingClientRect();
        const br = b.getBoundingClientRect();
        return ar.top - br.top || ar.left - br.left;
      });
    return candidates[fallbackIndex] || candidates[0] || null;
  }

  function fillInput(selector, value, label, filled, skipped) {
    if (value === undefined || value === null || value === '') return;
    const input = document.querySelector(selector);
    if (!input) return skipped.push(label + ': ველი ვერ მოიძებნა');
    setNativeValue(input, String(value));
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
    filled.push(label);
  }

  function ssAreaValue(value) {
    const text = clean(value).replace(',', '.');
    const number = Number(text);
    return /^\d+(?:\.\d+)?$/.test(text) && Number.isFinite(number) && number > 0 ? text : '';
  }

  function ssAreaIsAccepted(input, exactValue) {
    return !!(input && !input.disabled && exactValue &&
      Number(ssAreaValue(input.value)) === Number(exactValue) && input.checkValidity() &&
      !input.closest('.field-error, [aria-invalid="true"]'));
  }

  async function writeSsAreaInput(selector, input, value) {
    // SS starts its debounced change handler on digits. Enter the decimal suffix in
    // the same turn so the handler reads the exact final value, just as when typing.
    const dot = value.indexOf('.');
    const parts = dot < 0 ? [value] : [value.slice(0, dot), value.slice(dot)];
    input.focus({ preventScroll: true });
    let edited = false;
    if (value && document.activeElement === input && input.type === 'text') {
      input.select();
      edited = parts.every(part => document.execCommand('insertText', false, part));
    }
    if (!edited) {
      let typed = '';
      for (const part of parts) {
        typed += part;
        setNativeValue(input, typed);
        input.dispatchEvent(new Event('input', { bubbles: true }));
      }
      input.dispatchEvent(new Event('change', { bubbles: true }));
    }
    await wait(0);
    const current = document.querySelector(selector);
    if (document.activeElement === input) input.blur();
    else if (current && current !== input && document.activeElement === current) current.blur();
    await wait(100);
    return document.querySelector(selector);
  }

  async function fillSsAreaInput(selector, value, label, filled, skipped) {
    if (value === undefined || value === null || value === '') return;
    const exactValue = ssAreaValue(value);
    let input = document.querySelector(selector);
    if (!input || input.disabled) return skipped.push(label + ': ველი ვერ მოიძებნა ან გამორთულია');
    if (exactValue) {
      for (let attempt = 0; attempt < 2 && input && !input.disabled; attempt++) {
        input = await writeSsAreaInput(selector, input, exactValue);
        for (let check = 0; check < 8 && input?.closest('.field-error, [aria-invalid="true"]'); check++) {
          await wait(90);
          input = document.querySelector(selector);
        }
        if (ssAreaIsAccepted(input, exactValue)) {
          filled.push(label);
          return;
        }
      }
      if (input && Number(ssAreaValue(input.value)) === Number(exactValue)) {
        skipped.push(label + ': SS-ის ფორმამ ' + value + ' მ² ვერ დაადასტურა; შესამოწმებელია');
        return;
      }
    }
    if (input && !input.disabled && input.value) await writeSsAreaInput(selector, input, '');
    skipped.push(label + ': ' + value + ' მ² SS-ის ველში არ მიიღება; ველი ცარიელია, შესამოწმებელია');
  }

  function fillOptionalInput(selector, value, label, filled) {
    if (value === undefined || value === null || value === '') return false;
    const input = document.querySelector(selector);
    if (!input || input.disabled) return false;
    setNativeValue(input, String(value));
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
    filled.push(label);
    return true;
  }

  function fillByPlaceholder(placeholder, value, label, filled, skipped) {
    if (value === undefined || value === null || value === '') return;
    const input = Array.from(document.querySelectorAll('input, textarea')).find((el) => el.placeholder === placeholder);
    if (!input) return skipped.push(label + ': ველი ვერ მოიძებნა');
    input.scrollIntoView({ block: 'center' });
    setNativeValue(input, String(value));
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
    filled.push(label);
  }

  function ssPriceModes() {
    return Array.from(document.querySelectorAll('#create-app-price .radio-button, #create-app-price [role="radio"]'))
      .filter(isVisibleForSsClick);
  }

  function ssTotalSelected() {
    const modes = ssPriceModes();
    if (!modes.length) return true;
    // SS draws a selected radio with an inner dot, but older forms use ARIA.
    const selected = modes.filter(el => el.getAttribute('aria-checked') === 'true' ||
      el.querySelector('input:checked') || el.querySelectorAll('svg circle').length === 2);
    return selected.length === 1 && clean(selected[0].innerText) === 'სრული ფასი';
  }

  async function ensureSsTotal() {
    const modes = ssPriceModes();
    if (!modes.length) return true;
    const total = modes.filter(el => clean(el.innerText) === 'სრული ფასი');
    if (total.length !== 1) return false;
    if (!ssTotalSelected()) total[0].click();
    for (let i = 0; i < 15; i++) {
      if (ssTotalSelected() && document.querySelector('#create-app-price input[type="number"]')) return true;
      await wait(100);
    }
    return false;
  }

  function clickSsCurrency(currency) {
    const symbol = currency === 'USD' ? '$' : currency === 'GEL' ? '₾' : '';
    if (!symbol) return false;
    const root = document.querySelector('#create-app-price') || document;
    const candidates = Array.from(root.querySelectorAll('button, label, [role="button"], div, span'))
      .filter((el) => el.offsetParent && !el.closest('#ss-listing-assistant'))
      .filter((el) => clean(el.innerText || el.textContent) === symbol)
      .map((el) => el.closest('button, label, [role="button"]') || el);
    const target = Array.from(new Set(candidates)).sort((a, b) => area(a) - area(b))[0];
    if (!target || target.hasAttribute('disabled')) return false;
    target.scrollIntoView({ block: 'center', inline: 'center' });
    mouseClick(target);
    return true;
  }

  function isSsPriceInputForCurrency(input, currency) {
    const symbol = currency === 'USD' ? '$' : currency === 'GEL' ? '₾' : '';
    if (!symbol) return false;
    // The parent row contains BOTH currencies. Only the active label owns the input.
    const label = input.closest('label[role="button"]');
    if (label) return label.classList.contains('active') &&
      Array.from(label.children).some(child => clean(child.textContent) === symbol);
    const directLabel = clean(input.getAttribute('aria-label') || input.getAttribute('title'));
    if (directLabel.includes(symbol)) return true;
    let node = input.parentElement;
    for (let depth = 0; node && depth < 5; depth++, node = node.parentElement) {
      const text = clean(node.innerText || node.textContent);
      if (text.includes(symbol) && text.includes('გამოჩნდეს საიტზე')) return !text.includes(symbol === '$' ? '₾' : '$');
    }
    return false;
  }

  function findActiveSsPriceInput(currency) {
    const root = document.querySelector('#create-app-price') || document;
    return Array.from(root.querySelectorAll('input[type="number"]'))
      .filter((input) => input.offsetParent && !input.disabled && !input.closest('#ss-listing-assistant'))
      .find((input) => isSsPriceInputForCurrency(input, currency)) || null;
  }

  function fillSsNumberInput(input, value) {
    setNativeValue(input, String(value));
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
    input.dispatchEvent(new Event('blur', { bubbles: true }));
  }

  async function fillSsPrice(listing, filled, skipped) {
    const currency = 'USD';
    const value = Number(listing.priceUsd);
    if (!Number.isFinite(value) || value <= 0) {
      skipped.push('ფასი: წყაროს USD თანხა ვერ დადასტურდა; გამოტოვა');
      return;
    }
    if (!await ensureSsTotal()) {
      skipped.push('შეცდომა: SS-ის სრული ფასის რეჟიმი ვერ დადასტურდა');
      return;
    }
    if (!findActiveSsPriceInput(currency) && !clickSsCurrency(currency)) {
      skipped.push('ვალუტა: ' + currency + ' არჩევა ვერ მოხერხდა');
      return;
    }
    const input = await window.__SSLA_WAIT_STABLE(() => ssTotalSelected() && findActiveSsPriceInput(currency), 1500);
    if (!input) {
      skipped.push('ფასი: აქტიური ' + currency + ' ველი ვერ დადასტურდა');
      return;
    }
    fillSsNumberInput(input, value);
    // The input accepts a write immediately, even before SS recalculates.
    const accepted = await window.__SSLA_WAIT_STABLE(() => {
      const current = findActiveSsPriceInput(currency);
      return current && ssTotalSelected() && Number(current.value) === value && current.checkValidity() && current;
    }, 1500, 1000);
    if (!accepted) {
      skipped.push('შეცდომა: ფასი: USD თანხა ვერ დადასტურდა; გადაამოწმეთ ფასი და ვალუტა');
      return;
    }
    filled.push('ვალუტა: USD', 'ფასი');
  }

  function setNativeValue(el, value) {
    const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
    setter ? setter.call(el, value) : (el.value = value);
  }

  function clickExact(text) {
    if (!text) return false;
    const target = Array.from(document.querySelectorAll('button, div, span, label'))
      .filter((el) => el.offsetParent && clean(el.innerText || el.textContent) === String(text))
      .sort((a, b) => area(a) - area(b))[0];
    if (!target) return false;
    target.scrollIntoView({ block: 'center', inline: 'center' });
    mouseClick(target);
    return true;
  }

  function looksLikeRealPlacementPage() {
    if (detailsReady()) return true;
    if (looksLikeSsSearchOrHomePage()) return false;
    return looksLikePlacementFlow();
  }

  function looksLikeSsSearchOrHomePage() {
    const text = clean(document.body.innerText || '');
    const href = location.href;
    const hasSearchShell = text.includes('იპოვე') && text.includes('ფასი') && text.includes('ფართი');
    const hasListingGrid = /\(\d+\)/.test(text) && (text.includes('იყიდება 1 ოთახიანი ბინა') || text.includes('ქირავდება 1 ოთახიანი ბინა'));
    const plainCategoryUrl = /\/ka\/udzravi-qoneba\/?(?:[?#].*)?$/.test(href) || /\/ka\/?(?:[?#].*)?$/.test(href);
    return !text.includes('კატეგორია ტიპი') && (plainCategoryUrl || hasSearchShell || hasListingGrid);
  }

  function looksLikePlacementFlow() {
    const text = clean(document.body.innerText || '');
    const hasCreateHeading = text.includes('აირჩიე კატეგორია') ||
      text.includes('აირჩიეთ უძრავი ქონების ტიპი') ||
      text.includes('აირჩიე უძრავი ქონების ტიპი') ||
      text.includes('აირჩიეთ გარიგების ტიპი') ||
      text.includes('აირჩიე გარიგების ტიპი') ||
      text.includes('კატეგორია ტიპი') ||
      text.includes('კატეგორია ტიპი') ||
      text.includes('დეტალური ინფორმაცია') ||
      text.includes('სურათები');
    const hasCreateControls = Boolean(
      document.querySelector('input[type="file"]') ||
      document.querySelector('#react-select-2-input') ||
      document.querySelector('input[id^="react-select-"], input[role="combobox"]') ||
      document.querySelector('input[name="totalArea"]') ||
      document.querySelector('textarea[placeholder]')
    );
    const hasCreateUrlHint = /create|statement|add|place|publish|ganacxadeba|gancxadeba|new/i.test(location.href);
    return hasCreateControls || (hasCreateHeading && hasCreateUrlHint);
  }

  async function openPlacementPage() {
    status('ავტომატური გადასვლა გამორთულია. ატვირთვის ფორმა ხელით გახსენი.');
    return false;
  }

  function detailsReady() {
    return Boolean(
      document.querySelector('input[type="file"]') ||
      document.querySelector('#react-select-2-input') ||
      document.querySelector('input[name="totalArea"]') ||
      document.querySelector('input[name="floor"]') ||
      document.querySelector('input[name="floors"]') ||
      document.querySelector('textarea[placeholder]')
    );
  }

  function assertStillPlacementFlow() {
    if (looksLikeRealPlacementPage() || detailsReady()) return;
    throw new Error('SS-მა მთავარ გვერდზე გადაგვიყვანა. სავარაუდოდ არასწორ ელემენტზე მოხდა დაჭერა ან ავტორიზაციაა საჭირო. შევაჩერე შევსება, რომ აღარ გააგრძელოს მთავარ გვერდზე.');
  }

  function clickWizardCard(text) {
    if (!text) return false;
    const target = findWizardCard(text);
    if (!target) return false;
    target.scrollIntoView({ block: 'center', inline: 'center' });
    mouseClick(target);
    return true;
  }

  function ssWizardCardLabel(el) {
    const copy = el.cloneNode(true);
    copy.querySelectorAll('[aria-hidden="true"], svg, .material-icons, .material-symbols-outlined').forEach(icon => icon.remove());
    return clean(copy.textContent);
  }

  function findWizardCard(text) {
    const value = String(text);
    const bases = Array.from(document.querySelectorAll('button, [role="button"], label, span, p, div'))
      .filter((el) => {
        if (!isVisibleForSsClick(el) || isAssistantElement(el) || isHeaderElement(el) || el.closest('a[href]')) return false;
        const r = el.getBoundingClientRect();
        if (r.top < 70 || r.left < 20) return false;
        return ssWizardCardLabel(el) === value;
      });

    const cards = [];
    for (const base of bases) {
      let el = base;
      for (let depth = 0; el && depth < 5; depth++, el = el.parentElement) {
        if (isAssistantElement(el) || isHeaderElement(el)) continue;
        const r = el.getBoundingClientRect();
        const a = r.width * r.height;
        const label = ssWizardCardLabel(el);
        const cardLike = r.top >= 70 && r.left >= 20 && r.width >= 120 && r.width <= 380 && r.height >= 50 && r.height <= 220 && a >= 5000 && a <= 80000;
        if (cardLike && label.includes(value)) cards.push(el);
      }
    }

    return uniqueElements(cards).sort((a, b) => {
      const ar = a.getBoundingClientRect();
      const br = b.getBoundingClientRect();
      return Math.abs(area(a) - 18000) - Math.abs(area(b) - 18000) || ar.top - br.top;
    })[0] || null;
  }

  function isAssistantElement(el) {
    return Boolean(el.closest?.('#ss-listing-assistant'));
  }

  function isHeaderElement(el) {
    return Boolean(el.closest?.('header, nav')) || el.getBoundingClientRect().top < 80;
  }

  function isVisibleForSsClick(el) {
    const r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return false;
    const style = getComputedStyle(el);
    return style.display !== 'none' && style.visibility !== 'hidden' && style.opacity !== '0';
  }

  function uniqueElements(items) {
    return Array.from(new Set(items));
  }

  function clickCardText(text) {
    if (!text) return false;
    const value = String(text);
    const selectors = 'button, [role="button"], label, div';
    const target = Array.from(document.querySelectorAll(selectors))
      .filter((el) => {
        if (!isVisibleForSsClick(el)) return false;
        const label = clean(el.innerText || el.textContent);
        if (label !== value) return false;
        const r = el.getBoundingClientRect();
        return r.width > 40 && r.height > 25;
      })
      .sort((a, b) => area(a) - area(b))[0];
    if (!target) return false;
    target.scrollIntoView({ block: 'center', inline: 'center' });
    mouseClick(target);
    return true;
  }

  async function fillSsFirstWizardPage(listing) {
    const propertyType = mapSsFirstStepPropertyType(listing.propertyType || 'ბინა');
    const text = clean(document.body.innerText || '');
    if (text.includes('აირჩიე კატეგორია')) {
      await clickSsWizardCard('უძრავი ქონება') || clickSectionCard('აირჩიე კატეგორია', 'უძრავი ქონება');
      await wait(400);
    }
    if (clean(document.body.innerText || '').includes('აირჩიეთ უძრავი ქონების ტიპი') || clean(document.body.innerText || '').includes('აირჩიე უძრავი ქონების ტიპი')) {
      await clickSsWizardCard(propertyType) || clickSectionCard('აირჩიეთ უძრავი ქონების ტიპი', propertyType) || clickSectionCard('აირჩიე უძრავი ქონების ტიპი', propertyType);
      await wait(500);
    }
    if (clean(document.body.innerText || '').includes('აირჩიეთ გარიგების ტიპი') || clean(document.body.innerText || '').includes('აირჩიე გარიგების ტიპი')) {
      await clickSsWizardCard(listing.dealType || 'იყიდება') || clickSectionCard('აირჩიეთ გარიგების ტიპი', listing.dealType || 'იყიდება') || clickSectionCard('აირჩიე გარიგების ტიპი', listing.dealType || 'იყიდება');
      await wait(500);
    }
    const next = clickWizardNext();
    if (next) await wait(700);
  }

  function clickSectionCard(sectionTitle, cardText) {
    const section = findSectionByHeading(sectionTitle);
    if (!section) return false;
    const value = clean(cardText);
    const target = Array.from(section.querySelectorAll('button, [role="button"], label, div, span, p'))
      .filter((el) => {
        if (!isVisibleForSsClick(el) || isAssistantElement(el) || isHeaderElement(el) || el.closest('a[href]')) return false;
        const label = clean(el.innerText || el.textContent);
        if (label !== value) return false;
        const r = el.getBoundingClientRect();
        const a = r.width * r.height;
        return r.top >= 70 && r.left > 20 && r.width > 40 && r.height > 16 && a < 150000;
      })
      .sort((a, b) => area(a) - area(b))[0];
    if (!target) return false;
    target.scrollIntoView({ block: 'center', inline: 'center' });
    mouseClick(target);
    return true;
  }

  async function clickSsWizardCard(value) {
    const card = findWizardCard(value);
    if (!card) {
      window.__SSLA_WIZARD_CLICK_ERROR = 'Card not found: ' + value;
      return false;
    }
    card.scrollIntoView({ block: 'center', inline: 'center' });
    await wait(120);
    const panel = document.getElementById('ss-listing-assistant');
    const previousVisibility = panel?.style.visibility;
    try {
      if (panel) panel.style.visibility = 'hidden';
      const rect = card.getBoundingClientRect();
      let point = null;
      for (const fy of [0.5, 0.25, 0.75]) {
        for (const fx of [0.5, 0.15, 0.85]) {
          const x = Math.round(rect.left + rect.width * fx);
          const y = Math.round(rect.top + rect.height * fy);
          if (card.contains(document.elementFromPoint(x, y))) {
            point = { x, y };
            break;
          }
        }
        if (point) break;
      }
      if (!point) {
        window.__SSLA_WIZARD_CLICK_ERROR = 'Card occluded: ' + value;
        return false;
      }
      const result = await chrome.runtime.sendMessage({ type: 'SS_WIZARD_CLICK', ...point });
      if (!result?.ok) window.__SSLA_WIZARD_CLICK_ERROR = value + ': ' + (result?.error || 'unknown click failure');
      return !!result?.ok;
    } catch (error) {
      window.__SSLA_WIZARD_CLICK_ERROR = value + ': ' + (error?.message || String(error));
      return false;
    } finally {
      if (panel) panel.style.visibility = previousVisibility;
    }
  }

  function findSectionByHeading(sectionTitle) {
    const heading = Array.from(document.querySelectorAll('h1,h2,h3,p,span,div'))
      .filter((el) => isVisibleForSsClick(el) && clean(el.innerText || el.textContent) === sectionTitle)
      .sort((a, b) => area(a) - area(b))[0];
    if (!heading) return null;
    let node = heading;
    let best = null;
    for (let i = 0; node && i < 7; i++, node = node.parentElement) {
      if (!isVisibleForSsClick(node) || isAssistantElement(node)) continue;
      const text = clean(node.innerText || node.textContent);
      const r = node.getBoundingClientRect();
      if (text.includes(sectionTitle) && r.width > 250 && r.height > 90 && r.left > 20) best = node;
    }
    return best;
  }

  async function selectSsCategoryTypeIfVisible(listing) {
    const text = clean(document.body.innerText || '');
    if (!text.includes('კატეგორია ტიპი')) return false;
    const deal = clean(listing.dealType || 'იყიდება');
    const rooms = Number(listing.rooms);
    const property = mapSsWizardPropertyType(listing.propertyType || 'ბინა');
    const labels = [];
    if (Number.isFinite(rooms) && rooms > 0 && property.includes('ბინა')) labels.push(deal + ' ' + rooms + ' ოთახიანი ბინა');
    if (property) labels.push(deal + ' ' + property);
    labels.push(deal);

    for (const label of labels) {
      if (clickCategoryTypeCard(label)) {
        status('ვირჩევ კატეგორიის ტიპს: ' + label);
        await wait(900);
        if (detailsReady()) return true;
        if (clickWizardNext()) await wait(900);
        return true;
      }
    }
    if (clickCategoryTypeFallbackCard(listing)) {
      status('ვირჩევ კატეგორიის ტიპს fallback-ით');
      await wait(600);
      if (detailsReady()) return true;
      if (clickWizardNext()) await wait(700);
      return true;
    }
    status('კატეგორიის ტიპის card ვერ ვიპოვე, ვცდი გაგრძელებას...');
    if (clickWizardNext()) {
      await wait(700);
      return true;
    }
    return false;
  }

  function clickCategoryTypeCard(text) {
    const value = clean(text);
    if (!value) return false;
    const all = Array.from(document.querySelectorAll('button, [role="button"], label, div, span, p'))
      .filter((el) => {
        if (!isVisibleForSsClick(el) || isAssistantElement(el) || isHeaderElement(el)) return false;
        const label = clean(el.innerText || el.textContent);
        if (label !== value) return false;
        const r = el.getBoundingClientRect();
        const a = r.width * r.height;
        // Accept the central wizard/form area. Reject footer/search columns and giant containers.
        return r.top > 90 && r.top < window.innerHeight - 40 && r.left > 180 && r.width > 45 && r.height > 16 && a < 120000;
      })
      .map((el) => {
        const r = el.getBoundingClientRect();
        const tagScore = /^(BUTTON|LABEL)$/i.test(el.tagName) || el.getAttribute('role') === 'button' ? 0 : 20000;
        const sizeScore = Math.abs((r.width * r.height) - 14000);
        const centerScore = Math.abs((r.left + r.width / 2) - window.innerWidth / 2);
        return { el, score: tagScore + sizeScore + centerScore };
      })
      .sort((a, b) => a.score - b.score);
    const target = all[0]?.el;
    if (!target) return false;
    target.scrollIntoView({ block: 'center', inline: 'center' });
    mouseClick(target);
    return true;
  }

  function clickCategoryTypeFallbackCard(listing) {
    const rooms = Number(listing.rooms);
    const property = mapSsWizardPropertyType(listing.propertyType || 'ბინა');
    const deal = clean(listing.dealType || 'იყიდება');
    const candidates = Array.from(document.querySelectorAll('button, [role="button"], label, div, span, p'))
      .filter((el) => {
        if (!isVisibleForSsClick(el) || isAssistantElement(el) || isHeaderElement(el)) return false;
        const text = clean(el.innerText || el.textContent);
        if (!text || text.length > 80) return false;
        if (!text.includes(deal)) return false;
        if (property.includes('ბინა') && !text.includes('ბინა')) return false;
        if (property.includes('სახლ') && !text.includes('სახლ')) return false;
        if (property.includes('კომერც') && !text.includes('კომერც')) return false;
        if (property.includes('აგარაკ') && !text.includes('აგარაკ')) return false;
        if (property.includes('ბინა') && Number.isFinite(rooms) && rooms > 0 && !text.includes(String(rooms))) return false;
        const r = el.getBoundingClientRect();
        return r.top > 90 && r.top < window.innerHeight - 40 && r.left > 180 && r.width > 45 && r.height > 16;
      })
      .sort((a, b) => area(a) - area(b));
    const target = candidates[0];
    if (!target) return false;
    target.scrollIntoView({ block: 'center', inline: 'center' });
    mouseClick(target);
    return true;
  }

  function mapSsWizardPropertyType(value) {
    const text = clean(value);
    if (/კომერც/.test(text)) return 'კომერციული ფართი';
    if (/სახლ/.test(text)) return 'კერძო სახლი';
    if (/აგარაკ/.test(text)) return 'აგარაკი';
    if (/მიწ/.test(text)) return 'მიწის ნაკვეთი';
    return text || 'ბინა';
  }

  function mapSsFirstStepPropertyType(value) {
    const text = clean(value);
    if (/კომერც/.test(text)) return 'კომერციული';
    if (/სახლ/.test(text)) return 'კერძო სახლი';
    if (/აგარაკ/.test(text)) return 'აგარაკი';
    if (/მიწ/.test(text)) return 'მიწის ნაკვეთი';
    return text || 'ბინა';
  }

  function nearestUsefulContainer(el) {
    let node = el;
    let best = null;
    for (let i = 0; node && i < 8; i++, node = node.parentElement) {
      if (!isVisibleForSsClick(node) || isAssistantElement(node)) continue;
      const r = node.getBoundingClientRect();
      const text = clean(node.innerText || node.textContent);
      if (text.includes('კატეგორია ტიპი') && r.width > 250 && r.height > 120 && r.top >= 70 && r.left >= 180) best = node;
    }
    return best;
  }

  function clickWizardNext() {
    const labels = ['გაგრძელება', 'შემდეგი', 'დადასტურება'];
    const target = Array.from(document.querySelectorAll('button, [role="button"]'))
      .filter((el) => {
        if (!isVisibleForSsClick(el) || el.disabled || el.getAttribute('aria-disabled') === 'true' || isAssistantElement(el)) return false;
        const label = clean(el.innerText || el.textContent);
        return labels.some((item) => label.includes(item));
      })
      .sort((a, b) => {
        const ar = a.getBoundingClientRect();
        const br = b.getBoundingClientRect();
        return (br.top - ar.top) || (br.left - ar.left);
      })[0];
    if (!target) return false;
    target.scrollIntoView({ block: 'center', inline: 'center' });
    mouseClick(target);
    return true;
  }

  function clickExactVisibleControl(labels) {
    const values = labels.map(clean).filter(Boolean);
    const target = Array.from(document.querySelectorAll('button, [role="button"], label, div, span'))
      .filter((el) => {
        if (!isVisibleForSsClick(el) || el.disabled || el.getAttribute('aria-disabled') === 'true' || isAssistantElement(el) || isHeaderElement(el) || el.closest('a[href]')) return false;
        const label = clean(el.innerText || el.textContent);
        if (!values.includes(label)) return false;
        const r = el.getBoundingClientRect();
        const a = r.width * r.height;
        return r.top > 70 && r.left > 150 && r.width > 45 && r.height > 18 && a < 100000;
      })
      .map((el) => {
        const r = el.getBoundingClientRect();
        const tagScore = /^(BUTTON|LABEL)$/i.test(el.tagName) || el.getAttribute('role') === 'button' ? 0 : 10000;
        const sizeScore = Math.abs((r.width * r.height) - 9000);
        return { el, score: tagScore + sizeScore };
      })
      .sort((a, b) => a.score - b.score)[0]?.el;
    if (!target) return false;
    target.scrollIntoView({ block: 'center', inline: 'center' });
    mouseClick(target);
    return true;
  }

  function scrollTowardDealAndDetails(attempt) {
    const needles = ['აირჩიეთ გარიგების ტიპი', 'იყიდება', 'დეტალური ინფორმაცია', 'სურათები'];
    const target = Array.from(document.querySelectorAll('h1,h2,h3,p,span,div'))
      .filter((el) => isVisibleForSsClick(el) && needles.some((needle) => clean(el.innerText || el.textContent).includes(needle)))
      .sort((a, b) => area(a) - area(b))[0];
    if (target) target.scrollIntoView({ block: 'center', inline: 'center' });
    else window.scrollBy({ top: attempt % 2 ? -500 : 700, behavior: 'smooth' });
  }

  function visibleSmallTexts() {
    return Array.from(document.querySelectorAll('button, [role="button"], h1, h2, h3, label, span'))
      .filter((el) => isVisibleForSsClick(el))
      .map((el) => clean(el.innerText || el.textContent))
      .filter((text) => text && text.length < 80);
  }

  function clickOptionInSection(sectionLabel, optionText, label, filled, skipped) {
    if (!optionText) return;
    const expected = clean(optionText);
    const sections = Array.from(document.querySelectorAll('div, section'))
      .filter((el) => isVisibleForSsClick(el) && area(el) > 2000 && clean(el.innerText).includes(sectionLabel) && clean(el.innerText).includes(expected))
      .sort((a, b) => area(a) - area(b));
    for (const section of sections) {
      const target = Array.from(section.querySelectorAll('button, div, span, label'))
        .filter((el) => isVisibleForSsClick(el) && optionTextMatches(el, expected))
        .sort((a, b) => area(a) - area(b))[0];
      if (target) {
        target.scrollIntoView({ block: 'center', inline: 'center' });
        mouseClick(target);
        filled.push(label);
        return;
      }
    }
    skipped.push(label + ': ვარიანტი ვერ მოიძებნა');
  }

  function clickFirstOptionInSection(sectionLabel, optionTexts, label, filled, skipped) {
    const options = Array.from(new Set((Array.isArray(optionTexts) ? optionTexts : [optionTexts]).map(clean).filter(Boolean)));
    if (!options.length) return;
    for (const option of options) {
      const localFilled = [];
      const localSkipped = [];
      clickOptionInSection(sectionLabel, option, label, localFilled, localSkipped);
      if (localFilled.length) {
        filled.push(...localFilled);
        return;
      }
    }
    skipped.push(label + ': ვარიანტი ვერ მოიძებნა (' + options.join(' / ') + ')');
  }

  function optionTextMatches(el, expected) {
    const text = clean(el.innerText || el.textContent);
    return text === expected || text.replace(/\s+/g, '').includes(expected.replace(/\s+/g, ''));
  }

  function mapSsBuildingStatus(value, listing = {}) {
    const text = clean(value);
    if (!text && /კერძო\s+სახლ|სახლ/i.test(clean(listing.propertyType) + ' ' + clean(listing.title))) return 'ძველი აშენებული';
    if (!text) return '';
    if (/მშენებ/.test(text)) return 'მშენებარე';
    if (/ძველ/.test(text)) return 'ძველი აშენებული';
    if (/ახალ/.test(text)) return 'ახალი აშენებული';
    return text;
  }

  function mapSsProject(value) {
    const source = clean(value);
    const options = [
      ['არასტანდარტ', 'არასტანდარტული'], ['ლენინგრად', 'ლენინგრადის'], ['ლვოვ', 'ლვოვის'],
      ['კიევ', 'კიევი'], ['თბილისურ', 'თბილისური ეზო'], ['მოსკოვ', 'მოსკოვის'],
      ['ქალაქურ', 'ქალაქური'], ['ჩეხ', 'ჩეხური'], ['ხრუშჩოვ', 'ხრუშჩოვის'],
      ['თუხარელ', 'თუხარელის'], ['ვეძის', 'ვეძისი'], ['იუგოსლავ', 'იუგოსლავიის'],
      ['მეტრომშენ', 'მეტრომშენის'], ['ყავლაშვილ', 'ყავლაშვილის']
    ];
    return options.find(([needle]) => source.includes(needle))?.[1] || '';
  }

  function mapSsRenovationOptions(value) {
    const text = clean(value);
    if (!text) return [];
    if (/თეთრ/.test(text)) return ['თეთრი კარკასი'];
    if (/შავ/.test(text)) return ['შავი კარკასი'];
    if (/მწვან/.test(text)) return ['მწვანე კარკასი'];
    if (/სარემონტ/.test(text)) return ['სარემონტო'];
    if (/ძველ/.test(text)) return ['ძველი რემონტით', 'ძველი გარემონტებული', text];
    if (/ახალ|გარემონტ/.test(text)) return ['ახალი რემონტით', 'ახალი გარემონტებული', text];
    return [text];
  }

  async function waitForOptionInAnySection(sectionLabels, optionText, timeoutMs = 1200) {
    if (!optionText) return false;
    const started = Date.now();
    while (Date.now() - started < timeoutMs) {
      const found = sectionLabels.some((sectionLabel) => Array.from(document.querySelectorAll('div, section'))
        .some((el) => isVisibleForSsClick(el) && area(el) > 2000 && clean(el.innerText).includes(sectionLabel) && clean(el.innerText).includes(String(optionText))));
      if (found) return true;
      await wait(120);
    }
    return false;
  }

  function clickOptionInAnySection(sectionLabels, optionText, label, filled, skipped) {
    if (!optionText) return;
    for (const sectionLabel of sectionLabels) {
      const localFilled = [];
      const localSkipped = [];
      clickOptionInSection(sectionLabel, optionText, label, localFilled, localSkipped);
      if (localFilled.length) {
        filled.push(...localFilled);
        return;
      }
    }
    skipped.push(label + ': ვარიანტი ვერ მოიძებნა');
  }

  function mouseClick(el) {
    el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, view: window }));
    el.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true, view: window }));
    el.click();
  }

  function area(el) {
    const r = el.getBoundingClientRect();
    return r.width * r.height;
  }

  function ssFeatureCards() {
    const cards = new Map();
    for (const icon of document.querySelectorAll('main span[aria-hidden="true"]')) {
      const state = clean(icon.textContent);
      if (state !== 'add_circle' && state !== 'check_circle') continue;
      const card = icon.parentElement;
      const label = clean(card.querySelector(':scope > p')?.textContent);
      if (!label || !isVisibleForSsClick(card)) continue;
      // A duplicate label is ambiguous. Never toggle both controls.
      cards.set(label, cards.has(label) ? null : {card, active:state === 'check_circle'});
    }
    return cards;
  }

  async function clickFeatures(listing, filled, skipped) {
    const text = String([listing.description, listing.title, listing.commercialType].filter(Boolean).join(' ')).toLowerCase();
    const rules = [
      ['ავეჯი', ['ავეჯ']],
      ['ცენტ. გათბობა', ['ცენტრალური გათბობა']],
      ['ჩაშენებული სამზარეულო', ['ჩაშენებული', 'სამზარეულო']],
      ['აივანი', ['აივანი']],
      ['ლიფტი', ['ლიფტ']],
      ['ბუნებრივი აირი', ['ბუნებრივი აირი']]
    ];
    const features = new Set(Object.keys(listing.features || {}).filter(label => listing.features[label])
      .map(label => label === 'ავტოფარეხი' ? 'გარაჟი' : label));
    for (const [label, needles] of rules) {
      if (needles.every((needle) => text.includes(needle))) features.add(label);
    }
    if (!features.size) return;
    // Sale and rental forms expose different amenities. In particular, water
    // and hot water are not equivalent, and clicking a selected card clears it.
    const requested = [];
    for (const label of features) {
      const option = ssFeatureCards().get(label);
      if (!option) {
        skipped.push(label + ': SS-ზე ზუსტი ვარიანტი არ არის; გამოტოვა');
        continue;
      }
      if (!option.active) mouseClick(option.card);
      requested.push(label);
    }
    if (!requested.length) return;
    let cards = ssFeatureCards();
    for (let i=0; i<5 && requested.some(label => !cards.get(label)?.active); i++) {
      await wait(80);
      cards = ssFeatureCards();
    }
    for (const label of requested) {
      if (cards.get(label)?.active) filled.push(label);
      else skipped.push(label + ': SS-ზე მონიშვნა ვერ დადასტურდა');
    }
  }

  function findAutocompleteOption(text, label, expectedValue = text) {
    const value = normalizeAutocompleteText(text);
    if (label === 'ქუჩა' && value.length < 3) return null;
    const exactValue = clean(text).toLowerCase();
    const primary = Array.from(document.querySelectorAll('[role="option"], [id*="-option-"]'))
      .filter((el) => isVisibleForSsClick(el) && !isAssistantElement(el));
    const source = primary.length ? primary : Array.from(document.querySelectorAll('[role="option"], [id*="option"], li, div, span'))
      .filter((el) => isVisibleForSsClick(el) && !isAssistantElement(el));
    const options = source
      .map((el) => {
        const rawText = String(el.innerText || el.textContent || '');
        const firstLine = clean(el.querySelector('.street-name')?.textContent || rawText.split('\n')[0] || rawText);
        return {
          el,
          text: clean(rawText),
          firstLine,
          lineNorm: normalizeAutocompleteText(firstLine),
          area: area(el),
          isOption: el.getAttribute('role') === 'option' || /-option-/.test(el.id || '')
        };
      })
      .filter((item) => item.text && item.text.length < 120)
      .filter((item) => label !== 'ქუჩა' || streetOptionMatchesExpected(item.firstLine || item.text, expectedValue))
      .filter((item) => {
        const t = item.text.toLowerCase();
        const nt = normalizeAutocompleteText(item.text);
        return item.firstLine.toLowerCase() === exactValue ||
          item.lineNorm === value ||
          item.lineNorm.includes(value) ||
          t.includes(exactValue) ||
          nt.includes(value);
      })
      .sort((a, b) => optionMatchScore(a, value, exactValue) - optionMatchScore(b, value, exactValue) || a.area - b.area);
    return options[0]?.el || null;
  }

  function streetOptionMatchesExpected(optionText, expectedValue) {
    const option = streetComparable(optionText);
    const expected = streetComparable(expectedValue);
    if (!option || !expected) return false;

    const expectedKind = ssStreetKind(expectedValue);
    const optionKind = ssStreetKind(optionText);
    if (expectedKind && expectedKind !== optionKind) return false;

    const expectedHasLane = /შესახვევ|ჩიხ|lane/i.test(clean(expectedValue));
    if (expectedHasLane && !/შესახვევ|ჩიხ|lane/i.test(clean(optionText))) return false;
    if (option === expected) return true;
    // Substrings are unsafe here: "გულიას" is also part of "გურგულიას".
    if (expectedKind && optionKind) {
      const stripInitial = text => text.replace(/^[ა-ჰa-z]\s+/iu, '');
      return stripInitial(option) === stripInitial(expected) &&
        !(option.match(/^[ა-ჰa-z]\s/iu) && expected.match(/^[ა-ჰa-z]\s/iu));
    }

    const optionTokens = streetImportantTokens(option);
    const expectedTokens = streetImportantTokens(expected);
    if (!optionTokens.length || !expectedTokens.length) return false;
    return expectedTokens.some((token) => optionTokens.includes(token));
  }

  function streetComparable(value) {
    return normalizeAutocompleteText(dropStreetFirstName(clean(value)))
      .replace(/\b(?:street|st|avenue|ave|road|rd|lane|square)\b/gi, ' ')
      .replace(/\s+\d+[\wა-ჰ-]*$/u, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function streetImportantTokens(value) {
    return clean(value)
      .split(/\s+/)
      .map((token) => token.replace(/[^\wა-ჰ]/g, ''))
      .filter((token) => token.length >= 3 && !/^(?:ქ|ქუჩა|street|avenue|road|lane|square)$/i.test(token));
  }

  function optionMatchScore(item, value, exactValue) {
    if (item.firstLine.toLowerCase() === exactValue || item.lineNorm === value) return 0;
    if (item.isOption && item.lineNorm.includes(value)) return 1;
    if (item.lineNorm.includes(value)) return 2;
    return item.isOption ? 3 : 4;
  }

  function normalizeAutocompleteText(text) {
    return clean(text).toLowerCase()
      .replace(/ქუჩა/g, '')
      .replace(/ქ\./g, '')
      .replace(/\bქ\b/g, '')
      .replace(/[.,]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function splitStreet(street) {
    const normalized = normalizeStreetName(street);
    const match = normalized.match(/^(.*?)(?:\s+(\d+[\wა-ჰ-]*))$/u);
    return match ? { street: normalizeStreetName(match[1].replace(/[,.]+$/g, '').trim()), houseNumber: match[2] } : { street: normalized, houseNumber: '' };
  }

  function normalizeStreetName(value) {
    let street = clean(value);
    if (!street) return '';
    const number = clean(street).match(/\s+(\d+[\wა-ჰ-]*)$/u)?.[1] || clean(street).match(/\b(\d+[\wა-ჰ-]*)$/u)?.[1] || '';
    const resolved = resolveStreetAlias(street);
    if (resolved?.canonicalName && canUseStreetAlias(street, resolved.canonicalName)) street = resolved.canonicalName;
    else {
      const georgianFallback = englishStreetToGeorgianVariants(street)[0];
      if (georgianFallback) street = georgianFallback;
    }
    street = street
      .replace(/^(?:ოთარ|შოთა|ილია|აკაკი|გიორგი|დავით|ნიკო|პეტრე|სანდრო|ზურაბ|მიხეილ|ალექსანდრე|რამაზ|ვახტანგ|კახაბერ|სარგის|ლეო|ირაკლი|იაკობ|რევაზ)\s+(.+)$/u, '$1')
      .replace(/\s+ქუჩა$/u, ' ქ.')
      .replace(/\s+ქ$/u, ' ქ.')
      .replace(/\s+/g, ' ')
      .trim();
    if (number && !/\s+\d+[\wა-ჰ-]*$/u.test(street)) street = clean(street + ' ' + number);
    return street;
  }
  function normalizeCount(value) { if (value === undefined || value === null || value === '') return ''; const n = Number(value); return Number.isFinite(n) ? (n <= 0 ? '' : n > 8 ? '8+' : String(n)) : clean(value); }
  function korterStreetType(value) {
    const text = clean(value).toLowerCase();
    if (/(?:^|\s)(?:მოედანი|მოედ\.?|square|sq\.?|площадь)(?=\s|$)/iu.test(text)) return 'square';
    if (/(?:^|\s)(?:ჩიხი|ჩიხ\.?|შესახვევი|შეს\.?)(?:\s|$)|\b(?:lane|turn)\b/u.test(text)) return 'lane';
    if (/(?:^|\s)(?:გასასვლელი|გას\.?)(?:\s|$)|\b(?:passage|alley)\b/u.test(text)) return 'passage';
    if (/(?:^|\s)(?:გამზირი|გამზ\.?)(?:\s|$)|\b(?:avenue|ave\.?)\b/u.test(text)) return 'avenue';
    if (/(?:^|\s)(?:ქ\.?|ქუჩა)(?:\s|$)|\b(?:street|st\.?)\b/u.test(text)) return 'street';
    return '';
  }
  function canUseStreetAlias(source, canonical) {
    const sourceType = korterStreetType(source);
    return !sourceType || korterStreetType(canonical) === sourceType;
  }
  function isLaneStreet(value) { return korterStreetType(value) === 'lane'; }
  function normalizeCountOrNone(value) { if (value === undefined || value === null || value === '') return ''; const n = Number(value); return Number.isFinite(n) ? (n <= 0 ? 'არ აქვს' : n > 5 ? '5+' : String(n)) : clean(value); }
  function normalizeBathroom(value) { if (value === undefined || value === null || value === '') return ''; const n = Number(value); return Number.isFinite(n) ? (n <= 0 ? 'არ აქვს' : n >= 5 ? '5+' : String(n)) : clean(value); }
  function inferCommercialType(text) {
    const value = clean(text);
    if (/საოფის|ოფის/.test(value)) return 'საოფისე ფართი';
    if (/სავაჭრ|მაღაზ/.test(value)) return 'სავაჭრო ობიექტი';
    if (/კვებ|კაფე|რესტორ/.test(value)) return 'კვების ობიექტი';
    if (/გარაჟ/.test(value)) return 'გარაჟი';
    if (/სარდაფ/.test(value)) return 'სარდაფი';
    if (/საწყობ|სასაწყ/.test(value)) return 'სასაწყობე ფართი';
    if (/საწარმო/.test(value)) return 'საწარმოო ფართი';
    return '';
  }
  function mapCommercialType(value) {
    const text = inferCommercialType(value) || clean(value);
    if (/საოფის/.test(text)) return 'საოფისე ფართი';
    if (/სავაჭრ/.test(text)) return 'სავაჭრო ობიექტი';
    if (/კვებ/.test(text)) return 'კვების ობიექტი';
    if (/გარაჟ/.test(text)) return 'გარაჟი';
    if (/სარდაფ/.test(text)) return 'სარდაფი';
    if (/სასაწყ|საწყობ/.test(text)) return 'სასაწყობე ფართი';
    if (/საწარმო/.test(text)) return 'საწარმოო ფართი';
    return text;
  }

  panel();
  window.addEventListener('popstate', () => setTimeout(updateButtonHints, 300));
  setInterval(updateButtonHints, 1500);
  try { sessionStorage.removeItem('ssListingAssistantPendingFill'); } catch {}
})();

(() => {
  if (!/(\.|^)korter\.ge$|(\.|^)vrgeorgia\.ge$|(\.|^)vhome\.ge$/.test(location.hostname)) return;
  if (window.__korterVrListingAssistantV0520) return;
  window.__korterVrListingAssistantV0520 = true;
  document.getElementById('kv-listing-assistant')?.remove();

  const { saveDraft, getDraft } = window.__SSLA_DRAFT;
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const clean = (value) => String(value ?? '').replace(/\s+/g, ' ').trim();
  const host = location.hostname;
  const isKorter = host.includes('korter.ge');
  const isVr = /(^|\.)(?:vrgeorgia|vhome)\.ge$/.test(host);
  const vrSourceDomain = /(^|\.)vhome\.ge$/.test(host) ? 'vhome.ge' : 'vrgeorgia.ge';
  const isVrSourceName = (value) => /^(?:vrgeorgia|vhome)\.ge$/i.test(clean(value));
  const isKorterCreate = () => isKorter && location.pathname.includes('/property/create');
  const isVrUpload = () => isVr && location.pathname.includes('/upload');
  const isCreatePage = () => isKorterCreate() || isVrUpload();
  let korterStateScript = '';
  let korterStateValue = null;

  function readKorterInitialState() {
    if (!isKorter) return null;
    const script = Array.from(document.scripts).find((node) => (node.textContent || '').includes('window.INITIAL_STATE ='));
    const text = script?.textContent || '';
    if (!text) return null;
    if (text === korterStateScript) return korterStateValue;
    korterStateScript = text;
    korterStateValue = null;
    const marker = 'window.INITIAL_STATE =';
    const markerIndex = text.indexOf(marker);
    const jsonStart = markerIndex >= 0 ? text.indexOf('{', markerIndex + marker.length) : -1;
    if (jsonStart < 0) return null;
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
    try { korterStateValue = JSON.parse(text.slice(jsonStart, jsonEnd)); } catch {}
    return korterStateValue;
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

  const isVrListingPage = () => isVr && !isVrUpload() && /\/property\/[^/?#]+\/?$/.test(location.pathname);
  const isKorterProjectPage = () => {
    const store = korterProjectStore();
    return isKorter && !isKorterCreate() && Boolean(store?.buildingId && store?.main);
  };
  const isListingPage = () => isVrListingPage() || isKorterListingPage() || isKorterProjectPage();

  let persistentPanel = null;

  function keepPanelMounted(box) {
    const extensionId = globalThis.chrome?.runtime?.id;
    let queued = false;
    let stopped = false;
    const stop = () => {
      stopped = true;
      observer.disconnect();
      window.removeEventListener('pageshow', remount);
    };
    const remount = () => {
      queued = false;
      if (stopped) return;
      try {
        if (extensionId && globalThis.chrome?.runtime?.id !== extensionId) return stop();
      } catch { return stop(); }
      const current = document.getElementById(box.id);
      if (current && current !== box) return stop();
      if (!box.isConnected && document.documentElement) document.documentElement.appendChild(box);
    };
    // VHome hydration can remove nodes injected before its initial render.
    // Reattach the same panel so its handlers, log and saved layout survive.
    const observer = new MutationObserver(() => {
      if (box.isConnected || queued || stopped) return;
      queued = true;
      queueMicrotask(remount);
    });
    observer.observe(document, { childList: true, subtree: true });
    window.addEventListener('pageshow', remount);
  }

  function panel() {
    let box = document.getElementById('kv-listing-assistant');
    if (box) return box;
    if (isVr && persistentPanel) {
      document.documentElement?.appendChild(persistentPanel);
      return persistentPanel;
    }
    box = document.createElement('div');
    box.id = 'kv-listing-assistant';
    box.style.cssText = [
      'position:fixed', 'z-index:2147483647', 'right:18px', 'bottom:18px', 'width:330px',
      'background:#111827', 'color:white', 'border-radius:8px', 'box-shadow:0 12px 34px rgba(0,0,0,.32)',
      'font:13px Arial,sans-serif', 'padding:12px', 'box-sizing:border-box'
    ].join(';');
    box.innerHTML = '' +
      '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px">' +
      '<strong>Vhome-Assistant</strong><div style="display:flex;align-items:center;gap:7px"><span id="kvla-state" class="kvla-state-icon" title="Status"></span><button id="kvla-min" style="border:0;background:#334155;color:white;border-radius:5px;padding:3px 7px;cursor:pointer">_</button></div></div>' +
      '<div id="kvla-body">' +
      '<button id="kvla-extract" class="kvla-btn primary">განცხადების აღება</button>' +
      '<button id="kvla-fill" class="kvla-btn primary">ფორმის შევსება / ატვირთვა</button>' +
      '<button id="kvla-photo-retry" type="button" class="kvla-btn" hidden>მხოლოდ ფოტოების ხელახლა ცდა</button>' +
      '<button id="kvla-preview" class="kvla-btn">Draft Preview</button>' +
      '<button id="kvla-cover" type="button" class="kvla-btn" hidden>მთავარი ფოტოს შეცვლა</button>' +
      '<div id="kvla-choices" style="display:none;grid-template-columns:repeat(3,1fr);gap:5px;max-height:170px;overflow:auto;margin-top:6px"></div>' +
      '<pre id="kvla-status">მზადაა</pre>' +
      '</div>';
    const style = document.createElement('style');
    style.textContent = '.kvla-btn{width:100%;border:0;border-radius:6px;background:#374151;color:white;padding:8px 10px;font-weight:700;cursor:pointer;margin-top:7px}.kvla-btn.primary{background:#2563eb}.kvla-state-icon{display:inline-flex;align-items:center;justify-content:center;width:18px;height:18px;box-sizing:border-box;border-radius:50%;font:700 14px/1 Arial,sans-serif;color:transparent}.kvla-state-success{color:#22c55e}.kvla-state-warning{color:#f59e0b}.kvla-state-error{color:#ef4444}.kvla-state-working{border:2px solid #4b5563;border-top-color:#fbbf24;animation:kvla-rot .8s linear infinite}#kvla-status{white-space:pre-wrap;margin:9px 0 0;line-height:1.35;color:#d1d5db;background:#0b1220;border:1px solid #334155;border-radius:6px;padding:8px;max-height:230px;overflow:auto;font:12px Consolas,monospace}.kvla-working #kvla-status,.kvla-warning #kvla-status{border-color:#f59e0b}.kvla-success #kvla-status{border-color:#22c55e}.kvla-error #kvla-status{border-color:#ef4444}.kvla-log-line{display:block;min-height:1.35em}.kvla-log-success{color:#86efac}.kvla-log-warning{color:#fdba74}.kvla-log-error{color:#fca5a5}.kvla-log-neutral{color:#d1d5db}.kvla-spin{display:inline-block;width:10px;height:10px;border:2px solid #94a3b8;border-top-color:#fbbf24;border-radius:50%;animation:kvla-rot .8s linear infinite;margin-right:6px}@keyframes kvla-rot{to{transform:rotate(360deg)}}';
    box.appendChild(style);
    document.documentElement.appendChild(box);
    window.__SSLA_LOG_UI.installPanelBehavior(box, { bodySelector: '#kvla-body', minimizeSelector: '#kvla-min' });
    box.querySelector('#kvla-extract').addEventListener('click', window.__SSLA_LOG_UI.command(extractAndSave));
    box.querySelector('#kvla-fill').addEventListener('click', window.__SSLA_LOG_UI.command(fillFromDraft));
    box.querySelector('#kvla-photo-retry').addEventListener('click', window.__SSLA_LOG_UI.command(retryKorterPhotos));
    box.querySelector('#kvla-preview').addEventListener('click', window.__SSLA_LOG_UI.command(previewDraft));
    box.querySelector('#kvla-cover').addEventListener('click', chooseKorterCover);
    if (isVr) {
      persistentPanel = box;
      keepPanelMounted(box);
    }
    updateButtonHints();
    return box;
  }

  function status(message, state) {
    const box = panel();
    const text = typeof message === 'string' ? message : JSON.stringify(message, null, 2);
    const ui = window.__SSLA_LOG_UI;
    const mode = state || ui.statusMode(text, /ვავსებ|იტვირთება|ვაგროვებ|ვირჩევ/);
    box.classList.remove('kvla-working', 'kvla-success', 'kvla-warning', 'kvla-error');
    if (mode) box.classList.add('kvla-' + mode);
    const icon = box.querySelector('#kvla-state');
    icon.className = 'kvla-state-icon' + (mode ? ' kvla-state-' + mode : '');
    icon.textContent = mode === 'success' ? '✓' : mode === 'warning' ? '!' : mode === 'error' ? '✕' : '';
    icon.title = mode === 'success' ? 'წარმატებით დასრულდა' : mode === 'warning' ? 'გამოტოვებულია / შესამოწმებელია' : mode === 'error' ? 'შეცდომა' : mode === 'working' ? 'მუშაობს' : 'Status';
    box.querySelector('#kvla-status').innerHTML = (mode === 'working' ? '<span class="kvla-spin"></span>' : '') + ui.render(text, 'kvla');
  }

  function statusMode(text) { return window.__SSLA_LOG_UI.statusMode(text, /ვავსებ|იტვირთება|ვაგროვებ|ვირჩევ/); }

  function escapeHtml(value) {
    return String(value).replace(/[&<>]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[ch]));
  }

  function updateButtonHints() {
    const box = document.getElementById('kv-listing-assistant');
    if (!box) return;
    box.querySelector('#kvla-extract').style.display = isListingPage() ? 'block' : 'none';
    box.querySelector('#kvla-fill').style.display = isCreatePage() ? 'block' : 'none';
    if (isKorter && !box.dataset.moving) {
      const first = document.querySelector('[data-is-upload-error="false"]');
      const rejected = isKorterCreate() && first && visibleKorterWarnings(first).some(text => coverPattern.test(text));
      box.querySelector('#kvla-cover').hidden = !rejected;
      if (!rejected) box.querySelector('#kvla-choices').style.display = 'none';
    }
  }


  async function extractAndSave() {
    try {
      if (!isListingPage()) throw new Error('ჯერ გახსენი Korter/VRGeorgia/VHome განცხადების გვერდი.');
      status('ვაგროვებ განცხადებას...', 'working');
      const listing = extractGenericListing();
      if (isVr && listing.images.length) {
        const retries = await window.__SSLA_VR_RETRIES(listing.images, readVrListingSchema()).catch(() => ({}));
        if (Object.keys(retries).length) listing.raw.photoRetries = retries;
      }
      await saveDraft(listing);
      const projectNotice = listing.raw?.sourceKind === 'korter_project'
        ? '\n\nშესამოწმებელია: ეს Korter-ის პროექტის გვერდია. ფასი, ფართი და ოთახები აღებულია ყველაზე იაფი ხელმისაწვდომი ტიპის „-დან“ მნიშვნელობებიდან.'
        : '';
      const photoNotice = listing.raw?.photoCount > listing.images.length
        ? '\n\nშესამოწმებელია: აღებულია ' + listing.images.length + '/' + listing.raw.photoCount + ' ფოტო.' : '';
      status(summary(listing) + projectNotice + photoNotice + '\n\nDraft შენახულია. ახლა გახსენი ატვირთვის ფორმა და დააჭირე ფორმის შევსებას.', projectNotice || photoNotice ? 'warning' : 'success');
    } catch (error) {
      status('შეცდომა: ' + (error.message || error), 'error');
    }
  }

  async function previewDraft() {
    const draft = await getDraft();
    status(draft ? summary(draft) + '\n\n' + JSON.stringify(draft, null, 2).slice(0, 2500) : 'Draft არ არის შენახული');
  }

  let fillingForm = false;
  async function fillFromDraft() {
    if (fillingForm) return;
    fillingForm = true;
    try {
      if (!isCreatePage()) throw new Error('ჯერ გახსენი Korter create ან VRGeorgia/VHome upload გვერდი.');
      const listing = await getDraft();
      if (!listing) throw new Error('Draft ვერ მოიძებნა. ჯერ რომელიმე listing-ზე დააჭირე "განცხადების აღება".');
      status('ვავსებ ფორმას...\n' + summary(listing), 'working');
      const result = isVr ? await fillVrGeorgia(listing) : await fillKorter(listing);
      status(completionMessage(result), window.__SSLA_LOG_UI.completionMode(result));
    } catch (error) {
      status('შეცდომა: ' + (error.message || error), 'error');
    } finally {
      fillingForm = false;
    }
  }

  function completionMessage(result) { return window.__SSLA_LOG_UI.completionMessage(result); }

  function extractGenericListing() {
    if (isVr) return extractVrGeorgiaListing();
    if (isKorterListingPage()) return extractKorterListing();
    if (isKorterProjectPage()) return extractKorterProject();
    throw new Error('ამ საიტიდან განცხადების აღება არ არის მხარდაჭერილი.');
  }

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
    const mappedAddress = extractVrAddress([addressForMapping, city].filter(Boolean).join(', '));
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

  function extractVrGeorgiaListing() {
    const schema = readVrListingSchema();
    const text = clean(((schema && document.querySelector('main')) || document.body).innerText || '');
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
    const address = extractVrAddress(fullAddressLine || listingText || headerText);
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
      sourceListingId: firstMatch(listingText, /ID:\s*(\d{4,})/i) || firstMatch(location.href, /(\d{4,})/),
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

  function extractVrAddress(text) {
    const source = clean(text);
    const addressSource = clean(vrAddressScopedText() || text);
    const region = firstKnown(source, ['თბილისი', 'აჭარა', 'იმერეთი', 'კახეთი', 'შიდა ქართლი', 'ქვემო ქართლი', 'სამეგრელო-ზემო სვანეთი', 'გურია', 'რაჭა-ლეჩხუმი', 'მცხეთა-მთიანეთი', 'სამცხე-ჯავახეთი', 'აფხაზეთი']);
    let city = firstKnown(source, ['თბილისი', 'ბათუმი', 'ქუთაისი', 'რუსთავი', 'გორი', 'ზუგდიდი', 'ბაკურიანი', 'გუდაური', 'მცხეთა']) || (region === 'თბილისი' ? 'თბილისი' : '');
    let district = firstKnown(source, ['ვერა', 'ვაკე', 'საბურთალო', 'ლისი', 'დიდი დიღომი', 'დიღომი', 'გლდანი', 'ვარკეთილი', 'ისანი', 'სამგორი', 'ნაძალადევი', 'ორთაჭალა', 'ჩუღურეთი', 'მთაწმინდა', 'ავლაბარი']);
    let rawStreet = vrFullAddressCandidateFromText(text) || vrAddressCandidateFromAnchor() || vrAddressCandidateFromPage() || vrAddressCandidateFromText(addressSource);
    if (!rawStreet) rawStreet = firstMatch(addressSource, /(?:ქუჩა|მისამართი)[:\s]*([ა-ჰA-Za-z0-9 .'-]{3,80})/u);
    rawStreet = normalizeVrAddressLine(rawStreet, true);
    if (isBadVrStreet(rawStreet)) rawStreet = '';
    const parsed = parseVrFullAddress(rawStreet);
    if (parsed.city) city = parsed.city;
    const sourceStreet = parsed.street || streetOnly(rawStreet);
    const resolved = resolveCanonicalAddressStreet(sourceStreet, city, district);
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

  async function fillVrGeorgia(listing) {
    if (!window.__SSLA_VHOME_ADAPTER) throw new Error('VHome adapter ვერ ჩაიტვირთა. განაახლეთ ექსტენშენი და გვერდი.');
    return window.__SSLA_VHOME_ADAPTER.fill(listing, { normalizeImageUrls, fetchImageBlob: window.__SSLA_FETCH_IMAGE, prepareImageFileBlob });
  }

  async function fillKorter(listing) {
    const filled = [], skipped = [];
    const previousId = clean(document.getElementById('externalId')?.value);
    const sourceId = clean(listing.sourceListingId);
    if (previousId && sourceId !== previousId && korterImagePreviewCount()) {
      throw new Error('Korter: სხვა განცხადების ფოტოებია (#' + previousId + '). ჯერ გახსენი ცარიელი ფორმა.');
    }
    const propertyType = mapKorterPropertyType(listing);
    await ensureKorterCategory(listing, filled, skipped);
    // Only prepare files here. Dispatch still requires the final form and gallery checks.
    const photos = korterImagePreviewCount() ? null : prepareKorterPhotos(listing, sourceImageLimit(listing, 30));
    await window.__SSLA_WAIT_STABLE(() => {
      const city = document.querySelector('input[name="custom.geoObjectSearch"]');
      return city && isVisible(city) && !city.disabled && city;
    }, 1200, 250);
    const citySelected = await fillKorterCity(listing.location || 'თბილისი', filled, skipped);
    const korterAddress = resolveKorterMappedAddress(listing);
    const houseNumber = normalizeKorterHouseNumber(listing.houseNumber || houseNumberFromStreet(listing.street));
    const streetSelected = citySelected && await fillKorterMappedStreet(korterAddress, filled, skipped);
    if (streetSelected && houseNumber && korterHasHouseNumber(houseNumber)) {
      filled.push('სახლის ნომერი: ' + houseNumber);
    } else if (streetSelected) {
      // Let Korter refresh its map-backed house-number index after the street
      // autocomplete is committed; otherwise a valid number can be rejected.
      const automatic = houseNumber && await window.__SSLA_WAIT_STABLE(() => korterHasHouseNumber(houseNumber), 1800, 300);
      if (automatic) filled.push('სახლის ნომერი: ' + houseNumber);
      else await fillKorterHouseNumber(houseNumber, filled, skipped);
    } else if (houseNumber) {
      skipped.push('სახლის ნომერი: ქუჩის დადასტურებას ელოდება');
    }
    if (propertyType === 'ბინა') openKorterApartmentSection();
    await wait(350);
    if (propertyType === 'ბინა') {
      await fillKorterField(['floorNumber'], ['სართული'], listing.floor, 'სართული', filled, skipped);
      await fillKorterField(['floorCount'], ['სართულიანობა', 'სართულები'], listing.totalFloors, 'სართულიანობა', filled, skipped);
    } else if (propertyType === 'სახლი') {
      skipped.push('სართული: ამ ტიპზე ველი არ მოითხოვება');
      await fillKorterField(['floorCount'], ['სართულიანობა', 'სართულები'], listing.totalFloors, 'სართულიანობა', filled, skipped);
    } else {
      skipped.push('სართული: ამ ტიპზე ველი არ მოითხოვება');
      skipped.push('სართულიანობა: ამ ტიპზე ველი არ მოითხოვება');
    }
    if (propertyType !== 'ნაკვეთი') {
      await selectKorterRadio('roomCount', listing.rooms, 5, 'ოთახები', filled, skipped, ['ოთახების რაოდენობა', 'ოთახები']);
      await selectKorterRadio('bedroomCount', listing.bedrooms, 4, 'საძინებლები', filled, skipped, ['საძინებლების რაოდენობა', 'საძინებლები']);
      await selectKorterRadio('bathroomCount', listing.bathrooms, 3, 'სველი წერტილი', filled, skipped, ['სველი წერტილი', 'სააბაზანო']);
    }
    const areaField = propertyType === 'ნაკვეთი' ? ['landArea'] : ['area'];
    await fillKorterField(areaField, ['ფართი', 'ნაკვეთის ფართი'], listing.houseAreaM2 || listing.landAreaM2, 'ფართი', filled, skipped);
    await fillKorterField(['description.ka-GE'], ['აღწერა'], listing.description, 'აღწერა', filled, skipped);
    await fillKorterField(['externalId'], ['განცხადების ID', 'ID'], listing.sourceListingId, 'განცხადების ID', filled, skipped);
    const price = await fillKorterPrice(listing, skipped);
    await setImages(listing, filled, skipped, { max: sourceImageLimit(listing, 30), photos });
    if (propertyType === 'ბინა') await verifyKorterFloors(listing, filled, skipped);
    if (streetSelected && !korterHasStreet(korterAddress.mapping.korterAddress)) {
      const index = filled.findIndex(line => line.startsWith('ქუჩა:'));
      if (index >= 0) filled.splice(index, 1);
      skipped.push('შეცდომა: Korter-მა ქუჩა საბოლოოდ ვერ დაადასტურა');
    }
    const numberIndex = filled.findIndex(line => line.startsWith('სახლის ნომერი:'));
    if (numberIndex >= 0 && !korterHasHouseNumber(houseNumber)) {
      filled.splice(numberIndex, 1);
      skipped.push('შეცდომა: Korter-მა სახლის ნომერი საბოლოოდ ვერ დაადასტურა');
    }
    if (price) {
      if (korterPriceMatches(price)) filled.push('ფასი: ' + price.amount + ' ' + price.currency);
      else {
        skipped.push('შეცდომა: ფასი/ვალუტა საბოლოო გადამოწმებაზე შეიცვალა; გადაამოწმეთ თანხა');
      }
    }
    collectKorterValidationErrors(skipped);
    return { filled, skipped };
  }

  async function verifyKorterFloors(listing, filled, skipped) {
    // A linked complex may supply its own floor count after the street lookup.
    const fields = [
      ['floorCount', 'სართულიანობა', listing.totalFloors],
      ['floorNumber', 'სართული', listing.floor]
    ].filter(([, label, value]) => filled.includes(label) && Number.isInteger(Number(value)) && Number(value) > 0);
    const matches = (input, value) => !!input && input.getAttribute('data-invalid') !== 'true' && Number(input.value) === Number(value);
    for (const [id,, value] of fields) {
      const input = document.getElementById(id);
      if (input && !input.disabled && !input.readOnly && !matches(input, value)) setField(input, String(value));
    }
    if (fields.length) await wait(650);
    for (const [id, label, value] of fields) {
      if (matches(document.getElementById(id), value)) continue;
      filled.splice(filled.indexOf(label), 1);
      skipped.push('შეცდომა: Korter: ' + label + ' ვერ დადასტურდა (' + value + ')');
    }
  }

  function korterPriceForListing(listing) {
    const amount = Number(listing.priceUsd);
    return Number.isFinite(amount) && amount > 0 ? { currency: 'USD', amount } : null;
  }

  function korterPriceControls() {
    const input = findKorterControl(['price'], ['ფასი']);
    const root = input?.closest('[data-numeric-input-wrapper="true"]');
    const choices = root ? Array.from(root.querySelectorAll('[data-selected]'))
      .filter(el => isVisible(el) && /^(?:GEL|USD)$/.test(clean(el.textContent))) : [];
    return { input, choices };
  }

  function korterPriceMatches(price) {
    const { input, choices } = korterPriceControls();
    const active = choices.filter(el => el.getAttribute('data-selected') === 'true');
    return !!input && !input.disabled && input.getAttribute('data-invalid') !== 'true'
      && numberFrom(input.value) === price.amount
      && active.length === 1 && clean(active[0].textContent) === price.currency;
  }

  async function fillKorterPrice(listing, skipped) {
    const price = korterPriceForListing(listing);
    const { input, choices } = korterPriceControls();
    if (!input || input.disabled) {
      skipped.push('ფასი: ველი ვერ მოიძებნა ან გამორთულია');
      return null;
    }
    if (!price) {
      skipped.push('ფასი: წყაროს USD თანხა ვერ დადასტურდა; გამოტოვა');
      return null;
    }
    const target = choices.filter(el => clean(el.textContent) === price.currency);
    if (target.length !== 1) {
      skipped.push('შეცდომა: ფასი: ' + price.currency + ' ვალუტის კონტროლი ვერ დადასტურდა; თანხა არ ჩაიწერა');
      return null;
    }
    const previousAmount = input.value;
    const previousCurrency = choices.filter(el => el.getAttribute('data-selected') === 'true');
    if (target[0].getAttribute('data-selected') !== 'true') {
      // The portal converts any retained amount on switch.
      setField(input, '');
      mouseClick(target[0]);
    }
    const ready = await window.__SSLA_WAIT_STABLE(() => {
      const controls = korterPriceControls();
      const active = controls.choices.filter(el => el.getAttribute('data-selected') === 'true');
      return active.length === 1 && clean(active[0].textContent) === price.currency &&
        controls.input && !controls.input.disabled && !controls.input.readOnly && controls.input;
    }, 1500, 200);
    if (!ready) {
      const current = korterPriceControls();
      const active = current.choices.filter(el => el.getAttribute('data-selected') === 'true');
      if (previousAmount && current.input === input && !input.value && !input.disabled && !input.readOnly &&
          previousCurrency.length === 1 && active.length === 1 && active[0] === previousCurrency[0]) {
        setField(input, previousAmount);
      }
      skipped.push('შეცდომა: ფასი: ' + price.currency + ' ვალუტა არ შენარჩუნდა; თანხა არ ჩაიწერა');
      return null;
    }
    setField(ready, String(price.amount));
    if (!await window.__SSLA_WAIT_STABLE(() => korterPriceMatches(price), 1200, 300)) {
      skipped.push('შეცდომა: ფასი/ვალუტა ვერ დადასტურდა; გადაამოწმეთ თანხა');
      return null;
    }
    return price;
  }

  async function ensureKorterCategory(listing, filled, skipped) {
    const deal = mapKorterDeal(listing.dealType);
    const propertyType = mapKorterPropertyType(listing);
    const commercialType = mapKorterCommercialType(listing.commercialType || listing.title);
    await chooseKorterDropdown('გარიგება', deal, 'გარიგება', filled, skipped);
    await wait(250);
    await chooseKorterDropdown('ობიექტის ტიპი', propertyType, 'ობიექტის ტიპი', filled, skipped);
    await wait(350);
    if (propertyType === 'სახლი') {
      await chooseKorterDropdown('სახლის ტიპი', mapKorterHouseType(listing), 'სახლის subtype', filled, skipped);
      await wait(450);
    }
    if (propertyType === 'კომერციული უძრავი ქონება') {
      await chooseKorterDropdown('უძრავი ქონების ტიპი', commercialType, 'კომერციული subtype', filled, skipped);
    }
  }

  async function chooseKorterDropdown(label, option, niceLabel, filled, skipped) {
    if (!option) return;
    if (clean(document.body.innerText).includes(label + ' ' + option)) return;
    const button = Array.from(document.querySelectorAll('button')).filter(isVisible).find((el) => clean(el.innerText || el.textContent).includes(label));
    if (!button) {
      if (label === 'უძრავი ქონების ტიპი') return;
      skipped.push(niceLabel + ': dropdown ვერ მოიძებნა');
      return;
    }
    mouseClick(button);
    await wait(350);
    const buttonRect = button.getBoundingClientRect();
    const target = findVisibleTextOption(option, { minLeft: buttonRect.left - 40, minTop: buttonRect.bottom - 4 });
    if (!target) {
      skipped.push(niceLabel + ': ვარიანტი ვერ მოიძებნა (' + option + ')');
      return;
    }
    mouseClick(target);
    filled.push(niceLabel + ': ' + option);
  }

  function findVisibleTextOption(text, bounds = {}) {
    const value = clean(text);
    const minLeft = typeof bounds === 'number' ? bounds : (bounds.minLeft || 0);
    const minTop = typeof bounds === 'object' ? (bounds.minTop || -Infinity) : -Infinity;
    return Array.from(document.querySelectorAll('div, span, li, button'))
      .filter(isVisible)
      .filter((el) => !el.closest('#kv-listing-assistant'))
      .filter((el) => clean(el.innerText || el.textContent) === value)
      .filter((el) => {
        const r = el.getBoundingClientRect();
        return r.left >= minLeft && r.top >= minTop;
      })
      .sort((a, b) => area(a) - area(b))[0] || null;
  }

  function openVrSection(keyword) {
    const buttons = Array.from(document.querySelectorAll('button')).filter(isVisible)
      .filter((el) => !el.closest('#kv-listing-assistant') && clean(el.innerText || el.textContent).includes(keyword))
      .sort((a, b) => vrSectionButtonScore(b, keyword) - vrSectionButtonScore(a, keyword));
    if (buttons[0]) mouseClick(buttons[0]);
  }

  function vrSectionButtonScore(button, keyword) {
    const text = clean(button.innerText || button.textContent);
    const r = button.getBoundingClientRect();
    let score = r.width;
    if (keyword.includes('რუკ') && text.includes('მიუთითეთ ზუსტი ადგილმდებარეობა')) score += 10000;
    if (keyword.includes('მდებარეობ') && text.includes('სად მდებარეობს')) score += 10000;
    if (keyword.includes('ძირითადი') && text.includes('ქონების აღწერა')) score += 10000;
    if (keyword.includes('დეტალური') && text.includes('არასავალდებულო')) score += 10000;
    if (keyword.includes('ფოტო') && text.includes('ატვირთეთ ქონების ფოტოები')) score += 10000;
    if (text.includes('პროგრესი') || r.left > window.innerWidth * 0.65) score -= 5000;
    return score;
  }

  async function markVrMapAddress(listing, filled, skipped) {
    const coords = listingCoordinates(listing);
    const query = [streetOnly(listing.street), listing.houseNumber || houseNumberFromStreet(listing.street), listing.location || inferRegion(listing)]
      .filter(Boolean).join(' ');
    const searchText = coords ? (coords.latitude + ', ' + coords.longitude) : query;
    const mapSection = sectionByHeading('რუკაზე მონიშვნა') || document;
    let inputs = Array.from(mapSection.querySelectorAll('input:not([type="hidden"]), textarea')).filter(isVisible)
      .filter((el) => clean(el.placeholder).includes('ქუჩა') || clean(el.placeholder).includes('მისამართი'));
    if (!inputs.length && mapSection !== document) {
      inputs = Array.from(document.querySelectorAll('input:not([type="hidden"]), textarea')).filter(isVisible)
        .filter((el) => !el.closest('#kv-listing-assistant'))
        .filter((el) => clean(el.placeholder).includes('ქუჩა') || clean(el.placeholder).includes('მისამართი'));
    }
    if (!inputs.length) {
      forceOpenVrSection('რუკაზე მონიშვნა');
      await wait(1200);
      inputs = Array.from(document.querySelectorAll('input:not([type="hidden"]), textarea')).filter(isVisible)
        .filter((el) => !el.closest('#kv-listing-assistant'))
        .filter((el) => clean(el.placeholder).includes('ქუჩა') || clean(el.placeholder).includes('მისამართი'));
    }
    if (searchText && inputs[0]) {
      setField(inputs[0], searchText);
      inputs[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true, cancelable: true }));
      inputs[0].dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter', code: 'Enter', bubbles: true, cancelable: true }));
      await wait(900);
      const option = nearestTextOption(searchText, inputs[0]) || (query ? nearestTextOption(query, inputs[0]) : null) || firstAutocompleteOption(inputs[0]);
      if (option) {
        mouseClick(option);
        if (!coords) filled.push('რუკის მისამართი');
        await wait(500);
      } else {
        skipped.push((coords ? 'რუკის GPS' : 'რუკის მისამართი') + ': ვარიანტი ვერ დადასტურდა');
      }
    }
    let map = Array.from(mapSection.querySelectorAll('.leaflet-container, [class*="map"], [id*="map"]')).filter(isVisible)
      .filter((el) => !el.closest('#kv-listing-assistant'))
      .filter(looksLikeMap)
      .sort((a, b) => area(b) - area(a))[0];
    if (!map && mapSection !== document) {
      map = Array.from(document.querySelectorAll('.leaflet-container, [class*="map"], [id*="map"]')).filter(isVisible)
        .filter((el) => !el.closest('#kv-listing-assistant'))
        .filter(looksLikeMap)
        .sort((a, b) => area(b) - area(a))[0];
    }
    if (!map) {
      if (!inputs[0]) skipped.push('რუკა/მისამართი: ველი ვერ მოიძებნა');
      return;
    }
    if (coords) {
      const confirmed = vrCoordinatesMatch(coords);
      if (confirmed) filled.push('რუკის GPS დადასტურდა');
      else skipped.push('რუკა/GPS: კოორდინატები ვერ დადასტურდა (' + coords.latitude + ', ' + coords.longitude + ')');
      return;
    }
    clickMapCenter(map);
    filled.push('რუკაზე მონიშვნა');
    await wait(500);
  }

  function vrCoordinatesMatch(coords) {
    const current = visibleCoordinatePair();
    if (!current) return false;
    return coordinatesClose(current.latitude, Number(coords.latitude)) && coordinatesClose(current.longitude, Number(coords.longitude));
  }

  function visibleCoordinatePair() {
    const text = clean(document.body.innerText || '');
    const match = text.match(/კოორდინატები[:：]?\s*([-+]?\d+(?:\.\d+)?)[,\s]+([-+]?\d+(?:\.\d+)?)/);
    if (!match) return null;
    const latitude = Number(match[1]);
    const longitude = Number(match[2]);
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
    return { latitude, longitude };
  }

  function coordinatesClose(a, b) {
    return Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) <= 0.0008;
  }

  function looksLikeMap(el) {
    const r = el.getBoundingClientRect();
    const text = clean(el.innerText || el.textContent);
    return r.width >= 240 && r.height >= 160 && !/SS \+ MyHome Assistant/.test(text);
  }

  function listingCoordinates(listing) {
    const latitude = Number(listing?.latitude);
    const longitude = Number(listing?.longitude);
    if (Number.isFinite(latitude) && Number.isFinite(longitude) && latitude >= 35 && latitude <= 43.9 && longitude >= 39 && longitude <= 47.9) {
      return { latitude: String(latitude), longitude: String(longitude) };
    }
    return null;
  }

  function forceOpenVrSection(keyword) {
    const heading = Array.from(document.querySelectorAll('h1,h2,h3,h4,button,div,span')).filter(isVisible)
      .filter((el) => !el.closest('#kv-listing-assistant') && clean(el.innerText || el.textContent).includes(keyword))
      .sort((a, b) => area(a) - area(b))[0];
    const button = heading?.closest('button') || null;
    if (button) strongClick(button);
  }

  function sectionByHeading(text) {
    const heading = Array.from(document.querySelectorAll('button, h1, h2, h3, h4, div, section')).filter(isVisible)
      .filter((el) => !el.closest('#kv-listing-assistant') && clean(el.innerText || el.textContent).includes(text))
      .sort((a, b) => area(a) - area(b))[0];
    if (!heading) return null;
    return heading.closest('section, form, article, [class*="accordion"], [class*="collapse"], [class*="step"]') || heading.parentElement || null;
  }

  function nearestTextOption(query, input) {
    const q = clean(query).split(/\s+/).filter((p) => p.length > 2).slice(0, 3);
    if (!q.length) return null;
    const r = input.getBoundingClientRect();
    return Array.from(document.querySelectorAll('div, span, li, button')).filter(isVisible)
      .filter((el) => !el.closest('#kv-listing-assistant'))
      .filter((el) => {
        const t = clean(el.innerText || el.textContent);
        if (t.length < 3 || t.length > 180) return false;
        return q.some((part) => t.includes(part));
      })
      .filter((el) => {
        const er = el.getBoundingClientRect();
        return er.top >= r.bottom - 8 && er.top < r.bottom + 260 && Math.abs(er.left - r.left) < 480;
      })
      .sort((a, b) => area(a) - area(b))[0] || null;
  }

  function firstAutocompleteOption(input) {
    const r = input.getBoundingClientRect();
    return Array.from(document.querySelectorAll('[role="option"], li, div, button')).filter(isVisible)
      .filter((el) => !el.closest('#kv-listing-assistant'))
      .filter((el) => {
        const er = el.getBoundingClientRect();
        const t = clean(el.innerText || el.textContent);
        return t && er.top >= r.bottom - 8 && er.top < r.bottom + 260 && Math.abs(er.left - r.left) < 480;
      })
      .sort((a, b) => area(a) - area(b))[0] || null;
  }

  function clickMapCenter(map) {
    const r = map.getBoundingClientRect();
    const x = Math.round(r.left + r.width / 2);
    const y = Math.round(r.top + r.height / 2);
    for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']) {
      const EventCtor = type.startsWith('pointer') && window.PointerEvent ? PointerEvent : MouseEvent;
      map.dispatchEvent(new EventCtor(type, { bubbles: true, cancelable: true, view: window, clientX: x, clientY: y, pointerId: 1, pointerType: 'mouse' }));
    }
  }

  function clickExact(text, label, filled, skipped) {
    if (!text) return;
    const target = findVisibleTextOption(text);
    if (!target) {
      if (skipped) skipped.push(label + ': ვარიანტი ვერ მოიძებნა (' + text + ')');
      return false;
    }
    mouseClick(target);
    if (filled) filled.push(label + ': ' + text);
    return true;
  }

  function fillAllByPlaceholder(placeholder, value, label, filled) {
    if (!value) return;
    const inputs = Array.from(document.querySelectorAll('input, textarea')).filter(isVisible)
      .filter((el) => clean(el.placeholder).includes(placeholder));
    for (const input of inputs) setField(input, value);
    if (inputs.length) filled.push(label);
  }

  function fillAfterLabel(label, value, niceLabel, filled, skipped) {
    if (value === undefined || value === null || value === '') return;
    const input = controlAfterLabel(label);
    if (!input) {
      if (skipped) skipped.push(niceLabel + ': ველი ვერ მოიძებნა');
      return false;
    }
    setField(input, String(value));
    if (filled) filled.push(niceLabel);
    return true;
  }

  function controlAfterLabel(label) {
    const needle = clean(label);
    const labels = Array.from(document.querySelectorAll('label, p, div, span')).filter(isVisible)
      .filter((el) => clean(el.innerText || el.textContent).includes(needle))
      .sort((a, b) => area(a) - area(b));
    for (const labelEl of labels) {
      const r = labelEl.getBoundingClientRect();
      const controls = Array.from(document.querySelectorAll('input:not([type="hidden"]):not([type="file"]), textarea, select')).filter(isVisible)
        .filter((el) => {
          const cr = el.getBoundingClientRect();
          return cr.top >= r.top - 4 && cr.top < r.bottom + 140 && cr.left >= r.left - 20 && cr.left < r.right + 520;
        })
        .sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top || a.getBoundingClientRect().left - b.getBoundingClientRect().left);
      if (controls[0]) return controls[0];
    }
    return null;
  }

  function clickOptionAfterLabel(label, value, niceLabel, filled) {
    if (value === undefined || value === null || value === '') return;
    const n = Number(value);
    const text = Number.isFinite(n) ? String(Math.max(1, Math.min(5, n))) : clean(value);
    const labelEl = Array.from(document.querySelectorAll('label, p, div, span')).filter(isVisible)
      .filter((el) => clean(el.innerText || el.textContent).includes(label))
      .sort((a, b) => area(a) - area(b))[0];
    if (!labelEl) return;
    const r = labelEl.getBoundingClientRect();
    const target = Array.from(document.querySelectorAll('button, input')).filter(isVisible)
      .filter((el) => {
        const cr = el.getBoundingClientRect();
        const t = clean(el.innerText || el.textContent || el.value || el.placeholder);
        return cr.top > r.bottom - 8 && cr.top < r.bottom + 95 && t === text;
      })
      .sort((a, b) => area(a) - area(b))[0];
    if (!target) {
      const input = Array.from(document.querySelectorAll('input')).filter(isVisible).find((el) => {
        const cr = el.getBoundingClientRect();
        return cr.top > r.bottom - 8 && cr.top < r.bottom + 95;
      });
      if (input) {
        setField(input, String(value));
        filled.push(niceLabel);
      }
      return;
    }
    mouseClick(target);
    filled.push(niceLabel + ': ' + text);
  }

  function fillByName(name, value, niceLabel, filled, skipped) {
    if (value === undefined || value === null || value === '') return;
    const input = Array.from(document.querySelectorAll('input, textarea, select')).find((el) => el.name === name || el.id === name);
    if (!input || input.disabled) {
      if (skipped) skipped.push(niceLabel + ': ველი ვერ მოიძებნა');
      return false;
    }
    input.scrollIntoView({ block: 'center', inline: 'center' });
    setField(input, String(value));
    filled.push(niceLabel);
    return true;
  }

  function korterHasStreet(value) {
    const input = findKorterStreetAutocomplete();
    return !!clean(value) && clean(input?.value) === clean(value) &&
      input.dataset.invalid === 'false' && !hasOpenKorterSuggestionList(input);
  }

  function korterHasHouseNumber(value) {
    const input = findKorterControl(['houseNumber'], ['სახლის ნომერი', 'ნომერი']);
    return !!value && !!input && normalizeKorterHouseNumber(input.value) === value &&
      input.dataset.invalid === 'false' && !hasOpenKorterSuggestionList(input);
  }

  async function fillKorterMappedStreet(address, filled, skipped) {
    const source = clean(address?.source);
    const mapping = address?.mapping;
    const input = findKorterStreetAutocomplete();
    if (!mapping) {
      skipped.push('ქუჩა: Korter-ის შესაბამისობა ვერ მოიძებნა' + (source ? ' (' + source + ')' : ''));
      return false;
    }
    if (korterHasStreet(mapping.korterAddress)) {
      filled.push('ქუჩა: ' + mapping.korterAddress + ' (matched)');
      return true;
    }
    if (!input || input.disabled) {
      skipped.push('ქუჩა: ველი ვერ მოიძებნა');
      return false;
    }
    setKorterAutocompleteValue(input, mapping.korterAddress);
    const option = await waitForKorterSuggestion(input, mapping.korterAddress);
    if (!option) {
      setField(input, '');
      skipped.push('ქუჩა: შესაბამისობაა, მაგრამ Korter-ის ვარიანტი ვერ დადასტურდა (' + mapping.korterAddress + ')');
      return false;
    }
    const selected = await confirmKorterAutocomplete(input, option);
    if (!selected) {
      setField(input, '');
      skipped.push('ქუჩა: Korter-ის ვარიანტი ვერ აირჩა (' + mapping.korterAddress + ')');
      return false;
    }
    filled.push('ქუჩა: ' + mapping.korterAddress + ' (matched)');
    return true;
  }

  function findKorterStreetAutocomplete() {
    const geoSearches = Array.from(document.querySelectorAll('input[name="custom.geoObjectSearch"]')).filter(isVisible);
    // Korter's current form renders city and street as identical custom-autocomplete
    // controls. The street is the second visible control; the `street` field is
    // only a form-state helper and never opens the suggestions list.
    if (geoSearches.length >= 2) return geoSearches[geoSearches.length - 1];
    return findKorterControl(['street'], ['ქუჩა', 'მისამართი']);
  }

  async function fillKorterCity(value, filled, skipped) {
    const city = clean(value) || 'თბილისი';
    const input = findKorterControl(['custom.geoObjectSearch'], ['ქალაქი', 'მდებარეობა']);
    if (!input || input.disabled) {
      skipped.push('ქალაქი: ველი ვერ მოიძებნა');
      return false;
    }
    if (clean(input.value) === city && input.getAttribute('data-invalid') === 'false' && !hasOpenKorterSuggestionList(input)) {
      filled.push('ქალაქი: ' + city);
      return true;
    }
    setKorterAutocompleteValue(input, '');
    setKorterAutocompleteValue(input, city);
    const option = await waitForKorterSuggestion(input, city);
    if (!option || !korterSuggestionMatches(option, city)) {
      setField(input, '');
      skipped.push('ქალაქი: Korter-ის ზუსტი ვარიანტი ვერ მოიძებნა (' + city + ')');
      return false;
    }
    if (!await confirmKorterAutocomplete(input, option)) {
      setField(input, '');
      skipped.push('ქალაქი: Korter-ის ვარიანტი ვერ აირჩა (' + city + ')');
      return false;
    }
    filled.push('ქალაქი: ' + city);
    return true;
  }

  async function fillKorterHouseNumber(value, filled, skipped) {
    const input = findKorterControl(['houseNumber'], ['სახლის ნომერი', 'ნომერი']);
    const number = normalizeKorterHouseNumber(value);
    if (!input || input.disabled) {
      skipped.push('სახლის ნომერი: ველი ვერ მოიძებნა');
      return false;
    }
    if (!number) {
      skipped.push('სახლის ნომერი: მონაცემი არ არის');
      return false;
    }

    setKorterAutocompleteValue(input, number);
    await wait(1100);
    input.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true, key: '0', code: 'Digit0' }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
    input.blur?.();
    await wait(850);

    // Korter may clear this controlled field after the map rejects the number.
    // Treat the site's retained value, rather than the dispatched input event,
    // as the source of truth for completion.
    const retainedNumber = normalizeKorterHouseNumber(input.value);
    if (retainedNumber !== number) {
      skipped.push('სახლის ნომერი: Korter-მა მნიშვნელობა ვერ შეინარჩუნა (' + number + ')');
      return false;
    }

    const validation = visibleShortTexts()
      .filter((text) => /რუკაზე ასეთი სახლი ვერ ვიპოვეთ|სახლის ნომერი სავალდებულოა|ნომერი სავალდებულოა/.test(text));
    if (validation.length) {
      skipped.push('სახლის ნომერი: Korter-მა ვერ დაადასტურა (' + uniqueMessages(validation).join('; ') + ')');
      return false;
    }
    filled.push('სახლის ნომერი: ' + number);
    return true;
  }

  function normalizeKorterHouseNumber(value) {
    return clean(value)
      // VR commonly stores Georgian letter suffixes with Latin A/a (125a, 5A).
      // Korter's map index expects the Georgian suffix instead (125ა, 5ა).
      .replace(/(\d)\s*[aA](?=\s|$)/g, '$1ა');
  }

  async function waitForKorterSuggestion(input, address) {
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const option = findKorterSuggestionByAddress(input, address);
      if (option) return option;
      await wait(250);
    }
    return null;
  }

  function findKorterSuggestionByAddress(input, address) {
    const expected = addressKey(address);
    const rect = input.getBoundingClientRect();
    // Select actual dropdown rows, including lists that open above the input.
    const lists = Array.from(document.querySelectorAll('[data-select-list="true"]')).filter(isVisible);
    for (const list of lists) {
      const r = list.getBoundingClientRect();
      if (Math.abs(r.left - rect.left) > 40 || Math.min(Math.abs(r.top - rect.bottom), Math.abs(r.bottom - rect.top)) > 40) continue;
      const matches = Array.from(list.children).filter((row) => {
        const title = clean(row.innerText || row.textContent).split(',')[0];
        return addressKey(title) === expected;
      });
      return matches.length === 1 ? matches[0] : null;
    }
    return Array.from(document.querySelectorAll('[role="option"], li, div, button')).filter(isVisible)
      .filter((el) => !el.closest('#kv-listing-assistant'))
      .filter((el) => {
        const key = addressKey(clean(el.innerText || el.textContent));
        return key === expected || key.startsWith(expected + ' ');
      })
      .filter((el) => {
        const optionRect = el.getBoundingClientRect();
        return optionRect.top >= rect.bottom - 8 && optionRect.top < rect.bottom + 300 && Math.abs(optionRect.left - rect.left) < 520;
      })
      .sort((a, b) => area(a) - area(b))[0] || null;
  }

  function korterSuggestionMatches(option, expected) {
    const wanted = addressKey(expected);
    const actual = addressKey(clean(option?.innerText || option?.textContent));
    return Boolean(wanted && actual && (actual === wanted || actual.startsWith(wanted + ' ')));
  }

  // Korter closes its suggestion list when this controlled input loses focus.
  // Keep focus until an item from the site's list has been selected.
  function setKorterAutocompleteValue(input, value) {
    const nextValue = String(value);
    input.scrollIntoView({ block: 'center', inline: 'center' });
    input.focus();
    input.select?.();
    // Korter starts its address search only for the browser's native text edit.
    // execCommand keeps the input event in that path, unlike a constructed InputEvent.
    try {
      const inserted = typeof document.execCommand === 'function' && document.execCommand('insertText', false, nextValue);
      if (inserted && clean(input.value) === clean(nextValue)) return;
    } catch (_) {
      // The controlled-input fallback below supports browsers where execCommand is unavailable.
    }
    const proto = input.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
    setter ? setter.call(input, nextValue) : (input.value = nextValue);
    input.dispatchEvent(new InputEvent('input', { bubbles: true, data: nextValue, inputType: 'insertText' }));
  }

  function korterSuggestionClickTarget(option, input) {
    const inputRect = input.getBoundingClientRect();
    let current = option;
    while (current && current !== document.body) {
      const rect = current.getBoundingClientRect();
      const text = clean(current.innerText || current.textContent);
      if (isVisible(current) && text && rect.top >= inputRect.bottom - 8 && rect.top < inputRect.bottom + 300 &&
          Math.abs(rect.left - inputRect.left) < 520 && rect.width >= Math.min(140, inputRect.width * 0.65) &&
          rect.height >= 36 && rect.height <= 110) {
        return current;
      }
      current = current.parentElement;
    }
    return option;
  }

  function hasOpenKorterSuggestionList(input) {
    const inputRect = input.getBoundingClientRect();
    return Array.from(document.querySelectorAll('[data-select-list="true"], [role="listbox"], [role="option"]')).some((el) => {
      if (!isVisible(el) || el.closest('#kv-listing-assistant')) return false;
      const rect = el.getBoundingClientRect();
      const text = clean(el.innerText || el.textContent);
      return text && rect.top >= inputRect.bottom - 8 && rect.top < inputRect.bottom + 300 && Math.abs(rect.left - inputRect.left) < 520;
    });
  }

  async function fillKorterField(names, labels, value, niceLabel, filled, skipped, options = {}) {
    const input = findKorterControl(names, labels);
    if (!input || input.disabled) {
      if (skipped) skipped.push(niceLabel + ': ველი ვერ მოიძებნა');
      return false;
    }
    if (value === undefined || value === null || value === '') {
      setField(input, '');
      if (skipped) skipped.push(niceLabel + ': მონაცემი ცარიელია (ველი გასუფთავდა)');
      return false;
    }
    const variants = options.variants?.length ? options.variants : [String(value)];
    let picked = false;
    for (const variant of variants) {
      if (options.pickSuggestion) setKorterAutocompleteValue(input, String(variant));
      else setField(input, String(variant));
      if (!options.pickSuggestion) {
        picked = true;
        break;
      }
      await wait(500);
      const option = nearestTextOption(String(variant), input) || firstAutocompleteOption(input);
      if (option) {
        picked = await confirmKorterAutocomplete(input, option);
        break;
      }
    }
    if (options.pickSuggestion) {
      await wait(250);
      if (!picked) {
        input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', code: 'ArrowDown', bubbles: true, cancelable: true }));
        input.dispatchEvent(new KeyboardEvent('keyup', { key: 'ArrowDown', code: 'ArrowDown', bubbles: true, cancelable: true }));
        input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true, cancelable: true }));
        input.dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter', code: 'Enter', bubbles: true, cancelable: true }));
        await wait(450);
        picked = !hasOpenKorterSuggestionList(input);
      }
      if (!picked) {
        setField(input, String(value));
        if (skipped) skipped.push(niceLabel + ': autocomplete ვერ დადასტურდა');
        return false;
      }
    }
    filled.push(niceLabel);
    return true;
  }

  async function confirmKorterAutocomplete(input, option) {
    const target = korterSuggestionClickTarget(option, input);
    mouseClick(target);
    await wait(300);
    if (!hasOpenKorterSuggestionList(input) && clean(input.value) && input.getAttribute('data-invalid') === 'false') {
      input.dispatchEvent(new Event('change', { bubbles: true }));
      input.blur?.();
      return true;
    }
    strongClick(target);
    await wait(350);
    if (!hasOpenKorterSuggestionList(input) && clean(input.value) && input.getAttribute('data-invalid') === 'false') {
      input.dispatchEvent(new Event('change', { bubbles: true }));
      input.blur?.();
      return true;
    }
    const trustedClick = await requestKorterAutocompleteClick(target);
    if (trustedClick) {
      await wait(600);
      if (!hasOpenKorterSuggestionList(input) && clean(input.value) && input.getAttribute('data-invalid') === 'false') {
        input.dispatchEvent(new Event('change', { bubbles: true }));
        input.blur?.();
        return true;
      }
    }
    return false;
  }

  function requestKorterAutocompleteClick(target) {
    if (!chrome?.runtime?.sendMessage) return Promise.resolve(false);
    const point = mousePoint(target);
    return new Promise((resolve) => {
      try {
        chrome.runtime.sendMessage({
          type: 'KORTER_AUTOCOMPLETE_CLICK',
          x: Math.round(point.clientX),
          y: Math.round(point.clientY)
        }, (response) => {
          resolve(Boolean(response?.ok) && !chrome.runtime.lastError);
        });
      } catch (_) {
        resolve(false);
      }
    });
  }

  function collectKorterValidationErrors(skipped) {
    const messages = visibleShortTexts()
      // Persistent manual-mode hints are not validation failures.
      .filter((text) => /აირჩიეთ ქუჩა სიიდან|რუკაზე ასეთი სახლი ვერ ვიპოვეთ|მონიშნეთ ადგილი/.test(text));
    for (const message of uniqueMessages(messages)) {
      skipped.push('Korter validation: ' + message);
    }
  }

  function visibleShortTexts() {
    return Array.from(document.querySelectorAll('p, span, div, label, a, button'))
      .filter(isVisible)
      .filter((el) => !el.closest('#kv-listing-assistant'))
      .filter((el) => !Array.from(el.children || []).some((child) => isVisible(child) && clean(child.innerText || child.textContent)))
      .map((el) => clean(el.innerText || el.textContent))
      .filter((text) => text && text.length <= 180);
  }

  function uniqueMessages(messages) {
    const seen = new Set();
    const result = [];
    for (const message of messages) {
      if (seen.has(message)) continue;
      seen.add(message);
      result.push(message);
    }
    return result;
  }

  function setAnyInputByName(name, value) {
    const input = Array.from(document.querySelectorAll('input, textarea, select')).find((el) => el.name === name || el.id === name);
    if (!input || input.disabled) return false;
    const proto = input.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
    setter ? setter.call(input, String(value)) : (input.value = String(value));
    input.dispatchEvent(new InputEvent('input', { bubbles: true, data: String(value), inputType: 'insertText' }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  }

  function korterRadioClickTarget(input) {
    const sibling = input?.nextElementSibling;
    if (sibling && isVisible(sibling) && (sibling.classList.contains('chip-wrapper') || sibling.classList.contains('radio-chip'))) {
      return sibling;
    }
    const linkedLabel = input?.id && document.querySelector('label[for="' + input.id + '"]');
    return (linkedLabel && isVisible(linkedLabel) && linkedLabel) || input?.closest('label, [role="radio"], button') || input?.parentElement || input;
  }

  async function selectKorterRadio(name, value, maxValue, label, filled, skipped, labelVariants = []) {
    if (value === undefined || value === null || value === '') return false;
    const n = Number(value);
    if (!Number.isFinite(n) || n <= 0) return false;
    const targetValue = String(Math.min(maxValue, Math.max(1, Math.round(n))));
    const input = Array.from(document.querySelectorAll('input[type="radio"]')).find((el) => el.name === name && clean(el.value) === targetValue);
    if (!input && selectKorterVisibleOption(labelVariants.length ? labelVariants : [label], targetValue, label, filled)) {
      return true;
    }
    if (!input) {
      if (skipped) skipped.push(label + ': radio ვერ მოიძებნა (' + targetValue + ')');
      return false;
    }
    const target = korterRadioClickTarget(input);
    for (let attempt = 0; attempt < 3 && !input.checked; attempt += 1) {
      mouseClick(target);
      await wait(250);
      if (!input.checked && target !== input) {
        strongClick(input);
        await wait(250);
      }
    }
    if (!input.checked) {
      if (skipped) skipped.push(label + ': არჩევანი ვერ დადასტურდა (' + targetValue + ')');
      return false;
    }
    filled.push(label + ': ' + targetValue + (n > maxValue ? '+' : ''));
    return true;
  }

  function openKorterApartmentSection() {
    const targets = ['ბინის შესახებ', 'ოთახების რაოდენობა', 'საძინებლების რაოდენობა'];
    const button = Array.from(document.querySelectorAll('button, [role="button"], div, span'))
      .filter(isVisible)
      .filter((el) => !el.closest('#kv-listing-assistant'))
      .filter((el) => targets.some((text) => clean(el.innerText || el.textContent).includes(text)))
      .sort((a, b) => area(a) - area(b))[0];
    if (button) mouseClick(button);
  }

  function selectKorterVisibleOption(labels, targetValue, niceLabel, filled) {
    const labelEl = Array.from(document.querySelectorAll('label, p, div, span, h2, h3'))
      .filter(isVisible)
      .filter((el) => !el.closest('#kv-listing-assistant'))
      .filter((el) => labels.some((label) => clean(el.innerText || el.textContent).includes(label)))
      .sort((a, b) => area(a) - area(b))[0];
    const scope = labelEl?.closest('section, form, article, [class*="field"], [class*="group"], [class*="row"]') || document;
    const labelRect = labelEl?.getBoundingClientRect();
    const target = Array.from(scope.querySelectorAll('button, [role="button"], label, div, span'))
      .filter(isVisible)
      .filter((el) => !el.closest('#kv-listing-assistant'))
      .filter((el) => clean(el.innerText || el.textContent || el.getAttribute('aria-label')) === targetValue || clean(el.textContent).startsWith(targetValue + '+'))
      .filter((el) => {
        if (!labelRect) return true;
        const r = el.getBoundingClientRect();
        return r.top >= labelRect.top - 10 && r.top < labelRect.bottom + 160;
      })
      .sort((a, b) => area(a) - area(b))[0];
    if (!target) return false;
    mouseClick(target);
    filled.push(niceLabel + ': ' + targetValue);
    return true;
  }

  function findKorterControl(names, labels) {
    const nameList = Array.isArray(names) ? names : [names];
    const labelList = Array.isArray(labels) ? labels : [labels];
    let input = Array.from(document.querySelectorAll('input, textarea, select'))
      .filter(isVisible)
      .find((el) => nameList.some((name) => el.name === name || el.id === name || clean(el.getAttribute('name')).includes(name)));
    if (input) return input;
    input = Array.from(document.querySelectorAll('input, textarea, select')).filter(isVisible).find((el) => {
      const text = clean([el.placeholder, el.getAttribute('aria-label'), el.name, el.id].join(' '));
      return labelList.some((label) => text.includes(clean(label)));
    });
    if (input) return input;
    for (const label of labelList) {
      const found = controlAfterLabel(label);
      if (found) return found;
    }
    return null;
  }

  function selectByOptionText(select, optionText, niceLabel, filled) {
    if (!select || !optionText) return;
    const option = Array.from(select.options || []).find((opt) => clean(opt.textContent).includes(optionText));
    if (!option) return;
    select.value = option.value;
    select.dispatchEvent(new Event('input', { bubbles: true }));
    select.dispatchEvent(new Event('change', { bubbles: true }));
    filled.push(niceLabel + ': ' + optionText);
  }

  function findVisibleSelect() {
    return Array.from(document.querySelectorAll('select')).filter(isVisible)[0] || null;
  }

  function findVrRegionSelect() {
    const regionOptions = ['თბილისი', 'აჭარა', 'იმერეთი', 'კახეთი', 'შიდა ქართლი', 'ქვემო ქართლი'];
    return Array.from(document.querySelectorAll('select')).filter(isVisible).find((select) => {
      const texts = Array.from(select.options || []).map((opt) => clean(opt.textContent));
      return regionOptions.filter((option) => texts.some((text) => text.includes(option))).length >= 3;
    }) || findVisibleSelect();
  }

  function clickFeatureButtons(listing, filled) {
    const names = Object.keys(listing.features || {}).filter((name) => listing.features[name]);
    const extra = ['ელექტროობა', 'წყალი'];
    for (const label of [...names, ...extra]) {
      const mapped = mapVrFeature(label);
      const target = Array.from(document.querySelectorAll('button')).filter(isVisible)
        .filter((el) => clean(el.innerText || el.textContent).includes(mapped))
        .sort((a, b) => area(a) - area(b))[0];
      if (target) {
        mouseClick(target);
        filled.push('დამატებითი: ' + mapped);
      }
    }
  }

  function photoFailure(error) {
    const reason = String(error?.message || error);
    if (/^HTTP \d{3}$/.test(reason)) return reason;
    if (/abort|timeout|deadline/i.test(reason)) return 'timeout';
    if (/bitmap|canvas|decode|invalid photo|conversion/i.test(reason)) return 'image format';
    if (/message|receiving end|extension context/i.test(reason)) return 'extension connection';
    return 'network';
  }

  // Keep only this tab's unfinished downloads, never replay an upload event.
  let photoRetry = null;
  function clearPhotoRetry() {
    clearTimeout(photoRetry?.timer);
    photoRetry = null;
    const button = document.getElementById('kvla-photo-retry');
    if (button) button.hidden = true;
  }

  function photoSignature(listing) {
    return JSON.stringify([listing.source, listing.sourceListingId, listing.images]);
  }

  async function retryKorterPhotos() {
    if (fillingForm || !photoRetry) return;
    fillingForm = true;
    try {
      const listing = await getDraft();
      if (!isKorterCreate() || !listing || !photoRetry || photoSignature(listing) !== photoRetry.signature ||
          !clean(listing.sourceListingId) || clean(document.getElementById('externalId')?.value) !== clean(listing.sourceListingId) ||
          korterImagePreviewCount()) {
        clearPhotoRetry();
        return status('Korter: განცხადება ან გალერეა შეიცვალა; ფოტოები არ გაგზავნილა', 'warning');
      }
      const filled = [], skipped = [];
      await setImages(listing, filled, skipped, {max:sourceImageLimit(listing, 30)});
      status([...filled, ...skipped].join('\n'), skipped.length ? 'warning' : 'success');
    } catch (error) {
      status('შეცდომა: ' + error.message, 'error');
    } finally { fillingForm = false; }
  }

  function prepareKorterPhotos(listing, max) {
    const sourceUrls = normalizeImageUrls(Array.isArray(listing.images) ? listing.images : [], listing);
    const urls = sourceUrls.slice(0, max);
    const cache = photoRetry?.signature === photoSignature(listing) ? photoRetry.downloads : null;
    clearPhotoRetry();
    const deadline = Date.now() + 45000;
    let completed = 0;
    const progress = { active:true };
    if (urls.length) status('ფოტოების ჩამოტვირთვა: 0/' + urls.length, 'working');
    const pending = mapWithConcurrency(urls, 4, async (url, index) => {
      try {
        if (cache?.[index]?.blob) return cache[index];
        const blob = await window.__SSLA_PHOTO_FILE(listing, url, 3, deadline);
        return { index, blob };
      } catch (error) {
        return { index, reason: photoFailure(error) };
      } finally {
        if (progress.active) status('ფოტოები დამუშავდა: ' + (++completed) + '/' + urls.length, 'working');
      }
    });
    return { urls, sourceUrls, pending, progress };
  }

  async function setImages(listing, filled, skipped, options = {}) {
    if (korterImagePreviewCount()) {
      if (options.photos) options.photos.progress.active = false;
      clearPhotoRetry();
      skipped.push('ფოტოები: ფორმაში უკვე არის ფოტოები; ახალი ატვირთვის წინ გაასუფთავეთ ფორმა');
      skipped.push(...korterPhotoWarnings());
      return;
    }
    const { urls, sourceUrls, pending } = options.photos || prepareKorterPhotos(listing, options.max || sourceImageLimit(listing, 16));
    if (!urls.length) return skipped.push('ფოტოები: არ არის');
    if (sourceUrls.length > urls.length) skipped.push('ფოტოები: ლიმიტით გამოტოვებულია ' + (sourceUrls.length - urls.length));
    try {
      const files = [];
      const downloads = await pending;
      const failed = [];
      for (const item of downloads) {
        if (!item.blob) { failed.push((item.index + 1) + ': ' + item.reason); continue; }
        const ext = item.blob.type === 'image/png' ? 'png' : 'jpg';
        files.push(new File([item.blob], String(item.index + 1).padStart(2, '0') + '.' + ext, { type: item.blob.type || 'image/jpeg' }));
      }
      if (failed.length) {
        // A partial upload blocks another attempt and can change the cover.
        if (isKorterCreate() && clean(listing.sourceListingId) &&
            clean(document.getElementById('externalId')?.value) === clean(listing.sourceListingId) &&
            !korterImagePreviewCount()) {
          photoRetry = {signature:photoSignature(listing), downloads, timer:setTimeout(clearPhotoRetry, 300000)};
          panel().querySelector('#kvla-photo-retry').hidden = false;
        }
        skipped.push('შეცდომა: ფოტოები: ჩამოიტვირთა ' + files.length + '/' + urls.length +
          '; ატვირთვა არ დაწყებულა. სცადეთ ხელახლა (' + failed.join(', ') + ')');
        return;
      }
      const expectedCount = files.length;
      const upload = await sendKorterPhotos(files, listing.sourceListingId);
      skipped.push(...korterPhotoWarnings());
      if (!upload.ok) {
        skipped.push('ფოტოები: Korter-მა დაადასტურა ' + upload.count + '/' + expectedCount + (upload.detail ? ' (' + upload.detail + ')' : ''));
        return;
      }
      filled.push('ფოტოები (' + upload.count + ')');
    } catch (error) {
      skipped.push('ფოტოები: ' + (error.message || error));
    }
  }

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

  function findKorterPhotoTarget() {
    const inputs = Array.from(document.querySelectorAll('input[type="file"]')).filter(input =>
      !input.disabled && (!input.accept || /image|\.jpe?g|\.png|\.webp/i.test(input.accept)));
    const labels = Array.from(document.querySelectorAll('label, button, [role="button"], div, p, span'))
      .filter(el => isVisible(el) && !el.closest('#kv-listing-assistant') &&
        /^(?:დაამატეთ ან ჩააგდეთ სურათი აქ|add or drop (?:an? )?(?:image|photo) here)$/iu.test(clean(el.innerText || el.textContent)));
    // Dispatch from the visible empty photo tile. The site's drop handler is
    // on that tile or an ancestor, not necessarily on the hidden file input.
    const prompts = labels.filter(el => !labels.some(child => child !== el && el.contains(child)));
    if (prompts.length === 1) {
      const drop = prompts[0];
      for (let scope = drop.parentElement; scope && scope !== document.body; scope = scope.parentElement) {
        const matches = inputs.filter(input => scope.contains(input));
        if (matches.length === 1) return { drop, input: matches[0] };
      }
      return { drop, input: null };
    }
    const multiple = inputs.filter(input => input.multiple);
    const input = multiple.length === 1 ? multiple[0] : inputs.length === 1 ? inputs[0] : null;
    return input ? { input } : null;
  }

  function korterImagePreviewCount() {
    return document.querySelectorAll('[data-is-upload-error]').length;
  }

  const coverPattern = /მთავარ ფოტოზე თავად ბინა|main photo (?:should|must)|главном фото/i;

  function visibleKorterWarnings(root) {
    const warnings = new Set();
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const node = walker.currentNode;
      const message = clean(node.nodeValue);
      if (!coverPattern.test(message) && !/ფოტო კოლაჟია|photos? (?:are|look like) collages?|фотографи[ий].{0,30}коллаж/i.test(message)) continue;
      const el = node.parentElement;
      if (el.closest('#kv-listing-assistant,script,style,[hidden],[aria-hidden="true"]') || !isVisible(el)) continue;
      if (el.checkVisibility && !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
      warnings.add(message.slice(0, 300));
    }
    return [...warnings];
  }

  function korterPhotoWarnings() {
    return visibleKorterWarnings(document.body).map(text => 'ფოტოები: შესამოწმებელია, Korter: ' + text);
  }

  function chooseKorterCover() {
    const box = panel();
    const choices = box.querySelector('#kvla-choices');
    if (choices.style.display === 'grid') { choices.style.display = 'none'; return; }
    const cards = Array.from(document.querySelectorAll('[data-is-upload-error]'));
    const urls = cards.map(card => card.querySelector('img')?.src);
    if (cards.length < 2 || cards.some((card, i) => card.dataset.isUploadError !== 'false' || !urls[i]?.startsWith('https://'))) {
      return status('Korter: გალერეა ჯერ არ არის მზად.', 'warning');
    }
    choices.replaceChildren();
    choices.style.display = 'grid';
    for (const [i, url] of urls.entries()) {
      if (!i) continue;
      const button = document.createElement('button');
      button.type = 'button';
      button.title = 'მთავარი ფოტო #' + (i + 1);
      button.style.cssText = 'padding:0;cursor:pointer;border:0;background:transparent';
      const preview = new Image();
      preview.src = url;
      preview.alt = button.title;
      preview.style.cssText = 'display:block;width:100%;height:76px;object-fit:contain';
      button.append(preview);
      button.onclick = window.__SSLA_LOG_UI.command(() => moveKorterCover(cards, urls, i));
      choices.append(button);
    }
  }

  // Move the selected sortable tile only. Never delete, rotate, or re-upload photos.
  async function moveKorterCover(cards, urls, index) {
    const box = panel();
    if (box.dataset.moving || box.classList.contains('kvla-working')) return;
    box.querySelector('#kvla-choices').style.display = 'none';
    const handle = cards[index].querySelector('[aria-roledescription="sortable"]');
    const current = () => Array.from(document.querySelectorAll('[data-is-upload-error]'), card => card.querySelector('img')?.src);
    if (!isKorterCreate() || !handle || !isVisible(handle) || current().join() !== urls.join() ||
        !visibleKorterWarnings(cards[0]).some(text => coverPattern.test(text))) {
      return status('Korter: გალერეა შეიცვალა, გადაამოწმე მთავარი ფოტო.', 'warning');
    }
    box.dataset.moving = '1';
    try {
      cards[0].scrollIntoView({ block: 'start', behavior: 'instant' });
      await wait(120);
      const center = el => {
        const r = el.getBoundingClientRect();
        return { clientX: r.left + r.width / 2, clientY: r.top + Math.min(180, r.height / 2) };
      };
      const start = center(handle), end = center(cards[0]);
      // Sortable uses a mouse sensor on desktop. Its initial move starts the
      // drag; only subsequent moves change the hovered destination.
      const send = (el, type, point) => el.dispatchEvent(new MouseEvent(type, {
        bubbles: true, cancelable: true, view: window, button: 0, buttons: type === 'mouseup' ? 0 : 1, ...point
      }));
      send(handle, 'mousedown', start);
      try {
        await wait(260);
        for (const fraction of [.05, .25, .5, .75, 1]) {
          send(document, 'mousemove', {
            clientX: start.clientX + fraction * (end.clientX - start.clientX),
            clientY: start.clientY + fraction * (end.clientY - start.clientY)
          });
          await wait(65);
        }
        await wait(220);
      } finally { send(document, 'mouseup', end); }
      await wait(1200);
      const after = current();
      if (after[0] !== urls[index] || after.slice().sort().join() !== urls.slice().sort().join()) {
        return status('Korter: მთავარი ფოტო ვერ დადასტურდა. გადაიტანე ინტერიერის ფოტო პირველ ადგილზე.', 'warning');
      }
      const warnings = korterPhotoWarnings();
      status(warnings.length ? warnings.join('\n') : 'Korter: მთავარი ფოტო შეიცვალა. ფოტოები: ' + after.length, warnings.length ? 'warning' : 'success');
    } finally {
      delete box.dataset.moving;
      updateButtonHints();
    }
  }

  function dispatchKorterPhotoDrop(target, dataTransfer) {
    for (const type of ['dragenter', 'dragover', 'drop']) {
      target.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer }));
    }
  }

  function korterGalleryState() {
    const cards = Array.from(document.querySelectorAll('[data-is-upload-error]'));
    const ready = cards.filter(card => card.dataset.isUploadError === 'false').map(card =>
      Array.from(card.querySelectorAll('img')).find(img => /^https:\/\//i.test(img.currentSrc || img.src || '') &&
        img.complete && img.naturalWidth > 0 && !shouldSkipImageUrl(img.currentSrc || img.src || ''))).filter(Boolean);
    const keys = new Set(ready.map(img => imageKey(img.currentSrc || img.src)));
    const errors = cards.filter(card => card.dataset.isUploadError === 'true').length;
    return { keys, count: keys.size, duplicate: keys.size !== ready.length, total: cards.length, errors };
  }

  async function sendKorterPhotos(files, sourceId) {
    let previous = new Set();
    const deadline = Date.now() + 90000;
    // A change event queues files, not confirmations. Never replay a batch:
    // Korter may still be processing it when the first preview is delayed.
    while (previous.size < files.length) {
      const target = findKorterPhotoTarget();
      const gallery = korterGalleryState();
      if (!target && !previous.size) return {ok:false, count:gallery.count, detail:'ფოტოების ატვირთვის ველი ვერ მოიძებნა'};
      if (Date.now() >= deadline) return {ok:false, count:gallery.count, detail:'ატვირთვის დრო ამოიწურა'};
      const id = clean(document.getElementById('externalId')?.value);
      if (!isKorterCreate() || !target || (id && sourceId && id !== clean(sourceId)) ||
          gallery.total !== previous.size || [...previous].some(key => !gallery.keys.has(key))) {
        return { ok:false, count:gallery.count, detail:'ფორმა ან გალერეა შეიცვალა; ატვირთვა შეჩერდა' };
      }
      const picker = target.input && (!target.drop || (target.input.multiple && /image\/(?:jpeg|png)/i.test(target.input.accept)));
      const size = picker && !target.input.multiple ? 1 : 5;
      const batch = files.slice(previous.size, previous.size + size);
      const dt = new DataTransfer();
      for (const file of batch) dt.items.add(file);
      if (picker) {
        target.input.files = dt.files;
        target.input.dispatchEvent(new Event('change', { bubbles: true }));
      } else dispatchKorterPhotoDrop(target.drop, dt);
      const result = await waitForKorterImageUpload(previous, previous.size + batch.length, files.length, deadline, id);
      if (!result.ok) return result;
      previous = result.keys;
    }
    return { ok:true, count:previous.size };
  }

  async function waitForKorterImageUpload(previous, expected, total, deadline, initialId) {
    let lastProgress = Date.now();
    let highWater = previous.size;
    let displayed = -1;
    let stableSince = 0;
    let stableKeys;
    while (true) {
      const gallery = korterGalleryState();
      const { count, keys, errors } = gallery;
      if (!isKorterCreate()) return { ok:false, count, detail:'Korter-ის ფორმა დაიხურა' };
      if (initialId && clean(document.getElementById('externalId')?.value) !== initialId) {
        return {ok:false, count, detail:'განცხადების ID შეიცვალა; ატვირთვა შეჩერდა'};
      }
      if (errors && count + errors >= expected) return { ok: false, count, detail: 'საიტმა უარყო ' + errors + ' ფოტო' };
      if (gallery.total > expected || gallery.duplicate) return { ok: false, count, detail: 'გალერეაში ზედმეტი ან დუბლირებული ფოტოა' };
      if (count > highWater) { highWater = count; lastProgress = Date.now(); }
      if (count !== displayed) {
        status('Korter-ზე დადასტურდა ' + count + '/' + total + ' ფოტო', 'working');
        displayed = count;
      }
      if (count === expected) {
        if ([...previous].some(key => !keys.has(key))) return {ok:false, count, detail:'გალერეა შეიცვალა'};
        if (stableKeys && [...stableKeys].some(key => !keys.has(key))) {
          return {ok:false, count, detail:'გალერეა შეიცვალა'};
        }
        stableKeys = keys;
        if (!stableSince) stableSince = Date.now();
        if (Date.now() - stableSince >= (expected === total ? 1000 : 500)) return { ok:true, keys };
      } else stableSince = 0;
      if (Date.now() >= deadline || Date.now() - lastProgress >= 30000) {
        return { ok:false, count, detail:'გაგზავნილია ' + expected + '; დადასტურება დაგვიანდა, გადაამოწმე გალერეა' };
      }
      await wait(250);
    }
  }

  async function prepareImageFileBlob(blob) {
    if (!blob || !blob.type.includes('webp')) return blob;
    try {
      const bitmap = await createImageBitmap(blob);
      const canvas = document.createElement('canvas');
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      canvas.getContext('2d').drawImage(bitmap, 0, 0);
      bitmap.close?.();
      return await new Promise((resolve, reject) => canvas.toBlob((out) => out ? resolve(out) : reject(new Error('WEBP -> JPG ვერ გადაკეთდა')), 'image/jpeg', 0.92));
    } catch {
      return blob;
    }
  }

  function dispatchFileDrop(input, files) {
    try {
      const dt = new DataTransfer();
      Array.from(files || []).forEach((file) => dt.items.add(file));
      const target = input.closest('section, form, div') || document.body;
      for (const type of ['dragenter', 'dragover', 'drop']) {
        target.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: dt }));
      }
    } catch {}
  }

  function normalizeListing(input) {
    return {
      source: input.source || (isKorter ? 'korter.ge' : vrSourceDomain),
      sourceUrl: input.sourceUrl || location.href,
      sourceListingId: clean(input.sourceListingId),
      propertyType: clean(input.propertyType) || 'ბინა',
      commercialType: clean(input.commercialType),
      dealType: clean(input.dealType) || 'იყიდება',
      title: clean(input.title),
      description: clean(input.description),
      region: clean(input.region),
      location: clean(input.location),
      district: clean(input.district),
      street: clean(input.street),
      houseNumber: clean(input.houseNumber),
      addressText: clean(input.addressText),
      address: input.address && typeof input.address === 'object' ? input.address : {},
      latitude: num(input.latitude),
      longitude: num(input.longitude),
      currency: clean(input.currency),
      priceGel: num(input.priceGel),
      priceUsd: num(input.priceUsd),
      houseAreaM2: num(input.houseAreaM2),
      landAreaM2: num(input.landAreaM2),
      kitchenAreaM2: num(input.kitchenAreaM2),
      rooms: num(input.rooms),
      bedrooms: num(input.bedrooms),
      bathrooms: num(input.bathrooms),
      floor: num(input.floor),
      totalFloors: num(input.totalFloors),
      balconyLoggiaCount: num(input.balconyLoggiaCount),
      builtYear: num(input.builtYear),
      renovationYear: num(input.renovationYear),
      buildingStatus: clean(input.buildingStatus),
      project: clean(input.project),
      renovation: clean(input.renovation),
      contactName: clean(input.contactName),
      contactPhone: clean(input.contactPhone),
      contactEmail: clean(input.contactEmail),
      features: input.features && typeof input.features === 'object' ? input.features : {},
      images: Array.isArray(input.images) ? input.images : [],
      raw: input.raw || {}
    };
  }

  function summary(l) {
    const showMappings = isVrSourceName(l.source);
    const korter = showMappings ? resolveKorterMappedAddress(l) : null;
    const korterStatus = korter?.mapping
      ? (/^observed[_ ]autocomplete/i.test(clean(korter.mapping.status)) ? 'matched / Korter autocomplete' : (korter.mapping.status || 'matched'))
      : 'unmatched';
    return [
      'წყარო: ' + (l.source || '-'),
      'სათაური: ' + (l.title || '-'),
      'ტიპი: ' + (l.propertyType || '-') + (l.commercialType ? ' / ' + l.commercialType : ''),
      'გარიგება: ' + (l.dealType || '-'),
      'ფასი: ' + (l.priceUsd ? l.priceUsd + ' $' : l.priceGel ? l.priceGel + ' ₾' : '-'),
      'ფართი: ' + (l.houseAreaM2 || l.landAreaM2 || '-'),
      'ოთახები/საძინებლები: ' + (l.rooms || '-') + ' / ' + (l.bedrooms || '-'),
      'სართული: ' + (l.floor || '-') + '/' + (l.totalFloors || '-'),
      'სტატუსი: ' + (l.buildingStatus || '-'),
      'მისამართი: ' + (l.address?.raw || l.addressText || [l.location, l.district, l.street, l.houseNumber].filter(Boolean).join(', ') || '-'),
      ...(showMappings ? [
        'SS ქუჩა: ' + (l.address?.ssStreet ? l.address.ssStreet + ' (' + (l.address.ssStreetStatus || '-') + ')' : '- (' + (l.address?.ssStreetStatus || 'missing_source_street') + ')'),
        'MyHome ქუჩა: ' + (l.address?.myhomeStreet ? l.address.myhomeStreet + ' (' + (l.address.myhomeStreetStatus || '-') + ')' : '- (' + (l.address?.myhomeStreetStatus || 'missing_source_street') + ')'),
        'Korter ქუჩა: ' + (korter?.mapping ? korter.mapping.korterAddress + ' (' + korterStatus + ')' : '- (unmatched)')
      ] : []),
      'ფოტოები: ' + (l.images?.length || 0)
    ].join('\n');
  }

  function normalizeImageUrls(urls, listing = null) {
    const seen = new Set();
    const out = [];
    const source = clean(listing?.source || '');
    for (const raw of urls || []) {
      const url = clean(raw);
      if (!url || shouldSkipImageUrl(url)) continue;
      let absolute;
      try { absolute = new URL(url, location.href).href; } catch { continue; }
      if (!/^https?:\/\//i.test(absolute)) continue;
      const vrKey = window.__SSLA_VR_PHOTO_KEY(absolute);
      if (isVrSourceName(source) && !vrKey) continue;
      if ((source === 'ss.ge' || source === 'myhome.ge') && !/static-statements\.tnet\.ge|static\.ss\.ge|uploads|statements/i.test(absolute)) continue;
      const key = vrKey ? 'vr-vhome/property/' + vrKey : imageKey(absolute);
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(absolute);
    }
    return out;
  }

  function sourceImageLimit(listing, fallback = 16) {
    const rawCount = Number(listing?.raw?.photoCount || listing?.raw?.imageCount || 0);
    if (Number.isFinite(rawCount) && rawCount > 0) return Math.min(rawCount, fallback);
    if (isVrSourceName(listing?.source)) return Math.min(30, fallback);
    return fallback;
  }

  function imageKey(url) {
    const value = clean(url).replace(/[?#].*$/, '');
    return value.replace(/(?:[_-]\d{2,5}x\d{2,5}|[_-]w\d{2,5}|[_-]\d{2,5}w|[_-]\d+x)(?=\.)/g, '').replace(/\.(?:jpg|jpeg|png|webp)$/i, '');
  }

  function shouldSkipImageUrl(url) {
    if (/with-logo\/construction-state/i.test(url)) return false;
    return /authuser|avatar|logo|placeholder|no-image|(?:^|\/)icons?(?:\/|[._-])|sprite|google_map|maps\.google|maps\.googleapis|favicon|tile\.openstreetmap|leaflet|marker-icon|marker-shadow|unpkg\.com/i.test(url);
  }

  function extractFeatureFlags(text, includeVrUtilities = false) {
    const source = clean(text);
    const labels = ['კონდიციონერი', 'ავეჯი', 'ლიფტი', 'სათავსო', 'ბუნებრივი აირი', 'ინტერნეტი', 'ცენტ. გათბობა', 'ცენტრალური გათბობა', 'აივანი', 'ტერასა', 'ბაღი', 'ეზო', 'ავტოფარეხი'];
    const features = {};
    for (const label of labels) if (source.includes(label)) features[label === 'ცენტრალური გათბობა' ? 'ცენტ. გათბობა' : label] = true;
    if (includeVrUtilities) {
      for (const label of ['ელექტროობა', 'წყალი', 'დაცვა']) if (source.includes(label)) features[label] = true;
      if (source.includes('ცენტრ. გათბობა')) features['ცენტ. გათბობა'] = true;
    }
    return features;
  }

  function inferPropertyType(text) {
    const value = clean(text);
    if (/ბინა/.test(value)) return 'ბინა';
    if (/კომერც|ოფის|საოფის|სავაჭრ|საწყობ|მაღაზ|კაფე|სასტუმრ/.test(value)) return 'კომერციული ფართი';
    if (/კერძო\s+სახლ|იყიდება\s+სახლ|ქირავდება\s+სახლ|სახლი/.test(value)) return 'კერძო სახლი';
    if (/აგარაკ/.test(value)) return 'აგარაკი';
    if (/მიწ|ნაკვ/.test(value)) return 'მიწის ნაკვეთი';
    if (/გარაჟ|ავტოფარეხ|პარკინგ/.test(value)) return 'გარაჟი';
    return 'ბინა';
  }

  function inferCommercialType(text) {
    const value = clean(text);
    if (/საოფის|ოფის/.test(value)) return 'საოფისე ფართი';
    if (/სავაჭრ|მაღაზ/.test(value)) return 'სავაჭრო ობიექტი';
    if (/კაფე|რესტორ|კვებ/.test(value)) return 'კვების ობიექტი';
    if (/საწყობ|სასაწყ/.test(value)) return 'სასაწყობე ფართი';
    if (/სასტუმრ/.test(value)) return 'სასტუმრო';
    if (/გარაჟ|ავტოფარეხ|პარკინგ/.test(value)) return 'გარაჟი';
    return '';
  }

  function inferDealType(text) {
    const value = clean(text);
    if (/დღიურ/.test(value)) return 'ქირავდება დღიურად';
    if (/ქირ/.test(value)) return 'ქირავდება';
    if (/გირავ/.test(value)) return 'გირავდება';
    return 'იყიდება';
  }

  function mapVrDeal(value) {
    const text = clean(value);
    if (text.includes('ქირ')) return 'ქირავდება';
    if (text.includes('გირ')) return 'გირავდება';
    return 'იყიდება';
  }

  function mapVrPropertyType(listing) {
    const text = clean(listing.propertyType + ' ' + listing.commercialType + ' ' + listing.title);
    if (/კომერც|ოფის|სავაჭრ|საწყობ/.test(text)) return 'კომერციული';
    if (/სახლ|კერძო/.test(text)) return 'კერძო სახლი';
    if (/აგარაკ/.test(text)) return 'აგარაკი';
    if (/მიწ|ნაკვ/.test(text)) return 'მიწა';
    if (/სასტუმრ/.test(text)) return 'სასტუმრო';
    if (/გარაჟ|ავტოფარეხ/.test(text)) return 'ავტოფარეხი';
    return 'ბინა';
  }

  function mapKorterDeal(value) {
    const text = clean(value);
    if (text.includes('დღიურ')) return 'დღიური ქირა';
    if (text.includes('ქირ')) return 'გრძელვადიანი ქირა';
    return 'გაყიდვა';
  }

  function mapKorterPropertyType(listing) {
    const text = clean(listing.propertyType + ' ' + listing.commercialType + ' ' + listing.title);
    if (/კომერც|ოფის|სავაჭრ|საწყობ|მაღაზ|კაფე/.test(text)) return 'კომერციული უძრავი ქონება';
    if (/სახლ|კერძო/.test(text)) return 'სახლი';
    if (/მიწ|ნაკვ/.test(text)) return 'ნაკვეთი';
    if (/გარაჟ|ავტოფარეხ|პარკინგ/.test(text)) return 'გარაჟები და პარკინგის ადგილები';
    return 'ბინა';
  }

  function mapKorterHouseType(listing) {
    const text = clean([listing.propertyType, listing.title, listing.description].join(' '));
    if (/აგარაკ/.test(text)) return 'აგარაკი';
    if (/კოტეჯ/.test(text)) return 'კოტეჯი';
    if (/დუპლექს/.test(text)) return 'დუპლექსი';
    return 'კერძო სახლი';
  }

  function mapKorterCommercialType(value) {
    const text = inferCommercialType(value) || clean(value);
    if (/საოფის/.test(text)) return 'ოფისი';
    if (/საწყობ|სასაწყ/.test(text)) return 'საფონდო';
    if (/სავაჭრ|მაღაზ/.test(text)) return 'Მაღაზია';
    if (/კაფე|კვებ/.test(text)) return 'კაფე';
    if (/სასტუმრ/.test(text)) return 'Სასტუმრო';
    return 'კომერციული ფართი';
  }

  function mapVrFeature(label) {
    const text = clean(label);
    if (text === 'ცენტ. გათბობა') return 'ცენტრ. გათბობა';
    if (text === 'გარაჟი') return 'ავტოფარეხი';
    if (text === 'ბაღი') return 'ბაღი/ეზო';
    return text;
  }

  function inferRegion(listing) {
    const text = clean([listing.location, listing.street, listing.title, listing.description].join(' '));
    if (/თბილის/.test(text)) return 'თბილისი';
    if (/ბათუმ|აჭარ/.test(text)) return 'აჭარა';
    if (/ქუთაის|იმერ/.test(text)) return 'იმერეთი';
    if (/რუსთავ|ქვემო/.test(text)) return 'ქვემო ქართლი';
    return 'თბილისი';
  }

  function inferStreet(text) {
    const match = clean(text).match(/(?:ქუჩა|ქ\.|გამზირი|გამზ\.)\s*([ა-ჰA-Za-z0-9 .-]{3,60})/u);
    return match ? clean(match[0]) : '';
  }

  function streetOnly(value) {
    return normalizeStreetName(clean(value).replace(/\s+\d+[\wა-ჰ-]*$/u, '').replace(/[,.]+$/g, ''));
  }

  function houseNumberFromStreet(value) {
    return clean(value).match(/\s+(\d+[\wა-ჰ-]*)$/u)?.[1] || '';
  }

  function normalizeStreetName(value) {
    let street = clean(value);
    if (!street) return '';
    const number = houseNumberFromStreet(street) || firstMatch(street, /\b(\d+[\wა-ჰ-]*)$/u);
    const resolved = resolveStreetAlias(street);
    if (resolved?.canonicalName && canUseStreetAlias(street, resolved.canonicalName)) street = resolved.canonicalName;
    else {
      const georgianFallback = englishStreetToGeorgianVariants(street)[0];
      if (georgianFallback) street = georgianFallback;
    }
    street = street
      .replace(/^(?:ოთარ|შოთა|ილია|აკაკი|გიორგი|დავით|ნიკო|პეტრე|სანდრო|ზურაბ|მიხეილ|ალექსანდრე|რამაზ|ვახტანგ|კახაბერ|სარგის|ლეო|ირაკლი|იაკობ|რევაზ)\s+(.+)$/u, '$1')
      .replace(/\s+ქუჩა$/u, ' ქ.')
      .replace(/\s+ქ$/u, ' ქ.')
      .replace(/\s+/g, ' ')
      .trim();
    if (number && !houseNumberFromStreet(street)) street = clean(street + ' ' + number);
    return street;
  }

  function streetAutocompleteVariants(value) {
    const raw = normalizeStreetName(value);
    const noNumber = streetOnly(raw);
    const matched = resolveStreetAlias(raw) || resolveStreetAlias(noNumber);
    const noPrefix = dropStreetFirstName(matched?.canonicalName || noNumber);
    const variants = [
      matched?.canonicalName,
      noNumber,
      ...englishStreetToGeorgianVariants(value),
      ...englishStreetToGeorgianVariants(noNumber),
      noPrefix,
      noPrefix.replace(/\s+(?:ქ\.?|ქუჩა)$/u, ''),
      noNumber.replace(/\s+ქ\.?$/u, ' ქუჩა'),
      noNumber.replace(/\s+ქუჩა$/u, ' ქ.')
    ].map(clean).filter(Boolean);
    for (const alias of matched?.aliases || []) variants.push(clean(alias.value));
    return Array.from(new Set(variants));
  }

  function rawStreetOnly(value) {
    return clean(value)
      .replace(/\s+\d+[\wა-ჰ-]*$/u, '')
      .replace(/[,.]+$/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function korterStreetSource(listing) {
    return rawStreetOnly(listing?.address?.sourceStreet || listing?.street || listing?.address?.raw || '');
  }

  function korterAddressDb() {
    return window.__SSLA_KORTER_ADDRESS_DB || {};
  }

  function korterAddressLookupKey(value) {
    return clean(value).toLowerCase()
      .replace(/[.,]/g, ' ')
      .replace(/(?:^|\s)(?:street|st|avenue|ave|road|rd|lane|square|ქ|ქუჩა|გამზ|გამზირი|გზატკეცილი)(?=\s|$)/giu, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function resolveKorterMappedAddress(listing) {
    const source = korterStreetSource(listing);
    const db = korterAddressDb();
    const directCanonical = clean(db.bySource?.[korterAddressLookupKey(source)]);
    if (directCanonical && db.byCanonical?.[directCanonical]) {
      return { source, canonical: directCanonical, mapping: db.byCanonical[directCanonical] };
    }
    const alias = resolveStreetAlias(source);
    const canonical = resolveCanonicalAddressStreet(source, listing?.location, listing?.district);
    const candidates = uniqueMessages([
      clean(alias?.canonicalName),
      clean(canonical?.ssStreet),
      clean(source)
    ]);
    const byCanonical = db.byCanonical || {};
    for (const candidate of candidates) {
      if (byCanonical[candidate]) return { source, canonical: candidate, mapping: byCanonical[candidate] };
      const candidateKey = addressKey(candidate);
      const matchedKey = Object.keys(byCanonical).find((key) => addressKey(key) === candidateKey);
      if (matchedKey) return { source, canonical: matchedKey, mapping: byCanonical[matchedKey] };
    }
    return { source, canonical: clean(canonical?.ssStreet || alias?.canonicalName), mapping: null };
  }

  function korterStreetAutocompleteVariants(listing) {
    const source = korterStreetSource(listing);
    const matched = resolveStreetAlias(source);
    const osmGeorgianAliases = (matched?.aliases || [])
      .filter((alias) => alias?.language === 'ka' && alias?.source !== 'ss')
      .map((alias) => rawStreetOnly(alias.value));
    const variants = [
      source,
      ...englishStreetToGeorgianVariants(source).map(rawStreetOnly),
      ...osmGeorgianAliases,
      source.replace(/\s+ქ\.?$/u, ' ქუჩა'),
      source.replace(/\s+ქუჩა$/u, ' ქ.'),
      source.replace(/\s+გამზ\.?$/u, ' გამზირი'),
      source.replace(/\s+გამზირი$/u, ' გამზ.')
    ].map(clean).filter(Boolean);
    return Array.from(new Set(variants));
  }

  function canUseStreetAlias(source, canonical) { return !isLaneStreet(source) || isLaneStreet(canonical); }
  function isLaneStreet(value) { return /შესახვევ|ჩიხ|lane/i.test(clean(value)); }

  function addressDb() {
    return window.__SSLA_ADDRESS_DB || {};
  }

  function korterStreetType(value) {
    const text = clean(value).toLowerCase();
    if (/(?:^|\s)(?:მოედანი|მოედ\.?|square|sq\.?|площадь)(?=\s|$)/iu.test(text)) return 'square';
    if (/(?:^|\s)(?:ჩიხი|ჩიხ\.?|შესახვევი|შეს\.?)(?:\s|$)|\b(?:lane|turn)\b/u.test(text)) return 'lane';
    if (/(?:^|\s)(?:გასასვლელი|გას\.?)(?:\s|$)|\b(?:passage|alley)\b/u.test(text)) return 'passage';
    if (/(?:^|\s)(?:გამზირი|გამზ\.?)(?:\s|$)|\b(?:avenue|ave\.?)\b/u.test(text)) return 'avenue';
    if (/(?:^|\s)(?:ქ\.?|ქუჩა)(?:\s|$)|\b(?:street|st\.?)\b/u.test(text)) return 'street';
    return '';
  }

  function resolveStreetAlias(value) {
    const needles = streetAliasNeedles(value);
    const db = addressDb();
    const sourceType = korterStreetType(value);
    const sourcePerson = streetPersonTokens(value);
    const records = [...(Array.isArray(db.knownAliases) ? db.knownAliases : []), ...(Array.isArray(db.canonicalNames) ? db.canonicalNames : [])];
    const matches = records.filter((item) => {
      const nameMatches = needles.includes(addressKey(item.canonicalName))
        || (item.aliases || []).some((alias) => streetAliasNeedles(alias.value).some((key) => needles.includes(key)));
      const conflictingPerson = (item.aliases || []).some((alias) => streetPersonConflicts(sourcePerson, streetPersonTokens(alias.value)));
      return nameMatches && !conflictingPerson && (!sourceType || korterStreetType(item.canonicalName) === sourceType);
    });
    const unique = [...new Map(matches.map(item => [clean(item.canonicalName), item])).values()];
    return unique.length === 1 ? unique[0] : null;
  }

  function addressKey(value) {
    return clean(value).toLowerCase()
      .replace(/[.,]/g, ' ')
      .replace(/\b(?:street|st|avenue|ave|road|rd|lane|square)\b/gi, ' ')
      .replace(/\b(?:ქ|ქუჩა|გამზ|გამზირი|გზატკეცილი)\b/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function streetPersonTokens(value) {
    const words = clean(value).toLowerCase().replace(/\d+[\p{L}-]*/gu, '').replace(/[.,]/g, ' ')
      .replace(/(?:^|\s)(?:ქ|ქუჩა|გამზ|გამზირი|ჩიხ|ჩიხი|შეს|შესახვევი|გას|გასასვლელი|street|st|avenue|ave|lane|passage|alley)(?=\s|$)/giu, ' ')
      .replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
    return words.length >= 2 && words[0].length > 1 ? words : null;
  }

  function streetPersonConflicts(source, candidate) {
    return !!source && !!candidate && source[0] !== candidate[0] && source.slice(1).join(' ') === candidate.slice(1).join(' ');
  }

  function streetAliasNeedles(value) {
    const raw = clean(value);
    const noNumber = raw.replace(/\s+\d+[\wა-ჰ-]*$/u, '');
    return Array.from(new Set([
      addressKey(raw),
      addressKey(noNumber),
      ...englishStreetToGeorgianVariants(raw).map(addressKey),
      ...englishStreetToGeorgianVariants(noNumber).map(addressKey)
    ].filter(Boolean)));
  }

  function dropEnglishStreetFirstName(value) {
    return clean(value).replace(/^([A-Za-z.'-]+)\s+([A-Za-z.'-]+\s+(?:Street|St\.?|Avenue|Ave\.?|Road|Rd\.?|Lane|Square)\b.*)$/i, '$2');
  }

  function englishStreetToGeorgianVariants(value) {
    const raw = clean(value);
    if (!/[A-Za-z]/.test(raw)) return [];
    const noNumber = raw.replace(/\s+\d+[\wა-ჰ-]*$/u, '');
    const bases = [dropEnglishStreetSuffix(noNumber)];
    const out = [];
    for (const base of bases) {
      const words = clean(base).split(/\s+/).filter(Boolean);
      const candidates = [base].filter(Boolean);
      for (const candidate of candidates) {
        const geo = georgianStreetPossessive(transliterateEnglishToGeorgian(candidate));
        if (!geo || /[A-Za-z]/.test(geo)) continue;
        out.push(geo, geo + ' ქ.', geo + ' ქუჩა');
      }
    }
    return Array.from(new Set(out.map(clean).filter(Boolean)));
  }

  function dropEnglishStreetSuffix(value) {
    return clean(value).replace(/\b(?:Street|St\.?|Avenue|Ave\.?|Road|Rd\.?|Lane|Square)\b\.?/ig, '').replace(/\s+/g, ' ').trim();
  }

  function transliterateEnglishToGeorgian(value) {
    let text = clean(value).toLowerCase().replace(/[^a-z\s'-]/g, ' ');
    const wordOverrides = {
      chavchavadze: 'ჭავჭავაძე', kvachadze: 'კვაჭაძე', chikovani: 'ჩიქოვანი',
      gorgasali: 'გორგასალი', abuladze: 'აბულაძე', oniashvili: 'ონიაშვილი',
      tabukashvili: 'თაბუკაშვილი', gogebashvili: 'გოგებაშვილი', baye: 'ბაი',
      bochorma: 'ბოჭორმის', kobuleti: 'ქობულეთის', marabda: 'მარაბდის',
      mitskevich: 'მიცკევიჩის', politkovskaya: 'პოლიტკოვსკაიას', takaishvili: 'თაყაიშვილის',
      kvachadze: 'კვაჭაძის', kavtaradze: 'ქავთარაძის', ghambashidze: 'ღამბაშიძის'
    };
    text = text.split(/\s+/).map((word) => wordOverrides[word] || word).join(' ');
    const pairs = [
      ['tch', 'ჭ'], ['ch', 'ჩ'], ['sh', 'შ'], ['zh', 'ჟ'], ['gh', 'ღ'], ['kh', 'ხ'],
      ['ts', 'ც'], ['dz', 'ძ'], ['ia', 'ია']
    ];
    for (const [latin, geo] of pairs) text = text.replace(new RegExp(latin, 'g'), geo);
    const letters = { a: 'ა', b: 'ბ', c: 'კ', d: 'დ', e: 'ე', f: 'ფ', g: 'გ', h: 'ჰ', i: 'ი', j: 'ჯ', k: 'კ', l: 'ლ', m: 'მ', n: 'ნ', o: 'ო', p: 'პ', q: 'ქ', r: 'რ', s: 'ს', t: 'ტ', u: 'უ', v: 'ვ', w: 'ვ', x: 'ქს', y: 'ი', z: 'ზ' };
    return text.replace(/[a-z]/g, (ch) => letters[ch] || ch).replace(/\s+/g, ' ').trim();
  }
  function georgianStreetPossessive(value) {
    const base = clean(value);
    if (!base || /ს$/u.test(base)) return base;
    if (/ძე$/u.test(base)) return base.replace(/ძე$/u, 'ძის');
    if (/შვილი$/u.test(base)) return base + 'ს';
    if (/ე$/u.test(base)) return base.replace(/ე$/u, 'ის');
    return base + 'ს';
  }
  function dropStreetFirstName(value) {
    return clean(value).replace(/^(?:ოთარ|შოთა|ილია|აკაკი|გიორგი|დავით|ნიკო|პეტრე|სანდრო|ზურაბ|მიხეილ|ალექსანდრე|რამაზ|ვახტანგ|კახაბერ|სარგის|ლეო|ირაკლი|იაკობ|რევაზ)\s+(.+)$/u, '$1');
  }

  function phone(value) {
    return clean(value).replace(/[^\d+]/g, '');
  }

  function meta(name) {
    return document.querySelector('meta[name="' + name + '"], meta[property="' + name + '"], meta[property="og:' + name + '"]')?.content || '';
  }

  function longestText(selectors) {
    return selectors.flatMap((selector) => Array.from(document.querySelectorAll(selector))).map((el) => clean(el.innerText || el.textContent)).sort((a, b) => b.length - a.length)[0] || '';
  }

  function firstMatch(text, regex) {
    return clean(String(text || '').match(regex)?.[1] || '');
  }

  function numberFrom(text) {
    const n = Number(clean(text).replace(/[^\d.,]/g, '').replace(/,/g, ''));
    return Number.isFinite(n) && n > 0 ? n : null;
  }

  function num(value) {
    return value === undefined || value === null || value === '' ? null : Number(value);
  }

  function setField(el, value) {
    el.scrollIntoView({ block: 'center', inline: 'center' });
    el.focus();
    const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
    setter ? setter.call(el, value) : (el.value = value);
    el.dispatchEvent(new InputEvent('input', { bubbles: true, data: String(value), inputType: 'insertText' }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    el.blur?.();
  }

  function mouseClick(el) {
    el.scrollIntoView({ block: 'center', inline: 'center' });
    const point = mousePoint(el);
    dispatchPointerMouse(el, 'pointerover');
    dispatchMouse(el, 'mouseover', point, 0);
    dispatchPointerMouse(el, 'pointermove');
    dispatchMouse(el, 'mousemove', point, 0);
    dispatchPointerMouse(el, 'pointerdown');
    dispatchMouse(el, 'mousedown', point, 1);
    dispatchPointerMouse(el, 'pointerup');
    dispatchMouse(el, 'mouseup', point, 0);
    dispatchMouse(el, 'click', point, 0);
  }

  function strongClick(el) {
    mouseClick(el);
    el.focus?.();
    el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true, cancelable: true }));
    el.dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter', code: 'Enter', bubbles: true, cancelable: true }));
  }

  function mousePoint(el) {
    const rect = el.getBoundingClientRect();
    return { clientX: rect.left + rect.width / 2, clientY: rect.top + rect.height / 2 };
  }

  function dispatchMouse(el, type, point, buttons) {
    el.dispatchEvent(new MouseEvent(type, {
      bubbles: true,
      cancelable: true,
      view: window,
      clientX: point.clientX,
      clientY: point.clientY,
      screenX: window.screenX + point.clientX,
      screenY: window.screenY + point.clientY,
      button: 0,
      buttons,
      detail: type === 'click' ? 1 : 0
    }));
  }

  function dispatchPointerMouse(el, type) {
    if (!window.PointerEvent) return;
    const r = el.getBoundingClientRect();
    el.dispatchEvent(new PointerEvent(type, {
      bubbles: true,
      cancelable: true,
      view: window,
      pointerId: 1,
      pointerType: 'mouse',
      clientX: r.left + r.width / 2,
      clientY: r.top + r.height / 2
    }));
  }

  function isVisible(el) {
    if (!el) return false;
    const r = el.getBoundingClientRect();
    const style = getComputedStyle(el);
    return r.width > 0 && r.height > 0 && style.display !== 'none' && style.visibility !== 'hidden' && style.opacity !== '0';
  }

  function area(el) {
    const r = el.getBoundingClientRect();
    return r.width * r.height;
  }

  function cssEscape(value) {
    return globalThis.CSS?.escape ? CSS.escape(value) : String(value).replace(/["\\#.;:[\],>+~*'=]/g, '\\$&');
  }

  panel();
  window.addEventListener('popstate', () => setTimeout(updateButtonHints, 300));
  setInterval(updateButtonHints, 1500);
})();

(() => {
  if (!location.hostname.includes('statements.myhome.ge') && !location.hostname.includes('www.myhome.ge')) return;
  if (window.__myhomeListingAssistantV0520) return;
  window.__myhomeListingAssistantV0520 = true;
  document.getElementById('myhome-listing-assistant')?.remove();

  const { saveDraft, getDraft } = window.__SSLA_DRAFT;
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const clean = (value) => String(value ?? '').replace(/\s+/g, ' ').trim();

  function panel() {
    let box = document.getElementById('myhome-listing-assistant');
    if (box) return box;
    box = document.createElement('div');
    box.id = 'myhome-listing-assistant';
    box.style.cssText = ['position:fixed','z-index:2147483647','right:18px','bottom:18px','width:330px','background:#0f172a','color:white','border-radius:8px','box-shadow:0 12px 34px rgba(0,0,0,.32)','font:13px Arial,sans-serif','padding:12px','box-sizing:border-box'].join(';');
    box.innerHTML = '' +
      '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px">' +
      '<strong>Vhome-Assistant</strong><div style="display:flex;align-items:center;gap:7px"><span id="mhla-state" class="mhla-state-icon" title="Status"></span><button id="mhla-min" style="border:0;background:#334155;color:white;border-radius:5px;padding:3px 7px;cursor:pointer">_</button></div></div>' +
      '<div id="mhla-body">' +
      '<button id="mhla-extract" class="mhla-btn primary">MyHome განცხადების აღება</button>' +
      '<button id="mhla-fill" class="mhla-btn primary">MyHome ფორმის შევსება</button>' +
      '<button id="mhla-preview" class="mhla-btn">Draft Preview</button>' +
      '<pre id="mhla-status">მზადაა</pre>' +
      '</div>';
    const style = document.createElement('style');
    style.textContent = '.mhla-btn{width:100%;border:0;border-radius:6px;background:#334155;color:white;padding:8px 10px;font-weight:700;cursor:pointer;margin-top:7px}.mhla-btn.primary{background:#16a34a}.mhla-state-icon{display:inline-flex;align-items:center;justify-content:center;width:18px;height:18px;box-sizing:border-box;border-radius:50%;font:700 14px/1 Arial,sans-serif;color:transparent}.mhla-state-success{color:#22c55e}.mhla-state-warning{color:#f59e0b}.mhla-state-error{color:#ef4444}.mhla-state-working{border:2px solid #475569;border-top-color:#fbbf24;animation:mhla-rot .8s linear infinite}#mhla-status{white-space:pre-wrap;margin:9px 0 0;line-height:1.35;color:#d1d5db;background:#020617;border:1px solid #334155;border-radius:6px;padding:8px;max-height:230px;overflow:auto;font:12px Consolas,monospace}.mhla-working #mhla-status,.mhla-warning #mhla-status{border-color:#f59e0b}.mhla-success #mhla-status{border-color:#22c55e}.mhla-error #mhla-status{border-color:#ef4444}.mhla-log-line{display:block;min-height:1.35em}.mhla-log-success{color:#86efac}.mhla-log-warning{color:#fdba74}.mhla-log-error{color:#fca5a5}.mhla-log-neutral{color:#d1d5db}.mhla-spin{display:inline-block;width:10px;height:10px;border:2px solid #94a3b8;border-top-color:#fbbf24;border-radius:50%;animation:mhla-rot .8s linear infinite;margin-right:6px}@keyframes mhla-rot{to{transform:rotate(360deg)}}';
    box.appendChild(style);
    document.documentElement.appendChild(box);
    window.__SSLA_LOG_UI.installPanelBehavior(box, { bodySelector: '#mhla-body', minimizeSelector: '#mhla-min' });
    box.querySelector('#mhla-extract').addEventListener('click', window.__SSLA_LOG_UI.command(extractMyHomeAndSave));
    box.querySelector('#mhla-fill').addEventListener('click', window.__SSLA_LOG_UI.command(fillMyHomeFromDraft));
    box.querySelector('#mhla-preview').addEventListener('click', window.__SSLA_LOG_UI.command(previewDraft));
    updateMyHomeButtonHints();
    return box;
  }

  function isMyHomeCreatePage() { return location.hostname.includes('statements.myhome.ge') && location.pathname.includes('/statement/create'); }
  function myHomeListingId() { return firstMatch(location.pathname, /\/udzravi-qoneba\/(?:[^/]+-)?(\d{6,})\/?$/u); }
  function isMyHomeListingPage() { return location.hostname === 'www.myhome.ge' && Boolean(myHomeListingId()); }
  function updateMyHomeButtonHints() {
    const box = document.getElementById('myhome-listing-assistant');
    if (!box) return;
    box.querySelector('#mhla-extract').style.display = isMyHomeListingPage() ? 'block' : 'none';
    box.querySelector('#mhla-fill').style.display = isMyHomeCreatePage() ? 'block' : 'none';
  }
  function status(message, state) {
    const box = panel();
    const text = typeof message === 'string' ? message : JSON.stringify(message, null, 2);
    const ui = window.__SSLA_LOG_UI;
    const mode = state || ui.statusMode(text, /ვავსებ|იტვირთ|ველოდები/);
    box.classList.remove('mhla-working', 'mhla-success', 'mhla-warning', 'mhla-error');
    if (mode) box.classList.add('mhla-' + mode);
    setStateIcon(box, mode, 'mhla');
    box.querySelector('#mhla-status').innerHTML = (mode === 'working' ? '<span class="mhla-spin"></span>' : '') + ui.render(text, 'mhla');
  }
  function setStateIcon(box, mode, prefix) { const icon = box.querySelector('#' + prefix + '-state'); if (!icon) return; icon.className = prefix + '-state-icon' + (mode ? ' ' + prefix + '-state-' + mode : ''); icon.textContent = mode === 'success' ? '✓' : mode === 'warning' ? '!' : mode === 'error' ? '✕' : ''; icon.title = mode === 'success' ? 'წარმატებით დასრულდა' : mode === 'warning' ? 'გამოტოვებულია / შესამოწმებელია' : mode === 'error' ? 'შეცდომა' : mode === 'working' ? 'მუშავდება' : 'Status'; }
  function statusMode(text, workingPattern) { return window.__SSLA_LOG_UI.statusMode(text, workingPattern); }
  function escapeHtml(value) { return String(value).replace(/[&<>]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[ch])); }

  async function previewDraft() {
    const draft = await getDraft();
    status(draft ? summary(draft) + '\n\n' + JSON.stringify(draft, null, 2).slice(0, 2600) : 'Draft არ არის შენახული. ჯერ SS/MyHome listing-ზე დააჭირე “განცხადების აღება”.');
  }
  function summary(listing) {
    const street = listing.raw?.addressRaw || [listing.street, listing.houseNumber].filter(Boolean).join(' ');
    const includesCity = street.split(',').some(part => clean(part) === clean(listing.location));
    const address = [!includesCity && listing.location, street].filter(Boolean).join(', ');
    return ['წყარო: ' + (listing.source || '-'), 'ID: ' + (listing.sourceListingId || '-'), 'სათაური: ' + (listing.title || '-'), 'ფასი: ' + (listing.priceUsd || '-') + ' USD / ' + (listing.priceGel || '-') + ' GEL', 'ფართი: ' + (listing.houseAreaM2 || '-') + ' მ2', 'ოთახები: ' + (listing.rooms || '-') + ', საძინებელი: ' + (listing.bedrooms || '-'), 'სტატუსი: ' + (listing.buildingStatus || '-'), 'მისამართი: ' + address, 'ფოტოები: ' + (listing.images?.length || 0)].join('\n');
  }

  async function extractMyHomeAndSave() {
    try {
      if (!isMyHomeListingPage()) throw new Error('ჯერ გახსენი MyHome-ის განცხადების გვერდი.');
      const listing = extractMyHomeListingFromPage();
      const validationError = validateMyHomeListing(listing);
      if (validationError) throw new Error(validationError);
      await saveDraft(listing);
      const missing = [];
      if (!(listing.priceUsd > 0)) missing.push('ფასი (USD)');
      if (listing.propertyType === 'ბინა' && !(listing.houseAreaM2 > 0)) missing.push('ფართი');
      if (listing.propertyType === 'ბინა' && !(listing.rooms > 0)) missing.push('ოთახები');
      status(summary(listing) + '\n\nDraft შენახულია.' +
        (missing.length ? '\nწყაროში ვერ დადასტურდა: ' + missing.join(', ') : ''), missing.length ? 'warning' : 'success');
    } catch (error) { status('შეცდომა: ' + (error.message || error)); }
  }

  function extractMyHomeListingFromPage() {
    const rawText = document.body.innerText || '';
    const text = clean(rawText);
    const listingId = myHomeListingId();
    const primary = parseMyHomePrimaryFacts(rawText, listingId);
    const title = clean(document.querySelector('h1')?.innerText || document.title).replace(/\s+-\s+myhome.*$/i, '');
    const priceText = primary.priceText;
    const priceNum = numberFrom(priceText);
    const priceUsd = priceText.includes('$') ? priceNum : myHomePublishedUsd(listingId);
    const detailsText = listingDetailsText(text);
    const desc = extractMyHomeDescription(detailsText) || clean(document.querySelector('[data-testid*="description"]')?.innerText || '');
    const area = primary.area;
    const rooms = primary.rooms;
    const bedrooms = primary.bedrooms;
    const bathrooms = extractDetailCount(detailsText, 'სვ.წერტილები') || extractDetailCount(detailsText, 'სველი წერტილი');
    const balconyLoggiaCount = parseMyHomeBalconyCount(rawText);
    const landArea = extractDetailArea(detailsText, 'ეზოს ფართი') || extractDetailArea(detailsText, 'მიწის ფართი');
    const phone = firstMatch(text, /(5\d{8})/);
    const addressSeed = sanitizeMyHomeAddressSeed(primary.address || extractMyHomeHeaderAddressSeed());
    // Never infer an address from the full page: related listings and navigation
    // can contain an unrelated district and corrupt the source address.
    const address = inferMyHomeAddress(addressSeed);
    if (!address.location) address.location = inferMyHomeCity(title + ' ' + addressSeed);
    if (!address.street && addressSeed && isMyHomeStreetAddress(addressSeed)) {
      const fallbackStreet = sanitizeMyHomeAddressSeed(addressSeed)
        .replace(/^(?:თბილისი|ბათუმი|ქუთაისი|რუსთავი)\s*,?\s*/u, '')
        .replace(/\s+ფართი\b.*$/u, '');
      if (fallbackStreet && !/^(?:თბილისი|ბათუმი|ქუთაისი|რუსთავი)$/u.test(fallbackStreet)) {
        address.street = streetOnly(fallbackStreet);
        address.houseNumber = address.houseNumber || houseNumberFromStreet(fallbackStreet);
        address.raw = fallbackStreet;
      }
    }
    if (!address.street && addressSeed) {
      // MyHome's compact listing header often omits the street-type suffix
      // (for example, "კარტოზიას 10"). It is still an explicit address field,
      // unlike the description or related-listings text.
      const compactAddress = parseMyHomeCompactAddress(addressSeed);
      if (compactAddress) {
        address.street = compactAddress.street;
        address.houseNumber = address.houseNumber || compactAddress.houseNumber;
        address.raw = compactAddress.raw;
      }
    }
    const imgs = collectMyHomeImageUrls();
    const floors = primary.floors;
    return normalizeListing({ source: 'myhome.ge', sourceUrl: location.href, sourceListingId: listingId, propertyType: inferPropertyType(title), commercialType: inferCommercialType(title + ' ' + detailsText), dealType: inferDealType(title), title, description: desc, location: address.location, street: address.street, houseNumber: address.houseNumber, priceUsd, priceGel: priceText.includes('₾') ? priceNum : null, houseAreaM2: area, landAreaM2: landArea, rooms, bedrooms, bathrooms, balconyLoggiaCount, floor: floors.floor, totalFloors: floors.totalFloors, buildingStatus: extractKnownValue(detailsText, ['ახალი აშენებული', 'ძველი აშენებული', 'მშენებარე']), project: extractProject(detailsText), renovation: extractKnownValue(detailsText, ['ახალი გარემონტებული', 'ძველი გარემონტებული', 'თეთრი კარკასი', 'შავი კარკასი', 'მწვანე კარკასი', 'სარემონტო']), contactPhone: phone, features: extractMyHomeFeatures(detailsText + ' ' + desc), images: imgs, raw: { extractedAt: new Date().toISOString(), addressRaw: address.raw } });
  }

  function myHomePublishedUsd(id) {
    // The listing SEO title publishes the USD total even when the UI shows GEL.
    const titles = [document.title, metaContent('title')];
    const prices = new Set();
    for (const title of titles) {
      const match = clean(title).match(/,\s*(\d[\d ,]*)\s*\$,\s*(?:[\d.,]+\s*(?:მ[²2]|m[²2]),\s*)?(\d{6,})\s*\|\s*myhome(?:\.ge)?$/iu);
      if (match?.[2] === id) {
        const amount = numberFrom(match[1]);
        if (amount) prices.add(amount);
      }
    }
    return prices.size === 1 ? [...prices][0] : null;
  }

  function parseMyHomeBalconyCount(rawText) {
    const section = String(rawText).split('დამატებითი პარამეტრები')[1]?.split(/ღირებულების შკალა|მსგავსი განცხადებები/)[0] || '';
    // MyHome renders count / area. Area-only values must not become a count.
    const match = clean(section).match(/(?:^|\s)აივანი\s+(\d{1,2})\s*\/\s*\d+(?:[.,]\d+)?\s*მ[²2](?=\s|$)/u);
    return match && Number(match[1]) > 0 ? Number(match[1]) : null;
  }

  function parseMyHomePrimaryFacts(rawText, id) {
    // Keep line boundaries: the house number, gallery counter and price must not merge.
    const lines = String(rawText).split(/\r?\n/).map(clean).filter(Boolean);
    const end = lines.findIndex(line => ['მოკლე აღწერა', 'დამატებითი პარამეტრები', 'მსგავსი განცხადებები'].includes(line));
    const header = end >= 0 ? lines.slice(0, end) : lines.slice(0, 60);
    const joined = header.join('\n');
    const adjacent = (label, offset) => {
      const index = header.indexOf(label);
      return index >= 0 ? header[index + offset] || '' : '';
    };
    const areaPattern = /^(\d+(?:[.,]\d+)?)\s*მ[²2]$/u;
    const floorPattern = /^(\d+)\s*\/\s*(\d+)$/u;
    // The desktop cards place labels before their values; older layouts do the
    // reverse. Use typed anchors so a neighboring room count cannot become bedrooms.
    const hasAnchor = offset => areaPattern.test(adjacent('ფართი', offset)) || floorPattern.test(adjacent('სართული', offset));
    const before = hasAnchor(-1);
    const after = hasAnchor(1);
    const direction = before === after ? 0 : before ? -1 : 1;
    const labeled = (label, pattern, allowEither = false) => {
      const inline = header.flatMap(line => {
        if (line.startsWith(label + ':') || line.startsWith(label + ' ')) return [clean(line.slice(label.length).replace(/^:/, ''))];
        if (line.endsWith(' ' + label)) return [clean(line.slice(0, -label.length))];
        return [];
      });
      const neighbors = direction ? [adjacent(label, direction)]
        : allowEither ? [adjacent(label, -1), adjacent(label, 1)] : [];
      const matches = [...inline, ...neighbors].map(value => value.match(pattern)).filter(Boolean);
      const values = new Set(matches.map(match => match.slice(1).join('|').replace(',', '.')));
      return values.size === 1 ? matches[0] : null;
    };
    const count = label => {
      const match = labeled(label, /^(\d+)\+?$/u);
      return match ? Number(match[1]) : null;
    };
    const idIndex = header.findIndex((line, index) => line === 'ID: ' + id || line === 'ID:' + id ||
      (line === id && header[index - 1] === 'ID:'));
    const priceBlock = idIndex >= 0 ? header.slice(idIndex + 1).join('\n') : joined;
    const prices = [...priceBlock.matchAll(/(?:^|\n)(\d[\d,. ]*)\s*\n?([$₾])(?=\n|$)/g)];
    const price = prices.find(match => match[2] === '$') || prices[0];
    const areaMatch = labeled('ფართი', areaPattern, true);
    const floorMatch = labeled('სართული', floorPattern, true);
    const address = idIndex >= 0 ? header[idIndex + 1] || '' : '';
    return { priceText: price ? clean(price[1] + ' ' + price[2]) : '', area: areaMatch ? Number(areaMatch[1].replace(',', '.')) : null,
      rooms: count('ოთახი'), bedrooms: count('საძინებელი'), address,
      floors: { floor: floorMatch ? Number(floorMatch[1]) : null, totalFloors: floorMatch ? Number(floorMatch[2]) : null } };
  }

  function listingDetailsText(text) {
    return clean(text).split('მსგავსი განცხადებები')[0] || clean(text);
  }

  function extractMyHomeDescription(text) {
    const raw = clean(text);
    const match = raw.match(/მოკლე აღწერა\s+(.+?)(?:\s+(?:მეტის ნახვა|ნაკლების ნახვა|დამატებითი პარამეტრები|ქონების გადაფორმება|\d[\d\s,.]*\s*[₾$]\s+ფართი:))/);
    return clean(match?.[1] || '');
  }

  function extractMyHomeAddressSeed(text) {
    const raw = clean(text);
    const id = firstMatch(location.href, /(\d{6,})/);
    const escapedId = id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const pattern = id ? new RegExp('ID:\\s*' + escapedId + '\\s+(.+?)\\s+ფართი(?=\\s|$)') : /ID:\s*\d+\s+(.+?)\s+ფართი(?=\s|$)/;
    let value = firstMatch(raw, pattern);
    value = value
      .replace(/\s+ს\/კ:.*$/i, '')
      .replace(/\s+კოდის ნახვა.*$/i, '')
      .replace(/^\d+\s*/, '');
    return clean(value);
  }

  function sanitizeMyHomeAddressSeed(value) {
    return clean(value)
      .replace(/\s+(?:იყიდება|ქირავდება(?:\s+დღიურად)?|გირავდება)(?=\s|$).*$/u, '')
      .replace(/\s+(?:ფართი|ID:)(?=\s|$).*$/u, '')
      .replace(/[,.]+$/u, '')
      .trim();
  }

  function isSafeMyHomeAddressText(value) {
    const raw = clean(value);
    return Boolean(raw) && raw.length <= 80 && !/(?:უძრავი ქონების პორტალი|\d+\s*ოთახ|ბინა|ფართი|მ²|სართული|იყიდება|ქირავდება|გირავდება)/u.test(raw);
  }

  function isMyHomeStreetAddress(value) {
    const raw = clean(value);
    return isSafeMyHomeAddressText(raw) && /(?:ქ\.?|ქუჩა|გამზირი|გამზ\.?|ჩიხი|შესახვევი)(?=\s|,|$)/u.test(raw);
  }

  function parseMyHomeCompactAddress(value) {
    const raw = sanitizeMyHomeAddressSeed(value)
      .replace(/^(?:თბილისი|ბათუმი|ქუთაისი|რუსთავი)\s*,?\s*/u, '')
      .trim();
    if (!isSafeMyHomeAddressText(raw)) return null;
    if (/(?:მ\/რ|მიკრორაიონ|რაიონ|დასახლება|უბანი)/u.test(raw)) return null;
    const match = raw.match(/^([ა-ჰA-Za-z][ა-ჰA-Za-z.\-\s]{1,55}?)\s*,?\s*(\d{1,5}[ა-ჰA-Za-z-]?)$/u);
    if (!match) return null;
    const street = clean(match[1]);
    const houseNumber = clean(match[2]);
    if (!street || !houseNumber) return null;
    return { street, houseNumber, raw: street + ' ' + houseNumber };
  }

  function validateMyHomeListing(listing) {
    const title = clean(listing?.title);
    if (!title || /უძრავი ქონების პორტალი საქართველოში|ბინები, ყიდვა გაყიდვა გაქირავება/u.test(title)) {
      return 'MyHome-ის ინდივიდუალური განცხადება ვერ დადასტურდა; გენერიკული გვერდი გამოვლინდა და Draft არ განახლდა.';
    }
    if (!clean(listing?.dealType)) return 'გარიგების ტიპი წყაროდან ვერ დადასტურდა; Draft არ განახლდა.';
    if (!clean(listing?.propertyType)) return 'ქონების ტიპი წყაროდან ვერ დადასტურდა; Draft არ განახლდა.';
    if (clean(listing?.street) && !isSafeMyHomeAddressText(listing.street)) {
      return 'მისამართის ტექსტი არაზუსტია; Draft არ განახლდა, რომ არასწორი ქუჩა არ შეივსოს.';
    }
    return '';
  }

  function extractMyHomeHeaderAddressSeed() {
    const title = document.querySelector('h1');
    if (!title) return '';
    for (let scope = title.parentElement, depth = 0; scope && depth < 6; scope = scope.parentElement, depth += 1) {
      const buttons = Array.from(scope.querySelectorAll('button'))
        .filter(isVisibleForMyHomeClick)
        .map((button) => clean(button.innerText || button.textContent))
        .filter((value) => value && value.length <= 80 && !/^(?:იყიდება|ქირავდება|გირავდება|ბინა|კერძო სახლი|კომერციული ფართი)$/u.test(value));
      const cityIndex = buttons.findIndex((value) => /^(?:თბილისი|ბათუმი|ქუთაისი|რუსთავი)$/u.test(value));
      if (cityIndex < 0) continue;
      const afterCity = buttons.slice(cityIndex + 1, cityIndex + 4)
        .filter((value) => !/^(?:ვაკე-საბურთალო|ძველი თბილისი|დიდუბე-ჩუღურეთი|გლდანი-ნაძალადევი|ისანი-სამგორი)$/u.test(value));
      if (afterCity.length) return afterCity[afterCity.length - 1];
    }
    return '';
  }

  function extractFloorPair(text) {
    const match = clean(text).match(/სართული\s*(\d+)\s*\/\s*(\d+)/);
    return {
      floor: match ? Number(match[1]) : null,
      totalFloors: match ? Number(match[2]) : null
    };
  }

  function extractDetailNumber(text, label) {
    const pattern = new RegExp(label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*(\\d+)', 'i');
    return numberFrom(firstMatch(text, pattern));
  }

  function countToken(value) {
    const text = clean(value);
    if (!text) return null;
    if (text.includes('+')) return 10;
    return numberFrom(text);
  }

  function extractDetailCount(text, label) {
    const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const direct = clean(text).match(new RegExp(escaped + '\\s*(\\d+\\+?)', 'i'));
    if (direct) return countToken(direct[1]);
    const before = clean(text).match(new RegExp('(\\d+\\+?)\\s*' + escaped, 'i'));
    return before ? countToken(before[1]) : null;
  }

  function extractCountBeforeWord(text, word) {
    const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = clean(text).match(new RegExp('(\\d+\\+?)\\s*' + escaped, 'i'));
    return match ? countToken(match[1]) : null;
  }

  function extractDetailArea(text, label) {
    const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = clean(text).match(new RegExp(escaped + '\\s*(\\d+(?:[.,]\\d+)?)\\s*მ²', 'i'));
    return match ? numberFrom(match[1]) : null;
  }

  function extractKnownValue(text, values) {
    const cleanText = clean(text);
    return values.find((value) => cleanText.includes(value)) || '';
  }

  function extractProject(text) {
    return extractKnownValue(text, ['არასტანდარტული', 'ჩეხური', 'ხრუშოვის', 'იტალიური ეზო', 'დუპლექსი', 'ტრიპლექსი']);
  }

  function extractMyHomeFeatures(text) {
    const source = clean(text);
    const labels = ['კონდიციონერი', 'აივანი', 'სარდაფი', 'საკაბელო ტელევიზია', 'მაცივარი', 'ავეჯი', 'ჩაშენებული სამზარეულო', 'გარაჟი', 'მინა-პაკეტი', 'ცენტ. გათბობა', 'ცენტრალური გათბობა', 'ინტერნეტი', 'რკინის კარი', 'ბუნებრივი აირი', 'სიგნალიზაცია', 'სათავსო', 'ტელეფონი', 'ტელევიზორი', 'ლიფტი', 'ცხელი წყალი'];
    const features = {};
    for (const label of labels) if (source.includes(label)) features[label === 'ცენტრალური გათბობა' ? 'ცენტ. გათბობა' : label] = true;
    return features;
  }

  function collectMyHomeImageUrls() {
    const urls = [];
    const push = (value) => {
      if (!value) return;
      if (Array.isArray(value)) return value.forEach(push);
      let url = clean(value);
      if (!url) return;
      if (url.startsWith('//')) url = 'https:' + url;
      if (url.startsWith('/')) url = location.origin + url;
      urls.push(url);
    };

    for (const img of Array.from(document.images || [])) {
      const rect = img.getBoundingClientRect();
      const alt = clean(img.alt).toLowerCase();
      const src = img.currentSrc || img.src;
      const looksLikeMainGallery = rect.top < window.innerHeight + 250 && (rect.width > 500 || rect.height <= 110 || alt === 'image');
      if (looksLikeMainGallery) push(src);
    }
    const direct = normalizeImageUrls(urls, 20);
    if (direct.length > 1) return direct;

    for (const img of Array.from(document.images || [])) push(img.currentSrc || img.src);
    for (const source of Array.from(document.querySelectorAll('source[srcset], img[srcset]'))) {
      const srcset = source.getAttribute('srcset') || '';
      srcset.split(',').forEach((part) => push(part.trim().split(/\s+/)[0]));
    }
    for (const node of Array.from(document.querySelectorAll('meta[property="og:image"], meta[name="twitter:image"], link[rel="preload"][as="image"]'))) {
      push(node.content || node.href);
    }

    const html = document.documentElement.innerHTML || '';
    const htmlMatches = html.match(/https?:\/\/static-statements\.tnet\.ge\/[^"'<>\s\)\]}]+/g) || [];
    htmlMatches.forEach(push);

    return normalizeImageUrls(urls, 16);
  }

  function inferMyHomeAddress(text) {
    const raw = clean(text);
    const city = inferMyHomeCity(raw);
    let street = isMyHomeStreetAddress(raw) ? firstMatch(raw, /(?:^|[,\s])([^,.]{2,45}?(?:ქ\.|ქუჩა|გამზირი|გამზ\.|ჩიხი|შესახვევი)\s*\d*[ა-ჰA-Za-z-]*)/) : '';
    if (!street) street = firstMatch(raw, /([ა-ჰA-Za-z.\s-]{2,35}იბერის\s+ქ\.?\s*\d*)/);
    street = clean(street).replace(/^,/, '').trim();
    if (!isSafeMyHomeAddressText(street)) street = '';
    const houseNumber = houseNumberFromStreet(street);
    return { location: city, street: streetOnly(street), houseNumber, raw: isSafeMyHomeAddressText(raw) ? raw : street };
  }

  function inferMyHomeCity(raw) {
    const value = clean(raw);
    if (/თბილის(?:ი|ში)/u.test(value) || /(დიდი?\s*დიღომ|დიღომ|საბურთალ|ვაკე|ვერა|გლდან|ვარკეთილ|ისან|სამგორ|ნაძალადევ|ორთაჭალ|მთაწმინდა|ავლაბარ|დიდუბ)/u.test(value)) return 'თბილისი';
    if (/ბათუმ(?:ი|ში)/u.test(value)) return 'ბათუმი';
    if (/ქუთაის(?:ი|ში)/u.test(value)) return 'ქუთაისი';
    if (/რუსთავ(?:ი|ში)/u.test(value)) return 'რუსთავი';
    if (/გორ(?:ი|ში)/u.test(value)) return 'გორი';
    if (/ზუგდიდ(?:ი|ში)/u.test(value)) return 'ზუგდიდი';
    if (/ბაკურიან(?:ი|ში)/u.test(value)) return 'ბაკურიანი';
    if (/გუდაურ(?:ი|ში)/u.test(value)) return 'გუდაური';
    return '';
  }

  function myHomeCityForListing(listing, inferredAddress, mapping) {
    const candidates = [
      listing.address?.city,
      listing.location,
      listing.address?.ssCity,
      listing.address?.myhomeCity,
      listing.address?.region,
      inferredAddress?.location,
      mapping?.city
    ];
    for (const candidate of candidates) {
      const city = normalizeMyHomeCity(candidate);
      if (city) return city;
    }
    const byCoordinates = myHomeCityFromCoordinates(listing.latitude, listing.longitude);
    if (byCoordinates) return byCoordinates;
    const context = clean([listing.address?.raw, listing.title, listing.description, listing.district].filter(Boolean).join(' '));
    return /დიდი დიღომ|დიღომ|საბურთალ|ვაკე|ვერა|გლდან|ვარკეთილ|ისან|სამგორ|ნაძალადევ|ორთაჭალ|მთაწმინდა|ავლაბარ/.test(context) ? 'თბილისი' : '';
  }

  function normalizeMyHomeCity(value) {
    const text = clean(value);
    if (!text) return '';
    if (/თბილისის შემოგარენი/i.test(text)) return 'თბილისის შემოგარენი';
    if (/თბილის|tbilisi/i.test(text)) return 'თბილისი';
    if (/ბათუმ|batumi/i.test(text)) return 'ბათუმი';
    if (/ქუთაის|kutaisi/i.test(text)) return 'ქუთაისი';
    if (/რუსთავ|rustavi/i.test(text)) return 'რუსთავი';
    if (/ზუგდიდ|zugdidi/i.test(text)) return 'ზუგდიდი';
    if (/გორი|gori/i.test(text)) return 'გორი';
    if (/მცხეთ|mtskheta/i.test(text)) return 'მცხეთა';
    if (/ბაკურიან|bakuriani/i.test(text)) return 'ბაკურიანი';
    if (/გუდაურ|gudauri/i.test(text)) return 'გუდაური';
    return '';
  }

  function myHomeCityFromCoordinates(latitude, longitude) {
    const lat = Number(latitude);
    const lng = Number(longitude);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return '';
    if (lat >= 41.55 && lat <= 42.08 && lng >= 44.5 && lng <= 45.2) return 'თბილისი';
    if (lat >= 41.55 && lat <= 41.78 && lng >= 41.48 && lng <= 41.9) return 'ბათუმი';
    if (lat >= 42.1 && lat <= 42.4 && lng >= 42.55 && lng <= 42.95) return 'ქუთაისი';
    if (lat >= 41.45 && lat <= 41.65 && lng >= 44.7 && lng <= 45.15) return 'რუსთავი';
    return '';
  }

  function normalizeImageUrls(urls, listing = null, limit = 30) {
    if (typeof listing === 'number') {
      limit = listing;
      listing = null;
    }
    const isKorterSource = clean(listing?.source).toLowerCase() === 'korter.ge';
    const isVrSource = /^(?:vrgeorgia|vhome)\.ge$/i.test(clean(listing?.source));
    const map = new Map();
    for (let url of urls || []) {
      url = clean(url);
      if (!url || shouldSkipImageUrl(url)) continue;
      const vrKey = window.__SSLA_VR_PHOTO_KEY(url);
      if (isVrSource && !vrKey) continue;
      const isKnownHost = vrKey || /static-statements\.tnet\.ge|static\.ss\.ge|uploads|statements/i.test(url);
      const isKorterPropertyImage = isKorterSource && /storage\.googleapis\.com\/[^?#]*\/realty\//i.test(url);
      if (!isKnownHost && !isKorterPropertyImage) continue;
      const full = vrKey ? url : url.replace('_thumb.', '.');
      const key = vrKey ? 'vr-vhome/property/' + vrKey : imageDedupeKey(full);
      const current = map.get(key);
      if (!current || (!vrKey && imageQualityScore(full) > imageQualityScore(current))) map.set(key, full);
    }
    return Array.from(map.values()).slice(0, limit);
  }

  function imageDedupeKey(url) {
    let path = clean(url).split('#')[0].split('?')[0];
    try { path = new URL(path, location.href).pathname; } catch {}
    try { path = decodeURIComponent(path); } catch {}
    path = path.toLowerCase()
      .replace(/\\/g, '/')
      .replace(/\/(?:thumb|thumbs|thumbnail|small|medium|large|original|resize|resized|crop|cropped)\//g, '/')
      .replace(/\/\d{2,5}x\d{2,5}\//g, '/')
      .replace(/(?:_thumb|-thumb|_thumbnail|-thumbnail)(?=\.)/g, '');
    const name = path.split('/').filter(Boolean).pop() || path;
    return name
      .replace(/(?:[_-]\d{2,5}x\d{2,5}|[_-]w\d{2,5}|[_-]\d{2,5}w|[_-]\d+x)(?=\.)/g, '')
      .replace(/\.(?:jpg|jpeg|png|webp)$/i, '');
  }

  function imageQualityScore(url) {
    const value = clean(url).toLowerCase();
    let score = value.length;
    if (/thumb|thumbnail|small|crop/.test(value)) score -= 10000;
    if (/large|original|full/.test(value)) score += 1000;
    if (/\.webp(?:\?|$)/.test(value)) score -= 50;
    return score;
  }

  function shouldSkipImageUrl(url) { return /authuser|avatar|logo|placeholder|no-image|icon|sprite|_blur(?=\.)|\/blur\/|google_map|nearby_places/i.test(clean(url)); }

  function normalizeListing(input) {
    const street = clean(input.street);
    const houseNumber = clean(input.houseNumber);
    const location = clean(input.location);
    const raw = input.raw && typeof input.raw === 'object' ? input.raw : {};
    const suppliedAddress = input.address && typeof input.address === 'object' ? input.address : {};
    const addressRaw = clean(suppliedAddress.raw || raw.addressRaw || [street, houseNumber].filter(Boolean).join(' '));
    const address = {
      ...suppliedAddress,
      raw: addressRaw,
      city: clean(suppliedAddress.city || location),
      sourceStreet: clean(suppliedAddress.sourceStreet || street),
      houseNumber: clean(suppliedAddress.houseNumber || houseNumber)
    };
    return { source: input.source || 'myhome.ge', sourceUrl: input.sourceUrl || location.href, sourceListingId: input.sourceListingId || '', propertyType: clean(input.propertyType), commercialType: clean(input.commercialType), dealType: clean(input.dealType), title: clean(input.title), description: clean(input.description), location, street, houseNumber, addressText: clean(input.addressText || addressRaw), address, latitude: num(input.latitude), longitude: num(input.longitude), priceGel: num(input.priceGel), priceUsd: num(input.priceUsd), houseAreaM2: num(input.houseAreaM2), landAreaM2: num(input.landAreaM2), kitchenAreaM2: num(input.kitchenAreaM2), rooms: num(input.rooms), bedrooms: num(input.bedrooms), bathrooms: num(input.bathrooms), floor: num(input.floor), totalFloors: num(input.totalFloors), balconyLoggiaCount: num(input.balconyLoggiaCount), buildingStatus: clean(input.buildingStatus), project: clean(input.project), renovation: clean(input.renovation), contactName: clean(input.contactName), contactPhone: clean(input.contactPhone), features: input.features && typeof input.features === 'object' ? input.features : {}, images: Array.isArray(input.images) ? input.images : [], raw }; }
  function num(value) { return value === undefined || value === null || value === '' ? null : Number(value); }
  function inferPropertyType(title) { return title.includes('სახლ') ? 'კერძო სახლი' : title.includes('აგარაკ') ? 'აგარაკი' : title.includes('მიწის') ? 'მიწის ნაკვეთი' : title.includes('კომერც') ? 'კომერციული ფართი' : title.includes('ბინა') ? 'ბინა' : ''; }
  function inferDealType(title) { return title.includes('ქირავდება დღიურად') ? 'ქირავდება დღიურად' : title.includes('ქირავდება') ? 'ქირავდება' : title.includes('გირავდება') ? 'გირავდება' : title.includes('იყიდება') ? 'იყიდება' : ''; }
  function metaContent(name) { return document.querySelector('meta[name="' + name + '"], meta[property="og:' + name + '"]')?.content || ''; }
  function firstMatch(text, regex) { return clean(String(text || '').match(regex)?.[1] || ''); }
  function numberFrom(text) { const n = Number(clean(text).replace(/[^\d.,]/g, '').replace(/,/g, '')); return Number.isFinite(n) && n > 0 ? n : null; }

  async function fillMyHomeFromDraft() {
    const box = panel();
    if (box.dataset.filling) return;
    box.dataset.filling = '1';
    try {
      if (!isMyHomeCreatePage()) throw new Error('ჯერ გახსენი MyHome-ის განცხადების დამატების გვერდი.');
      if (myHomeNeedsLogin()) return showMyHomeLogin();
      const listing = await getDraft();
      if (!listing) throw new Error('Draft ვერ მოიძებნა. ჯერ SS/MyHome listing-ზე დააჭირე “განცხადების აღება”.');
      status('ვავსებ MyHome ფორმას...\n' + summary(listing));
      if (!await myHomeOptionsReady(listing)) {
        if (myHomeNeedsLogin()) return showMyHomeLogin();
        return status('MyHome: ქონების ან გარიგების ტიპის არჩევა ჯერ შეუძლებელია. ფორმა უცვლელია.', 'warning');
      }
      const result = await fillMyHome(listing);
      status(completionMessage(result), window.__SSLA_LOG_UI.completionMode(result));
    } catch (error) { status('შეცდომა: ' + (error.message || error)); }
    finally { delete box.dataset.filling; }
  }

  function myHomeNeedsLogin() {
    return Array.from(document.querySelectorAll('article, [role="dialog"], [aria-modal="true"]')).some(el =>
      isVisibleForMyHomeClick(el) && /გაიარე[თ]? ავტორიზაცია|sign in to|log in to|войдите/i.test(clean(el.innerText)) &&
      Array.from(el.querySelectorAll('button, a')).some(b => isVisibleForMyHomeClick(b) &&
        /^(ავტორიზაცია|შესვლა|log in|sign in|войти)$/i.test(clean(b.innerText))));
  }

  function showMyHomeLogin() {
    status('MyHome: საჭიროა ავტორიზაცია. შედი ანგარიშში და ხელახლა დააჭირე ფორმის შევსებას. Draft შენახულია.', 'warning');
  }

  async function myHomeOptionsReady(listing) {
    const required = [['უძრავი ქონების ტიპი', mapPropertyType(listing.propertyType)], ['გარიგების ტიპი', mapDealType(listing.dealType)]];
    for (let i = 0; i < 25; i++) {
      if (myHomeNeedsLogin()) return false;
      if (required.every(([label, value]) => {
        const section = sectionByHeading(label);
        return section && Array.from(section.querySelectorAll('button, [role="button"], div, span, label')).some(el =>
          !el.closest('[disabled],[aria-disabled="true"]') && clean(el.innerText) === value && isVisibleForMyHomeClick(el));
      })) return true;
      await wait(200);
    }
    return false;
  }

  function completionMessage(result) { return window.__SSLA_LOG_UI.completionMessage(result); }

  async function fillMyHome(listing) {
    const filled = [], skipped = [];
    const isCommercial = /კომერც/.test(clean(listing.propertyType) + ' ' + clean(listing.title));
    clickChip('უძრავი ქონების ტიპი', mapPropertyType(listing.propertyType), 'უძრავი ქონების ტიპი', filled, skipped);
    clickChip('გარიგების ტიპი', mapDealType(listing.dealType), 'გარიგების ტიპი', filled, skipped);
    await wait(450);
    if (isCommercial) clickCommercialStatus(mapMyHomeCommercialType(listing.commercialType || listing.title), filled, skipped);
    else {
      const myHomeStatus = mapStatus(listing.buildingStatus);
      if (myHomeStatus) clickChip('სტატუსი', myHomeStatus, 'სტატუსი', filled, skipped);
      else skipped.push('სტატუსი: წყაროდან მონაცემი ცარიელია');
    }
    const myHomeCondition = mapCondition(listing.renovation);
    if (myHomeCondition) clickChip('მდგომარეობა', myHomeCondition, 'მდგომარეობა', filled, skipped);
    else skipped.push('მდგომარეობა: წყაროდან ზუსტი შესაბამისობა ვერ განისაზღვრა');
    const inferredAddress = inferMyHomeAddress([listing.title, listing.description, listing.street].join(' '));
    const sourceStreet = clean(listing.street || inferredAddress.raw || inferredAddress.street);
    const myHomeStreetMapping = resolveMyHomeStreetAlias(sourceStreet);
    const myHomeStreet = clean(myHomeStreetMapping?.myhomeName || streetOnly(sourceStreet));
    const houseNumber = clean(listing.houseNumber || houseNumberFromStreet(sourceStreet) || inferredAddress.houseNumber);
    const city = myHomeCityForListing(listing, inferredAddress, myHomeStreetMapping);
    if (myHomeStreetMapping) {
      filled.push('MyHome შესაბამისობა: ' + sourceStreet + ' → ' + myHomeStreetMapping.myhomeName + ' (matched)');
    } else if (sourceStreet) {
      skipped.push('MyHome ქუჩა: შესაბამისობა ვერ მოიძებნა (' + sourceStreet + ')');
    }
    const cityFilled = city
      ? await fillAutocomplete('მდებარეობა', city, 'მდებარეობა', filled, skipped, { variants: [city], confirm: () => waitForMyHomeFieldEnabled('ქუჩა') })
      : (skipped.push('მდებარეობა: წყაროდან ქალაქი ვერ განისაზღვრა'), false);
    const streetEnabled = cityFilled && await waitForMyHomeFieldEnabled('ქუჩა');
    if (streetEnabled) {
      const streetFilled = await fillMyHomeStreet(myHomeStreet, houseNumber, filled, skipped);
      if (streetFilled && await waitForMyHomeFieldEnabled('ქუჩის ნომერი')) {
        fillInputByLabel('ქუჩის ნომერი', houseNumber, 'ქუჩის ნომერი', filled, skipped);
      } else if (houseNumber) {
        skipped.push('ქუჩის ნომერი: ქუჩა ვერ დადასტურდა, ველი დაბლოკილია');
      }
    } else {
      if (myHomeStreet) skipped.push('ქუჩა: მდებარეობა ვერ დადასტურდა, ველი დაბლოკილია');
      if (houseNumber) skipped.push('ქუჩის ნომერი: მდებარეობა ვერ დადასტურდა, ველი დაბლოკილია');
    }
    const price = await fillMyHomeUsdPrice(listing, skipped);
    fillInputBySection('ფართი', listing.houseAreaM2, 'ფართი', filled, skipped);
    fillOptionalInputByAnyLabel(['ეზოს ფართი', 'მიწის ფართი', 'ნაკვეთის ფართი'], listing.landAreaM2, 'ეზოს / მიწის ფართი', filled);
    clickChip('ოთახები', normalizeRooms(listing.rooms), 'ოთახები', filled, skipped);
    await wait(350);
    clickChipAny(['საძინებელი', 'საძინებლები'], normalizeRooms(listing.bedrooms), 'საძინებელი', filled, skipped);
    fillInputByAnyLabel(['სართული'], listing.floor, 'სართული', filled, skipped);
    fillInputByAnyLabel(['სართულები სულ', 'სართულების რაოდენობა', 'სართულიანობა', 'სულ სართული'], listing.totalFloors, 'სართულიანობა', filled, skipped);
    if (listing.project) await selectOptionalDropdownByLabel('პროექტის ტიპი', mapProject(listing.project), 'პროექტის ტიპი', filled);
    if (Number(listing.bathrooms) > 0) clickChip('სველი წერტილი', normalizeBathroom(listing.bathrooms), 'სველი წერტილი', filled, skipped);
    fillInputByLabel('აივნის რაოდენობა', listing.balconyLoggiaCount, 'აივნის რაოდენობა', filled, skipped);
    fillTextarea('დაწერეთ დამატებითი აღწერა', listing.description, 'აღწერა', filled, skipped);
    clickMyHomeFeatures(listing, filled, skipped);
    await setImages(listing, filled, skipped);
    if (price && !verifyMyHomeUsdPrice(price)) {
      skipped.push('შეცდომა: USD ფასი საბოლოო გადამოწმებაზე შეიცვალა; გადაამოწმეთ თანხა და ვალუტა');
    } else if (price) filled.push('ფასი: ' + price + ' USD');
    return { filled, skipped };
  }

  function myHomePricePrefix(input, controls) {
    // Prefixes belong to the amount itself, not the nearby currency switch.
    for (let node = input.parentElement, depth = 0; node && depth < 5; node = node.parentElement, depth++) {
      if (node.querySelectorAll('input').length !== 1) break;
      const label = clean(input.getAttribute('aria-label') || '');
      const symbols = [label, ...Array.from(node.querySelectorAll('span, label, div'))
        .filter(el => !el.children.length && !el.closest('button, [role="button"]') &&
          !controls?.usd.contains(el) && !controls?.gel.contains(el) && isVisibleForMyHomeClick(el))
        .map(el => clean(el.textContent))].filter(value => /^(?:\$|₾)$/.test(value));
      if (new Set(symbols).size === 1) return symbols[0];
    }
    return '';
  }

  function myHomePriceControls(input) {
    const toggle = input.closest('[data-test-id="add-statement-price-inputs"]')
      ?.querySelector('[data-test-id="add-statement-currency-toggle"]');
    for (let node = toggle || input.parentElement, depth = 0; node && depth < 8; node = toggle ? null : node.parentElement, depth++) {
      const choices = Array.from(node.querySelectorAll('button, [role="button"], label, span, div'))
        .filter(el => isVisibleForMyHomeClick(el) && /^(?:\$|₾)$/.test(clean(el.textContent)))
        .map(el => el.closest('button, [role="button"], label') ||
          (getComputedStyle(el).cursor === 'pointer' ? el : null))
        .filter(el => el && /^(?:\$|₾)$/.test(clean(el.textContent)));
      const usd = [...new Set(choices.filter(el => clean(el.textContent) === '$'))];
      const gel = [...new Set(choices.filter(el => clean(el.textContent) === '₾'))];
      if (usd.length === 1 && gel.length === 1 && usd[0].parentElement === gel[0].parentElement) {
        return { usd: usd[0], gel: gel[0], toggle };
      }
      if (usd.length > 1 || gel.length > 1) return null;
    }
    return null;
  }

  function myHomeSlidingCurrency({ usd, gel, toggle }) {
    if (!toggle) return null;
    const sliders = Array.from(usd.parentElement.children).filter(el =>
      el !== usd && el !== gel && el.classList.contains('absolute') && !clean(el.textContent));
    if (sliders.length !== 1) return null;
    // In the current form the green pill slides behind two transparent controls.
    const options = [usd, gel].filter(el => el.classList.contains('text-white'));
    if (options.length !== 1) return '';
    const slider = sliders[0].getBoundingClientRect();
    const option = options[0].getBoundingClientRect();
    const offset = Math.abs(slider.left + slider.width / 2 - option.left - option.width / 2);
    return slider.width > 0 && offset < option.width / 4 ? clean(options[0].textContent) : '';
  }

  function myHomeCurrencySelected(control) {
    const radio = control.matches('input[type="radio"]') ? control : control.querySelector('input[type="radio"]');
    if (radio) return radio.checked;
    for (const attribute of ['aria-pressed', 'aria-checked', 'aria-selected', 'data-selected']) {
      const value = control.getAttribute(attribute);
      if (value === 'true' || value === 'false') return value === 'true';
    }
    if (control.matches('.active, .selected, [data-state="checked"], [data-state="on"], [data-state="active"]')) return true;
    // Some older layouts style the controls directly.
    const match = getComputedStyle(control).backgroundColor.match(/^rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)$/);
    if (!match) return false;
    const [red, green, blue] = match.slice(1, 4).map(Number);
    return Number(match[4] ?? 1) >= 0.8 && green >= 90 && green - red >= 30 && green - blue >= 20;
  }

  function myHomePriceCurrency(input) {
    if (!input) return '';
    const controls = myHomePriceControls(input);
    const prefix = myHomePricePrefix(input, controls);
    if (!controls) return prefix;
    const sliding = myHomeSlidingCurrency(controls);
    if (sliding !== null) return !prefix || prefix === sliding ? sliding : '';
    const usd = myHomeCurrencySelected(controls.usd);
    const gel = myHomeCurrencySelected(controls.gel);
    if (usd && gel) return '';
    if (!usd && !gel) return prefix;
    const selected = usd ? '$' : '₾';
    return !prefix || prefix === selected ? selected : '';
  }

  function writeMyHomePrice(input, value) {
    if (!input || input.disabled) return;
    setNativeValue(input, String(value));
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }

  function verifyMyHomeUsdPrice(amount) {
    const input = findInputByLabel('სრული ფასი');
    return !!input && myHomePriceCurrency(input) === '$' && Number(clean(input.value).replace(/[,\s]/g, '')) === amount;
  }

  async function fillMyHomeUsdPrice(listing, skipped) {
    const amount = Number(listing.priceUsd);
    if (!Number.isFinite(amount) || amount <= 0) {
      skipped.push('ფასი: წყაროს USD თანხა ვერ დადასტურდა; გამოტოვა');
      return null;
    }
    let input = findInputByLabel('სრული ფასი');
    if (!input || input.disabled) { skipped.push('ფასი: ველი ვერ მოიძებნა ან გამორთულია'); return null; }
    const previous = input.value;
    const currency = myHomePriceCurrency(input);
    if (clean(previous) && !currency) {
      skipped.push('ფასი: არსებული ვალუტა ვერ დადასტურდა; გამოტოვა');
      return null;
    }
    if (currency !== '$') {
      const usd = myHomePriceControls(input)?.usd;
      if (!usd) { skipped.push('ფასი: USD ვალუტა ვერ დადასტურდა; გამოტოვა'); return null; }
      // Leave the original amount in place until USD is confirmed. MyHome
      // may convert it on toggle; replace that conversion with the source USD.
      mouseClick(usd);
    }
    const confirmedUsd = await window.__SSLA_WAIT_STABLE(() => {
      const field = findInputByLabel('სრული ფასი');
      return field && !field.disabled && !field.readOnly && myHomePriceCurrency(field) === '$' && field;
    }, 1500, 200);
    if (!confirmedUsd) {
      input = findInputByLabel('სრული ფასი');
      if (input && !input.value && previous && currency && myHomePriceCurrency(input) === currency) {
        writeMyHomePrice(input, previous);
      }
      skipped.push('ფასი: USD ვალუტა ვერ დადასტურდა; გამოტოვა');
      return null;
    }
    input = confirmedUsd;
    const beforeWrite = input.value;
    writeMyHomePrice(input, amount);
    if (await window.__SSLA_WAIT_STABLE(() => verifyMyHomeUsdPrice(amount), 1200, 300)) return amount;
    input = findInputByLabel('სრული ფასი');
    if (input && !input.value && beforeWrite && myHomePriceCurrency(input) === '$') {
      writeMyHomePrice(input, beforeWrite);
    }
    skipped.push('შეცდომა: USD ფასი საბოლოო გადამოწმებაზე შეიცვალა; გადაამოწმეთ თანხა და ვალუტა');
    return null;
  }

  function mapPropertyType(v) { return mapText(v, {'ბინა':'ბინა','კერძო სახლი':'კერძო სახლი','აგარაკი':'აგარაკი','მიწის ნაკვეთი':'მიწის ნაკვეთი','კომერციული':'კომერციული ფართი','სასტუმრო':'სასტუმრო'}, 'ბინა'); }
  function mapDealType(v) { return mapText(v, {'იყიდება':'იყიდება','ქირავდება დღიურად':'ქირავდება დღიურად','ქირავდება':'ქირავდება','გირავდება':'გირავდება'}, 'იყიდება'); }
  function mapStatus(v) { const s = clean(v); if (/მშენებარე/.test(s)) return 'მშენებარე'; if (/ძველ/.test(s)) return 'ძველი აშენებული'; if (/ახალ/.test(s)) return 'ახალი აშენებული'; return ''; }
  function mapCondition(v) { const s = clean(v); if (s.includes('ახალი')) return 'ახალი გარემონტებული'; if (s.includes('ძველი')) return 'ძველი გარემონტებული'; if (s.includes('თეთრი')) return 'თეთრი კარკასი'; if (s.includes('შავი')) return 'შავი კარკასი'; if (s.includes('მწვანე')) return 'მწვანე კარკასი'; if (s.includes('სარემონტ')) return 'სარემონტო'; return ''; }
  function mapProject(v) { return mapText(v, {'არასტანდარტული':'არასტანდარტული','ჩეხური':'ჩეხური','ხრუშოვის':'ხრუშოვის','იტალიური':'იტალიური ეზო','დუპლექსი':'დუპლექსი','ტრიპლექსი':'ტრიპლექსი'}, 'არასტანდარტული'); }
  function mapText(value, table, fallback) { const s = clean(value); for (const [k, v] of Object.entries(table)) if (s.includes(k)) return v; return s || fallback; }
  function normalizeRooms(value) { if (value === undefined || value === null || value === '') return ''; const n = Number(value); return Number.isFinite(n) ? (n <= 0 ? '' : n >= 10 ? '10+' : String(n)) : clean(value); }
  function normalizeBathroom(value) { if (value === undefined || value === null || value === '') return ''; const n = Number(value); return Number.isFinite(n) ? (n <= 0 ? '' : n >= 3 ? '3+' : String(n)) : clean(value); }
  function inferCommercialType(text) { const value = clean(text); if (/საოფის|ოფის/.test(value)) return 'საოფისე ფართი'; if (/სავაჭრ|მაღაზ/.test(value)) return 'სავაჭრო ობიექტი'; if (/კვებ|კაფე|რესტორ/.test(value)) return 'კვების ობიექტი'; if (/გარაჟ|ავტოფარეხ/.test(value)) return 'გარაჟი'; if (/სარდაფ/.test(value)) return 'სარდაფი'; if (/საწყობ|სასაწყ/.test(value)) return 'სასაწყობე ფართი'; if (/საწარმო/.test(value)) return 'საწარმოო ფართი'; return ''; }
  function mapCommercialType(value) { const text = inferCommercialType(value) || clean(value); if (/საოფის/.test(text)) return 'საოფისე ფართი'; if (/სავაჭრ/.test(text)) return 'სავაჭრო ობიექტი'; if (/კვებ/.test(text)) return 'კვების ობიექტი'; if (/გარაჟ/.test(text)) return 'გარაჟი'; if (/სარდაფ/.test(text)) return 'სარდაფი'; if (/სასაწყ|საწყობ/.test(text)) return 'სასაწყობე ფართი'; if (/საწარმო/.test(text)) return 'საწარმოო ფართი'; return text; }
  function mapMyHomeCommercialType(value) { const text = inferCommercialType(value) || clean(value); if (/საოფის/.test(text)) return 'საოფისე'; if (/სავაჭრ/.test(text)) return 'სავაჭრო'; if (/კვებ/.test(text)) return 'კვების ობიექტი'; if (/გარაჟ/.test(text)) return 'ავტოფარეხი'; if (/სარდაფ/.test(text)) return 'სარდაფი'; if (/სასაწყ|საწყობ/.test(text)) return 'სასაწყობე'; if (/საწარმო/.test(text)) return 'საწარმოო'; return text; }
  function clickCommercialStatus(optionText, filled, skipped) {
    if (!optionText) return;
    const localFilled = [], localSkipped = [];
    clickChip('სტატუსი', optionText, 'კომერციული ფართის ტიპი', localFilled, localSkipped);
    if (localFilled.length) {
      filled.push(...localFilled);
      return;
    }
    const target = Array.from(document.querySelectorAll('label, span, div, button'))
      .filter((el) => isVisibleForMyHomeClick(el) && !el.closest('#myhome-listing-assistant') && clean(el.innerText || el.textContent) === optionText)
      .sort((a, b) => area(a) - area(b))[0];
    if (!target) return skipped.push('კომერციული ფართის ტიპი: ვარიანტი ვერ მოიძებნა (' + optionText + ')');
    mouseClick(target);
    filled.push('კომერციული ფართის ტიპი: ' + optionText);
  }
  function mapMyHomeFeature(label) {
    const text = clean(label);
    if (text === 'ცენტ. გათბობა') return 'ცენტრალური გათბობა';
    if (text === 'კონდიციონერი') return 'კონდინციონერი';
    if (text === 'გარაჟი') return 'ავტოფარეხი';
    if (text === 'ტელევიზორი') return 'ტელევიზია';
    if (text === 'საკაბელო ტელევიზია') return 'ტელევიზია';
    return text;
  }
  function clickMyHomeFeatures(listing, filled, skipped) {
    const unsupported = new Set(['მინა-პაკეტი']);
    for (const label of Object.keys(listing.features || {})) {
      if (unsupported.has(label)) continue;
      clickChip('დამატებითი ინფორმაცია', mapMyHomeFeature(label), label, filled, skipped);
    }
  }
  function streetOnly(v) { return normalizeStreetName(clean(v).replace(/ქ\.?$/,'ქ.').replace(/\s+\d+[\wა-ჰ-]*$/u, '').replace(/[,.]+$/g, '').replace(/\s+ქ$/,' ქ.')); }
  function houseNumberFromStreet(v) { return clean(v).match(/\s+(\d+[\wა-ჰ-]*)$/u)?.[1] || ''; }
  function normalizeStreetName(value) {
    let street = clean(value);
    if (!street) return '';
    const number = houseNumberFromStreet(street) || firstMatch(street, /\b(\d+[\wა-ჰ-]*)$/u);
    const myHomeMapping = resolveMyHomeStreetAlias(street);
    if (myHomeMapping?.myhomeName && canUseStreetAlias(street, myHomeMapping.myhomeName)) {
      let mappedStreet = clean(myHomeMapping.myhomeName);
      if (number && !houseNumberFromStreet(mappedStreet)) mappedStreet = clean(mappedStreet + ' ' + number);
      return mappedStreet;
    }
    const resolved = resolveStreetAlias(street);
    if (resolved?.canonicalName && canUseStreetAlias(street, resolved.canonicalName)) street = resolved.canonicalName;
    else {
      const georgianFallback = englishStreetToGeorgianVariants(street)[0];
      if (georgianFallback) street = georgianFallback;
    }
    street = street
      .replace(/^(?:ოთარ|შოთა|ილია|აკაკი|გიორგი|დავით|ნიკო|პეტრე|სანდრო|ზურაბ|მიხეილ|ალექსანდრე|რამაზ|ვახტანგ|კახაბერ|სარგის|ლეო|ირაკლი|იაკობ|რევაზ)\s+(.+)$/u, '$1')
      .replace(/\s+ქუჩა$/u, ' ქ.')
      .replace(/\s+ქ$/u, ' ქ.')
      .replace(/\s+/g, ' ')
      .trim();
    if (number && !houseNumberFromStreet(street)) street = clean(street + ' ' + number);
    return street;
  }
  function canUseStreetAlias(source, canonical) { return !isLaneStreet(source) || isLaneStreet(canonical); }
  function isLaneStreet(value) { return /შესახვევ|ჩიხ|lane/i.test(clean(value)); }
  function isVisibleForMyHomeClick(el) { const r = el.getBoundingClientRect(); if (r.width <= 0 || r.height <= 0) return false; const style = getComputedStyle(el); return style.display !== 'none' && style.visibility !== 'hidden' && style.opacity !== '0'; }
  function sectionByHeading(label) { const headings = Array.from(document.querySelectorAll('h1,h2,h3,p')).filter((el) => isVisibleForMyHomeClick(el) && clean(el.innerText || el.textContent).includes(label)); for (const h of headings) { let el = h; for (let i = 0; el && i < 6; i++, el = el.parentElement) { const text = clean(el.innerText || el.textContent); if (isVisibleForMyHomeClick(el) && text.includes(label) && el.querySelectorAll('input, textarea, button, [role="button"], div').length) return el; } } return null; }
  function clickChip(sectionLabel, optionText, label, filled, skipped) { if (!optionText) return; const section = sectionByHeading(sectionLabel) || document.body; const target = Array.from(section.querySelectorAll('button, [role="button"], div, span, label')).filter((el) => isVisibleForMyHomeClick(el) && !el.closest('#myhome-listing-assistant') && clean(el.innerText || el.textContent) === String(optionText)).sort((a, b) => area(a) - area(b))[0]; if (!target) return skipped.push(label + ': ვარიანტი ვერ მოიძებნა (' + optionText + ')'); target.scrollIntoView({ block: 'center', inline: 'center' }); mouseClick(target); filled.push(label + ': ' + optionText); }
  function clickChipAny(sectionLabels, optionText, label, filled, skipped) { if (!optionText) return; for (const sectionLabel of sectionLabels) { const localFilled = []; const localSkipped = []; clickChip(sectionLabel, optionText, label, localFilled, localSkipped); if (localFilled.length) { filled.push(...localFilled); return; } } skipped.push(label + ': ვარიანტი ვერ მოიძებნა (' + optionText + ')'); }
  async function selectDropdownByLabel(sectionLabel, optionText, label, filled, skipped) {
    if (!optionText) return;
    const section = sectionByHeading(sectionLabel);
    if (!section) return skipped.push(label + ': სექცია ვერ მოიძებნა');
    const dd = Array.from(section.querySelectorAll('.luk-custom-select, [class*="custom-select"], div,button,[role="button"]'))
      .filter((el) => el.offsetParent && !el.closest('#myhome-listing-assistant'))
      .filter((el) => clean(el.innerText || el.textContent).includes(sectionLabel) || clean(el.innerText || el.textContent).includes('აირჩიეთ') || clean(el.innerText || el.textContent).includes(optionText))
      .sort((a, b) => area(a) - area(b))[0];
    if (!dd) return skipped.push(label + ': dropdown ვერ მოიძებნა');
    dd.scrollIntoView({ block: 'center', inline: 'center' });
    mouseClick(dd);
    await wait(450);
    const option = findMyHomeDropdownOption(optionText);
    if (!option) return skipped.push(label + ': option ვერ მოიძებნა (' + optionText + ')');
    mouseClick(option);
    filled.push(label + ': ' + optionText);
    await wait(250);
  }

  async function selectOptionalDropdownByLabel(sectionLabel, optionText, label, filled) {
    if (!optionText) return;
    const section = sectionByHeading(sectionLabel);
    if (!section) return;
    const dd = Array.from(section.querySelectorAll('.luk-custom-select, [class*="custom-select"], div,button,[role="button"]'))
      .filter((el) => el.offsetParent && !el.closest('#myhome-listing-assistant'))
      .filter((el) => clean(el.innerText || el.textContent).includes(sectionLabel) || clean(el.innerText || el.textContent).includes('აირჩიეთ') || clean(el.innerText || el.textContent).includes(optionText))
      .sort((a, b) => area(a) - area(b))[0];
    if (!dd) return;
    dd.scrollIntoView({ block: 'center', inline: 'center' });
    mouseClick(dd);
    await wait(450);
    const option = findMyHomeDropdownOption(optionText);
    if (!option) {
      document.body.click();
      return;
    }
    mouseClick(option);
    filled.push(label + ': ' + optionText);
    await wait(250);
  }

  async function fillAutocomplete(label, value, niceLabel, filled, skipped, options = {}) {
    const input = findInputByLabel(label);
    if (!input || input.disabled) {
      skipped.push(niceLabel + ': ველი ვერ მოიძებნა ან disabled არის');
      return false;
    }
    if (!value) {
      skipped.push(niceLabel + ': მონაცემი ცარიელია');
      return false;
    }
    input.scrollIntoView({ block: 'center', inline: 'center' });
    input.focus();
    const variants = Array.isArray(options.variants) && options.variants.length ? options.variants : autocompleteVariants(String(value));
    for (const variant of variants.map(clean).filter(Boolean)) {
      setNativeValue(input, variant);
      input.dispatchEvent(new InputEvent('input', { bubbles: true, data: variant, inputType: 'insertText' }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
      await wait(900);
      const option = options.findOption ? options.findOption(input, variant, String(value)) : findMyHomeAutocompleteOption(input, variant) || findMyHomeAutocompleteOption(input, String(value));
      if (option) {
        mouseClick(option);
        await wait(500);
        if (typeof options.confirm === 'function' && !(await options.confirm())) continue;
        filled.push(niceLabel + ': ' + value);
        return true;
      }
    }
    skipped.push(niceLabel + ': ვარიანტი ვერ მოიძებნა/ვერ დადასტურდა (' + value + ')');
    return false;
  }

  async function waitForMyHomeFieldEnabled(label) {
    for (let attempt = 0; attempt < 12; attempt += 1) {
      const input = findInputByLabel(label);
      if (input && !input.disabled) return true;
      await wait(250);
    }
    return false;
  }

  async function fillMyHomeStreet(street, houseNumber, filled, skipped) {
    const input = findInputByLabel('ქუჩა');
    if (!input || input.disabled) {
      skipped.push('ქუჩა: ველი ვერ მოიძებნა ან disabled არის');
      return false;
    }
    if (!street) {
      skipped.push('ქუჩა: მონაცემი ცარიელია');
      return false;
    }
    input.scrollIntoView({ block: 'center', inline: 'center' });
    input.focus();
    for (const variant of autocompleteVariants(street)) {
      setNativeValue(input, variant);
      input.dispatchEvent(new InputEvent('input', { bubbles: true, data: variant, inputType: 'insertText' }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
      await wait(900);
      const option = findMyHomeStreetOption(input, variant, houseNumber);
      if (option) {
        mouseClick(option);
        filled.push('ქუჩა: ' + street);
        await wait(500);
        return true;
      }
    }
    const numberContext = houseNumber ? ' (ნომერი: ' + houseNumber + ')' : ' (ნომერი არ არის)';
    skipped.push('ქუჩა: ზუსტი MyHome ვარიანტი ვერ დადასტურდა' + numberContext);
    return false;
  }

  function findMyHomeStreetOption(input, street, houseNumber) {
    const wanted = normalizeAutocompleteText(street);
    if (!wanted) return null;
    const inputRect = input.getBoundingClientRect();
    const lists = Array.from(document.querySelectorAll('ul, [role="listbox"]'))
      .filter((el) => el.offsetParent && !el.closest('#myhome-listing-assistant'))
      .filter((el) => normalizeAutocompleteText(clean(el.innerText || el.textContent)).includes(wanted))
      .sort((a, b) => Math.abs(a.getBoundingClientRect().top - inputRect.bottom) - Math.abs(b.getBoundingClientRect().top - inputRect.bottom));
    const scope = lists[0] || document;
    const candidates = Array.from(scope.querySelectorAll('[role="option"], li, div, span'))
      .filter((el) => el.offsetParent && !el.closest('#myhome-listing-assistant'))
      .map((el) => ({ el, text: myHomeStreetOptionLabel(el) }))
      .filter(({ text }) => text && text.length <= 120 && myHomeStreetOptionMatches(text, wanted))
      .sort((left, right) => area(left.el) - area(right.el));
    const exact = candidates.find(({ text }) => normalizeAutocompleteText(text) === wanted);
    if (exact) return exact.el;
    if (!houseNumber) return null;
    return candidates.find(({ text }) => myHomeStreetNumberMatches(text, houseNumber))?.el || null;
  }

  function myHomeStreetOptionLabel(el) {
    return clean((el.innerText || el.textContent || '').split(/\n/)[0]);
  }

  function myHomeStreetOptionMatches(optionText, wanted) {
    const base = clean(optionText).replace(/\s*#\s*.*$/, '');
    return normalizeAutocompleteText(base) === wanted;
  }

  function myHomeStreetNumberMatches(optionText, houseNumber) {
    const source = clean(houseNumber).replace(/^#/, '');
    const sourceMatch = /^(\d+)([A-Za-zა-ჰ-]*)$/u.exec(source);
    if (!sourceMatch) return false;
    const sourceNumber = Number(sourceMatch[1]);
    const sourceSuffix = clean(sourceMatch[2]).toLowerCase();
    const rangeText = clean(optionText).match(/#\s*([^\n]+)/)?.[1] || '';
    for (const token of rangeText.split(',').map(clean).filter(Boolean)) {
      const range = /^(\d+)(?:\s*-\s*(\d+))?([A-Za-zა-ჰ-]*)$/u.exec(token);
      if (!range) continue;
      const start = Number(range[1]);
      const end = Number(range[2] || range[1]);
      const suffix = clean(range[3]).toLowerCase();
      if (sourceNumber >= start && sourceNumber <= end && (!sourceSuffix || !suffix || sourceSuffix === suffix)) return true;
    }
    return false;
  }
  function findMyHomeAutocompleteOption(input, text) {
    const value = clean(text).toLowerCase();
    const normalized = normalizeAutocompleteText(value);
    const inputRect = input.getBoundingClientRect();
    const lists = Array.from(document.querySelectorAll('ul, [role="listbox"]'))
      .filter((el) => el.offsetParent && !el.closest('#myhome-listing-assistant'))
      .filter((el) => normalizeAutocompleteText(clean(el.innerText || el.textContent).toLowerCase()).includes(normalized))
      .sort((a, b) => Math.abs(a.getBoundingClientRect().top - inputRect.bottom) - Math.abs(b.getBoundingClientRect().top - inputRect.bottom));
    const scope = lists[0] || document;
    const options = Array.from(scope.querySelectorAll('[role="option"], li, div, span'))
      .filter((el) => el.offsetParent && !el.closest('#myhome-listing-assistant'))
      .filter((el) => {
        const t = clean(el.innerText || el.textContent).toLowerCase();
        const nt = normalizeAutocompleteText(t);
        return t && t.length <= 80 && (t === value || nt === normalized || t.startsWith(value + ' ') || nt.startsWith(normalized));
      })
      .sort((a, b) => area(a) - area(b));
    return options[0] || null;
  }
  function findMyHomeDropdownOption(text) {
    const value = clean(text).toLowerCase();
    const normalized = normalizeAutocompleteText(value);
    return Array.from(document.querySelectorAll('[role="option"], li, div, span'))
      .filter((el) => el.offsetParent && !el.closest('#myhome-listing-assistant'))
      .filter((el) => {
        const current = clean(el.innerText || el.textContent).toLowerCase();
        const normalizedCurrent = normalizeAutocompleteText(current);
        return current && current.length <= 100 && (current === value || normalizedCurrent === normalized || current.includes(value));
      })
      .sort((a, b) => area(a) - area(b))[0] || null;
  }

  function autocompleteVariants(value) {
    const raw = normalizeStreetName(value);
    const myHomeMatched = resolveMyHomeStreetAlias(value) || resolveMyHomeStreetAlias(raw);
    const legacyMatched = myHomeMatched ? null : resolveStreetAlias(raw);
    const preferred = myHomeMatched?.myhomeName || legacyMatched?.canonicalName || raw;
    const variants = [
      preferred,
      raw,
      ...englishStreetToGeorgianVariants(value),
      ...englishStreetToGeorgianVariants(raw),
      dropStreetFirstName(preferred),
      raw.replace(/\s+ქ\.?$/u, ' ქუჩა'),
      raw.replace(/\s+ქუჩა$/u, ' ქ.'),
      raw.replace(/\s+(?:ქ\.?|ქუჩა)$/u, ''),
      raw.replace(/[.,]+$/g, '')
    ].map(clean).filter(Boolean);
    for (const alias of myHomeMatched?.aliases || legacyMatched?.aliases || []) variants.push(clean(alias.value || alias));
    return Array.from(new Set(variants));
  }

  function addressDb() {
    return window.__SSLA_ADDRESS_DB || {};
  }

  function resolveMyHomeStreetAlias(value) {
    const db = addressDb();
    const mappings = Array.isArray(db.myhomeStreetMappings) ? db.myhomeStreetMappings : [];
    const lookup = db.myhomeStreetLookup || {};
    const typed = lookup.typed || {};
    const generic = lookup.generic || {};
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

  function resolveStreetAlias(value) {
    const needles = streetAliasNeedles(value);
    const db = addressDb();
    const sourceType = myHomeStreetType(value);
    const sourcePerson = streetPersonTokens(value);
    const records = [...(Array.isArray(db.knownAliases) ? db.knownAliases : []), ...(Array.isArray(db.canonicalNames) ? db.canonicalNames : [])];
    const matches = records.filter((item) => {
      const nameMatches = needles.includes(addressKey(item.canonicalName))
        || (item.aliases || []).some((alias) => streetAliasNeedles(alias.value).some((key) => needles.includes(key)));
      const conflictingPerson = (item.aliases || []).some((alias) => streetPersonConflicts(sourcePerson, streetPersonTokens(alias.value)));
      return nameMatches && !conflictingPerson && (sourceType === 'other' || myHomeStreetType(item.canonicalName) === sourceType);
    });
    const unique = [...new Map(matches.map(item => [clean(item.canonicalName), item])).values()];
    return unique.length === 1 ? unique[0] : null;
  }

  function addressKey(value) {
    return clean(value).toLowerCase()
      .replace(/[.,]/g, ' ')
      .replace(/\b(?:street|st|avenue|ave|road|rd|lane|square)\b/gi, ' ')
      .replace(/\b(?:ქ|ქუჩა|გამზ|გამზირი|გზატკეცილი)\b/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function streetPersonTokens(value) {
    const words = clean(value).toLowerCase().replace(/\d+[\p{L}-]*/gu, '').replace(/[.,]/g, ' ')
      .replace(/(?:^|\s)(?:ქ|ქუჩა|გამზ|გამზირი|ჩიხ|ჩიხი|შეს|შესახვევი|გას|გასასვლელი|street|st|avenue|ave|lane|passage|alley)(?=\s|$)/giu, ' ')
      .replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
    return words.length >= 2 && words[0].length > 1 ? words : null;
  }

  function streetPersonConflicts(source, candidate) {
    return !!source && !!candidate && source[0] !== candidate[0] && source.slice(1).join(' ') === candidate.slice(1).join(' ');
  }

  function streetAliasNeedles(value) {
    const raw = clean(value);
    const noNumber = raw.replace(/\s+\d+[\wა-ჰ-]*$/u, '');
    return Array.from(new Set([
      addressKey(raw),
      addressKey(noNumber),
      ...englishStreetToGeorgianVariants(raw).map(addressKey),
      ...englishStreetToGeorgianVariants(noNumber).map(addressKey)
    ].filter(Boolean)));
  }

  function dropEnglishStreetFirstName(value) {
    return clean(value).replace(/^([A-Za-z.'-]+)\s+([A-Za-z.'-]+\s+(?:Street|St\.?|Avenue|Ave\.?|Road|Rd\.?|Lane|Square)\b.*)$/i, '$2');
  }

  function englishStreetToGeorgianVariants(value) {
    const raw = clean(value);
    if (!/[A-Za-z]/.test(raw)) return [];
    const noNumber = raw.replace(/\s+\d+[\wა-ჰ-]*$/u, '');
    const bases = [dropEnglishStreetSuffix(noNumber)];
    const out = [];
    for (const base of bases) {
      const words = clean(base).split(/\s+/).filter(Boolean);
      const candidates = [base].filter(Boolean);
      for (const candidate of candidates) {
        const geo = georgianStreetPossessive(transliterateEnglishToGeorgian(candidate));
        if (!geo || /[A-Za-z]/.test(geo)) continue;
        out.push(geo, geo + ' ქ.', geo + ' ქუჩა');
      }
    }
    return Array.from(new Set(out.map(clean).filter(Boolean)));
  }

  function dropEnglishStreetSuffix(value) {
    return clean(value).replace(/\b(?:Street|St\.?|Avenue|Ave\.?|Road|Rd\.?|Lane|Square)\b\.?/ig, '').replace(/\s+/g, ' ').trim();
  }

  function transliterateEnglishToGeorgian(value) {
    let text = clean(value).toLowerCase().replace(/[^a-z\s'-]/g, ' ');
    const wordOverrides = {
      chavchavadze: 'ჭავჭავაძე', kvachadze: 'კვაჭაძე', chikovani: 'ჩიქოვანი',
      gorgasali: 'გორგასალი', abuladze: 'აბულაძე', oniashvili: 'ონიაშვილი',
      tabukashvili: 'თაბუკაშვილი', gogebashvili: 'გოგებაშვილი', baye: 'ბაი',
      bochorma: 'ბოჭორმის', kobuleti: 'ქობულეთის', marabda: 'მარაბდის',
      mitskevich: 'მიცკევიჩის', politkovskaya: 'პოლიტკოვსკაიას', takaishvili: 'თაყაიშვილის',
      kvachadze: 'კვაჭაძის', kavtaradze: 'ქავთარაძის', ghambashidze: 'ღამბაშიძის'
    };
    text = text.split(/\s+/).map((word) => wordOverrides[word] || word).join(' ');
    const pairs = [
      ['tch', 'ჭ'], ['ch', 'ჩ'], ['sh', 'შ'], ['zh', 'ჟ'], ['gh', 'ღ'], ['kh', 'ხ'],
      ['ts', 'ც'], ['dz', 'ძ'], ['ia', 'ია']
    ];
    for (const [latin, geo] of pairs) text = text.replace(new RegExp(latin, 'g'), geo);
    const letters = { a: 'ა', b: 'ბ', c: 'კ', d: 'დ', e: 'ე', f: 'ფ', g: 'გ', h: 'ჰ', i: 'ი', j: 'ჯ', k: 'კ', l: 'ლ', m: 'მ', n: 'ნ', o: 'ო', p: 'პ', q: 'ქ', r: 'რ', s: 'ს', t: 'ტ', u: 'უ', v: 'ვ', w: 'ვ', x: 'ქს', y: 'ი', z: 'ზ' };
    return text.replace(/[a-z]/g, (ch) => letters[ch] || ch).replace(/\s+/g, ' ').trim();
  }
  function georgianStreetPossessive(value) {
    const base = clean(value);
    if (!base || /ს$/u.test(base)) return base;
    if (/ძე$/u.test(base)) return base.replace(/ძე$/u, 'ძის');
    if (/შვილი$/u.test(base)) return base + 'ს';
    if (/ე$/u.test(base)) return base.replace(/ე$/u, 'ის');
    return base + 'ს';
  }
  function dropStreetFirstName(value) {
    return clean(value).replace(/^(?:ოთარ|შოთა|ილია|აკაკი|გიორგი|დავით|ნიკო|პეტრე|სანდრო|ზურაბ|მიხეილ|ალექსანდრე|რამაზ|ვახტანგ|კახაბერ|სარგის|ლეო|ირაკლი|იაკობ|რევაზ)\s+(.+)$/u, '$1');
  }

  function normalizeAutocompleteText(value) {
    return clean(value).toLowerCase()
      .replace(/[.,]/g, ' ')
      .replace(/\b(?:ქ|ქუჩა|გამზ|გამზირი|გზატკეცილი)\b/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function clearMyHomeDefaultCoordinates(listing, skipped) {
    const place = clean([listing.location, listing.street, listing.title].join(' '));
    if (!place || /თბილის/.test(place)) return;
    const stale = new Set(['41.6934047', '44.7993241']);
    let cleared = 0;
    for (const input of Array.from(document.querySelectorAll('input:not([type="hidden"])'))) {
      if (stale.has(clean(input.value))) {
        setNativeValue(input, '');
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.dispatchEvent(new Event('change', { bubbles: true }));
        cleared++;
      }
    }
    if (cleared) skipped.push('მდებარეობის კოორდინატები: თბილისის default გასუფთავდა');
  }

  function fillInputByLabel(label, value, niceLabel, filled, skipped) { const input = findInputByLabel(label); if (value === undefined || value === null || value === '') return; if (!input || input.disabled) return skipped.push(niceLabel + ': ველი ვერ მოიძებნა ან disabled არის'); setNativeValue(input, String(value)); input.dispatchEvent(new Event('input', { bubbles: true })); input.dispatchEvent(new Event('change', { bubbles: true })); filled.push(niceLabel); }
  function fillInputByAnyLabel(labels, value, niceLabel, filled, skipped) { if (value === undefined || value === null || value === '') return; for (const label of labels) { const input = findInputByLabel(label); if (input && !input.disabled) { setNativeValue(input, String(value)); input.dispatchEvent(new Event('input', { bubbles: true })); input.dispatchEvent(new Event('change', { bubbles: true })); filled.push(niceLabel); return; } } skipped.push(niceLabel + ': ველი ვერ მოიძებნა ან disabled არის'); }
  function fillOptionalInputByAnyLabel(labels, value, niceLabel, filled) { if (value === undefined || value === null || value === '') return false; for (const label of labels) { const input = findInputByLabel(label); if (input && !input.disabled) { setNativeValue(input, String(value)); input.dispatchEvent(new Event('input', { bubbles: true })); input.dispatchEvent(new Event('change', { bubbles: true })); filled.push(niceLabel); return true; } } return false; }
  function fillInputBySection(sectionLabel, value, niceLabel, filled, skipped) { if (value === undefined || value === null || value === '') return; const section = sectionByHeading(sectionLabel); const input = section?.querySelector('input:not([type="hidden"]):not([disabled])'); if (!input) return skipped.push(niceLabel + ': ველი ვერ მოიძებნა'); setNativeValue(input, String(value)); input.dispatchEvent(new Event('input', { bubbles: true })); input.dispatchEvent(new Event('change', { bubbles: true })); filled.push(niceLabel); }
  function findInputByLabel(label) { const direct = Array.from(document.querySelectorAll('input, textarea')).find((el) => el.offsetParent && !el.disabled && clean(el.getAttribute('aria-label') || el.placeholder) === label); if (direct) return direct; const labelled = Array.from(document.querySelectorAll('label')).find((el) => el.offsetParent && clean(el.innerText || el.textContent) === label); const byFor = labelled?.htmlFor ? document.getElementById(labelled.htmlFor) : null; if (byFor instanceof HTMLInputElement || byFor instanceof HTMLTextAreaElement) return byFor.disabled ? null : byFor; const box = labelled?.parentElement; const labelledInput = box?.querySelector('input:not([type="hidden"]):not([disabled]), textarea:not([disabled])'); if (labelledInput) return labelledInput; const candidates = Array.from(document.querySelectorAll('div')).filter((el) => el.offsetParent && clean(el.innerText || el.textContent).includes(label)).map((el) => ({ el, input: el.querySelector('input:not([type="hidden"]):not([disabled]), textarea:not([disabled])') })).filter((item) => item.input && clean(item.el.innerText || item.el.textContent).length <= 100).sort((a, b) => area(a.el) - area(b.el)); return candidates[0]?.input || null; }
  function fillTextarea(placeholder, value, label, filled, skipped) { if (!value) return; const input = Array.from(document.querySelectorAll('textarea')).find((el) => clean(el.placeholder).includes(placeholder) || clean(el.getAttribute('aria-label')).includes(placeholder)) || document.querySelector('textarea'); if (!input) return skipped.push(label + ': textarea ვერ მოიძებნა'); setNativeValue(input, String(value)); input.dispatchEvent(new Event('input', { bubbles: true })); input.dispatchEvent(new Event('change', { bubbles: true })); filled.push(label); }
  async function setImages(listing, filled, skipped) {
    const sourceUrls = normalizeImageUrls(Array.isArray(listing.images) ? listing.images : [], listing);
    const urls = sourceUrls.slice(0, 16);
    if (!urls.length) return skipped.push('ფოტოები: არ არის');
    if (myHomeNeedsLogin()) return skipped.push('ფოტოები: საჭიროა MyHome-ის ავტორიზაცია');
    const input = findFileInput();
    if (input) {
      if (myHomePhotoState().count) return skipped.push('ფოტოები: გალერეა ცარიელი არ არის; დუბლირების თავიდან ასაცილებლად ატვირთვა გამოტოვებულია');
      const dt = new DataTransfer();
      const files = new Array(urls.length);
      const failed = [];
      let cursor = 0;
      async function worker() {
        while (cursor < urls.length) {
          const i = cursor++;
          try {
            const blob = await window.__SSLA_PHOTO_FILE(listing, urls[i]);
            const ext = blob.type.includes('png') ? 'png' : 'jpg';
            files[i] = new File([blob], String(i + 1).padStart(2, '0') + '.' + ext, { type: blob.type || 'image/jpeg' });
          } catch (error) {
            failed.push(i + 1);
          }
        }
      }
      await Promise.all(Array.from({ length: Math.min(6, urls.length) }, worker));
      for (const file of files) {
        if (file) dt.items.add(file);
      }
      if (!dt.files.length) return skipped.push('ფოტოები: ვერ ჩამოიტვირთა');
      const target = findFileInput();
      if (myHomeNeedsLogin() || !target || target.disabled || myHomePhotoState().count) {
        return skipped.push('ფოტოები: MyHome-ის ფორმა შეიცვალა. ატვირთვა გამოტოვებულია');
      }
      target.files = dt.files;
      target.dispatchEvent(new Event('change', { bubbles: true }));
      let confirmed = false;
      for (let attempt = 0; attempt < 60; attempt++) {
        await wait(500);
        if (myHomeNeedsLogin()) return skipped.push('ფოტოები: საჭიროა MyHome-ის ავტორიზაცია');
        const state = myHomePhotoState();
        if (state.count > dt.files.length || state.duplicates) break;
        if (state.count === dt.files.length && state.ready === state.count) { confirmed = true; break; }
      }
      if (confirmed) filled.push('ფოტოები (' + dt.files.length + ')');
      else skipped.push('ფოტოები: გალერეაში ატვირთვა ვერ დადასტურდა (' + myHomePhotoState().ready + '/' + dt.files.length + '); ავტომატური გამეორება გამორთულია');
      if (failed.length) skipped.push('ფოტოები: ვერ ჩამოიტვირთა ' + failed.length + ' ფოტო');
      if (sourceUrls.length > urls.length) skipped.push('ფოტოები: MyHome-ის 16-სურათიანი ლიმიტით გამოტოვებულია ' + (sourceUrls.length - urls.length));
      return;
    }
    return skipped.push('ფოტოები: input ვერ მოიძებნა');
  }
  function findFileInput() {
    const gallery = document.querySelector('[data-test-id="add-statement-photo-upload"]');
    const candidates = Array.from((gallery || document).querySelectorAll('input[type="file"]'))
      .filter(input => !input.disabled && input.multiple && (!input.accept || /image|\.jpe?g|\.png/i.test(input.accept)));
    if (candidates.length === 1) return candidates[0];
    const fallback = document.querySelectorAll('input[type="file"]');
    return !candidates.length && fallback.length === 1 && fallback[0].multiple && /image|\.jpe?g|\.png/i.test(fallback[0].accept) ? fallback[0] : null;
  }

  function myHomePhotoState() {
    const tiles = Array.from(document.querySelectorAll('[data-test-id="add-statement-photo-upload"] [aria-roledescription="sortable"]'));
    const images = tiles.map(tile => tile.querySelector('img'));
    const ready = images.filter(image => image?.complete && image.naturalWidth > 0 && /^https:/.test(image.src));
    const urls = ready.map(image => image.src.split(/[?#]/)[0]);
    return { count: tiles.length, ready: ready.length, duplicates: new Set(urls).size !== urls.length };
  }

  function dispatchFileDrop(input, files) {
    try {
      const dt = new DataTransfer();
      Array.from(files || []).forEach((file) => dt.items.add(file));
      for (const target of findFileDropTargets(input)) {
        for (const type of ['dragenter', 'dragover', 'drop']) {
          target.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: dt }));
        }
      }
    } catch {}
  }

  function dispatchFilePaste(input, files) {
    try {
      const dt = new DataTransfer();
      Array.from(files || []).forEach((file) => dt.items.add(file));
      for (const target of findFileDropTargets(input)) {
        target.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: dt }));
      }
    } catch {}
  }

  function findFileDropTargets(input) {
    const targets = new Set([input, input.closest('label'), input.closest('form'), input.closest('section'), input.parentElement, document.body].filter(Boolean));
    for (const el of Array.from(document.querySelectorAll('label, button, div, section')).filter(isVisibleForMyHomeClick)) {
      const text = clean(el.innerText || el.textContent);
      if (/ფოტო|სურათ|ატვირთ|upload|drag|drop/i.test(text) && area(el) > 400) targets.add(el);
    }
    return Array.from(targets);
  }

  function clickVisibleText(text, label, filled, skipped) { const target = Array.from(document.querySelectorAll('button, [role="button"], div, span')).filter((el) => el.offsetParent && clean(el.innerText || el.textContent) === text).sort((a,b)=>area(a)-area(b))[0]; if (!target) return skipped.push(label + ': ვერ მოიძებნა'); mouseClick(target); filled.push(label); }
  function setNativeValue(el, value) { const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype; const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set; setter ? setter.call(el, value) : (el.value = value); }
  function mouseClick(el) { el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, view: window })); el.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true, view: window })); el.click(); }
  function area(el) { const r = el.getBoundingClientRect(); return r.width * r.height; }
  panel();
  window.addEventListener('popstate', () => setTimeout(updateMyHomeButtonHints, 300));
  setInterval(updateMyHomeButtonHints, 1500);
})();

