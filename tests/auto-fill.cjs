// Vhome-Assistant | Copyright (C) 2026 Virtual Home (Vhome.ge)
// SPDX-License-Identifier: GPL-3.0-only
// Exercise the real service worker, one-shot claims and each site's first
// action. No page or file upload in this suite goes to a remote service.
const {chromium} = require('playwright');
const assert = require('node:assert/strict');
const path = require('node:path');
const extension = path.resolve(__dirname,'../extension');
const pages = [
  ['https://vhome.ge/upload','<section><button><h3>ტიპი და გარიგება</h3></button><div><label>გარიგების ტიპი</label><button>იყიდება</button></div></section><section><button><h3>ძირითადი ინფორმაცია</h3></button><div><label>სათაური</label><input></div></section>'],
  ['https://korter.ge/property/create','<button>გარიგება</button><input name="custom.geoObjectSearch" value="თბილისი"><label>ადგილი<input name="position" value="67"></label><input id="externalId">'],
  ['https://statements.myhome.ge/ka/statement/create?referrer=myhome',
    '<section><h3>უძრავი ქონების ტიპი</h3><button>ბინა</button></section><section><h3>გარიგების ტიპი</h3><button>იყიდება</button></section>'],
  ['https://home.ss.ge/ka/udzravi-qoneba/create','<input name="totalArea"><input id="react-select-2-input">']
];
async function run() {
  const ctx=await chromium.launchPersistentContext('',{
    channel:'chromium',headless:true,serviceWorkers:'block',ignoreDefaultArgs:['--disable-extensions'],
    args:['--load-extension='+extension]
  });
  try {
    ctx.setDefaultTimeout(12000);
    let mode;
    await ctx.route('**/*',route=>{
      const target=pages.find(([url])=>url===route.request().url());
      if(!target) return route.abort();
      const account=target[0]===pages[0][0]?'<input placeholder="+995 ..." value="+995"><input placeholder="email@example.com" value="test@example.com">':'';
      const defaults=target===pages[2]?
        '<div data-test-id="add-statement-section-location" hidden>'+['latitude','longitude','duration'].map(k=>
          '<label>mainInformationSection:'+k+' <input value="1"></label>').join('')+'</div>'+
        '<div data-test-id="add-statement-section-price-and-area" hidden><label>ფასი შეთანხმებით ფილდი დამალული <input value="0"></label></div>'+
        '<div data-test-id="add-statement-contact-phone"><input value="555000000"></div>':'';
      const resetButtons=target===pages[3]
        ? '<div id="unfinished"><button id="reset">დაამატე ახალი განცხადება</button><button>გააგრძელე განთავსება</button></div>'
        : '<button type="button" id="reset">'+(target===pages[0]?'✕ ':'')+'ფორმის გასუფთავება</button>';
      const reset=mode.startsWith('replace')?resetButtons+'<button id="publish">გამოქვეყნება</button>':'';
      const gallery=reset && target===pages[1]?'<div data-is-upload-error="false"></div>':'';
      const body='<main>'+target[1]+account+defaults+reset+gallery+'<textarea>'+((mode==='occupied'||reset)?'unchanged':'')+'</textarea></main>';
      return route.fulfill({contentType:'text/html; charset=utf-8',body});
    });
    await ctx.addInitScript(()=>{
      window.actions=0;
      for(const ev of ['click','input','focusin']) document.addEventListener(ev,e=>{
        if(e.target.closest('main')) window.actions++;
      },true);
    });
    const worker=ctx.serviceWorkers()[0]||await ctx.waitForEvent('serviceworker');
    for (mode of ['occupied','stale','empty','replace','replaceAll']) {
      const tabs=[];
      for (const [url] of pages) {
        const tab=await ctx.newPage();
        await tab.bringToFront();
        await worker.evaluate(async({url,mode})=>{
          const [tab]=await chrome.tabs.query({active:true,lastFocusedWindow:true});
          const stamp='2026-06-01T00:00:00.000Z';
          const site=new URL(url).hostname.split('.').slice(-2).join('.');
          const source=site==='vhome.ge'?'ss.ge':'vhome.ge';
          const id='123456';
          await chrome.storage.local.set({ssListingAssistantDraft:{
            source,sourceListingId:id,raw:{extractedAt:stamp},images:[],propertyType:'ბინა',dealType:'იყიდება',
            rooms:2,location:'თბილისი',title:'იყიდება ბინა',priceUsd:123456,houseAreaM2:55
          }});
          await chrome.storage.session.set({['assistant.form.'+tab.id]:{
            source,site,id,stamp:mode==='stale'?'old':stamp,autoUntil:Date.now()+45000,replaceExisting:mode==='replaceAll'
          }});
        },{url,mode});
        await tab.goto(url);
        const status=tab.locator('[data-ssla-panel-behavior] pre');
        try {
          if(mode.startsWith('replace')) {
            if(mode==='replace') await tab.locator('[data-replace-draft]').waitFor();
            assert.equal(await tab.evaluate(()=>window.actions),0);
            await tab.evaluate(()=>{
              window.resets=window.publishes=0;
              document.querySelector('#publish').onclick=()=>window.publishes++;
              document.querySelector('#reset').onclick=()=>{
                window.resets++;
                document.querySelector('#unfinished')?.remove();
                document.querySelector('textarea').value='';
                const old=document.querySelector('[data-is-upload-error]');
                if(old) setTimeout(()=>old.remove(),1300);
                window.actions=0;
              };
            });
            if(mode==='replace') await tab.locator('[data-replace-draft]').click();
            await tab.waitForFunction(()=>window.actions>0);
            assert.equal(await tab.locator('[data-is-upload-error]').count(),0);
            assert.deepEqual(await tab.evaluate(()=>[window.resets,window.publishes]),[1,0]);
          } else if(mode==='empty') await tab.waitForFunction(()=>window.actions>0);
          else {
            await status.filter({hasText:mode==='occupied'?'ცარიელი არ არის':'Draft შეიცვალა'}).waitFor();
            assert.equal(await tab.evaluate(()=>window.actions),0);
            if (mode==='occupied' && [pages[2][0],pages[3][0]].includes(url)) {
              const next=ctx.waitForEvent('page');
              mode='empty';
              await tab.getByRole('button',{name:'ახალ ფორმაში შევსება #123456'}).click();
              const retry=await next;
              await retry.waitForURL(url);
              await retry.waitForFunction(()=>window.actions>0);
              assert.equal(await tab.locator('textarea').inputValue(),'unchanged');
              await retry.reload();
              tabs.push(retry);
              mode='occupied';
              console.log('PASS explicit fresh form',url);
            }
          }
        } catch(e) {
          console.error(url,mode,await status.innerText());
          throw e;
        }
        console.log('PASS',mode,url);
        await tab.reload();
        tabs.push(tab);
      }
      await tabs[0].waitForTimeout(2200);
      for(const tab of tabs) {
        assert.equal(await tab.evaluate(()=>window.actions),0);
        await tab.close();
      }
      console.log('PASS no repeated fill after refresh',mode);
    }
  } finally { await ctx.close(); }
}
run().catch(e=>{console.error(e);process.exitCode=1;});
