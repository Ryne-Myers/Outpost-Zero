// Run with Node 20+: node tests/gameplay.cjs [--hours=1|6|24|168|720]
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const scripts = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)];
assert.equal(scripts.length, 1, 'Expected one inline engine; update loader if refactored');
const source = scripts[0][1];
const hoursArg = process.argv.find(x => x.startsWith('--hours='));
const hours = hoursArg ? Number(hoursArg.split('=')[1]) : 1;
assert(Number.isFinite(hours) && hours > 0 && hours <= 720);
const seconds = Math.floor(hours * 3600);
const policyArg=process.argv.find(x=>x.startsWith('--policy='))?.split('=')[1];
const variant=process.argv.find(x=>x.startsWith('--variant='))?.split('=')[1]||'baseline';
assert(['baseline','skill3','commissionFocus','both'].includes(variant));
function engine(saved) {
  const store = new Map(saved ? [['outpost-zero-v4', JSON.stringify(saved)]] : []);
  const ctx = vm.createContext({console,localStorage:{
    getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,String(v)),removeItem:k=>store.delete(k)
  },confirm:()=>true});
  new vm.Script(source,{filename:'index.html:inline'}).runInContext(ctx);
  const run = code=>vm.runInContext(code,ctx);
  run('render=function(){}; notice=function(){};');
  return {run, state:()=>JSON.parse(run('JSON.stringify(s)'))};
}
function invariants(e) {
  const st=e.state();
  assert(st.r.every(n=>Number.isFinite(n)&&n>=-1e-7),'Invalid material inventory');
  assert(st.xp.every(n=>Number.isFinite(n)&&n>=0),'Invalid experience');
  assert(st.l.every(n=>Number.isInteger(n)&&n>=0),'Invalid facility level');
  assert(st.a.every(n=>Number.isFinite(n)&&n>=0),'Invalid CU allocation');
  assert(st.a.reduce((a,b)=>a+b,0)<=e.run('cap()')+1e-7,'CU exceeds capacity');
}
function test(name,fn){try{fn();console.log('PASS '+name)}catch(err){console.error('FAIL '+name,err);process.exitCode=1}}
test('fresh state, technology graph and recipes',()=>{
  const e=engine();invariants(e);
  assert.equal(e.run('names.length'),18);
  assert.equal(e.run('labels.length'),20);
  assert.equal(e.run('new Set(technologies.map(t=>t[0])).size'),e.run('technologies.length'));
  assert(e.run('technologies.every(t=>t[2].every(k=>technologies.some(x=>x[0]===k)))'));
  assert(e.run('Object.values(recipes).every(r=>r.rate>0 && r.out>=0 && r.out<labels.length && Object.entries(r.input).every(([i,v])=>Number(i)>=0 && Number(i)<labels.length && v>0))'));
});
test('pause, reserve and allocation',()=>{
  const e=engine();
  e.run('s.paused[0]=true;s.paused[2]=true;');const a=e.state();
  e.run('elapsedStep(60)');const b=e.state();
  assert.equal(b.r[0],a.r[0]);assert.equal(b.r[1],a.r[1]);assert.equal(b.r[2],a.r[2]);
  assert.equal(b.xp[0],a.xp[0]);assert.equal(b.xp[2],a.xp[2]);
  e.run('s.paused[2]=false;s.reserves[0]=s.r[0];elapsedStep(60)');
  assert.equal(e.state().r[0],a.r[0]);assert.equal(e.state().r[2],a.r[2]);invariants(e);
});
test('save round trip retains inventory, experience and controls',()=>{
  const e=engine();e.run('elapsedStep(120);s.paused[2]=true;s.reserves[2]=12;s.unlocked.survey=true;');
  const before=e.state(),after=engine(before).state();
  for(const k of ['r','xp','l','paused','reserves','unlocked','master'])assert.deepEqual(after[k],before[k],k);
});
// v0.9.2 logistics regressions. Use synthetic states, never personal saves.
test('surplus conversion respects unlocks, reserves, pause and kit cap',()=>{
  const e=engine();
  e.run("s.logistics92.enabled=true;s.r.fill(storage());surplus92Step(120)");
  assert.equal(e.state().logistics92.kits,0,'locked conversion');
  e.run("s.unlocked.frontier=true;s.unlocked.logistics=true;s.reserves[0]=s.r[0];surplus92Step(120)");
  assert.equal(e.state().logistics92.kits,0,'protected iron');
  e.run("s.reserves[0]=0;s.l[5]=5;s.r.fill(storage());s.paused[7]=true;surplus92Step(120)");
  assert.equal(e.state().logistics92.kits,0,'paused logistics');
  e.run("s.paused[7]=false;");const before=e.state();
  e.run('surplus92Step(120)');const after=e.state();
  assert.equal(after.logistics92.kits,1);
  for(const [i,amount] of [[0,300],[1,200],[2,80],[3,250]])assert(Math.abs(before.r[i]-after.r[i]-amount)<1e-7);
  e.run("s.logistics92.kits=20;s.r.fill(storage());");const capped=e.state();
  e.run('surplus92Step(120)');assert.deepEqual(e.state().r,capped.r);
  invariants(e);
});
test('eligible construction uses one kit and applies advertised discount',()=>{
  const e=engine();
  e.run("s.unlocked.frontier=true;s.l[0]=8;s.l[5]=10;s.r.fill(storage());");
  const normal=e.run('JSON.stringify(cost(0))');e.run('s.logistics92.kits=2');
  const discounted=JSON.parse(e.run('JSON.stringify(cost(0))'));
  assert(discounted.every((v,i)=>v<=JSON.parse(normal)[i]&&v>=Math.floor(JSON.parse(normal)[i]*.85)-1));
  const before=e.state();assert(e.run('start(0)'));const after=e.state();
  assert.equal(after.logistics92.kits,1);for(let i=0;i<3;i++)assert.equal(before.r[i]-after.r[i],discounted[i]);
  assert.equal(e.run('start(0)'),false);assert.equal(e.state().logistics92.kits,1);
});
test('logistics state survives migration and full inventory lowers idle draw',()=>{
  const e=engine();e.run("s.unlocked.frontier=true;s.unlocked.logistics=true;s.logistics92={enabled:true,kits:5,progress:.4,made:7};s.r.fill(storage())");
  const before=e.state(),after=engine(before).state();assert.deepEqual(after.logistics92,before.logistics92);
  assert.equal(e.run('powerUtilization92(storage(),["steel"]).mine'),.35);
  e.run('s.r[0]=0;s.r[1]=0;');assert.equal(e.run('powerUtilization92(storage(),["steel"]).mine'),1);
  const old=JSON.parse(JSON.stringify(before));delete old.logistics92;
  assert.deepEqual(engine(old).state().logistics92,{enabled:false,kits:0,progress:0,made:0});
});

test('advanced construction uses components and respects automatic reserves',()=>{
  const e=engine();e.run("s.unlocked.frontier=true;s.unlocked.rules=true;s.command94.tier=3;s.l[0]=40;s.l[5]=50;s.r.fill(storage());s.r[6]=0;");
  assert.equal(e.run('affordable(0)'),false);
  e.run('s.r[6]=storage();s.r[7]=storage();s.reserves[6]=s.r[6]');
  assert.equal(e.run("ai86Action({kind:'build',target:'0',limit:41})"),false);
  e.run('s.reserves[6]=0');const before=e.state(),cost=JSON.parse(e.run('JSON.stringify(cost(0))'));
  assert(cost[6]>0&&cost[7]>0);assert(e.run('start(0)'));const after=e.state();
  for(const i of [6,7])assert.equal(before.r[i]-after.r[i],cost[i]);
});
test('scientific investment respects opt-in, reserves and pause; retains progress',()=>{
  const e=engine();e.run("s.unlocked.frontier=true;s.command94.investment=1;s.l[5]=20;s.r.fill(storage());research93Step(300,1)");
  assert.equal(e.state().economy93.rank,0);
  e.run("s.economy93.enabled=true;s.reserves[4]=s.r[4];research93Step(300,1)");
  assert.equal(e.state().economy93.rank,0);
  e.run("s.reserves[4]=0;s.paused[4]=true;research93Step(300,1)");
  assert.equal(e.state().economy93.rank,0);
  e.run("s.paused[4]=false;research93Step(150,1)");
  const mid=e.state();assert.equal(mid.economy93.progress,.5);
  assert.deepEqual(engine(mid).state().economy93,mid.economy93);
  const before=e.run("extraBoost('research')");e.run('research93Step(150,1)');
  assert.equal(e.state().economy93.rank,1);assert(Math.abs(e.run("extraBoost('research')")/before-1.02)<1e-8);
});
test('recipe guidance remains opt-in and excludes paused recipes',()=>{
  const e=engine();e.run("s.unlocked.survey=true;s.unlocked.fabrication=true;s.unlocked.computing=true;s.unlocked.rules=true;s.command94.tier=2;s.command94.research='electronics';s.r[4]=500;s.r[2]=50;s.r[5]=0;s.r[6]=0;s.t=15");
  const before=e.run('JSON.stringify(recipeList())');e.run('guide93Step()');assert.equal(e.run('JSON.stringify(recipeList())'),before);
  e.run("s.economy93.guide=true;s.pausedActivities.circuits=true;guide93Step()");
  assert.equal(e.run("recipeList()[0]==='circuits'"),false);
});

test('command commissioning requires tech, skill, facility and reserve-safe materials',()=>{
  const e=engine();assert.equal(e.run('ready94()'),false);
  e.run("s.unlocked.automation=true;s.l[6]=1;s.xp[3]=1e6;s.r.fill(storage());s.reserves[2]=s.r[2]");
  assert.equal(e.run('ready94()'),false);e.run('s.reserves[2]=0');assert(e.run('ready94()'));
  const before=e.state();e.run('commission94()');assert.equal(e.state().r[2],before.r[2]-75);
  assert.equal(e.state().command94.tier,0);e.run('s.paused[3]=true;commission94Step(60)');
  assert.equal(e.state().command94.project.left,60);e.run('s.paused[3]=false;commission94Step(30)');
  assert.equal(engine(e.state()).state().command94.project.left,30);
  e.run('commission94Step(30)');assert.equal(e.state().command94.tier,1);assert(e.run('commissioned94(1)'));
  assert(e.state().discoveries.some(x=>x.includes('Basic Automation commissioned')));
});
test('bounded construction completes only selected facility and preserves reserves',()=>{
  const e=engine();e.run("s.unlocked.automation=true;s.command94.tier=1;s.l[5]=10;s.r.fill(storage());set94Build(0,2);enable94Build(true);s.reserves[0]=s.r[0]");
  e.run('build94Step()');assert.equal(e.state().queue,null);
  e.run('s.reserves[0]=0;build94Step()');assert.equal(e.state().queue.i,0);
  e.run('elapsedStep(120)');assert.equal(e.state().l[0],2);assert.equal(e.state().auto,false);
  assert.deepEqual(e.state().l.slice(1),[1,1,1,1,10,0]);
});
test('research objective waits for permission, stops on readiness and restores recipes',()=>{
  const e=engine();e.run("s.unlocked.computing=true;s.unlocked.rules=true;s.unlocked.fabrication=true;s.unlocked.survey=true;s.command94.tier=2;s.l[5]=20;s.r.fill(storage());set94Research('electronics',true)");
  assert.equal(e.state().command94.purchase,false);e.run('objective94Step()');
  assert.equal(e.state().economy93.guide,false);assert.equal(!!e.state().unlocked.electronics,false);
  e.run("s.command94.tier=3;set94Research('electronics',true);s.reserves[5]=s.r[5];objective94Step()");
  assert.equal(!!e.state().unlocked.electronics,false);e.run('s.reserves[5]=0;objective94Step()');
  assert.equal(e.state().unlocked.electronics,true);assert.equal(e.state().economy93.guide,false);
  assert.equal(!!e.state().unlocked.neural,false);assert.equal(e.run('recipeList()[0]'),'steel');
});
test('migration preserves earned capabilities but disables unbounded orders',()=>{
  const e=engine();e.run("s.unlocked.automation=true;s.unlocked.computing=true;s.unlocked.rules=true;s.auto=true;s.economy93.guide=true;s.economy93.enabled=true;s.economy93.rank=4");
  const old=e.state();delete old.command94;const restored=engine(old).state();
  assert.equal(restored.command94.tier,3);assert.equal(restored.auto,false);assert.equal(restored.economy93.guide,false);assert.equal(restored.economy93.enabled,false);assert.equal(restored.command94.investment,4);
  assert.deepEqual(restored.r,old.r);assert.deepEqual(restored.unlocked,old.unlocked);
});

test('commissioning checklist matches actual eligibility and protected reserves',()=>{
  const e=engine();assert.equal(e.run('tiers94[0].level'),3);
  assert.equal(e.run('commission94Requirements().every(x=>x.ok)'),false);
  e.run("s.unlocked.automation=true;s.l[6]=1;s.xp[3]=1e6;s.r.fill(storage());s.reserves[2]=s.r[2]");
  assert.equal(e.run("commission94Requirements().find(x=>x.material===2).ok"),false);
  assert.equal(e.run('ready94()'),false);
  e.run('s.reserves[2]=0');assert(e.run('commission94Requirements().every(x=>x.ok)'));assert(e.run('ready94()'));
});
test('return briefing reports actual changes and persists until acknowledged',()=>{
  const e=engine();e.run("const beforeBrief=snapshot94();s.l[0]+=2;s.unlocked.survey=true;s.discoveries.push('Test discovery');report94('Test objective complete');return94(beforeBrief,3600)");
  const b=e.state().briefing94;
  assert.equal(b.seconds,3600);assert.equal(b.builds,2);assert.deepEqual(b.tech,['Mineral surveying']);assert.deepEqual(b.discoveries,['Test discovery']);assert.deepEqual(b.events,['Test objective complete']);
  assert.deepEqual(engine(e.state()).state().briefing94,b);
  e.run('const nextBrief=snapshot94();return94(nextBrief,120,true)');
  const next=e.state().briefing94;assert.equal(next.seconds,3720);assert.equal(next.builds,2);assert.equal(next.limited,true);assert.deepEqual(next.events,b.events);
  const state=e.state();e.run('briefing94Signals()');assert.deepEqual(e.state(),state,'reading signals must not change gameplay');
  e.run('dismiss94Briefing()');assert.equal(e.state().briefing94,null);assert.equal(engine(e.state()).state().briefing94,null);
});
test('return briefing records offline commissioning without taking decisions',()=>{
  const e=engine();e.run("s.unlocked.automation=true;s.l[6]=1;s.xp[3]=1e6;s.r.fill(storage());commission94();const beforeOffline=snapshot94();elapsedStep(120);return94(beforeOffline,120);s.encounter=0");
  const state=e.state();assert.equal(state.command94.tier,1);assert(state.briefing94.events.includes('Basic Automation commissioned'));
  assert(state.briefing94.discoveries.some(x=>x.includes('Basic Automation commissioned')));
  assert(e.run("briefing94Signals().some(x=>x.page==='explore')"));
  assert.equal(e.state().encounter,0);assert.equal(e.state().auto,false);
});

