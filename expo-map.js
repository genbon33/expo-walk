import {isWalkable,canStep} from './navigation.js?v=whole-venue';

const inaccessible=[174,87,47,52];
const accessible=[29,120,105,105];
const roofAccessible=[18,133,104,167];
const boundary=[158,63,18,222];
const outsideFill=`rgba(${inaccessible[0]},${inaccessible[1]},${inaccessible[2]},${inaccessible[3]/255})`;

// Draw from the same quarter-metre cells used by movement, including curbs.
export function makeWalkabilityLayer(elevations,{width,height,minE,maxN,cell=.25},opening,stride=1){
  const canvas=document.createElement('canvas');
  canvas.width=Math.ceil(width/stride);canvas.height=Math.ceil(height/stride);
  const ctx=canvas.getContext('2d');
  const image=ctx.createImageData(canvas.width,canvas.height);
  for(let j=0;j<height;j+=stride){
    for(let i=0;i<width;i+=stride){
      const id=j*width+i,at=(j/stride*canvas.width+i/stride)*4,value=elevations[id];
      let color=inaccessible;
      if(isWalkable(value)){
        const e=minE+i*cell,n=maxN-j*cell;
        const edge=Math.min(i,j,width-1-i,height-1-j)===0 ||
          (!canStep(value,elevations[id-1])&&!opening?.(e,n,e-cell,n)) ||
          (!canStep(value,elevations[id+1])&&!opening?.(e,n,e+cell,n)) ||
          (!canStep(value,elevations[id-width])&&!opening?.(e,n,e,n+cell)) ||
          (!canStep(value,elevations[id+width])&&!opening?.(e,n,e,n-cell));
        color=edge?boundary:(stride>1?roofAccessible:accessible);
      }
      image.data[at]=color[0];image.data[at+1]=color[1];
      image.data[at+2]=color[2];image.data[at+3]=color[3];
    }
  }
  ctx.putImageData(image,0,0);
  // The points stored in the height grid sit at cell centres.
  const step=cell*stride;
  return {canvas,cell:step,west:minE-step/2,north:maxN+step/2};
}

