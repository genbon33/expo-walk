// EastGateInformation/east_info_{shell,site}.py and 41 window quads from the venue mesh.
// Surfaces sit just outside quantised district geometry. Reflected scenery is illustrative.
const panes = [[505.953,79.195,0.071,506.652,80.093,4.54],[505.072,78.062,0.079,505.893,79.116,4.54],[507.053,81.052,0.082,507.744,83.064,3.509],[506.812,80.347,0.064,507.033,80.993,4.54],[507.756,83.199,0.125,507.756,85.022,3.552],[507.756,85.291,0.113,507.756,85.912,4.54],[507.024,88.24,0.111,506.815,88.849,4.54],[507.411,87.112,0.118,507.055,88.149,4.54],[507.737,86.16,0.118,507.443,87.019,4.54],[505.82,90.182,0.111,505.026,91.204,4.54],[506.679,89.078,0.111,505.865,90.125,4.54],[504.82,91.393,0.111,503.711,92.119,4.54],[503.651,92.158,0.111,502.567,92.867,4.54],[502.269,92.999,0.127,500.984,93.324,4.54],[500.914,93.342,0.127,499.659,93.66,4.54],[499.349,93.682,0.157,498.029,93.573,4.54],[497.957,93.567,0.157,496.667,93.46,4.54],[496.381,93.384,0.157,495.168,92.852,4.54],[495.102,92.823,0.157,493.917,92.302,4.54],[493.692,92.162,0.169,492.717,91.263,4.54],[492.664,91.214,0.169,491.711,90.337,4.54],[491.553,90.173,3.78,490.222,87.711,4.54],[491.5,90.077,0.165,490.273,87.809,3.593],[490.108,87.358,0.134,489.889,86.05,4.54],[489.878,85.979,0.134,489.664,84.701,4.54],[489.663,84.515,0.134,489.881,83.207,4.54],[489.893,83.136,0.134,490.106,81.858,4.54],[490.253,81.435,0.111,490.884,80.269,4.54],[490.918,80.205,0.111,491.534,79.066,4.54],[492.311,78.316,0.109,493.686,77.049,3.536],[491.666,78.91,0.099,492.201,78.418,4.54],[493.86,76.928,0.109,495.443,76.233,3.536],[495.54,76.191,0.094,496.425,75.802,4.54],[498.825,75.567,0.094,499.438,75.516,4.54],[497.622,75.667,0.094,498.742,75.574,4.54],[496.656,75.747,0.094,497.547,75.673,4.54],[501.207,75.938,0.086,502.295,76.214,4.54],[499.839,75.591,0.086,501.096,75.91,4.54],[504.287,77.464,0.086,504.882,77.852,4.54],[503.264,76.795,0.086,504.21,77.413,4.54],[502.482,76.283,0.086,503.194,76.749,4.54]];
export function addInfoDetail(T, scene) {
  const root = new T.Group();
  root.name = '東ゲート広場案内所｜ガラス・日英案内と誘導板';
  scene.add(root);
  const E=498.76443, N=84.60282;
  function surface(w,h,draw){
    const c=document.createElement('canvas'); c.width=w;c.height=h;
    draw(c.getContext('2d'),w,h);
    const map=new T.CanvasTexture(c);
    map.colorSpace=T.SRGBColorSpace;map.anisotropy=4;
    return new T.MeshBasicMaterial({map,side:T.DoubleSide,alphaTest:.32});
  }
  function sheet(material,rows){
    const points=[],uv=[],indices=[];
    for(const [a,b,z,h] of rows){
      const i=points.length/3;
      points.push(a[0],z,-a[1], b[0],z,-b[1], b[0],h,-b[1],a[0],h,-a[1]);
      uv.push(0,0,1,0,1,1,0,1);indices.push(i,i+1,i+2,i,i+2,i+3);
    }
    const g=new T.BufferGeometry();
    g.setAttribute('position',new T.Float32BufferAttribute(points,3));
    g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
    g.setIndex(indices); root.add(new T.Mesh(g,material));
  }
  const glass=surface(256,768,(ctx,w,h)=>{
    const sky=ctx.createLinearGradient(0,0,0,h);
    for(const [y,col] of [[0,'#203038'],[.17,'#415359'],[.49,'#779599'],[.62,'#8ea4a4'],[.624,'#586e69'],[.73,'#485651'],[.741,'#637577'],[1,'#455154']])sky.addColorStop(y,col);
    ctx.fillStyle=sky;ctx.fillRect(0,0,w,h);
    for(let i=0;i<4;i++){
      const x=i*66;ctx.fillStyle='rgba(210,180,133,.15)';ctx.fillRect(x,62,61,h-62);
      ctx.fillStyle='rgba(26,36,39,.31)';ctx.fillRect(x,62,3,h-62);
    }
    ctx.fillStyle='rgba(240,250,255,.065)';ctx.beginPath();ctx.moveTo(149,0);ctx.lineTo(213,0);ctx.lineTo(56,h);ctx.lineTo(0,h);ctx.fill();
    ctx.strokeStyle='#212c31';ctx.lineWidth=12;ctx.strokeRect(0,0,w,h);
    ctx.strokeStyle='#829091';ctx.lineWidth=2;ctx.strokeRect(7,7,w-14,h-14);
    for(let i=0;i<7;i++){
      ctx.fillStyle=['#db494b','#faf9ee','#1865ba','#ebf3ef'][i%4];
      ctx.beginPath();ctx.ellipse(25+i*34,570+11*Math.sin(i*2.2),7,6.5,0,0,Math.PI*2);ctx.fill();
    }
  });
  sheet(glass,panes.map(([x,y,z,u,v,h])=>{
    const f=.024/Math.hypot(v-y,u-x),dx=(v-y)*f,dy=(x-u)*f;
    return [[x+dx,y+dy],[u+dx,v+dy],z,h];
  }));
  function fascia(angle,width,paint){
    const radius=10.071;
    const g=new T.CylinderGeometry(radius,radius,.628,Math.max(6,Math.ceil(width*8)),1,true,angle+Math.PI/2-width/(2*radius),width/radius);
    const obj=new T.Mesh(g,surface(width>1?1536:192,192,paint));
    obj.position.set(E,4.936,-N);root.add(obj);
  }
  function icon(ctx,x,y,r){
    ctx.fillStyle='#ffffff';ctx.beginPath();ctx.arc(x,y,r,0,Math.PI*2);ctx.fill();
    ctx.fillStyle='#20272b';ctx.font='bold '+Math.round(r*1.9)+'px Georgia,serif';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText('i',x,y+4);
  }
  const front=Math.atan2(93.4387-N,503.54276-E)+Math.PI/2;
  fascia(front+.65/10.04,5.36,(ctx,w,h)=>{

    ctx.fillStyle='white';ctx.textBaseline='middle';ctx.textAlign='center';

    // Draw in pixels to avoid subpixel font rounding.
    ctx.setTransform(1,0,0,1,0,0);ctx.font='600 98px "Yu Gothic",sans-serif';
    ctx.fillText('案 内 所',1.40*w/5.36,91,304);
    ctx.font='500 90px "Segoe UI",sans-serif';ctx.fillText('Information Center',3.865*w/5.36,92,800);
    icon(ctx,.36*w/5.36,88,75);
  });
  for(const offset of [40.86,-90])fascia(front+offset*Math.PI/180,.628,ctx=>icon(ctx,96,88,73));
  const board=surface(256,896,(ctx,w,h)=>{
    ctx.fillStyle='#f4f5f2';ctx.fillRect(0,0,w,h);
    ctx.textAlign='center';ctx.fillStyle='#171e23';ctx.font='bold 115px sans-serif';ctx.fillText('←',128,94);
    ctx.beginPath();ctx.arc(128,174,57,0,Math.PI*2);ctx.fill();
    ctx.fillStyle='white';ctx.font='bold 104px Georgia,serif';ctx.fillText('i',128,210);
    ctx.fillStyle='#172026';ctx.font='bold 48px "Yu Gothic",sans-serif';
    [...'東ゲート広場案内所'].forEach((s,i)=>ctx.fillText(s==='ー'?'丨':s,152,298+54*i));
    ctx.translate(84,489);ctx.rotate(-Math.PI/2);ctx.font='26px sans-serif';ctx.fillText('Information Center',0,0);ctx.resetTransform();
    ctx.font='bold 31px sans-serif';ctx.fillText('15 m',128,853);
  });
  sheet(board,[[[473.715,88.843],[473.19,88.621],.276,2.326]]);
  const display=surface(256,512,(ctx,w,h)=>{
    ctx.fillStyle='#115798';ctx.fillRect(0,0,w,h);icon(ctx,128,131,57);
    ctx.fillStyle='#fff';ctx.textAlign='center';ctx.font='600 42px "Yu Gothic",sans-serif';ctx.fillText('案内所',128,253);
    ctx.font='21px sans-serif';ctx.fillText('Information Center',128,289);
  });
  sheet(display,[[[488.418,86.833],[488.007,86.088],.803,2.643]]);
  return root;
}