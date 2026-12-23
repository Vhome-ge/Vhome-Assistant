// Vhome-Assistant | Copyright (C) 2026 Virtual Home (Vhome.ge)
// SPDX-License-Identifier: GPL-3.0-only
// Opt-in production read test. --ss-form additionally attempts local filling
// on the live SS page with outbound mutations blocked in a disposable profile.
const {chromium} = require('playwright');
const path = require('node:path');
const assert = require('node:assert/strict');
const extension = path.resolve(__dirname,'../extension');
const version = require('../extension/manifest.json').version;
const ssForm=process.argv.includes('--ss-form');
const requestedId=process.argv[process.argv.indexOf('--ss-form')+1] || '100588';
const sources = [
  ['vhome.ge','kvla','https://vhome.ge/property/iyideba-1-otakhiani-bina-ortachalashi-100588'],
  ['vhome.ge','kvla','https://vhome.ge/property/kiravdeba-4-otakhiani-akhali-ashenebuli-bina-vakeshi-100678'],
  ['vhome.ge','kvla','https://vhome.ge/property/iyideba-5-otakhiani-akhali-ashenebuli-bina-100675'],
  ['korter.ge','kvla','https://korter.ge/binebis-yidva-gayidva-tbilisi/figurebi-jikiaze/895805'],
  ['myhome.ge','mhla','https://www.myhome.ge/udzravi-qoneba/iyideba-3-otaxiani-axali-ashenebuli-bina-veraze-25956395/'],
  ['ss.ge','ssla','https://home.ss.ge/ka/udzravi-qoneba/qiravdeba-2-otaxiani-bina-saburtaloze-33131222']
];
const targets = [
  ['kvla','https://korter.ge/property/create'],
  ['ssla','https://home.ss.ge/ka/udzravi-qoneba/create'],
  ['mhla','https://statements.myhome.ge/ka/statement/create?referrer=myhome'],
  ['kvla','https://vhome.ge/upload']
];
async function run(){
  const context=await chromium.launchPersistentContext('',{
    channel:'chromium',headless:true,serviceWorkers:'block',ignoreDefaultArgs:['--disable-extensions'],
    args:['--load-extension='+extension]
  });
  try {
    context.setDefaultTimeout(12000);
    const worker=context.serviceWorkers()[0]||await context.waitForEvent('serviceworker');
    const current=()=>worker.evaluate(async()=>(await chrome.storage.local.get('ssListingAssistantDraft')).ssListingAssistantDraft);
    const results=[];
    async function check(url,action){
      const page=await context.newPage();
      try {
        const response=await page.goto(url,{waitUntil:'domcontentloaded',timeout:30000});
        if (!response.ok()) {
          throw Error('HTTP '+response.status()+' '+(await page.title()).slice(0,65));
        }
        await page.locator('[data-ssla-panel-behavior] strong').filter({hasText:version}).waitFor();
        await action(page);
        results.push(true);
      } catch(error) {
        console.error('FAIL',url,error.message.slice(0,210));
        results.push(false);
      } finally { await page.close(); }
    }
    for(const [site,prefix,url] of ssForm ? sources.filter(([site,,url])=>site==='vhome.ge' && url.endsWith('-'+requestedId)) : sources) await check(url,async page=>{
      const id=url.match(/(\d+)\/?$/)[1];
      await page.waitForFunction(id=>document.body.innerText.includes(id),id);
      await page.locator('#'+prefix+'-extract').click();
      await page.waitForFunction(prefix=>/Draft შენახულია|შეცდომა:/.test(document.querySelector('#'+prefix+'-status')?.innerText),prefix);
      const data=await current();
      if (String(data?.sourceListingId)!==id) throw Error((await page.locator('#'+prefix+'-status').innerText()).slice(0,150));
      assert.equal(data.source,site);
      if(site==='vhome.ge' && id==='100678') {
        assert.equal(data.address.ssStreet,'თამარაშვილის ქ. (ვაკე)');
        assert.equal(data.address.houseNumber,'13ო');
      }
      const body=await page.evaluate(()=>{
        const panel=document.querySelector('[data-ssla-panel-behavior]');
        const style=panel.style.cssText;
        panel.style.setProperty('display','none','important');
        try { return document.body.innerText; }
        finally { panel.style.cssText=style; }
      });
      const count=data.images.length;
      console.log('Extract',site,id,[data.priceUsd,data.houseAreaM2,data.rooms,data.bedrooms,data.floor,data.totalFloors],data.street,data.houseNumber,count);
      assert(count && new Set(data.images).size===count,'missing or duplicate photos');
      assert(data.priceUsd>0 && data.houseAreaM2>0 && data.rooms>0,'missing price/area/rooms');
      assert(body.includes(String(data.houseAreaM2)),'area not on page');
      const prices=body.replace(/(\d)[, \u00a0](?=\d{3}\b)/g,'$1');
      assert([data.priceUsd,data.priceGel].some(n=>n>0 && prices.includes(String(n))),'neither price found on page');
      if (site==='vhome.ge') {
        assert.equal(count,Number(body.match(/ფოტოები\s*\((\d+)\)/)?.[1]));
        assert(body.replace(/\s+/g,'').includes(data.floor+'/'+data.totalFloors),'floor mismatch');
      }
    });
    const active=await current();
    assert(active,'no live draft available');
    for(const [prefix,url] of ssForm ? targets.slice(1,2) : targets) await check(url,async page=>{
      await page.locator('#'+prefix+'-preview').click();
      await page.locator('#'+prefix+'-status').filter({hasText:active.title}).waitFor();
      const text=await page.locator('#'+prefix+'-status').innerText();
      assert(text.includes(String(active.priceUsd)) && text.includes('ფოტოები: '+active.images.length));
      console.log('Preview',new URL(page.url()).host,active.sourceListingId,active.priceUsd,active.images.length);
      if (ssForm) {
        await page.route('**/*',route=>['GET','HEAD'].includes(route.request().method()) && !route.request().isNavigationRequest()
          ? route.continue() : route.abort());
        const fill=page.locator('#ssla-fill');
        await fill.waitFor();
        const started=Date.now();
        await fill.click();
        await page.waitForFunction(()=>/დასრულდა|შეცდომა:/.test(document.querySelector('#ssla-status').innerText),null,{timeout:60000});
        console.log('SS fill through blocked upload:',Date.now()-started,'ms');
        const result=await page.locator('#ssla-status').innerText();
        const values=await page.evaluate(()=>({
          cityAndStreet:[...document.querySelectorAll('[class*="singleValue"],.select__single-value')].map(el=>el.innerText).slice(0,2),
          house:document.querySelector('input[name="house-number"]')?.value,
          usd:document.querySelector('#create-app-price label.active')?.innerText.trim().split('\n')[0],
          price:document.querySelector('#create-app-price label.active input')?.value,
          totalFloors:document.querySelector('input[name="floors"]')?.value
        }));
        console.log('SS readback',values,result.slice(0,280));
        assert.equal(await page.locator('input[name="totalArea"]').inputValue({timeout:2000}),String(active.houseAreaM2));
        assert.equal(await page.locator('input[name="floor"]').inputValue({timeout:2000}),String(active.floor));
        assert.equal(values.totalFloors,String(active.totalFloors));
        assert.equal(values.usd,'$');
        assert.equal(Number(values.price),active.priceUsd);
        if(active.address?.ssStreet) {
          assert(values.cityAndStreet.includes(active.address.ssStreet));
          assert.equal(values.house,active.address.houseNumber);
        } else assert(!values.house,'house number without a matched street');
        assert.match(result,/ფოტოები: .*0\//);
      }
      if(url==='https://vhome.ge/upload'){
        const heading=page.locator('main h3').filter({hasText:'ძირითადი ინფორმაცია'});
        if(await heading.isVisible()){
          await heading.click();
          await page.locator('main label').filter({hasText:'სათაური'}).first().waitFor();
          console.log('VHome basic fields available before category selection');
        } else console.log('VHome: form unavailable',new URL(page.url()).pathname);
      }
    });
    console.log('Live checks',results.filter(Boolean).length,'/',results.length);
    if(results.includes(false)) process.exitCode=1;
  } finally { await context.close(); }
}
run().catch(err=>{console.error(err);process.exitCode=1;});