// Synthetic mature worlds exercise mechanics not reached by early-game policies.
function matureWorld(e){e.run("s.unlocked.network=true;s.unlocked.legacy=true;s.l[5]=30;s.r.fill(storage());s.worlds.vulcan={travel:0,level:3,stock:6000,power:2,lab:2,cu:0,research:300,auto:false,route:false,cargo:null,ascended:0,build:0,mode:'specialty'}");}
test('planetary autonomy is earned once; pausing retains achievement and ascension eligibility',()=>{
  const e=engine();matureWorld(e);e.run("worldAction('vulcan','auto')");assert(e.state().worldOrders94.vulcan.earned);
  assert.equal(e.state().discoveries.filter(x=>x.includes('Vulcan planetary autonomy achieved')).length,1);
  e.run("worldAction('vulcan','auto');s.worlds.vulcan.level=10;s.worlds.vulcan.research=1500");
  assert.equal(e.state().worlds.vulcan.auto,false);assert(e.run("canAscend('vulcan',s.worlds.vulcan)"));
  e.run("worldAction('vulcan','auto')");assert.equal(e.state().discoveries.filter(x=>x.includes('Vulcan planetary autonomy achieved')).length,1);
  assert(e.state().worlds.vulcan.auto);
});
test('planetary development target applies to Origin-funded and local settlement expansion',()=>{
  const e=engine();matureWorld(e);e.run("worldAction('vulcan','auto');setWorld94('vulcan','target',4);s.worlds.vulcan.stock=localCap(s.worlds.vulcan);s.reserves[2]=s.r[2];networkStep(1,1,Array(18).fill(0))");
  assert.equal(e.state().worlds.vulcan.build,0);
  e.run("s.worlds.vulcan.civ84={pop:20,food:200,materials:2000,housing:1,environment:0,policy:'balanced',localBuild:true};networkStep(1,1,Array(18).fill(0))");
  assert.equal(e.state().worlds.vulcan.build,120);
  e.run("networkStep(120,1,Array(18).fill(0));s.worlds.vulcan.civ84.materials=2000;s.reserves[2]=0;s.worlds.vulcan.stock=localCap(s.worlds.vulcan);networkStep(1,1,Array(18).fill(0))");
  assert.equal(e.state().worlds.vulcan.level,4);assert.equal(e.state().worlds.vulcan.build,0);
  assert(e.state().command94.log.some(x=>x.msg.includes('Vulcan reached development level 4')));
});
test('automatic trade respects fuel authorization, destination demand, incoming cargo and reserves',()=>{
  const e=engine();matureWorld(e);e.run("s.r[2]=0;s.r[10]=1000;worldAction('vulcan','route')");
  assert.equal(e.run("worldDispatch('vulcan',s.worlds.vulcan,true)"),false);
  e.run("setWorld94('vulcan','fuelBudget',50);s.reserves[10]=1000");
  assert.equal(e.run("worldDispatch('vulcan',s.worlds.vulcan,true)"),false);
  e.run("s.reserves[10]=0;s.r[2]=storage()*.75");
  assert.equal(e.run("worldDispatch('vulcan',s.worlds.vulcan,true)"),false);
  e.run("s.r[2]=storage()*.75-300;s.worlds.eden={cargo:{out:2,qty:250}}");
  assert.equal(e.run("worldDispatch('vulcan',s.worlds.vulcan,true)"),false);
  e.run("delete s.worlds.eden");
  assert(e.run("worldDispatch('vulcan',s.worlds.vulcan,true)"));assert(Math.abs(e.state().worlds.vulcan.cargo.qty-300)<1e-7,'Cargo quantity within floating-point tolerance');
  assert.equal(e.state().r[10],955);assert.equal(e.state().worldOrders94.vulcan.fuelSpent,45);
  const saved=e.state();assert.deepEqual(engine(saved).state().worldOrders94,saved.worldOrders94);
  e.run("s.worlds.vulcan.cargo=null;s.r[2]=0");
  assert.equal(e.run("worldDispatch('vulcan',s.worlds.vulcan,true)"),false);
  assert(e.run("briefing94Signals().some(x=>x.page==='planets')"));
  assert(e.run("worldDispatch('vulcan',s.worlds.vulcan,false)"));assert.equal(e.state().worldOrders94.vulcan.fuelSpent,45);
});
test('older planetary saves retain assets but require new shipping authorization',()=>{
  const e=engine();matureWorld(e);e.run("s.worlds.vulcan.auto=true;s.worlds.vulcan.route=true;s.worlds.vulcan.cargo={out:2,qty:200,left:120}");
  const old=e.state();delete old.worldOrders94;const restored=engine(old).state();
  assert(restored.worldOrders94.vulcan.earned);assert.equal(restored.worldOrders94.vulcan.fuelBudget,0);assert.deepEqual(restored.worlds.vulcan.cargo,old.worlds.vulcan.cargo);
});
test('manual route stop survives conditional rules and explicit reauthorization',()=>{
  const e=engine();matureWorld(e);e.run("setWorld94('vulcan','fuelBudget',100);worldAction('vulcan','route');worldAction('vulcan','route')");
  assert.equal(e.run("ai86Action({kind:'route',target:'vulcan'})"),false);
  e.run("worldAction('vulcan','route')");assert(e.state().worlds.vulcan.route);assert.equal(e.state().command94.routeStopped.vulcan,false);
});


 // v0.9.5 presentation model regressions, independent of browser layout.
 test('guided chapters and navigation cover real technologies and pages',()=>{
 const e=engine();
 assert.equal(e.run('chapters95().length'),8);
 assert.equal(e.run('progression95().next.id'),'tech-survey');
 assert(e.run('new Set(progression95().goals.map(g=>g.id)).size===progression95().goals.length'));
 assert(e.run('progression95().goals.every(g=>Object.values(navigation).flat().some(p=>p[0]===g.page))'));
 assert(e.run('progression95().goals.every(g=>!g.tech||technologies.some(t=>t[0]===g.tech))'));
 assert.equal(e.run('Object.keys(navigation).length'),5);
 assert(e.run('Object.keys(navigation).every(g=>visiblePages95(g).length>0)'));
 e.run('s.unlocked.survey=true;');assert.equal(e.run('progression95().next.id'),'tech-grid');
 assert(e.run("techPath95('frontier').every(t=>!has(t[0]))"));
 });
 test('all material guides resolve with finite stock and manufacturing inputs',()=>{
 const e=engine();
 assert(e.run('labels.every((_,i)=>{let x=resource95(i);return x.title&&Number.isFinite(x.stock)&&Number.isFinite(x.free)&&x.inputs.every(y=>y.j>=0&&y.j<labels.length)})'));
 e.run('s.unlocked.fabrication=true;s.reserves[0]=s.r[0];');
 assert(e.run("resource95(2).issues.some(x=>x.includes(labels[0]))"));
 assert.equal(e.run('resource95(7).req'),'electronics');
 });
 test('research and manufacturing readiness match existing engine controls',()=>{
 const e=engine();
 assert(e.run('research95().items.every(x=>(x.status==="ready")===canTech(x.t))'));
 assert.equal(e.run('manufacturing95().active.length'),1);
 e.run('s.unlocked.fabrication=true;');assert(e.run("manufacturing95().available.some(x=>x.id==='parts')"));
 e.run('s.r[0]=0;s.reserves[0]=0;');assert(e.run("manufacturing95().active[0].status.includes('Missing')"));
 assert(e.run('facilities95().every(x=>x.ready===affordable(x.i))'));
 });
 test('presentation models do not change existing gameplay progress',()=>{
 const e=engine();
 const before=e.state();
 e.run("progression95();research95();manufacturing95();facilities95();orders95();home95State();labels.forEach((_,i)=>resource95(i));['explore','fleets','planets','population','environment','equipment','discoveries','specialization','modules','defense','alien','stellarProjects','legacy','disciplines'].forEach(advanced95);");
 const after=e.state();for(const k of ['r','xp','l','a','unlocked','active','command94','worldOrders94','fleet','planet'])assert.deepEqual(after[k],before[k],k);
 });
 test('advanced visibility preserves access and orders report target completion',()=>{
 const e=engine();assert(!e.run("visiblePages95('galaxy').some(x=>x[0]==='stellarProjects')"));
 assert(e.run("visiblePages95('galaxy','stellarProjects').some(x=>x[0]==='stellarProjects')"));
 e.run('showAdvanced95=true');assert(e.run("visiblePages95('galaxy').length===navigation.galaxy.length"));
 e.run('s.command94.build=0;s.command94.level=s.l[0];');assert(e.run("orders95().some(x=>x.status==='Completed')"));
 });
