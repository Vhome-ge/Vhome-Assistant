// Vhome-Assistant | Copyright (C) 2026 Virtual Home (Vhome.ge)
// SPDX-License-Identifier: GPL-3.0-only
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const { checkMyHome, checkKorter } = require('./form-fixtures.cjs');
const root = path.resolve(__dirname, '../extension');
const manifest = require(path.join(root, 'manifest.json'));
const version = manifest.version;
const js = fs.readFileSync(path.join(root, 'content.js'), 'utf8')
  .replace('  async function selectReact(', '  window.selectSS=selectReact; async function selectReact(')
  .replace('  async function fillKorterPrice(', '  window.priceKO=fillKorterPrice; async function fillKorterPrice(')
  .replace('  function prepareSsPhotos(', '  window.prepSS=prepareSsPhotos; window.sendSS=setImages; window.citySS=waitForSsCity; function prepareSsPhotos(')
  .replace('  function ssFeatureCards()', '  window.applyFeatures=clickFeatures; function ssFeatureCards()')
  .replace('  function korterHasStreet(', '  window.matchNumber=korterHasHouseNumber; window.applyStreet=fillKorterMappedStreet; window.fillKo=fillKorter; function korterHasStreet(')
  .replace('  function ssMappedStreet(', '  window.remap=ssMappedStreet; window.streetMatch=streetOptionMatchesExpected; function ssMappedStreet(')
  .replace('  function resolveCanonicalAddressStreet(', '  window.resolveSS=resolveCanonicalAddressStreet; function resolveCanonicalAddressStreet(')
  .replace('  async function verifyKorterFloors(', '  window.verifyFloors=verifyKorterFloors; async function verifyKorterFloors(')
  .replace('  async function fillSsPrice(', '  window.tryPrice = fillSsPrice; async function fillSsPrice(')
  .replace('  function korterPhotoWarnings()', '  window.warnings = korterPhotoWarnings; function korterPhotoWarnings()')
  .replace('  function myHomePhotoState()', '  window.photoState = myHomePhotoState; window.photoField = findFileInput; function myHomePhotoState()')
  .replace('  async function fillForm(listing, keepPhotos = false) {',
    '  async function fillForm(listing, keepPhotos = false) { window.restoreCall = [listing.sourceListingId,keepPhotos]; return {filled:[],skipped:[]};');
