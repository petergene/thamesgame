import {execFileSync,spawn} from 'node:child_process';
import {once} from 'node:events';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';

const cwd=fileURLToPath(new URL('../', import.meta.url));
const url='https://thamesgame-production.up.railway.app';
const git=(...args)=>execFileSync('git',args,{cwd,encoding:'utf8'}).trim();
const mode=process.argv[2];
assert(['push','measure','check'].includes(mode),'Choose push, measure or check');
const sha=git('rev-parse','HEAD');
const expectedHTML=git('show',sha+':index.html');
let browser,page,start,pushed;
const now=()=>Math.round(performance.now());
const log=event=>console.log(event,{elapsedMs:now()-start,afterPushMs:pushed===undefined?null:now()-pushed});
async function ready(){
  await page.locator('#loading').waitFor({state:'detached'});
  await page.locator('#go').waitFor({state:'visible'});
}
try {
  if(mode!=='push'){
    const {chromium}=await import(process.env.PLAYWRIGHT_CORE || 'playwright-core');
    browser=await chromium.launch({channel:'chrome',args:['--enable-unsafe-swiftshader','--mute-audio']});
    page=await browser.newPage({viewport:{width:1100,height:780}});
    page.setDefaultTimeout(20000);
    page.on('pageerror',e=>console.error(e.message));
    page.on('console',m=>{if(m.type()==='error')console.error(m.text().slice(0,160))});
    page.on('response',r=>{if(r.request().isNavigationRequest())log('HTML '+r.status())});
    start=now();
    await page.goto(url,{waitUntil:'domcontentloaded'});
    await ready();
    const before=await page.locator('meta[name="revision"]').getAttribute('content');
    console.log('Opened',before,await page.locator('#go').textContent());
    log('Initial picker');
    if(mode==='measure') assert.notEqual(before,sha,'Need a new revision to time');
  }
  if(mode!=='check'){
    assert.equal(git('branch','--show-current'),'main');
    assert.equal(git('remote','get-url','--push','origin'),'https://github.com/petergene/thamesgame.git');
    assert.equal(git('status','--porcelain'),'','Commit intended changes first');
    start=now();
    const child=spawn('git',['-c','http.https://github.com/petergene/thamesgame.git.proactiveAuth=basic','push','origin',sha+':refs/heads/main'],{cwd,stdio:'inherit'});
    // Establish TLS during the push, without triggering a publish.
    void fetch(url+'/version',{signal:AbortSignal.timeout(3000)}).then(r=>r.text()).catch(()=>null);
    const [code]=await once(child,'close');
    pushed=now();
    assert.equal(code,0);
    log('Push acknowledged');
    const response=await fetch(url+'/refresh',{method:'POST',signal:AbortSignal.timeout(5000)});
    assert.equal(response.status,202);
    log('Refresh queued');
    if(!page){
      for(let i=0;i<60;i++){
        if((await (await fetch(url+'/version',{signal:AbortSignal.timeout(4000)})).text())===sha)break;
        assert(i<59,'Release unconfirmed');
        await new Promise(r=>setTimeout(r,250));
      }
      log('Publisher active');
    }
  }
  if(page){
    await page.waitForFunction(expected=>document.querySelector('meta[name="revision"]')?.content===expected,sha);
    await ready();
    log('New picker');
    const label=await page.locator('#go').textContent();
    const css=await page.locator('head > style').first().textContent();
    assert(expectedHTML.includes('<style>'+css+'</style>'));
    assert(expectedHTML.includes('id="go">'+label+'</button>'));
    const go=page.locator('#go');
    const departure=await page.locator('#startSel option:checked').textContent();
    assert.equal(await go.getAttribute('aria-label'),'Cast off from '+departure);
    log('Departure label verified');
    const box=await go.boundingBox();
    await page.mouse.move(box.x+box.width/2,box.y+box.height/2);
    await page.mouse.down();
    const pressed=await go.evaluate(el=>({
      active:el.matches(':active'),color:getComputedStyle(el).backgroundColor,
      shadow:getComputedStyle(el).boxShadow
    }));
    assert(pressed.active);
    log('Button pressed');
    console.log(pressed);
    await page.mouse.up();
    await page.locator('#hud').waitFor({state:'visible'});
    log('Cast off → HUD');
    console.log(label,await page.locator('#vesselName').textContent());
    await page.locator('#bChart').click();
    await page.locator('#chart').waitFor({state:'visible'});
    log('Chart open');
  }
  console.log(url,sha);
}finally{
  await browser?.close();
}
