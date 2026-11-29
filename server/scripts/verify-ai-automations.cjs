// Synthetic, disposable SQL verification. No business database, model calls or real Feishu sends.
const assert=require('node:assert/strict')
const {readFileSync}=require('node:fs')
const {resolve}=require('node:path')
const {execFileSync}=require('node:child_process')
const {randomUUID}=require('node:crypto')
async function main(){
  const runtime=process.env.AI_TEST_DB_RUNTIME
  if(!runtime?.startsWith('/private/tmp/yangshao-ai-db.'))throw Error('Use isolated PGlite runtime')
  const {PGlite}=require(resolve(runtime,'@electric-sql/pglite')),{PGLiteSocketServer}=require(resolve(runtime,'@electric-sql/pglite-socket'))
  const root=resolve(__dirname,'../..')
  process.env.DATABASE_URL='postgresql://postgres:postgres@127.0.0.1:55441/postgres?connection_limit=1&pool_timeout=30'
  process.env.JWT_SECRET='automation-isolated-signing-secret';process.env.AI_API_KEY_SECRET='automation-isolated-cipher-secret'
  const sql=execFileSync(resolve(root,'server/node_modules/.bin/prisma'),['migrate','diff','--from-empty','--to-schema-datamodel',resolve(root,'server/prisma/schema.prisma'),'--script'],{env:process.env,encoding:'utf8'})
  const migration=readFileSync(resolve(root,'server/prisma/migrations/20261012000000_ai_automations/migration.sql'),'utf8')
  assert(!/^\s*(DROP|DELETE|UPDATE|TRUNCATE)\b|ALTER TABLE "(?!AiAutomation)/m.test(migration))
  const db=await PGlite.create();let socket,app,prisma,passed=0
  const check=async(name,fn)=>{await fn();passed++;console.log('PASS '+name)}
  try{
    await db.exec(sql.split(';').filter(s=>!/\b(?:CREATE TABLE|CREATE (?:UNIQUE )?INDEX|ALTER TABLE) "AiAutomation/.test(s)).join(';'))
    await db.exec(migration)
    socket=new PGLiteSocketServer({db,host:'127.0.0.1',port:55441});await socket.start()
    const {NestFactory}=require('@nestjs/core'),{AppModule}=require('../dist/src/app.module'),{PrismaService}=require('../dist/src/prisma/prisma.service')
    const {AutomationService}=require('../dist/src/ai/automation/automation.service'),{AutomationRuntime}=require('../dist/src/ai/automation/automation.runtime'),{AutomationFeishuService,DeliveryRejected}=require('../dist/src/ai/automation/automation-feishu.service'),{AutomationReportService}=require('../dist/src/ai/automation/automation-report.service')
    const {AiService}=require('../dist/src/ai/ai.service'),{AiConfigService}=require('../dist/src/ai/ai-config.service'),{FeishuRuntime}=require('../dist/src/ai/feishu/feishu.runtime')
    const {definitionSchema,beijingDate,shiftDay}=require('../dist/src/ai/automation/automation.schema'),{catalog}=require('../dist/src/ai/ai.catalog'),{encryptAiKey}=require('../dist/src/ai/ai.security'),{defaultLabParameters,createEmptyInputs}=require('../dist/src/common/lab')
    app=await NestFactory.create(AppModule,{logger:false,abortOnError:false});app.setGlobalPrefix('api')
    for(const type of [AutomationRuntime,FeishuRuntime]){app.get(type).onApplicationBootstrap=()=>{};app.get(type).beforeApplicationShutdown=async()=>{}}
    await app.init();prisma=app.get(PrismaService)
    const service=app.get(AutomationService),worker=app.get(AutomationRuntime),gateway=app.get(AutomationFeishuService),reports=app.get(AutomationReportService)
    const sends=[];let sendFailure='',revokeDuringRead=false
    gateway.groups=async()=>[{id:'chat-group',name:'隔离测试群',appId:'test-app'}]
    gateway.send=async(chat,appId,key,report)=>{if(sendFailure===chat)throw new DeliveryRejected('模拟明确拒绝');if(sendFailure==='unknown')throw Error('模拟传输结果不确定');sends.push({chat,key,report});return 'message-'+key}
    await prisma.user.createMany({data:[{id:'root',account:'root-test',username:'主管理员',role:'ROOT_ADMIN',passwordHash:'fixture'},{id:'sub',account:'sub-test',username:'子管理员',role:'SUB_ADMIN',passwordHash:'fixture'},...['a','b','c'].map(id=>({id,account:'fixture-'+id,username:'实验室'+id,role:'FRONTEND_USER',passwordHash:'fixture'}))]})
    const rules=catalog.map(c=>({resource:c.key,readFields:c.fields.filter(f=>!f.key.startsWith('actions.')).map(f=>f.key),writeFields:[],ownerIds:['a','b']}))
    await prisma.aiSettings.create({data:{id:'global',enabled:true,dailyRequestLimit:0,blockedFields:{}}})
    await prisma.aiPolicy.createMany({data:[{subjectId:'root',rules},{subjectId:'sub',rules}]})
    await prisma.subAdminFrontendPermission.createMany({data:['a','b'].map(frontendUserId=>({subAdminId:'sub',frontendUserId,createdById:'root'}))})
    const model=await prisma.aiModel.create({data:{id:'model',name:'隔离模型',modelId:'fixture',baseUrl:'https://api.example.com/v1',apiKeyCipher:encryptAiKey('fixture'),tools:true}})
    await prisma.aiFeishuConfig.create({data:{id:'admin',appId:'test-app',appSecretCipher:encryptAiKey('fixture'),enabled:true,publicSiteUrl:'https://example.com/admin'}})
    for(const [id,role]of [['root','ROOT_ADMIN'],['sub','SUB_ADMIN']])await prisma.aiFeishuBinding.create({data:{userId:id,configId:'admin',appId:'test-app',tenantKey:'tenant',openId:id,chatId:'chat-'+id,defaultModelId:model.id,roleSnapshot:role,ownerSnapshot:id}})
    const rootUser=await service.actor('root'),sub=await service.actor('sub'),a=await service.actor('a')
    const d=()=>definitionSchema.parse({name:'测试日报',kind:'report',ownerIds:['a','b'],schedule:{type:'daily',time:'09:00'},period:'yesterday',modelId:'model',destinationIds:['self']})
    const date=shiftDay(beijingDate(new Date()),-1)
    for(const owner of ['a','b'])await prisma.labSheet.create({data:{frontendUserId:owner,date,parameters:defaultLabParameters,sampleBlocks:{create:Array.from({length:owner==='a'?62:10},(_,index)=>({index,inputs:{...createEmptyInputs(index),ironRaw:index<60?1:null,price:index===0?null:10,paymentStatus:'未结款',customerText:'张三'},results:{},parameterSnapshot:defaultLabParameters}))}}})
    await check('subadmins default disabled and frontend cannot manage automations',async()=>{assert.equal(await service.canManage(sub),false);await assert.rejects(()=>service.prepare(sub,{definition:d()}));await assert.rejects(()=>service.prepare(a,{definition:d()}))})
    await check('complete SQL report > 50 rows, blanks and missing price; preview sends nothing',async()=>{const report=await service.preview(rootUser,d());assert.deepEqual(report.sections[0].rows.at(-1).slice(0,4),['合计',70,'680.00',2]);assert.equal(sends.length,0);assert.equal(await prisma.aiAutomationTask.count(),0)})
    await check('income includes valid paid recharges once, not gifts, reversals or prepaid consumption twice',async()=>{
      const member=await prisma.sharedPrepaidMember.create({data:{phone:'13900000000',createdById:'a'}})
      await prisma.sharedPrepaidRecharge.createMany({data:[{idempotencyKey:'valid',paidAmount:100,giftAmount:20,totalAmount:120,remainingAmount:120},{idempotencyKey:'reversed',paidAmount:100,giftAmount:0,totalAmount:100,remainingAmount:0,reversedAt:new Date()},{idempotencyKey:'opening',paidAmount:500,giftAmount:0,totalAmount:500,remainingAmount:500,isOpeningBalance:true}].map(x=>({...x,memberId:member.id,ownerFrontendUserId:'a',actorUserId:'a',rechargeDate:date}))})
      const row=await prisma.sampleBlock.findFirst({where:{sheet:{frontendUserId:'a',date},index:1}})
      await prisma.sampleBlock.update({where:{id:row.id},data:{inputs:{...row.inputs,paymentStatus:'预存款'}}})
      const report=await service.preview(rootUser,d()),total=report.sections[0].rows.at(-1)
      // Existing income reports include any non-reversed paidAmount, including opening records.
      assert.equal(total[4],70);assert.equal(total[5],'1290.00');assert.equal(total[2],'680.00')
    })
    await check('real unpaid SQL excludes settled/monthly, preserves 30-day boundary and account provenance',async()=>{
      const today=beijingDate(new Date()),past=shiftDay(today,-30),near=shiftDay(today,-29)
      for(const owner of ['a','b'])for(const day of [past,near])await prisma.labSheet.create({data:{frontendUserId:owner,date:day,parameters:defaultLabParameters,sampleBlocks:{create:['未结款','月结款','已结款'].map((paymentStatus,index)=>({index,inputs:{...createEmptyInputs(index),ironRaw:1,price:60,paymentStatus,customerText:'同名客户'},results:{},parameterSnapshot:defaultLabParameters}))}}})
      const report=await service.preview(rootUser,{...d(),kind:'overdue',period:'current',sendWhen:'nonempty'})
      assert.equal(report.sections[0].totals.样品数,2);assert.equal(report.sections[0].totals.金额,'120.00');assert.equal(report.sections[0].rows.length,2)
    })
    const draft=await service.prepare(rootUser,{definition:d()});let task
    await check('draft requires confirmation, repeat confirmation idempotent',async()=>{assert.equal(await prisma.aiAutomationTask.count(),0);task=await service.confirm(rootUser,draft.id);assert.equal((await service.confirm(rootUser,draft.id)).id,task.id);assert.equal(await prisma.aiAutomationTask.count(),1)})
    await check('creation scope fixed; a model cannot add non-selected accounts',async()=>{await assert.rejects(()=>service.prepare(rootUser,{definition:d()},'conversation',['a']));assert.deepEqual(task.definition.ownerIds,['a','b'])})
    await check('permission and group policies enforced at draft creation',async()=>{await service.permission(rootUser,'sub',{enabled:true});await assert.rejects(()=>service.prepare(sub,{definition:{...d(),ownerIds:['c']}}));const g=await service.destination(rootUser,undefined,{name:'测试群',chatId:'chat-group',enabled:true,allowedUserIds:['sub'],ownerIds:['a'],rules:[{resource:'samples',fields:['inputs.price']}]});await assert.rejects(()=>service.prepare(rootUser,{definition:{...d(),destinationIds:[g.id]}}));await prisma.aiAutomationDestination.update({where:{id:g.id},data:{ownerIds:['a','b'],rules:rules.filter(r=>['samples','income'].includes(r.resource)).map(r=>({resource:r.resource,fields:r.readFields}))}})})
    await check('stale authorization rejects draft confirmation',async()=>{const pending=await service.prepare(rootUser,{definition:d()});await prisma.aiSettings.update({where:{id:'global'},data:{revision:{increment:1}}});await assert.rejects(()=>service.confirm(rootUser,pending.id))})
    await check('only latest missed occurrence is caught up; repeated scheduler is unique',async()=>{const from=new Date(date+'T09:00:00+08:00');from.setUTCDate(from.getUTCDate()-2);const now=new Date(date+'T10:00:00+08:00');await prisma.aiAutomationTask.update({where:{id:task.id},data:{nextRunAt:from}});await Promise.all([worker.schedule(now),worker.schedule(now)]);const rows=await prisma.aiAutomationRun.findMany({where:{taskId:task.id},orderBy:{scheduledFor:'asc'}});assert.equal(rows.length,3);assert.deepEqual(rows.map(r=>r.status),['MISSED','MISSED','PENDING'])})
    let run
    await check('concurrent worker claims one report without asking the model to summarize',async()=>{await Promise.all([worker.generateNext(),worker.generateNext()]);run=await prisma.aiAutomationRun.findFirst({where:{taskId:task.id,status:'READY'}});assert(run);assert(!run.reportCipher.includes('检测'));const report=await service.result(rootUser,run.id);assert.equal(report.summary,undefined);assert.equal(await prisma.aiAuditLog.count({where:{action:'CHAT_REQUEST'}}),0);assert.equal(await prisma.aiAutomationDelivery.count({where:{runId:run.id}}),1)})
    await check('known send is not duplicated by repeated worker execution',async()=>{await worker.deliverNext();await worker.deliverNext();assert.equal(sends.length,1);assert.equal((await prisma.aiAutomationRun.findUnique({where:{id:run.id}})).status,'SENT')})
    await check('manual execution request id is idempotent and arbitrary backfill rejected',async()=>{const requestId=randomUUID();const x=await service.execute(rootUser,task.id,{requestId});assert.equal((await service.execute(rootUser,task.id,{requestId})).id,x.id);await assert.rejects(()=>service.execute(rootUser,task.id,{requestId:randomUUID(),scheduledFor:'2020-01-01T00:00:00Z'}));await worker.generateNext();await worker.deliverNext()})
    await check('partial push retries only failed target, no regeneration',async()=>{const g=await prisma.aiAutomationDestination.findFirst();const edit=await service.prepare(rootUser,{taskId:task.id,definition:{...d(),destinationIds:['self',g.id]}});task=await service.confirm(rootUser,edit.id);const r=await service.execute(rootUser,task.id,{requestId:randomUUID()});await worker.generateNext();sendFailure='chat-group';await worker.deliverNext();await worker.deliverNext();let deliveries=await prisma.aiAutomationDelivery.findMany({where:{runId:r.id}});assert.equal(deliveries.filter(d=>d.status==='SENT').length,1);const failed=deliveries.find(d=>d.chatId==='chat-group');await prisma.aiAutomationDelivery.update({where:{id:failed.id},data:{status:'FAILED'}});const before=sends.length;await service.retry(rootUser,failed.id,{});sendFailure='';await worker.deliverNext();assert.equal(sends.length,before+1);assert.equal(sends.at(-1).chat,'chat-group');assert.equal((await prisma.aiAutomationRun.findUnique({where:{id:r.id}})).status,'SENT')})
    await check('uncertain delivery requires explicit human acknowledgment',async()=>{const r=await service.execute(rootUser,task.id,{requestId:randomUUID()});await worker.generateNext();sendFailure='unknown';await worker.deliverNext();const uncertain=await prisma.aiAutomationDelivery.findFirst({where:{runId:r.id,status:'UNKNOWN'}});assert(uncertain);await assert.rejects(()=>service.retry(rootUser,uncertain.id,{}));await service.retry(rootUser,uncertain.id,{acknowledgeUncertain:true});sendFailure='';await worker.deliverNext();await worker.deliverNext()})
    await check('history rechecks current fields and send blocks on revocation',async()=>{const r=await service.execute(rootUser,task.id,{requestId:randomUUID()});await worker.generateNext();await prisma.aiSettings.update({where:{id:'global'},data:{blockedFields:{samples:['inputs.price']},revision:{increment:1}}});await assert.rejects(()=>service.result(rootUser,r.id));const before=sends.length;await worker.deliverNext();assert.equal(sends.length,before);assert.equal((await prisma.aiAutomationTask.findUnique({where:{id:task.id}})).status,'BLOCKED');await prisma.aiSettings.update({where:{id:'global'},data:{blockedFields:{},revision:{increment:1}}})})
    await check('subadmin tasks owned independently and disabling automation stops its tasks',async()=>{const pending=await service.prepare(sub,{definition:d()});const own=await service.confirm(sub,pending.id);await assert.rejects(()=>service.task(sub,task.id));await service.permission(rootUser,'sub',{enabled:false});assert.equal((await prisma.aiAutomationTask.findUnique({where:{id:own.id}})).status,'BLOCKED')})
    await check('global AI off cannot degrade into a fixed-format push',async()=>{task=await service.confirm(rootUser,(await service.prepare(rootUser,{taskId:task.id,definition:d()})).id);const r=await service.execute(rootUser,task.id,{requestId:randomUUID()});await prisma.aiSettings.update({where:{id:'global'},data:{enabled:false}});await worker.generateNext();assert.equal((await prisma.aiAutomationRun.findUnique({where:{id:r.id}})).status,'FAILED');assert.equal(await prisma.aiAutomationDelivery.count({where:{runId:r.id}}),0);await prisma.aiSettings.update({where:{id:'global'},data:{enabled:true}})})
    await check('HTTP guard protects configuration and drafts are composed through AI chat',async()=>{const http=require('supertest')(app.getHttpServer()),jwt=require('jsonwebtoken'),token=jwt.sign({sub:'root',permissionVersion:1},process.env.JWT_SECRET);assert.equal((await http.get('/api/admin/ai/automations')).status,401);assert.equal((await http.post('/api/admin/ai/automations/drafts').set('Authorization','Bearer '+token).send({definition:d()})).status,404)})
    await check('only the latest reviewed layout can create a task and is saved through execution',async()=>{
      const conversation=await prisma.aiConversation.create({data:{actorId:'root',ownerId:'a',ownerIds:['a','b'],modelId:model.id,settingsRevision:1,authorizationHash:'fixture',title:'草稿改版'}})
      const layout={title:'第一版',summaryPosition:'hidden',sections:[{section:1,title:'检测情况',presentation:'table'}]}
      const old=await service.prepare(rootUser,{definition:{...d(),layout}},conversation.id,['a','b'])
      const before=await prisma.aiAutomationTask.count()
      await prisma.aiConversation.update({where:{id:conversation.id},data:{processingUntil:new Date(Date.now()+60000)}})
      await assert.rejects(()=>service.confirm(rootUser,old.id),/AI 正在修改草稿/)
      const previous=await service.startCompositionTurn(rootUser,conversation.id,['a','b'])
      assert.equal(previous.layout.title,'第一版')
      const revised={...layout,title:'最终排版',sections:[{...layout.sections[0],presentation:'list'}]}
      const fresh=await service.prepare(rootUser,{definition:{...previous,layout:revised}},conversation.id,['a','b'])
      await prisma.aiConversation.update({where:{id:conversation.id},data:{processingUntil:null}})
      assert.equal(fresh.preview.sections[0].presentation,'list')
      assert.equal(fresh.preview.summary,undefined)
      assert.equal(await prisma.aiAutomationTask.count(),before)
      await assert.rejects(()=>service.confirm(rootUser,old.id),/草稿已过期/)
      const enabled=await service.confirm(rootUser,fresh.id)
      assert.equal(enabled.definition.layout.title,'最终排版')
      assert.equal((await service.confirm(rootUser,fresh.id)).id,enabled.id)
      const run=await service.execute(rootUser,enabled.id,{requestId:randomUUID()})
      await worker.generateNext()
      const actual=await service.result(rootUser,run.id)
      assert.equal(actual.sections[0].presentation,'list')
      assert.equal(actual.title,'最终排版')
      assert.equal(actual.summary,undefined)
    })
    await check('sample revenue uses authorized recharge rows, excludes balances and prepaid consumption, and names source accounts',async()=>{
      const member=await prisma.sharedPrepaidMember.create({data:{phone:'13900000001',createdById:'a'}})
      await prisma.sharedPrepaidRecharge.create({data:{idempotencyKey:'yesterday-recharge',paidAmount:500,giftAmount:50,totalAmount:550,remainingAmount:550,memberId:member.id,ownerFrontendUserId:'a',actorUserId:'a',rechargeDate:date}})
      const report=await service.preview(rootUser,{...d(),kind:'sample_revenue'})
      assert.deepEqual(report.sourceAccounts,['实验室a','实验室b'])
      assert.deepEqual(report.sections[0].rows.at(-1),['合计',70,'1270.00','600.00','10.00'])
      assert.deepEqual(report.sections[1].rows.find(row=>row[0]==='预存款'),['预存款',1,'0.00','—'])
      assert(report.mobileNotes.some(note=>note.includes('预存款消费只计样品数')))
    })
    console.log(`AUTOMATION VERIFICATION: ${passed} checks passed; isolated SQL, no real sends or business database changes`)
    if(process.env.AI_AUTOMATION_ISOLATED_PREVIEW==='1'){
      await prisma.user.update({where:{id:'root'},data:{username:'隔离测试管理员',passwordHash:await require('bcryptjs').hash('Automation-test-2026',10)}})
      task=await service.confirm(rootUser,(await service.prepare(rootUser,{taskId:task.id,definition:{...d(),name:'隔离测试 · 检测日报'}})).id)
      app.enableCors({origin:/^http:\/\/127\.0\.0\.1:\d+$/});await app.listen(3112,'127.0.0.1')
      const tick=setInterval(()=>void worker.tick().catch(()=>{}),15000)
      console.log('ISOLATED PREVIEW http://127.0.0.1:3112/api; root-test / Automation-test-2026; model disabled by zero quota; sends simulated')
      await new Promise(resolve=>{process.once('SIGINT',resolve);process.once('SIGTERM',resolve)})
      clearInterval(tick)
    }
  }finally{if(app)await app.close();else if(prisma)await prisma.$disconnect();if(socket)await socket.stop();await db.close()}
}
main().catch(e=>{console.error(e);process.exitCode=1})