test('guidance measures actual XP and recognizes paused production',()=>{
 const e=engine();const before=e.state();e.run('elapsedStep(10)');
 const after=e.state(),p=JSON.parse(e.run('JSON.stringify(xpStats96(2))'));
 assert(Math.abs(p.rate-(after.xp[2]-before.xp[2])*360)<1e-7);
 e.run('s.paused[2]=true;elapsedStep(60)');assert.equal(e.run('xpStats96(2).rate'),0);
 assert(e.run("xpBlock96(2).includes('paused')"));
 assert.equal(e.run('xpThreshold96(1)'),0);
 assert(e.run('xpThreshold96(15)>xpThreshold96(5)'));
});
test('dependency trees follow real inputs and preserve player state',()=>{
 const e=engine();e.run('industrialState();masteryState();');const before=e.state();
 assert(e.run('chain96(9).children.length>0'));
 assert(e.run('chain96(9).children.every(x=>resource95(9).inputs.some(y=>y.j===x.node.j&&y.amount===x.amount))'));
 e.run('labels.forEach((_,j)=>chain96(j));fn.forEach((_,i)=>facilityGain96(i));');
 assert.deepEqual(e.state(),before);
});
test('commission checklist uses discipline XP and protected reserves',()=>{
 const e=engine();e.run('s.r.fill(storage());s.reserves[5]=s.r[5]');
 const rows=JSON.parse(e.run("JSON.stringify(checklist96(progression95().goals.find(g=>g.id==='industrial'),objective95Details(progression95().goals.find(g=>g.id==='industrial'))))"));
 assert(rows.some(r=>r.name==='Manufacturing discipline'&&!r.ok));
 assert(rows.some(r=>r.name===e.run('labels[5]')&&!r.ok));
});
test('computing previews use the real multiplier and preserve allocations',()=>{
 const e=engine();const a=e.state().a;
 assert.equal(e.run('cuBoostAt96(s.a[2])'),e.run('cuBoost(2)'));
 assert(e.run('cuBoostAt96(30)>cuBoostAt96(20)'));
 e.run('cuPreview96(2)');assert.deepEqual(e.state().a,a);
});
test('offline briefing records actual XP and signed inventory deltas',()=>{
 const e=engine();const before=e.state();e.run('let snapshot96=snapshot94();elapsedStep(30);return94(snapshot96,30)');
 const after=e.state();assert(Math.abs(after.briefing94.xp96[2]-(after.xp[2]-before.xp[2]))<1e-8);
 assert(Math.abs(after.briefing94.resources96[0]-(after.r[0]-before.r[0]))<1e-8);
 assert.deepEqual(engine(after).state().briefing94,after.briefing94);
});
test('new material slots preserve old inventory indices and migrate old saves',()=>{
 const e=engine(),old=e.state();old.r=old.r.slice(0,16);const next=engine(old).state();
 assert.deepEqual(next.r.slice(0,16),old.r);assert.deepEqual(next.r.slice(16),[0,0,0,0]);
});
test('advanced materials use normal production and respect protected reserves',()=>{
 const e=engine();e.run("s.unlocked.mineral98=true;s.unlocked.materials98=true;s.active[0]='silica98';elapsedStep(10)");
 assert(e.state().r[16]>0);e.run("s.active[0]='crystal98';elapsedStep(10)");assert(e.state().r[17]>0);
 e.run("s.r.fill(500);s.r[18]=0;s.r[19]=0;setRecipes(['ceramics','composites']);elapsedStep(10)");
 assert(e.state().r[18]>0);assert(e.state().r[19]>0);
 e.run("s.r[19]=0;s.reserves[17]=s.r[17];s.paused[0]=true;elapsedStep(10)");assert.equal(e.state().r[19],0);invariants(e);
});
test('advanced equipment is optional, bounded and reserve-aware',()=>{
 const e=engine();e.run("s.unlocked.materials98=true;s.unlocked.mineral98=true;s.l[2]=30;s.r.fill(1000);s.reserves[19]=1000");
 assert(!e.run("upgradeReady98('precision')"));e.run("s.reserves[19]=0;buyUpgrade98('precision')");
 assert.equal(e.run("upgradeRank98('precision')"),1);assert.equal(e.state().r[19],950);
 assert(Math.abs(e.run("industrialOutput('steel')")-1.06)<1e-9);
 assert.equal(engine(e.state()).run("upgradeRank98('precision')"),1);
});
test('frontier catalogue preserves core world and mission IDs; gated launch and travel',()=>{
 const e=engine();assert.equal(e.run('Object.keys(worldDefs).length'),11);assert.equal(e.run('ancientMission'),3);assert.equal(e.run('fleetMissions.length'),11);
 e.run("s.unlocked.network=true;s.planet.cryos={level:1,ore:0,energy:0};s.planet.auto=true;s.surveyKnowledge=1000;s.l[5]=30;s.r.fill(storage())");
 assert(!e.run("worldReady('aurelia')"));e.run("s.unlocked.frontier99=true;launchWorld('aurelia')");
 assert.equal(e.state().worlds.aurelia.travel,2100);assert(!e.run("worldReady('aurelia')"));
 e.run("networkStep(2100,1,Array(18).fill(0));networkStep(60,1,Array(18).fill(0))");
 assert(e.state().worlds.aurelia.stock>0);assert.equal(e.run("worldOutput('aurelia',s.worlds.aurelia)"),16);
 assert.deepEqual(engine(e.state()).state().worlds.aurelia,e.state().worlds.aurelia);
});
test('frontier adaptation and infrastructure consume unreserved materials and persist',()=>{
 const e=engine();matureWorld(e);
 e.run("s.unlocked.frontier99=true;s.unlocked.trade99=true;s.worlds.aurelia={...s.worlds.vulcan,level:9};s.reserves[18]=s.r[18]");
 assert(!e.run("canAdapt99('aurelia')"));e.run("s.reserves[18]=0;adaptWorld99('aurelia');adaptWorld99('aurelia');adaptWorld99('aurelia')");
 assert.equal(e.run("hazardMultiplier99('aurelia',s.worlds.aurelia)"),1);
 assert.equal(e.run("adaptationRank99(s.worlds.aurelia)"),3);
 e.run("installInfra99('aurelia','port');installInfra99('aurelia','depot');installInfra99('aurelia','relay')");
 assert.equal(e.run("cargoCapacity99(s.worlds.aurelia)"),1750);
 assert.equal(e.run("cargoTime99('aurelia',s.worlds.aurelia)"),227);
 assert.equal(e.run("cargoFuel99('aurelia',s.worlds.aurelia)"),49);
 assert.deepEqual(engine(e.state()).state().worlds.aurelia.infra99,{port:1,depot:1,relay:1});invariants(e);
});
test('frontier freight respects fuel budget and Origin storage and preserves in-transit cargo',()=>{
 const e=engine();matureWorld(e);
 e.run("s.unlocked.frontier99=true;s.unlocked.trade99=true;s.worlds.aurelia={...s.worlds.vulcan,stock:1000,infra99:{port:1}};s.r[16]=0;s.r[10]=1000;worldAction('aurelia','route');setWorld94('aurelia','fuelBudget',54);s.reserves[10]=1000");
 assert(!e.run("worldDispatch('aurelia',s.worlds.aurelia,true)"));
 e.run("s.reserves[10]=0");assert(e.run("worldDispatch('aurelia',s.worlds.aurelia,true)"));
 assert.equal(e.state().worldOrders94.aurelia.fuelSpent,49);assert.equal(e.state().r[10],951);
 e.run("s.r[16]=storage();networkStep(280,1,Array(18).fill(0))");assert(e.state().worlds.aurelia.cargo);
 e.run("s.r[16]=0;networkStep(1,1,Array(18).fill(0))");assert.equal(e.state().worlds.aurelia.cargo,null);
 assert(!e.run("worldDispatch('aurelia',s.worlds.aurelia,true)"));invariants(e);
});
test('frontier mission rewards are collected once, not lost to full storage',()=>{
 const e=engine();e.run("s.unlocked.frontier99=true;s.surveyKnowledge=450;s.fleet=[{module:'standard',mission:null,ready:null}];s.r[10]=1000;sendFleet(0,firstMission99)");
 assert(e.state().fleet[0].mission);e.run("fleetStep(900,1,Array(18).fill(0));s.r[16]=storage();collectFleet(0)");
 assert.equal(e.state().fleet[0].ready,4);e.run("s.r[16]=0;collectFleet(0);collectFleet(0)");
 assert.equal(e.state().r[16],80);assert.equal(e.state().surveyKnowledge,462);assert.equal(e.state().fleet[0].ready,null);
 assert.equal(e.state().discoveries.filter(x=>x.startsWith('Aurelia:')).length,1);
});
test('optional frontier worlds do not gate existing stellar ascension',()=>{
 const e=engine();matureWorld(e);e.run("s.unlocked.stellarLegacy=true;for(let p of Object.values(s.stellar.projects))p.stage=3;for(let id of coreWorlds99)s.worlds[id]={...s.worlds.vulcan,ascended:1}");
 assert(e.run('stellarEligible()'));
});
// v0.10.0: deterministic loot rolls and synthetic late-game states.
test('frontier relics: guaranteed discovery, duplicate preservation, blocked collection and save round trip',()=>{
 const e=engine();e.run("s.unlocked.frontier99=true;s.unlocked.deepFrontier99=true");
 for(let i=0;i<9;i++)assert.equal(e.run("lootCollect100(firstMission99+4,.999)"),null);
 assert.equal(e.run("lootAttempts100('moonPrism')"),9);
 const restored=engine(e.state());assert.equal(restored.run("lootAttempts100('moonPrism')"),9);
 assert.equal(restored.run("lootCollect100(firstMission99+4,.999).id"),'moonPrism');
 assert.equal(restored.state().artifacts.moonPrism,1);
 restored.run("s.artifacts.moonPrism=5;lootCollect100(firstMission99+4,0)");
 assert.equal(restored.state().artifacts.moonPrism,5);assert.equal(restored.run("duplicateCount100('moonPrism')"),1);
 assert.equal(restored.state().discoveries.filter(x=>x.startsWith('Artifact recovered: Lunar')).length,1);
 restored.run("s.fleet=[{module:'standard',mission:null,ready:firstMission99}];s.r[16]=storage();Math.random=()=>0;collectFleet(0)");
 assert(!restored.state().artifacts.duneLens);assert.equal(restored.run("lootAttempts100('duneLens')"),0);
 restored.run("s.r[16]=0;collectFleet(0);collectFleet(0)");
 assert.equal(restored.state().artifacts.duneLens,1);assert.equal(restored.run("duplicateCount100('duneLens')"),0);
});
test('duplicate refinement is capped, reserve-aware and does not consume the original artifact',()=>{
 const e=engine();e.run("s.unlocked.relicRefine100=true;s.artifacts.stellarAnvil=5;s.l[5]=30;s.r.fill(storage());lootState100().duplicates.stellarAnvil=10;s.reserves[19]=s.r[19]");
 assert(!e.run("canRefine100('stellarAnvil')"));
 e.run("s.reserves[19]=0");const before=e.state();
 e.run("for(let i=0;i<5;i++)refineRelic100('stellarAnvil')");
 const after=e.state();assert.equal(after.artifacts.stellarAnvil,5);assert.equal(after.loot100.refined.stellarAnvil,3);assert.equal(after.loot100.duplicates.stellarAnvil,4);
 assert.equal(before.r[11]-after.r[11],60);assert.equal(before.r[19]-after.r[19],30);
 assert.equal(e.run("refinementBonus100('industry')"),0);e.run("s.equipped=['stellarAnvil']");
 assert(Math.abs(e.run("refinementBonus100('industry')")-.09)<1e-9);
 assert.deepEqual(engine(after).state().loot100,after.loot100);invariants(e);
});
test('collections and equipment synergies are bounded and removable augmentation is reusable',()=>{
 const e=engine();e.run("s.unlocked.augment=true;s.unlocked.ancient83=true;s.unlocked.relicBuild100=true;s.l[5]=30;s.r.fill(storage());s.artifacts={matrix:1,magneticCore:2,stellarAnvil:5,prism:1,cipher:1,weave:1,lens:1};s.equipped=[]");
 assert(Math.abs(e.run("collectionBonus100('industry')")-.08)<1e-9);
 assert(Math.abs(e.run("collectionBonus100('research')")-.03)<1e-9);
 assert.equal(e.run("buildBonus100('industry')"),0);
 const before=e.state();e.run("applyBuild100('industry')");assert.deepEqual(e.state().equipped,['stellarAnvil','magneticCore']);assert.deepEqual(e.state().r,before.r);
 assert.equal(e.run("buildBonus100('industry')"),.06);assert.equal(e.run("buildBonus100('mining')"),0);
 e.run("ancientCraftMod('synthesis');ancientFitRelic('lens','synthesis')");assert(!e.state().planet.aug.lens);
 e.run("ancientFitRelic('stellarAnvil','synthesis')");assert.equal(e.state().planet.aug.stellarAnvil,'synthesis');assert.equal(e.state().ancient83.ownedMods.synthesis,0);
 e.run("ancientFitRelic('stellarAnvil','none')");assert.equal(e.state().ancient83.ownedMods.synthesis,1);
 e.run("s.equipped=['stellarAnvil','lens']");assert.equal(e.run("buildBonus100('industry')"),.02);assert.equal(e.run("buildBonus100('mining')"),.02);
 invariants(e);
});
test('ship configurations charge once, respect reserves, lock in flight and match mission previews',()=>{
 const e=engine();e.run("s.unlocked.shipConfig100=true;s.unlocked.frontier99=true;s.surveyKnowledge=1000;s.l[5]=30;s.r.fill(storage());s.fleet=[{module:'standard',mission:null,ready:null}];s.reserves[17]=s.r[17]");
 assert(!e.run("canShipConfig100(0,'salvage')"));e.run("s.reserves[17]=0;fitConfig100(0,'salvage')");
 assert.equal(e.state().fleet[0].config100,'salvage');assert.equal(e.run("fleetFuel(s.fleet[0],firstMission99)"),132);
 assert.equal(e.run("missionDuration100(s.fleet[0],firstMission99)"),1035);
 assert(Math.abs(e.run("relicChance100('duneLens',s.fleet[0])")-.42)<1e-9);
 const before=e.state();e.run("fitConfig100(0,'standard');fitConfig100(0,'salvage')");assert.deepEqual(e.state().r,before.r);
 e.run("sendFleet(0,firstMission99);fitConfig100(0,'standard')");assert.equal(e.state().fleet[0].config100,'salvage');assert.equal(e.state().fleet[0].mission.left,1035);
 assert.deepEqual(engine(e.state()).state().fleet,e.state().fleet);
 e.run("fleetStep(1035,1,Array(18).fill(0));fitConfig100(0,'standard')");assert.equal(e.state().fleet[0].config100,'salvage');
 e.run("s.r[16]=0;Math.random=()=>.4;collectFleet(0)");assert.equal(e.state().artifacts.duneLens,1);
 e.run("fitConfig100(0,'standard')");assert.equal(e.state().fleet[0].config100,'standard');invariants(e);
});
test('archive rewards are one-time, retroactive, storage-safe and saved',()=>{
 const e=engine();e.run("s.unlocked.frontier99=true;s.discoveries=missionRewards99.slice(0,3).map(m=>m.story);s.r[9]=storage()");
 assert.equal(e.run("discoveryProgress100('first').done"),3);assert(!e.run("canClaimDiscovery100('first')"));
 e.run("s.r[9]=0");const before=e.state();e.run("claimDiscovery100('first');claimDiscovery100('first')");
 const after=e.state();assert.equal(after.r[9],35);assert.equal(after.r[11]-before.r[11],15);
 assert.equal(after.loot100.claimed.first,true);assert(!engine(after).run("canClaimDiscovery100('first')"));
 assert(!e.run("canClaimDiscovery100('complete')"));invariants(e);
});

function autonomyFixture110(){const e=engine();e.run("for(const t of technologies)s.unlocked[t[0]]=true;s.command94.tier=3;s.l[5]=20;s.l[6]=5;s.r.fill(0);s.r[0]=1000;s.r[1]=1000;s.r[3]=1000;s.paused[0]=true;setRecipes(['fuel']);");return e}
test('autonomy requires commissioning and explicit feasible authorization',()=>{
 const e=engine();e.run('start110(2,100)');assert(!e.state().autonomy110.on);
 const a=autonomyFixture110();a.run('start110(2,storage()+1)');assert(!a.state().autonomy110.on);
 a.run('s.reserves[2]=10;start110(2,40)');assert(a.state().autonomy110.on);assert.equal(a.state().autonomy110.target,40);invariants(a);
});
test('autonomy completes offline, restores recipes and records result once',()=>{
 const e=autonomyFixture110();e.run('s.reserves[2]=10;start110(2,40);let before110=snapshot94();elapsedStep(300);return94(before110,300)');
 const a=e.state();assert(!a.autonomy110.on);assert.equal(a.active[2],'fuel');assert(a.r[2]>=50-1e-7);assert.equal(a.reserves[2],10);assert.equal(a.autonomyRanks110.completed,1);assert.equal(a.autonomyResults110.completed,1);assert.equal(a.briefing94.autonomy.completed,1);
 e.run('elapsedStep(10)');assert.equal(e.state().autonomyResults110.completed,1);invariants(e);
});
test('autonomy hold respects permanent reserves and releases on cancel',()=>{
 const e=autonomyFixture110();e.run('s.r[2]=50;s.reserves[2]=10;start110(2,100);stockHolds110=stockProtection110()');
 assert.equal(e.run('available(2)'),0);assert.equal(e.run('available110Base(2)'),40);
 e.run('stockHolds110=null;cancel110()');assert.equal(e.run('available(2)'),40);assert.equal(e.state().active[2],'fuel');invariants(e);
});
test('autonomy survives save migration and manual recipe override',()=>{
 const e=autonomyFixture110();e.run('start110(2,100);elapsedStep(3)');
 const b=engine(e.state());assert(b.state().autonomy110.on);assert.equal(b.state().autonomy110.target,100);
 b.run("change(2,'circuits')");assert(!b.state().autonomy110.on);assert.equal(b.state().active[2],'circuits');invariants(b);
});
test('strategic facility preparation does not start construction',()=>{
 const e=autonomyFixture110();e.run('ranks110().rank=1;s.r.fill(storage());startFacility110(0);step(1)');
 assert(e.state().autonomy110.ready);assert(!e.state().autonomy110.on);assert.equal(e.state().queue,null);assert.equal(e.state().l[0],1);invariants(e);
});
test('autonomy certification requires earned orders and pays above reserves',()=>{
 const e=autonomyFixture110();e.run('s.r.fill(storage());s.xp[2]=1e8;upgradeAutonomy110()');assert.equal(e.state().autonomyRanks110.rank,0);
 e.run('ranks110().completed=3;s.reserves[5]=s.r[5];upgradeAutonomy110()');assert.equal(e.state().autonomyRanks110.rank,0);
 e.run('s.reserves[5]=0;upgradeAutonomy110()');assert.equal(e.state().autonomyRanks110.rank,1);invariants(e);
});


