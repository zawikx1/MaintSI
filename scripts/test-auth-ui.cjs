const fs=require('fs');const path=require('path');const {spawn}=require('child_process');
const {chromium}=(()=>{try{return require('playwright')}catch{if(process.env.CODEX_PRIMARY_RUNTIME_NODE_MODULES)return require(process.env.CODEX_PRIMARY_RUNTIME_NODE_MODULES+'/playwright');throw Error('Optional UI check requires Playwright and an installed Chromium browser.');}})();
const root=path.resolve(__dirname,'..');
const port=Number(process.env.MAINTSI_UI_TEST_PORT||3017);
const base='http://127.0.0.1:'+port;
const fixture=path.join(root,'app/auth-design-check');
if(fs.existsSync(fixture))throw Error('Fixture exists');
fs.mkdirSync(fixture);fs.writeFileSync(path.join(fixture,'page.tsx'),'import {AuthPage} from "@/components/auth-page";export default function Page(){return <AuthPage/>;}');
const errorFixture=path.join(root,'app/auth-error-check');fs.mkdirSync(errorFixture);fs.writeFileSync(path.join(errorFixture,'page.tsx'),'import {AuthPage} from "@/components/auth-page";export default function Page(){return <AuthPage invalid/>;}');
const server=spawn(process.execPath,['node_modules/next/dist/bin/next','dev','--hostname','127.0.0.1','--port',String(port)],{cwd:root,stdio:['ignore','pipe','pipe']});
let log='';server.stdout.on('data',d=>{log+=d;process.stdout.write(d)});server.stderr.on('data',d=>{log+=d;process.stderr.write(d)});
(async()=>{let browser;try{
 for(let i=0;i<100;i++){try{const r=await fetch(base+'/auth-design-check',{signal:AbortSignal.timeout(3000)});if(r.ok)break;}catch{}if(i===99)throw Error(log);await new Promise(r=>setTimeout(r,200));}
 browser=await chromium.launch({...(process.env.MAINTSI_CHROMIUM_PATH?{executablePath:process.env.MAINTSI_CHROMIUM_PATH}:{}),headless:true,args:['--no-sandbox']});
 const page=await browser.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
 const checks=[];
 for(const width of [1440,768,390,320]){
  await page.setViewportSize({width,height:1000});await page.goto(base+'/auth-design-check');
  await page.getByRole('heading',{name:'Welcome back.'}).waitFor();
  if(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth))throw Error('Overflow at '+width);
  const assets=await page.locator('img').evaluateAll(imgs=>imgs.every(img=>img.complete&&img.naturalWidth>0));if(!assets)throw Error('Missing image');
  checks.push(width);
 }
 await page.setViewportSize({width:1440,height:1000});await page.goto(base+'/auth-design-check');
 let posts=[];await page.route('**/api/auth',async route=>{posts.push({method:route.request().method(),body:route.request().postData()});await route.fulfill({status:303,headers:{location:'/auth-error-check'}});});
 await page.getByRole('button',{name:'Sign in to MaintSI',exact:true}).click();if(posts.length)throw Error('Required fields bypassed');
 await page.getByLabel('Email address').fill('synthetic@example.test');await page.getByLabel('Password',{exact:true}).fill('synthetic-password');
 await page.getByRole('button',{name:'Show password',exact:true}).click();if(await page.getByLabel('Password',{exact:true}).getAttribute('type')!=='text')throw Error('Reveal failed');
 await page.getByRole('button',{name:'Hide password',exact:true}).click();
 await page.getByRole('button',{name:'Sign in to MaintSI',exact:true}).click();await page.getByRole('alert').waitFor();
 if(posts.length!==1||posts[0].method!=='POST'||!posts[0].body.includes('synthetic%40example.test'))throw Error('Native post failed');
 const context=await browser.newContext({javaScriptEnabled:false});const native=await context.newPage();let nativePosts=[];
 await native.route('**/api/auth',async route=>{nativePosts.push(route.request().method());await route.fulfill({status:303,headers:{location:'/auth-error-check'}});});
 await native.goto(base+'/auth-design-check');await native.getByLabel('Email address').fill('synthetic@example.test');await native.getByLabel('Password',{exact:true}).fill('synthetic-password');await native.getByRole('button',{name:'Sign in to MaintSI',exact:true}).click();await native.getByRole('alert').waitFor();
 if(nativePosts.join()!=='POST')throw Error('No-JS sign-in failed');
 if(errors.length)throw Error(errors.join('\n'));
 console.log(JSON.stringify({passed:true,widths:checks,localLogos:true,requiredValidation:true,passwordVisibility:true,nativePost:true,signInError:true,worksWithoutJavaScript:true,pageErrors:errors}));
 }catch(e){console.error(e);console.error(log.slice(-2500));process.exitCode=1;}finally{if(browser)await browser.close();server.kill('SIGTERM');fs.rmSync(fixture,{recursive:true,force:true});fs.rmSync(errorFixture,{recursive:true,force:true});}})();
