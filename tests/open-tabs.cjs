// Vhome-Assistant | Copyright (C) 2026 Virtual Home (Vhome.ge)
// SPDX-License-Identifier: GPL-3.0-only
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require('playwright');

async function run() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vhome-open-tabs-'));
  let context;
  try {
    fs.cpSync(path.resolve(__dirname, '../extension'), dir, { recursive: true });
    const file = path.join(dir, 'manifest.json');
    const manifest = JSON.parse(fs.readFileSync(file, 'utf8'));
    const next = '9.9.9';
    context = await chromium.launchPersistentContext('', {
      channel: 'chromium', headless: true, ignoreDefaultArgs: ['--disable-extensions'],
      args: ['--load-extension=' + dir]
    });
    context.setDefaultTimeout(10000);
    // Like Setup, use developer mode only in this disposable Chrome for Testing profile.
    const settings = context.pages()[0];
    await settings.goto('chrome://extensions/');
    const toggle = settings.locator('#devMode');
    if (await toggle.getAttribute('aria-pressed') !== 'true') await toggle.click();
    const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
    const tabs = [];
    for (const url of ['https://vhome.ge/upload', 'https://korter.ge/property/create',
      'https://statements.myhome.ge/ka/statement/create', 'https://home.ss.ge/ka/udzravi-qoneba/create']) {
      const page = await context.newPage();
      await page.route('**/*', r => r.fulfill({contentType:'text/html', body:'<textarea></textarea>'}));
      await page.goto(url);
      const panel = page.locator('[data-ssla-panel-behavior]');
      assert.equal(await panel.locator('strong').textContent(), manifest.name);
      await page.locator('textarea').fill('unsaved: ' + url);
      await page.evaluate(() => { window.originalForm = document.querySelector('textarea'); });
      tabs.push({page, panel, url});
    }
    // Stand in for the native helper's file swap, leaving browser reload and
    // script injection real. Do not touch the user's installed files or host.
    fs.writeFileSync(file, JSON.stringify({...manifest, version:next, name:'Vhome-Assistant-'+next}));
    await worker.evaluate(version => {
      chrome.runtime.sendNativeMessage = async () => ({state:'reload', version});
    }, next);
    await settings.goto(worker.url().replace('background.js','popup.html'));
    await settings.locator('#check').click();
    for (const {page,panel,url} of tabs) {
      await panel.locator('strong').filter({hasText:next}).waitFor();
      assert.equal(await panel.count(), 1);
      assert.ok(await page.evaluate(() => window.originalForm === document.querySelector('textarea')));
      assert.equal(await page.locator('textarea').inputValue(), 'unsaved: ' + url);
      await page.bringToFront();
      const status = panel.locator('pre');
      const original = await status.innerText();
      await panel.locator('button[id$="-preview"]').click();
      await page.waitForFunction(text => document.querySelector('[data-ssla-panel-behavior] pre').innerText !== text, original);
      console.log('PASS open tab retained form and working preview:', url);
    }
  } finally {
    await context?.close();
    fs.rmSync(dir, {recursive:true, force:true});
  }
}
run().catch(err => { console.error(err); process.exitCode = 1; });
