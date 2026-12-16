import {addUsaTrim} from './usa-trim.js';
import {realisticSky} from './sky-real.js?v=night-show';
import {bakeVenueLighting,sunDirection} from './sunlight.js?v=night-show-8';
import {addInfoDetail} from './info-detail.js';
import {landmarks} from './landmarks.js';
import {createAtmosphere} from './atmosphere.js?v=night-show-14';
import {createWaterReflection} from './water-reflection.js?v=night-show-8';
import {createEnvMap} from './env-map.js?v=night-show-8';
import {createPostBloom} from './post-bloom.js?v=night-show-8';
import {createFireworks} from './fireworks.js?v=night-show';
import {createFountainShow} from './fountain-show.js?v=night-show-10';
import {createSoundscape} from './soundscape.js?v=night-show-11';
import {createNightLights} from './night-lights.js?v=night-show-14';
const WALK=4.8, DASH=10.8, SPRINT=21.6;
const STAIR_WALK=2.35, STAIR_DASH=3.75, STAIR_SPRINT=7.5;
import * as T from './three.module.min.js';
import {venueShader,createOceanMaterial,decompress,terrain,terrainFill} from './venue.js?v=night-show-14';
import {createVisitor} from './visitor-actor.js';
import {drawMap,makeWalkabilityLayer} from './expo-map.js?v=whole-venue';
import {drawVenueMap} from './venue-map.js?v=night-show-13';
import {loadVenueStream} from './venue-stream.js';
import {navigatorFor,distance,heading,turn} from './navigation.js?v=whole-venue';
import {createBoundaryOverlay} from './boundary.js?v=night-show-12';
import {floorLinks} from './floor-links.js?v=whole-venue';
const $=id=>document.getElementById(id);
const canvas=$('world'),panel=$('panel');
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const touch=matchMedia('(pointer:coarse)').matches||(matchMedia('(any-pointer:coarse)').matches&&!matchMedia('(pointer:fine)').matches);
if(touch)document.body.classList.add('is-touch');
const keys=new Set();
let toastTimer,lapTouchClick=false;
function toast(text){
  clearTimeout(toastTimer);
  $('message').textContent=text;$('message').hidden=false;
  toastTimer=setTimeout(()=>$('message').hidden=true,2600);
}
function fail(e){
  console.error(e);
  $('loading').hidden=false;
  $('loadtext').textContent='会場を読み込めませんでした。Safari または Chrome でリンクを開き直してください。';
  $('progress').hidden=true;$('retry').hidden=false;
}
$('retry').onclick=()=>location.reload();
async function boot(){
  const renderer=new T.WebGLRenderer({canvas,antialias:!touch,powerPreference:'high-performance'});
  renderer.toneMapping=T.AgXToneMapping;
  renderer.toneMappingExposure=2**.24;
  const scene=new T.Scene();
  const camera=new T.PerspectiveCamera(58,1,.12,2800);
  const skybox=realisticSky(T,scene),actor=createVisitor(T);
  scene.add(actor.root);
  const sun=new T.DirectionalLight(0xffefe0,2.12);
  sun.position.copy(sunDirection).multiplyScalar(10);
  const hemi=new T.HemisphereLight(0xe9f2ff,0xd2bfab,.80);
  scene.add(sun,hemi);
  const textureNames={
    timber:'cedar-grain.jpg',aggregate:'washed-aggregate.jpg',cedar:'blender-cedar.jpg',
    soffit:'blender-soffit.jpg',gravel:'blender-aggregate.jpg',bench:'blender-bench.jpg',
    walkway:'blender-walkway.webp'
  };
  const loader=new T.TextureLoader();
  const [{path:ringPath,entrancePath,streaming,benches,grid,siteGround,siteTerrain,sitePlaces,extraDestinations=[],skywalk,coastline},base,textures]=await Promise.all([
    fetch('./walk.json?v=night-show-15',{cache:'no-cache'}).then(r=>r.json()),decompress('./ground.bin'),
    Promise.all(Object.entries(textureNames).map(async ([name,file])=>[name,await loader.loadAsync(file)])).then(Object.fromEntries)
  ]);
  const heights=file=>decompress(file).then(b=>new Int16Array(b));
  $('loadtext').textContent='会場全体の地図を準備中';
  $('progress').value=24;
  const [heightGrid,stairsGrid,roofGrid,fill,stream]=await Promise.all([
    heights(siteGround.file),heights(skywalk.floors.stairs.file),heights(skywalk.floors.roof.file),
    heights(siteTerrain.file),loadVenueStream(scene,streaming,touch)
  ]);
  const levels=['ground','stairs','roof'];
  const floors={
    ground:{label:'地上',samples:heightGrid,grid:siteGround,nav:navigatorFor(heightGrid,ringPath,siteGround)},
    stairs:{label:'階段',samples:stairsGrid,grid:skywalk.floors.stairs},
    roof:{label:'リング上',samples:roofGrid,grid:skywalk.floors.roof}
  };
  function makeGuide(level,path,label,waypoints){
    const floor=floors[level];
    return {level,path,label,waypoints,nav:navigatorFor(floor.samples,path,floor.grid)};
  }
  floors.stairs.nav=makeGuide('stairs',skywalk.stairTurns,'').nav;
  floors.roof.nav=makeGuide('roof',[skywalk.roofEntry,skywalk.view],'').nav;
  const links=floorLinks(floors,skywalk.portals);
  const groundStairs=links.between('ground','stairs');
  const stairsRoof=links.between('stairs','roof');
  const roofMap={stair:stairsRoof.center,...skywalk.landscape};
  function connectedPath(level,waypoints){
    const result=[waypoints[0]];
    const {nav}=floors[level];
    for(let i=1;i<waypoints.length;i++){
      const section=nav.join(result.at(-1),waypoints[i]);
      if(!section.length)throw Error('大屋根リングの歩行ルートを接続できません');
      result.push(...section);
    }
    return result;
  }
  const groundPath=ringPath.slice(0,-3);
  groundPath.push(...connectedPath('ground',[groundPath.at(-1),skywalk.stairApproach,groundStairs.before]).slice(1));
  const stairPath=connectedPath('stairs',[groundStairs.after,...skywalk.stairTurns,stairsRoof.before]);
  const roofPath=connectedPath('roof',[stairsRoof.after,skywalk.roofEntry,skywalk.view]);
  const circuit=makeGuide('roof',skywalk.lap,'屋上を一周');
  // Join the nearest part of the circuit, then follow it to the destination
  // via the shorter arc. With no destination, return to the point we left.
  function roofRoute(start,destination){
    const {nav,path}=circuit;
    if(destination&&nav.clear(start,destination))return [destination];
    const from=nav.project(start),to=destination?nav.project(destination):from;
    const entry=nav.join(start,from.q),exit=nav.join(to.q,destination??start);
    if(!entry.length||!exit.length)return [];
    const length=nav.metres.at(-1),count=path.length-1;
    const forward=destination?(to.along-from.along+length)%length:length;
    const reverse=destination&&forward>length/2;
    const span=reverse?length-forward:forward;
    const step=reverse?-1:1;
    const route=[...entry];
    let i=(reverse?from.i-1:from.i)%count;
    for(let j=0;j<count;j++,i=(i+step+count)%count){
      const ahead=((nav.metres[i]-from.along)*step+length)%length;
      if(ahead>=span-1e-6)break;
      if(ahead>1e-6)route.push(path[i]);
    }
    route.push(to.q,...exit);
    return route.filter((point,i)=>distance(point,i?route[i-1]:start)>1e-7);
  }
  const approaches={
    ground:makeGuide('ground',groundPath,'大屋根リング 東階段口',[[4,'案内所前'],[22,'大屋根リング']]),
    stairsUp:makeGuide('stairs',stairPath,'屋上への階段'),
    stairsDown:makeGuide('stairs',[...stairPath].reverse(),'地上への階段'),
    roof:makeGuide('roof',[...roofPath].reverse(),'地上への階段')
  };
  const checkpoints=[
    {id:'entrance',label:'住友館 正面入口',path:entrancePath,facing:[427.22,51.43],
      waypoints:[[4,'案内所前'],[13,'住友館への分岐'],[15,'住友館前広場']]},
    {id:'ring',label:'リング下のベンチ',path:ringPath,facing:benches[1],pitch:.22,
      waypoints:[[4,'案内所前'],[10,'リングへの園路'],[15,'東外ステージ前'],
        [22,'大屋根リング'],[27,'リング下の通路']]},
    {id:'skywalk',label:'大屋根リング 屋上',level:'roof',path:roofPath,facing:[265,104],pitch:.14},
    {id:'east-stairs',label:'大屋根リング 東階段口',path:groundPath,facing:skywalk.portals[0].center,pitch:.04},
    ...extraDestinations
  ].map(stop=>({...stop,level:stop.level??'ground'}));
  const destinations=new Map(checkpoints.map(stop=>[
    stop.id,{...stop,nav:makeGuide(stop.level,stop.path,stop.label,stop.waypoints).nav,goal:stop.path.at(-1)}
  ]));
  let level='ground',lap=null;
  let destination=destinations.get('entrance');
  function phaseGuide(surface,stop){
    if(surface===stop.level)return stop;
    if(surface==='stairs')return stop.level==='roof'?approaches.stairsUp:approaches.stairsDown;
    return approaches[surface];
  }
  let guide=phaseGuide(level,destination),{path,nav}=guide;
  const ringNav=destinations.get('ring').nav;
  const entranceNav=destinations.get('entrance').nav;
  const oceanMat=createOceanMaterial(textures.aggregate);
  const ground=terrain(scene,new Int16Array(base),grid,coastline,oceanMat);
  const substrate=terrainFill(scene,fill,siteTerrain);
  $('progress').value=63;
  $('loadtext').textContent='東ゲート周辺を準備中';
  await stream.start(path[0]);

  $('loadtext').textContent='日差しと夜景・花火ショーを準備中';
  $('progress').value=91;
  const placeholder=ground.material;
  const lightMaps=bakeVenueLighting(renderer,scene,stream.shadowMeshes(),touch);
  const mat=venueShader(textures,lightMaps,renderer.capabilities.isWebGL2);
  ground.material=mat;
  for(const patch of substrate)patch.material=mat;
  stream.shade(mat);
  placeholder.dispose();
  const infoDetail=addInfoDetail(T,scene);
  const usaNodes=addUsaTrim(T,scene);

  // Dynamic atmosphere (6-second smooth day->sunset->twilight->night transitions),
  // planar water reflection, lightweight HDR bloom, lavish fireworks, fountain show & Web Audio.
  const atmosphere=createAtmosphere();
  const waterReflect=createWaterReflection(renderer,touch);
  const envMap=createEnvMap(renderer,touch);
  const postBloom=createPostBloom(renderer,touch);
  const fireworks=createFireworks(scene,touch);
  const fountain=createFountainShow(scene,touch);
  const nightLights=createNightLights(scene,touch);
  const soundscape=createSoundscape();
  fireworks.setAudioCallbacks(
    pos=>soundscape.playLaunch(pos),
    (pos,power,style)=>soundscape.playBurst(pos,power,style)
  );
  const auxColor=new T.Color();
  const auxSignColor=new T.Color();
  const auxMaterials=[];
  const auxSignMaterials=[];
  infoDetail.traverse(o=>{if(o.isMesh&&o.material?.color)auxSignMaterials.push(o.material)});
  for(const n of usaNodes){
    if(!n.material?.color)continue;
    if(n.name.includes('flag'))auxMaterials.push(n.material);
    else auxSignMaterials.push(n.material);
  }

  for(const id of levels){
    const floor=floors[id];
    const opening=(e,n,nextE,nextN)=>links.opening(id,e,n,nextE,nextN);
    floor.boundary=createBoundaryOverlay(T,scene,floor.samples,floor.grid,opening);
    floor.boundary.root.visible=id===level;
    floor.access=makeWalkabilityLayer(floor.samples,floor.grid,opening,id==='ground'?4:id==='roof'?2:1);
  }
  let boundary=floors.ground.boundary;
  let access=floors.ground.access;
  const labels=landmarks(T,sitePlaces);
  const standing=[...path[0]];
  let p=[...standing],yaw=heading(p,path[1])+(innerWidth<innerHeight?.33:.48),pitch=.135,body=yaw,y=nav.height(...p);
  let running=false,sprinting=false,sitting=false,firstPerson=true,seat=null,auto=[],walking=0;
  const joystick={id:null,x:0,y:0},look={id:null,x:0,y:0,mouse:false,justLocked:false};
  let holdLook=0,ratio=1,blockedAt=0;
  let near=nav.project(p);
  const siteById=new Map(sitePlaces.map(place=>['site:'+place.id,place]));
  let mapZoom=false,mapPoint=null;
  const stages=['東ゲート広場','案内所前','リングへの園路','大屋根リング下','木陰の休憩席'];
  const places=[['東ゲート広場',0],['案内所前',5,[498.8,84.6]],
    ['住友館前の分岐',13,[432.8,90]],['NTTパビリオン側',12,[408,175]],
    ['東外ステージ前',15,[386.8,94]],['大阪ヘルスケア側',17,[341,172]],
    ['大屋根リング',23],['木陰のベンチ',ringPath.length-1]];
  // One-tap scenic viewpoints with 6-second smooth atmosphere transition (all unobstructed views!)
  const scenicSpots=[
    {id:'sunset-ring',label:'🌅 リング屋上の夕日（南東屋上）',point:[165.5253,-260.3233],facing:[-260,-230],pitch:.02,level:'roof',time:'sunset'},
    {id:'sunset-bay',label:'🌇 水辺の夕日（ウォータープラザ東）',point:[95,-232],facing:[-180,-255],pitch:-.01,level:'ground',time:'sunset'},
    {id:'water-twilight',label:'🌆 水鏡マジックアワー（観覧席）',point:[-66.5,-183],facing:[-84,-255],pitch:.02,level:'ground',time:'twilight'},
    {id:'water-show',label:'🎆 花火＆噴水（観覧席）',point:[-66.5,-183],facing:[-78,-310],pitch:-.09,level:'ground',time:'night'},
    {id:'roof-show',label:'🌃 屋上から見る花火（東南東）',point:[245.0102,-188.3427],facing:[-90,-350],pitch:-.05,level:'roof',time:'night'},
    {id:'east-night',label:'🏛️ 東ゲート・住友館 夜景',point:[455,76],facing:[330,45],pitch:-.04,level:'ground',time:'night'},
  ];

  function resize(){
    const w=innerWidth,h=innerHeight;
    ratio=Math.min(devicePixelRatio,touch?1.25:1.65,Math.sqrt((touch?900000:1850000)/(w*h)));
    renderer.setPixelRatio(ratio);renderer.setSize(w,h,false);
    camera.aspect=w/h;camera.fov=w<h?69:58;camera.updateProjectionMatrix();
    waterReflect.resize(w,h);
    postBloom.resize(renderer.domElement.width,renderer.domElement.height);
  }
  resize();window.addEventListener('resize',resize);
  function lookAround(dx,dy){
    const scale=2.85/Math.max(480,innerWidth);
    yaw+=dx*scale;pitch=clamp(pitch+dy*scale,-1.02,.98);holdLook=performance.now()+1700;
  }
  function view(){
    firstPerson=!firstPerson;
    $('view').classList.toggle('on',firstPerson);
    $('view').setAttribute('aria-label',firstPerson?'アバター視点に戻る':'一人称に切り替え');
    toast(firstPerson?'自分の目線':'アバター視点');
  }
  function refreshGuide(){
    guide=level==='roof'&&lap?lap.guide:phaseGuide(level,destination);
    ({path,nav}=guide);
    near=nav.project(p);
  }
  function enterLevel(next){
    if(next===level)return;
    boundary.root.visible=false;
    level=next;
    boundary=floors[level].boundary;
    boundary.root.visible=true;
    access=floors[level].access;
    refreshGuide();
  }
  function move(point,link){
    const next=links.move(level,p,point,link);
    if(next===null)return false;
    p=point;
    enterLevel(next);
    return true;
  }
  const atGoal=(limit=1.7)=>level===destination.level&&distance(p,destination.goal)<limit;
  function refreshAuto(){
    const on=auto.length>0;
    $('auto').classList.toggle('active',on);
    $('auto').querySelector('use').setAttribute('href',on?'#i-stop':'#i-walk');
    $('auto').querySelector('span').textContent=on?'立ち止まる':'道に沿って歩く';
    $('auto').hidden=sitting||(!on&&atGoal());
    $('lap').hidden=level!=='roof'||!!lap;
    $('map-lap').hidden=(level!=='roof'&&destination.level!=='roof')||!!lap;
  }
  function stop(){
    auto=[];
    if(lap){lap=null;refreshGuide()}
    refreshAuto();
  }
  function trip(){
    let at=p,surface=level;
    const route=[];
    while(surface!==destination.level){
      const index=levels.indexOf(surface);
      const next=levels[index+Math.sign(levels.indexOf(destination.level)-index)];
      const gate=links.between(surface,next);
      const section=surface==='roof'?roofRoute(at,gate.before):phaseGuide(surface,destination).nav.route(at);
      if(!section.length&&distance(at,gate.before)>.01)return [];
      route.push(...section,Object.assign([...gate.after],{enter:next}));
      at=gate.after;surface=next;
    }
    const finish=surface==='roof'?roofRoute(at,destination.goal):destination.site
      ?floors.ground.nav.join(at,destination.goal):destination.nav.route(at);
    if(!finish.length&&distance(at,destination.goal)>.01)return [];
    return route.concat(finish);
  }
  function startWalk(){
    if(auto.length){stop();return}
    if(sitting||atGoal())return;
    auto=trip();holdLook=0;refreshAuto();
    if(!auto.length)toast('地図から散歩道に戻れます');
  }
  function startLap(){
    if(lap||(level!=='roof'&&destination.level!=='roof'))return;
    if(sitting)sit();
    const onRoof=level==='roof';
    const start=onRoof?p:destination.goal;
    const approach=onRoof?[]:trip();
    const loop=roofRoute(start);
    if(!loop.length||(!onRoof&&!approach.length)){
      toast('一周ルートに合流できません');
      return;
    }
    auto=approach.concat(loop);
    const remaining=auto.reduce((sum,point,i)=>sum+distance(i?auto[i-1]:p,point),0);
    lap={guide:makeGuide('roof',[start,...loop],'屋上を一周'),remaining};
    holdLook=0;
    refreshGuide();refreshAuto();
    if(panel.open)panel.close();
  }
  function seatNear(){
    if(level!=='ground')return undefined;
    return benches.filter(b=>distance(p,b)<2.65).sort((a,b)=>distance(p,a)-distance(p,b))[0];
  }
  function sit(){
    if(sitting){
      p=[...standing];sitting=false;seat=null;holdLook=0;refreshAuto();
    }else{
      const b=seatNear();if(!b)return;
      stop();standing[0]=p[0];standing[1]=p[1];seat=b;sitting=true;
      p=b.slice(0,2);body=Math.atan2(b[0],b[1]);yaw=body+2.68;pitch=.12;
      refreshAuto();toast('座ったまま、周りを見渡せます');
    }
  }
  function selectDestination(id,place=siteById.get(id)){
    let next=destinations.get(id);
    if(place){
      const begin=level==='ground'?p:groundStairs.before;
      const route=floors.ground.nav.join(begin,place.goal);
      const steps=[begin,...route];
      const label=place.arrival?place.name+' '+place.arrival:place.name;
      next={...makeGuide('ground',steps,label),id,goal:place.goal,facing:place.facing??place.point,site:true};
    }
    if(!next)return;
    if(destination!==next)stop();
    destination=next;
    refreshGuide();
    for(const button of $('atlas').querySelectorAll('[data-destination]')){
      button.setAttribute('aria-pressed',String(button.dataset.destination===id));
    }
    $('selected-place').textContent=next.site?next.label:'';
    $('selected-place').hidden=!next.site;
    $('map-walk').disabled=atGoal();
    refreshAuto();
    if(panel.open&&!$('atlas').hidden)drawFullMap();
  }
  function placeAt(point,facing,pitchAngle,surface='ground'){
    stop();sitting=false;seat=null;
    p=[...point];enterLevel(surface);y=floors[level].nav.height(...p);
    yaw=heading(p,facing);pitch=pitchAngle;body=yaw;holdLook=0;
    stream.update(p,yaw,performance.now(),true);
    envMap.invalidate();
    clearTimeout(toastTimer);$('message').hidden=true;
    panel.close();refreshAuto();
  }
  function jump(index,facing){
    if(index>=23)selectDestination('ring');
    const n=ringPath.length-1;
    const aim=facing??(index===n?benches[1]:ringPath[index+1]);
    placeAt(ringPath[index],aim,facing?.045:index===n?.22:.125);
    if(index===0)yaw+=(innerWidth<innerHeight?.33:.48);
  }
  function jumpToDestination(){
    const {facing,pitch=.08}=destination;
    placeAt(destination.goal,facing,pitch,destination.level);
  }

  // Time-of-day, fireworks finale & audio UI handlers
  function refreshSkyUI(){
    const id=atmosphere.state.presetId;
    for(const btn of $('sky-bar').querySelectorAll('button[data-time]')){
      btn.setAttribute('aria-pressed',String(btn.dataset.time===id));
    }
    const showReady=atmosphere.state.showMix>0.35||id==='twilight'||id==='night';
    $('finale').hidden=!showReady;
    document.body.classList.toggle('has-finale',showReady);
    document.body.classList.toggle('is-sunset',atmosphere.state.sunsetMix>0.45&&atmosphere.state.nightMix<0.55);
    document.body.classList.toggle('is-night',atmosphere.state.nightMix>0.50);
  }
  function chooseTime(id,instant=false,silent=false){
    const preset=atmosphere.setPreset(id,instant);
    refreshSkyUI();
    if(instant){
      lightMaps.rebakeAll(atmosphere.shadowDirection(),stream.shadowMeshes());
    }else{
      lightMaps.requestRebake(atmosphere.shadowDirection(),stream.shadowMeshes());
    }
    if(!silent)toast(preset.toast+'（ゆっくり切り替わります）');
  }
  for(const btn of $('sky-bar').querySelectorAll('button[data-time]')){
    btn.onclick=()=>chooseTime(btn.dataset.time,false);
  }
  function launchFinale(){
    if(atmosphere.state.presetId==='day'){
      chooseTime('night',false,true);
    }
    fireworks.triggerFinale();
    toast('🎆 グランドフィナーレ花火を打ち上げます！');
  }
  $('finale').onclick=launchFinale;

  let audioPanelOpen=false,autoAudioTried=false;
  function setAudioPanel(open){
    audioPanelOpen=!!open;
    $('audio-panel').hidden=!audioPanelOpen;
    $('audio').setAttribute('aria-expanded',String(audioPanelOpen));
  }
  function refreshAudioUI(){
    const on=soundscape.isEnabled();
    const bgmPct=Math.round(soundscape.getBgmVolume()*100);
    const sfxPct=Math.round(soundscape.getSfxVolume()*100);
    $('audio').classList.toggle('on',on);
    $('audio').setAttribute('aria-pressed',String(on));
    $('audio').setAttribute('aria-label',on?'サウンド設定を開く（再生中）':'サウンド設定を開く（ミュート中）');
    $('audio').querySelector('use').setAttribute('href',on?'#i-sound-on':'#i-sound-off');
    for(const id of ['audio-mute','panel-audio-mute']){
      const b=$(id);
      if(!b)continue;
      b.classList.toggle('on',on);
      b.textContent=on?'🔊 再生中':'🔇 ミュート';
    }
    for(const [inId,outId,val] of [
      ['vol-bgm','vol-bgm-out',bgmPct],
      ['panel-vol-bgm','panel-vol-bgm-out',bgmPct],
      ['vol-sfx','vol-sfx-out',sfxPct],
      ['panel-vol-sfx','panel-vol-sfx-out',sfxPct],
    ]){
      const inp=$(inId),out=$(outId);
      if(inp&&Number(inp.value)!==val)inp.value=String(val);
      if(out)out.textContent=val+'%';
    }
  }
  function toggleAudio(){
    const on=soundscape.toggle();
    autoAudioTried=true;
    refreshAudioUI();
    toast(on?'🔊 サウンド ON（万博BGM・花火・波）':'🔇 サウンド OFF');
  }
  function onAudioButton(){
    if(!soundscape.isEnabled()&&!audioPanelOpen){
      soundscape.setEnabled(true,true);
      autoAudioTried=true;
      setAudioPanel(true);
      refreshAudioUI();
      toast('🎵 万博BGM ON（スライダーで音量調整できます）');
    }else{
      setAudioPanel(!audioPanelOpen);
    }
  }
  $('audio').onclick=e=>{e.stopPropagation();onAudioButton();};
  $('audio-mute').onclick=e=>{e.stopPropagation();toggleAudio();};
  $('panel-audio-mute').onclick=()=>toggleAudio();
  for(const id of ['vol-bgm','panel-vol-bgm']){
    $(id).addEventListener('input',e=>{
      autoAudioTried=true;
      soundscape.setBgmVolume(Number(e.target.value)/100);
      refreshAudioUI();
    });
  }
  for(const id of ['vol-sfx','panel-vol-sfx']){
    $(id).addEventListener('input',e=>{
      autoAudioTried=true;
      soundscape.setSfxVolume(Number(e.target.value)/100);
      refreshAudioUI();
    });
  }
  $('audio-panel').addEventListener('pointerdown',e=>e.stopPropagation());
  $('audio-panel').addEventListener('touchstart',e=>e.stopPropagation(),{passive:true});
  window.addEventListener('pointerdown',e=>{
    if(audioPanelOpen&&!$('audio-panel').contains(e.target)&&!$('audio').contains(e.target)){
      setAudioPanel(false);
    }
    if(!autoAudioTried&&!$('audio').contains(e.target)&&!$('audio-panel').contains(e.target)){
      autoAudioTried=true;
      if(soundscape.tryAutoStart()){
        refreshAudioUI();
        toast('🎵 万博BGM 再生中（右上の🔊から音量調整できます）');
      }
    }
  },true);
  window.addEventListener('keydown',()=>{
    if(!autoAudioTried){
      autoAudioTried=true;
      if(soundscape.tryAutoStart())refreshAudioUI();
    }
  },{passive:true});

  function jumpScenic(spot){
    placeAt(spot.point,spot.facing,spot.pitch,spot.level);
    chooseTime(spot.time,false,true);
    toast(spot.label+' へ移動しました');
  }
  for(const spot of scenicSpots){
    const b=document.createElement('button');
    b.type='button';b.textContent=spot.label;
    b.onclick=()=>jumpScenic(spot);
    $('scenic-spots').appendChild(b);
  }

  function drawFullMap(){
    $('map-level').textContent=floors[level].label;
    const roof=level==='roof'?roofMap:null;
    const plan=$('plan'),width=roof?720:920,height=roof?600:600;
    if(plan.width!==width)plan.width=width;
    if(plan.height!==height)plan.height=height;
    $('map-zoom').hidden=level!=='ground';
    $('map-zoom').textContent=mapZoom?'会場全体':'現在地を拡大';
    if(level==='ground'){
      mapPoint=drawVenueMap(plan,{p,yaw,path,access,coast:coastline,landscape:roofMap,
        places:sitePlaces,goal:path.at(-1),zoom:mapZoom});
    }else{
      mapPoint=null;
      drawMap(plan,path,p[0],p[1],yaw,true,checkpoints.filter(stop=>stop.level===level),destination.id,access,roof);
    }
  }
  function openPanel(map){
    $('atlas').hidden=!map;$('how').hidden=map;
    $('title').textContent=map?'散策マップ':'設定・操作方法';
    if(map){
      $('map-walk').disabled=atGoal();
      refreshAuto();
      drawFullMap();
      $('map-feedback').hidden=true;
    }
    resetInput();setAudioPanel(false);panel.showModal();panel.scrollTop=0;
  }
  for(const [name,i,facing] of places){
    const el=document.createElement('button');
    el.textContent=name;el.onclick=()=>jump(i,facing);
    $('places').appendChild(el);
  }
  for(const place of checkpoints){
    const button=document.createElement('button');
    button.dataset.destination=place.id;
    button.textContent=place.label;
    button.setAttribute('aria-pressed',String(place.id===destination.id));
    button.onclick=()=>selectDestination(place.id);
    $('destinations').appendChild(button);
  }
  const featured=['westgate','fc_pavilion','matsuri_arena','wind_plaza','会場の床と植栽｜静けさの森 池までの散策路','ウォータープラザ｜観覧席・観覧階段'];
  function showPlaces(){
    const query=$('site-query').value.trim().normalize('NFKC').toLowerCase();
    const list=query?sitePlaces.filter(item=>item.name.normalize('NFKC').toLowerCase().includes(query)).slice(0,14)
      :featured.map(id=>siteById.get('site:'+id)).filter(Boolean);
    $('site-results').replaceChildren(...list.map(item=>{
      const option=document.createElement('button');
      option.type='button';option.textContent=item.name;
      option.dataset.destination='site:'+item.id;
      option.setAttribute('aria-pressed',String(option.dataset.destination===destination.id));
      option.onclick=()=>selectDestination(option.dataset.destination);
      return option;
    }));
    $('site-empty').hidden=list.length>0;
  }
  $('site-query').addEventListener('input',showPlaces);
  showPlaces();
  $('map-zoom').onclick=()=>{mapZoom=!mapZoom;drawFullMap()};
  $('plan').onclick=event=>{
    if(!mapPoint)return;
    const plan=$('plan'),box=plan.getBoundingClientRect();
    const point=mapPoint((event.clientX-box.left)*plan.width/box.width,(event.clientY-box.top)*plan.height/box.height);
    const valid=floors.ground.nav.height(...point)>=-9;
    $('map-feedback').hidden=valid;
    if(valid){
      const facing=[point[0]+Math.sin(yaw),point[1]+Math.cos(yaw)];
      selectDestination('map-point',{name:'地図で選んだ地点',point:facing,goal:point});
    }
  };
  $('map-walk').onclick=()=>{
    if(auto.length)stop();
    if(sitting)sit();
    panel.close();startWalk();
  };
  $('map-jump').onclick=jumpToDestination;
  $('map-lap').onclick=$('lap').onclick=startLap;
  $('lap').onpointerup=event=>{
    // Start on release even when the stick suppresses a synthesized click.
    if(event.pointerType==='touch'&&event.isPrimary&&
        event.currentTarget.contains(document.elementFromPoint(event.clientX,event.clientY))){
      lapTouchClick=true;startLap();
    }
  };
  window.addEventListener('pointerdown',()=>{lapTouchClick=false},true);
  $('map-home').onclick=()=>jump(0);
  $('close').onclick=()=>panel.close();
  $('map').onclick=()=>openPanel(true);$('help').onclick=()=>openPanel(false);
  $('auto').onclick=event=>{
    // Stop occupies the lap button's place after a touch release.
    if(lapTouchClick&&event.detail){lapTouchClick=false;return}
    startWalk();
  };
  $('view').onclick=view;$('sit').onclick=sit;
  function refreshSpeedUI(){
    $('run').classList.toggle('on',running);
    $('run').setAttribute('aria-pressed',String(running));
    $('run').querySelector('span').textContent=running?'歩く':'走る';
    $('run').setAttribute('aria-label',running?'歩く':'走る');
    $('sprint').classList.toggle('on',sprinting);
    $('sprint').setAttribute('aria-pressed',String(sprinting));
    $('sprint').setAttribute('aria-label',sprinting?'全速力をオフにする':'全速力');
  }
  $('run').onclick=()=>{
    running=!running;
    if(running)sprinting=false;
    refreshSpeedUI();
  };
  function toggleSprint(){
    sprinting=!sprinting;
    if(sprinting)running=false;
    refreshSpeedUI();
    toast(sprinting?'⚡ 全速力（走るの2倍）':'通常の速度に戻りました');
  }
  $('sprint').onclick=toggleSprint;
  function clearStick(){
    joystick.id=null;joystick.x=joystick.y=0;
    const el=$('stick');
    el.classList.remove('active');
    el.querySelector('span').style.transform='';
  }
  function releaseLook(){
    look.id=null;look.mouse=false;look.justLocked=false;
    if(document.pointerLockElement===canvas){
      try{document.exitPointerLock()}catch{}
    }
  }
  function resetInput(){keys.clear();clearStick();releaseLook()}
  window.onblur=resetInput;
  document.addEventListener('pointerlockchange',()=>{
    if(document.pointerLockElement===canvas){
      if(look.id===null){try{document.exitPointerLock()}catch{}}
      else look.justLocked=true;
    }else{
      look.justLocked=false;
    }
  });
  document.addEventListener('visibilitychange',()=>{
    soundscape.setHidden(document.hidden);
    if(document.hidden)resetInput();
  });
  window.addEventListener('keydown',e=>{
    if(panel.open||e.metaKey||e.altKey||e.ctrlKey)return;
    if(e.code==='Space'&&e.target instanceof HTMLButtonElement)return;
    if(['ArrowUp','ArrowLeft','ArrowDown','ArrowRight','Space'].includes(e.code))e.preventDefault();
    keys.add(e.code);if(e.repeat)return;
    if(e.code==='KeyE')sit();
    if(e.code==='KeyV')view();
    if(e.code==='KeyM')openPanel(true);
    if(e.code==='Space')startWalk();
    if(e.code==='KeyH')openPanel(false);
    if(e.code==='KeyL')$('names').click();
    if(e.code==='KeyX')toggleSprint();
    if(e.code==='KeyT'){const next=atmosphere.cyclePreset();refreshSkyUI();lightMaps.requestRebake(atmosphere.shadowDirection(),stream.shadowMeshes());toast(next.toast+'（ゆっくり切り替わります）');}
    if(e.code==='KeyF')launchFinale();
    if(e.code==='KeyN')toggleAudio();
  });
  window.addEventListener('keyup',e=>keys.delete(e.code));
  const stick=$('stick');
  function steer(e){
    const b=stick.getBoundingClientRect();
    const x=e.clientX-b.left-b.width/2,dy=e.clientY-b.top-b.height/2;
    const r=b.width*.323,s=Math.max(r,Math.hypot(x,dy));
    joystick.x=x/s;joystick.y=-dy/s;
    stick.querySelector('span').style.transform='translate('+joystick.x*r+'px,'+(-joystick.y*r)+'px)';
  }
  // Prevent iOS Safari back-swipe, rubber-band scroll & long-press callout on stick & canvas
  for(const el of [stick,canvas]){
    el.addEventListener('touchstart',e=>{if(e.cancelable)e.preventDefault()},{passive:false});
    el.addEventListener('touchmove',e=>{if(e.cancelable)e.preventDefault()},{passive:false});
  }
  stick.onpointerdown=e=>{
    e.preventDefault();e.stopPropagation();
    if(joystick.id!==null&&joystick.id!==e.pointerId)return;
    joystick.id=e.pointerId;
    stick.classList.add('active');
    try{stick.setPointerCapture(e.pointerId)}catch{}
    steer(e);
  };
  stick.onpointerup=e=>{if(e.pointerId===joystick.id)clearStick()};
  stick.onlostpointercapture=e=>{if(e.pointerId===joystick.id)clearStick()};
  stick.onpointercancel=e=>{if(e.pointerId===joystick.id)clearStick()};
  canvas.onpointerdown=e=>{
    if(look.id!==null||e.button===2||e.pointerId===joystick.id)return;
    look.id=e.pointerId;look.x=e.clientX;look.y=e.clientY;
    look.mouse=e.pointerType==='mouse';
    if(look.mouse){
      // Lock pointer while dragging with mouse so turning never hits the screen edge.
      if(canvas.requestPointerLock){
        try{Promise.resolve(canvas.requestPointerLock()).catch(()=>{})}catch{}
      }
    }else{
      try{canvas.setPointerCapture(e.pointerId)}catch{}
    }
  };
  function onLookMove(e){
    if(look.id===null)return;
    if(!look.mouse&&e.pointerId!==look.id)return;
    if(look.mouse&&document.pointerLockElement===canvas){
      const dx=e.movementX||0,dy=e.movementY||0;
      if(look.justLocked){
        look.justLocked=false;
        if(Math.abs(dx)>120||Math.abs(dy)>120)return;
      }
      lookAround(clamp(dx,-180,180),clamp(dy,-180,180));
    }else{
      lookAround(e.clientX-look.x,e.clientY-look.y);
      look.x=e.clientX;look.y=e.clientY;
    }
  }
  window.addEventListener('pointermove',e=>{
    if(e.pointerId===joystick.id)steer(e);
    if(look.id!==null&&(look.mouse||e.pointerId===look.id))onLookMove(e);
  });
  window.addEventListener('pointerup',e=>{
    if(e.pointerId===joystick.id)clearStick();
    if(look.id===e.pointerId||(look.mouse&&look.id!==null))releaseLook();
  });
  window.addEventListener('mouseup',()=>{if(look.mouse&&look.id!==null)releaseLook()});
  window.addEventListener('pointercancel',e=>{
    if(e.pointerId===joystick.id)clearStick();
    if(look.id===e.pointerId)releaseLook();
  });
  // Safety net for mobile browsers that occasionally drop pointerup/lostpointercapture
  window.addEventListener('touchend',e=>{
    if(e.touches.length===0){
      if(joystick.id!==null)clearStick();
      if(!look.mouse&&look.id!==null)releaseLook();
    }
  },{passive:true});
  window.addEventListener('touchcancel',e=>{
    if(e.touches.length===0){
      if(joystick.id!==null)clearStick();
      if(!look.mouse&&look.id!==null)releaseLook();
    }
  },{passive:true});
  canvas.onlostpointercapture=e=>{if(!look.mouse&&e.pointerId===look.id)look.id=null};
  canvas.oncontextmenu=e=>e.preventDefault();
  const key=(...codes)=>+codes.some(k=>keys.has(k));
  function advance(dt,now){
    let x=joystick.x+key('KeyD','ArrowRight')-key('KeyA','ArrowLeft');
    let f=joystick.y+key('KeyW','ArrowUp')-key('KeyS','ArrowDown');
    const power=Math.hypot(x,f),boost=running||key('ShiftLeft','ShiftRight');
    if(power>.13&&auto.length)stop();
    if(sitting){walking=0;return}
    if(key('KeyQ'))yaw-=dt*1.85;
    if(key('KeyR'))yaw+=dt*1.85;
    const before=p;
    const speed=level==='stairs'
      ?(sprinting?STAIR_SPRINT:(boost?STAIR_DASH:STAIR_WALK))
      :(sprinting?SPRINT:(boost?DASH:WALK));
    if(auto.length){
      let budget=dt*speed;
      while(auto.length&&budget>0){
        const to=auto[0],d=distance(p,to);
        if(d<.00001){auto.shift();continue}
        const amount=Math.min(budget,d,.35);
        const point=[p[0]+(to[0]-p[0])*amount/d,p[1]+(to[1]-p[1])*amount/d];
        if(!move(point,to.enter??null)){stop();toast('道がふさがれています。地図から移動できます');break}
        budget-=amount;
        if(lap)lap.remaining-=amount;
        if(d-amount<.0001)auto.shift();
      }
      if(!auto.length&&lap){
        stop();toast('大屋根リングを一周しました');
      }else if(!auto.length){
        refreshAuto();
        if(atGoal(.45)){
          yaw=heading(p,destination.facing);
          body=yaw;pitch=destination.pitch??.08;
          toast(destination.label+'に到着しました');
        }
      }
    }else if(power>.13){
      const total=dt*speed/Math.max(1,power);
      const subSteps=Math.max(1,Math.ceil(total/.35));
      const stepAmt=total/subSteps;
      const vx=(Math.sin(yaw)*f+Math.cos(yaw)*x)*stepAmt;
      const vn=(Math.cos(yaw)*f-Math.sin(yaw)*x)*stepAmt;
      for(let s=0;s<subSteps;s++){
        let moved=false;
        for(const q of [[p[0]+vx,p[1]+vn],[p[0]+vx,p[1]],[p[0],p[1]+vn]]){
          if(distance(q,p)>.00001&&move(q)){moved=true;break}
        }
        if(!moved)break;
      }
      if(distance(p,before)<.35*Math.hypot(vx*subSteps,vn*subSteps)&&now>blockedAt){
        toast('ここから先は通れません');blockedAt=now+3500;
      }
    }
    walking=distance(before,p)/Math.max(.001,dt);
    if(walking>.05){
      const goal=heading(before,p);
      body+=turn(body,goal)*(1-Math.exp(-dt*15));
      if(auto.length&&now>holdLook&&look.id===null)yaw+=turn(yaw,goal)*(1-Math.exp(-dt*3.6));
    }
  }

  const aim=new T.Vector3();
  function cameraPose(dt){
    const floor=floors[level].nav;
    const groundH=sitting?seat[2]:floor.height(...p);
    y+=(groundH-y)*(1-Math.exp(-dt*21));
    actor.root.position.set(p[0],y,-p[1]);actor.root.rotation.y=Math.PI-body;
    actor.root.visible=!firstPerson;
    actor.update(dt,Math.min(walking,DASH*1.25)*.54,sitting);
    const fx=Math.sin(yaw),fn=Math.cos(yaw);
    const reach=firstPerson?0:(sitting?3.0:innerHeight>innerWidth?5.4:4.75);
    let radius=reach;
    // Pull the chase camera in before a wall or a timber post crosses the view.
    for(let d=sitting?.85:.43;d<reach;d+=.13){
      const behind=floor.height(p[0]-d*fx,p[1]-d*fn);
      if(behind< -9||level==='stairs'&&behind>groundH+1.03){radius=Math.max(.02,d-.32);break}
    }
    if(radius<1.12)actor.root.visible=false;
    const eyeHeight=firstPerson||!actor.root.visible?(sitting?1.17:1.61):(sitting?1.03:1.28);
    const len=radius*Math.cos(pitch);
    camera.position.set(p[0]-fx*len,y+eyeHeight+radius*Math.sin(pitch),-p[1]+fn*len);
    if(camera.position.y<y+.32)camera.position.y=y+.32;
    aim.set(p[0]+fx*Math.cos(pitch),y+eyeHeight-Math.sin(pitch),-p[1]-fn*Math.cos(pitch));
    camera.lookAt(aim);camera.updateMatrixWorld();skybox.position.copy(camera.position);
    boundary.update(p);
    stream.update(p,yaw,performance.now());
  }
  // Short wayfinding strokes sit on the ground ahead of the player.
  const trail=new T.Group();
  const outline=new T.Shape();
  outline.moveTo(-.35,-.09);outline.lineTo(0,.16);outline.lineTo(.35,-.09);
  outline.lineTo(.35,.055);outline.lineTo(0,.33);outline.lineTo(-.35,.055);outline.closePath();
  const arrowGeo=new T.ShapeGeometry(outline);arrowGeo.rotateX(-Math.PI/2);
  const arrows=new T.MeshBasicMaterial({color:0x0089be,transparent:true,opacity:.82,side:T.DoubleSide,polygonOffset:true,polygonOffsetFactor:-4,polygonOffsetUnits:-4});
  for(let i=0;i<12;i++)trail.add(new T.Mesh(arrowGeo,arrows));
  scene.add(trail);
  function updateGuide(){
    trail.visible=!sitting&&near.d<6&&!seatNear();
    if(!trail.visible)return;
    const first=Math.ceil((near.along+3)/3)*3;
    trail.children.forEach((arrow,i)=>{
      const mark=first+3*i;
      const index=nav.metres.findIndex(m=>m>mark);
      arrow.visible=index>0;
      if(!arrow.visible)return;
      const a=path[index-1],b=path[index];
      const mix=(mark-nav.metres[index-1])/(nav.metres[index]-nav.metres[index-1]);
      const e=a[0]+(b[0]-a[0])*mix,n=a[1]+(b[1]-a[1])*mix;
      arrow.position.set(e,nav.height(e,n)+.054,-n);
      arrow.rotation.y=-heading(a,b);
    });
  }
  const marker=$('marker');
  let areaName='';
  function hud(now){
    near=nav.project(p);
    updateGuide();
    const ring=ringNav.project(p);
    const entry=entranceNav.project(p);
    const branch=entry.i>13 && (entry.d+2<ring.d || (p[1]<81 && p[0]>392 && p[0]<467));
    const markers=guide.waypoints??[];
    const next=markers.find(([i])=>nav.metres[i]>near.along+2)??[path.length-1,guide.label];
    const stage=ring.i<4?0:ring.i<10?1:ring.i<=19?2:ring.i<33?3:4;
    const local=extraDestinations.filter(d=>distance(p,d.path.at(-1))<12)
      .sort((a,b)=>distance(p,a.path.at(-1))-distance(p,b.path.at(-1)))[0];
    let name=stages[stage];
    if(branch)name=p[1]<61?'住友館 正面入口':'住友館前広場';
    if(p[1]>135&&p[0]<455&&p[0]>305)name='北側の園路';
    if(Math.hypot(...p)<299&&p[0]<310)name='光の広場';
    if(local)name=local.label;
    if(distance(p,groundStairs.center)<10)name='大屋根リング 東階段口';
    if(level==='ground'&&Math.min(ring.d,entry.d)>45){
      const nearby=sitePlaces.filter(place=>distance(p,place.point)<29)
        .sort((a,b)=>distance(p,a.point)-distance(p,b.point))[0];
      name=nearby?.name??(Math.abs(Math.hypot(...p)-323)<19?'大屋根リング下':'会場の屋外園路');
    }
    if(level==='ground'&&destination.site&&atGoal())name=destination.label;
    if(level==='stairs')name='大屋根リング 東階段';
    if(level==='roof'){
      const sector=(Math.floor((Math.atan2(p[1],p[0])+Math.PI/4)/(Math.PI/2))+4)%4;
      name='大屋根リング 屋上 '+['東側','北側','西側','南側'][sector];
    }
    if(name!==areaName){areaName=name;$('location').textContent=name;$('location').title=name;}
    const bench=seatNear();
    $('sit').hidden=!sitting&&!bench;
    $('sit').querySelector('span').textContent=sitting?'立ち上がる':'座る';
    $('auto').hidden=sitting||(!auto.length&&atGoal());
    $('lap').hidden=level!=='roof'||!!lap;
    drawMap($('radar'),path,p[0],p[1],yaw,false,[],guide===destination?destination.id:undefined,access,level==='roof'?roofMap:null);
    const target=path[next[0]];
    marker.hidden=sitting||!!bench||(!lap&&atGoal());
    if(!marker.hidden){
      $('target').textContent=lap?'一周まで残り':next[1];
      $('metres').textContent=Math.round(lap?Math.max(0,lap.remaining):Math.max(distance(p,target),nav.metres[next[0]]-near.along))+'m';
    }
    labels(camera,p);
  }

  let simTime=0,shadowPulse=0;
  function renderWorld(dt,forceReflect=false){
    simTime+=dt;
    const movingTime=atmosphere.update(dt);
    const atm=atmosphere.state;
    if(movingTime){
      refreshSkyUI();
      shadowPulse+=dt;
      if(shadowPulse>0.42||!atm.transitioning){
        shadowPulse=0;
        lightMaps.requestRebake(atmosphere.shadowDirection(),stream.shadowMeshes());
      }
    }
    lightMaps.stepRebake(stream.shadowMeshes(),forceReflect&&!atm.transitioning);

    fireworks.update(dt,atm.showMix);
    fountain.update(simTime,atm);
    soundscape.update(simTime,camera.position,yaw,level,atm,fountain.state);

    // Sync scene directional & hemisphere lights for actor and auxiliary meshes
    sun.position.copy(atm.lightDir).multiplyScalar(10);
    sun.color.copy(atm.dirColor);
    sun.intensity=atm.dirInt;
    hemi.color.copy(atm.hemiSky);
    hemi.groundColor.copy(atm.hemiGround);
    hemi.intensity=atm.hemiInt;
    renderer.toneMappingExposure=atm.exposure;
    if(ground.userData.island)ground.userData.island.material.color.copy(atm.islandTint);

    // Flags & unlit trim softly tinted at dusk/night, while backlit signs & Info Center glow warmly!
    auxColor.setRGB(
      1.0 - 0.12*atm.sunsetMix - 0.34*atm.nightMix,
      1.0 - 0.28*atm.sunsetMix - 0.42*atm.nightMix,
      1.0 - 0.38*atm.sunsetMix - 0.48*atm.nightMix
    );
    for(const m of auxMaterials)m.color.copy(auxColor);
    const signGlow=1.0+0.24*atm.nightMix+0.08*atm.twilightMix;
    auxSignColor.setRGB(
      signGlow*(1.0+0.04*atm.sunsetMix),
      signGlow*(1.0-0.06*atm.sunsetMix-0.02*atm.nightMix),
      signGlow*(1.0-0.12*atm.sunsetMix-0.08*atm.nightMix)
    );
    for(const m of auxSignMaterials)m.color.copy(auxSignColor);

    const useLinear=postBloom.enabled;
    nightLights.update(simTime,atm,renderer,useLinear);
    skybox.applyAtmosphere(atm,simTime,fireworks.flashes,useLinear);
    mat.applyAtmosphere(atm,simTime,fireworks.flashes,fountain.state,useLinear);
    oceanMat.applyAtmosphere(atm,simTime,fireworks.flashes,useLinear);

    const hiddenForReflect=[ground.userData.bay,ground.userData.island,trail,boundary.root,actor.root].filter(Boolean);
    const hiddenForEnv=[trail,boundary.root,actor.root].filter(Boolean);
    envMap.update({
      scene,camera,skybox,venueMat:mat,oceanMat,hiddenNodes:hiddenForEnv,
      clock:atm.clock,storedZones:stream.stats().stored,forceAll:forceReflect,
      isMoving:walking>0.15||joystick.id!==null,
    });
    waterReflect.render({scene,camera,skybox,venueMat:mat,hiddenNodes:hiddenForReflect,level,force:forceReflect});
    postBloom.render(scene,camera,atm);
  }

  // Expose helper for automated visual QA & debugging
  window.expoShow={
    setTime:(id,instant=false)=>chooseTime(id,instant,true),
    setClock:(v)=>{atmosphere.setClock(v);refreshSkyUI();lightMaps.rebakeAll(atmosphere.shadowDirection(),stream.shadowMeshes());},
    triggerFinale:()=>fireworks.triggerFinale(),
    burstShowcaseNow:()=>fireworks.burstShowcaseNow(),
    toggleAudio,
    jumpScenic:(id)=>{const s=scenicSpots.find(x=>x.id===id);if(s)jumpScenic(s);},
    placeAt:(pt,face,pit=0.06,lvl='ground')=>placeAt(pt,face,pit,lvl),
    step:(dt=0.05,forceReflect=true)=>{cameraPose(dt);hud(performance.now());renderWorld(dt,forceReflect);},
    state:()=>({preset:atmosphere.state.presetId,clock:atmosphere.state.clock,transitioning:atmosphere.state.transitioning,
      audio:soundscape.isEnabled(),bgmVolume:soundscape.getBgmVolume(),sfxVolume:soundscape.getSfxVolume(),
      bloom:postBloom.enabled,reflect:mat.uniforms.uReflectEnabled.value>0.5,
      envMap:envMap.isEnabled(),
      running,sprinting,p:[...p],level,yaw,pitch,tiles:stream.stats()}),
  };

  let last=performance.now(),lastUI=-1000,elapsed=0,frames=0,downgrades=0;
  function loop(now){
    const rawDt=(now-last)/1000;
    const dt=clamp(rawDt,.0001,.1);last=now;
    if(!panel.open&&!document.hidden){
      advance(dt,now);cameraPose(dt);
      if(now-lastUI>42){hud(now);lastUI=now}
      renderWorld(dt,false);
      elapsed+=Math.min(Math.max(rawDt,0),1);frames++;
      if(elapsed>2){
        if(frames/elapsed<(touch?22:26)){
          if(ratio>(touch?.78:.90)){
            ratio*=.82;renderer.setPixelRatio(ratio);renderer.setSize(innerWidth,innerHeight,false);
            postBloom.resize(renderer.domElement.width,renderer.domElement.height);
          }else if(downgrades===0){
            waterReflect.downgrade();waterReflect.resize(innerWidth,innerHeight);downgrades++;
          }else if(downgrades===1){
            envMap.downgrade();downgrades++;
          }else if(downgrades===2){
            postBloom.downgrade();downgrades++;
          }else if(downgrades===3){
            waterReflect.downgrade();envMap.downgrade();postBloom.downgrade();downgrades++;
          }
        }
        elapsed=0;frames=0;
      }
    }
    requestAnimationFrame(loop);
  }
  canvas.addEventListener('webglcontextlost',e=>{e.preventDefault();fail('WebGL context lost')});
  $('hud').hidden=false;refreshAuto();refreshSkyUI();refreshAudioUI();cameraPose(.02);hud(0);renderWorld(.02,true);
  $('loading').hidden=true;requestAnimationFrame(loop);
}
boot().catch(fail);
