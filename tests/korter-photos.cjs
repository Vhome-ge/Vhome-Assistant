// Vhome-Assistant | Copyright (C) 2026 Virtual Home (Vhome.ge)
// SPDX-License-Identifier: GPL-3.0-only
// Disposable extension profile. The destination is always a local test double.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const live = process.argv.includes('--live');
const source = 'https://vhome.ge/property/kiravdeba-4-otakhiani-akhali-ashenebuli-bina-vakeshi-100678';
const target = 'https://korter.ge/property/create';

async function run() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vhome-photos-'));
  let context;
  try {
    fs.cpSync(path.resolve(__dirname, '../extension'), dir, {recursive:true});
    const file = path.join(dir,'content/korter-photos.js');
    const hook = '  function korterPhotoWarnings()';
    const harness = async () => {
      const listing = (await chrome.storage.local.get('ssListingAssistantDraft')).ssListingAssistantDraft;
      const filled = [], skipped = [];
      await setImages(listing, filled, skipped, {max:30});
      document.body.dataset.result = JSON.stringify({filled,skipped});
    };
    fs.writeFileSync(file, fs.readFileSync(file,'utf8').replace(hook,
      "  document.addEventListener('photo-test', " + harness.toString() + ');\n' + hook));
    context = await chromium.launchPersistentContext('', {
      channel:'chromium',headless:true,ignoreDefaultArgs:['--disable-extensions'],
      args:['--load-extension=' + dir]
    });
    context.setDefaultTimeout(15000);
    const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
    const page = await context.newPage();
    const html = live ? await (await fetch(source)).text() : '';
    await page.route('**/*', route => {
      const url = route.request().url();
      if (url === source) return route.fulfill({contentType:'text/html; charset=utf-8',
        headers:{'content-security-policy':"default-src 'none'"},body:html});
      if (url === target) return route.fulfill({contentType:'text/html', body:
        '<input id="externalId" value="100678"><input type="file" multiple accept="image/jpeg,image/png"><section></section>'});
      if (url.startsWith('https://new-cdn.korter.ge/photo/')) return route.fulfill({
        contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="50" height="40"/>'});
      return route.abort();
    });
    if (live) {
      await page.goto(source);
      // Move the streamed Next.js gallery into main without executing remote scripts.
      await page.evaluate(()=>{
        const segment = document.querySelector('img[alt="Photo 1"]')?.closest('div[hidden][id]');
        if (segment) document.querySelector('main').append(...segment.childNodes);
      });
      await page.locator('#kvla-extract').click();
      await page.locator('[data-photo-cache]:not([data-photo-cache="loading"])').waitFor({timeout:60000});
      await page.waitForFunction(()=>document.querySelector('#kv-listing-assistant')?.innerText.includes('Draft შენახულია'));
      const draft = await worker.evaluate(async ()=>(await chrome.storage.local.get('ssListingAssistantDraft')).ssListingAssistantDraft);
      console.log('Source',draft.sourceListingId,draft.images.length,'photos,',Object.keys(draft.raw.photoRetries||{}).length,'fallbacks',draft.images[0]);
      assert.equal(draft.images.length,15);
      if (!draft.images.every(url=>url.includes('/wm/v3/'))) assert.equal(Object.keys(draft.raw.photoRetries||{}).length,15);
      assert(draft.images.every(url=>url.startsWith('https://media.vhome.ge/vrgeorgia/wm/')));
    }
    async function transfer(mode) {
      await page.goto(target);
      await page.locator('#kvla-fill').waitFor();
      const start = Date.now();
      await page.evaluate(mode=>{
        window.files = [];
        window.batches = [];
        document.addEventListener('change',async event=>{
          const previews = document.querySelectorAll('[data-is-upload-error]').length;
          window.batches.push([window.files.length, previews, event.target.files.length]);
          for (const file of event.target.files) {
            if (mode==='late' && file.name==='10.jpg') await new Promise(resolve=>setTimeout(resolve,32000));
            const bitmap = await createImageBitmap(file);
            window.files.push([file.name,bitmap.width,bitmap.height,file.type]);
            bitmap.close();
            const card = document.createElement('div');
            card.dataset.isUploadError = 'false';
            const img = document.createElement('img');
            if (mode==='late' && file.name==='14.jpg') {
              img.loading='lazy';
              img.style.cssText='position:absolute;top:30000px;width:60px;height:40px';
            }
            img.src = 'https://new-cdn.korter.ge/photo/'+file.name;
            card.append(img);
            document.querySelector('section').append(card);
          }
        });
        document.dispatchEvent(new Event('photo-test'));
      },mode);
      await page.waitForFunction(()=>document.body.dataset.result,null,{timeout:110000});
      if(mode==='late') {
        assert.deepEqual(await page.evaluate(()=>window.batches),[[0,0,5],[5,5,5],[10,10,5]]);
        assert.equal(await page.locator('img[loading="eager"]').count(),1);
      }
      const result = await page.evaluate(()=>({...JSON.parse(document.body.dataset.result),files:window.files}));
      console.log(Date.now()-start,'ms',result.files.length,'photos',result.filled,result.skipped);
      return result;
    }
    // Only the worker can reach the media CDN. Exercise its real message,
    // timeout, base64 and conversion paths even in the offline cases.
    await worker.evaluate(()=>{
      const network = self.fetch.bind(self);
      self.fetch = async (url,init)=>{
        if (typeof url !== 'string' || !/^https:\/\/(?:media\.vhome\.ge|vrgeorgia-api\.onrender\.com)\//.test(url)) return network(url,init);
        const fallback = url.startsWith('https://vrgeorgia-api.');
        const i = fallback ? Number(new URL(url).searchParams.get('url').match(/test-(\d+)/)?.[1]) : self.photos.indexOf(url);
        const n = self.calls[i] = (self.calls[i]||0)+1;
        if (fallback) self.backups++;
        if (self.mode==='live') return network(url,init);
        if (self.mode==='live-fallback') {
          if (url.includes('/wm/v2/') && self.photos.includes(url.replace('/wm/v2/','/wm/v3/'))) {
            self.backups++;
            return network(url,init);
          }
          return fallback ? network(url,init) : new Response(null,{status:404});
        }
        if (self.mode==='fresh' && Date.now()-self.posted < 42000) return new Response(null,{status:404});
        if (self.mode==='outage' || (self.mode==='missing' && i===2)) return new Response(null,{status:503});
        if (self.mode==='timeout' && i===0 && n===1) {
          return new Promise((_,reject)=>init.signal.addEventListener('abort',()=>reject(init.signal.reason)));
        }
        if (self.mode==='wrong-key' && i===1 && n===1) return new Response(null,{status:404});
        if (self.mode==='corrupt' && i===3) return new Response('invalid',{headers:{'Content-Type':'image/webp'}});
        if (self.mode==='mixed' && n===1 && i%2===0) return new Response(null,{status:404});
        if (self.mode==='mixed' && i===4 && n===2) return new Response(null,{status:502});
        await new Promise(resolve=>setTimeout(resolve, (3-i%4)*20));
        const canvas = new OffscreenCanvas(60+i,40);
        canvas.getContext('2d').fillRect(0,0,60+i,40);
        const blob = await canvas.convertToBlob({type:'image/webp'});
        return new Response(blob,{headers:{'Content-Type':'image/webp; charset=binary'}});
      };
    });
    for (const mode of live ? ['live','live-fallback'] : ['late','fresh','mixed','wrong-key','timeout','missing','outage','corrupt','clean']) {
      console.log('Case:', mode);
      await worker.evaluate(async mode=>{
        self.mode=mode;
        self.calls={};
        self.backups=0;
        if (mode.startsWith('live')) {
          self.photos = (await chrome.storage.local.get('ssListingAssistantDraft')).ssListingAssistantDraft.images;
          await chrome.storage.local.set({ssListingAssistantClearedAt:Date.now()});
          return;
        }
        const photoRetries={};
        self.photos=[];
        for(let i=0;i<15;i++) {
          const origin='https://media.vhome.ge/vrgeorgia/properties/test-'+i+'.jpg';
          const hash=await crypto.subtle.digest('SHA-1',new TextEncoder().encode(origin));
          const key=Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join('');
          self.photos.push('https://media.vhome.ge/vrgeorgia/wm/v2/'+key+'.webp');
          photoRetries['wm/'+key]=mode==='wrong-key' && i===1 ? origin.replace('test-1','test-4') : origin;
        }
        self.posted = Date.now();
        const postedAt = mode==='fresh' ? new Date(self.posted).toISOString() : '';
        await chrome.storage.local.set({ssListingAssistantDraft:{source:'vhome.ge',sourceListingId:'100678',images:self.photos,raw:{photoRetries,fixture:mode,postedAt}}});
      },mode);
      const result=await transfer(mode);
      const {calls,backups}=await worker.evaluate(()=>({calls:self.calls,backups:self.backups}));
      if (mode==='missing'||mode==='outage'||mode==='corrupt') {
        assert.equal(result.files.length,0);
        assert.equal(result.filled.length,0);
        assert.match(result.skipped.join(),mode==='corrupt'?/4: image format/:mode==='missing'?/3: HTTP 503/:/0\/15/);
        await worker.evaluate(()=>{self.calls={};self.mode='clean';});
        await page.locator('#kvla-photo-retry').waitFor();
        if (mode==='corrupt') await page.locator('#externalId').fill('100777');
        if (mode==='outage') await page.evaluate(()=>{
          const item=document.createElement('div');
          item.dataset.isUploadError='false';
          document.querySelector('section').append(item);
        });
        await page.locator('#kvla-photo-retry').click();
        if (mode==='missing') {
          await page.locator('#kvla-status').filter({hasText:'ფოტოები (15)'}).waitFor();
          assert.deepEqual(await worker.evaluate(()=>self.calls),{2:1});
          const widths=await page.evaluate(()=>window.files.map(f=>f[1]));
          assert.deepEqual(widths,Array.from({length:15},(_,i)=>60+i));
          console.log('Recovered 15 in order, only photo 3 re-requested');
        } else {
          await page.locator('#kvla-status').filter({hasText:'ფოტოები არ გაგზავნილა'}).waitFor();
          assert.deepEqual(await worker.evaluate(()=>self.calls),{});
          assert.equal(await page.evaluate(()=>window.files.length),0);
          console.log('Blocked retry after draft or gallery change');
        }
        continue;
      }
      assert.equal(result.files.length,15);
      if(mode==='fresh') assert(backups>=15 && backups<30,'only one probe per retry round');
      assert.equal(result.skipped.length,0);
      assert(result.files.every((f,i)=>f[0]===String(i+1).padStart(2,'0')+'.jpg' && f[1]>0 && f[2]>0 && f[3]==='image/jpeg'));
      if (!live) assert(result.files.every((f,i)=>f[1]===60+i));
      if (mode==='live-fallback') assert.equal(backups,15);
      if (mode==='wrong-key') assert.equal(backups,0);
      if (mode==='timeout') assert.equal(backups,1);
      if (mode==='clean') {
        // Exercise the real worker and isolated content scripts across three origins.
        for (const url of ['https://home.ss.ge/ka/udzravi-qoneba/create','https://statements.myhome.ge/ka/statement/create']) {
          const tab=await context.newPage();
          await tab.route('**/*',r=>r.request().url()===url ? r.fulfill({contentType:'text/html',body:'<main></main>'}) : r.abort());
          await tab.goto(url);
          await tab.locator('[data-ssla-panel-behavior]').waitFor();
          const read=limit=>worker.evaluate(async({url,limit})=>{
            const [page]=await chrome.tabs.query({url});
            const [result]=await chrome.scripting.executeScript({
              target:{tabId:page.id},args:[self.photos.slice(0,limit)],
              func:async urls=>{
                const {files}=await window.__SSLA_PHOTOS.prepareFiles({},urls);
                return Promise.all(files.map(async f=>{
                  const bitmap=await createImageBitmap(f);
                  const width=bitmap.width;
                  bitmap.close();
                  return width;
                }));
              }
            });
            return result.result;
          },{url,limit});
          assert.deepEqual(await read(15),Array.from({length:15},(_,i)=>60+i));
          assert.deepEqual(await worker.evaluate(()=>self.calls),calls);
          if(url.includes('myhome')) {
            await worker.evaluate(()=>chrome.storage.local.remove('ssListingAssistantDraft'));
            assert.deepEqual(await read(1),[60]);
            assert.equal(await worker.evaluate(()=>self.calls[0]),2);
          }
          await tab.close();
        }
        console.log('PASS 15 photos shared with SS and MyHome, original order, cache cleared on draft deletion');
      }
      if (mode==='mixed') {
        assert.equal(backups,8);
        assert.equal(calls[4],3);
        assert.equal(calls[3],1);
      }
    }
  } finally {
    await context?.close();
    fs.rmSync(dir,{recursive:true,force:true});
  }
}
run().catch(error=>{console.error(error);process.exitCode=1;});