const draft = {source:'vhome.ge', sourceListingId:'100588', propertyType:'ბინა', dealType:'იყიდება', title:'იყიდება ბინა', location:'თბილისი', priceGel:141155, priceUsd:54500, images:['photo1','photo2']};
const tiny = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aD1sAAAAASUVORK5CYII=','base64');
const report = [];
async function test(label, fn) {
  try { await fn(); report.push({label,pass:true}); console.log('PASS',label); }
  catch (error) { report.push({label,pass:false,error:error.message}); console.error(label,error.message.slice(0,450)); process.exitCode=1; }
}
async function fixture(browser,url,html,check,withLogo=false) {
  const page=await browser.newPage({serviceWorkers:'block'});
  try {
    await page.route('**/*', r=> r.request().url()===url ? r.fulfill({contentType:'text/html; charset=utf-8',body:'<!doctype html><meta charset=utf-8>'+html}) :
      r.request().resourceType()==='image' ? r.fulfill({contentType:'image/png',body:tiny}) : r.abort());
    await page.goto(url);
    const logo = withLogo ? 'data:image/png;base64,' + fs.readFileSync(path.join(root,'vhome.png')).toString('base64') : '';
    await page.evaluate(({m,logo}) => {
      const runtime = {getManifest:()=>m};
      if (logo) runtime.sendMessage = (msg,respond) => {
        if (msg.type === 'VHOME_BRAND_ICON') respond(logo);
      };
      Object.defineProperty(window.chrome, 'runtime', {value:runtime,configurable:true});
    }, {m:manifest,logo});
    await page.evaluate(d=>{
      const saved={ssListingAssistantDraft:d};
      Object.defineProperty(window.chrome,'storage',{value:{local:{
        get:async()=>structuredClone(saved),set:async values=>Object.assign(saved,structuredClone(values))
      }}});
      Object.defineProperty(navigator, 'clipboard', {value:{readText:async()=>''}});
    },draft);
    await page.addScriptTag({path:path.join(root,'address-db.js')});
    await page.addScriptTag({content:fs.readFileSync(path.join(root,'vhome-adapter.js'),'utf8')
      .replace('  window.__SSLA_VHOME_ADAPTER =', '  window.fieldVH=confirmField; window.photosVH=uploadPhotos; window.__SSLA_VHOME_ADAPTER =')});
    await page.addScriptTag({content:js});
    page.setDefaultTimeout(3200);
    await check(page);
  } finally {await page.close();}
}
async function run() {
  const browser=await chromium.launch({channel:'chrome'});
  try {
    const mh='https://statements.myhome.ge/ka/statement/create';
    for (const url of [mh,'https://vhome.ge/property/test-100588','https://korter.ge/property/create',
      'https://home.ss.ge/ka/udzravi-qoneba/create']) {
      await test(new URL(url).hostname + ' versioned panel and linked Vhome logo',()=>fixture(browser,url,'<main></main>', async p=>{
        const title = p.locator('[data-ssla-panel-behavior="1"] > div:first-child strong');
        assert.equal(await title.textContent(), 'Vhome-Assistant-' + version);
        const link = title.locator('a');
        await link.waitFor({state:'visible'});
        assert.ok(await title.evaluate(el=>el.scrollWidth <= el.clientWidth && el.getClientRects().length === 1 &&
          el.firstChild.querySelector('img').naturalWidth > 0));
        assert.equal(await link.getAttribute('href'),'https://vhome.ge/');
        assert.equal(await link.getAttribute('target'),'_blank');
        await p.context().route('https://vhome.ge/', r=>r.fulfill({body:'Vhome'}));
        const before = await title.boundingBox();
        const [opened] = await Promise.all([p.waitForEvent('popup'), link.click()]);
        assert.equal(opened.url(),'https://vhome.ge/');
        await opened.close();
        assert.deepEqual(await title.boundingBox(),before);
      },true));
    }
    await test('Korter repeated fill keeps confirmed map controls',()=>fixture(browser,'https://korter.ge/property/create',
      '<input name="street" data-invalid="false" value="დიმიტრი გულიას ქუჩა"><input name="houseNumber" data-invalid="false" value="1">',async p=>{
      const result=await p.evaluate(async()=>{
        let writes=0;
        document.addEventListener('input',()=>writes++);
        const address={mapping:{korterAddress:'დიმიტრი გულიას ქუჩა'}};
        const matched=await applyStreet(address,[],[]);
        return [matched,matchNumber('1'),matchNumber('2'),writes];
      });
      assert.deepEqual(result,[true,true,false,0]);
    }));
    await test('Korter leaves a different listing and gallery untouched',()=>fixture(browser,'https://korter.ge/property/create',
      '<input id="externalId" value="999"><div data-is-upload-error="false"></div>',async p=>{
      await assert.rejects(p.evaluate(d=>fillKo(d),draft),/სხვა განცხადების/);
      assert.equal(await p.inputValue('#externalId'),'999');
    }));
    await test('VHome Gulia street vs square, both languages',()=>fixture(browser,'https://vhome.ge/property/test-100588','<main></main>',async p=>{
      const result=await p.evaluate(()=>['დიმიტრი გულიას ქუჩა','დიმიტრი გულიას მოედანი','Dimitri Gulia Street','Dimitri Gulia Square'].map(name=>resolveSS(name,'თბილისი','ორთაჭალა').ssStreet));
      assert.deepEqual(result,['გულიას ქ.','გულიას მოედ.','გულიას ქ.','გულიას მოედ.']);
    }));
    await test('SS stale alias and similarly named streets',()=>fixture(browser,'https://home.ss.ge/ka/udzravi-qoneba/create','<main></main>',async p=>{
      const result=await p.evaluate(()=>[remap({address:{sourceStreet:'დიმიტრი გულიას ქუჩა',ssStreet:'გულიას მოედ.',city:'თბილისი'}}),
        ...['გულიას მოედ.','გულიას ქ.','ი. გურგულიას ქ.'].map(x=>streetMatch(x,'გულიას ქ.'))]);
      assert.deepEqual(result,['გულიას ქ.',false,true,false]);
    }));
    await test('Korter corrects late floor count and flags locked values',()=>fixture(browser,'https://korter.ge/property/create','<input id="floorCount" value="20"><input id="floorNumber" value="11">',async p=>{
      const result=await p.evaluate(async()=>{
        const count=document.getElementById('floorCount');
        const filled=['სართულიანობა','სართული'], skipped=[],listing={totalFloors:18,floor:11};
        await verifyFloors(listing,filled,skipped);
        const before=count.value;
        count.disabled=true;count.value='20';
        await verifyFloors(listing,filled,skipped);
        return [before, count.value, filled,skipped.length];
      });
      assert.deepEqual(result,['18','20',['სართული'],1]);
    }));
    await test('SS exact amenities, repeated fill and ignored clicks',()=>fixture(browser,'https://home.ss.ge/ka/udzravi-qoneba/create',
      '<main>'+['ცხელი წყალი','ლიფტი','ინტერნეტი','აივანი'].map(label=>'<div><p>'+label+'</p><span aria-hidden="true">'+(label==='ლიფტი'?'check_circle':'add_circle')+'</span></div>').join('')+'</main>',async p=>{
        const result=await p.evaluate(async()=>{
          const clicks=[];
          document.querySelectorAll('main div').forEach(card=>card.onclick=()=>{
            const label=card.querySelector('p').textContent;
            clicks.push(label);
            if(label==='ინტერნეტი') card.querySelector('span').textContent='check_circle';
          });
          const listing={features:{'წყალი':true,'ლიფტი':true,'ინტერნეტი':true,'დაცვა':true,'აივანი':true}};
          const filled=[],skipped=[];
          await applyFeatures(listing,filled,skipped);
          await applyFeatures(listing,[],[]);
          return {clicks,filled,skipped};
        });
        assert.deepEqual(result.clicks,['ინტერნეტი','აივანი','აივანი']);
        assert.deepEqual(result.filled,['ლიფტი','ინტერნეტი']);
        assert.equal(result.skipped.length,3);
    }));
    await test('MyHome signed-out: zero writes',()=>fixture(browser,mh,'<article>სერვისის მისაღებად გაიარე ავტორიზაცია<button>ავტორიზაცია</button></article><input value="test"><textarea></textarea>',async p=>{
      await p.click('#mhla-fill');
      await p.waitForSelector('.mhla-warning');
      assert.match(await p.innerText('#mhla-status'),/ავტორიზაცია/);
      assert.equal(await p.inputValue('input'),'test');
      assert.equal(await p.inputValue('textarea'),'');
    }));
    await test('MyHome photo target and duplicate alt labels',()=>fixture(browser,mh,
      '<input type=file multiple accept="video/*"><section data-test-id="add-statement-photo-upload"><input id="photos" type=file multiple>'+
      [1,2].map(i=>'<div aria-roledescription="sortable"><img alt="photo" src="https://static-statements.tnet.ge/'+i+'.jpg"></div>').join('')+'</section>',async p=>{
      assert.equal(await p.evaluate(()=>photoField().id),'photos');
      assert.deepEqual(await p.evaluate(()=>photoState()),{count:2,ready:2,duplicates:false});
      await p.evaluate(()=>document.images[1].src=document.images[0].src);
      await p.waitForFunction(()=>photoState().duplicates);
    }));
    await test('MyHome rejected USD switch keeps GEL amount',async()=>{
      const state=await checkMyHome(browser,version,draft,'141155',false,{slider:true,selected:'GEL',hidesPrefix:true});
      assert.deepEqual([state.amount,state.switchValues],['141155',['141155']]);
      assert.match(state.log,/USD ვალუტა ვერ დადასტურდა/);
    });
    await test('MyHome late edit remains visible and gets flagged',async()=>{
      const state=await checkMyHome(browser,version,draft,'141155',true,{slider:true,selected:'USD',hidesPrefix:true,lateEdit:true});
      assert.equal(state.amount,'77000');
      assert.match(state.log,/საბოლოო გადამოწმებაზე შეიცვალა/);
    });
    for(const recovered of [true,false]) await test('VHome replacement field '+(recovered?'recovered':'empty'),()=>fixture(browser,'https://vhome.ge/upload',
      '<main><label>სრული ფასი<input value="54500"></label></main>',async p=>{
        const result=await p.evaluate(async recovered=>{
          const original=document.querySelector('main input');
          const live=document.createElement('input');
          setTimeout(()=>original.replaceWith(live),60);
          if(recovered)setTimeout(()=>{live.value='54,500';},450);
          const confirmed=await fieldVH(document.querySelector('main'),['სრული ფასი'],54500);
          return [confirmed===live,!!confirmed,original.value];
        },recovered);
        assert.deepEqual(result,[recovered,recovered,'54500']);
      }));
    for(const manual of [false,true]) await test('VHome gallery '+(manual?'preserves user files':'waits through a counter reset'),()=>fixture(browser,'https://vhome.ge/upload',
      '<main><input type="file" multiple><span>0/30</span></main>',async p=>{
        const result=await p.evaluate(async manual=>{
          const root=document.querySelector('main'),input=root.querySelector('input'),count=root.querySelector('span');
          let changes=0,success;
          input.onchange=()=>{
            changes++;
            count.textContent='1/30';
            setTimeout(()=>{count.textContent='0/30';},120);
            setTimeout(()=>{count.textContent='1/30';},550);
          };
          const media={
            normalizeImageUrls:urls=>urls,
            async fetchImageBlob(){
              if(manual){
                const dt=new DataTransfer();
                dt.items.add(new File(['manual'],'own.jpg'));
                input.files=dt.files;
              }
              return new Blob(['test'],{type:'image/jpeg'});
            },
            prepareImageFileBlob:blob=>blob
          };
          await photosVH(root,{images:['one']},media,(_,expected,actual,ok)=>{success=ok;});
          return [changes,success,input.files[0].name];
        },manual);
        assert.deepEqual(result,manual?[0,false,'own.jpg']:[1,true,'01.jpg']);
      }));
    await test('VHome concurrent fill only calls adapter once',()=>fixture(browser,'https://vhome.ge/upload','<main></main>',async p=>{
      await p.evaluate(()=>{
        window.calls=0;
        window.__SSLA_VHOME_ADAPTER={fill:async()=>{
          window.calls++;
          await new Promise(r=>setTimeout(r,150));
          return {filled:['ok'],skipped:[]};
        }};
      });
      await p.locator('#kvla-fill').dblclick();
      await p.waitForSelector('.kvla-success');
      assert.equal(await p.evaluate(()=>window.calls),1);
    }));
    await test('VHome restored draft stays unchanged',()=>fixture(browser,'https://vhome.ge/upload',
      '<main><section><button><h3>ძირითადი ინფორმაცია</h3></button><div><label>სათაური</label><input value="existing"></div>'+
      '<div><label>სრული ფასი</label><input value="190000"></div></section></main>',async p=>{
        await p.evaluate(()=>{window.writes=0;document.addEventListener('input',()=>window.writes++);});
        await p.click('#kvla-fill');
        await p.waitForSelector('.kvla-error');
        assert.match(await p.innerText('#kvla-status'),/სხვა მონაცემები/);
        assert.equal(await p.evaluate(()=>window.writes),0);
        assert.deepEqual(await p.locator('main input').evaluateAll(items=>items.map(el=>el.value)),['existing','190000']);
    }));
    await test('Draft deletion beats clipboard and stale site copy, permits new transfer',()=>fixture(browser,'https://home.ss.ge/ka/udzravi-qoneba/create','<main></main>',async p=>{
      const result=await p.evaluate(async d=>{
        const api=window.__SSLA_DRAFT;
        const key='ssListingAssistantDraft';
        await api.saveDraft(d);
        let clipboard=JSON.stringify(d);
        navigator.clipboard.readText=async()=>clipboard;
        localStorage.setItem(key,clipboard);
        await api.saveDraft(null);
        const after=await api.getDraft();
        await new Promise(resolve=>setTimeout(resolve,15));
        clipboard=JSON.stringify({...d,sourceListingId:'next',raw:{extractedAt:new Date().toISOString()}});
        const next=await api.getDraft();
        return [after,next?.sourceListingId];
      },draft);
      assert.deepEqual(result,[null,'next']);
    }));
    for (const selected of ['USD','GEL']) await test('MyHome USD from '+selected,async()=>{
      const state=await checkMyHome(browser,version,draft,'141155',true,{slider:true,selected,hidesPrefix:true});
      assert.deepEqual([state.currency,state.amount,state.unitPrice],['$','54500','']);
    });
    for (const existing of [false,true]) await test('Korter gallery '+(existing?'preserved':'7 photos'),()=>checkKorter(browser,{version,existing,drop:false}));
    await test('Korter slow first preview, remounted picker, 16 photos',()=>checkKorter(browser,{version,drop:false,count:16,delay:9000,batchLimit:5}));
    await test('Korter 26 photos, no duplicate or reordered files',()=>checkKorter(browser,{version,drop:false,count:26,batchLimit:5}));
    await test('Korter drop-only gallery',()=>checkKorter(browser,{version,drop:true}));
    await test('Korter stops on rejected photo',()=>checkKorter(browser,{version,drop:false,reject:2}));
    await test('Korter stops on competing gallery edit',()=>checkKorter(browser,{version,drop:false,changeGallery:true}));
    for (const changeGallery of ['swap','id']) {
      await test('Korter final batch interrupted: '+changeGallery,()=>checkKorter(browser,{version,drop:false,count:5,changeGallery}));
    }
    const ssUrl='https://home.ss.ge/ka/udzravi-qoneba/create';
    await test('SS transient city is not a confirmed selection',()=>fixture(browser,ssUrl,
      '<main><div><div><input id="react-select-2-input" aria-controls="cities" aria-expanded="true"></div></div><div id="cities"><p role="option">თბილისი</p></div></main>',async p=>{
        const result=await p.evaluate(async()=>{
          const input=document.querySelector('input');
          let clicks=0;
          document.querySelector('[role=option]').onclick=()=>{
            clicks++;
            input.setAttribute('aria-expanded','false');
            const value=document.createElement('span');
            value.className='select__single-value';
            value.textContent='თბილისი';
            input.parentElement.before(value);
            setTimeout(()=>value.remove(),240);
          };
          const filled=[],skipped=[];
          await selectSS('#react-select-2-input','თბილისი','ქალაქი',filled,skipped);
          return [clicks,filled.length,skipped.length];
        });
        assert.deepEqual(result,[1,0,1]);
      }));
    for(const mode of ['slow','reverted']) await test('Korter currency '+mode,()=>fixture(browser,'https://korter.ge/property/create',
      '<div data-numeric-input-wrapper="true"><input id="price" value="141155"><button id="gel" data-selected="true">GEL</button><button id="usd" data-selected="false">USD</button></div>',async p=>{
        const result=await p.evaluate(async mode=>{
          const gel=document.querySelector('#gel'),usd=document.querySelector('#usd'),price=document.querySelector('#price');
          const writes=[];
          price.addEventListener('input',()=>{if(price.value)writes.push([price.value,usd.dataset.selected]);});
          const toggle=on=>{usd.dataset.selected=String(on);gel.dataset.selected=String(!on);};
          usd.onclick=()=>{
            if(mode==='slow')setTimeout(()=>toggle(true),700);
            else {toggle(true);setTimeout(()=>toggle(false),100);}
          };
          const skipped=[];
          const result=await priceKO({priceUsd:54500},skipped);
          return [result?.amount||null,writes,skipped.length];
        },mode);
        assert.deepEqual(result,mode==='slow'?[54500,[['54500','true']],0]:[null,[['141155','false']],1]);
      }));
    await test('SS late price change is flagged and not overwritten',()=>fixture(browser,ssUrl,
      '<div id="create-app-price"><label role="button" class="active"><span>$</span><input type="number"></label></div>',async p=>{
        const result=await p.evaluate(async()=>{
          const field=document.querySelector('input');
          field.addEventListener('input',()=>setTimeout(()=>{field.value='78000';},650),{once:true});
          const filled=[],skipped=[];
          await tryPrice({priceUsd:54500},filled,skipped);
          return [field.value,filled.length,skipped.length];
        });
        assert.deepEqual(result,['78000',0,1]);
      }));
    await test('SS city needs a stable exact match in its own list',()=>fixture(browser,ssUrl,
      '<input aria-expanded="true" aria-controls="cities" value="თბილისი"><div id="cities"><p role="option">თბილისი</p></div>',async p=>{
        const result=await p.evaluate(async()=>{
          const input=document.querySelector('input');
          const option=await citySS(input,input.value);
          option.after(option.cloneNode(true));
          return [option.textContent,await citySS(input,input.value)];
        });
        assert.deepEqual(result,['თბილისი',null]);
      }));
    for (const manual of [false,true]) {
      await test('SS photo preparation: '+(manual?'preserve manual file':'ordered single upload'),()=>fixture(browser,ssUrl,
        '<input type="file" multiple>',async p=>{
          const result=await p.evaluate(async listing=>{
            const input=document.querySelector('input[type=file]');
            let calls=0,changes=0;
            window.__SSLA_PHOTO_FILE=async (_,url)=>{
              calls++;
              await new Promise(r=>setTimeout(r,url==='photo1'?100:10));
              return new Blob([url],{type:'image/jpeg'});
            };
            const prepared=prepSS(listing);
            const filled=[],skipped=[];
            input.onchange=()=>{
              changes++;
              for(const file of input.files){
                const el=document.createElement('div');
                el.textContent='rotate_right delete';
                const img=new Image();
                img.src='/fixture/'+file.name;
                el.append(img);
                document.body.append(el);
              }
            };
            const sending=sendSS(listing,filled,skipped,prepared);
            if(listing.manual){
              const dt=new DataTransfer();
              dt.items.add(new File(['manual'],'hand.jpg'));
              input.files=dt.files;
            }
            await sending;
            return {calls,changes,filled,skipped,files:await Promise.all([...input.files].map(f=>f.text()))};
          },{...draft,manual});
          assert.equal(result.calls,2);
          assert.equal(result.changes,manual?0:1);
          assert.deepEqual(result.files,manual?['manual']:draft.images);
          assert.equal(result.filled.length,manual?0:1);
          assert.equal(result.skipped.length,manual?1:0);
        }));
    }
    await test('Korter hidden warnings and selected cover',()=>fixture(browser,'https://korter.ge/property/create',
      '<div style="opacity:0"><span>ფოტო კოლაჟია</span></div><div id="gallery">'+
      [1,2].map(i=>'<div data-is-upload-error="false"><img src="https://storage.googleapis.com/test/'+i+'.jpg"><div aria-roledescription="sortable" style="width:120px;height:90px"></div>'+(i===1?'<span id="warn">მთავარ ფოტოზე თავად ბინა უნდა ჩანდეს.</span>':'')+'</div>').join('')+'</div>',async p=>{
      assert.equal((await p.evaluate(()=>warnings())).length,1);
      await p.evaluate(()=>document.addEventListener('mouseup',e=>{
        if(e.target!==document || e.buttons!==0)return;
        const g=document.getElementById('gallery');
        g.prepend(g.lastElementChild);document.getElementById('warn').remove();
      }));
      await p.click('#kvla-cover');
      await p.click('#kvla-choices button');
      await p.waitForSelector('.kvla-success');
      assert.equal(await p.locator('#gallery img').count(),2);
      assert.match(await p.locator('#gallery img').first().getAttribute('src'),/2.jpg$/);
    }));
    for(const mode of ['agreement','per-meter','locked','no-usd']) await test('SS full-price mode '+mode,()=>fixture(browser,'https://home.ss.ge/ka/udzravi-qoneba/create',
      '<main><button id="other">$</button><div id="create-app-price"><div id="full" class="radio-button"><svg><circle/></svg>სრული ფასი</div>'+
      '<div id="alternative" class="radio-button"><svg><circle/><circle/></svg>'+(mode==='agreement'?'ფასი შეთანხმებით':'მ² - ის')+'</div>'+
      '<div id="amount"></div></div></main>',async p=>{
      const result=await p.evaluate(async mode=>{
        const el=id=>document.getElementById(id);
        el('other').onclick=()=>{el('other').textContent='wrong';};
        el('full').onclick=()=>{
          if(mode==='locked')return;
          el('alternative').querySelector('circle').remove();
          el('full').querySelector('svg').append(document.createElementNS('http://www.w3.org/2000/svg','circle'));
          el('amount').innerHTML='<label role="button" class="active"><span>₾</span><input type="number"></label><label role="button" id="usd"><span>$</span></label>';
          el('usd').onclick=()=>{
            el('amount').firstElementChild.className='';
            el('usd').className='active';
            el('usd').append(el('amount').querySelector('input'));
          };
        };
        const filled=[],skipped=[];
        await window.tryPrice({priceUsd:mode==='no-usd'?null:54500},filled,skipped);
        return [el('other').innerText,el('usd')?.querySelector('input')?.value||'',filled,skipped];
      },mode);
      assert.equal(result[0],'$');
      assert.equal(result[1],['locked','no-usd'].includes(mode)?'':'54500');
      assert.equal(result[3].length,result[1]?0:1);
    }));
    for(const mode of ['same','changed','populated','mismatched-count','different-city','deleted','replaced']) await test('SS recovery '+mode,()=>fixture(browser,'https://home.ss.ge/ka/udzravi-qoneba/create',
      '<main><input name="totalArea"><input type=file><textarea></textarea>'+
      '<div><div class="select__single-value css-test-singleValue">'+(mode==='different-city'?'ბათუმი':'თბილისი')+'</div><input id="react-select-2-input"></div>'+
      [1,2].map(i=>'<div>rotate_right delete<img src="https://static.ss.ge/'+i+'.jpg"></div>').join('')+'</main>',async p=>{
      if(mode==='mismatched-count')await p.evaluate(()=>document.images[1].remove());
      await p.click('#ssla-fill');
      if(mode==='mismatched-count'||mode==='different-city'){await p.waitForSelector('.ssla-error');assert.equal(await p.isVisible('#ssla-restore'),false);return;}
      await p.waitForSelector('#ssla-restore');
      assert.equal(await p.evaluate(()=>window.restoreCall),undefined);
      if(mode==='changed')await p.evaluate(()=>document.images[1].src='https://static.ss.ge/changed.jpg');
      if(mode==='populated')await p.fill('textarea','existing');
      if(mode==='deleted')await p.evaluate(()=>window.__SSLA_DRAFT.saveDraft(null));
      if(mode==='replaced')await p.evaluate(d=>window.__SSLA_DRAFT.saveDraft({...d,sourceListingId:'other'}),draft);
      await p.click('#ssla-restore');
      await p.waitForSelector(mode==='same'?'.ssla-success':'.ssla-error');
      assert.deepEqual(await p.evaluate(()=>window.restoreCall),mode==='same'?['100588',true]:undefined);
      assert.equal(await p.locator('main img').count(),2);
    }));
  } finally {
    await browser.close();
    console.log('Form checks:',report.filter(r=>r.pass).length,'/',report.length);
  }
}
run().catch(error=>{console.error(error);process.exitCode=1;});
