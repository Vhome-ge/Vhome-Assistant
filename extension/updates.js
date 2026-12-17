// Vhome-Assistant | Copyright (C) 2026 Virtual Home (Vhome.ge)
// SPDX-License-Identifier: GPL-3.0-only
(() => {
  const host = 'ge.assistant.updates.' + chrome.runtime.id;
  const alarm = 'assistant.updates';
  const retry = alarm + '.retry';
  const installed = chrome.runtime.getManifest().version;
  const local = chrome.storage.local;
  const urls = chrome.runtime.getManifest().content_scripts.flatMap(script => script.matches);
  let running;

  async function display(state, version = '') {
    const updateStatus = { state, version, checked: Date.now() };
    await local.set({ updateStatus });
    if (state === 'error' && (await local.get('autoUpdate')).autoUpdate !== false) {
      await chrome.alarms.create(retry, { delayInMinutes: 30 });
    } else {
      await chrome.alarms.clear(retry);
    }
    const waiting = ['available', 'pending', 'setup'].includes(state);
    await chrome.action.setBadgeText({ text: waiting ? '↑' : state === 'error' ? '!' : '' });
    const name = chrome.runtime.getManifest().name;
    await chrome.action.setTitle({ title: waiting ? name + ': ' + (version || 'Setup') : name });
    return updateStatus;
  }

  async function configure() {
    const { autoUpdate = true } = await local.get('autoUpdate');
    if (!autoUpdate) {
      await chrome.alarms.clear(alarm);
      await chrome.alarms.clear(retry);
      return;
    }
    if (!await chrome.alarms.get(alarm)) {
      await chrome.alarms.create(alarm, { delayInMinutes: 2, periodInMinutes: 360 });
    }
  }

  async function busy() {
    return (await chrome.tabs.query({ url: urls })).length > 0;
  }

  async function update(manual) {
    const enabled = async () => manual || (await local.get('autoUpdate')).autoUpdate !== false;
    if (!await enabled()) return;
    const send = (action, version) => chrome.runtime.sendNativeMessage(host, { action, installed, version });
    let result;
    try {
      result = await send('check', '');
    } catch {
      return display('setup');
    }
    if (!['available', 'reload'].includes(result?.state)) {
      return display(result?.state === 'current' ? 'current' : 'error');
    }
    const version = result.version;
    if (!await enabled()) return display('available', version);
    if (await busy()) return display('pending', version);
    if (result.state === 'available') {
      await display('installing', version);
      result = await send('apply', version);
      if (result?.state === 'setup') return display('setup', version);
      if (result?.state !== 'reload' || result.version !== version) return display('error');
    }
    if (await busy()) return display('pending', version);
    await display('updated', version);
    chrome.runtime.reload();
  }

  function check(manual = false) {
    if (!running) {
      running = update(manual).catch(() => display('error')).finally(() => { running = null; });
    }
    return running;
  }

  chrome.runtime.onInstalled.addListener(() => configure());
  chrome.runtime.onStartup.addListener(() => configure().then(() => check()));
  chrome.alarms.onAlarm.addListener(a => { if (a.name === alarm || a.name === retry) return check(); });
  // A waiting update can proceed as soon as the last listing tab closes.
  chrome.tabs.onRemoved.addListener(async () => {
    const { updateStatus, autoUpdate } = await local.get(['updateStatus', 'autoUpdate']);
    if (autoUpdate !== false && updateStatus?.state === 'pending' && !await busy()) await check();
  });
  chrome.runtime.onMessage.addListener((message, sender, respond) => {
    if (sender.url !== chrome.runtime.getURL('popup.html') || sender.id !== chrome.runtime.id) return;
    if (message?.type === 'assistant.update') {
      check(true).then(respond, () => respond({ state: 'error' }));
      return true;
    }
    if (message?.type === 'assistant.auto' && typeof message.enabled === 'boolean') {
      local.set({ autoUpdate: message.enabled }).then(configure).then(() => respond(true), () => respond(false));
      return true;
    }
  });
})();
