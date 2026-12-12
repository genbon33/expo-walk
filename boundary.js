import {isWalkable, canStep} from './navigation.js?v=whole-venue';

const CHUNK_CELLS = 64;
const MAX_DISTANCE = 7;
const CLOSE_OFFSET = .16;
const EDGE_DIRECTIONS = [[1,0],[-1,0],[0,1],[0,-1]];

// Each height cell is centred on its survey coordinate. The shared edge
// between two cells is the same edge used by the navigator's collision test.
export function createBoundaryOverlay(T, scene, heightGrid, {width, height, minE, maxN, cell=.25}, opening) {
  const root = new T.Group();
  root.name = '通行範囲の境界';
  scene.add(root);

  const player = new T.Vector2();
  const material = new T.ShaderMaterial({
    uniforms:{
      player:{value:player},
      orange:{value:new T.Color(0xe58a4b)},
      pale:{value:new T.Color(0xffe7c6)},
      dark:{value:new T.Color(0x9a4c22)},
      closeOffset:{value:CLOSE_OFFSET}
    },
    side:T.DoubleSide,
    transparent:true,
    depthWrite:false,
    polygonOffset:true,
    polygonOffsetFactor:-1,
    polygonOffsetUnits:-2,
    toneMapped:false,
    vertexShader:`
      attribute vec4 edgeMark;
      varying vec4 mark;
      varying vec3 survey;
      void main(){
        mark=edgeMark;
        survey=position;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader:`
      uniform vec2 player;
      uniform vec3 orange,pale,dark;
      uniform float closeOffset;
      varying vec4 mark;
      varying vec3 survey;
      void main(){
        float distanceToPlayer=distance(survey.xz,player);
        if(distanceToPlayer>3.6)discard;
        float phase=(survey.x+survey.z)*2.1+survey.y*2.65;
        float antialias=clamp(.45*fwidth(phase),.003,.15);
        float hatch=1.-smoothstep(.16-antialias,.16+antialias,abs(fract(phase)-.5));
        vec3 color;
        float opacity;
        if(mark.y>1.5){
          // Subtle close-range warning veil only when walking right against a boundary (<1.4m)
          vec2 away=mark.zw;
          float playerSide=dot(player-survey.xz,away)+closeOffset;
          vec2 sight=survey.xz-cameraPosition.xz;
          float facing=dot(sight,away)/max(length(sight),.001);
          float approach=(1.-smoothstep(.45,1.45,distanceToPlayer))*smoothstep(.22,.60,facing);
          float softEnds=smoothstep(.0,.25,mark.x)*(1.-smoothstep(.75,1.,mark.x));
          color=mix(orange,pale,hatch*.65);
          opacity=(.05+.11*hatch)*approach*softEnds*step(playerSide,.001);
        }else if(mark.y>.5){
          // Delicate low barrier ribbon only visible within ~2.1m
          color=mix(orange,pale,hatch*.65);
          float tail=1.-smoothstep(.35,1.,mark.x);
          float proximity=1.-smoothstep(.7,2.1,distanceToPlayer);
          opacity=(.09+.14*hatch)*tail*proximity;
        }else{
          // Clean subtle ground-edge indicator only fading in within ~3.2m
          color=mix(orange,pale,hatch*.7);
          float border=1.-smoothstep(.12,.24,mark.x);
          color=mix(color,dark,border*.65);
          opacity=.40*(1.-smoothstep(.75,1.,mark.x))*(1.-smoothstep(1.1,3.2,distanceToPlayer));
        }
        if(opacity<.01)discard;
        gl_FragColor=vec4(color,opacity);
        #include <colorspace_fragment>
      }`
  });

  const half=cell/2,chunks=new Map();
  let active=[],lastWindow='';
  const elevation=(x,z)=>x<0||z<0||x>=width||z>=height ? undefined : heightGrid[z*width+x];
  const cornerHeight=(from,neighbor)=>(canStep(from,neighbor)?(from+neighbor)*.5:from)*.001;

  function buildChunk(row,col){
      const positions=[],marks=[];
      const endRow=Math.min(row+CHUNK_CELLS,height);
      const endCol=Math.min(col+CHUNK_CELLS,width);

      function quad(a,b,c,d,panel,dx=0,dz=0){
        positions.push(...a,...b,...c,...c,...b,...d);
        marks.push(0,panel,dx,dz,0,panel,dx,dz,1,panel,dx,dz,
          1,panel,dx,dz,0,panel,dx,dz,1,panel,dx,dz);
      }
      function closePanel(ax,az,ay,bx,bz,by,dx,dz){
        ax+=dx*CLOSE_OFFSET;az+=dz*CLOSE_OFFSET;
        bx+=dx*CLOSE_OFFSET;bz+=dz*CLOSE_OFFSET;
        quad([ax,ay+.68,az],[bx,by+.68,bz],[ax,ay+1.96,az],[bx,by+1.96,bz],2,dx,dz);
      }

      for(let z=row;z<endRow;z++){
        for(let x=col;x<endCol;x++){
          const from=elevation(x,z);
          if(!isWalkable(from))continue;
          for(const [dx,dz] of EDGE_DIRECTIONS){
            const next=elevation(x+dx,z+dz);
            if(canStep(from,next)||next>from)continue;
            const cellE=minE+x*cell,cellN=maxN-z*cell;
            if(opening?.(cellE,cellN,cellE+dx*cell,cellN-dz*cell))continue;
            const east=cellE+dx*half;
            const south=-cellN+dz*half;
            const ax=east+dz*half,az=south-dx*half;
            const bx=east-dz*half,bz=south+dx*half;
            const inside=elevation(x-dx,z-dz);
            const rise=canStep(from,inside)?(inside-from)*.001:0;
            const ay=cornerHeight(from,elevation(x+dz,z-dx))-rise*.5;
            const by=cornerHeight(from,elevation(x-dz,z+dx))-rise*.5;
            const inward=.15,lift=.048;
            const insideLift=lift+rise*(inward/cell);
            quad([ax,ay+lift,az],[bx,by+lift,bz],
              [ax-dx*inward,ay+insideLift,az-dz*inward],[bx-dx*inward,by+insideLift,bz-dz*inward],0);
            // Subtle low boundary ribbon only appearing right next to the player.
            const lower=isWalkable(next)?next*.001:Infinity;
            quad([ax,Math.min(ay,lower)-.035,az],[bx,Math.min(by,lower)-.035,bz],
              [ax,ay+.42,az],[bx,by+.42,bz],1);
            closePanel(ax,az,ay,bx,bz,by,dx,dz);
            if(Number.isFinite(lower)){
              closePanel(ax,az,lower,bx,bz,lower,-dx,-dz);
            }
          }
        }
      }
      if(!positions.length)return null;
      const geometry=new T.BufferGeometry();
      geometry.setAttribute('position',new T.Float32BufferAttribute(positions,3));
      geometry.setAttribute('edgeMark',new T.Float32BufferAttribute(marks,4));
      geometry.computeBoundingSphere();
      const mesh=new T.Mesh(geometry,material);
      mesh.renderOrder=20;
      root.add(mesh);
      return mesh;
  }

  function update([east,north]){
    player.set(east,-north);
    const chunkSize=cell*CHUNK_CELLS,reach=MAX_DISTANCE+cell;
    const left=Math.max(0,Math.floor((east-minE-reach)/chunkSize));
    const right=Math.min(Math.ceil(width/CHUNK_CELLS)-1,Math.floor((east-minE+reach)/chunkSize));
    const top=Math.max(0,Math.floor((maxN-north-reach)/chunkSize));
    const bottom=Math.min(Math.ceil(height/CHUNK_CELLS)-1,Math.floor((maxN-north+reach)/chunkSize));
    const windowKey=[left,right,top,bottom].join('/');
    if(windowKey===lastWindow)return;
    lastWindow=windowKey;
    for(const mesh of active)mesh.visible=false;
    active=[];
    for(let y=top;y<=bottom;y++){
      for(let x=left;x<=right;x++){
        const key=y*width+x;
        if(!chunks.has(key))chunks.set(key,buildChunk(y*CHUNK_CELLS,x*CHUNK_CELLS));
        const mesh=chunks.get(key);
        if(mesh){mesh.visible=true;active.push(mesh)}
      }
    }
    if(chunks.size>84){
      for(const [key,mesh] of chunks){
        if(mesh?.visible)continue;
        if(mesh){root.remove(mesh);mesh.geometry.dispose()}
        chunks.delete(key);
        if(chunks.size<=72)break;
      }
    }
  }
  return {root,update};
}
