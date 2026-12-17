// Vhome-Assistant | Copyright (C) 2026 Virtual Home (Vhome.ge)
// SPDX-License-Identifier: GPL-3.0-only
const auto = document.querySelector('#auto');
const check = document.querySelector('#check');
const remove = document.querySelector('#remove');
if (chrome.management?.uninstallSelf) {
  remove.hidden = false;
  remove.onclick = () => chrome.management.uninstallSelf({showConfirmDialog:true}, () => {
    if (chrome.runtime.lastError) statusText.textContent = 'წაშლა გაუქმდა ან ბრაუზერმა არ დაუშვა.';
  });
}
const statusText = document.querySelector('#status');
document.querySelector('#version').textContent = chrome.runtime.getManifest().name;

function show(result) {
  const v = result?.version || '';
  statusText.textContent = ({
    current: 'დაყენებულია ბოლო ვერსია.',
    available: 'ხელმისაწვდომია ' + v,
    pending: v + ': განახლება გაგრძელდება მიმდინარე მოქმედების დასრულების შემდეგ.',
    updated: 'განახლდა: ' + v,
    installing: 'მიმდინარეობს განახლება: ' + v,
    setup: 'განახლებისთვის საჭიროა Vhome-Assistant Setup.',
    error: 'განახლება ვერ დადასტურდა. სცადე ხელახლა.'
  })[result?.state] || 'განახლება ჯერ არ შემოწმებულა.';
}

chrome.storage.local.get(['autoUpdate','updateStatus']).then(data => {
  auto.checked = data.autoUpdate !== false;
  show(data.updateStatus);
});
auto.onchange = async () => {
  if (!await chrome.runtime.sendMessage({ type: 'assistant.auto', enabled: auto.checked })) auto.checked = !auto.checked;
};
check.onclick = async () => {
  check.disabled = true;
  statusText.textContent = 'მოწმდება…';
  try { show(await chrome.runtime.sendMessage({ type: 'assistant.update' })); }
  catch { show({ state: 'error' }); }
  finally { check.disabled = false; }
};
