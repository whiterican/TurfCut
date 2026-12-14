import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {writeFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH||'playwright');
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox']});
const base=process.env.BASE_URL||'http://localhost:3020';
const route='/zz-preview/inspector';const results=[];const failures=[];
try{
 for(const width of [1280,1440])for(const theme of ['light','dark']){
  const c=await browser.newContext({viewport:{width,height:900},colorScheme:theme});
  await c.addInitScript(t=>localStorage.setItem('turfcut-theme',t),theme);
  const p=await c.newPage();const errors=[];p.on('pageerror',e=>errors.push(e.message));
  const open=async()=>{await p.goto(`${base}${route}?selected=example`);await p.waitForFunction(()=>document.activeElement?.id==='inspector-heading');};
  await open();
  assert.equal(await p.getByText("Longer ID").getAttribute("aria-current"),null);
  for(const modifier of ['Control','Shift']){
   const popupPromise=c.waitForEvent('page');
   await p.getByRole('link',{name:'Close inspector',exact:true}).click({modifiers:[modifier]});
   const popup=await popupPromise;await popup.waitForLoadState('domcontentloaded');
   assert.equal(new URL(p.url()).searchParams.get('selected'),'example');assert.equal(new URL(popup.url()).pathname,route);assert.equal(new URL(popup.url()).search,'');await popup.close();
  }
  for(const label of ['New tab row','New tab Close']){
   const created=c.waitForEvent('page');await p.getByRole('link',{name:label,exact:true}).click();
   const tab=await created;await tab.waitForLoadState('domcontentloaded');
   assert.equal(new URL(p.url()).searchParams.get('selected'),'example');await tab.close();
  }
  for(const label of ['Download row','Download Close']){
   const downloading=p.waitForEvent('download');await p.getByRole('link',{name:label,exact:true}).click();await downloading;
   assert.equal(new URL(p.url()).searchParams.get('selected'),'example');
  }
  // Observe what the component does to a synthetic event, then cancel the native action ourselves.
  // This covers platform-specific modifiers without claiming native macOS or Alt-download behavior.
  for(const modifiers of [{metaKey:true},{altKey:true},{button:1}]){
   const canceled=await p.getByRole('link',{name:'Close inspector',exact:true}).evaluate((a,flags)=>{
    let canceled;
    document.addEventListener('click',event=>{canceled=event.defaultPrevented;event.preventDefault();},{once:true});
    a.dispatchEvent(new MouseEvent('click',{bubbles:true,cancelable:true,...flags}));return canceled;
   },modifiers);assert.equal(canceled,false);
  }
  await p.evaluate(()=>window.addEventListener('click',e=>e.preventDefault(),{capture:true,once:true}));
  await p.getByRole('link',{name:'Close inspector',exact:true}).click();await p.waitForLoadState('networkidle');
  assert.equal(new URL(p.url()).searchParams.get('selected'),'example','an earlier handler canceled this click');
  await p.getByRole('textbox',{name:'Local note'}).focus();await p.keyboard.press('Escape');assert.equal(new URL(p.url()).searchParams.get('selected'),'example');
  await p.getByRole('link',{name:'Close inspector',exact:true}).click();await p.waitForURL(`${base}${route}`);
  await p.waitForFunction(()=>document.activeElement?.textContent==='Example row');
  await p.getByRole('link',{name:'Example row',exact:true}).click();await p.waitForURL('**selected=example');await p.waitForFunction(()=>document.activeElement?.id==='inspector-heading');
  await p.keyboard.press('Escape');await p.waitForURL(`${base}${route}`);await p.waitForFunction(()=>document.activeElement?.textContent==='Example row');
  assert.deepEqual(errors,[]);results.push({width,theme,checks:['longer ID stays unselected and never takes focus','explicit target and download attributes remain browser-owned','Ctrl-click opens native tab without closing parent','Shift-click opens native window without closing parent','Cmd/Alt/non-primary events not intercepted (synthetic)','already-canceled click preserved','Escape in note preserves selection','plain Close returns focus to row','Escape on heading returns focus to row'],errors});await c.close();
 }
 for(const width of [320,390,768,1024])for(const theme of ['light','dark']){
  const c=await browser.newContext({viewport:{width,height:900},colorScheme:theme});const p=await c.newPage();const errors=[];p.on('pageerror',e=>errors.push(e.message));
  await p.goto(base+route);await p.waitForLoadState('networkidle');
  await p.getByRole('link',{name:'Example row',exact:true}).click();await p.waitForURL(base+route+'/example');
  assert.ok(await p.getByRole('heading',{name:'Local detail fallback',exact:true}).isVisible());assert.deepEqual(errors,[]);
  results.push({width,theme,checks:['narrow viewport retains ordinary Next Link detail navigation'],errors});await c.close();
 }
}catch(e){failures.push(String(e));throw e;}
finally{writeFileSync(new URL('after.json',import.meta.url),JSON.stringify({commit:execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim(),scope:'Real InspectorSelect and Next router in a temporary local fixture under signed-out shell. No database or authorization coverage. Chromium/Linux native Ctrl/Shift; Cmd/Alt tested as synthetic event handling only.',results,failures},null,2)+'\n');await browser.close();}
