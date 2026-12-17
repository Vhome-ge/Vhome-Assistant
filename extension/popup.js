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

const schedule = document.querySelector('#schedule');
const formatTime = new Intl.DateTimeFormat('ka-GE', { dateStyle:'short', timeStyle:'short' });
async function refresh() {
  const [data, alarms] = await Promise.all([
    chrome.storage.local.get(['autoUpdate','updateStatus']), chrome.alarms.getAll()
  ]);
  auto.checked = data.autoUpdate !== false;
  show(data.updateStatus);
  const last = data.updateStatus?.checked;
  const next = alarms.filter(a=>['assistant.updates','assistant.updates.retry'].includes(a.name))
    .sort((a,b)=>a.scheduledTime-b.scheduledTime)[0];
  const rows = [last ? 'ბოლო შემოწმება: ' + formatTime.format(last) : 'ჯერ არ შემოწმებულა'];
  if (auto.checked) rows.push(next ? 'შემდეგი შემოწმება: ' + formatTime.format(next.scheduledTime) : 'შემოწმება არ არის დაგეგმილი');
  schedule.textContent = rows.join('\n');
}
refresh();
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && (changes.autoUpdate || changes.updateStatus)) refresh();
});
auto.onchange = async () => {
  auto.disabled = true;
  try { await chrome.runtime.sendMessage({ type: 'assistant.auto', enabled: auto.checked }); }
  finally { auto.disabled = false; await refresh(); }
};
check.onclick = async () => {
  check.disabled = true;
  statusText.textContent = 'მოწმდება…';
  try { await chrome.runtime.sendMessage({ type: 'assistant.update' }); await refresh(); }
  catch { show({ state: 'error' }); }
  finally { check.disabled = false; }
};
