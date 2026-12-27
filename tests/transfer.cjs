// Vhome-Assistant | Copyright (C) 2026 Virtual Home (Vhome.ge)
// SPDX-License-Identifier: GPL-3.0-only
const assert = require('node:assert/strict');
const path = require('node:path');
const {chromium} = require('playwright');
const live = process.argv.includes('--live');
const reverse = live && process.argv.includes('--reverse');
const extension = path.resolve(__dirname, '../extension');
const id = reverse ? '36867789' : live ? '100678' : '765432';
const url = reverse ? 'https://home.ss.ge/ka/udzravi-qoneba/qiravdeba-dghiurad-2-otaxiani-bina-varketilshi-36867789'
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
    context.setDefaultTimeout(live ? 30000 : 13000);
    await context.route('**/*',route=>{
      const req = route.request();
      if (!['GET','HEAD'].includes(req.method())) return route.abort();
      if (live) return route.continue();
      if (!req.isNavigationRequest()) return route.abort();
      const body = req.url() === url ? '<main><h1>იყიდება ბინა</h1>ID: '+id+'</main>'+
        '<script type="application/ld+json">'+JSON.stringify(schema)+'</script>' :
        '<main><input name="totalArea"><input id="externalId"><textarea placeholder="Description">unchanged</textarea>'+
        '<section><h3>უძრავი ქონების ტიპი</h3><button>ბინა</button></section><section><h3>გარიგების ტიპი</h3><button>იყიდება</button></section></main>';
      return route.fulfill({contentType:'text/html; charset=utf-8',body});
    });
    const source = await context.newPage();
    const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
    // An extension-created tab can start navigating before Playwright attaches
    // request interception. Defer only that navigation for the offline test.
    if (!live) await worker.evaluate(()=>{
      const fetchImage=self.fetch;
      self.fetch=(url,opts)=>String(url).startsWith('https://media.vhome.ge/') ?
        Promise.resolve(new Response(null,{status:404})) : fetchImage(url,opts);
      const update = chrome.tabs.update.bind(chrome.tabs);
      self.targets=[];
      chrome.tabs.update = (id,options) => {
        self.targets.push(options.url);
        return update(id,{...options,url:'about:blank#'+self.targets.length});
      };
    });
    await source.goto(url,{waitUntil:'domcontentloaded'});
    if (live) {
      await source.waitForFunction(id=>document.body.innerText.includes(id),id);
      // The public sites can replace the entire initial page during hydration.
      await source.waitForLoadState('load');
    }
    await source.locator(reverse?'#ssla-extract':'#kvla-extract').click();
    const row = source.locator('[data-form-links]');
    const opened = [];
    context.on('page',p=>opened.push(p));
    const destination = reverse ? 'VHome' : 'SS';
    const optIn = !live && process.argv.includes('--replace');
    const consent = row.locator('[data-replace-existing]');
    assert.equal(await consent.isChecked(),false);
    if(optIn) {
      await consent.check();
      await source.reload();
      await source.locator('#kvla-extract').click();
      await source.waitForFunction(()=>document.querySelector('[data-replace-existing]')?.checked);
      console.log('PASS replacement preference restored after reload');
    }
    if (!live) {
      await source.evaluate(()=>history.pushState({},'', '/property/different-123456'));
      await row.getByRole('button',{name:'ყველას შევსება',exact:true}).click();
      await row.getByText(/გვერდი არ ემთხვევა/).waitFor();
      assert.equal(opened.length,0);
      assert.equal(await row.locator('[aria-busy="true"]').count(),0);
      await source.evaluate(url=>history.replaceState({},'',url),url);
      console.log('PASS wrong page does not launch or block the controls');
    }
    await row.getByRole('button',{name:live?destination:'ყველას შევსება',exact:true}).click();
    if (live) await row.getByText(/გაიხსნა/).waitFor();
    else await row.locator('button[data-fill-state="opening"]').first().waitFor();
    const urls = ['https://home.ss.ge/ka/udzravi-qoneba/create',
      'https://statements.myhome.ge/ka/statement/create?referrer=myhome','https://korter.ge/property/create'];
    const tabs = [];
    if (reverse) urls.splice(0,urls.length,'https://vhome.ge/upload');
    else if (live) urls.splice(1);
    else {
      if (opened.length < urls.length) await context.waitForEvent('page',()=>opened.length>=urls.length);
      await Promise.all(opened.map(p=>p.waitForURL(/^about:blank#\d/)));
      assert.deepEqual(await worker.evaluate(()=>self.targets),urls);
      const flags=await worker.evaluate(async()=>Object.values(await chrome.storage.session.get(null))
        .filter(ref=>ref?.batch && ref.site).map(ref=>ref.replaceExisting));
      assert.deepEqual(flags,[optIn,optIn,optIn]);
      assert.equal(await consent.isChecked(),optIn);
      console.log('PASS retained replacement preference:',optIn);
      assert.equal(await row.locator('button[data-fill-state="success"]').count(),0);
    }
    if (opened.length < urls.length) await context.waitForEvent('page',()=>opened.length>=urls.length);
    for (const page of opened) {
      if (live) await page.waitForURL(/^https:/,{waitUntil:'load'});
      else {
        await page.waitForURL(/^about:blank#\d/);
        await page.goto(urls[Number(new URL(page.url()).hash.slice(1))-1]);
      }
    }
    assert.equal(opened.length,urls.length);
    if(!live) {
      await row.locator('button[data-fill-state=occupied]').nth(2).waitFor();
      assert.equal(await row.locator('button[aria-busy=true]').count(),0);
      assert.equal(await row.locator('button[data-fill-state=success]').count(),0);
      console.log('PASS all three occupied forms report to the source without showing success');
      // Exercise the indicator independently of portal validation. Replayed
      // messages from another batch must not turn these buttons green.
      const simulate=async(site,state,stale=false)=>worker.evaluate(async({site,state,stale})=>{
        const entry=Object.values(await chrome.storage.session.get(null)).find(ref=>ref?.batch&&ref.site===site);
        await chrome.tabs.sendMessage(entry.originTab,{
          type:'VHOME_FILL_PROGRESS',site,state,batch:stale?'stale':entry.batch
        },{frameId:0});
      },{site,state,stale});
      const all=row.getByRole('button',{name:'ყველას შევსება',exact:true});
      await simulate('ss.ge','success',true);
      assert.equal(await row.locator('[data-fill-state=success]').count(),0);
      await simulate('ss.ge','success');
      await simulate('myhome.ge','success');
      assert.equal(await all.getAttribute('data-fill-state'),'warning');
      await simulate('korter.ge','filling');
      await simulate('korter.ge','photos');
      await row.getByText(/ფოტოების შემოწმება/).waitFor();
      await simulate('korter.ge','verifying');
      await row.getByText(/ველების გადამოწმება/).waitFor();
      assert.equal(await all.getAttribute('aria-busy'),'true');
      assert.equal(await all.locator('i').isVisible(),true);
      await simulate('korter.ge','error');
      assert.equal(await all.getAttribute('data-fill-state'),'error');
      assert.equal(await all.evaluate(el=>el.style.backgroundColor),'rgb(220, 38, 38)');
      await simulate('korter.ge','warning');
      await simulate('korter.ge','photos');
      assert.equal(await all.getAttribute('data-fill-state'),'warning');
      assert.equal(await all.evaluate(el=>el.style.backgroundColor),'rgb(251, 191, 36)');
      assert.equal(await all.locator('i').isVisible(),false);
      await simulate('korter.ge','success');
      assert.equal(await row.locator('button[data-fill-state=success]').count(),4);
      assert.equal(await all.locator('i').isVisible(),false);
      assert.equal(await all.evaluate(el=>el.style.backgroundColor),'rgb(22, 163, 74)');
      if(optIn) {
        await consent.uncheck();
        assert.equal(await worker.evaluate(async()=>(await chrome.storage.local.get('vhome.replaceExisting'))['vhome.replaceExisting']),false);
      }
      console.log('PASS simulated stale, partial, busy, failed and successful indicators');
    }
    for (const target of urls) {
      const page = opened.find(p=>p.url()===target);
      assert.ok(page,'Missing tab '+target);
      const panel = page.locator('[data-ssla-panel-behavior]');
      if(!live) {
        await page.waitForFunction(()=>document.querySelector('[data-ssla-panel-behavior] pre')?.innerText.includes('ფორმა'));
        assert.equal(await page.locator('textarea').inputValue(),'unchanged');
      }
      await panel.locator('button[id$="-preview"]').click();
      await panel.locator('pre').filter({hasText:id}).waitFor();
      tabs.push({page,panel});
      console.log('PASS linked preview',target);
    }
    const progress = row.locator('[data-photo-cache]:not([data-photo-cache="loading"])');
    await progress.waitFor({timeout:60000});
    console.log('Gallery:',await progress.innerText());
    if (live) {
      assert.equal(await progress.getAttribute('data-photo-cache'),'ready');
      const result=await worker.evaluate(async target=>{
        const [tab]=await chrome.tabs.query({url:target});
        const draft=(await chrome.storage.local.get('ssListingAssistantDraft')).ssListingAssistantDraft;
        const original=self.fetch;
        let downloads=0;
        self.fetch=(url,options)=>{
          if (!draft.images.includes(url)) return original(url,options);
          downloads++;
          throw Error('Unexpected second download');
        };
        try {
          const [run]=await chrome.scripting.executeScript({target:{tabId:tab.id}, args:[draft.images],
            func:async images=>{
              const start=performance.now();
              const {files}=await window.__SSLA_PHOTOS.prepareFiles({},images);
              return {count:files?.length,ms:Math.round(performance.now()-start)};
            }});
          return {...run.result,downloads,total:draft.images.length};
        } finally {self.fetch=original;}
      },urls[0]);
      assert.equal(result.downloads,0);
      assert.ok(result.total>0);
      assert.equal(result.count,result.total);
      console.log('PASS prepared from RAM only',result);
    } else {
      assert.equal(await progress.getAttribute('data-photo-cache'),'partial');
      await worker.evaluate(async()=>{
        const key='ssListingAssistantDraft';
        const draft=(await chrome.storage.local.get(key))[key];
        await chrome.storage.local.set({[key]:null,ssListingAssistantClearedAt:Date.now()});
        draft.raw.extractedAt=new Date(Date.now()+1).toISOString();
        draft.title='Refreshed listing';
        await chrome.storage.local.set({[key]:draft});
      });
      for(const {page,panel} of tabs) {
        await page.reload();
        await panel.locator('button[id$="-preview"]').click();
        await panel.locator('pre').filter({hasText:'Refreshed listing'}).waitFor();
        assert.equal(await panel.locator('[data-relink]').count(),0);
        console.log('PASS same listing after clear, recapture and reload',page.url());
      }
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
        await panel.locator('button[data-relink]').click();
        await panel.locator('pre').filter({hasText:'მიბმულია #other'}).waitFor();
        await page.reload();
        await panel.locator('button[id$="-preview"]').click();
        await panel.locator('pre').filter({hasText:'Refreshed listing'}).waitFor();
        assert.equal(await page.locator('textarea').inputValue(),'unchanged');
        console.log('PASS explicit relink retained after reload, no implicit fill');
      }
      console.log('PASS stale draft rejected',page.url());
    }
    const count = context.pages().length;
    await row.getByText(/Draft შეიცვალა/).waitFor();
    assert.equal(await row.getByRole('button',{name:destination,exact:true}).isDisabled(),true);
    assert.equal(context.pages().length,count);
    console.log('PASS stale source cannot open new tabs');
  } finally { await context.close(); }
}
run().catch(error=>{console.error(error); process.exitCode=1;});