function civilizationFixture120(){let e=engine();e.run("for(const t of technologies)s.unlocked[t[0]]=true;s.l[5]=30;s.planet.habitats=10;s.planet.pop=25;s.planet.atmosphere=50;s.planet.temp=50;s.planet.radiation=50;s.planet.biosphere=50;s.planet.education=0;s.r.fill(storage());");return e}
test('civilization identity is safe, persisted and charter adoption is earned',()=>{
 const e=engine();assert.equal(e.state().identity120.name,'Origin');assert(!e.run("adoptCharter120('industry')"));
 e.run("renameColony120('  New Dawn  ')");assert.equal(e.state().identity120.name,'New Dawn');assert.equal(engine(e.state()).state().identity120.name,'New Dawn');
 const f=civilizationFixture120();assert(f.run("adoptCharter120('industry')"));assert(!f.run("adoptCharter120('science')"));assert.equal(f.state().council120.pending,'founding');assert.equal(f.run("charterBonus120('industry')"),.04);
 f.run('s.planet.pop=100;s.planet.education=20');assert.equal(f.run('charterRank120()'),2);f.run('s.planet.pop=500;s.planet.education=50;s.planet.biosphere=100');assert.equal(f.run('charterRank120()'),3);assert.equal(f.run("charterBonus120('science')"),0);
});
test('settlement readiness respects reserves, has bounded bonuses and no new upkeep',()=>{
 const e=civilizationFixture120();e.run('s.planet.pop=50;s.planet.education=100;s.planet.atmosphere=100;s.planet.temp=100;s.planet.radiation=0;s.planet.biosphere=100');
 assert(Math.abs(e.run('settlementGrowth120()')-1.2)<1e-9);e.run('s.reserves[14]=s.r[14]');assert.equal(e.run('settlement120().coverage'),0);assert(Math.abs(e.run('settlementGrowth120()')-1.1)<1e-9);
 e.run('s.paused[8]=s.paused[9]=s.paused[10]=true;s.planet.auto=false');let b=e.state();e.run('elapsedStep(30)');assert.equal(e.state().planet.pop,b.planet.pop);assert.equal(e.state().r[14],b.r[14]);invariants(e);
});
test('civic construction pays once above reserves, progresses offline and persists',()=>{
 const e=civilizationFixture120();e.run("adoptCharter120('industry');s.reserves[2]=s.r[2]");assert(!e.run("startCivic120('academy')"));e.run('s.reserves[2]=0');let b=e.state();assert(e.run("startCivic120('academy')"));assert.equal(e.state().r[2],b.r[2]-500);assert(!e.run("startCivic120('academy')"));assert(!e.run("startCivic120('university')"));
 e.run('elapsedStep(300)');let f=engine(e.state());assert.equal(f.state().civic120.queue.id,'academy');f.run('elapsedStep(300)');assert.equal(f.state().civic120.queue,null);assert.equal(f.run("civicBonus120('academy')"),.04);assert(!f.run("startCivic120('academy')"));assert(engine(f.state()).state().civic120.done.academy);invariants(f);
});
test('council decisions wait indefinitely, respect reserves and grant only selected policy',()=>{
 const e=civilizationFixture120();e.run("adoptCharter120('science');s.reserves[4]=s.r[4];elapsedStep(60)");assert.equal(e.state().council120.pending,'founding');assert(!e.run("councilChoose120('founding','skills')"));e.run('s.reserves[4]=0');let b=e.state();assert(e.run("councilChoose120('founding','skills')"));assert.equal(e.state().r[4],b.r[4]-500);assert(!e.run("councilChoose120('founding','supplies')"));assert.equal(e.run("councilBonus120('training')"),.03);assert.equal(e.run("councilBonus120('distribution')"),0);
 e.run('s.planet.pop=100;elapsedStep(1)');assert.equal(e.state().council120.pending,'hundred');assert.equal(engine(e.state()).state().council120.pending,'hundred');invariants(e);
});
test('civilization archive records once, survives saves and backfills old colonies',()=>{
 const e=civilizationFixture120();e.run("adoptCharter120('community');historyStep120();historyStep120()");let a=e.state().history120;assert.equal(new Set(a.map(x=>x.id)).size,a.length);assert(a.some(x=>x.id==='charter'));assert(a.some(x=>x.id==='pop25'));assert.deepEqual(engine(e.state()).state().history120,a);
 let old=e.state();delete old.history120;let f=engine(old);assert.equal(f.state().history120.find(x=>x.id==='pop25').time,null);assert.equal(f.state().history120.find(x=>x.id==='outpost').time,0);
});
test('all 24 civilization paths retain mutually exclusive choices and bounded benefits',()=>{
 for(const ch of ['industry','science','community'])for(const first of ['skills','supplies'])for(const second of ['education','housing'])for(const third of ['innovation','resilience']){
  const e=civilizationFixture120();e.run("s.planet.pop=500;s.planet.education=50;s.planet.biosphere=100");assert(e.run("adoptCharter120('"+ch+"')"));for(const [id,choice] of [['founding',first],['hundred',second],['frontier',third]])assert(e.run("councilChoose120('"+id+"','"+choice+"')"));
  assert.equal(Object.keys(e.state().council120.resolved).length,3);assert.equal(e.state().council120.pending,'');assert(e.run('settlementGrowth120()')<=1.2*1.12*1.04*1.05+1e-9);assert.equal(e.run("charterBonus120('"+ch+"')"),.12);invariants(e);
 }
});


function tradeFixture130(){let e=engine();matureWorld(e);e.run("s.unlocked.trade99=true;s.worlds.vulcan.level=4;for(let id of ['eden','nexus'])s.worlds[id]={...s.worlds.vulcan};s.r.fill(storage());s.reserves={};");return e}
test('economic roles require earned development and protected materials',()=>{
 const e=tradeFixture130();let rate=e.run("worldRate('vulcan',s.worlds.vulcan)");e.run('s.reserves[2]=s.r[2]');assert(!e.run("establishEconomy130('vulcan','export')"));e.run('s.reserves[2]=0');let b=e.state();assert(e.run("establishEconomy130('vulcan','export')"));assert.equal(e.state().r[2],b.r[2]-400);assert(Math.abs(e.run("worldRate('vulcan',s.worlds.vulcan)")/rate-1.12)<1e-9);assert(!e.run("establishEconomy130('vulcan','knowledge')"));assert(e.run("establishEconomy130('nexus','knowledge')"));assert.equal(e.run("economyResearch130(s.worlds.nexus)"),1.15);assert.equal(engine(e.state()).state().worlds.vulcan.economy130.role,'export');invariants(e);
});
test('direct freight conserves stock and fuel, reserves incoming quantity and survives save',()=>{
 const e=tradeFixture130();let b=e.state(),fuel=e.run("supplySources130('vulcan').find(x=>x.id==='eden').fuel");assert(e.run("dispatchSupply130('eden','vulcan')"));assert.equal(e.state().worlds.eden.stock,b.worlds.eden.stock-300);assert.equal(e.state().r[14],b.r[14]);assert.equal(e.state().r[10],b.r[10]-fuel);assert(!e.run("dispatchSupply130('origin','vulcan')"));assert(!e.run("worldDispatch('eden',s.worlds.eden,false)"));
 let f=engine(e.state());assert.equal(f.state().supply130.length,1);f.run('elapsedStep(s.supply130[0].left)');assert.equal(f.state().supply130.length,0);assert.equal(f.state().worlds.vulcan.demand130.delivered,300);assert.equal(f.run("demandEffect130('vulcan',s.worlds.vulcan,'output')"),1.08);assert.equal(f.run('tradePoints130()'),1);invariants(f);
});
test('Origin reserves protect cargo and fuel; partial suppliers cannot overfill demands',()=>{
 const e=tradeFixture130();e.run('s.reserves[10]=s.r[10]');assert(!e.run("dispatchSupply130('origin','eden')"));e.run('s.reserves[10]=0;s.reserves[2]=s.r[2]-100');assert(e.run("dispatchSupply130('origin','eden')"));assert.equal(e.state().supply130[0].qty,100);assert(e.run("dispatchSupply130('vulcan','eden')"));assert.equal(e.state().supply130[1].qty,300);assert(!e.run("dispatchSupply130('vulcan','nexus')"));e.run('supplyStep130(86400)');assert.equal(e.state().worlds.eden.demand130.delivered,400);assert.equal(e.run('tradePoints130()'),1);invariants(e);
});
test('contract unlock, dispatch, persistence and storage-safe one-time claims',()=>{
 const e=tradeFixture130();assert(!e.run("contractAccept130('vulcan')"));e.run("applyDemandDelivery130('vulcan',300)");assert(e.run("contractAccept130('vulcan')"));assert(e.run("dispatchSupply130('origin','vulcan','contract')"));assert.equal(e.state().supply130[0].qty,500);assert(e.run("dispatchSupply130('eden','vulcan','contract')"));let f=engine(e.state());assert.equal(f.state().supply130.length,2);f.run('supplyStep130(86400)');assert.equal(f.state().worlds.vulcan.contract130.delivered,600);assert(!f.run("contractClaim130('vulcan')"));f.run('s.r[6]=0');assert(f.run("contractClaim130('vulcan')"));assert.equal(f.state().r[6],120);assert(!f.run("contractClaim130('vulcan')"));assert.equal(f.run('tradePoints130()'),3);assert.equal(engine(f.state()).run('tradePoints130()'),3);invariants(f);
});
test('trade reputation caps at nine and discounts are explicitly earned',()=>{
 const e=tradeFixture130();let base=e.run("cargoFuel99('vulcan',s.worlds.vulcan)");assert(!e.run('certifyTrade130()'));e.run("for(let id of Object.keys(demandDefs130)){applyDemandDelivery130(id,demandDefs130[id].qty);contractAccept130(id);contractDeliver130(id,contracts130[id].qty);for(let j of Object.keys(contracts130[id].reward))s.r[j]=0;contractClaim130(id)}");assert.equal(e.run('tradePoints130()'),9);assert(e.run('certifyTrade130()'));assert(e.run('certifyTrade130()'));assert(e.run('certifyTrade130()'));assert(!e.run('certifyTrade130()'));assert.equal(e.run('tradeFuel130()'),.85);assert.equal(e.run('tradeTime130()'),.9);assert(e.run("cargoFuel99('vulcan',s.worlds.vulcan)")<base);assert(!e.run("awardTrade130('vulcan','contract')"));assert.equal(engine(e.state()).run('tradeRank130()'),3);invariants(e);
});
test('bounded freight obeys authorization, budget, stopping and reload',()=>{
 const e=tradeFixture130();assert(!e.run("authorizeFreight130('origin','vulcan','demand',1000)"));e.run("awardTrade130('eden','demand');awardTrade130('eden','contract');awardTrade130('nexus','contract');certifyTrade130();certifyTrade130();applyDemandDelivery130('vulcan',300);contractAccept130('vulcan')");let fuel=e.run("supplySources130('vulcan','contract').find(x=>x.id==='origin').fuel");assert(e.run("authorizeFreight130('origin','vulcan','contract',"+fuel+")"));e.run('freightOrderStep130()');assert.equal(e.state().freightOrder130.spent,fuel);assert.equal(e.state().freightOrder130.sent,500);let f=engine(e.state());f.run('supplyStep130(86400);freightOrderStep130()');assert.equal(f.state().freightOrder130.sent,500);assert.equal(f.state().supply130.length,0);f.run('cancelFreight130()');assert(!f.state().freightOrder130.active);assert.equal(f.state().worlds.vulcan.contract130.delivered,500);invariants(f);
});
test('economic dashboard separates local stocks and ascension protects active freight',()=>{
 const e=tradeFixture130();e.run("s.worlds.vulcan.level=10;s.worlds.vulcan.research=1500;s.worlds.vulcan.auto=true");assert(e.run("dispatchSupply130('vulcan','eden')"));assert(!e.run("canAscend('vulcan',s.worlds.vulcan)"));assert.equal(e.run('galacticEconomy130().freight.length'),1);assert.equal(e.run('galacticEconomy130().production.find(x=>x.material===2).stock'),e.state().worlds.vulcan.stock);e.run('supplyStep130(86400)');assert(e.run("canAscend('vulcan',s.worlds.vulcan)"));invariants(e);
});


