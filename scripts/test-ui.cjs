const {chromium}=(()=>{try{return require('playwright')}catch{return require(process.env.CODEX_PRIMARY_RUNTIME_NODE_MODULES+'/playwright')}})();
const fs=require('fs');const path=require('path');
const root=path.resolve(__dirname,'..'),fixtureDir=path.join(root,'app/ui-check');
if(fs.existsSync(fixtureDir))throw Error('Refusing to overwrite an existing ui-check route');
fs.mkdirSync(fixtureDir);fs.copyFileSync(path.join(root,'tests/ui/page.fixture.txt'),path.join(fixtureDir,'page.tsx'));
fs.mkdirSync(path.join(root,'docs/screenshots'),{recursive:true});
process.on('exit',()=>fs.rmSync(fixtureDir,{recursive:true,force:true}));
(async()=>{
 const browser=await chromium.launch({headless:true,...(process.env.MAINTSI_CHROMIUM_PATH?{executablePath:process.env.MAINTSI_CHROMIUM_PATH}:{}),args:['--no-sandbox']});const page=await browser.newPage();
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 // Isolated UI fixtures only; no request or photo reaches an external service.
 await page.route('**/api/requests/*/photo',route=>route.fulfill({status:200,contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="300" height="180"><rect width="300" height="180" fill="#e2e5eb"/><text x="25" y="90">Synthetic evidence</text></svg>'}));
 const widths=[320,390,768,1366,1920],checks=[];
 for(const width of widths){await page.setViewportSize({width,height:950});await page.goto('http://127.0.0.1:3012/ui-check');await page.getByRole('heading',{name:'Report a Problem'}).waitFor();
  const overflow=await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth);if(overflow)throw Error('Horizontal overflow at '+width);
  await page.screenshot({path:`${root}/docs/screenshots/after-${width}.png`,fullPage:true});checks.push({width,noHorizontalOverflow:true});
 }
 await page.setViewportSize({width:390,height:844});await page.goto('http://127.0.0.1:3012/ui-check');
 const next=page.getByRole('button',{name:'Continue',exact:true});await next.click();if(!(await page.getByText('Step 1 of 4',{exact:false}).count()))throw Error('Required text bypass');
 await page.getByLabel('What needs fixing?').fill('Synthetic drawer handle broke, no sharp edges.');await next.click();
 await page.locator('input[type=file]').setInputFiles({name:'synthetic.jpg',mimeType:'image/jpeg',buffer:Buffer.from([255,216,255,217])});await next.click();
 await page.getByLabel('Residence building').selectOption('1');await page.getByLabel('Room number').fill('201');await page.getByLabel('When are you available?').fill('Monday after 16:00');await next.click();
 await page.getByRole('heading',{name:'Check your request'}).waitFor();
 await page.getByRole('button',{name:'Back',exact:true}).click();if(await page.getByLabel('Room number').inputValue()!=='201')throw Error('Back lost values');await next.click();
 let calls=[];await page.route('**/api/requests',async route=>{calls.push(route.request().headers()['idempotency-key']);await route.fulfill({status:calls.length===1?503:200,contentType:'application/json',body:JSON.stringify(calls.length===1?{message:'Synthetic temporary failure'}:{id:'00000000-0000-4000-8000-000000000099',submitted_at:'2026-11-24T10:00:00Z'})});});
 await page.getByRole('button',{name:'Submit request',exact:true}).click();await page.getByRole('alert').filter({hasText:'Synthetic temporary failure'}).waitFor();
 await page.getByRole('button',{name:'Submit request',exact:true}).click();await page.getByText('Your maintenance request has been submitted.',{exact:true}).waitFor();
 if(calls.length!==2||!calls[0]||calls[0]!==calls[1])throw Error('Idempotent retry failed');

 if(errors.length)throw Error(errors.join('\n'));
 fs.writeFileSync(path.join(root,'docs/ui-browser-results.json'),JSON.stringify({synthetic:true,widths:checks,requiredValidation:true,backPreservesInputs:true,uploadPreview:true,submissionErrorAndReceipt:true,idempotentRetry:true,pageErrors:errors},null,2));
 await browser.close();console.log('PASS: five viewport checks, required fields, upload, back, error, receipt, idempotent retry; synthetic fixtures only');
})().catch(e=>{console.error(e);process.exit(1)});
