// Vhome-Assistant | Copyright (C) 2026 Virtual Home (Vhome.ge)
// SPDX-License-Identifier: GPL-3.0-only
(() => {
  const host = 'ge.assistant.updates.' + chrome.runtime.id;
  const alarm = 'assistant.updates';
  const retry = alarm + '.retry';
  const installed = chrome.runtime.getManifest().version;
  const local = chrome.storage.local;
  const [panel] = chrome.runtime.getManifest().content_scripts;
  const jobs = new Set();
  let running, reloading = false;

  async function display(state, version = '') {
    const updateStatus = { state, version, checked: Date.now() };
    await local.set({ updateStatus });
    if (['error', 'pending'].includes(state) && (await local.get('autoUpdate')).autoUpdate !== false) {
      await chrome.alarms.create(retry, { delayInMinutes: state === 'pending' ? 1 : 30 });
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

  // Only active commands own a port. A navigation or closed tab releases it too.
  chrome.runtime.onConnect.addListener(port => {
    if (port.name !== 'assistant.job' || port.sender?.id !== chrome.runtime.id || !port.sender.tab || reloading) {
      port.disconnect();
      return;
    }
    jobs.add(port);
    // Background tabs throttle timers, so keep the job alive from the worker.
    const heartbeat = setInterval(() => port.postMessage('active'), 20000);
    port.onDisconnect.addListener(async () => {
      clearInterval(heartbeat);
      jobs.delete(port);
      if (jobs.size) return;
      await running;
      const { updateStatus, autoUpdate } = await local.get(['updateStatus', 'autoUpdate']);
      if (!jobs.size && !reloading && autoUpdate !== false && updateStatus?.state === 'pending') await check();
    });
    port.postMessage('ready');
  });

  // A runtime reload invalidates old content scripts. Replace only the panel,
  // never the page or its form state. Discarded tabs load the normal scripts later.
  async function attachPanels() {
    const tabs = await chrome.tabs.query({ url: panel.matches });
    for (const tab of tabs) {
      if (tab.discarded) continue;
      try {
        await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: panel.js });
      } catch {
        // Closed or navigated tabs must not prevent the remaining panels loading.
        console.warn('Vhome: could not reattach panel to tab', tab.id);
      }
    }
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
    if (jobs.size) return display('pending', version);
    if (result.state === 'available') {
      await display('installing', version);
      result = await send('apply', version);
      if (result?.state === 'setup') return display('setup', version);
      if (result?.state !== 'reload' || result.version !== version) return display('error');
    }
    if (jobs.size) return display('pending', version);
    reloading = true;
    try {
      await display('updated', version);
      chrome.runtime.reload();
    } catch (err) {
      reloading = false;
      throw err;
    }
  }

  function check(manual = false) {
    if (!running) {
      running = update(manual).catch(() => display('error')).finally(() => { running = null; });
    }
    return running;
  }

  chrome.runtime.onInstalled.addListener(() => Promise.all([configure(), attachPanels()]));
  chrome.runtime.onStartup.addListener(() => configure().then(() => check()));
  chrome.alarms.onAlarm.addListener(a => { if (a.name === alarm || a.name === retry) return check(); });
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