function diplomacyFixture140(){let e=tradeFixture130();e.run("s.surveyKnowledge=650;s.planet.pop=300;s.planet.habitats=5;s.planet.atmosphere=80;s.planet.temp=80;s.planet.radiation=20;s.planet.biosphere=80;for(let id of ['vulcan','eden','nexus']){awardTrade130(id,'demand');awardTrade130(id,'contract')}certifyTrade130();certifyTrade130();s.r.fill(storage())");return e}
function advanceFaction140(e,id){assert(e.run("discoverFaction140('"+id+"')"));let k=e.run("Object.keys(contactDefs140['"+id+"'].choices)[0]");assert(e.run("resolveContact140('"+id+"','"+k+"')"));assert(e.run("acceptMission140('"+id+"',1)"));assert(e.run("completeMission140('"+id+"',1)"));assert(e.run("signAccord140('"+id+"')"));assert(e.run("acceptMission140('"+id+"',2)"));assert(e.run("completeMission140('"+id+"',2)"))}
test('diplomatic discovery gates and protected first-contact contributions',()=>{
 const e=diplomacyFixture140();e.run('s.surveyKnowledge=0');assert(!e.run("discoverFaction140('meridian')"));e.run('s.surveyKnowledge=650');assert(e.run("discoverFaction140('meridian')"));assert(!e.run("discoverFaction140('meridian')"));assert.equal(e.run("factionTrust140('meridian')"),0);e.run('s.reserves[6]=s.r[6]');assert(!e.run("resolveContact140('meridian','logistics')"));e.run('s.reserves[6]=0');let b=e.state();assert(e.run("resolveContact140('meridian','logistics')"));assert.equal(e.state().r[6],b.r[6]-100);assert.equal(e.state().r[10],b.r[10]-100);assert(!e.run("resolveContact140('meridian','protocol')"));assert.equal(e.run("factionTrust140('meridian')"),15);assert.equal(e.run("factionTrust140('helix')"),0);assert.equal(engine(e.state()).state().factions140.meridian.contactChoice,'logistics');invariants(e)
});
test('missions require acceptance, development and one-time contributions; accords are gated',()=>{
 const e=diplomacyFixture140();e.run("discoverFaction140('meridian');resolveContact140('meridian','logistics')");assert(!e.run("signAccord140('meridian')"));assert(!e.run("completeMission140('meridian',1)"));assert(!e.run("acceptMission140('meridian',2)"));assert(e.run("acceptMission140('meridian',1)"));e.run("delete s.reputation130.earned['demand:vulcan']");assert(!e.run("completeMission140('meridian',1)"));e.run("awardTrade130('vulcan','demand')");assert(e.run("completeMission140('meridian',1)"));assert(!e.run("completeMission140('meridian',1)"));assert.equal(e.run("factionTrust140('meridian')"),35);let fuel=e.run('tradeFuel130()');assert(e.run("signAccord140('meridian')"));assert(Math.abs(e.run('tradeFuel130()')/fuel-.95)<1e-9);assert(!e.run("signAccord140('meridian')"));assert.equal(e.run("factionTrust140('meridian')"),50);invariants(e)
});
test('all factions progress to partner with independent accord benefits',()=>{
 const e=diplomacyFixture140();let growth=e.run('settlementGrowth120()'),research=e.run('economyResearch130(s.worlds.nexus)');for(let id of ['meridian','verdant','helix'])advanceFaction140(e,id);for(let id of ['meridian','verdant','helix'])assert.equal(e.run("factionTrust140('"+id+"')"),75);assert(Math.abs(e.run('settlementGrowth120()')/growth-1.05)<1e-9);assert(Math.abs(e.run('economyResearch130(s.worlds.nexus)')/research-1.05)<1e-9);assert.equal(e.run('diplomacyOverview140().benefits.length'),3);assert.deepEqual(engine(e.state()).state().factions140,e.state().factions140);invariants(e)
});
test('strategic priorities are exclusive and switching preserves accords and trust',()=>{
 const e=diplomacyFixture140();advanceFaction140(e,'meridian');assert(!e.run("adoptPriority140('meridian')"));advanceFaction140(e,'helix');let time=e.run('tradeTime130()'),research=e.run('economyResearch130(s.worlds.nexus)');assert(e.run("adoptPriority140('meridian')"));assert(Math.abs(e.run('tradeTime130()')/time-.95)<1e-9);assert(!e.run("adoptPriority140('meridian')"));assert(e.run("adoptPriority140('helix')"));assert.equal(e.run('tradeTime130()'),time);assert(Math.abs(e.run('economyResearch130(s.worlds.nexus)')/research-1.05)<1e-9);assert.equal(e.run("factionTrust140('meridian')"),75);assert.equal(engine(e.state()).state().diplomaticPriority140,'helix');invariants(e)
});
test('galactic events are optional, one-time and storage-safe across reload',()=>{
 const e=diplomacyFixture140();assert(!e.run("resolveEvent140('meridian','fuel')"));advanceFaction140(e,'meridian');assert(e.run("resolveEvent140('meridian','fuel')"));assert.equal(e.run("factionTrust140('meridian')"),100);assert(!e.run("resolveEvent140('meridian','repair')"));e.run('s.r[9]=storage()');assert(!e.run("claimEvent140('meridian')"));let f=engine(e.state());assert.equal(f.run("factionRank140('meridian')"),'Ally');f.run('s.r[9]=0');assert(f.run("claimEvent140('meridian')"));assert.equal(f.state().r[9],100);assert(!f.run("claimEvent140('meridian')"));assert.equal(engine(f.state()).state().factions140.meridian.event.claimed,true);invariants(f)
});
test('diplomatic progress has no offline decay and malformed saves are sanitized',()=>{
 const e=diplomacyFixture140();advanceFaction140(e,'helix');let before=e.state().factions140;e.run('elapsedStep(3600)');assert.deepEqual(e.state().factions140,before);let bad=e.state();bad.factions140.meridian={discovered:false,contacted:true,accord:true,earned:{mission2:true,crisis:true}};bad.diplomaticPriority140='meridian';let f=engine(bad);assert.equal(f.run("factionTrust140('meridian')"),0);assert.equal(f.state().diplomaticPriority140,'');assert.equal(f.run("factionTrust140('helix')"),75);invariants(f)
});


function securityFixture150(){let e=diplomacyFixture140();e.run("s.unlocked.defense=true;s.defense=100;s.r.fill(storage())");return e}
function buildSecurityFixture150(e){e.run("for(let [k,n] of Object.entries({escort:2,guardian:2,sentinel:2}))for(let i=0;i<n;i++){if(!buildSecurityShip150(k))throw Error('build '+k);securityShipStep150(540)}");}
function planSecurityFixture150(e,id){assert(e.run("locateThreat150('"+id+"')"));e.run("for(let k of Object.keys(securityShips150))for(let i=0;i<2;i++)assignSecurityShip150('"+id+"',k,1)");}
test('security discovery gates and peaceful offline behavior',()=>{
 const e=securityFixture150();e.run('s.defense=29');assert(!e.run("locateThreat150('corridor')"));e.run('s.defense=100;s.surveyKnowledge=199');assert(!e.run("locateThreat150('corridor')"));e.run('s.surveyKnowledge=650');assert(e.run("locateThreat150('corridor')"));assert(!e.run("locateThreat150('corridor')"));let b=e.state().threats150;e.run('elapsedStep(600)');assert.deepEqual(e.state().threats150,b);assert.equal(e.run('securityResolvedCount150()'),0);invariants(e)
});
test('security shipyard reserves, capacity and construction persistence',()=>{
 const e=securityFixture150();e.run('s.reserves[2]=s.r[2]');assert(!e.run("buildSecurityShip150('escort')"));e.run('s.reserves[2]=0');let b=e.state();assert(e.run("buildSecurityShip150('escort')"));assert.equal(e.state().r[2],b.r[2]-300);assert(!e.run("buildSecurityShip150('guardian')"));e.run('elapsedStep(60)');let f=engine(e.state());assert.equal(f.state().securityFleet150.build.left,120);f.run('elapsedStep(120)');assert.equal(f.state().securityFleet150.ships.escort,1);f.run("for(let i=0;i<5;i++){buildSecurityShip150('escort');securityShipStep150(180)}");assert.equal(f.run('securityFleetCount150()'),6);assert(!f.run("buildSecurityShip150('guardian')"));assert(f.run("retireSecurityShip150('escort')"));assert.equal(f.run('securityFleetCount150()'),5);invariants(f)
});
test('regional installations use independent queue and only support their own region',()=>{
 const e=securityFixture150();assert(e.run("buildSecurityShip150('escort')"));assert(e.run("buildSecurityInfra150('vulcan')"));assert(!e.run("buildSecurityInfra150('eden')"));e.run('elapsedStep(240)');assert.equal(e.run("securityRegionalStrength150('vulcan').escort"),12);assert.equal(e.run("securityRegionalStrength150('eden').escort"),0);assert(!e.run("buildSecurityInfra150('vulcan')"));assert.equal(engine(e.state()).state().securityInfra150.vulcan.done,true);invariants(e)
});
test('operations require adequate assignments, protect deployed vessels and resolve offline',()=>{
 const e=securityFixture150();buildSecurityFixture150(e);assert(e.run("locateThreat150('corridor')"));assert(!e.run("launchSecurityOperation150('corridor')"));e.run("assignSecurityShip150('corridor','escort',1);assignSecurityShip150('corridor','escort',1)");assert(e.run("operationAssessment150('corridor').ready"));let b=e.state();assert(e.run("launchSecurityOperation150('corridor')"));assert.equal(e.state().r[10],b.r[10]-150);assert(!e.run("retireSecurityShip150('escort')"));assert(!e.run("assignSecurityShip150('corridor','escort',-1)"));planSecurityFixture150(e,'frontier');assert(!e.run("launchSecurityOperation150('frontier')"));e.run('elapsedStep(100)');let f=engine(e.state());assert.equal(f.run("reservedSecurityShips150('escort')"),2);f.run('elapsedStep(200)');assert.equal(f.run('activeSecurityOperation150()'),'');assert.equal(f.run('securityFleetCount150()'),6);assert(f.state().securityOperations150.corridor.resolved);assert(!f.run("launchSecurityOperation150('corridor')"));invariants(f)
});
test('cooperative assistance is earned, optional and locked at launch',()=>{
 const e=securityFixture150();advanceFaction140(e,'meridian');assert(e.run("locateThreat150('corridor')"));assert.equal(e.run("securityPartnerOffer150('corridor').points"),6);assert(e.run("setSecuritySupport150('corridor')"));assert.equal(e.run("securityPartnerStrength150('corridor').escort"),6);assert(e.run("resolveEvent140('meridian','fuel')"));assert.equal(e.run("securityPartnerStrength150('corridor').escort"),12);e.run("buildSecurityShip150('escort');securityShipStep150(180);buildSecurityShip150('guardian');securityShipStep150(360);assignSecurityShip150('corridor','escort',1);assignSecurityShip150('corridor','guardian',1)");assert(e.run("launchSecurityOperation150('corridor')"));assert(!e.run("setSecuritySupport150('corridor')"));assert.equal(engine(e.state()).state().securityOperations150.corridor.active.partner.points,12);invariants(e)
});
test('all three incidents independently reachable, reward storage and certifications persist',()=>{
 const e=securityFixture150();buildSecurityFixture150(e);assert(!e.run('certifySecurity150()'));let base=e.run('tradeFuel130()');for(let id of ['corridor','frontier','anomaly']){planSecurityFixture150(e,id);assert(e.run("launchSecurityOperation150('"+id+"')"));if(id!=='corridor')assert.equal(e.state().securityOperations150[id].active.left,e.run("operationDefs150['"+id+"'].time*.95"));e.run('securityOperationStep150(900)');e.run("s.r.fill(storage())");assert(!e.run("claimSecurityReward150('"+id+"')"));e.run("for(let j of Object.keys(securityRewards150['"+id+"']))s.r[j]=0");assert(e.run("claimSecurityReward150('"+id+"')"));assert(!e.run("claimSecurityReward150('"+id+"')"));assert(e.run('certifySecurity150()'));e.run('s.r.fill(storage())')}assert.equal(e.run('securityRank150()'),3);assert(Math.abs(e.run('tradeFuel130()')/base-.97)<1e-9);assert(!e.run('certifySecurity150()'));let f=engine(e.state());assert.equal(f.run('securityRank150()'),3);assert.equal(f.run('securityResolvedCount150()'),3);assert.equal(f.run('securityCommand150().available'),6);assert.equal(f.run('securityNext150(securityCommand150()).title'),'Security network established');invariants(f)
});
test('malformed security saves cannot exceed capacity or reserve nonexistent vessels',()=>{
 const e=securityFixture150();let b=e.state();b.securityFleet150={ships:{escort:1,guardian:-2,sentinel:0}};b.threats150.corridor.located=true;b.securityOperations150.corridor={active:{ships:{escort:2,guardian:0,sentinel:0},left:20},claimed:true};b.securityRank150=3;let f=engine(b);assert.equal(f.run('securityFleetCount150()'),1);assert.equal(f.run('activeSecurityOperation150()'),'');assert.equal(f.run('securityRank150()'),0);assert(!f.state().securityOperations150.corridor.claimed);invariants(f)
});


