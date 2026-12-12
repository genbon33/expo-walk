import {distance} from './navigation.js?v=whole-venue';

const mapNames=[
  ['westgate','西ゲート'],['east_gate','東ゲート'],['fc_pavilion','未来の都市'],
  ['matsuri_arena','Matsuri'],['wind_plaza','風の広場'],['sumitomo','住友館'],
  ['ntt','NTT'],['wasse_exhibition','WASSE']
];

export function drawVenueMap(canvas,{p,yaw,path,access,coast,landscape,places,goal,zoom}){
  const ctx=canvas.getContext('2d'),{width:w,height:h}=canvas;
  const west=Math.min(-910,p[0]-45,goal[0]-45),east=Math.max(644,p[0]+45,goal[0]+45);
  const south=Math.min(-359,p[1]-45,goal[1]-45),north=Math.max(787,p[1]+45,goal[1]+45);
  const s=zoom?h/300:Math.min((w-75)/(east-west),(h-62)/(north-south));
  const e0=zoom?p[0]:(west+east)*.5,n0=zoom?p[1]:(south+north)*.5;
  const X=e=>w/2+(e-e0)*s,Y=n=>h/2+(n0-n)*s;
  const line=points=>{
    ctx.beginPath();
    for(let i=0;i<points.length;i++){
      const [e,n]=points[i];
      if(i)ctx.lineTo(X(e),Y(n));else ctx.moveTo(X(e),Y(n));
    }
  };
  function polygon(points,color){line(points);ctx.closePath();ctx.fillStyle=color;ctx.fill()}
  function dot(e,n,r,color,outline){
    ctx.beginPath();ctx.arc(X(e),Y(n),r,0,Math.PI*2);
    ctx.fillStyle=color;ctx.fill();
    if(outline){ctx.strokeStyle=outline;ctx.lineWidth=2.6;ctx.stroke()}
  }
  const occupied=[];
  function label(message,e,n,px=22){
    const x=X(e),y=Y(n);
    ctx.font=`700 ${px}px "Yu Gothic UI",sans-serif`;
    const length=ctx.measureText(message).width/2+5;
    if(x-length<7||x+length>w-7||y<15||y+px>h-5)return;
    if(occupied.some(box=>x+length>box.left&&x-length<box.right&&Math.abs(y-box.y)<px))return;
    occupied.push({left:x-length,right:x+length,y});
    ctx.textAlign='center';ctx.textBaseline='middle';ctx.lineWidth=5;
    ctx.strokeStyle='#fafff8';ctx.strokeText(message,x,y);
    ctx.fillStyle='#173a49';ctx.fillText(message,x,y);
  }
  ctx.clearRect(0,0,w,h);ctx.fillStyle='#a5cbd3';ctx.fillRect(0,0,w,h);
  polygon(coast,'#e4e4cf');
  polygon(landscape.sea,'#a5cbd3');polygon(landscape.plaza,'#a5cbd3');
  polygon(landscape.forest,'#9fbc94');
  ctx.beginPath();ctx.arc(X(0),Y(0),323*s,0,Math.PI*2);
  ctx.strokeStyle='#c5a36c';ctx.lineWidth=33*s;ctx.stroke();
  ctx.strokeStyle='#f3dcac';ctx.lineWidth=29*s;ctx.stroke();
  const layer=access.canvas,span=access.cell*s;
  ctx.save();line(coast);ctx.closePath();ctx.clip();
  ctx.drawImage(layer,X(access.west),Y(access.north),layer.width*span,layer.height*span);
  ctx.restore();
  polygon(landscape.sea,'#a5cbd3');polygon(landscape.plaza,'#a5cbd3');
  // The thin ring outline remains identifiable where the ground and roof overlap.
  ctx.beginPath();ctx.arc(X(0),Y(0),336*s,0,Math.PI*2);
  ctx.strokeStyle='#a87945b6';ctx.lineWidth=2.3;ctx.stroke();
  for(const place of places)dot(...place.point,zoom?2.5:2.6,'#304c53a6');
  ctx.lineCap='round';ctx.lineJoin='round';
  if(path?.length>1){
    line(path);ctx.strokeStyle='white';ctx.lineWidth=8;ctx.stroke();
    ctx.strokeStyle='#067eab';ctx.lineWidth=4.6;ctx.stroke();
  }
  dot(...goal,8,'#146382','#fff');
  const landmarks=zoom?places.filter(a=>distance(a.point,p)<150).sort((a,b)=>distance(a.point,p)-distance(b.point,p)).slice(0,5)
    :mapNames.map(([id,name])=>({name,point:places.find(a=>a.id===id)?.point})).filter(a=>a.point);
  if(!zoom){label('大屋根リング',6,-30,23);label('ウォータープラザ',-55,-205,20)}
  for(const {name,point} of landmarks)label(name,point[0],point[1]-20/s,zoom?18:20);
  ctx.save();ctx.translate(X(p[0]),Y(p[1]));ctx.rotate(yaw);
  ctx.beginPath();ctx.moveTo(0,-15);ctx.lineTo(10,10);ctx.lineTo(0,6);ctx.lineTo(-10,10);ctx.closePath();
  ctx.fillStyle='#e95132';ctx.fill();ctx.strokeStyle='white';ctx.lineWidth=3;ctx.stroke();ctx.restore();
  ctx.fillStyle='#fff';ctx.beginPath();ctx.arc(33,31,17,0,Math.PI*2);ctx.fill();
  ctx.fillStyle='#173a49';ctx.font='700 21px system-ui';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText('N',33,32);
  return (x,y)=>[e0+(x-w*.5)/s,n0-(y-h*.5)/s];
}
