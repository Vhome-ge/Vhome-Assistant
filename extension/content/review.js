// Vhome-Assistant | Copyright (C) 2026 Virtual Home (Vhome.ge)
// SPDX-License-Identifier: GPL-3.0-only
(() => {
  const clean = value => String(value ?? '').trim().replace(/\s+/g, ' ');
  const decimal = value => {
    const text = clean(value).replace(',', '.');
    return /^-?\d+(?:\.\d+)?$/.test(text) ? Number(text) : NaN;
  };

  function matches(rule, el) {
    if (!el?.isConnected || el.matches('[aria-invalid="true"],[data-invalid="true"],:invalid')) return false;
    if (rule.matches) return rule.matches(el);
    if (rule.numeric) return decimal(el.value) === decimal(rule.expected);
    return clean(el.value) === clean(rule.expected);
  }

  // Chrome marks even execCommand's synchronous input event as trusted.
  const inserting = new WeakSet();
  window.__SSLA_INSERT_TEXT = (input, text) => {
    if (document.activeElement !== input || !document.execCommand) return false;
    inserting.add(input);
    try { return document.execCommand('insertText', false, text); }
    catch { return false; }
    finally { inserting.delete(input); }
  };

  // Keep the observation window local to one fill. An intervening user edit
  // or draft change disables recovery, but never suppresses the readback.
  window.__SSLA_REVIEW = async function run(task) {
    const start = performance.now();
    const currentPage = () => location.origin + location.pathname + location.search;
    const page = currentPage();
    const events = new AbortController();
    let interrupted = false;
    const edited = event => {
      const el = event.target;
      if (!event.isTrusted || inserting.has(el) || el.closest?.('[data-ssla-panel-behavior]')) return;
      // Clicking a radio/checkbox from script can generate trusted input too.
      if (event.type === 'pointerdown' || event.type === 'keydown') {
        if (el.closest?.('input,textarea,select,label,button,[role="option"]')) interrupted = true;
      } else if (!el.matches?.('input[type="radio"],input[type="checkbox"]')) interrupted = true;
    };
    for (const name of ['beforeinput', 'input', 'pointerdown', 'keydown']) {
      document.addEventListener(name, edited, {capture:true, signal:events.signal});
    }
    const changed = (changes, area) => {
      if (area === 'local' && ('ssListingAssistantDraft' in changes || 'ssListingAssistantClearedAt' in changes)) interrupted = true;
    };
    const storage = globalThis.chrome?.storage?.onChanged;
    storage?.addListener(changed);
    const canRecover = () => !interrupted && page === currentPage();
    const recovered = [];

    async function verify(result, rules) {
      window.__SSLA_DRAFT?.phase?.('verifying');
      const {filled, skipped} = result;
      const tracked = rules.filter(rule => clean(rule.expected) && filled.some(line =>
        line === rule.label || line.startsWith(rule.label + ':')));
      if (!tracked.length) return;
      const stable = () => window.__SSLA_WAIT_STABLE(
        () => page === currentPage() && tracked.every(rule => matches(rule, rule.find())), 450, 200);
      if (await stable()) return;
      const retried = new Set();
      for (const rule of tracked) {
        if (!rule.repair || !canRecover()) continue;
        const el = rule.find();
        if (!el?.isConnected || el.disabled || el.readOnly || el === document.activeElement ||
            !el.getClientRects().length || !el.matches('textarea,input[type="text"],input[type="number"],input:not([type])') ||
            clean(el.value) || el.closest('[aria-disabled="true"]')) continue;
        retried.add(rule);
        await rule.repair(el, String(rule.expected));
      }
      if (retried.size) await stable();
      for (const rule of tracked) {
        const el = rule.find();
        if (page === currentPage() && matches(rule, el)) {
          if (retried.has(rule)) recovered.push(rule.label);
          continue;
        }
        const index = filled.findIndex(line => line === rule.label || line.startsWith(rule.label + ':'));
        if (index < 0) continue;
        filled.splice(index, 1);
        const actual = clean(el?.value);
        const detail = rule.numeric && Number.isFinite(decimal(rule.expected))
          ? ' (' + rule.expected + ' / ' + (Number.isFinite(decimal(actual)) ? actual : '-') + ')' : '';
        skipped.push('შეცდომა: ' + rule.label + ': საბოლოო მნიშვნელობა ვერ დადასტურდა' + detail);
        const field = result.fields?.find(item => item.field === rule.label && item.status === 'confirmed');
        if (field) Object.assign(field, {status:'unfilled', actual, detail:'საბოლოო მნიშვნელობა ვერ დადასტურდა'});
      }
    }

    try {
      const result = await task({verify, canRecover});
      if (page !== currentPage()) result.skipped.push('შეცდომა: შევსებისას გვერდი შეიცვალა; შედეგი ვერ დადასტურდა');
      return {...result, recovered, elapsedMs:Math.round(performance.now() - start)};
    } finally {
      events.abort();
      storage?.removeListener(changed);
    }
  };
})();
