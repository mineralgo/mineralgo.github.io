import fs from 'node:fs'
import {createServer} from 'file:///D:/CodexProjects/MineralGo/work/migo-agent/node_modules/vite/dist/node/index.js'
import {chromium} from 'file:///D:/CodexProjects/MineralGo/work/mineralgo-qa/node_modules/playwright-core/index.mjs'
import {supportFixture,owner,member,tokens,records} from '../tests/helpers/support-fixture.mjs'
import {healthResult} from '../supabase/functions/migo-agent/health.mjs'
const out='D:/CodexProjects/MineralGo/outputs/migo-support-20261216'
process.env.TEMP=out;process.env.TMP=out;process.env.PW_TEST_SCREENSHOT_NO_FONTS_READY='1'
process.env.VITE_MIGO_SUPPORT_ENABLED='true';process.env.VITE_MIGO_MODE='remote';process.env.VITE_ANALYTICS_ENABLED='false'
const f=await supportFixture(),request=await f.seed(),checks=[],errors=[],feedbackPayloads=[];let loseAck=true,aiFixtureRequests=0
await f.rpc('migo_diagnostic_write',{p_user_id:owner,p_trace_id:request.trace,p_records:[{traceId:request.trace,requestId:request.id,sequence:0,stage:'model_initial',outcome:'failed',errorCode:'UPSTREAM_UNAVAILABLE',productVersion:'fixture-support'},{traceId:request.trace,requestId:request.id,sequence:1,stage:'request',outcome:'failed',errorCode:'UPSTREAM_UNAVAILABLE',productVersion:'fixture-support'}]},null,true)
const server=await createServer({root:process.cwd(),cacheDir:out+'/vite-cache',server:{host:'127.0.0.1',port:5204,strictPort:true}});await server.listen()
const context=await chromium.launchPersistentContext(out+'/browser',{executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',headless:true,viewport:{width:1440,height:980}})
const page=await context.newPage();page.setDefaultTimeout(30000);page.on('pageerror',e=>errors.push(e.message))
const users={owner:{id:owner,email:'owner@example.invalid',role:'authenticated',is_anonymous:false,user_metadata:{display_name:'本地测试管理员'}},member:{id:member,email:'member@example.invalid',role:'authenticated',is_anonymous:false,user_metadata:{display_name:'本地测试普通账户',admin:true}}}
await context.addInitScript(({tokens,users,runId})=>{if(localStorage.getItem("support-run")!==runId){localStorage.setItem("support-actor","owner");localStorage.setItem("support-run",runId)}localStorage.setItem('mineralgo.analytics.consent.v1','no');const actor=localStorage.getItem('support-actor')||'owner';localStorage.setItem('sb-xmejqnlituqhrvielcgu-auth-token',JSON.stringify({access_token:tokens[actor],refresh_token:'fixture-refresh',expires_at:4102444800,expires_in:999999999,token_type:'bearer',user:users[actor]}))},{tokens,users,runId:crypto.randomUUID()})
await context.route(/^https?:\/\//,async route=>{
 const req=route.request(),u=new URL(req.url());if(u.hostname==='127.0.0.1')return route.continue()
 if(u.hostname.endsWith('supabase.co')){
  const actor=req.headers().authorization==='Bearer '+tokens.member?'member':'owner'
  if(u.pathname==='/auth/v1/user')return route.fulfill({json:users[actor]})
  if(u.pathname==='/rest/v1/minerals')return route.fulfill({json:records})
  if(u.pathname==='/rest/v1/favorites')return route.fulfill({json:[]})
  if(u.pathname==='/rest/v1/atlas_settings')return route.fulfill({json:{id:true,version:1,published_marketplace:false}})
  if(u.pathname==='/rest/v1/rpc/is_atlas_admin')return route.fulfill({json:actor==='owner'})
  if(u.pathname.endsWith('/migo-agent/health')){
   const snapshot=await f.rpc('migo_health_snapshot',{p_user_id:actor==='owner'?owner:member},null,true)
   const health=healthResult({configured:true,runtimeEnabled:true,snapshot});return route.fulfill({status:health.http,json:{...health.body,productVersion:'fixture-health'},headers:{'access-control-allow-origin':'http://127.0.0.1:5204'}})
  }
  if(u.pathname.includes('/functions/v1/migo-support/')){
   const body=JSON.parse(req.postData()),headers={'access-control-allow-origin':'http://127.0.0.1:5204'}
   if(u.pathname.endsWith('/feedback'))feedbackPayloads.push(body)
   const r=await f.handler(new Request(req.url(),{method:req.method(),headers:{...req.headers(),origin:'https://mineralgo.github.io'},body:req.postData()}))
   if(u.pathname.endsWith('/feedback')&&loseAck){loseAck=false;await r.text();return route.abort('failed')}
   return route.fulfill({status:r.status,body:await r.text(),headers:{...Object.fromEntries(r.headers),...headers}})
  }
  if(u.pathname.endsWith('/migo-agent')&&req.method()==='POST'){aiFixtureRequests++;return route.fulfill({status:503,json:{error:'BACKEND_UNAVAILABLE',diagnostic:{traceId:request.trace,requestId:request.id,model:'fixture/mineral:free',stage:'model_initial',errorCode:'BACKEND_UNAVAILABLE'}},headers:{'access-control-allow-origin':'http://127.0.0.1:5204'}})}
 }
 if(u.hostname.includes('tile.openstreetmap'))return route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><rect width="256" height="256" fill="#bbc7ba"/></svg>'})
 return route.abort()
})
const check=(name,ok)=>{checks.push({name,pass:!!ok});if(!ok)throw Error(name)}
try{
 await page.goto('http://127.0.0.1:5204/',{waitUntil:'domcontentloaded',timeout:60000});await page.getByRole('link',{name:'自动账本',exact:true}).waitFor()
 const field=page.getByRole('textbox',{name:'与石小广对话'});await field.fill('为什么红宝石是红色的？');await page.getByRole('button',{name:'发送',exact:true}).click()
 const error=page.locator('.agent-error-inline');await error.waitFor();check('error explanation appears inside conversation',await error.getByRole('alert').isVisible())
 check('diagnostics never opens automatically',await page.getByRole('dialog').count()===0)
 check('existing map remains mounted once',await page.locator('.leaflet-container').count()===1)
 await error.getByRole('button',{name:'反馈问题',exact:true}).click();const dialog=page.getByRole('dialog');await dialog.waitFor()
 const detail=dialog.locator('details').filter({hasText:'展开详细诊断报告'});check('technical report folded by default',!(await detail.evaluate(el=>el.open)))
 check('one-click submission needs no mandatory checkbox',await dialog.getByRole('checkbox').count()===0)
 const send=dialog.getByRole('button',{name:'发送脱敏反馈',exact:true});await send.waitFor();await page.waitForFunction(()=>{const b=[...document.querySelectorAll('button')].find(b=>b.textContent==='发送脱敏反馈');return b&&!b.disabled})
 await send.click();await dialog.getByRole('button',{name:'重试提交反馈',exact:true}).waitFor()
 check('lost acknowledgment has visible retry',await dialog.getByText(/还没确认送达/).isVisible())
 await dialog.getByRole('button',{name:'重试提交反馈',exact:true}).click();await dialog.locator('[data-feedback-receipt]').waitFor()
 const receipt=await dialog.locator('[data-feedback-receipt]').getAttribute('data-feedback-receipt')
 check('saved receipt matches actual SQL row',await f.scalar('select count(*)from atlas_support.feedback where id=$1',[receipt])===1)
 check('retry keeps exactly the same ID and sanitized payload',feedbackPayloads.length===2&&JSON.stringify(feedbackPayloads[0])===JSON.stringify(feedbackPayloads[1]))
 check('optional note stays empty',feedbackPayloads[0].note==='')
 check('default report has no prompt/image/credential fields',!JSON.stringify(feedbackPayloads[0]).includes('为什么红宝石')&&!JSON.stringify(feedbackPayloads[0]).includes(tokens.owner)&&!JSON.stringify(feedbackPayloads[0]).includes('base64'))
 await page.setViewportSize({width:375,height:812});check('mobile dialog fits viewport',(await dialog.boundingBox()).height<=812-16)
 check('mobile no horizontal overflow',await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1))
 await page.screenshot({path:out+'/feedback-mobile.png'})
 await dialog.getByText('展开详细诊断报告',{exact:true}).click();check('evidence reasons and checked times available',await dialog.getByText(/公共接口可达|近期已记录真实模型/).count()>0)
 await page.screenshot({path:out+'/evidence-mobile.png'});await dialog.getByRole('button',{name:'关闭诊断',exact:true}).click()
 check('map remains available after report closes',await page.locator('.leaflet-container').count()===1)
 await page.getByRole('button',{name:'Switch to English',exact:true}).click()
 await error.getByRole('button',{name:'Report issue',exact:true}).click();const englishDialog=page.getByRole('dialog')
 check('English Migo explanation is rendered',await englishDialog.getByRole('heading',{name:'Migo · Let’s take a look',exact:true}).isVisible())
 check('saved receipt remains visible and translated after reopening',await englishDialog.locator('[data-feedback-receipt]').isVisible()&&(await englishDialog.locator('.feedback-receipt').innerText()).includes('Got it'))
 check('English technical report is folded',!(await englishDialog.locator('details').filter({hasText:'Detailed diagnostic report'}).evaluate(el=>el.open)))
 await page.screenshot({path:out+'/feedback-English.png'});await englishDialog.getByRole('button',{name:'Close diagnostics',exact:true}).click()
 await page.locator('button[lang="zh-CN"]').click()
 await page.setViewportSize({width:1440,height:980});await page.goto('http://127.0.0.1:5204/#/admin/support')
 await page.getByRole('button',{name:'读取真实数据',exact:true}).click();await page.locator('.support-feedback').first().waitFor()
 check('administrator sees user receipt and request ID',(await page.locator('.support-feedback').innerText()).includes(receipt)&&(await page.locator('.support-feedback').innerText()).includes(request.id))
 check('administrator sees verified same-account trace link',(await page.locator('.support-feedback').innerText()).includes('同账户服务端追踪已关联'))
 await page.getByRole('button',{name:'归因、转为Badcase与回归记录'}).click()
 await page.getByRole('checkbox',{name:'转为 Badcase'}).check();await page.getByLabel('归因',{exact:true}).selectOption('protocol')
 await page.getByLabel('修复说明',{exact:true}).fill('isolated browser regression');await page.getByLabel('回归测试结果',{exact:true}).fill('passed no-inference feedback loop')
 await page.getByRole('button',{name:'保存处理记录',exact:true}).click();await page.waitForTimeout(250)
 check('administrator update persisted',await f.scalar('select badcase from atlas_support.feedback where id=$1',[receipt])===true)
 await page.screenshot({path:out+'/admin-feedback.png'})
 await page.evaluate(()=>localStorage.setItem('support-actor','member'));await page.reload({waitUntil:'domcontentloaded',timeout:60000})
 await page.getByRole('heading',{name:'需要管理员账户'}).waitFor();check('ordinary account cannot view administrator dashboard',await page.getByRole('heading',{name:'需要管理员账户'}).isVisible())
 check('user metadata admin claim did not grant administrator access',await page.locator('.support-feedback').count()===0)
 check('no model inference in diagnosis/feedback',f.inferenceCalls()===0)
 check('original catalog and favorites unchanged',await f.scalar('select count(*)from public.minerals')===records.length&&await f.scalar('select count(*)from public.favorites')===1)
 check('no JavaScript errors',errors.length===0)
}catch(e){checks.push({name:'FAILED',pass:false,error:e.stack});process.exitCode=1;await page.screenshot({path:out+'/browser-FAILED.png'}).catch(()=>{})}
finally{const result={checks,errors,actualModelCalls:f.inferenceCalls(),mockAiErrors:aiFixtureRequests,feedbackAttempts:feedbackPayloads.length,kind:'Actual UI/proxy/isolated SQL; Auth and upstream faults are fixtures. No production writes or real model.'};fs.writeFileSync(out+'/browser-results.json',JSON.stringify(result,null,2));console.log(JSON.stringify(result,null,2));await context.close();await server.close();await f.close()}