function grandFixture160(){let e=securityFixture150();e.run("s.unlocked.fabrication=true;command94().tier=1;for(let id of coreWorlds99){awardTrade130(id,'demand');awardTrade130(id,'contract')}while(certifyTrade130()){};s.planet.pop=500;s.planet.habitats=10;s.planet.atmosphere=80;s.planet.temp=80;s.planet.radiation=20;s.planet.biosphere=80;for(let id of coreWorlds99){world94(id).earned=true;s.worlds[id].ascended=1}for(let p of Object.values(s.stellar.projects))p.stage=3;s.unlocked.stellarLegacy=true;s.r.fill(storage());grandEraStep160()");return e}
function grandAll160(e){for(let id of ['meridian','verdant','helix']){e.run('s.r.fill(storage())');advanceFaction140(e,id);assert(e.run("resolveEvent140('"+id+"',Object.keys(events140['"+id+"'].choices)[0])"))}e.run('s.r.fill(storage())');buildSecurityFixture150(e);for(let id of ['corridor','frontier','anomaly']){planSecurityFixture150(e,id);assert(e.run("launchSecurityOperation150('"+id+"')"));e.run('securityOperationStep150(900);s.r.fill(storage())');assert(e.run('certifySecurity150()'))}for(let id of ['industry','science','community'])assert(e.run("claimGrand160('"+id+"')"),JSON.stringify(e.run("grandAssessment160('"+id+"')")))}
test('grand objectives have distinct requirements and cannot be claimed twice',()=>{let e=grandFixture160();assert(!e.run("claimGrand160('science')"));assert(!e.run("claimGrand160('community')"));assert(!e.run("selectGrand160('industry')"));assert(e.run("claimGrand160('industry')"));assert(!e.run("claimGrand160('industry')"));assert.equal(e.run('grandEraCurrent160().id'),'galactic');let f=engine(e.state());assert(f.state().grand160.earned.industry);invariants(f)});
test('grand specializations are exclusive and affect real production',()=>{let e=grandFixture160();grandAll160(e);let rate=e.run("worldRate('vulcan',s.worlds.vulcan)"),research=e.run('economyResearch130(s.worlds.nexus)'),growth=e.run('settlementGrowth120()');assert(e.run("selectGrand160('industry')"));assert(Math.abs(e.run("worldRate('vulcan',s.worlds.vulcan)")/rate-1.08)<1e-9);assert(e.run("selectGrand160('science')"));assert.equal(e.run("worldRate('vulcan',s.worlds.vulcan)"),rate);assert(Math.abs(e.run('economyResearch130(s.worlds.nexus)')/research-1.08)<1e-9);assert(e.run("selectGrand160('community')"));assert(Math.abs(e.run('settlementGrowth120()')/growth-1.08)<1e-9);assert(e.run("selectGrand160('')"));assert.equal(e.run('settlementGrowth120()'),growth);invariants(e)});
test('grand construction respects reserves, shared queue and offline completion',()=>{let e=grandFixture160();grandAll160(e);e.run('s.l[5]=100;s.r.fill(storage());s.reserves[2]=s.r[2]');assert(!e.run("startGrandProject160('industry')"));e.run('s.reserves[2]=0');let b=e.state();assert(e.run("startGrandProject160('industry')"));assert.equal(e.state().r[2],b.r[2]-4000);assert(!e.run("startGrandProject160('science')"));e.run('grandProjectStep160(300)');let f=engine(e.state());assert.equal(f.state().grand160.projects.industry.left,300);f.run('elapsedStep(300)');assert.equal(f.state().grand160.projects.industry.stage,1);for(let i=0;i<2;i++){f.run('s.r.fill(storage())');assert(f.run("startGrandProject160('industry')"));f.run('grandProjectStep160(1200)')}assert(f.run("grandMonumentComplete160('industry')"));assert(f.run("selectGrand160('industry')"));assert.equal(f.run("grandMultiplier160('industry')"),1.12);assert(!f.run("startGrandProject160('industry')"));invariants(f)});
test('stellar ascension preserves grand accomplishments and awards only selected heritage',()=>{let e=grandFixture160();grandAll160(e);assert(e.run("selectGrand160('industry')"));assert(e.run("chooseGrandHeritage160('science')"));assert(e.run('stellarEligible()'));let before=e.state();e.run('stellarAscend()');assert.equal(e.state().stellar.cycles,before.stellar.cycles+1);assert.equal(e.state().legacy.points,before.legacy.points+5);assert.equal(e.run("grandHeritageRank160('science')"),1);assert.equal(e.run("grandHeritageRank160('industry')"),0);assert.equal(e.run('grandEraCurrent160().id'),'legacy');assert.equal(e.state().grand160.active,'industry');assert.deepEqual(e.state().grand160.earned,before.grand160.earned);assert.equal(e.state().worlds.vulcan.level,1);assert.equal(e.state().grand160.prestige.selected,'');assert.equal(engine(e.state()).run("grandHeritageRank160('science')"),1);invariants(e)});
test('legacy mastery rewards are finite and chronicle entries are persistent',()=>{let e=grandFixture160();grandAll160(e);e.run('s.l[5]=100;s.r.fill(storage())');for(let id of ['industry','science','community'])for(let i=0;i<3;i++){e.run('s.r.fill(storage())');assert(e.run("startGrandProject160('"+id+"')"));e.run('grandProjectStep160(1200)')}for(let id of ['industry','science','community']){e.run("s.unlocked.stellarLegacy=true;for(let p of Object.values(s.stellar.projects))p.stage=3");assert(e.run("chooseGrandHeritage160('"+id+"')"));e.run('stellarAscend()')}assert.equal(e.run('grandMasteryPoints160()'),12);let b=e.state().legacy.points,time=e.run('tradeTime130()');for(let i=0;i<4;i++)assert(e.run('claimGrandMastery160()'));assert(!e.run('claimGrandMastery160()'));assert.equal(e.state().legacy.points,b+15);assert(Math.abs(e.run('tradeTime130()')/time-.95)<1e-9);let f=engine(e.state());assert.equal(f.run('grandMasteryRank160()'),4);assert.deepEqual(f.state().grand160.chronicle,e.state().grand160.chronicle);invariants(f)});
test('invalid grand save records cannot unlock unearned projects or policies',()=>{let e=grandFixture160(),b=e.state();b.grand160={earned:{unknown:{time:0}},active:'science',projects:{science:{stage:3,left:1}},mastery:4,prestige:{selected:'science',history:[{id:'science',cycle:1}]}};let f=engine(b);assert.equal(f.state().grand160.active,'');assert.equal(f.state().grand160.projects.science.stage,0);assert.equal(f.run('grandMasteryRank160()'),0);assert.equal(f.run("grandHeritageRank160('science')"),0);invariants(f)});


function opportunityFixture170(){let e=grandFixture160();e.run("Object.assign(s.unlocked,{launch:true,sensors:true,habitats:true,fabrication:true,trade99:true});s.seed170=123456;s.l[5]=100;s.r.fill(storage());s.reserves={};s.t=0;s.dynamic170=cleanDynamic170(null,s.t);s.strategic170=cleanStrategic170(null,s.t);s.branch170=cleanBranch170(null);s.challenges170=cleanChallenges170(null);s.mandate170=cleanMandate170(null,s.t);s.mystery170=cleanMystery170(null);s.journal170=[]");return e}
test('optional events wait indefinitely, preserve reserves and retain rewards',()=>{let e=opportunityFixture170();e.run('s.unlocked.launch=false;s.t=21600;dynamicStep170()');assert.equal(e.state().dynamic170.pending,null);e.run('s.unlocked.launch=true;dynamicStep170()');let p=e.state().dynamic170.pending;assert(p);e.run('s.t+=86400;dynamicStep170()');assert.deepEqual(e.state().dynamic170.pending,p);let choice=e.run('Object.keys(dynamicEvents170[dynamicState170().pending.id].choices)[0]');e.run('s.reserves[Object.keys(dynamicEvents170[dynamicState170().pending.id].choices.'+choice+'.cost)[0]]=storage()');assert(!e.run("resolveDynamic170('"+choice+"')"));e.run('s.reserves={}');assert(e.run("resolveDynamic170('"+choice+"')"));assert(!e.run("resolveDynamic170('"+choice+"')"));assert(!e.run('declineDynamic170()'));let f=engine(e.state());assert.equal(f.state().dynamic170.pending.choice,choice);f.run('s.r.fill(storage())');assert(!f.run('claimDynamic170()'));f.run('s.r.fill(0)');assert(f.run('claimDynamic170()'));assert(!f.run('claimDynamic170()'));assert.equal(f.state().dynamic170.resolved,1);assert.equal(f.state().dynamic170.next,f.state().t+21600);invariants(f)});
test('strategic windows activate explicitly and expire during actual offline simulation',()=>{let e=opportunityFixture170();e.run('s.t=10800;strategicStep170(0)');let p=e.state().strategic170;assert.equal(p.phase,'offered');let type=e.run('strategicDefs170[strategicState170().id].type'),factor=e.run('strategicDefs170[strategicState170().id].factor');assert.equal(e.run("strategicFactor170('"+type+"')"),1);let calc=type==='freight'?'tradeTime130()':"extraBoost('"+type+"')",before=e.run(calc);assert(e.run('activateStrategic170()'));assert(Math.abs(e.run(calc)/before-factor)<1e-9);assert(!e.run('activateStrategic170()'));e.run('elapsedStep(120)');let f=engine(e.state());assert.equal(f.state().strategic170.left,3480);f.run('elapsedStep(3480)');assert.equal(f.state().strategic170.phase,'waiting');assert.equal(f.run("strategicFactor170('"+type+"')"),1);invariants(f)});
test('expedition follow-ups preserve base mission collection and prevent a pending backlog',()=>{let e=opportunityFixture170();let before=e.state().expCount;for(let i=0;i<3;i++)e.run('s.encounter=0;resolveEncounter(false)');assert.equal(e.state().expCount,before+3);assert.equal(e.state().branch170.pending.id,'orbital');assert(e.state().branch170.target>=2&&e.state().branch170.target<=4);e.run('s.encounter=1;resolveEncounter(false)');assert.equal(e.state().branch170.since,0);assert(e.run("chooseBranch170('map')"));assert(!e.run("chooseBranch170('salvage')"));e.run('s.r.fill(storage())');assert(!e.run('claimBranch170()'));let f=engine(e.state());f.run('s.r[4]=0');let survey=f.state().surveyKnowledge;assert(f.run('claimBranch170()'));assert.equal(f.state().r[4],200);assert.equal(f.state().surveyKnowledge,Math.min(1000,survey+4));assert.equal(f.state().branch170.completed,1);assert(!f.run('claimBranch170()'));invariants(f)});
test('civilization challenges track new progress and cannot pay twice',()=>{let e=opportunityFixture170();assert(e.run("acceptChallenge170('builder')"));assert(!e.run("acceptChallenge170('explorer')"));assert.equal(e.state().challenges170.active.progress,0);e.run('s.l[0]+=3;challengeStep170()');assert.equal(e.state().challenges170.active.progress,3);e.run('s.l[0]-=2;challengeStep170()');assert.equal(e.state().challenges170.active.progress,3);let f=engine(e.state());f.run('s.l[0]+=4;challengeStep170();s.r.fill(storage())');assert.equal(f.state().challenges170.active.progress,5);assert(!f.run('claimChallenge170()'));f.run('s.r[2]=0;s.r[6]=0');assert(f.run('claimChallenge170()'));assert(!f.run("acceptChallenge170('builder')"));assert(f.run("acceptChallenge170('explorer')"));assert(f.run('abandonChallenge170()'));assert(f.run("acceptChallenge170('explorer')"));invariants(f)});
test('mandates preserve existing offers and colony seed survives reload and ascension',()=>{let e=opportunityFixture170();e.run('s.t=21600;dynamicStep170();strategicStep170(0)');let p=e.state().dynamic170.pending,w=e.state().strategic170;assert(e.run("setMandate170('scientific')"));assert(!e.run("setMandate170('industrial')"));assert.deepEqual(e.state().dynamic170.pending,p);assert.deepEqual(e.state().strategic170,w);let f=engine(e.state());assert.equal(f.state().seed170,123456);assert.equal(f.state().mandate170.id,'scientific');assert.equal(f.run("JSON.stringify(seededOrder170(Object.keys(dynamicEvents170),'events'))"),e.run("JSON.stringify(seededOrder170(Object.keys(dynamicEvents170),'events'))"));f.run('s.t+=43200');assert(f.run("setMandate170('balanced')"));assert(f.run('stellarEligible()'));f.run('stellarAscend()');assert.equal(f.state().seed170,123456);assert.deepEqual(f.state().dynamic170.pending,p);invariants(f)});
test('mystery archives require clues, progress offline and unlock sequentially',()=>{let e=opportunityFixture170();assert(!e.run("startMystery170('echo')"));assert(!e.run("startMystery170('relay')"));e.run('branchState170().completed=1;dynamicState170().serial=1;dynamicState170().resolved=1');assert(e.run("startMystery170('echo')"));e.run('elapsedStep(120)');let f=engine(e.state());assert.equal(f.state().mystery170.stages.echo.left,180);f.run('elapsedStep(180)');assert.equal(f.state().mystery170.stages.echo.phase,'revealed');assert(!f.run("startMystery170('relay')"));for(let id of ['echo','relay','origin']){if(id!=='echo'){f.run('s.r.fill(storage());s.surveyKnowledge=650');assert(f.run("startMystery170('"+id+"')"),JSON.stringify(f.run("mysteryAssessment170('"+id+"')")));f.run('mysteryStep170(1200)')}f.run('s.r.fill(0)');assert(f.run("claimMystery170('"+id+"')"));assert(!f.run("claimMystery170('"+id+"')"))}assert.equal(Object.values(f.state().mystery170.stages).filter(x=>x.phase==='claimed').length,3);assert.equal(f.state().discoveries.filter(x=>x.startsWith('Mystery revealed:')).length,3);invariants(f)});
test('activity journal is bounded and invalid dynamic records are normalized',()=>{let e=opportunityFixture170();e.run("for(let i=0;i<80;i++)journalRecord170('Opportunity','test '+i)");assert.equal(e.state().journal170.length,60);let b=e.state();b.seed170=-1;b.strategic170={id:'bogus',phase:'active',left:99999};b.branch170={pending:{id:'bogus'},target:99,since:999};b.mystery170={stages:{origin:{phase:'claimed'}}};b.journal170.push({category:'invalid',message:'bad',time:0});let f=engine(b);assert(f.run('validSeed170(s.seed170)'));assert.equal(f.state().strategic170.phase,'waiting');assert.equal(f.state().branch170.pending,null);assert.equal(f.state().branch170.target,3);assert.equal(f.state().mystery170.stages.origin.phase,'locked');assert.equal(f.state().journal170.length,60);invariants(f)});


test('visual resource and discipline glyphs cover every existing identifier',()=>{let e=engine();assert(e.run('labels.every((_,i)=>materialIcon180(i).includes("<svg"))'));assert(e.run('names.every((_,i)=>disciplineIcon180(i).includes("<svg"))'));assert(e.run('technologies.every(t=>technologyIcon180(t[0]).includes("<svg"))'));assert.equal(e.run('new Set(materialGlyphs180.map(x=>x[0])).size'),20);invariants(e)});
test('visual climate and colony summary reflect live state without changing resources',()=>{let e=engine();let low=e.run('environmentState180()');assert.equal(low.stage,'Hostile frontier');assert.equal(e.run('surfaceSummary180().built'),6);e.run('Object.assign(s.planet,{atmosphere:90,temp:90,radiation:10,biosphere:90,pop:200,habitats:3});s.l[0]=15');let before=e.state();let high=e.run('environmentState180()');assert.equal(high.stage,'Mature environment');assert.equal(high.population,200);assert(high.hab>low.hab);assert(e.run('planetGlobe180(environmentState180()).includes("globeClip180")'));assert(e.run('environmentLayer180(environmentState180()).includes("#80a77b")'));assert.equal(e.run('surfaceSummary180().total'),20);assert.deepEqual(e.state().r,before.r);assert.deepEqual(e.state().l,before.l);invariants(e)});
test('facility visual conditions distinguish paused, blocked, storage and construction',()=>{let e=engine();assert.equal(e.run('facilityCondition180(0).key'),'working');e.run('s.paused[0]=true');assert.equal(e.run('facilityCondition180(0).key'),'idle');e.run('s.paused[0]=false;s.r[0]=storage();s.r[1]=storage()');assert.equal(e.run('facilityCondition180(0).key'),'standby');e.run('s.unlocked.automation=true;s.queue={i:6,left:100};s.paused[3]=true');assert.equal(e.run('facilityCondition180(6).key'),'blocked');assert.equal(e.run('facilityCondition180(3).key'),'blocked');assert(e.run('visual90Buildings().includes("data-operation180")'));invariants(e)});
test('star map shows real freight and voyages, and faction identities remain undiscovered until located',()=>{let e=opportunityFixture170();e.run("s.worlds.vulcan.cargo={qty:100,out:2,left:60};s.worlds.eden.travel=120");let routes=e.run('JSON.stringify(starRoutes180())');assert(JSON.parse(routes).some(x=>x.source==='vulcan'&&x.dest==='origin'&&x.routeType==='freight'));assert(JSON.parse(routes).some(x=>x.dest==='eden'&&x.routeType==='voyage'));e.run("s.factions140=cleanFactions140(null)");assert.equal(e.run("factionVisualState180('meridian').discovered"),false);assert(!e.run("factionHeader180('meridian').includes('Meridian Compact')"));assert(!e.run("factionMapMarker180(galaxyState99().find(x=>x.id==='vulcan'))"));assert(e.run("discoverFaction140('meridian')"));assert(e.run("factionHeader180('meridian').includes('Meridian Compact')"));assert(e.run("factionMapMarker180(galaxyState99().find(x=>x.id==='vulcan')).includes('Meridian Compact')"));invariants(e)});
test('discovery archive filters and escapes records without changing achievement ledger',()=>{let e=engine();e.run("s.discoveries=['Civilization milestone: First settler arrived.','Diplomatic agreement signed: Test.','<script>unsafe</script>'];discoveryFilter180='diplomacy'");let before=e.state();let html=e.run('discoveryArchive180()');assert(html.includes('Diplomatic agreement signed'));assert(!html.includes('First settler arrived'));e.run("discoveryFilter180='all'");assert(e.run('discoveryArchive180().includes("&lt;script&gt;")'));assert.equal(e.run('awardSnapshot180().discoveries.size'),3);assert.deepEqual(e.state().discoveries,before.discoveries);invariants(e)});


