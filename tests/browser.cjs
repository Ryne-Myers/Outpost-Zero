// Real-browser smoke checks for the v0.9.5 interface. Synthetic saves only.
'use strict';
const assert=require('node:assert/strict');
const {chromium,webkit}=require('playwright');
const http=require('node:http');
const fs=require('node:fs');
const html=fs.readFileSync(require('node:path').join(__dirname,'..','index.html'));
const server=http.createServer((req,res)=>{res.setHeader('Content-Type','text/html; charset=utf-8');res.end(html)});
(async()=>{
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const url='http://127.0.0.1:'+server.address().port;
 const types=process.argv.includes('--webkit')?[webkit]:[chromium];
 for(const type of types){
  const browser=await type.launch({headless:true});
  try{
   for(const viewport of [{width:390,height:844},{width:1280,height:800}]){
    const context=await browser.newContext({viewport,hasTouch:viewport.width<500,deviceScaleFactor:1});
    const page=await context.newPage(),errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    page.on('dialog',d=>d.accept());
    await page.goto(url);
    await page.locator('#next95 h3').waitFor({timeout:10000});
    assert.match(await page.locator('#next95 h3').innerText(),/Mineral surveying/i);
    assert.equal(await page.locator('nav button').count(),5);
    // Living colony: inspect a real facility, including keyboard activation.
    assert.equal(await page.locator('#buildings [data-facility97]').count(),6);
    assert.equal(await page.locator('#buildings [data-facility97="2"]').getAttribute('data-tier97'),'1');
    await page.locator('#buildings [data-facility97="2"]').focus();
    await page.keyboard.press('Enter');
    assert.match(await page.locator('#sceneSelection97').innerText(),/Foundry · Level 1/);
    await page.locator('#sceneSelection97 button').filter({hasText:'Inspect upgrades'}).click();
    assert(await page.locator('#facility97-2').isVisible());
    await page.evaluate(()=>tab('colony'));

    // v0.18 surface controls, resource icons and touch layout.
    assert.match(await page.title(),/v0\.19\.0/);
    assert(await page.locator('#telemetry180').isVisible());
    assert(await page.locator('#early190').isVisible());
    assert.match(await page.locator('#early190').innerText(),/FLIGHT PLAN/i);
    assert(await page.locator('#resourceStrip .ozMaterialGlyph180').count()>0);
    await page.locator('#surfaceHeader180').getByRole('button',{name:'Survey',exact:true}).click();
    assert.equal(await page.locator('#surfaceHeader180 button[aria-pressed="true"]').innerText(),'Survey');
    assert(await page.locator('#surfaceOverlay180 g').count()>0);
    await page.locator('#surfaceHeader180').getByRole('button',{name:'Surface',exact:true}).click();
    assert.equal(await page.locator('#surfaceOverlay180 g').count(),0);
    await page.locator('#quick180').getByRole('button',{name:'Materials',exact:true}).click();
    assert.equal(await page.locator('#pageLabel180').innerText(),'Resources');
    await page.locator('#quick180').getByRole('button',{name:'Colony view',exact:true}).click();
    assert(await page.locator('#surfaceHeader180').isVisible());
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),'visual shell horizontal overflow');
    // Follow a real objective, then a material dependency back into production.
    await page.locator('#next95 button').last().click();
    await page.locator('#research').waitFor({state:'visible'});
    assert(await page.locator('#tech95-survey').isVisible());
    await page.locator('#tech95-survey button.materialLink').first().click();
    await page.locator('#material95 h3').waitFor();
    await page.locator('#material95 button').filter({hasText:'Open production source'}).click();
    await page.locator('#skillDetailPage').waitFor({state:'visible'});
    // Repeated renders must not append locked-content notices.
    await page.evaluate(()=>{if(showAdvanced95)toggleAdvanced95();tab('industry')});
    const notice=await page.locator('#visibility95 small').innerText();
    assert.match(notice,/locked recipes hidden/);
    await page.evaluate(()=>{for(let i=0;i<100;i++)refreshVisibility95()});
    assert.equal(await page.locator('#visibility95 small').innerText(),notice);
    await page.evaluate(()=>tab('disciplines'));
    const disciplineNotice=await page.locator('#visibility95 small').innerText();
    await page.evaluate(()=>{for(let i=0;i<100;i++)refreshVisibility95()});
    assert.equal(await page.locator('#visibility95 small').innerText(),disciplineNotice);
    // Contextual lessons are optional and persist across reload.
    await page.evaluate(()=>tab('industry'));
    assert.match(await page.locator('#tips96 h3').innerText(),/Manufacturing earns/);
    await page.locator('#tips96 button').filter({hasText:'Dismiss tip'}).click();
    assert(await page.evaluate(()=>dismissedTips96.manufacturing));
    await page.evaluate(()=>skillView('detail',2));
    assert.match(await page.locator('#xpGuide96').innerText(),/0.24 discipline XP/);
    await page.evaluate(()=>materialSource(9));
    await page.locator('#material95 summary').filter({hasText:'Production dependency tree'}).click();
    assert(await page.locator('#material95 .chain96').count()>1);
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2));
    await page.evaluate(()=>tab('compute'));
    assert.match(await page.locator('#cuPreview96-2').innerText(),/CU multiplier/);
    // Reach every screen through the actual navigation with show-all enabled.
    await page.evaluate(()=>{if(!showAdvanced95)toggleAdvanced95()});
    const pages=await page.evaluate(()=>Object.entries(navigation).flatMap(([g,items])=>items.map(([id])=>({g,id}))));
    for(const {g,id} of pages){
     await page.locator('#nav-'+g).click();
     await page.locator('#subNav button[onclick="tab(\''+id+'\')"]').click();
     assert(await page.locator('#'+id).isVisible(),id+' is not visible');
     assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),id+' horizontal overflow');
    }
    // Exercise actual gameplay actions with a synthetic developed colony.
    await page.evaluate(()=>{for(const t of technologies)s.unlocked[t[0]]=true;s.l[5]=30;s.r.fill(storage());s.command94.tier=3;render(false);tab('industry')});
    assert(await page.locator('#recipe95-steel').isVisible());
    await page.locator('#recipe95-steel button').filter({hasText:'Pause activity'}).click();
    assert(await page.evaluate(()=>s.pausedActivities.steel));
    await page.locator('#recipe95-steel button').filter({hasText:'Resume activity'}).click();
    assert(!(await page.evaluate(()=>s.pausedActivities.steel)));
    // Galactic frontier map uses live state and supports keyboard navigation.
    await page.evaluate(()=>{s.planet.auto=true;s.planet.cryos={level:1,ore:0,energy:500};s.surveyKnowledge=1000;launchWorld('aurelia');tab('planets')});
    assert.equal(await page.locator('#galaxy99 [data-world99]').count(),13);
    // Real HTML controls provide reliable keyboard access across mobile and desktop.
    await page.locator('#galaxy99 [data-world-button99="aurelia"]').press('Enter');
    assert.equal(await page.evaluate(()=>selectedWorld99),'aurelia','Keyboard activation did not update selection state');
    await page.waitForFunction(()=>document.querySelector('#galaxySelection99').textContent.includes('Aurelia'));
    assert.match(await page.locator('#galaxy99 .costbox').innerText(),/Aurelia.*Colony voyage/s);
    // Exercise direct SVG pointer activation separately.
    await page.locator('#galaxy99 [data-world99="origin"] > circle').last().click();
    assert.match(await page.locator('#galaxy99 .costbox').innerText(),/Origin.*Home colony/s);
    await page.locator('#galaxy99 [data-world99="aurelia"] > circle').last().click();
    assert.match(await page.locator('#galaxy99 .costbox').innerText(),/Aurelia.*Colony voyage/s);
    await page.locator('#galaxy99 button').filter({hasText:'Open world details'}).click();
    assert(await page.locator('#world99-aurelia').isVisible());
    await page.evaluate(()=>{s.worlds.aurelia.travel=0;s.worlds.aurelia.level=3;render(false)});
    assert.match(await page.locator('#world99-aurelia').innerText(),/Dust storms/);
    await page.locator('#world99-aurelia button').filter({hasText:'Install adaptation rank 1'}).click();
    assert.equal(await page.evaluate(()=>s.worlds.aurelia.adapt99),1);
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),'galaxy horizontal overflow');
    // Artifact inventory: five real sections, filtering, equip, upgrades and claim.
    await page.evaluate(()=>{s.artifacts={stellarAnvil:3,magneticCore:2,duneLens:1};s.equipped=[];lootState100().duplicates.stellarAnvil=3;s.r[11]=1000;tab('equipment')});
    assert(await page.locator('#artifactNav100').isVisible());
    assert.equal(await page.locator('#artifactNav100 button').count(),5);
    await page.getByLabel('Filter artifacts').selectOption('industry');
    assert(await page.locator('#relic100-stellarAnvil').isVisible());
    assert.equal(await page.locator('#relic100-duneLens').count(),0);
    await page.locator('#relic100-stellarAnvil').getByRole('button',{name:'Equip',exact:true}).click();
    assert(await page.evaluate(()=>s.equipped.includes('stellarAnvil')));
    await page.locator('#relic100-stellarAnvil').getByRole('button',{name:'Refine rank 1',exact:true}).click();
    assert.equal(await page.evaluate(()=>refinementRank100('stellarAnvil')),1);
    await page.locator('#artifactNav100').getByRole('button',{name:'Builds',exact:true}).click();
    await page.locator('#artifactBody100 .costbox').filter({hasText:'Industrial architect'}).getByRole('button',{name:'Equip suggested build'}).click();
    assert.deepEqual(await page.evaluate(()=>s.equipped),['stellarAnvil','magneticCore']);
    for(const section of ['Collections','Workshop','Discovery guide']){
      await page.locator('#artifactNav100').getByRole('button',{name:section,exact:true}).click();
      assert(await page.locator('#artifactBody100 h3').first().isVisible());
      assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),section+' horizontal overflow');
    }
    await page.evaluate(()=>{for(const m of missionRewards99.slice(0,3))if(!s.discoveries.includes(m.story))s.discoveries.push(m.story);s.r[9]=0;renderArtifactInventory100(true)});
    await page.locator('#artifactBody100 .costbox').filter({hasText:'Frontier archivist'}).getByRole('button',{name:'Claim archive reward'}).click();
    assert(await page.evaluate(()=>discoveryState100().claimed.first));
    await page.evaluate(()=>{s.r.fill(storage());s.fleet=[{module:'standard',mission:null,ready:null}];tab('fleets')});
    await page.locator('#ancient83Fleet .costbox').filter({hasText:'Relic hunter'}).getByRole('button',{name:'Build and equip'}).click();
    assert.equal(await page.evaluate(()=>s.fleet[0].config100),'salvage');
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),'fleet horizontal overflow');
    // Advanced synthetic colony: environmental visuals reflect actual saved state.
    await page.evaluate(()=>{s.l[2]=30;s.l[6]=0;s.queue={i:6,left:100};s.paused[3]=true;s.planet.habitats=3;s.planet.pop=150;s.planet.biosphere=80;s.planet.atmosphere=90;s.orbital=true;s.stellar.projects.dyson.stage=2;tab('colony')});
    assert.equal(await page.locator('#buildings [data-facility97="2"]').getAttribute('data-tier97'),'4');
    assert.match(await page.locator('#buildings [data-facility97="6"]').getAttribute('aria-label'),/construction blocked/);
    assert(await page.locator('#terrain97 g').count()>0);
    assert(await page.locator('#settlement97 .colonist97').count()>0);
    assert.equal(await page.locator('#orbit97 > ellipse').count(),2);
    assert.equal(await page.locator('#ship97').getAttribute('display'),'none');
    await page.evaluate(()=>{s.expedition={i:0,left:100};renderScene97()});
    assert.equal(await page.locator('#ship97').getAttribute('display'),'inline');
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),'colony horizontal overflow');
    await page.evaluate(()=>{s.queue=null;s.paused[3]=false;s.expedition=null;tab('automation')});
    // Advanced autonomy controls: authorization, persistence and manual stop.
    await page.evaluate(()=>{s.r[2]=0;s.reserves[2]=10;s.ai86.on=false;economy93().guide=false;s.paused[2]=true;render(false)});
    await page.locator('#stock110Material').selectOption('2');
    await page.locator('#stock110Target').fill('100');
    await page.getByRole('button',{name:'Authorize stock order',exact:true}).click();
    assert(await page.evaluate(()=>s.autonomy110.on));
    assert.match(await page.locator('#stock110Status').innerText(),/Manufacturing is paused/);
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),'autonomy horizontal overflow');
    await page.getByRole('button',{name:'Stop order',exact:true}).click();
    assert(!(await page.evaluate(()=>s.autonomy110.on)));
    await page.evaluate(()=>{s.paused[2]=false;ranks110().rank=1;s.r.fill(storage());render(false)});
    await page.locator('#facility110Select').selectOption('0');
    await page.getByRole('button',{name:'Authorize preparation',exact:true}).click();
    await page.waitForFunction(()=>s.autonomy110.ready);
    assert.equal(await page.evaluate(()=>s.queue),null);
    assert.match(await page.locator('#facility110Ready').innerText(),/preparation finished/);
    await page.locator('#build94facility').selectOption('5');
    await page.locator('#build94level').fill('35');
    await page.locator('#command94 button').filter({hasText:'Set target'}).click();
    assert.equal(await page.evaluate(()=>s.command94.build),5);
    assert.equal(await page.evaluate(()=>s.command94.level),35);
    // Civilization: real navigation, rename, permanent choices, construction and archive.
    await page.evaluate(()=>{s.planet.pop=100;s.planet.habitats=3;s.planet.atmosphere=60;s.planet.temp=60;s.planet.radiation=40;s.planet.biosphere=60;s.planet.education=20;s.r.fill(storage());s.reserves={};tab('colony')});
    await page.locator('#civic120Overview').getByRole('button',{name:'Civilization ↗'}).click();
    assert(await page.locator('#civilization').isVisible());
    await page.locator('#identity120 summary').click();
    await page.getByLabel('Colony name',{exact:true}).fill('New Dawn');
    await page.getByRole('button',{name:'Rename colony',exact:true}).click();
    assert.match(await page.locator('#identity120Title').innerText(),/New Dawn/);
    await page.locator('#identity120Charter .costbox').filter({hasText:'Industrial cooperative'}).getByRole('button',{name:'Adopt charter'}).click();
    assert.equal(await page.evaluate(()=>s.identity120.charter),'industry');
    await page.locator('#council120UI .costbox').filter({hasText:'Train local specialists'}).getByRole('button',{name:'Approve proposal'}).click();
    assert.equal(await page.evaluate(()=>councilBonus120('training')),.03);
    await page.locator('#civic120UI .costbox').filter({hasText:'Industrial academy'}).getByRole('button',{name:'Authorize project'}).click();
    assert.equal(await page.evaluate(()=>s.civic120.queue.id),'academy');
    await page.evaluate(()=>{s.civic120.queue.left=1;step(1);render(false)});
    assert.match(await page.locator('#civic120UI .costbox').filter({hasText:'Industrial academy'}).innerText(),/Completed/);
    await page.locator('#history120UI summary').click();
    assert.match(await page.locator('#history120Body').innerText(),/Industrial academy completed/);
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),'civilization horizontal overflow');
    // Galactic economy: navigate to a demand, authorize a shipment, retain the open panel and claim a contract.
    await page.evaluate(()=>{s.unlocked.trade99=true;s.unlocked.network=true;s.l[5]=30;s.r.fill(storage());s.reserves={};for(let id of ['vulcan','eden','nexus'])s.worlds[id]={travel:0,level:4,stock:6000,power:2,lab:2,cu:0,research:300,auto:false,route:false,cargo:null,ascended:0,build:0,mode:'specialty'};tab('planets');render(false)});
    await page.locator('#trade130Shortcut').getByRole('button',{name:'Open economy dashboard'}).click();
    assert(await page.locator('#galacticEconomy').isVisible());
    await page.locator('#galactic130Body .objective').getByRole('button',{name:'Manage Vulcan'}).click();
    const demand=page.locator('#world99-vulcan details').filter({has:page.locator('summary',{hasText:'Planetary supply demand'})});
    assert(await demand.evaluate(el=>el.open));
    await demand.locator("button[onclick=\"dispatchSupply130('eden','vulcan','demand')\"]").click();
    assert.equal(await page.evaluate(()=>s.supply130.length),1);
    await page.evaluate(()=>{supplyStep130(86400);render(false)});
    assert(await demand.evaluate(el=>el.open));
    assert.match(await demand.locator('summary').innerText(),/Fulfilled/);
    const contract=page.locator('#world99-vulcan details').filter({has:page.locator('summary',{hasText:'Trade contract'})});
    await contract.locator('summary').click();
    await contract.getByRole('button',{name:'Accept contract'}).click();
    await contract.locator("button[onclick=\"dispatchSupply130('eden','vulcan','contract')\"]").click();
    await page.evaluate(()=>{supplyStep130(86400);s.r[6]=0;render(false)});
    await contract.getByRole('button',{name:'Claim reward'}).click();
    assert(await page.evaluate(()=>s.worlds.vulcan.contract130.claimed));
    assert(await page.evaluate(()=>tradePoints130()===3));
    await page.evaluate(()=>{document.activeElement?.blur();tab('galacticEconomy');render(false)});
    assert.match(await page.locator('#galactic130Body').innerText(),/Trade certification available/);
    await page.locator('#galactic130Body .objective').getByRole('button',{name:'Earn certification'}).click();
    assert.equal(await page.evaluate(()=>tradeRank130()),1);
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),'galactic economy horizontal overflow');
    await page.evaluate(()=>{document.activeElement?.blur();tab('planets');render(false)});
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),'freight ledger horizontal overflow');

    // Diplomacy: real navigation, reserve-aware first contact, missions, accord and event claim.
    await page.evaluate(()=>{s.surveyKnowledge=650;s.r.fill(storage());s.reserves[6]=s.r[6];tab('galacticEconomy');render(false)});
    await page.locator('#diplomacy140Economy').getByRole('button',{name:'Open diplomacy',exact:true}).click();
    assert(await page.locator('#diplomacy').isVisible());
    const faction=page.locator('#faction140-meridian');
    await faction.getByRole('button',{name:'Locate faction',exact:true}).click();
    const contact=faction.locator('details').filter({has:page.locator('summary',{hasText:/^First contact/})});
    await contact.locator('summary').click();
    const logistics=contact.locator("button[onclick=\"resolveContact140('meridian','logistics')\"]");
    assert(await logistics.isDisabled());
    await page.evaluate(()=>{s.reserves[6]=0;render(false)});
    assert(await contact.evaluate(el=>el.open));
    await logistics.click();
    assert.equal(await page.evaluate(()=>factionTrust140('meridian')),15);
    const missions=faction.locator('details').filter({has:page.locator('summary',{hasText:/^Faction missions/})});
    await missions.locator('summary').click();
    await missions.locator("button[onclick=\"acceptMission140('meridian',1)\"]").click();
    await missions.locator("button[onclick=\"completeMission140('meridian',1)\"]").click();
    assert.equal(await page.evaluate(()=>factionTrust140('meridian')),35);
    const accord=faction.locator('details').filter({has:page.locator('summary',{hasText:/^Diplomatic agreement/})});
    await accord.locator('summary').click();
    await accord.getByRole('button',{name:'Ratify agreement',exact:true}).click();
    assert.equal(await page.evaluate(()=>factionTrust140('meridian')),50);
    await page.evaluate(()=>{awardTrade130('eden','demand');awardTrade130('eden','contract');s.reputation130.rank=2;render(false)});
    await missions.locator("button[onclick=\"acceptMission140('meridian',2)\"]").click();
    await missions.locator("button[onclick=\"completeMission140('meridian',2)\"]").click();
    const event=faction.locator('details').filter({has:page.locator('summary',{hasText:/^Galactic event/})});
    await event.locator('summary').click();
    await event.locator("button[onclick=\"resolveEvent140('meridian','fuel')\"]").click();
    assert.equal(await page.evaluate(()=>factionTrust140('meridian')),100);
    await page.evaluate(()=>{s.r[9]=0;render(false)});
    await event.getByRole('button',{name:'Claim event reward',exact:true}).click();
    assert(await page.evaluate(()=>s.factions140.meridian.event.claimed));
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),'diplomacy horizontal overflow');
    await page.evaluate(()=>{s.reputation130.rank=1;save()});

    // Galactic security: navigation, shipyard, installations, cooperative deployment and rewards.
    await page.evaluate(()=>{s.unlocked.defense=true;s.defense=100;s.surveyKnowledge=650;s.r.fill(storage());s.reserves={};tab('diplomacy');render(false)});
    await page.locator('#security150DiplomacyLink').getByRole('button',{name:'Open Galactic security',exact:true}).click();
    assert(await page.locator('#security').isVisible());
    const corridor=page.locator('#threat150-corridor');
    await corridor.getByRole('button',{name:'Investigate signal',exact:true}).click();
    await page.locator("#security150Fleet button[onclick=\"buildSecurityShip150('escort')\"]").click();
    await page.evaluate(()=>{securityShipStep150(180);render(false)});
    await page.locator("#security150Fleet button[onclick=\"buildSecurityShip150('guardian')\"]").click();
    await page.evaluate(()=>{securityShipStep150(360);render(false)});
    await page.locator("#security150Infrastructure button[onclick=\"buildSecurityInfra150('vulcan')\"]").click();
    await page.evaluate(()=>{securityInfraStep150(240);render(false)});
    await corridor.getByRole('button',{name:'Assign Escort corvette',exact:true}).click();
    await corridor.getByRole('button',{name:'Assign Guardian frigate',exact:true}).click();
    await corridor.getByRole('button',{name:'Request faction assistance',exact:true}).click();
    assert(await page.evaluate(()=>operationAssessment150('corridor').ready));
    await corridor.getByRole('button',{name:'Authorize operation',exact:true}).click();
    assert.equal(await page.evaluate(()=>securityCommand150().reserved),2);
    assert(await page.locator("#security150Fleet button[onclick=\"retireSecurityShip150('escort')\"]").isDisabled());
    await page.evaluate(()=>{securityOperationStep150(300);s.r[6]=0;s.r[10]=0;render(false)});
    assert.match(await corridor.innerText(),/Operation successful/);
    await corridor.getByRole('button',{name:'Claim operation reward',exact:true}).click();
    await page.locator('#security150Certification').getByRole('button',{name:'Earn Corridor Protector',exact:true}).click();
    assert.equal(await page.evaluate(()=>securityRank150()),1);
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),'security horizontal overflow');
    await page.evaluate(()=>save());

    // Galactic legacy: earned objective, specialization, construction, chronicle and reload.
    await page.evaluate(()=>{for(let id of coreWorlds99){awardTrade130(id,'demand');awardTrade130(id,'contract');world94(id).earned=true} s.reputation130.rank=3;s.stellar.projects.dyson.stage=3;s.l[5]=100;s.r.fill(storage());s.reserves={};tab('milestones');render(false)});
    await page.locator('#grand160ObjectiveLink').getByRole('button',{name:'Open galactic legacy',exact:true}).click();
    assert(await page.locator('#grandLegacy').isVisible());
    await page.locator('#grand160-industry').getByRole('button',{name:'Claim grand objective',exact:true}).click();
    await page.locator("#grand160Specialization button[onclick=\"selectGrand160('industry')\"]").click();
    assert.equal(await page.evaluate(()=>grandMultiplier160('industry')),1.08);
    await page.locator('#grand160Project-industry').getByRole('button',{name:'Authorize grand project stage',exact:true}).click();
    await page.evaluate(()=>{grandProjectStep160(600);render(false)});
    assert.match(await page.locator('#grand160Project-industry').innerText(),/1 \/ 3 stages completed/);
    assert.match(await page.locator('#grand160Chronicle').innerText(),/Stellar Foundry/);
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),'grand legacy horizontal overflow');
    await page.evaluate(()=>{s.reputation130.rank=1;save()});

    // Dynamic opportunities: real navigation, decisions, claims and persistent signature.
    await page.evaluate(()=>{Object.assign(s.unlocked,{launch:true,sensors:true,fabrication:true,habitats:true});s.dynamic170=cleanDynamic170(null,s.t);s.dynamic170.next=s.t;dynamicStep170();s.strategic170=cleanStrategic170(null,s.t);s.strategic170.next=s.t;strategicStep170(0);s.r.fill(storage());s.reserves={};tab('colony');render(false)});
    await page.locator('#opportunity170Colony').getByRole('button',{name:'View all opportunities',exact:true}).click();
    assert(await page.locator('#dynamicEvents').isVisible());
    await page.getByRole('button',{name:'Events & windows',exact:true}).click();
    await page.getByRole('button',{name:'Activate one-hour window',exact:true}).click();
    assert.equal(await page.evaluate(()=>s.strategic170.phase),'active');
    await page.locator('#dynamic170Offer').getByRole('button',{name:'Authorize choice',exact:true}).first().click();
    await page.evaluate(()=>{for(let j of Object.keys(dynamicEvents170[s.dynamic170.pending.id].choices[s.dynamic170.pending.choice].reward))s.r[j]=0;render(false)});
    await page.locator('#dynamic170Offer').getByRole('button',{name:'Collect reward',exact:true}).click();
    assert.equal(await page.evaluate(()=>s.dynamic170.resolved),1);
    await page.getByRole('button',{name:'Challenges',exact:true}).click();
    await page.locator('#challenge170-builder').getByRole('button',{name:'Accept challenge',exact:true}).click();
    await page.evaluate(()=>{s.l[0]+=5;challengeStep170();s.r[2]=0;s.r[6]=0;render(false)});
    await page.locator('#challenge170-builder').getByRole('button',{name:'Collect challenge reward',exact:true}).click();
    await page.getByRole('button',{name:'Activity journal',exact:true}).click();
    await page.locator('#journal170Panel summary').click();
    assert.match(await page.locator('#journal170Panel').innerText(),/Civilization challenge reward collected/);
    const signature170=await page.evaluate(()=>s.seed170);
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),'opportunities horizontal overflow');
    await page.evaluate(()=>save());

    // v0.18 expanded visuals, traffic mode, faction branding and achievement archive.
    await page.evaluate(()=>{tab('environment');render(false)});
    assert(await page.locator('#climate180 svg').isVisible());
    assert.match(await page.locator('#climate180').innerText(),/Planetary observation/i);
    await page.evaluate(()=>{tab('planets');render(false)});
    await page.locator('#galaxy99').getByRole('button',{name:'Traffic',exact:true}).click();
    assert.equal(await page.evaluate(()=>starMode180),'traffic');
    await page.locator('#galaxy99 [data-world-button99="vulcan"]').click();
    assert.match(await page.locator('#galaxySelection99').innerText(),/Meridian Compact/);
    await page.locator('#galaxySelection99').getByRole('button',{name:'Review diplomacy'}).click();
    assert(await page.locator('#faction140-meridian .factionEmblem180').isVisible());
    assert.equal(await page.locator('#faction140-meridian .factionTrack180 .reached').count(),5);
    await page.evaluate(()=>{tab('discoveries');render(false)});
    assert(await page.locator('#codex .awardRow180').count()>0);
    await page.locator('#codex .awardFilters180').getByRole('button',{name:'Diplomacy',exact:true}).click();
    assert(await page.locator('#codex .awardRow180').count()>0);
    assert(await page.locator('#codex .awardRow180 small').evaluateAll(nodes=>nodes.every(n=>n.textContent==='Diplomacy')));
    await page.locator('#codex .awardFilters180').getByRole('button',{name:'All',exact:true}).click();
    await page.evaluate(()=>{s.discoveries.push('Visual validation: unique recovered transmission');render(false)});
    assert.match(await page.locator('#achievementNotice180').innerText(),/Visual validation: unique recovered transmission/);
    await page.locator('#achievementNotice180 button[aria-label="Dismiss achievement"]').click();
    assert.equal(await page.locator('#achievementNotice180 .awardToast180').count(),0);
    await page.evaluate(()=>{tab('colony');render(false)});
    await page.emulateMedia({reducedMotion:'reduce'});
    assert(await page.locator('#buildings .ozMotion180').evaluateAll(nodes=>nodes.every(n=>getComputedStyle(n).animationName==='none')));
    await page.emulateMedia({reducedMotion:'no-preference'});
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),'visual update horizontal overflow');
    await page.evaluate(()=>tab('settings'));
    await page.getByRole('button',{name:'Export save',exact:true}).click();
    const exported=JSON.parse(await page.locator('#saveText').inputValue());
    assert.equal(exported.command94.level,35);
    assert.equal(exported.identity120.name,'New Dawn');
    assert.equal(exported.civic120.done.academy,true);
    assert.equal(exported.reputation130.rank,1);
    assert.equal(exported.factions140.meridian.event.claimed,true);
    assert.equal(exported.securityOperations150.corridor.claimed,true);
    assert.equal(exported.securityRank150,1);
    assert.equal(exported.grand160.active,'industry');
    assert.equal(exported.seed170,signature170);
    assert.equal(exported.dynamic170.resolved,1);
    assert.equal(exported.challenges170.completed.builder,true);
    assert.equal(exported.grand160.projects.industry.stage,1);
    assert.equal(exported.worlds.vulcan.contract130.claimed,true);
    // Verify preference and game save across reload.
    await page.reload();
    await page.locator('#next95').waitFor();
    assert.equal(await page.evaluate(()=>showAdvanced95),true);
    assert.equal(await page.evaluate(()=>dismissedTips96.manufacturing),true);
    assert.equal(await page.evaluate(()=>s.command94.level),35);
    assert.equal(await page.evaluate(()=>s.identity120.name),'New Dawn');
    assert.equal(await page.evaluate(()=>s.civic120.done.academy),true);
    assert.equal(await page.evaluate(()=>tradeRank130()),1);
    assert.equal(await page.evaluate(()=>s.worlds.vulcan.contract130.claimed),true);
    assert.equal(await page.evaluate(()=>factionTrust140('meridian')),100);
    assert.equal(await page.evaluate(()=>s.factions140.meridian.event.claimed),true);
    assert.equal(await page.evaluate(()=>securityRank150()),1);
    assert.equal(await page.evaluate(()=>s.securityOperations150.corridor.claimed),true);
    assert.equal(await page.evaluate(()=>securityFleetCount150()),2);
    assert.equal(await page.evaluate(()=>grandMultiplier160('industry')),1.08);
    assert.equal(await page.evaluate(()=>s.grand160.projects.industry.stage),1);
    assert.equal(await page.evaluate(()=>s.seed170),signature170);
    assert.equal(await page.evaluate(()=>s.dynamic170.resolved),1);
    assert.equal(await page.evaluate(()=>s.challenges170.completed.builder),true);
    assert.deepEqual(errors,[],type.name()+' '+viewport.width+' browser errors');
    await context.close();
    console.log('PASS '+type.name()+' '+viewport.width+'px navigation, resource links, production, automation and reload');
   }
  }finally{await browser.close()}
 }
})().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>server.close());
