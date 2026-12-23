// Vhome-Assistant | Copyright (C) 2026 Virtual Home (Vhome.ge)
// SPDX-License-Identifier: GPL-3.0-only
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require('playwright');

async function run() {
  const packed = process.argv[2] === '--packed';
  const [liveDir, expectedId, from, to] = packed ? [] : process.argv.slice(2);
  const dir = liveDir || fs.mkdtempSync(path.join(os.tmpdir(), 'vhome-open-tabs-'));
  let context;
  try {
    if (packed) {
      const source = require('../extension/manifest.json');
      const zip = path.resolve(__dirname, '../dist', source.name + '.zip');
      require('node:child_process').execFileSync('pwsh', ['-NoProfile','-Command',
        'Expand-Archive -LiteralPath $env:TEST_ZIP -DestinationPath $env:TEST_EXTENSION'], {
        windowsHide:true, env:{...process.env, TEST_ZIP:zip, TEST_EXTENSION:dir}
      });
      assert.ok(fs.existsSync(path.join(dir, 'content.js')));
      assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8')).version, source.version);
    } else if (!liveDir) fs.cpSync(path.resolve(__dirname, '../extension'), dir, { recursive: true });
    const file = path.join(dir, 'manifest.json');
    const manifest = JSON.parse(fs.readFileSync(file, 'utf8'));
    const next = to || '9.9.9';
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
    if (liveDir) {
      assert.equal(manifest.version, from);
      assert.equal(new URL(worker.url()).hostname, expectedId);
      const alarm = await worker.evaluate(() => chrome.alarms.get('assistant.updates'));
      assert.equal(alarm.periodInMinutes, 360);
      console.log('Waiting for automatic check in seconds:', Math.round((alarm.scheduledTime-Date.now())/1000));
      context.setDefaultTimeout(190000);
    } else {
      fs.writeFileSync(file, JSON.stringify({...manifest, version:next, name:'Vhome-Assistant-'+next}));
      await worker.evaluate(version => {
        chrome.runtime.sendNativeMessage = async () => ({state:'reload', version});
      }, next);
      await settings.goto(worker.url().replace('background.js','popup.html'));
      const schedule = settings.locator('#schedule');
      await schedule.filter({hasText:'შემდეგი შემოწმება'}).waitFor();
      await settings.locator('#auto').uncheck();
      await schedule.filter({hasText:'შემდეგი შემოწმება'}).waitFor({state:'hidden'});
      await settings.locator('#auto').check();
      await schedule.filter({hasText:'შემდეგი შემოწმება'}).waitFor();
      console.log('PASS popup reflects the actual alarm and opt-out');
      await settings.locator('#check').click();
    }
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
    if (!liveDir) fs.rmSync(dir, {recursive:true, force:true});
  }
}
run().catch(err => { console.error(err); process.exitCode = 1; });