test('v0.19 flight plan and price curves retain initial gates and improve later affordability',()=>{let e=engine();assert(e.run('earlyPanel190().includes("FLIGHT PLAN")'));assert.equal(e.run('researchPrice190(120)'),120);assert.equal(e.run('researchPrice190(1800)'),1530);assert.equal(e.run('researchPrice190(300000)'),210000);assert.equal(e.run('facilityPriceScale190(0,1)'),1);assert(e.run('facilityPriceScale190(0,60)<1.08**59*(1+.045*52**1.35)'));assert(e.run('worldPriceScale190(30)<1.24**29'));invariants(e)});
test('v0.19 manufacturing XP requires successful work and respects pause',()=>{let e=engine();assert.equal(e.run('disciplineXP190(2)'),.24);assert.equal(e.run('industrialExperience190("electronics",2)'),8);let before=e.state();e.run('elapsedStep(10)');assert(e.state().xp[2]>before.xp[2]);e.run('s.paused[2]=true');let xp=e.state().xp[2];e.run('elapsedStep(10)');assert.equal(e.state().xp[2],xp);invariants(e)});
test('v0.19 construction orders stop at technology cap without spending',()=>{let e=engine();e.run('s.unlocked.automation=true;command94().tier=1;s.l[0]=20;command94().build=0;command94().level=30;s.auto=true');let before=e.state();e.run('build94Step()');assert(!e.state().auto);assert.deepEqual(e.state().r,before.r);assert(e.state().command94.log.some(x=>x.msg.includes('research level cap')));invariants(e)});
test('v0.19 fair opportunity rotation reaches every eligible event and persists',()=>{let e=opportunityFixture170();e.run("s.mandate170.id='industrial'");let seen=new Set(),last='';for(let i=0;i<20;i++){e.run('s.t=dynamicState170().next;dynamicStep170()');let p=e.state().dynamic170.pending;assert(p);assert.notEqual(p.id,last);seen.add(p.id);last=p.id;e.run('declineDynamic170()')}assert.equal(seen.size,e.run('dynamicEligible170().length'));assert.deepEqual(engine(e.state()).state().dynamic170.rotation,e.state().dynamic170.rotation);invariants(e)});
test('v0.19 planetary rewards preserve minimum and reward deeper development',()=>{let e=engine();assert.equal(e.run('legacyReward({level:10})'),3);assert.equal(e.run('legacyReward({level:20})'),6);assert.equal(e.run('legacyReward({level:30})'),9);invariants(e)});
test('v0.19 save recovery falls back to last valid core snapshot',()=>{let e=engine();e.run("s.r[0]=123;save();recoveryCopy190(true);localStorage.setItem(key,'{broken')");assert.equal(e.run('readSave190().r[0]'),123);assert(!e.run('validSave190({r:[-1],l:[1,1,1,1,1,1,0]})'));assert.equal(e.run('parseSave190("invalid")'),null);invariants(e)});


test('v0.20 journey accurately represents existing objectives without changing colony state',()=>{const e=engine();let before=e.state(),p=JSON.parse(e.run('JSON.stringify(journeyModel200())'));assert.equal(p.chapters.length,8);assert.equal(p.total,e.run('progression95().goals.length'));assert.equal(p.done,e.run('progression95().goals.filter(g=>g.done).length'));assert.equal(p.chapters.filter(c=>c.current).length,1);assert(e.run('journeyPanel200().includes("Suggested journey")'));assert.deepEqual(e.state(),before);e.run('s.unlocked.survey=true');assert.equal(e.run('journeyModel200().done'),p.done+1);invariants(e)});
test('v0.20 fleet visuals distinguish flight, discovery and idle; unknown duration remains unknown',()=>{const e=engine();assert.equal(e.run('flightProgress200(45,180)'),.75);assert.equal(e.run('flightProgress200(0,180)'),1);assert.equal(e.run('flightProgress200(90,undefined)'),null);assert.equal(e.run('flightProgress200(190,180)'),null);assert.equal(e.run("fleetVisualState200({mission:{i:0,left:90,totalDuration200:180},ready:null}).progress"),.5);assert.equal(e.run("fleetVisualState200({mission:{i:0,left:90},ready:null}).progress"),null);assert.equal(e.run("fleetVisualState200({mission:null,ready:0}).status"),'ready');assert.equal(e.run("fleetVisualState200({mission:null,ready:null}).status"),'idle');let before=e.state();assert(e.run('expeditionVisual200().includes("Research required")'));assert(e.run('fleetOverview200().includes("FLEET TELEMETRY")'));assert.deepEqual(e.state(),before);invariants(e)});
test('v0.20 newly launched fleet missions store original duration across save reload',()=>{const e=engine();e.run("s.unlocked.aerospace=true;s.fleet=[{module:'standard',mission:null,ready:null}];s.r[10]=1000;sendFleet(0,0)");let m=e.state().fleet[0].mission;assert(m);assert.equal(m.totalDuration200,m.left);e.run('s.fleet[0].mission.left/=2');assert.equal(e.run('fleetVisualState200(s.fleet[0]).progress'),.5);let f=engine(e.state());assert.equal(f.run('fleetVisualState200(s.fleet[0]).progress'),.5);invariants(f)});


test('v0.20 settlement visualization tracks real housing, biosphere and civic progress',()=>{const e=engine();let q=JSON.parse(e.run('JSON.stringify(settlementVisualModel200())'));assert.equal(q.capacity,e.state().planet.habitats*100);e.run('s.planet.habitats=4;s.planet.pop=150;s.planet.biosphere=80;s.planet.atmosphere=60;s.orbital=true;s.planet.auto=true');q=JSON.parse(e.run('JSON.stringify(settlementVisualModel200())'));assert.equal(q.capacity,400);assert.equal(q.occupancy,.375);assert.equal(q.districts,4);assert.equal(q.green,8);assert.equal(q.relay,true);assert.equal(q.autonomy,true);let before=e.state();assert(e.run('settlementVisual200().includes("150 / 400")'));assert(e.run('terraformingVisual200().includes("Habitability")'));assert.deepEqual(e.state(),before);e.run('s.planet.habitats=20');assert.equal(e.run('settlementVisualModel200().districts'),12);invariants(e)});
test('v0.20 remote planet visualization distinguishes uncolonized, traveling and established worlds',()=>{const e=engine();e.run("s.planet.cryos=null;s.planet.ship=900");assert.equal(e.run("remoteVisualModel200(galaxyState99().find(x=>x.id==='cryos')).left"),900);assert(e.run("remoteVisual200(galaxyState99().find(x=>x.id==='cryos')).includes('50 percent complete')"));e.run("s.planet.ship=0;s.planet.cryos={level:3,ore:300,energy:100,export:0}");let q=JSON.parse(e.run("JSON.stringify(remoteVisualModel200(galaxyState99().find(x=>x.id==='cryos')))"));assert.equal(q.capacity,15000);assert.equal(q.stock,300);assert.equal(q.established,true);assert.equal(e.run("remoteVisual200(galaxyState99().find(x=>x.id==='vulcan'))"),'');invariants(e)});


test('v0.20 inventory slots show true stock, available reserves and special fragment storage',()=>{const e=engine();e.run('s.r[0]=500;s.reserves[0]=200;s.r[11]=5000');const rows=JSON.parse(e.run('JSON.stringify(inventoryModel200())'));assert.equal(rows.length,20);assert.equal(rows[0].stock,500);assert.equal(rows[0].free,300);assert.equal(rows[0].reserved,200);assert.equal(rows[11].uncapped,true);assert.equal(rows[11].fill,null);assert.equal(rows[0].group,'raw');let before=e.state();assert(e.run('inventoryVisualPanel200().includes("200.00 protected") || inventoryVisualPanel200().includes("200 protected") || materialDrawerModel210(0).reserved===200'));assert.deepEqual(e.state(),before);invariants(e)});
test('v0.20 equipment cards preserve rarity, level, bonus and equipped state',()=>{const e=engine();e.run("s.artifacts.stellarAnvil=3;s.equipped=['stellarAnvil']");let q=JSON.parse(e.run("JSON.stringify(relicVisualModel200('stellarAnvil'))"));assert.equal(q.owned,true);assert.equal(q.level,3);assert.equal(q.equipped,true);assert.equal(q.rarity,'Legendary');assert.equal(q.power,e.run("relicPower100('stellarAnvil')"));assert.equal(e.run("relicVisualModel200('duneLens').owned"),false);let before=e.state();assert(e.run('equipmentSlots200().includes("Stellar anvil")'));assert(e.run('equipmentSlots200().includes("Locked slot")'));assert(e.run("relicHeader200('stellarAnvil').includes('Level 3')"));assert.deepEqual(e.state(),before);invariants(e)});


test('v0.21 HUD and mission models agree with existing progression',()=>{const e=engine();e.run('masteryState();industrialState()');let before=e.state();assert.equal(e.run('colonyHudModel210().done'),e.run('journeyModel200().done'));assert.equal(e.run('missionModel210().g.id'),e.run('progression95().next.id'));assert(e.run('campaignPanel210().includes("Mission details")'));assert.deepEqual(e.state(),before)});
test('v0.21 facility status distinguishes pauses, upgrades and blocked construction',()=>{const e=engine();e.run('s.paused[0]=true');assert.equal(e.run('facilitySignal210(0).key'),'paused');e.run('s.queue={i:0,left:10,totalWork:20};s.paused[3]=false');assert.equal(e.run('facilitySignal210(0).key'),'building');e.run('s.paused[3]=true');assert.equal(e.run('facilitySignal210(0).key'),'blocked');assert.equal(e.run('facilityDrawerModel210(0).ready'),false);invariants(e)});
test('v0.21 facility drawer reads actual cost and stock, does not purchase',()=>{const e=engine();e.run('masteryState();industrialState()');let before=e.state();assert(e.run('facilityDrawerModel210(2).price.every(x=>x.need===cost(2)[x.j]&&x.stock===s.r[x.j])'));assert(e.run('facilityDrawer210(2).includes("Details &amp; upgrades")'));assert.deepEqual(e.state(),before)});
test('v0.21 production route states follow available recipe inputs',()=>{const e=engine();e.run('s.r[0]=0;s.r[3]=100;s.r[2]=0');assert.equal(e.run('recipeModel210("steel").state'),'blocked');assert(e.run('productionRoutes210().some(x=>x.state==="blocked")'));e.run('s.r[0]=100');assert.equal(e.run('recipeModel210("steel").state'),'working');e.run('s.paused[2]=true');assert.equal(e.run('recipeModel210("steel").state'),'paused');assert(e.run('productionRoutes210().every(x=>x.state==="idle")'));invariants(e)});
test('v0.21 technology cards use actual unlock predicates and prices',()=>{const e=engine();let before=e.state();assert.equal(e.run('technologyModel210("survey").status'),e.run('techVisual200(technologies.find(t=>t[0]==="survey")).status'));assert(e.run('technologyModel210("survey").costs.every(x=>x.need===techCosts(technologies.find(t=>t[0]==="survey"))[x.j])'));assert(e.run('technologyArt210("survey").includes("<svg")'));assert.deepEqual(e.state(),before)});
test('v0.21 inventory drawer preserves stock and reserve semantics',()=>{const e=engine();e.run('s.r[0]=500;s.reserves[0]=200;s.r[11]=5000');e.run('masteryState();industrialState()');let before=e.state();assert.equal(e.run('materialDrawerModel210(0).free'),300);assert.equal(e.run('materialDrawerModel210(0).reserved'),200);assert.equal(e.run('materialDrawerModel210(11).fill'),null);assert(e.run('materialDrawer210(materialDrawerModel210(0)).includes("Protected stock")'));assert.deepEqual(e.state(),before);invariants(e)});
test('v0.21 foundry catalog renders every available and locked recipe without throwing',()=>{const e=engine();e.run('showAdvanced95=true;masteryState();industrialState()');assert(e.run('manufacturing95().locked.length>0'));assert(e.run('manufacturing95().locked.every(x=>manufacturingPanel210().includes("chooseRecipe210(\x27"+x.id+"\x27)"))'));e.run('for(const t of technologies)s.unlocked[t[0]]=true');assert(e.run('manufacturing95().available.length>0'));assert(e.run('manufacturing95().available.every(x=>manufacturingPanel210().includes("chooseRecipe210(\x27"+x.id+"\x27)"))'));invariants(e)});

