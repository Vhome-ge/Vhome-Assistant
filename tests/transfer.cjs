// Vhome-Assistant | Copyright (C) 2026 Virtual Home (Vhome.ge)
// SPDX-License-Identifier: GPL-3.0-only
const assert = require('node:assert/strict');
const path = require('node:path');
const {chromium} = require('playwright');
const live = process.argv.includes('--live');
const reverse = live && process.argv.includes('--reverse');
const extension = path.resolve(__dirname, '../extension');
const id = reverse ? '33131222' : live ? '100678' : '765432';
const url = reverse ? 'https://home.ss.ge/ka/udzravi-qoneba/qiravdeba-2-otaxiani-bina-saburtaloze-33131222'
  : live ? 'https://vhome.ge/property/kiravdeba-4-otakhiani-akhali-ashenebuli-bina-vakeshi-100678'
  : 'https://vhome.ge/property/' + id;
const schema = {'@type':'RealEstateListing',url,offers:{price:132000,priceCurrency:'USD'},numberOfRooms:3,
  image:['https://media.vhome.ge/vrgeorgia/properties/sample.jpg']};

async function run() {
  const context = await chromium.launchPersistentContext('', {
    channel:'chromium',headless:true,serviceWorkers:'block',ignoreDefaultArgs:['--disable-extensions'],
    args:['--load-extension='+extension]
  });
  try {
    context.setDefaultTimeout(13000);
    await context.route('**/*',route=>{
      const req = route.request();
      if (!['GET','HEAD'].includes(req.method())) return route.abort();
      if (live) return route.continue();
      if (!req.isNavigationRequest()) return route.abort();
      const body = req.url() === url ? '<main><h1>იყიდება ბინა</h1>ID: '+id+'</main>'+
        '<script type="application/ld+json">'+JSON.stringify(schema)+'</script>' : '<textarea placeholder="Description">unchanged</textarea>';
      return route.fulfill({contentType:'text/html; charset=utf-8',body});
    });
    const source = await context.newPage();
    const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
    // An extension-created tab can start navigating before Playwright attaches
    // request interception. Defer only that navigation for the offline test.
    if (!live) await worker.evaluate(()=>{
      const create = chrome.tabs.create.bind(chrome.tabs);
      self.targets=[];
      chrome.tabs.create = options => {
        self.targets.push(options.url);
        return create({...options,url:'about:blank#'+self.targets.length});
      };
    });
    await source.goto(url,{waitUntil:'domcontentloaded'});
    if (live) await source.waitForFunction(id=>document.body.innerText.includes(id),id);
    await source.locator(reverse?'#ssla-extract':'#kvla-extract').click();
    const row = source.locator('[data-form-links]');
    const opened = [];
    context.on('page',p=>opened.push(p));
    const destination = reverse ? 'VHome' : 'SS';
    await row.getByRole('button',{name:live?destination:'ყველა',exact:true}).click();
    await row.getByText(/გაიხსნა/).waitFor();
    const urls = ['https://home.ss.ge/ka/udzravi-qoneba/create',
      'https://statements.myhome.ge/ka/statement/create?referrer=myhome','https://korter.ge/property/create'];
    const tabs = [];
    if (reverse) urls.splice(0,urls.length,'https://vhome.ge/upload');
    else if (live) urls.splice(1);
    else assert.deepEqual(await worker.evaluate(()=>self.targets),urls);
    if (opened.length < urls.length) await context.waitForEvent('page',()=>opened.length>=urls.length);
    for (const page of opened) {
      if (live) await page.waitForURL(/^https:/,{waitUntil:'domcontentloaded'});
      else {
        await page.waitForURL(/^about:blank#\d/);
        await page.goto(urls[Number(new URL(page.url()).hash.slice(1))-1]);
      }
    }
    assert.equal(opened.length,urls.length);
    for (const target of urls) {
      const page = opened.find(p=>p.url()===target);
      assert.ok(page,'Missing tab '+target);
      const panel = page.locator('[data-ssla-panel-behavior]');
      await panel.locator('button[id$="-preview"]').click();
      await panel.locator('pre').filter({hasText:id}).waitFor();
      tabs.push({page,panel});
      console.log('PASS linked preview',target);
    }
    await worker.evaluate(async()=>{
      const key='ssListingAssistantDraft';
      const draft=(await chrome.storage.local.get(key))[key];
      await chrome.storage.local.set({[key]:{...draft,sourceListingId:'other'}});
    });
    for (const {page,panel} of tabs) {
      await panel.locator('button[id$="-preview"]').click();
      await panel.locator('pre').filter({hasText:'Draft შეიცვალა'}).waitFor();
      if (!live) {
        await panel.locator('pre').evaluate(el=>el.textContent='');
        await panel.locator('button[id$="-fill"]').click();
        await panel.locator('pre').filter({hasText:'Draft შეიცვალა'}).waitFor();
        assert.equal(await page.locator('textarea').inputValue(),'unchanged');
      }
      console.log('PASS stale draft rejected',page.url());
    }
    const count = context.pages().length;
    await row.getByRole('button',{name:destination,exact:true}).click();
    await row.getByText(/Draft შეიცვალა/).waitFor();
    assert.equal(context.pages().length,count);
    console.log('PASS stale source cannot open new tabs');
  } finally { await context.close(); }
}
run().catch(error=>{console.error(error); process.exitCode=1;});
