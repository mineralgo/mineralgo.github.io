
import fs from 'node:fs/promises'
import path from 'node:path'
import {pathToFileURL} from 'node:url'
import assert from 'node:assert/strict'
import {createServer} from 'vite'
import {buildReport} from '../src/analytics/metrics.js'
// Local-only fixture browser checks. EVERY remote request is intercepted.
const root=process.cwd(),out=path.resolve(root,'../../_analytics-qa'),tmp=path.join(out,'tmp')
await fs.mkdir(tmp,{recursive:true});process.env.TMP=tmp;process.env.TEMP=tmp
process.env.VITE_ANALYTICS_ENABLED='true'
const {chromium}=await import(pathToFileURL(process.env.MINERALGO_PLAYWRIGHT_MODULE||path.resolve(root,'../mineralgo-qa/node_modules/playwright-core/index.mjs')).href)
const server=await createServer({root,server:{host:'127.0.0.1',port:5187,strictPort:true}})
await server.listen()
const context=await chromium.launchPersistentContext(path.join(out,'browser-profile'),{headless:true,executablePath:process.env.MINERALGO_BROWSER_PATH||'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',acceptDownloads:true,args:['--disk-cache-dir='+path.join(out,'cache')],env:{...process.env,TEMP:tmp,TMP:tmp}})
const uid='11111111-1111-4111-8111-111111111111',records=JSON.parse(await fs.readFile('src/data/minerals.json','utf8')),events=[],errors=[],results=[]
let populated=false,admin=false,reportCalls=0,collectCalls=0

