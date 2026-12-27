// Vhome-Assistant | Copyright (C) 2026 Virtual Home (Vhome.ge)
// SPDX-License-Identifier: GPL-3.0-only
// Opt-in real Chrome, disposable profile. Deny writes and WebSockets on all
// sites. SS should receive the files but must NOT report a confirmed upload.
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const path=require('node:path');

async function run(){
  const context=await chromium.launchPersistentContext('',{
    channel:'chrome',headless:true,serviceWorkers:'block',ignoreDefaultArgs:['--disable-extensions'],
    args:['--enable-unsafe-extension-debugging']
  });
  try {
    const session=await context.browser().newBrowserCDPSession();
    await session.send('Extensions.loadUnpacked',{path:path.resolve(__dirname,'../extension')});
    await context.route('**/*',r=>['GET','HEAD','OPTIONS'].includes(r.request().method())?r.continue():r.abort());
    await context.routeWebSocket('**/*',ws=>ws.close());
    await context.addInitScript(()=>{
      window.photoCounts=[];
      document.addEventListener('change',e=>{
        if(e.target.type==='file') window.photoCounts.push(e.target.files.length);
      },true);
    });
    const src=await context.newPage();
    src.on('framenavigated', frame=>{if(frame===src.mainFrame()) console.log('Navigation',frame.url())});
    const samples={
      hills:['https://vhome.ge/property/iyideba-3-otakhiani-akhali-ashenebuli-bina-ortachalashi-ortachala-hils-100632','97','203700','11','15'],
      korter:['https://korter.ge/binebis-yidva-gayidva-tbilisi/figurebi-jikiaze/895805','54','119000','22','27'],
      myhome:['https://www.myhome.ge/udzravi-qoneba/iyideba-3-otaxiani-axali-ashenebuli-bina-veraze-25956395/','118','340000','4','4'],
      vhome:['https://vhome.ge/property/iyideba-5-otakhiani-akhali-ashenebuli-bina-100675','165','395000','10','18'],
      default:['https://vhome.ge/property/iyideba-2-otakhiani-akhali-ashenebuli-bina-saburtaloze-100696','53.5','132000','6','24']
    };
    const source=process.argv.find(a=>a.startsWith('--source='))?.slice(9) || (process.argv.includes('--compare')?'vhome':'default');
    const [url,area,price,floor,floors]=samples[source];
    const response=await src.goto(url,{waitUntil:'domcontentloaded'});
    console.log('Source page:',response.status(),await src.title());
    assert.ok(response.ok(),'Listing unavailable in clean Chrome profile');
    if(url.startsWith('https://vhome.ge/')) await src.waitForFunction(id=>document.body.innerText.includes(id),url.split('-').pop());
    await src.locator(source==='myhome'?'#mhla-extract':'#kvla-extract').click();
    const row=src.locator('[data-form-links]');
    try { await row.waitFor({timeout:7000}); }
    catch(error) {
      console.log('Panel:',await src.locator('[data-ssla-panel-behavior]').allInnerTexts());
      throw error;
    }
    const opened=[];
    context.on('page',tab=>opened.push(tab));
    await row.getByRole('button',{name:'ყველას შევსება',exact:true}).click();
    const ssButton=row.getByRole('button',{name:'SS',exact:true});
    await row.locator('[aria-busy=true]').first().waitFor();
    console.log('Started:',await row.innerText());
    if(opened.length<3) await context.waitForEvent('page',()=>opened.length===3);
    await Promise.all(opened.map(t=>t.waitForURL(/^https:/,{waitUntil:'domcontentloaded'})));
    const ss=opened.find(t=>new URL(t.url()).hostname==='home.ss.ge');
    assert.ok(ss);
    try {
      await ss.waitForFunction(()=>/დასრულდა|შეცდომა:/.test(document.querySelector('#ssla-status')?.innerText),null,{timeout:90000});
      await row.locator('button[data-fill-state=error]').first().waitFor({timeout:4000});
    } finally {
      for(const t of opened) console.log(new URL(t.url()).hostname,await t.title(),
        await t.evaluate(()=>document.querySelector('[data-ssla-panel-behavior] pre')?.innerText.slice(0,240)));
      console.log('Source:',await row.innerText());
    }
    const read=tab=>tab.evaluate(()=>({
      area:document.querySelector('[name=totalArea]')?.value,price:document.querySelector('#create-app-price label.active input')?.value,
      floor:document.querySelector('[name=floor]')?.value,floors:document.querySelector('[name=floors]')?.value,photos:window.photoCounts
    }));
    const actual=await read(ss);
    console.log('SS readback:',actual);
    if(source==='hills') console.log('Draft mapping:',(await src.locator('#kvla-status').innerText()).split('\n').filter(l=>/ქუჩა|მისამართი/.test(l)));
    if(process.argv.includes('--compare')){
      const extra=tab=>tab.evaluate(()=>({
        address:[...document.querySelectorAll('[class*="singleValue"],.select__single-value')].map(el=>el.innerText),
        number:document.querySelector('input[name="house-number"]')?.value,
        description:[...document.querySelectorAll('textarea')].map(e=>e.value.length),
        selected:[...document.querySelectorAll('button.active, label.active')].map(e=>e.innerText.trim()).filter(Boolean)
      }));
      const manual=await context.newPage();
      await manual.goto(ss.url());
      await manual.bringToFront();
      await manual.locator('#ssla-fill').click();
      await manual.waitForFunction(()=>/დასრულდა|შეცდომა:/.test(document.querySelector('#ssla-status')?.innerText),null,{timeout:90000});
      const background={...actual,...await extra(ss)},direct={...await read(manual),...await extra(manual)};
      console.log('COMPARISON',JSON.stringify({background,direct}));
      if(source==='hills'){
        assert.ok(background.address.includes('თაბორის მთის I ჩიხი'));
        assert.equal(background.number,'1');
      }
      console.log('Direct result:',(await manual.locator('#ssla-status').textContent()).slice(0,530));
      assert.deepEqual(direct,background);
    }
    assert.deepEqual(actual,{area,price,floor,floors,photos:[15]});
    assert.equal(await ssButton.getAttribute('data-fill-state'),'error');
    assert.equal(await row.locator('[data-fill-state=success]').count(),0);
    console.log('PASS SS automatic fill and blocked upload correctly reported');
  } finally {await context.close();}
}
run().catch(e=>{console.error(e);process.exitCode=1;});