// Venue-local east/north metres, projected with north always up.
export function drawMap(canvas, path, x, n, yaw, full, destinations=[], selected, access, roof) {
  if (!path?.length) return;
  const ctx = canvas.getContext('2d');
  const {width: w, height: h} = canvas;
  const s = full ? (roof?h/795:w/473) : w/96;
  const east = full ? (roof?0:390) : x;
  const north = full ? (roof?0:95) : n;
  const X = e => w/2 + (e-east)*s;
  const Y = a => h/2 + (north-a)*s;
  const blue = '#087eaa', ink = '#123749', paper = '#ffffff';
  const tau = 2*Math.PI;
  const finish = (color, edge, weight) => {
    if (color) {ctx.fillStyle=color; ctx.fill();}
    if (edge) {ctx.strokeStyle=edge; ctx.lineWidth=weight; ctx.stroke();}
  };
  function oval(e,a,rx,ry,color,tilt=0) {
    ctx.beginPath();
    ctx.ellipse(X(e),Y(a),s*rx,s*ry,tilt,0,tau);
    finish(color);
  }
  function dot(u,v,r,color,edge,line) {
    ctx.beginPath(); ctx.arc(u,v,r,0,tau); finish(color,edge,line);
  }
  function block(e,a,width,depth,angle=0,round=3,tint='#c1d5ce') {
    ctx.save();
    ctx.translate(X(e),Y(a)); ctx.rotate(angle);
    const bw=width*s, bh=depth*s, r=Math.min(round*s,bw/2,bh/2);
    ctx.beginPath(); ctx.roundRect(-bw/2,-bh/2,bw,bh,r);
    finish(tint, '#95b5af', full?1.8:3);
    ctx.restore();
  }
  function route(vertices,color,weight) {
    ctx.beginPath(); ctx.moveTo(X(vertices[0][0]),Y(vertices[0][1]));
    for (let i=1;i<vertices.length-1;i++) {
      const [e,a]=vertices[i], [ee,aa]=vertices[i+1];
      ctx.quadraticCurveTo(X(e),Y(a),X((e+ee)/2),Y((a+aa)/2));
    }
    const [e,a]=vertices.at(-1);
    ctx.lineTo(X(e),Y(a)); finish(null,color,weight);
  }
  function word(text,u,v,px,colour=ink) {
    ctx.font='bold '+px+'px "Hiragino Sans","Yu Gothic",sans-serif';
    ctx.textAlign='center';ctx.textBaseline='middle';
    ctx.lineWidth=px*.29;ctx.strokeStyle='#ffffffed';ctx.strokeText(text,u,v);
    ctx.fillStyle=colour;ctx.fillText(text,u,v);
  }
  ctx.save();
  ctx.clearRect(0,0,w,h);
  ctx.lineCap='round';ctx.lineJoin='round';
  if (!full) {ctx.beginPath();ctx.arc(w/2,h/2,w/2,0,tau);ctx.clip();}
  ctx.fillStyle='#d9eade';ctx.fillRect(0,0,w,h);
  if(roof){
    for(const [vertices,fill] of [[roof.sea,'#8fbfc8'],[roof.plaza,'#a6d2d9'],[roof.forest,'#99bc95']]){
      ctx.beginPath();
      vertices.forEach(([e,n],i)=>i?ctx.lineTo(X(e),Y(n)):ctx.moveTo(X(e),Y(n)));
      ctx.closePath();finish(fill);
    }
  }
  const plaza=[[593,167],[530,115],[485,108],[448,105],[397,115],[336,116],[273,89],[239,69]];
  route(plaza, '#eff6ec', 83*s);
  route([[430,125],[402,137],[365,137],[331,151]], '#eff6ec', 25*s);
  route([[188,63],[218,67],[246,81],[282,89],[306,98]], '#e9f4e8', 55*s);
  route([[194,84],[213,101],[250,112],[286,107],[320,99]], '#f7faf4', 22*s);
  route([[193,47],[220,43],[243,43],[270,54],[299,57]], '#f6f9f3', 21*s);
  block(256,124,25,32,.12,3,'#aecbc6');
  block(218,128,31,32,-.27,3,'#adc9b8');
  block(220,14,32,25,.07,3,'#b9cccf');
  block(181,37,40,46,-.05,3,'#becbd5');
  block(269,59,10,13,.10,3,'#c28865');
  route([[444,178],[450,113],[453,67],[439,-35]],'#f8fbf3',25*s);
  route([[547,138],[498,88],[484,22],[475,-50]], '#f8fbf3', 28*s);
  route([[375,167],[392,109],[373,79],[327,57],[274,59]],'#f8fbf3',23*s);
  route([[226,41],[290,30],[356,69],[428,81],[493,82],[564,73]],'#f8fbf3',14*s);
  block(417,35,48,53,.05,4);
  block(386.8,94,11,11,.03,1.5,"#c28865");
  block(416,4,29,8,.05,1.8);
  block(490,-6,30,47,.36);
  block(524,12,37,33,-.24,8);
  block(396,165,22,26,.24,6);
  block(420,165,25,26,-.21,5);
  block(479,190,79,31,-.58);
  block(573,63,51,28,-.67);
  block(555,146,138,16,.68,3,'#8aabb0');
  block(555,146,130,8,.68,1.5,'#d7e4e5');
  oval(367,32,21,24,'#a1bdb6',.35);
  oval(367,34,19,22,'#c7dcd4',.35);
  oval(338,178,39,27,'#a7c8c1',.12);
  oval(335,181,36,24,'#c3d9d4',.12);
  oval(499,84.5,15.3,15.3,'#99bab2');
  oval(499,85.5,13.6,13.6,'#d5e7e0');
  oval(280,22,19,17,'#afe1e2');
  for (const [e,a,rx,ry,t] of [[377,133,14,6,-.47],[405,145,12,4,.13],[418,89,18,6,-.18],
    [455,131,21,5,.56],[462,85,11,6,-.64],[488,70,13,4,.52],[522,77,7,12,.5],
    [508,58,12,5,-.51],[524,111,8,3,.6],[343,83,11,6,-.51],[279,62,10,6,.64],
    [277,146,12,23,-.4],[280,-6,18,6,.23],[296,-24,9,4,.3]]) {
    oval(e,a,rx,ry,'#a2d3a6',t);
    for (let j=-1;j<=1;j++) {
      const u=e+rx*j*.56*Math.cos(t),v=a-rx*j*.56*Math.sin(t);
      oval(u,v,3.1,3.1,'#69af83'); oval(u-.55,v+.6,2.6,2.6,'#83c695');
    }
  }
  // The ring itself and its two covered promenades.
  function ring(radius,weight,color) {
    ctx.beginPath();ctx.arc(X(0),Y(0),radius*s,roof?0:-.8,roof?tau:.44);
    finish(null,color,weight*s);
  }
  ring(323,33,'#fffdf4');ring(323,30,'#d1984a');ring(323,27.9,'#f5ce85');
  ring(322.5,15.2,'#fce6b8');ring(335.1,1.1,'#ffedc6');ring(310.8,1.1,'#ffedc6');
  if (!full&&!roof) {
    for(let i=-26;i<33;i++) {
      const a=i*.021;
      for (const r of [311,333]) dot(X(r*Math.cos(a)),Y(r*Math.sin(a)),2.6,'#c59453');
    }
  }
  if(access){
    const left=X(access.west),top=Y(access.north);
    const width=access.canvas.width*s*access.cell,height=access.canvas.height*s*access.cell;
    ctx.beginPath();
    ctx.rect(0,0,w,h);
    ctx.rect(left,top,width,height);
    ctx.fillStyle=outsideFill;
    ctx.fill('evenodd');
    ctx.drawImage(access.canvas,left,top,width,height);
  }
  if(full&&!roof){
    for(const destination of destinations){
      if(destination.id===selected)continue;
      route(destination.path,paper,7);
      route(destination.path,'#829b9e',3.4);
    }
  }
  route(path,paper,roof?(full?3.2:13):(full?13:20));
  route(path,blue,roof?(full?1.6:8):(full?7:11));
  const [se,sn]=path[0], [ge,gn]=path.at(-1);

  dot(X(se),Y(sn),full?9:12,blue,paper,4);
  let gx=X(ge),gy=Y(gn);
  const dist=Math.hypot(gx-w/2,gy-h/2);
  if (!full && dist>w*.39) {
    const ratio=w*.39/dist;
    gx=w/2+(gx-w/2)*ratio;gy=h/2+(gy-h/2)*ratio;
  }
  if (full || dist>31) {
    const radius=full?17:22;
    dot(gx,gy,radius,'#16475d',paper,4);
    ctx.save();ctx.translate(gx,gy);ctx.scale(radius/20,radius/20);
    ctx.strokeStyle=paper;ctx.lineWidth=2.6;ctx.beginPath();
    if(selected==='ring'){
      ctx.rect(-10,-8,20,7);ctx.moveTo(-12,4);ctx.lineTo(12,4);
      ctx.moveTo(-8,4);ctx.lineTo(-8,9);ctx.moveTo(8,4);ctx.lineTo(8,9);
    }else{
      ctx.moveTo(0,10);
      ctx.bezierCurveTo(14,-1,8,-13,0,-12);
      ctx.bezierCurveTo(-8,-13,-14,-1,0,10);
      ctx.moveTo(3,-5);ctx.arc(0,-5,3,0,tau);
    }
    ctx.stroke();ctx.restore();
  }
  if(full&&roof){
    const [e,a]=roof.stair;
    dot(X(e),Y(a),5,'#876140',paper,2);
    word('東階段',X(e)+46,Y(a)+6,19);
    word('大屋根リング',X(0),Y(5),26);
    word('内周デッキ',X(0),Y(-29),20,'#38665b');
    word('ウォータープラザ',X(-56),Y(-217),16,'#345b6a');
    for(const [label,e,n] of [['北',0,362],['南',0,-362],['西',-364,0]])word(label,X(e),Y(n),20);
  }else if(full){
    const names=[
      ['東ゲート',556,150,24],['案内所',499,68,21],
      ['住友館',418,34,21],['電力館',365,30,18],['東外ステージ',392,81,18],
      ['NTT',410,166,22],['大阪ヘルスケア',334,185,20],
      ['大屋根リング',303,149,20],['光の広場',238,78,21],
      ['アイルランド館',259,130,17],['マレーシア館',210,150,17],
      ['アメリカ館',179,43,18],['フランス館',222,15,18]
    ];
    for(const [label,e,n,size] of names)word(label,X(e),Y(n),size);
  }
  const px=X(x),py=Y(n);
  const r=full?(roof?13:19):30;
  ctx.save();ctx.translate(px,py);ctx.rotate(yaw);
  ctx.beginPath();ctx.moveTo(0,-r);ctx.lineTo(r*.69,r*.72);
  ctx.lineTo(0,r*.41);ctx.lineTo(-r*.69,r*.72);ctx.closePath();
  ctx.shadowColor='#13334459';ctx.shadowBlur=7;ctx.shadowOffsetY=3;
  finish('#ef5338',paper,full?4.5:6);ctx.restore();
  const ux=full?36:w/2,uy=full?37:29;
  dot(ux,uy,full?19:21,'#ffffffec');
  word('N',ux,uy+1,full?21:26);
  ctx.restore();
}