function dashboardFixture(){
 const at=Date.now(),ts=n=>new Date(at-n*60000).toISOString(),interaction='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
 const ev=(name,minutes,props={})=>({name,props,received_at:ts(minutes),visitor_key:'fixture-visitor',session_key:'fixture-session',user_id:uid,is_test:false,utm:{source:'xiaohongshu'}})
 return {events:[ev('page_view',5),ev('map_explore',3,{action:'continent',count:1}),ev('agent_submit',2,{interaction_id:interaction,has_image:false}),ev('agent_result',1.5,{interaction_id:interaction,request_id:interaction,route:'remote',ok:true,duration_ms:1000,error_code:'NONE'}),ev('favorite',1,{mineral_id:'brazilian_amethyst',value:true}),ev('agent_task_feedback',.5,{interaction_id:interaction,completed:false})],registrations:[{id:uid,created_at:ts(4),is_test:false}],ai:[{id:interaction,user_id:uid,created_at:ts(2),status:'succeeded',prompt_tokens:100,completion_tokens:20,actual_cost_usd:0,latency_ms:1000,provider_calls:1,is_test:false}],spans:[]}
}
const user={id:uid,email:'fixture@example.invalid',role:'authenticated',aud:'authenticated',created_at:new Date().toISOString(),app_metadata:{},user_metadata:{}}
const token=Buffer.from('{"alg":"HS256","typ":"JWT"}').toString('base64url')+'.'+Buffer.from(JSON.stringify({sub:uid,exp:Math.floor(Date.now()/1000)+3600,role:'authenticated'})).toString('base64url')+'.fixture-signature'
const session={access_token:token,refresh_token:'fixture-refresh',token_type:'bearer',expires_in:3600,expires_at:Math.floor(Date.now()/1000)+3600,user}
await context.addInitScript(()=>{Object.defineProperty(navigator,'webdriver',{get:()=>false})})
await context.route('**/*',async route=>{
 const url=route.request().url()
 if(url.startsWith('http://127.0.0.1:5187/'))return route.continue()
 const json=body=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(body),headers:{'access-control-allow-origin':'*'}})
 if(url.includes('.supabase.co/')){
  if(url.includes('/auth/v1/user'))return json(user)
  if(url.includes('/auth/v1/token'))return json(session)
  if(url.includes('/rpc/is_atlas_admin'))return json(admin)
  if(url.includes('/rest/v1/atlas_settings'))return json({id:true,draft_marketplace:false,published_marketplace:false,version:1})
  if(url.includes('/rest/v1/minerals'))return json(records)
  if(url.includes('/rest/v1/favorites'))return json([])
  if(url.includes('/atlas-analytics/collect')){collectCalls++;const body=route.request().postDataJSON();events.push(...body.events);return json({accepted:body.events.length})}
  if(url.includes('/atlas-analytics/report')){reportCalls++;const options=route.request().postDataJSON();return json({...buildReport(populated?dashboardFixture():{events:[],registrations:[],ai:[],spans:[]},options),collectionEnabled:false})}
  return route.fulfill({status:404,contentType:'application/json',body:'{"error":"fixture-unexpected-route"}'})
 }
 return route.abort()
})
try{
 const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message))
 await page.goto('http://127.0.0.1:5187/#/admin/analytics');await page.evaluate(()=>localStorage.clear());await page.reload()
 await page.getByRole('button',{name:'管理员登录',exact:true}).waitFor();assert.equal(reportCalls,0);results.push({case:'anonymous dashboard denial',passed:true})
 await page.evaluate(value=>localStorage.setItem('sb-xmejqnlituqhrvielcgu-auth-token',JSON.stringify(value)),session);await page.reload();await page.waitForTimeout(800)
 assert.equal(await page.getByRole('button',{name:'读取真实数据',exact:true}).count(),0);assert.equal(reportCalls,0);results.push({case:'ordinary user dashboard denial',passed:true})
 admin=true;await page.reload();await page.getByRole('button',{name:'读取真实数据',exact:true}).click();await page.getByText('所选范围暂无行为或AI请求数据。',{exact:false}).waitFor()
 for(const viewport of [{width:375,height:812},{width:1440,height:1000}]){
  await page.setViewportSize(viewport);await page.waitForTimeout(100)
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth&&document.querySelector('.analytics-page').scrollWidth<=document.querySelector('.analytics-page').clientWidth));await page.screenshot({path:path.join(out,'dashboard-empty-'+viewport.width+'.png'),fullPage:true})
  results.push({case:'admin empty dashboard '+viewport.width,passed:true})
 }

 populated=true;await page.getByRole('button',{name:'读取真实数据',exact:true}).click();await page.locator('.analytics-chart svg').waitFor()
 assert.equal(await page.locator('.analytics-metric').filter({hasText:'服务端请求成功率'}).getByText('100.0%',{exact:true}).count(),1)
 assert.equal(await page.locator('.analytics-metric').filter({hasText:'任务完成率（用户反馈）'}).getByText('0.0%',{exact:true}).count(),1)
 for(const viewport of [{width:375,height:812},{width:1440,height:1000}]){await page.setViewportSize(viewport);assert.ok(await page.evaluate(()=>{const m=document.querySelector('.analytics-page');return m.scrollWidth<=m.clientWidth}));await page.screenshot({path:path.join(out,'dashboard-fixture-'+viewport.width+'.png'),fullPage:true})}
 results.push({case:'populated fixture charts and distinct request/task metrics at mobile/desktop widths',passed:true})
 const download=page.waitForEvent('download');await page.getByRole('button',{name:'导出 CSV',exact:true}).click();await(await download).saveAs(path.join(out,'fixture-populated-report.csv'));results.push({case:'CSV download of fixture report',passed:true})
 await page.evaluate(()=>localStorage.clear());await page.goto('http://127.0.0.1:5187/?utm_source=xhs&utm_medium=social&utm_campaign=beta_01');await page.reload()
 await page.getByRole('button',{name:'同意统计',exact:true}).waitFor();assert.equal(collectCalls,0)
 await page.getByRole('button',{name:'同意统计',exact:true}).click();await page.waitForTimeout(500);assert.ok(collectCalls>0)
 await page.getByPlaceholder('搜索矿物或地区，例如：珍珠、缅甸、青金石').fill('巴西');await page.waitForTimeout(800)
 await page.locator('.agent-composer input[placeholder]').fill('巴西紫水晶');await page.locator('form.agent-composer').evaluate(form=>form.requestSubmit())
 await page.locator('.agent-card').first().waitFor();await page.getByRole('button',{name:'完成了',exact:true}).click()
 await page.evaluate(()=>import('/src/analytics/runtime.js').then(m=>m.tracker.flush()));await page.waitForTimeout(200)
 assert.ok(events.some(e=>e.name==='search'));assert.ok(events.some(e=>e.name==='agent_tool'));assert.ok(events.some(e=>e.name==='agent_result'&&e.props.route==='mock'));assert.ok(events.some(e=>e.name==='agent_task_feedback'))
 assert.ok(!JSON.stringify(events).includes('巴西'));assert.ok(!JSON.stringify(events).includes('fixture@example.invalid'))
 results.push({case:'opt-in search and mock Agent/tool/feedback events without raw text',passed:true})
 await page.getByRole('button',{name:'隐私设置',exact:true}).click();await page.getByRole('button',{name:'撤回同意',exact:true}).click()
 const before=collectCalls;await page.getByPlaceholder('搜索矿物或地区，例如：珍珠、缅甸、青金石').fill('珍珠');await page.waitForTimeout(700);await page.evaluate(()=>import('/src/analytics/runtime.js').then(m=>m.tracker.flush()));assert.equal(collectCalls,before)
 assert.equal(await page.evaluate(()=>localStorage.getItem('mineralgo.analytics.visitor.v1')),null);results.push({case:'withdrawal stops collection and clears local identifier',passed:true})

 await page.setViewportSize({width:375,height:812})
 const a=await page.locator('.analytics-privacy-link').boundingBox(),b=await page.locator('.agent-composer').boundingBox()
 assert.ok(a&&b&&(a.y+a.height<=b.y||b.y+b.height<=a.y||a.x+a.width<=b.x||b.x+b.width<=a.x))
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));results.push({case:'mobile privacy control does not overlap the map Agent composer',passed:true})
 assert.deepEqual(errors,[])
 const report={fixture:true,noRealBackendOrModels:true,at:new Date().toISOString(),results,pageErrors:errors,capturedEventNames:[...new Set(events.map(e=>e.name))],reportCalls,collectCalls}
 await fs.writeFile(path.join(out,'browser-fixture-results.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2))
}finally{await context.close();await server.close()}
