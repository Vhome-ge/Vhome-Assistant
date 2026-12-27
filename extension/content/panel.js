// Vhome-Assistant | Copyright (C) 2026 Virtual Home (Vhome.ge)
// SPDX-License-Identifier: GPL-3.0-only
(() => {
  if (window.__SSLA_LOG_UI) return;

  // Hidden pages coalesce short timers. Race the worker with a local fallback;
  // neither response is proof of a successful fill.
  window.__SSLA_WAIT = ms => new Promise(resolve => {
    const timer = setTimeout(resolve, ms);
    if (!document.hidden || !(ms > 0 && ms <= 1800)) return;
    try {
      if (!globalThis.chrome?.runtime?.id) return;
      chrome.runtime.sendMessage({type:'VHOME_FORM_DELAY', ms:Math.ceil(ms)}).then(reply => {
        if (reply?.ok) {
          clearTimeout(timer);
          resolve();
        }
      }).catch(() => {});
    } catch {} // The extension may reload while the tab remains open.
  });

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
      await window.__SSLA_WAIT(50);
    }
  };

  const clean = (value) => String(value ?? '').replace(/\s+/g, ' ').trim();
  const escapeHtml = (value) => String(value).replace(/[&<>]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[ch]));

  function isNotApplicable(line) {
    const text = clean(line);
    if (!text) return false;
    if (/^ფოტოებ(?:ი:|ის ლიმიტი:).*ლიმიტ.*გამოტოვ|^ფოტოების ლიმიტი:.*გამოტოვა/.test(text)) return true;
    if (/SS-ზე ზუსტი ვარიანტი არ არის/.test(text)) return true;
    if (/^(?:ტერასა|ვერანდა|ლოჯია|მოსაცდელი სივრცე|სამზარეულოს ფართი|ეზოს \/ მიწის ფართი|მინა-პაკეტი).*ველი ვერ მოიძებნა/.test(text)) return true;
    return /(?:ამ საიტზე|არ მოითხოვება|არასავალდებულო).*?(?:ველი არ არის|არ არის საჭირო)/.test(text);
  }

  function isWarning(line) {
    const text = clean(line);
    return /შესაბამისობა ვერ მოიძებნა|\b(?:unmatched|needs_review|ambiguous|missing_source_street)\b|წყაროდან ქალაქი ვერ განისაზღვრა|მონაცემი ცარიელია|ფოტოები:\s*არ არის$|ნომერი არ არის|რუკა\/GPS:.*ვერ დადასტურდა|გამოტოვა|ვერ შეივსო|შესამოწმებელია|^(?:კონდიციონერი|ინტერნეტი|ელექტროობა|წყალი|ბაღი(?:\/ეზო)?|ეზო|სათავსო|სარდაფი|ავტოფარეხი):\s*ვარიანტი ვერ მოიძებნა/i.test(text);
  }

  function isFatal(line) {
    const text = clean(line);
    if (/^შეცდომა(?:\s|:|-|$)/.test(text)) return true;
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

  // Only classify skipped fields here, not the price and photo lines in a preview.
  function issueGroup(line) {
    const text = clean(line).replace(/^შეცდომა:\s*/, '');
    if (isNotApplicable(text)) return 'notApplicable';
    if (/^ფოტოები:/.test(text)) {
      if (/^ფოტოები: შესამოწმებელია, Korter:/.test(text)) return 'warnings';
      const preview = /^ფოტოები: ფორმაში ჩანს (\d+)\/(\d+)/.exec(text);
      return preview && +preview[1] > 0 && preview[1] === preview[2] ? 'warnings' : 'errors';
    }
    if (/^(?:ფასი|სრული ფასი|ვალუტა|USD ფასი|ფართი:|საერთო ფართი:)/.test(text)) return 'errors';
    if (/ქუჩა|ქუჩის ნომერი|სახლის ნომერი|მისამართი|მდებარეობა|რუკა|ქალაქი/.test(text) &&
        !/ძველი .*ვერ|არასწორ|არ ემთხვევა/.test(text)) return 'warnings';
    return /^შეცდომა:|გვერდი შეიცვალა|ავტორიზაციაა საჭირო/.test(clean(line)) ? 'errors' : 'warnings';
  }

  function resultGroups(result) {
    const groups = {filled:(result?.filled || []).filter(Boolean),notApplicable:[],errors:[],warnings:[]};
    for (const line of result?.skipped || []) if (line) groups[issueGroup(line)].push(line);
    return groups;
  }

  function showResult(result, status, box) {
    const groups = resultGroups(result);
    const mode = completionMode(result);
    const lines = ['დასრულდა. ' + (result.elapsedMs / 1000).toFixed(1) + ' წმ'];
    if (result.totalMs >= result.elapsedMs) lines[0] = 'სულ: ' + (result.totalMs / 1000).toFixed(1) +
      ' წმ · შევსება: ' + (result.elapsedMs / 1000).toFixed(1) + ' წმ';
    if (groups.errors.length) lines.push('შეცდომა (' + groups.errors.length + '):', ...groups.errors);
    if (groups.warnings.length) lines.push('შესამოწმებელია (' + groups.warnings.length + '):', ...groups.warnings.map(s=>s.replace(/^შეცდომა:\s*/, '')));
    if (result.recovered?.length) lines.push('აღდგენილია: ' + result.recovered.join(', '));
    status(lines.join('\n'), mode);
    const log = box.querySelector('pre[id$="-status"]');
    if (!log) return;
    function section(title, entries, open) {
      if (!entries.length) return;
      const details = document.createElement('details');
      const summary = document.createElement('summary');
      summary.textContent = title + ' (' + entries.length + ')';
      summary.style.cssText = 'cursor:pointer;color:#86efac;padding:5px 0';
      details.open = open;
      details.append(summary, document.createTextNode(entries.join('\n')));
      log.append(details);
    }
    section('შეივსო', groups.filled, mode === 'success');
    section('არ მოითხოვება', groups.notApplicable, false);
    log.scrollTop = 0;
    return mode;
  }

  function completionMode(result) {
    const groups = resultGroups(result);
    return groups.errors.length || !groups.filled.length ? 'error' : groups.warnings.length ? 'warning' : 'success';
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
      else if (/^(?:გამოტოვა|ვერ შეივსო|შესამოწმებელია)/.test(value)) section = 'warning';
      else if (/^აღდგენილია:/.test(value)) section = 'success';
      const explicit = classify(value);
      const kind = section === 'warning' || section === 'error' ? section : explicit === 'neutral' ? section : explicit;
      return '<span class="' + prefix + '-log-line ' + prefix + '-log-' + kind + '">' + escapeHtml(line || ' ') + '</span>';
    }).join('');
  }

  let receiveProgress;
  let currentSource;
  const replaceKey = 'vhome.replaceExisting';
  let replaceEnabled = false, preferenceChanged = false, syncCheckbox;
  globalThis.chrome?.storage?.local?.get?.([replaceKey], data => {
    if (preferenceChanged) return;
    replaceEnabled = data?.[replaceKey] === true;
    syncCheckbox?.();
  });
  globalThis.chrome?.storage?.onChanged?.addListener((changes, area) => {
    if (area === 'local' && changes[replaceKey]) {
      preferenceChanged = true;
      replaceEnabled = changes[replaceKey].newValue === true;
      syncCheckbox?.();
    }
    if (area === 'local' && changes.ssListingAssistantDraft) currentSource?.(changes.ssListingAssistantDraft.newValue);
  });
  globalThis.chrome?.runtime?.onMessage?.addListener((msg,sender) => {
    if (sender.id === chrome.runtime.id && !sender.tab && msg.type === 'VHOME_FILL_PROGRESS') receiveProgress?.(msg);
  });

  function destinations(box, draft, renderSummary) {
    box.querySelector('[data-form-links]')?.remove();
    if (!draft.sourceListingId || !draft.raw?.extractedAt || !globalThis.chrome?.runtime?.id) return;
    const source = draft.source === 'vrgeorgia.ge' ? 'vhome.ge' : draft.source;
    const sites = [['ss.ge','SS'], ['myhome.ge','MyHome'], ['korter.ge','Korter'], ['vhome.ge','VHome']];
    const row = document.createElement('div');
    row.dataset.formLinks = '';
    row.style.cssText = 'display:flex;gap:4px;flex-wrap:wrap;margin:6px 0';
    const message = document.createElement('span');
    message.style.cssText = 'width:100%;font:12px/1.4 Arial,sans-serif;color:#bfdbfe';
    message.textContent = 'ფორმები · #' + draft.sourceListingId;
    message.setAttribute('role','status');
    row.append(message);
    if (draft.images?.length) {
      const progress = document.createElement('span');
      progress.dataset.photoCache = 'loading';
      progress.style.cssText = message.style.cssText;
      progress.textContent = 'ფოტოები მზადდება (' + draft.images.length + ')';
      row.append(progress);
      chrome.runtime.sendMessage({
        type:'VHOME_PREFETCH_DRAFT', source:draft.source, pageUrl:location.href, id:draft.sourceListingId, stamp:draft.raw.extractedAt
      }).catch(() => null).then(result => {
        if (!result?.ok) return progress.remove();
        const complete = result.ready === result.total;
        progress.dataset.photoCache = complete ? 'ready' : 'partial';
        progress.textContent = 'ფოტოები მზადაა: ' + result.ready + '/' + result.total +
          (complete ? '' : ' · დანარჩენს შევსებისას ჩამოვტვირთავთ');
      });
    }
    const controls = new Map();
    const replaceLabel = document.createElement('label');
    replaceLabel.style.cssText = 'display:flex;align-items:center;gap:5px;width:100%;font:12px/1.45 Arial,sans-serif;color:#fde68a;cursor:pointer';
    const replace = document.createElement('input');
    replace.type = 'checkbox';
    replace.dataset.replaceExisting = '';
    syncCheckbox = () => { replace.checked = replaceEnabled; };
    syncCheckbox();
    replace.addEventListener('click', event => {
      if (!event.isTrusted || replace.disabled) return event.preventDefault();
      preferenceChanged = true;
      replaceEnabled = replace.checked;
      chrome.storage.local.set({[replaceKey]:replaceEnabled}).catch(() => {
        message.textContent = 'არჩევანი ამ ჩანართში მოქმედებს, შენახვა ვერ მოხერხდა.';
      });
    });
    replaceLabel.append(replace, 'ყველას შევსებისას ძველი ფორმებისა და ფოტოების ჩანაცვლება');
    currentSource = next => {
      if (!row.isConnected || (next?.source === draft.source && next.sourceListingId === draft.sourceListingId &&
          next.raw?.extractedAt === draft.raw.extractedAt)) return;
      for (const timer of timers.values()) clearTimeout(timer);
      batch = null;
      if (renderSummary && next?.raw?.extractedAt && next.source === draft.source &&
          next.sourceListingId === draft.sourceListingId && next.sourceUrl?.split('#')[0] === location.href.split('#')[0]) {
        renderSummary(next);
        return destinations(box, next, renderSummary);
      }
      // Never display an old price/summary alongside buttons for a newer capture.
      row.querySelector('[data-photo-cache]')?.remove();
      message.textContent = next ? 'Draft შეიცვალა. აქტიურია ' + next.source + ' #' + next.sourceListingId +
        '. ამ განცხადების გამოსაყენებლად დააჭირეთ მიღებას.' : 'Draft წაშლილია.';
      for (const el of controls.values()) el.disabled = true;
      replace.disabled = true;
    };
    const targets = sites.filter(([site]) => site !== source);
    const states = new Map(), timers = new Map();
    const labels = {opening:'იხსნება', filling:'ივსება', success:'შეივსო', warning:'შესამოწმებელია',
      error:'შეცდომა', occupied:'ძველი ფორმა · ჩანაცვლება ფორმის გვერდზე', login:'შესვლა საჭიროა',
      cancelled:'შეჩერდა', timeout:'პასუხი არ მიღებულა', closed:'ჩანართი დაიხურა'};
    Object.assign(labels,{street:'ქუჩის ძებნა',fields:'ველების შევსება',photos:'ფოტოების შემოწმება', verifying:'ველების გადამოწმება'});
    let batch, started;
    const phases = ['opening','filling','street','fields','photos','verifying'];
    const busy = state => phases.includes(state);
    const failure = state => ['error','timeout','closed','cancelled'].includes(state);
    function paint(button,state) {
      button.dataset.fillState = state;
      button.setAttribute('aria-busy',String(busy(state)));
      button.style.background = state === 'success' ? '#16a34a' : failure(state) ? '#dc2626' : '#fbbf24';
      button.style.color = state === 'success' || failure(state) ? 'white' : '#231800';
      const spinner = button.querySelector('i');
      spinner.hidden = !busy(state);
      spinner.style.display = busy(state) ? 'inline-block' : 'none';
      button.title = labels[state];
    }
    function progress(site,state) {
      if (!row.isConnected || !states.has(site) || !Object.hasOwn(labels,state)) return;
      clearTimeout(timers.get(site));
      states.set(site,state);
      paint(controls.get(site),state);
      if (busy(state)) timers.set(site,setTimeout(()=>progress(site,'timeout'),state === 'opening' ? 95000 : 240000));
      const values = [...states.values()];
      const pending = values.some(busy);
      const overall = pending ? 'filling' : values.every(s=>s==='success') ? 'success' :
        values.some(failure) ? 'error' : 'warning';
      paint(controls.get('all'),overall);
      for (const el of controls.values()) el.disabled = pending;
      replace.disabled = pending;
      message.textContent = targets.map(([key,name])=>name+': '+labels[states.get(key)]).join(' · ') +
        (pending ? '' : ' · ' + ((performance.now()-started)/1000).toFixed(1) + ' წმ');
    }
    receiveProgress = msg => {
      if (!batch || msg.batch !== batch) return;
      const last = states.get(msg.site);
      if (phases.indexOf(msg.state) >= 2 && (!busy(last) || phases.indexOf(last) >= phases.indexOf(msg.state))) return;
      progress(msg.site,msg.state);
    };
    for (const [site, name] of [...sites, ['all','ყველას შევსება']]) {
      if (site === source) continue;
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = name;
      const spinner = document.createElement('i');
      spinner.hidden = true;
      spinner.style.cssText = 'width:10px;height:10px;border:2px solid #fff9;border-top-color:currentColor;border-radius:50%;margin-right:5px';
      button.prepend(spinner);
      spinner.animate([{transform:'rotate(0deg)'},{transform:'rotate(360deg)'}],{duration:800,iterations:Infinity});
      button.title = site === 'all' ? 'ცარიელი ფორმების შევსება გამოქვეყნების გარეშე' : name + ' · ფორმის გახსნა';
      button.style.cssText = 'display:flex;align-items:center;justify-content:center;flex:1 0 auto;border:0;border-radius:5px;padding:6px;background:#334155;color:white;font:600 12px Arial,sans-serif;cursor:pointer';
      button.addEventListener('click', command(async event => {
        if (!event.isTrusted || button.disabled) return;
        for (const el of controls.values()) el.disabled = true;
        const all = site === 'all';
        const replaceExisting = all && replaceEnabled && replace.checked;
        if (all) {
          started = performance.now();
          batch = crypto.randomUUID();
          for (const [key] of targets) states.set(key,'opening');
          for (const [key] of targets) progress(key,'opening');
        }
        try {
          const result = await chrome.runtime.sendMessage({
            type:'VHOME_OPEN_FORM', site, fillEmpty:all, replaceExisting, batch:all ? batch : null,
            source:draft.source, pageUrl:location.href, id:draft.sourceListingId, stamp:draft.raw.extractedAt
          });
          if (result?.stale || result?.wrongPage) {
            if (!row.isConnected) return;
            if (result.stale) {
              const {ssListingAssistantDraft:latest} = await chrome.storage.local.get('ssListingAssistantDraft');
              if (row.isConnected) currentSource(latest);
              return;
            }
            batch = null;
            for (const timer of timers.values()) clearTimeout(timer);
            for (const el of controls.values()) {
              el.disabled = false;
              el.style.background = '#334155';
              el.style.color = 'white';
              el.removeAttribute('data-fill-state');
              el.setAttribute('aria-busy','false');
              el.querySelector('i').style.display = 'none';
            }
            replace.disabled = false;
            message.textContent = 'გვერდი არ ემთხვევა განცხადებას #' + draft.sourceListingId + '. გახსენით შესაბამისი გვერდი ან აიღეთ მიმდინარე განცხადება.';
            return;
          }
          if (!result?.ok) throw new Error();
          if (all) {
            for (const key of result.failed || []) progress(key,'error');
          } else {
            message.textContent = 'გაიხსნა · #' + draft.sourceListingId + ': ' + result.opened.join(', ');
            button.style.background = '#334155';
            button.dataset.fillState = 'opened';
          }
        } catch {
          if (all) for (const key of states.keys()) if (busy(states.get(key))) progress(key,'error');
          message.textContent = 'გადაამოწმეთ გახსნილი ჩანართები.';
        } finally {
          if (!all) for (const el of controls.values()) el.disabled = false;
        }
      }));
      controls.set(site,button);
      row.append(button);
    }
    row.append(replaceLabel);
    box.querySelector('pre[id$="-status"]')?.before(row);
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
    if (globalThis.chrome?.storage?.local) {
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
  window.__SSLA_LOG_UI = { showResult, destinations, completionMode, statusMode, render, installPanelBehavior, command };
})();
