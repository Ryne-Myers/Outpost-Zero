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
    await page.locator('#colonyHud210').waitFor({timeout:10000});
    assert.match(await page.locator('#colonyHud210 .hudMission210').innerText(),/Mineral surveying/i);
    assert.equal(await page.locator('nav button').count(),5);
    // Living colony: inspect a real facility, including keyboard activation.
    assert.equal(await page.locator('#buildings [data-facility97]').count(),6);
    assert.equal(await page.locator('#buildings [data-facility97="2"]').getAttribute('data-tier97'),'1');
    await page.locator('#buildings [data-facility97="2"]').focus();
    await page.keyboard.press('Enter');
    assert.match(await page.locator('#sceneSelection97').innerText(),/Foundry · Level 1/);
    await page.locator('#sceneSelection97 details summary').click();
    await page.locator('#sceneSelection97 button').filter({hasText:'Inspect upgrades'}).click();
    assert(await page.locator('#facility97-2').isVisible());
    await page.evaluate(()=>tab('colony'));

    // Camera controls and gesture isolation.
    const camera=page.locator('.colonyScene svg[data-camera230]');
    assert.equal(await camera.count(),1);
    const box=()=>camera.getAttribute('viewBox').then(v=>v.split(' ').map(Number));
    assert.deepEqual(await box(),[0,0,600,310]);
    await page.getByRole('button',{name:'Zoom in',exact:true}).click();
    assert((await box())[2]<600);
    await page.evaluate(()=>renderScene97());
    assert((await box())[2]<600,'render reset camera');
    await camera.scrollIntoViewIfNeeded();
    const before=await box(),rect=await camera.boundingBox();
    assert(await page.evaluate(({x,y})=>document.elementFromPoint(x,y)?.closest('svg[data-camera230]')!==null,{x:rect.x+rect.width*.5,y:rect.y+rect.height*.5}),'camera drag target obscured');
    await page.mouse.move(rect.x+rect.width*.5,rect.y+rect.height*.5);
    await page.mouse.down();
    await page.mouse.move(rect.x+rect.width*.35,rect.y+rect.height*.5,{steps:5});
    await page.mouse.up();
    assert((await box())[0]>before[0],'drag did not pan');
    await page.getByRole('button',{name:'Reset view',exact:true}).click();
    assert.deepEqual(await box(),[0,0,600,310]);
    assert(!(await page.getByRole('button',{name:'Zoom out',exact:true}).isDisabled()));
    assert(await page.evaluate(()=>cameraBounds230(-50,999,9).zoom===3&&cameraBounds230(-50,999,9).x===0));
    await page.locator('#buildings [data-facility97="2"]').click();
    assert.match(await page.locator('#sceneSelection97').innerText(),/Foundry/);
    await page.keyboard.press('Escape');

    // Facility locator follows the actual unlocked facility list.
    const directory=page.locator('.cameraDirectory230');
    await directory.locator('summary').click();
    const cards=directory.locator('[data-locate232]');
    assert.equal(await cards.count(),6);
    assert.equal(await cards.locator('svg').count(),6);
    await directory.locator('[data-locate232="2"]').click();
    assert((await box())[2]<600,'locator did not zoom');
    assert.match(await page.locator('#sceneSelection97').innerText(),/Foundry/);
    await page.keyboard.press('Escape');
    await page.getByRole('button',{name:'Reset view',exact:true}).click();
    assert.deepEqual(await box(),[0,0,600,310]);

    // Expansion sectors derive access from research without modifying save schema.
    assert.equal(await page.locator('#expansionLayer230 [data-sector230]').count(),2);
    assert.equal(await page.locator('[data-sector230="east"]').getAttribute('data-open230'),'false');
    await page.getByRole('button',{name:'Industrial frontier · Locked',exact:true}).click();
    assert.deepEqual(await box(),[600,0,600,310]);
    await page.getByRole('button',{name:'Zoom in',exact:true}).click();
    assert((await box())[0]>=0,'camera escaped world');
    await page.getByRole('button',{name:'Reset view',exact:true}).click();
    assert.deepEqual(await box(),[0,0,600,310]);
    assert(await page.evaluate(()=>expansionModel230({fabrication:true,habitats:false}).map(d=>d.open).join(',')==='true,false'));
    assert(await page.evaluate(()=>expansionModel230({fabrication:true,habitats:true}).every(d=>d.open)));
    assert.equal(await page.locator('.sectorNav230 [data-sector="origin"]').getAttribute('aria-pressed'),'true');
    await page.getByRole('button',{name:'World overview',exact:true}).click();
    assert.deepEqual(await box(),[0,0,1200,620]);
    assert(await page.getByRole('button',{name:'Zoom out',exact:true}).isDisabled());
    await page.getByRole('button',{name:'Reset view',exact:true}).click();
    await camera.scrollIntoViewIfNeeded();
    const worldRect=await camera.boundingBox();
    for(let i=0;i<2;i++){
      await page.mouse.move(worldRect.x+worldRect.width*.85,worldRect.y+worldRect.height*.45);
      await page.mouse.down();
      await page.mouse.move(worldRect.x+worldRect.width*.15,worldRect.y+worldRect.height*.45,{steps:8});
      await page.mouse.up();
    }
    assert((await box())[0]>=590,'camera did not cross into adjacent sector');
    assert.equal(await camera.getAttribute('data-sector230'),'east');
    await page.getByRole('button',{name:'Reset view',exact:true}).click();
    assert.deepEqual(await box(),[0,0,600,310]);

    // Expansion plot inspection, keyboard activation and research requirements.
    await page.getByRole('button',{name:'Industrial frontier · Locked',exact:true}).click();
    assert.equal(await page.locator('[data-plot230]').count(),12);
    const plot=page.locator('[data-plot230="east-2"]');
    await plot.press('Enter');
    assert.equal(await plot.getAttribute('aria-pressed'),'true');
    assert.match(await page.locator('#plotInspector230').innerText(),/Plot 2/);
    assert.match(await page.locator('#plotInspector230').innerText(),/Precision fabrication/);
    await page.getByRole('button',{name:'Close plot details',exact:true}).click();
    assert(!(await page.locator('#plotInspector230').isVisible()));
    assert.equal(await plot.getAttribute('aria-pressed'),'false');
    assert(await page.evaluate(()=>plotModel230('east-2',{fabrication:true}).status==='reserved'));
    assert(await page.evaluate(()=>plotModel230('east-7')===null));
    await page.getByRole('button',{name:'Reset view',exact:true}).click();

    // Existing facilities can be relocated, not duplicated; restore synthetic research afterward.
    assert(await page.evaluate(()=>!eligiblePlacement231(2,'east-2')));
    const layout=await page.evaluate(()=>{const old=s.unlocked.fabrication,levels=s.l.slice();s.unlocked.fabrication=true;const moved=placeFacility231(2,'east-2'),blocked=!placeFacility231(0,'east-2'),residential=!placeFacility231(0,'south-1'),position=positions97[2].slice(),count=placements231.size;return {old,levels,moved,blocked,residential,position,count}});
    assert(layout.moved&&layout.blocked&&layout.residential);
    assert.deepEqual(layout.position,[900,105]);
    assert.equal(layout.count,1);
    assert.equal(await page.locator('[data-plot230="east-2"]').getAttribute('data-occupied231'),'true');
    assert.equal(await page.locator('#buildings [data-facility97="2"]').count(),1);
    assert.deepEqual(await page.evaluate(()=>s.l.slice()),layout.levels);
    await directory.locator('[data-locate232="2"]').click();
    assert.equal(await camera.getAttribute('data-sector230'),'east');
    await page.keyboard.press('Escape');
    await page.evaluate(old=>{returnFacility231(2);if(old===undefined)delete s.unlocked.fabrication;else s.unlocked.fabrication=old;renderScene97()},layout.old);
    assert.equal(await page.locator('[data-plot230="east-2"]').getAttribute('data-occupied231'),'false');
    await page.getByRole('button',{name:'Reset view',exact:true}).click();

    // Persistent layouts and multi-cell footprints.
    const footprintCheck=await page.evaluate(()=>{const state={l:[1,1,1,1,1,1,1],unlocked:{fabrication:true},layout231:{0:'east-2',3:'east-1',5:'east-4',6:'east-6'}};return {clean:cleanLayout231(state),edge:footprint231(5,'east-3'),wide:footprint231(5,'east-4'),legacy:cleanLayout231({l:state.l,unlocked:state.unlocked}),locked:cleanLayout231({...state,unlocked:{}})}});
    assert.deepEqual(footprintCheck.clean,{'0':'east-2','5':'east-4','6':'east-6'});
    assert.deepEqual(footprintCheck.edge,[]);
    assert.deepEqual(footprintCheck.wide,['east-4','east-5']);
    assert.deepEqual(footprintCheck.legacy,{});
    assert.deepEqual(footprintCheck.locked,{});
    await page.evaluate(()=>{s.unlocked.fabrication=true;placeFacility231(5,'east-4')});
    assert.equal(await page.locator('[data-plot230="east-4"]').getAttribute('data-occupied231'),'true');
    assert.equal(await page.locator('[data-plot230="east-5"]').getAttribute('data-occupied231'),'true');
    assert(await page.evaluate(()=>!eligiblePlacement231(0,'east-5')));
    await page.reload();
    await page.locator('#colonyHud210').waitFor();
    assert.equal(await page.locator('[data-plot230="east-5"]').getAttribute('data-occupied231'),'true');
    assert(await page.evaluate(()=>placements231.get(5)==='east-4'));
    await page.evaluate(()=>{returnFacility231(5);delete s.unlocked.fabrication;save();renderScene97()});

    // Immersive mode preserves the standard interface and live colony state.
    await page.getByRole('button',{name:'Immersive view',exact:true}).click();
    assert(await page.locator('body').evaluate(e=>e.classList.contains('worldView233')));
    assert(await page.locator('#worldResources233 button').count()===6);
    assert(await page.locator('#worldResources233 button').first().isVisible());
    assert(await page.locator('.worldActions233').isVisible());
    assert.equal(await page.locator('.worldActions233 button svg').count(),5);
    assert(await page.getByRole('button',{name:'Return to Origin',exact:true}).isVisible());
    await page.getByRole('button',{name:'Return to Origin',exact:true}).click();
    assert.equal(await camera.getAttribute('data-sector230'),'origin');
    assert.equal(await page.locator('.worldActions233 [data-world-action238="build"]').getAttribute('aria-expanded'),'false');
    assert(!(await page.locator('.cameraControls230').isVisible()));
    const immersiveRect=await camera.boundingBox();
    assert(immersiveRect.height>=viewport.height*.9);
    const portraitCamera=await page.evaluate(()=>{const c=cameraBounds230(100,50,1,390/844),z=cameraZoom230(c,2,c.x+c.w/2,c.y+c.h/2);return {ratio:c.w/c.h,center:Math.abs((c.x+c.w/2)-(z.x+z.w/2))<.001,bounds:cameraBounds230(9999,9999,1,390/844)}});
    assert(Math.abs(portraitCamera.ratio-390/844)<.001&&portraitCamera.center);
    assert(portraitCamera.bounds.x+portraitCamera.bounds.w<=1200.001&&portraitCamera.bounds.y+portraitCamera.bounds.h<=620.001);
    const adaptiveBox=await box();
    assert(Math.abs(adaptiveBox[2]/adaptiveBox[3]-immersiveRect.width/immersiveRect.height)<.01);
    await page.locator('.worldActions233').getByRole('button',{name:'Map',exact:true}).click();
    assert.deepEqual((await box()).map(Math.round),[0,0,1200,620]);
    await page.getByRole('button',{name:'World zoom in',exact:true}).click();
    assert((await box())[2]<1200);
    await page.locator('.worldActions233').getByRole('button',{name:'Buildings',exact:true}).click();
    assert(await page.locator('.worldPanel233').isVisible());
    assert.equal(await page.locator('.worldActions233 [data-world-action238="build"]').getAttribute('aria-expanded'),'true');
    assert(await page.locator('.worldPanel233 [data-locate232="2"]').isVisible());
    await page.keyboard.press('Escape');
    assert(!(await page.locator('.worldPanel233').isVisible()));
    await page.getByRole('button',{name:'Exit view',exact:true}).click();
    assert(!(await page.locator('body').evaluate(e=>e.classList.contains('worldView233'))));
    assert.deepEqual(await box(),[0,0,600,310]);

    // Deterministic environmental art respects visual quality and terraforming.
    assert.equal(await page.locator('#terrainDetail234 [data-terrain234="origin"]').count(),1);
    assert.equal(await page.locator('#expansionLayer230 [data-terrain234]').count(),3);
    const terrain=await page.evaluate(()=>{const low=terrainDetail234('east',0,'static'),high=terrainDetail234('east',0,'full'),green=terrainDetail234('east',8,'static');return {stable:low===terrainDetail234('east',0,'static'),detail:high.length>low.length,vegetation:green.length>low.length,unique:low!==terrainDetail234('south',0,'static')}});
    assert(terrain.stable&&terrain.detail&&terrain.vegetation&&terrain.unique);

    // Facility detail remains distinct, tier-aware and bounded by graphics quality.
    const facilityDetails=await page.evaluate(()=>({unique:new Set(Array.from({length:7},(_,i)=>facilityDetail235(i,1,'balanced'))).size===7,tier:facilityDetail235(2,5,'balanced').length>facilityDetail235(2,1,'balanced').length,quality:facilityDetail235(2,5,'full').length>facilityDetail235(2,5,'static').length,invalid:facilityDetail235(7,1)==='',stable:facilityDetail235(3,2)===facilityDetail235(3,2)}));
    assert(Object.values(facilityDetails).every(Boolean));
    assert.equal(await page.locator('#buildings [data-facility97="2"] [data-detail235="2"]').count(),1);
    assert.equal(await page.locator('#directoryGrid232 [data-locate232="2"] [data-detail235="2"]').count(),1);

    // Directional shadows follow facility coordinates and respect quality settings.
    const lighting=await page.evaluate(()=>{const fs=[{i:0,n:1,tier:1},{i:1,n:0,tier:0},{i:2,n:0,building:true,tier:2}],pos=[[10,20],[30,40],[50,60]],low=lightingArt236(fs,pos,'static'),high=lightingArt236(fs,pos,'full');return {built:low.includes('data-shadow236="0"'),unbuilt:!low.includes('data-shadow236="1"'),construction:low.includes('data-shadow236="2"'),quality:high.length>low.length,movement:lightingArt236(fs,[[110,120],[30,40],[50,60]],'static').includes('translate(110 120)'),stable:low===lightingArt236(fs,pos,'static')}});
    assert(Object.values(lighting).every(Boolean));
    assert.equal(await page.locator('#lighting236 [data-shadow236="2"]').count(),1);
    assert.equal(await page.locator('#lighting236').getAttribute('pointer-events'),'none');

    // v0.22 visual settings and living equipment.
    assert.equal(await page.evaluate(()=>effectiveVisual220()),viewport.width<600?'balanced':'full');
    assert(await page.locator('#buildings .equipment220').count()>0);
    await page.evaluate(()=>{elapsedStep(1);renderScene97()});
    assert.equal(await page.locator('#buildings [data-facility97="0"]').getAttribute('data-work220'),'active');
    assert(await page.locator('#cargoTraffic220 [data-cargo220]').count()>0);
    await page.evaluate(()=>{s.paused[0]=true;renderScene97()});
    assert.equal(await page.locator('#buildings [data-facility97="0"]').getAttribute('data-work220'),'rest');
    await page.evaluate(()=>{s.paused[0]=false;renderScene97()});
    await page.getByRole('button',{name:'Visual quality settings'}).click();
    await page.locator('#visualSettings220').getByRole('button',{name:'Static',exact:true}).click();
    assert.equal(await page.evaluate(()=>effectiveVisual220()),'static');
    await page.evaluate(()=>tab('colony'));
    assert(await page.locator('#buildings .equipmentMotion220').evaluateAll(nodes=>nodes.length>0&&nodes.every(n=>getComputedStyle(n).animationName==='none')));
    await page.evaluate(()=>setVisualQuality220('auto'));
    assert(await page.locator('#planetLandscape220 [data-landscape220]').count()>0);
    // v0.18 surface controls, resource icons and touch layout.
    assert.match(await page.title(),/v0\.22\.0/);
    assert(!(await page.locator('#telemetry180').isVisible()));
    await page.locator('#telemetryDrawer210 summary').click();
    assert(await page.locator('#telemetry180').isVisible());
    await page.locator('#telemetryDrawer210 summary').click();
    await page.evaluate(()=>document.querySelector('.colonySecondary200').open=true);
    assert(await page.locator('#early190').isVisible());
    assert.match(await page.locator('#early190').innerText(),/FLIGHT PLAN/i);
    assert(await page.locator('#resourceStrip .ozMaterialGlyph180').count()>0);
    await page.locator('#surfaceHeader180').getByRole('button',{name:'Survey',exact:true}).click();
    assert.equal(await page.locator('#surfaceHeader180 button[aria-pressed="true"]').innerText(),'Survey');
    assert(await page.locator('#surfaceOverlay180 g').count()>0);
    await page.locator('#surfaceHeader180').getByRole('button',{name:'Surface',exact:true}).click();
    assert(await page.locator('#surfaceOverlay180 [data-route210]').count()>0);
    await page.evaluate(()=>document.querySelector('#shortcuts210').open=true);
    await page.locator('#quick180').getByRole('button',{name:'Materials',exact:true}).click();
    assert(await page.locator('#inventory').isVisible());
    await page.evaluate(()=>document.querySelector('#shortcuts210').open=true);
    await page.locator('#quick180').getByRole('button',{name:'Colony view',exact:true}).click();
    assert(await page.locator('#surfaceHeader180').isVisible());
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),'visual shell horizontal overflow');
    // Follow a real objective, then a material dependency back into production.
    await page.evaluate(()=>document.querySelector('.colonySecondary200').open=true);
    await page.locator('#next95').getByRole('button',{name:'Go to objective',exact:true}).click();
    await page.locator('#research').waitFor({state:'visible'});
    assert(await page.locator('#tech95-survey').isVisible());
    await page.locator('#tech95-survey button[onclick^="materialSource"]').first().click();
    await page.locator('#material95 h3').waitFor();
    await page.locator('#material95 button').filter({hasText:'Source'}).click();
    await page.locator('#skillDetailPage').waitFor({state:'visible'});
    // v0.20 visual navigation, selection and local scroll stability.
    await page.evaluate(()=>tab('milestones'));
    assert.equal(await page.locator('.journeyChapter200').count(),8);
    await page.locator('.journeyChapter200').nth(1).click();
    assert.equal(await page.locator('.journeyChapter200').nth(1).getAttribute('aria-pressed'),'true');
    await page.locator('#journeyModes200').getByRole('button',{name:'List',exact:true}).click();
    assert(await page.locator('#objectives details').count()>0);
    await page.locator('#journeyModes200').getByRole('button',{name:'Journey',exact:true}).click();
    await page.evaluate(()=>tab('inventory'));
    await page.locator('.inventoryFilters200').getByRole('button',{name:'Raw',exact:true}).click();
    assert(await page.locator('.inventorySlot200').count()>0);
    await page.locator('.inventoryFilters200').getByRole('button',{name:'All',exact:true}).click();
    await page.locator('.inventorySlot200').first().click();
    assert(await page.locator('#material95 h3').isVisible());
    await page.evaluate(()=>tab('industry'));
    await page.locator('#network210 > summary').click();
    await page.getByLabel('Trace material',{exact:true}).selectOption('2');
    assert(await page.locator('#flow200 .flowGraph200 svg').isVisible());
    await page.evaluate(()=>{let el=document.querySelector('#flow200 .flowGraph200');el.scrollLeft=30;let x=el.scrollLeft;s.r[0]+=1;renderFlow200();if(document.querySelector('#flow200 .flowGraph200').scrollLeft!==x)throw Error('Graph scroll lost')});
    await page.evaluate(()=>tab('environment'));
    assert(await page.locator('#terraformingVisual200').isVisible());
    await page.evaluate(()=>tab('population'));
    assert(await page.locator('#settlementVisual200 svg').count()>0);
    await page.evaluate(()=>tab('explore'));
    assert(await page.locator('#expeditionVisual200').isVisible());
    await page.evaluate(()=>tab('fleets'));
    assert(await page.locator('#fleetVisual200').isVisible());
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),'v0.20 horizontal overflow');
    // Visual-first controls are real and detailed guidance stays optional.
    await page.evaluate(()=>tab('colony'));
    assert(await page.locator('#facilitySignals210 [data-signal210]').count()>=6);
    await page.locator('#sceneControls97 button[onclick="selectFacility97(2)"]').click();
    assert(await page.locator('#sceneSelection97 .facilityDrawer210').isVisible());
    await page.keyboard.press('Escape');
    assert(!(await page.locator('#sceneSelection97').isVisible()));
    await page.evaluate(()=>tab('research'));
    assert(await page.locator('.galleryCard210').count()>0);
    await page.locator('.galleryCard210').first().click();
    assert(await page.locator('.researchFocus210').isVisible());
    await page.evaluate(()=>tab('inventory'));
    await page.locator('.inventorySlot210').first().click();
    assert(await page.locator('.materialDrawer210').isVisible());
    await page.locator('[aria-label="Close material details"]').click();
    assert(!(await page.locator('#material95').isVisible()));
    await page.evaluate(()=>tab('industry'));
    assert(await page.locator('.recipeWorkbench210').isVisible());
    assert(await page.locator('.recipeSlot210').count()>0);
    // Repeated renders must not append locked-content notices.
    await page.evaluate(()=>{if(showAdvanced95)toggleAdvanced95();tab('industry')});
    await page.locator('#navigation210 > summary').click();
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
    await page.evaluate(()=>document.querySelector('#help210').open=true);
    assert.match(await page.locator('#tips96 h3').innerText(),/Manufacturing earns/);
    await page.locator('#tips96 button').filter({hasText:'Dismiss tip'}).click();
    assert(await page.evaluate(()=>dismissedTips96.manufacturing));
    await page.evaluate(()=>skillView('detail',2));
    await page.evaluate(()=>document.querySelector('#xpGuide96').closest('details').open=true);
    assert.match(await page.locator('#xpGuide96').innerText(),/0.24 discipline XP/);
    await page.evaluate(()=>materialSource(9));
    await page.locator('#material95 .materialDetails210 > summary').click();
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
    assert.match(await page.locator('#galaxySelection99').innerText(),/Aurelia.*Colony voyage/s);
    // Exercise direct SVG pointer activation separately.
    await page.locator('#galaxy99 [data-world99="origin"] > circle').last().click();
    assert.match(await page.locator('#galaxySelection99').innerText(),/Origin.*Home colony/s);
    await page.locator('#galaxy99 [data-world99="aurelia"] > circle').last().click();
    assert.match(await page.locator('#galaxySelection99').innerText(),/Aurelia.*Colony voyage/s);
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
    assert(await page.locator('#planetLandscape220 [data-landscape220] g').count()>0);
    assert(await page.locator('#settlement97 [data-resident220]').count()>0);
    assert.equal(await page.locator('#orbit97 [data-dyson220]').getAttribute('data-dyson220'),'2');
    assert.equal(await page.locator('#orbit97 [data-flight220]').count(),0);
    await page.evaluate(()=>{s.expedition={i:0,left:100};renderScene97()});
    assert(await page.locator('#orbit97 [data-flight220]').count()>0);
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
    await page.evaluate(()=>document.querySelector('.colonySecondary200').open=true);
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
    await page.evaluate(()=>document.querySelector('#grand160ObjectiveLink').closest('details').open=true);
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
    await page.evaluate(()=>document.querySelector('.colonySecondary200').open=true);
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
    await page.evaluate(()=>document.querySelector('#climate180').closest('details').open=true);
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
    assert(await page.locator('#buildings .equipmentMotion220').evaluateAll(nodes=>nodes.every(n=>getComputedStyle(n).animationName==='none')));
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
    await page.locator('#colonyHud210').waitFor();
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
