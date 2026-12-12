// ENU anchors from the Blender exterior model. Keep labels attached to their own rooflines.
const sites=[
  ['東ゲート広場案内所',498.77,84.61,5.9,116],
  ['住友館',416.98,34.71,17.3,135],
  ['電力館',368.82,30.42,17.44,139],
  ['NTTパビリオン',407.24,174.99,12.91,157],
  ['大阪ヘルスケアパビリオン',341.21,172.20,18.68,163],
  ['ポップアップステージ 東外',386.80,93.98,7.67,104],
  ['大屋根リング',313,108,19.8,242],
  ['東ゲート',555.48,146.34,9.2,166],
  ['アイルランド館',255.85,123.87,12.02,88],
  ['マレーシア館',218.28,127.52,15.12,110],
  ['ポップアップステージ 東内',268.75,59.37,7.94,75],
  ['アメリカ館',183.59,32.08,17.08,112],
  ['フランス館',217.71,14.35,15.28,104]
];
export function landmarks(T,places=[]){
  const layer=document.getElementById('labels'),control=document.getElementById('names');
  const headings=new Map([['westgate',7.5],['fc_pavilion',11],['matsuri_arena',9],
    ['wind_plaza',5.5],['gundam_pavilion',12],['wasse_exhibition',9],['pasona_pavilion',11],
    ['ウォータープラザ｜観覧席・観覧階段',4.3],['会場の床と植栽｜静けさの森 池までの散策路',4.8]]);
  const added=places.filter(p=>headings.has(p.id)).map(p=>[p.name,...p.point,headings.get(p.id),83]);
  const labels=[...sites,...added].map(([name,e,n,z,range],i)=>{
    const el=document.createElement('div');el.className='landmark';
    el.textContent=name;layer.append(el);
    return {el,e,n,z,range,local:i<sites.length,pt:new T.Vector3(e,z,-n)};
  });
  const q=new T.Vector3();
  const hud=['map','marker'].map(id=>document.getElementById(id)).concat(document.querySelector('header'),document.querySelector('.tools'));
  let enabled=true;
  control.onclick=()=>{enabled=!enabled;control.setAttribute('aria-pressed',String(enabled));layer.hidden=!enabled};
  const measure=document.createElement('canvas').getContext('2d');
  return function update(camera,p){
    if(!enabled)return;
    const w=innerWidth,h=innerHeight,small=w<650||h<490;
    const boxes=hud.filter(el=>!el.hidden).map(el=>el.getBoundingClientRect());
    const candidates=[];
    // Reject roof markers behind the curved stage, info centre, or a nearer pavilion.
    const covers=[[386.8,94,5.6,7.7],[498.77,84.61,9.6,5.9],[417,35,21,16],[369,30,20,16],[407,175,21,12],[341,172,25,17]];
    const ox=camera.position.x,on=-camera.position.z;
    function behind(a){
      const dx=a.e-ox,dn=a.n-on;
      for(const [e,n,r,z] of covers){
        const f=((e-ox)*dx+(n-on)*dn)/(dx*dx+dn*dn);
        if(f<=0||f>=.97)continue;
        const lateral=Math.hypot(ox+dx*f-e,on+dn*f-n);
        if(lateral<r && camera.position.y+(a.z-camera.position.y)*f < z*(1-.30*(lateral/r)**2)+.5)return true;
      }
      return false;
    }
    for(const a of labels){
      a.el.hidden=true;
      const d=Math.hypot(a.e-p[0],a.n-p[1]);
      if(d>a.range||d<8||behind(a))continue;
      if(a.e===313&&Math.hypot(...p)<339)continue;
      if(a.local&&a.e<280&&Math.hypot(...p)>339)continue;
      q.copy(a.pt).project(camera);
      if(q.z>1||q.z<0||Math.abs(q.x)>1||q.y<-.42||q.y>.92)continue;
      candidates.push({a,d,x:(q.x*.5+.5)*w,y:(.5-.5*q.y)*h});
    }
    candidates.sort((a,b)=>a.d-b.d);
    let count=0;
    measure.font='bold '+(small?12:14)+'px "Yu Gothic UI",sans-serif';
    for(const {a,d,x,y} of candidates){
      const width=measure.measureText(a.el.textContent).width+29;
      const cx=Math.min(w-9-width/2,Math.max(9+width/2,x));
      if(Math.abs(cx-x)>width*.43)continue;
      for(const lift of [19,55,91]){
        const bottom=y-lift,top=bottom-30,left=cx-width/2,right=left+width;
        if(top<10||boxes.some(b=>b.left<right+6&&b.right>left-6&&b.bottom>top-6&&b.top<bottom+8))continue;
        boxes.push({left,right,top,bottom});
        a.el.hidden=false;
        a.el.style.cssText='left:'+cx+'px;top:'+bottom+'px;--stem:'+lift+'px;--tip:'+(x-cx)+'px';
        count++;break;
      }
      if(count>=(small?3:5))break;
    }
  };
}
