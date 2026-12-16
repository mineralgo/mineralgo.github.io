import {classifyIntent} from '../src/agent/intent.js'
import {createAnalyticsHandler} from '../supabase/functions/atlas-analytics/server.mjs'
import fs from 'node:fs'
import {PGlite} from 'file:///D:/CodexProjects/MineralGo/work/migo-agent/node_modules/@electric-sql/pglite/dist/index.js'
import {chromium} from 'file:///D:/CodexProjects/MineralGo/work/mineralgo-qa/node_modules/playwright-core/index.mjs'
import {createServer} from 'file:///D:/CodexProjects/MineralGo/work/migo-agent/node_modules/vite/dist/node/index.js'
import {createHandler} from '../supabase/functions/migo-agent/server.mjs'
import {createSupportHandler} from '../supabase/functions/migo-support/server.mjs'
const root='D:/CodexProjects/MineralGo/outputs/migo-routing-20261215',owner='11111111-1111-4111-8111-111111111111'
process.env.TEMP=root;process.env.TMP=root;process.env.PW_TEST_SCREENSHOT_NO_FONTS_READY='1'
process.env.VITE_MIGO_SUPPORT_ENABLED='true';process.env.VITE_MIGO_MODE='remote';process.env.VITE_ANALYTICS_ENABLED='true'
let adminAccess=true;const routingRequests=[];
const knowledgeCases=JSON.parse(fs.readFileSync('evals/knowledge-boundary.cases.json')).cases,knowledgeRequests=[];
const db=new PGlite(),rows=[],errors=[],blocked=[],checks=[],records=JSON.parse(fs.readFileSync('src/data/minerals.json'))
await db.exec("create role anon;create role authenticated;create role service_role bypassrls;grant usage on schema public to anon,authenticated,service_role;create schema auth;grant usage on schema auth to authenticated;create function auth.uid()returns uuid language sql as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;grant execute on function auth.uid()to authenticated;create function auth.jwt()returns jsonb language sql as $$select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb$$;grant execute on function auth.jwt()to authenticated;create function public.is_atlas_admin()returns boolean language sql as $$select auth.uid()='11111111-1111-4111-8111-111111111111'::uuid$$;")
await db.exec(fs.readFileSync('supabase/review/agent-quota.sql','utf8'));await db.exec(fs.readFileSync('supabase/review/p0-support.sql','utf8'))
await db.exec("create schema atlas_private;create table atlas_private.administrators(user_id uuid primary key,email text);create table auth.users(id uuid primary key,created_at timestamptz);")
await db.query('insert into atlas_private.administrators values($1,$2)',[owner,'fixture@example.invalid'])
await db.query('insert into auth.users values($1,clock_timestamp())',[owner])
await db.exec(fs.readFileSync('supabase/review/analytics.sql','utf8'));await db.exec('update atlas_analytics.settings set enabled=true')
await db.query('update atlas_ai.configuration set allowed_users=$1,allowed_models=$2',[[owner],['fixture/mineral:free']]);await db.exec('update atlas_support.settings set enabled=true')
const token=[Buffer.from(JSON.stringify({alg:'HS256',typ:'JWT'})).toString('base64url'),Buffer.from(JSON.stringify({sub:owner,role:'authenticated',exp:4102444800})).toString('base64url'),'fixture-not-a-real-signature'].join('.')
const user={id:owner,role:'authenticated',is_anonymous:false,email:'fixture@example.invalid',user_metadata:{display_name:'本地测试管理员'}}
let recoveryCalls=0;let queue=Promise.resolve(),modelCalls=0,edgeRequests=0,analyticsFail=false;const feedbackRequests=[];const favoriteWrites=[]
async function rpc(name,args,asUser){
 const job=async()=>{await db.query("select set_config('request.jwt.claim.sub',$1,false)",[asUser?owner:'']);await db.exec('set role '+(asUser?'authenticated':'service_role'))
 try{const order={is_atlas_admin:[],analytics_ingest:['p_visitor','p_session','p_user_id','p_events','p_utm','p_is_test','p_rate_key'],migo_support:['p_actor','p_action','p_data'],migo_health_snapshot:['p_user_id'],migo_reserve:['p_request_id','p_user_id','p_hash','p_model','p_kind'],migo_finish:['p_request_id','p_user_id','p_status','p_prompt_tokens','p_completion_tokens','p_actual_cost_usd','p_latency_ms','p_provider_calls'],migo_diagnostic_write:['p_user_id','p_trace_id','p_records']}[name]
 if(!order)throw Error('Unexpected RPC')
 const result=await db.query('select public.'+name+'('+order.map((_,i)=>'$'+(i+1)).join(',')+')',order.map(k=>args[k]))
 return Response.json(Object.values(result.rows[0])[0])
 }catch(e){return Response.json({message:e.message},{status:400})}finally{await db.exec('reset role')}}
 const promise=queue.then(job);queue=promise.catch(()=>{});return promise
}
const env={SUPABASE_URL:'https://fixture.supabase.co',SUPABASE_PUBLISHABLE_KEYS:'{"default":"fixture-public"}',SUPABASE_SECRET_KEYS:'{"default":"fixture-secret"}',OPENROUTER_API_KEY:'fixture-no-provider',MIGO_ENABLED:'true',MIGO_TEXT_MODEL:'fixture/mineral:free',MIGO_SUPPORT_ENABLED:'true',ANALYTICS_ENABLED:'true',ANALYTICS_HASH_SECRET:'x'.repeat(64)}
async function fetcher(url,init={}){
 if(url.includes('openrouter.ai')){modelCalls++;throw Error('Real/model request forbidden')}
 if(url.endsWith('/auth/v1/user'))return init.headers.Authorization==='Bearer '+token?Response.json(user):Response.json({error:'invalid'},{status:401})
 if(url.includes('/rpc/'))return rpc(url.split('/').at(-1),JSON.parse(init.body),init.headers.Authorization==='Bearer '+token)
 throw Error('Unexpected endpoint '+url)
}
const analytics=createAnalyticsHandler({env,fetcher});const agent=createHandler({env,fetcher,logger:row=>rows.push(row)}),support=createSupportHandler({env,fetcher})
const server=await createServer({root:process.cwd(),mode:'p0test',cacheDir:root+'/vite-cache',server:{host:'127.0.0.1',port:5204,strictPort:true}});await server.listen()
const context=await chromium.launchPersistentContext(root+'/browser-real-loop',{executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',headless:true,hasTouch:true,viewport:{width:1440,height:980}})
await context.clearCookies();
const page=context.pages()[0];page.setDefaultTimeout(18000);page.on('pageerror',e=>errors.push(e.message))
await context.addInitScript(({token,user})=>{localStorage.setItem('mineralgo.analytics.consent.v1','no');Object.defineProperty(navigator,'webdriver',{get:()=>false,configurable:true});if(localStorage.getItem('p0-anonymous'))return;localStorage.setItem('sb-xmejqnlituqhrvielcgu-auth-token',JSON.stringify({access_token:token,refresh_token:'fixture-refresh',expires_in:999999999,expires_at:4102444800,token_type:'bearer',user}))},{token,user})
await context.route(/^https?:\/\//,async route=>{
 const req=route.request(),url=new URL(req.url());if(url.hostname==='127.0.0.1')return route.continue()
 if(url.hostname.endsWith('supabase.co')){
  const path=url.pathname
  if(path==='/auth/v1/user')return route.fulfill({json:user})
  if(path==='/rest/v1/minerals')return route.fulfill({json:records})
  if(path==='/rest/v1/atlas_settings')return route.fulfill({json:{id:true,version:1,published_marketplace:false}})
  if(path==='/rest/v1/favorites'){if(req.method()!=='GET')favoriteWrites.push({method:req.method(),body:req.postData(),query:url.search});return route.fulfill({json:[]})}
  if(path==='/rest/v1/rpc/is_atlas_admin')return route.fulfill({json:adminAccess})
  if(path==='/functions/v1/atlas-analytics/collect'){
   const body=JSON.parse(req.postData());feedbackRequests.push(...body.events.filter(e=>e.name==='agent_task_feedback'))
   if(analyticsFail)return route.fulfill({status:503,json:{error:'fixture-offline'},headers:{'access-control-allow-origin':'http://127.0.0.1:5204'}})
   const h=new Headers(req.headers());h.set('origin','https://mineralgo.github.io');h.set('user-agent','MineralGo isolated QA')
   const response=await analytics(new Request(req.url(),{method:req.method(),headers:h,body:req.postData()}))
   return route.fulfill({status:response.status,headers:{...Object.fromEntries(response.headers),'access-control-allow-origin':'http://127.0.0.1:5204'},body:await response.text()})
  }
  if(path.startsWith('/functions/v1/migo-')){edgeRequests++;
   if(path.endsWith('/migo-agent')&&req.method()==='POST'){
    const body=JSON.parse(req.postData());const headers={'access-control-allow-origin':'http://127.0.0.1:5204'};
    if(['水晶和宝石区别','crystals vs gemstones','比较海蓝宝和蓝色托帕石','硬度呢','水晶','比较红宝石和蓝宝石，并在地图上展示图鉴产地'].includes(body.text)){routingRequests.push(body);return route.fulfill({json:{text:'[fixture routing] 模型分支占位，非真实模型答复。',ids:[],actions:[],provider:'openrouter',answerIntent:classifyIntent(body.text,{history:body.history}).kind,knowledgeSource:'model_knowledge'},headers})}
    if(knowledgeCases.some(c=>c.route==='model'&&c.text===body.text)){knowledgeRequests.push(body);const policy=classifyIntent(body.text);return route.fulfill({json:{text:'[fixture] 知识解答，用于验证边界，不是真实模型结果。',ids:[],actions:[],provider:'openrouter',answerIntent:policy.kind,knowledgeSource:'model_knowledge'},headers})}
    if(body.text==='请解释紫水晶为什么呈紫色？'){recoveryCalls++;return recoveryCalls===1?route.fulfill({status:502,json:{error:'INVALID_MODEL_RESPONSE',diagnostic:{traceId:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',requestId:body.requestId,stage:'reply_validation',errorCode:'INVALID_MODEL_RESPONSE',responseIssue:'invalid_json',costUsd:0,promptTokens:10}},headers}):route.fulfill({json:{text:'隔离模拟恢复回答，不是真实模型。',ids:[],actions:[],provider:'openrouter'},headers})}
    if(body.text==='请深入研究矿物，fixture额度')return route.fulfill({status:429,json:{error:'USER_DAILY_LIMIT'},headers});
   }
   if(req.method()==='POST'&&JSON.parse(req.postData()).text.includes('fixture错误结果'))return route.fulfill({json:{text:'Mock response deliberately contains wrong mineral.',ids:['baltic_amber'],actions:[],provider:'openrouter'},headers:{'access-control-allow-origin':'http://127.0.0.1:5204'}})
   const h=new Headers(req.headers());h.set('origin','https://mineralgo.github.io')
   const response=await(path.includes('migo-support')?support:agent)(new Request(req.url(),{method:req.method(),headers:h,...(req.method()==='GET'?{}:{body:req.postData()})}))
   return route.fulfill({status:response.status,headers:{...Object.fromEntries(response.headers),"access-control-allow-origin":"http://127.0.0.1:5204"},body:await response.text()})
  }
 }
 if(url.hostname.includes('tile.openstreetmap'))return route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><rect width="256" height="256" fill="#bbc7ba"/></svg>'})
 blocked.push(url.hostname);return route.abort()
})
const check=(name,ok)=>{assert(ok,name);checks.push({name,passed:true})}
function assert(ok,name){if(!ok)throw Error(name)}
async function sendFailure(text){const field=page.getByRole('textbox',{name:'与石小广对话'});await field.focus();await field.fill(text);await page.getByRole('button',{name:'发送',exact:true}).click();await page.locator('.agent-error-inline').waitFor()}
async function send(text){const field=page.getByRole('textbox',{name:'与石小广对话'});await field.focus();await page.locator('.agent-panel').waitFor();const n=await page.locator('.agent-exchange').count();await field.fill(text);await page.getByRole('button',{name:'发送',exact:true}).click();await page.locator('.agent-exchange').nth(n).waitFor();return page.locator('.agent-exchange').nth(n)}
try{
 await page.goto('http://127.0.0.1:5204/');await page.evaluate(()=>localStorage.removeItem('p0-anonymous'));await page.reload({waitUntil:'networkidle'});await page.getByRole('link',{name:'自动账本',exact:true}).waitFor()
 let reply=await send('欧洲的珍珠有哪些')
 check('Europe pearl returns Mediterranean pearl only',await reply.locator('.agent-card').count()===1&&(await reply.locator('.agent-card').innerText()).includes('地中海珍珠')&&!(await reply.innerText()).includes('琥珀'))
 check('finding records is not automatically task complete',await page.locator('[data-agent-state="results"]').isVisible())
 reply=await send('不要其他矿物，只要珍珠')
 check('correction preserves Europe and pearl constraints',await reply.locator('.agent-card').count()===1&&(await reply.innerText()).includes('地中海珍珠'))
 await reply.getByRole('button',{name:'没完成',exact:true}).click()
 await reply.getByText('已在本页标记；未开启统计或受隐私设置限制，尚未上传。',{exact:true}).waitFor()
 check('No gives visible acknowledgment without analytics consent',await reply.locator('.agent-feedback-status').isVisible())
 check('user failure changes task state to needs review',await page.locator('[data-agent-state="needs_review"]').isVisible())
 await page.getByRole('button',{name:'隐私设置',exact:true}).click();await page.getByRole('button',{name:'同意统计',exact:true}).click()
 await reply.getByLabel('失败原因',{exact:true}).selectOption('wrong_mineral')
 await reply.getByRole('button',{name:'提交原因',exact:true}).click()
 await reply.getByText('已提交：任务未完成。可补充原因。',{exact:true}).waitFor()
 const stored=(await db.query("select props from atlas_analytics.events where name='agent_task_feedback'order by received_at desc")).rows
 check('failure reason persisted through actual local analytics proxy and SQL',stored.length===1&&stored[0].props.reason==='wrong_mineral'&&stored[0].props.completed===false)
 check('feedback stores no raw conversation or photo',stored.every(r=>Object.keys(r.props).every(k=>['interaction_id','completed','reason'].includes(k))))
 await reply.getByRole('button',{name:'完成了',exact:true}).click()
 await reply.getByText('已提交：任务完成。',{exact:true}).waitFor()
 analyticsFail=true
 await reply.getByRole('button',{name:'没完成',exact:true}).click()
 await reply.getByText('已在本页标记，但提交失败。请重试。',{exact:true}).waitFor()
 check('HTTP failure never claims saved feedback',await reply.getByRole('button',{name:'重试提交反馈',exact:true}).isVisible())
 const failedId=feedbackRequests.at(-1).id;analyticsFail=false
 await reply.getByRole('button',{name:'重试提交反馈',exact:true}).click()
 await reply.getByText('已提交：任务未完成。可补充原因。',{exact:true}).waitFor()
 check('explicit retry uses the same event ID',feedbackRequests.at(-1).id===failedId)
 check('ordinary catalog checks never invoke AI proxy',edgeRequests===0)
 reply=await send('请核实欧洲珍珠，fixture错误结果')
 check('wrong model-fixture mineral is hidden by client guard',await reply.locator('.agent-card').count()===0&&(await reply.innerText()).includes('已隐藏不匹配结果'))
 check('wrong result never displays task complete',await page.locator('[data-agent-state="needs_review"]').isVisible())
 await page.screenshot({path:root+'/feedback-desktop.png'})
 await page.setViewportSize({width:375,height:812})
 reply=await send('欧洲的珍珠有哪些')
 const panel=await page.locator('.agent-panel').boundingBox(),map=await page.locator('.leaflet-container').boundingBox()
 check('mobile defaults to compact panel',panel.height<=812*.22+1)
 check('mobile retains at least half of the visible map above the panel',panel.y-map.y>=map.height*.5)
 check('mobile has no horizontal overflow',await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1))
 await reply.getByRole('button',{name:'没完成',exact:true}).click()
 await page.locator('.agent-panel-footer').getByText('反馈已提交',{exact:true}).waitFor()
 check('compact mobile feedback acknowledgement remains visible',await page.locator('.agent-panel-footer').isVisible())
 await page.screenshot({path:root+'/mobile-compact.png'})
 await page.getByRole('button',{name:'展开对话内容',exact:true}).click()
 const expanded=await page.locator('.agent-panel').boundingBox()
 check('user can explicitly expand the scrollable conversation',expanded.height>panel.height&&expanded.height<=812*.48+1)
 await page.getByRole('button',{name:'收起对话内容',exact:true}).click()
 await page.setViewportSize({width:375,height:480});await page.waitForTimeout(100)
 const input=await page.locator('.agent-composer').boundingBox()
 check('composer remains within short viewport (keyboard simulation)',input.y+input.height<=480)
 await page.screenshot({path:root+'/mobile-short-viewport.png'})
 await page.setViewportSize({width:1440,height:980})
 await sendFailure('请解释紫水晶为什么呈紫色？');const recovery=page.locator('.agent-error-inline');await recovery.waitFor()
 check('friendly format message is inline',await recovery.getByRole('alert').innerText().then(t=>t.includes('格式')&&t.includes('模型已经回话')))
 check('technical detail closed by default',!(await recovery.locator('details').evaluate(el=>el.open)))
 check('no automatic diagnostic dialog',await page.getByRole('dialog').count()===0)
 await page.waitForTimeout(250);check('failure does not auto retry',recoveryCalls===1)
 await recovery.getByRole('button',{name:'反馈问题',exact:true}).click()
 check('feedback is opened only on request',await page.getByRole('dialog').isVisible())
 const raw=page.getByRole('dialog').locator('details').filter({hasText:'展开详细诊断报告'});check('feedback report also folded',!(await raw.evaluate(el=>el.open)))
 await page.getByRole('button',{name:'关闭诊断',exact:true}).click()
 await recovery.getByRole('button',{name:'再试一次',exact:true}).click()
 await page.getByText('隔离模拟恢复回答，不是真实模型。',{exact:true}).waitFor();check('manual retry submits once',recoveryCalls===2)
 await sendFailure('请深入研究矿物，fixture额度');await page.locator('.agent-error-inline').waitFor()
 check('quota has accurate friendly message',(await page.locator('.agent-error-inline').innerText()).includes('早上 8 点'))
 check('quota does not offer immediate retry',await page.locator('.agent-error-inline').getByRole('button',{name:'再试一次',exact:true}).count()===0)
 await page.setViewportSize({width:375,height:812});await page.waitForTimeout(150);const errorBox=await page.locator('.agent-error-inline').boundingBox(),messageBox=await page.locator('.agent-messages').boundingBox();check('mobile error starts in visible message area',errorBox.y>=messageBox.y-2&&errorBox.y<messageBox.y+messageBox.height);await page.screenshot({path:root+'/care-mobile.png'})
 check('mobile inline error preserves compact panel',(await page.locator('.agent-panel').boundingBox()).height<=812*.22+1)
 check('mobile inline error no horizontal overflow',await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1))
 await page.locator('.agent-error-inline').getByRole('button',{name:'浏览图鉴',exact:true}).click()
 check('browse catalog closes conversation',await page.locator('.agent-panel').count()===0)
 check('browse catalog opens actual mineral list',await page.getByText('地中海珍珠',{exact:true}).count()>0)
 await page.screenshot({path:root+'/care-catalog.png'})
 await page.setViewportSize({width:1440,height:980})
 await page.getByRole('textbox',{name:'与石小广对话'}).focus();await page.getByRole('button',{name:'清空对话',exact:true}).click()
 for(const c of knowledgeCases.filter(c=>c.route==='model')){
  const result=await send(c.text);check(c.id+' routes to simulated model without false catalog no-match',(await result.innerText()).includes('[fixture]')&&!((await result.innerText()).includes('没有找到匹配记录')));check(c.id+' does not invent catalog cards',await result.locator('.agent-card').count()===0)
 }
 check('all five knowledge/time questions used the intended remote path',knowledgeRequests.length===5)
 const noWriteBefore=favoriteWrites.length,edgeBefore=edgeRequests;let follow=await send('帮我收藏刚才提到的矿物。')
 check('knowledge favorite asks for catalog binding',(await follow.innerText()).includes('还没有对应到可操作的图鉴记录'))
 check('unbound knowledge favorite uses no extra model and writes nothing',edgeRequests===edgeBefore&&favoriteWrites.length===noWriteBefore&&await follow.locator('.agent-confirm').count()===0)
 let catalog=await send('欧洲有哪些珍珠？');check('catalog query still returns only actual European pearl',await catalog.locator('.agent-card').count()===1&&(await catalog.innerText()).includes('地中海珍珠'))
 follow=await send('帮我收藏刚才提到的矿物。');check('bound catalog favorite proposes confirmation only',await follow.locator('.agent-confirm').isVisible()&&favoriteWrites.length===noWriteBefore)
 await page.screenshot({path:root+'/knowledge-desktop.png'})
 await page.setViewportSize({width:375,height:812});await page.waitForTimeout(100);check('knowledge flow mobile has no horizontal overflow',await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));await page.screenshot({path:root+'/knowledge-mobile.png'})
 await page.setViewportSize({width:1440,height:980});await page.getByRole('textbox',{name:'与石小广对话'}).focus();await page.getByRole('button',{name:'清空对话',exact:true}).click()
 check('clearing chat clears developer routing records',await page.evaluate(()=>window.__MIGO_ROUTING__.read().length===0))
 for(const text of ['水晶和宝石区别','硬度呢','crystals vs gemstones','比较海蓝宝和蓝色托帕石','水晶','比较红宝石和蓝宝石，并在地图上展示图鉴产地']){const r=await send(text);check('P0 reasoning routes remotely: '+text,(await r.innerText()).includes('[fixture routing]')&&await r.locator('.agent-card').count()===0)}
 check('all six semantic/unknown/mixed inputs reach proxy',routingRequests.length===6)
 const routeRows=await page.evaluate(()=>window.__MIGO_ROUTING__.read())
 check('developer records include semantic rule and remote dispatch',routeRows.some(r=>r.rules.includes('semantic.comparison')&&r.route==='remote'&&r.remoteProviderInvoked&&r.proxyRequestMade))
 check('fixture without usage does not prove a real model call',routeRows.filter(r=>r.event==='outcome').every(r=>r.modelCallStatus==='unknown'))
 check('development logs exclude raw prompts and credentials',!JSON.stringify(routeRows).includes('水晶')&&!JSON.stringify(routeRows).includes('fixture-user-token'))
 await page.setViewportSize({width:375,height:812});await page.screenshot({path:root+'/routing-mobile.png'});check('routing change keeps mobile within viewport',await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1))
 const requestsBeforeLocalMode=routingRequests.length;adminAccess=false;await page.reload({waitUntil:'networkidle'});let offline=await send('水晶和宝石区别')
 check('catalog-only mode explains missing model instead of returning seven quartz cards',(await offline.innerText()).includes('需要知识推理')&&await offline.locator('.agent-card').count()===0)
 check('model-unavailable has its own task state',await page.locator('[data-agent-state="needs_model"]').isVisible())
 check('local-only mode did not call proxy',routingRequests.length===requestsBeforeLocalMode)
 const actual=await send('找找欧洲的珍珠');check('explicit catalog query still works without AI',await actual.locator('.agent-card').count()===1&&(await actual.innerText()).includes('地中海珍珠'))
 await page.screenshot({path:root+'/catalog-only-mobile.png'})
 check('no JavaScript errors',errors.length===0);check('no real model calls',modelCalls===0)
}catch(e){checks.push({name:'FAILED',error:e.stack});process.exitCode=1;try{await page.screenshot({path:root+'/browser-FAILED.png',timeout:5000})}catch{}}
finally{const routingTrace=await page.evaluate(()=>window.__MIGO_ROUTING__?.read()||[]).catch(()=>[]);fs.writeFileSync(root+'/browser-results.json',JSON.stringify({routingTrace,checks,errors,modelCalls,AIProxyFixtureRequests:edgeRequests,fixture:'React and Leaflet; test consent; actual local analytics proxy and isolated SQL; deliberately incorrect/error/recovery fixtures. No real model or production writes.'},null,2));await context.close();await server.close();await db.close();console.log(JSON.stringify({checks,errors,modelCalls},null,2))}
