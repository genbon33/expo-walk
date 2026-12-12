import {addSector,decompress} from './venue.js?v=whole-venue';

// Every zone has one distant representation and an independently fetched detailed one.
export async function loadVenueStream(scene,plan,touch){
  const distant=addSector(scene,await decompress(plan.overview.file));
  let offset=0;
  const zones=plan.zones.map(spec=>{
    const low=distant.slice(offset,offset+spec.farCount);
    offset+=spec.farCount;
    return {...spec,low,near:null,pending:null,needed:false,used:0,retryAt:0};
  });
  if(offset!==distant.length)throw Error('会場の区画データが一致しません');
  const tile=plan.tileMetres,loadRadius=touch?79:112;
  const workers=touch?2:4,cacheBytes=(touch?15:31)*1024*1024;
  let wanted=[],lastUpdate=-Infinity,material,working=0,bytes=0;

  function apply(zone){
    const close=zone.needed&&zone.near;
    for(const mesh of zone.low)mesh.visible=!close;
    for(const mesh of zone.near??[])mesh.visible=!!close;
  }
  function release(zone){
    for(const mesh of zone.near){scene.remove(mesh);mesh.geometry.dispose()}
    bytes-=zone.bytes;zone.near=null;
  }
  function prune(){
    if(bytes<=cacheBytes)return;
    const old=zones.filter(z=>z.near&&!z.needed).sort((a,b)=>a.used-b.used);
    for(const zone of old){
      release(zone);
      if(bytes<=cacheBytes)break;
    }
  }
  function load(zone){
    if(zone.near)return Promise.resolve();
    if(zone.pending)return zone.pending.promise;
    const controller=new AbortController();
    working++;
    const promise=decompress(zone.file,controller.signal).then(buffer=>{
      if(controller.signal.aborted)return;
      zone.near=addSector(scene,buffer);
      bytes+=zone.bytes;
      if(material)for(const mesh of zone.near)mesh.material=material;
      apply(zone);prune();
    }).catch(error=>{
      if(error.name!=='AbortError'&&!controller.signal.aborted){
        zone.retryAt=performance.now()+4500;
        console.warn('会場の詳細を再試行します',zone.file,error.message);
      }
    }).finally(()=>{
      zone.pending=null;working--;
      fillQueue();
    });
    zone.pending={controller,promise};
    return promise;
  }
  function fillQueue(){
    for(const zone of wanted){
      if(working>=workers)break;
      if(!zone.near&&!zone.pending&&performance.now()>=zone.retryAt)load(zone);
    }
  }
  const distance=(z,e,n)=>Math.hypot(Math.max(0,z.e*tile-e,e-(z.e+1)*tile),
    Math.max(0,z.n*tile-n,n-(z.n+1)*tile));
  function update(p,yaw,now,force=false){
    if(!force&&now-lastUpdate<170)return;
    lastUpdate=now;
    const [e,n]=p,futureE=e+Math.sin(yaw)*27,futureN=n+Math.cos(yaw)*27;
    const candidates=zones.map(z=>({z,d:distance(z,e,n),ahead:distance(z,futureE,futureN)}))
      .filter(({z,d,ahead})=>d<loadRadius+(z.near?16:0)||ahead<loadRadius-9)
      .sort((a,b)=>Math.min(a.d,a.ahead+22)-Math.min(b.d,b.ahead+22));
    wanted=[];
    let weight=0;
    for(const {z,d} of candidates){
      if(weight+z.bytes>cacheBytes&&d>13)continue;
      weight+=z.bytes;wanted.push(z);
    }
    const keep=new Set(wanted);
    for(const z of zones){
      z.needed=keep.has(z);
      if(z.needed)z.used=now;
      else if(z.pending&&distance(z,e,n)>loadRadius+60)z.pending.controller.abort();
      apply(z);
    }
    prune();fillQueue();
  }
  async function start(p){
    const nearby=zones.filter(z=>distance(z,...p)<6).sort((a,b)=>distance(a,...p)-distance(b,...p)).slice(0,2);
    for(const z of nearby)z.needed=true;
    await Promise.all(nearby.map(load));
  }
  return {
    distant,start,update,
    shadowMeshes:()=>zones.flatMap(z=>z.needed&&z.near?z.near:z.low),
    shade(value){
      material=value;
      for(const z of zones)for(const mesh of [...z.low,...(z.near??[])])mesh.material=value;
    },
    stats:()=>({total:zones.length,loading:working,stored:zones.filter(z=>z.near).length,
      visible:zones.filter(z=>z.near&&z.needed).length,nearBytes:bytes,overviewBytes:plan.overview.bytes}),
  };
}