// v0.22 living-colony regressions: visuals must observe, never drive, game state.
test('v0.22 equipment observes work, pauses and discards stale samples',()=>{
 const e=engine();assert.equal(e.run('equipmentWorking220(0)'),false);
 e.run('elapsedStep(1)');assert(e.run('equipmentWorking220(0)'));assert(e.run('equipmentWorking220(2)'));assert(e.run('equipmentWorking220(4)'));
 e.run('s.paused[0]=true;s.paused[2]=true');assert.equal(e.run('equipmentWorking220(0)'),false);assert.equal(e.run('equipmentWorking220(2)'),false);
 e.run('elapsedStep(20)');assert.equal(e.run('facilityWork220'),null);invariants(e);
});
test('v0.22 visual work sampling does not change simulation results',()=>{
 const a=engine(),b=engine();a.run('s.last=1000;s.seed170=12345');b.run('s.last=1000;s.seed170=12345');a.run('elapsedStep(1)');b.run('facilityElapsed220Base(1)');
 assert.deepEqual(a.state(),b.state());invariants(a);
});
test('v0.22 cargo follows built roads, excludes power and stops when work stops',()=>{
 const e=engine();e.run('elapsedStep(1)');assert(e.run('cargoSample220().length>0'));
 assert(e.run('cargoSample220().every(r=>r.path[0]===r.from&&r.path.at(-1)===r.to&&r.path.every(i=>s.l[i]>0)&&!r.materials.includes(3)&&r.path.slice(1).every((i,k)=>cargoRoads220.some(([a,b])=>a===i&&b===r.path[k]||b===i&&a===r.path[k])))'));
 e.run('s.paused[0]=true;s.paused[2]=true');assert.equal(e.run('cargoSample220().length'),0);
 e.run('s.l[5]=0');assert.equal(e.run('cargoRoadPath220(0,5)'),null);
});
test('v0.22 robotics unlocks and work gate flights',()=>{
 const e=engine();assert.equal(e.run('roboticsVisual220().count'),0);
 e.run('s.unlocked.robotics=true;s.a=[15,20,20,15,20,10,...Array(names.length-6).fill(0)];s.r[8]=100');
 assert.equal(e.run('roboticsVisual220().count'),1);assert.equal(e.run('roboticsVisual220().drones[0].mode'),'docked');
 e.run('elapsedStep(1)');assert.equal(e.run('roboticsVisual220().drones[0].mode'),'deploy');
 e.run('s.paused[5]=true');assert.equal(e.run('roboticsVisual220().drones[0].mode'),'docked');
 e.run('s.unlocked.dronefactory=true');assert.equal(e.run('roboticsVisual220().count'),2);
});
test('v0.22 architecture generations retain actual upgrade thresholds',()=>{
 const e=engine();assert(e.run('[1,5,15,30,60].every((n,k)=>architectureModel220(2,n).tier===k+1)'));
 assert(e.run('Array.from({length:7},(_,i)=>new Set([1,2,3,4,5].map(t=>facilityArt97(i,t))).size===5).every(Boolean)'));
 assert.equal(e.run('architectureModel220(2,60).next'),null);assert.equal(e.run('architectureModel220(2,0).next'),1);
});
test('v0.22 construction stages use recorded work and support older saves',()=>{
 const e=engine();assert(e.run('start(0)'));assert.equal(e.run('constructionVisual220().stage'),0);
 e.run('s.queue.left=s.queue.totalWork*.4');assert.equal(e.run('constructionVisual220().stage'),2);
 e.run('s.paused[3]=true');assert(e.run('!!constructionVisual220().blocked&&!constructionVisual220().moving'));
 e.run('delete s.queue.totalWork');assert.equal(e.run('constructionVisual220().stage'),null);
 e.run('s.queue=null');assert.equal(e.run('constructionVisual220()'),null);invariants(e);
});
test('v0.22 independent climate bands and bounded settlement visuals',()=>{
 const e=engine();let initial=JSON.parse(e.run('JSON.stringify(landscapeModel220())'));
 e.run('s.planet.atmosphere=100');assert(e.run('landscapeModel220().clouds>0'));assert.equal(e.run('landscapeModel220().green'),initial.green);assert.equal(e.run('landscapeModel220().frost'),initial.frost);
 e.run('Object.assign(s.planet,{temp:100,radiation:0,biosphere:100,habitats:20,pop:2000})');assert(e.run('landscapeModel220().wet'));assert.equal(e.run('landscapeModel220().frost'),0);
 assert.equal(e.run('livingSettlement220().count'),8);assert(e.run('livingSettlement220().districts.every(d=>d.form==="urban")'));assert.equal(e.run('livingSettlement220().districts.reduce((a,d)=>a+d.capacity,0)'),2000);
 e.run('s.planet.pop=0');assert.equal(e.run('livingSettlement220().people'),0);assert(e.run('livingSettlement220().districts.every(d=>d.form==="dome")'));
});
test('v0.22 orbital traffic reflects active missions, not completed ones',()=>{
 const e=engine();assert.equal(e.run('orbitalVisual220().total'),0);
 e.run('s.expedition={i:0,left:20};s.planet.ship=100;s.orbitalLeft=30;s.stellar.projects.dyson.stage=2');
 assert.equal(e.run('orbitalVisual220().total'),2);assert(e.run('orbitalVisual220().relayBuilding'));assert.equal(e.run('orbitalVisual220().dyson'),2);
 e.run('s.expedition=null;s.encounter=0;s.planet.ship=0;s.orbitalLeft=0;s.orbital=true');assert.equal(e.run('orbitalVisual220().total'),0);assert(e.run('orbitalVisual220().encounter&&orbitalVisual220().relay'));
});
test('v0.22 adaptive quality is independent of colony state and respects accessibility',()=>{
 const e=engine();assert.equal(e.run('visualQuality220("auto",true,false)'),'balanced');assert.equal(e.run('visualQuality220("auto",false,false)'),'full');assert.equal(e.run('visualQuality220("full",false,true)'),'static');
 const before=e.state();e.run('setVisualQuality220("balanced")');assert.equal(e.run('visualPreference220'),'balanced');assert.deepEqual(e.state(),before);assert(e.run('visualBudget220("balanced").people<visualBudget220("full").people'));
});

const policies={
  casual:{interval:43200,weights:[1,2,3,1,2],order:[5,2,1,0,4,6,3]},
  active:{interval:30,weights:[2,3,4,2,3],order:[2,1,5,0,4,6,3]},
  industrial:{interval:60,weights:[4,3,5,3,1],order:[2,0,1,5,6,3,4]},
  scientific:{interval:60,weights:[1,3,3,1,7],order:[4,6,1,2,5,0,3]},
  explorer:{interval:60,weights:[2,3,5,1,3],order:[2,6,1,5,4,0,3]},
  optimizer:{interval:15,weights:[2,3,5,1,4],order:[2,1,6,5,4,0,3]},
  inexperienced:{interval:300,weights:[8,1,1,1,1],order:[0,0,4,2,5,1,6,3]}
};
function scenario(name,p) {
  const e=engine();
  // Isolate the requirement from the player's ability to notice and pursue it.
  if(variant==='baseline'||variant==='commissionFocus')e.run('tiers94[0].level=5');
  const milestones={};let builds=0, previous=e.state().l.reduce((a,b)=>a+b,0),energyEmptySeconds=0;const fullSeconds=Array(e.run('labels.length')).fill(0);const checkpoints={};let firstTierBlockers={};
  e.run('s.auto=false;');
  const act=`(function(){
    const weights=${JSON.stringify(p.weights)},order=${JSON.stringify(p.order)},mode=${JSON.stringify(name)},focus=${JSON.stringify(['commissionFocus','both'].includes(variant))};
    const w=names.map((_,i)=>skillOpen(i)?(weights[i]||1):0),sum=w.reduce((a,b)=>a+b,0);
    s.a=w.map(v=>Math.floor(cap()*v/sum));s.a[0]+=cap()-s.a.reduce((a,b)=>a+b,0);
    // Keep policy behavior explicit: target reachable research, recursively
    // schedule its inputs, and avoid starving the desired recipe in shared slots.
    for(const t of technologies)if(canTech(t))unlock(technologies.indexOf(t));
    const pending=technologies.filter(t=>!has(t[0])&&t[2].every(has));
    const open=Object.keys(recipes).filter(recipeOpen);
    const target=pending.find(t=>Object.entries(techCosts(t)).every(([j,v])=>v<=storage()||Number(j)===11))||pending[0];
    const needs=new Map();
    function demand(j,amount,depth=0){
      if(depth>8)return;
      const missing=Math.max(0,amount-s.r[j]);if(missing<=0)return;
      const id=open.find(k=>recipes[k].out===Number(j));if(!id)return;
      needs.set(id,(needs.get(id)||0)+missing);
      for(const [k,v] of Object.entries(industrialRecipe(id).input))demand(Number(k),missing*v*industrialEfficiency(id),depth+1);
    }
    if(target)for(const [j,v] of Object.entries(techCosts(target)))demand(Number(j),v);
    const nextTier=tiers94[command94().tier];
    if(focus&&mode!=='inexperienced'&&nextTier&&has(nextTier.tech)&&!command94().project)for(const [j,v] of Object.entries(nextTier.cost))demand(Number(j),v);
    if(has('frontier')&&mode!=='inexperienced'){const candidate=order.find(i=>!s.queue&&s.l[i]>=20&&s.l[i]<100);if(candidate!==undefined){const prices=cost(candidate);for(const j of [6,7])if(prices[j])demand(j,prices[j]);}}
    if(has('frontier')&&mode==='scientific'){command94().investment=10;economy93().enabled=true;}
    // Explicit player check-in commissions only the next earned capability.
    if(mode!=='inexperienced'&&ready94())commission94();
    if(has('launch')&&s.r[11]<30)demand(10,mode==='explorer'?120:30);
    const desired=[...needs.keys()].reverse();
    if(mode==='inexperienced')setRecipes(['steel']);
    else {
      const list=[...new Set([...desired,'steel'])].slice(0,recipeSlots());
      setRecipes(list);
      if(has('industrial82'))for(const id of list)industrialState().weights[id]=desired.includes(id)?5:1;
    }
    if(has('grid'))s.active[1]='efficient';
    if(s.encounter!==null)resolveEncounter(mode==='explorer'||mode==='optimizer');
    if(mode!=='inexperienced'&&has('launch')&&!s.expedition&&s.encounter===null&&(mode==='explorer'||s.r[11]<30))launch(0);
    // Upgrade storage when the next reachable technology cannot fit.
    // Protect power before expanding demand. Less experienced players retain
    // their deliberately inefficient behavior for recovery testing.
    let choices=order.slice();
    if(mode!=='inexperienced'){
      if(target&&Object.entries(techCosts(target)).some(([j,v])=>Number(j)!==11&&v>storage()))choices=[5,...choices.filter(i=>i!==5)];
      if(s.r[3]<Math.max(100,storage()*.03))choices=[1,...choices.filter(i=>i!==1)];
    }
    if(focus&&mode!=='inexperienced'&&nextTier&&has(nextTier.tech)&&!command94().project&&s.l[nextTier.facility]<nextTier.fl)choices=[nextTier.facility,...choices.filter(i=>i!==nextTier.facility)];
    const next=choices.find(i=>affordable(i));if(next!==undefined)start(next);
  })()`;
  // Tick via the exact engine's one-second path; decisions happen only at policy check-ins.
  for(let t=0;t<seconds;){
    e.run(act);
    const n=Math.min(p.interval,seconds-t);
    const chunk=Math.min(n,300);
    for(let passed=0;passed<n;){
      const dt=Math.min(chunk,n-passed);
      const metrics=JSON.parse(e.run(`(()=>{let z=0,full=Array(labels.length).fill(0);for(let i=0;i<${dt};i++){step(1);if(s.r[3]<1e-7)z++;let max=storage();s.r.forEach((v,j)=>{if(v>=max-1e-7)full[j]++})}return JSON.stringify({z,full})})()`));energyEmptySeconds+=metrics.z;metrics.full.forEach((v,i)=>fullSeconds[i]+=v);
      passed+=dt; t+=dt;
      const st=e.state(),count=st.l.reduce((a,b)=>a+b,0);
      if(st.unlocked.automation&&st.command94.tier===0&&!st.command94.project){const blockers=JSON.parse(e.run(`JSON.stringify([...(level(3)<tiers94[0].level?['skill']:[]),...(s.l[6]<tiers94[0].fl?['computingCenter']:[]),...Object.entries(tiers94[0].cost).filter(([j,v])=>available(j)<v).map(([j])=>labels[j])])`));for(const k of blockers)firstTierBlockers[k]=(firstTierBlockers[k]||0)+dt;}
      if(count>previous){builds+=count-previous;previous=count;if(!milestones.firstUpgrade)milestones.firstUpgrade=t}
      for(const id of ['automation','frontier','launch','colonyship','network'])if(st.unlocked[id]&&!milestones[id])milestones[id]=t;
      for(let tier=1;tier<=st.command94.tier;tier++)if(!milestones['commandTier'+tier])milestones['commandTier'+tier]=t;
      invariants(e);
      for(const h of [1,6,24,168,720])if(t>=h*3600&&!checkpoints[h])checkpoints[h]={observedSeconds:t,unlocks:Object.keys(st.unlocked).length,builds,energyEmptySeconds,inventory:st.r.map(n=>Math.round(n*100)/100),fullSeconds:fullSeconds.slice(),storage:e.run('storage()')};
    }
  }
  const st=e.state();
  return {policy:name,variant,hours,unlocks:Object.keys(st.unlocked).length,builds,milestonesObservedSeconds:milestones,
    commandTier:st.command94.tier,firstTierBlockers,energyEmptySeconds,fullSeconds,checkpoints,inventory:st.r.map(n=>Math.round(n*100)/100),levels:st.l,capacity:e.run('cap()'),storage:e.run('storage()')};
}
if(policyArg)assert(Object.hasOwn(policies,policyArg),'Unknown policy');
for(const [name,p] of Object.entries(policies))if(!policyArg||policyArg===name)test('scenario '+name,()=>console.log(JSON.stringify(scenario(name,p))));
