import * as T from './three.module.min.js';
import {sunDirection} from './sunlight.js';

export async function decompress(file,signal){
  const res=await fetch(file,{signal});
  if(!res.ok) throw Error(file+' の読込に失敗しました');
  const bytes=await res.arrayBuffer();
  if(new Uint8Array(bytes)[0]!==31) return bytes;
  return new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
}

function makeDummyReflect(){
  const tex=new T.DataTexture(new Uint8Array([10,20,35,255]),1,1,T.RGBAFormat);
  tex.needsUpdate=true;
  return tex;
}

function makeDummyCube(){
  const c=document.createElement('canvas');
  c.width=c.height=1;
  const ctx=c.getContext('2d');
  if(ctx){ctx.fillStyle='#78a5cd';ctx.fillRect(0,0,1,1);}
  const cube=new T.CubeTexture([c,c,c,c,c,c]);
  cube.needsUpdate=true;
  return cube;
}

export function venueShader(textures, lighting, isWebGL2 = true){
  function sample(texture,repeat=true){
    texture.wrapS=texture.wrapT=repeat?T.RepeatWrapping:T.ClampToEdgeWrapping;
    texture.anisotropy=8;
    return {value:texture};
  }
  const {perimeter,venue,entrance,ring,sky}=lighting;
  const dummyReflect=makeDummyReflect();
  const dummyCube=makeDummyCube();
  const uniforms={
    timber:sample(textures.timber), cedar:sample(textures.cedar), soffit:sample(textures.soffit),
    aggregate:sample(textures.aggregate), gravel:sample(textures.gravel), bench:sample(textures.bench,false),
    walkway:sample(textures.walkway,false),
    perimeterMap:{value:perimeter.texture}, perimeterMatrix:{value:perimeter.matrix},
    venueMap:{value:venue.texture}, venueMatrix:{value:venue.matrix},
    entryMap:{value:entrance.texture}, entryMatrix:{value:entrance.matrix},
    ringMap:{value:ring.texture}, ringMatrix:{value:ring.matrix},
    skyMap:{value:sky.texture}, skyMatrix:{value:sky.matrix}, skySize:{value:sky.size},
    texel:{value:venue.texel},
    sun:{value:sunDirection.clone()},
    sunReal:{value:sunDirection.clone()},
    uSolar:{value:new T.Color(0.84,0.78,0.70)},
    uZenith:{value:new T.Color(0.28,0.34,0.43)},
    uHorizon:{value:new T.Color(0.66,0.77,0.85)},
    uGround:{value:new T.Color(0.16,0.141,0.117)},
    uFog:{value:new T.Color(0.65,0.79,0.88)},
    uFogDensity:{value:0.0021},
    uSunGlow:{value:new T.Color(1.4,1.18,0.86)},
    uWaterDeep:{value:new T.Color(0.045,0.145,0.235)},
    uWaterShallow:{value:new T.Color(0.095,0.255,0.315)},
    uSunsetMix:{value:0.0},
    uNightMix:{value:0.0},
    uShowMix:{value:0.0},
    uShadowStrength:{value:1.0},
    uTime:{value:0.0},
    uOutputLinear:{value:0.0},
    // Planar reflection uniforms (populated by water-reflection.js)
    uReflectMap:{value:dummyReflect},
    uReflectMatrix:{value:new T.Matrix4()},
    uReflectEnabled:{value:0.0},
    uReflecting:{value:0.0},
    uClipY:{value:-999.0},
    // 360° Hybrid CubeMap environment reflection (populated by env-map.js)
    uEnvMap:{value:dummyCube},
    uEnvEnabled:{value:0.0},
    uEnvCapturing:{value:0.0},
    // Up to 4 dynamic firework flash lights illuminating buildings, Grand Ring & water
    uFlashPos:{value:[new T.Vector3(),new T.Vector3(),new T.Vector3(),new T.Vector3()]},
    uFlashCol:{value:[new T.Vector3(),new T.Vector3(),new T.Vector3(),new T.Vector3()]},
    // Fountain show central LED glow for Water Plaza basin
    uFountainColor:{value:new T.Color(0.15,0.65,1.0)},
    uFountainPower:{value:0.0},
  };

  const material=new T.ShaderMaterial({
    uniforms,
    defines:{USE_CUBE_LOD:isWebGL2?1:0},
    extensions:isWebGL2?{}:{shaderTextureLOD:true},
    side:T.DoubleSide,
    vertexShader:`
      attribute vec4 tint;
      attribute vec2 finish,packedNormal,sourceUV;
      varying vec3 p,n,rgb;
      varying vec4 surface;
      varying vec2 uvSource;
      void main(){
        p=position;
        vec3 decoded=vec3(packedNormal,1.-abs(packedNormal.x)-abs(packedNormal.y));
        decoded.xy+=mix(vec2(1.),vec2(-1.),step(vec2(0.),decoded.xy))*max(-decoded.z,0.);
        n=normalize(decoded);
        rgb=tint.rgb;
        surface=vec4(tint.a*255.,finish,0.);
        uvSource=sourceUV/(abs(surface.x-11.)<.5?16384.:192.);
        gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
      }`,
    fragmentShader:`
      varying vec3 p,n,rgb;
      varying vec4 surface;
      varying vec2 uvSource;
      uniform sampler2D timber,cedar,soffit,aggregate,gravel,bench,walkway;
      uniform sampler2D perimeterMap,venueMap,entryMap,ringMap,skyMap;
      uniform sampler2D uReflectMap;
      uniform samplerCube uEnvMap;
      uniform mat4 perimeterMatrix,venueMatrix,entryMatrix,ringMatrix,skyMatrix,uReflectMatrix;
      uniform vec2 skySize;
      uniform float texel,uFogDensity,uSunsetMix,uNightMix,uShowMix,uShadowStrength,uTime,uOutputLinear;
      uniform float uReflectEnabled,uReflecting,uClipY,uFountainPower;
      uniform float uEnvEnabled,uEnvCapturing;
      uniform vec3 sun,sunReal,uSolar,uZenith,uHorizon,uGround,uFog,uSunGlow,uWaterDeep,uWaterShallow,uFountainColor;
      uniform vec3 uFlashPos[4];
      uniform vec3 uFlashCol[4];

      float hash(vec2 p){
        vec3 k=fract(vec3(p.xyx)*.1031);
        k+=dot(k,k.yzx+33.33);
        return fract((k.x+k.y)*k.z);
      }
      float depthAt(sampler2D map,vec2 uv){
        vec2 d=texture2D(map,uv).rg;
        return d.x+d.y/255.;
      }
      vec3 project(mat4 matrix,vec3 point){return (matrix*vec4(point,1.)).xyz*.5+.5;}
      float border(vec3 q){
        vec2 edge=min(q.xy,1.-q.xy);
        return smoothstep(.004,.06,min(edge.x,edge.y))*step(0.,q.z)*step(q.z,1.);
      }
      float visibility(sampler2D map,vec3 q,float bias,float spread,float penumbra){
        float receiver=q.z-bias;
        float middle=depthAt(map,q.xy);
        spread+=min(6.,max(0.,receiver-middle)*penumbra);
        vec2 off=vec2(texel*spread,0.);
        vec2 diagonal=vec2(.7071)*off.x;
        return .20*step(receiver,middle)+.10*(
          step(receiver,depthAt(map,q.xy+off))+step(receiver,depthAt(map,q.xy-off))+
          step(receiver,depthAt(map,q.xy+off.yx))+step(receiver,depthAt(map,q.xy-off.yx))+
          step(receiver,depthAt(map,q.xy+diagonal))+step(receiver,depthAt(map,q.xy-diagonal))+
          step(receiver,depthAt(map,q.xy+vec2(diagonal.x,-diagonal.y)))+
          step(receiver,depthAt(map,q.xy+vec2(-diagonal.x,diagonal.y))));
      }
      float sunlit(vec3 g,float angle,bool groundFill){
        if(uReflecting>0.5||uShadowStrength<0.05)return 1.;
        vec3 receiver=p+(groundFill?g*.29:vec3(0.));
        vec3 q=project(entryMatrix,receiver+g*.007);
        float entry=border(q);
        if(entry>.999)return mix(1.,visibility(entryMap,q,mix(.00013,.000035,angle),.92,7.25/(62.*texel)),uShadowStrength);
        vec3 r=project(ringMatrix,receiver+g*.020);
        float ring=border(r);
        if(ring>.999)return mix(1.,visibility(ringMap,r,.00012,1.1,7.33/(105.*texel)),uShadowStrength);
        vec3 w=project(venueMatrix,receiver+g*.051);
        float local=border(w),lit=1.;
        if(local<.999){
          vec3 outer=project(perimeterMatrix,receiver+g*.089);
          float weight=border(outer);
          if(weight>0.)lit=mix(lit,visibility(perimeterMap,outer,mix(.00024,.000085,angle),1.3,9.),weight);
        }
        if(local>0.)lit=mix(lit,visibility(venueMap,w,mix(.00040,.00013,angle),.87,18.5/(470.*texel)),local);
        if(entry>0.)lit=mix(lit,visibility(entryMap,q,mix(.00013,.000035,angle),.92,7.25/(62.*texel)),entry);
        if(ring>0.)lit=mix(lit,visibility(ringMap,r,.00012,1.1,7.33/(105.*texel)),ring);
        return mix(1.,lit,uShadowStrength);
      }
      float skyBlocked(vec3 q,vec2 off,float start){
        float clearance=q.z-depthAt(skyMap,q.xy+off);
        return smoothstep(start,.027,clearance)*(1.-.41*smoothstep(.031,.094,clearance));
      }
      float shelter(vec3 g){
        if(uReflecting>0.5)return 0.;
        vec3 q=project(skyMatrix,p+g*.075);
        vec2 x=vec2(1.75/skySize.x,0.),y=vec2(0.,1.75/skySize.y);
        float start=.003+.006*abs(g.y);
        float above=.24*skyBlocked(q,vec2(0.),start)+.19*(
          skyBlocked(q,x,start)+skyBlocked(q,-x,start)+skyBlocked(q,y,start)+skyBlocked(q,-y,start));
        return above*border(q);
      }
      vec3 linearColor(vec3 encoded){
        return mix(encoded/12.92,pow((encoded+.055)/1.055,vec3(2.4)),step(vec3(.04045),encoded));
      }
      vec3 microNormal(vec3 g,vec3 normal,float height,float strength){
        vec3 dx=dFdx(p),dy=dFdy(p);
        vec3 x=cross(dy,g),y=cross(g,dx);
        float area=dot(dx,x);
        vec3 gradient=(dFdx(height)*x+dFdy(height)*y)*sign(area)/max(abs(area),.00000001);
        return normalize(normal-gradient*strength);
      }

      // Animated multi-layered water ripple normal for Water Plaza & Connected Sea
      vec3 waterWaveNormal(vec2 wp, float dist){
        float t=uTime;
        float a1=texture2D(aggregate,wp*0.085+vec2(t*0.032,-t*0.024)).r;
        float a2=texture2D(aggregate,wp*0.145+vec2(-t*0.041,t*0.036)).r;
        float a3=texture2D(aggregate,wp*0.31+vec2(t*0.055,t*0.028)).r;
        // Circular ripples radiating from the Water Plaza fountain stage (-84, 250)
        vec2 toStage=wp-vec2(-84.0,250.0);
        float sr=length(toStage);
        float ringWave=sin(sr*1.15-t*4.4)*exp(-sr*0.014)*(0.35+0.65*uShowMix);
        float nx=(a1-0.5)*0.11+(a2-0.5)*0.085+(a3-0.5)*0.045+(toStage.x/(sr+1.))*ringWave*0.055;
        float nz=(a2-0.5)*0.11-(a1-0.5)*0.085+(a3-0.5)*0.045+(toStage.y/(sr+1.))*ringWave*0.055;
        float damp=mix(1.0,0.45,smoothstep(80.,380.,dist));
        return normalize(vec3(nx*damp,1.0,nz*damp));
      }

      // Architectural night illumination: Grand Ring warm uplights, pavilions, plazas
      vec3 nightIllumination(int kind, vec3 normal, vec3 base){
        if(uNightMix<0.01)return vec3(0.);
        vec3 glow=vec3(0.);
        float r=length(p.xz);
        float theta=atan(p.z,p.x);

        // 1. Grand Ring iconic warm cedar architectural uplighting (radius ~295..352m)
        float ringBand=smoothstep(292.,301.,r)*(1.-smoothstep(344.,356.,r));
        if(ringBand>0.01){
          float bayPulse=0.68+0.32*cos(theta*152.); // ~13m structural rhythm
          float underWash=smoothstep(14.5,0.5,p.y)*smoothstep(-0.5,1.2,p.y);
          float soffitGlow=smoothstep(-0.9,-0.25,normal.y)*smoothstep(4.,15.,p.y);
          float verticalSide=1.-smoothstep(0.35,0.75,abs(normal.y));
          float deckRim=exp(-pow((p.y-12.1)*1.3,2.))*verticalSide*smoothstep(298.,306.,r)*(1.-smoothstep(322.,332.,r));
          float outerRim=exp(-pow((p.y-19.6)*1.1,2.))*verticalSide*smoothstep(330.,340.,r);
          float timberBoost=(kind==2||kind==12)?1.35:(kind==17?0.22:0.55);
          vec3 warmRing=vec3(1.18,0.70,0.30);
          glow+=base*warmRing*(underWash*0.36+soffitGlow*0.72)*bayPulse*timberBoost*ringBand;
          // Subtle warm footlight on roof timber walkway (kind == 17) so deck stays moody, not blown out
          if(kind==17&&p.y>10.5){
            float footEdge=exp(-pow((r-306.5)*0.45,2.))+exp(-pow((r-315.5)*0.45,2.));
            glow+=base*vec3(0.55,0.34,0.16)*(0.12+0.26*footEdge)*ringBand;
          }
          // Crisp warm handrail / fascia LED lines along the skywalk edge
          glow+=vec3(1.55,0.96,0.42)*(deckRim*0.85+outerRim*0.62)*(0.75+0.25*bayPulse)*ringBand;
        }

        // 2. Pavilion illuminated glass windows (kind == 4)
        if(kind==4&&p.y>0.3){
          float cellH=hash(floor(p.xz*0.045));
          float floorBand=0.55+0.45*sin(p.y*2.1+cellH*6.28);
          float winGrid=0.72+0.28*sin((p.x+p.z)*1.4+cellH*12.);
          vec3 interiorCol=mix(vec3(1.35,0.92,0.48),vec3(0.75,1.08,1.35),smoothstep(0.55,0.88,cellH));
          glow+=interiorCol*(0.58+0.55*floorBand*winGrid)*smoothstep(0.2,2.2,p.y);
        }

        // 3. Illuminated membrane / lantern pavilions (kind == 5)
        if(kind==5&&p.y>0.4){
          float pavId=hash(floor(p.xz*0.025));
          vec3 palA=vec3(1.15,0.78,0.42); // warm lantern
          vec3 palB=vec3(0.42,0.82,1.28); // expo blue-cyan
          vec3 palC=vec3(1.18,0.46,0.62); // rose-magenta
          vec3 memCol=pavId<0.45?palA:(pavId<0.78?palB:palC);
          float vertGrad=0.45+0.55*smoothstep(0.5,14.,p.y);
          glow+=mix(base,vec3(1.),0.38)*memCol*0.62*vertGrad;
        }

        // 4. Subtle warm facade wash & streetlamp pools on plazas/pavements/buildings
        if((kind==1||kind==15||kind==8)&&p.y<2.5){
          vec2 lampCell=fract(p.xz*0.042)-0.5;
          float pool=exp(-dot(lampCell,lampCell)*18.);
          glow+=base*vec3(0.75,0.48,0.22)*(0.032+0.15*pool);
        } else if((kind==0||kind==6||kind==7||kind==2||kind==12)&&p.y>0.2&&p.y<26.&&ringBand<0.5){
          float pavSeed=hash(floor(p.xz*0.022));
          float upWash=exp(-p.y*0.12)*(0.28+0.72*smoothstep(0.25,0.85,pavSeed))*(1.-surface.z*.92);
          vec3 washCol=mix(vec3(0.68,0.44,0.22),vec3(0.32,0.56,0.92),smoothstep(0.62,0.95,pavSeed));
          glow+=base*washCol*upWash*0.36;
        }

        // 5. Water Plaza fountain LED bounce on nearby structures & steps
        if(uFountainPower>0.01&&kind!=16){
          float dF=length(p.xz-vec2(-84.0,250.0));
          float att=exp(-dF*0.0085)*uFountainPower;
          glow+=base*uFountainColor*att*0.48;
        }

        return glow*uNightMix;
      }

      // Dynamic firework flash illumination across buildings, Grand Ring & terrain
      vec3 fireworkBounce(vec3 normal, vec3 base, float metal, float rough, bool isWater, vec3 v){
        vec3 acc=vec3(0.);
        for(int i=0;i<4;i++){
          vec3 fc=uFlashCol[i];
          if(fc.x+fc.y+fc.z>0.001){
            vec3 toLight=uFlashPos[i]-p;
            float dist=length(toLight);
            vec3 L=toLight/max(dist,1.);
            float atten=1./(1.+dist*dist*0.000028);
            if(isWater){
              vec3 H=normalize(L+v);
              float spec=pow(max(0.,dot(normal,H)),42.);
              acc+=fc*atten*(0.10+spec*2.4);
            }else{
              float ndl=max(0.04,dot(normal,L));
              vec3 H=normalize(L+v);
              float specPow=mix(14.,140.,1.-rough);
              float spec=pow(max(0.,dot(normal,H)),specPow)*mix(0.08,0.85,metal);
              acc+=(base*ndl*(1.-metal*.88)+fc*spec)*fc*atten*0.26;
            }
          }
        }
        return acc;
      }

      void main(){
        int kind=int(floor(surface.x+.5));
        if(uReflecting>0.5){
          if(p.y<uClipY||kind==16)discard;
        }
        vec3 eye=cameraPosition-p;
        float d=length(eye);
        vec3 v=eye/max(d,.001);
        vec3 g=normalize(cross(dFdx(p),dFdy(p)));
        g*=dot(g,v)<0.?-1.:1.;
        vec3 normal=normalize(n);
        if(dot(normal,g)<0.)normal=-normal;
        vec3 base=rgb*rgb;
        float rough=clamp(surface.y,.035,.98),metal=surface.z;
        float relief=0.,bump=0.;
        vec2 plan=vec2(.778*p.x+.628*p.z,.628*p.x-.778*p.z);
        vec2 vertical=vec2(abs(g.z)>abs(g.x)?p.x:p.z,p.y);

        if(kind==16){
          // === Water Plaza & Connected Sea: animated ripples + planar reflection + sunset sun path ===
          vec3 wn=waterWaveNormal(p.xz,d);
          float ndv=max(0.02,dot(wn,v));
          float fresnel=0.04+0.94*pow(1.-ndv,4.2);

          vec3 reflDir=reflect(-v,wn);
          float skyGrad=smoothstep(-0.08,0.42,reflDir.y);
          vec3 skyRefl=mix(uHorizon,uZenith,skyGrad);
          // Rich sunset/twilight warm horizon reflection
          vec2 rH=normalize(reflDir.xz+vec2(1e-5));
          vec2 sH=normalize(sunReal.xz+vec2(1e-5));
          float towardSun=max(0.,dot(rH,sH));
          skyRefl+=uSunGlow*exp(-max(0.,reflDir.y)*5.5)*pow(towardSun,2.2)*(uSunsetMix*0.75+0.12);

          vec3 reflected=skyRefl;
          if(uReflectEnabled>0.5){
            vec4 clip=uReflectMatrix*vec4(p,1.);
            vec2 ruv=clip.xy/max(clip.w,0.001)*0.5+0.5;
            vec2 distort=wn.xz*mix(0.09,0.032,smoothstep(15.,240.,d));
            vec2 suv=clamp(ruv+distort,vec2(0.004),vec2(0.996));
            vec3 planar=texture2D(uReflectMap,suv).rgb;
            float valid=smoothstep(0.002,0.04,min(min(ruv.x,1.-ruv.x),min(ruv.y,1.-ruv.y)));
            reflected=mix(skyRefl,planar,valid*0.92);
          }

          // Deep water body + fountain LED underwater glow
          vec3 waterBody=mix(uWaterShallow,uWaterDeep,smoothstep(10.,190.,d));
          if(uFountainPower>0.01){
            float dF=length(p.xz-vec2(-84.0,250.0));
            float poolGlow=exp(-dF*0.015)*uFountainPower;
            waterBody+=uFountainColor*poolGlow*0.75;
          }

          vec3 color=mix(waterBody,reflected,clamp(fresnel*1.12,0.08,0.96));

          // Dramatic Sunset Sun-Path shimmer (HDR specular sparkles across ripples)
          vec3 sunSparkDir=normalize(vec3(sunReal.x,max(sunReal.y,0.045),sunReal.z));
          float sunVis=smoothstep(-0.04,0.03,sunReal.y);
          vec3 hSun=normalize(v+sunSparkDir);
          float specBroad=pow(max(0.,dot(wn,hSun)),38.);
          float specSharp=pow(max(0.,dot(wn,hSun)),260.);
          color+=uSunGlow*(specBroad*0.55+specSharp*3.4)*sunVis*(1.-uNightMix*0.88)*mix(0.75,1.9,uSunsetMix);

          // Firework reflections sparkling on the water
          color+=fireworkBounce(wn,waterBody,0.,0.15,true,v);

          float fog=1.-exp(-max(d-36.,0.)*uFogDensity);
          color=mix(color,uFog,fog);
          gl_FragColor=vec4(color,1.);
          if(uOutputLinear<0.5){
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }
          return;
        }

        if(kind==1||kind==15){
          vec2 tile=plan*vec2(1.4,2.8);
          tile.x+=mod(floor(tile.y),2.)*.5;
          vec2 edge=min(fract(tile),1.-fract(tile));
          float joint=1.-smoothstep(.006,.031,min(edge.x,edge.y));
          float stone=texture2D(aggregate,plan*.82).r;
          float coarse=texture2D(aggregate,plan*.061).r;
          float near=1.-smoothstep(11.,41.,d);
          vec2 floorUV=(vec2(p.x,-p.z)-vec2(296.,79.))/vec2(193.,52.);
          vec4 sourceFloor=texture2D(walkway,floorUV);
          vec2 floorEdge=min(floorUV,1.-floorUV);
          float paved=sourceFloor.a*step(0.,min(floorEdge.x,floorEdge.y))*step(p.y,1.1);
          base=mix(base,linearColor(sourceFloor.rgb),paved);
          base*=.83+.27*stone+.25*coarse+near*(.091*(hash(floor(tile))-.5)-.25*joint);
          relief=stone-joint*.38*near;bump=.004;
        }else if(kind==6){
          vec3 wood=linearColor(texture2D(cedar,uvSource/vec2(3.2,1.6)).rgb);
          base=wood*clamp(base/vec3(.31,.197,.105),.79,1.24);
          relief=wood.r;bump=.019;
        }else if(kind==7){
          base=linearColor(texture2D(soffit,uvSource/vec2(4.8,2.4)).rgb);
          relief=base.r;bump=.011;
        }else if(kind==8){
          vec2 stoneUV=abs(g.y)>.62?plan:vertical;
          base=linearColor(texture2D(gravel,stoneUV/1.2).rgb)*.67;
          relief=base.r;bump=.010;rough=.87;
        }else if(kind==11){
          base=linearColor(texture2D(bench,uvSource).rgb);
          rough=.75;metal=0.;
        }else if(kind==2||kind==12||kind==13){
          vec2 wood=abs(g.y)>.65?plan*vec2(.24,.73):vertical*vec2(.53,1.);
          if(kind==12||kind==13)wood=vertical.yx*vec2(.26,.82);
          float grain=texture2D(timber,wood).r/.76;
          base*=kind==13?.64+.44*grain:.64+.37*grain;
          relief=grain;bump=kind==13?.017:.007;
        }else if(kind==14){
          float grain=texture2D(aggregate,plan*.91).r;
          float mottle=texture2D(aggregate,plan*.083).r;
          base*=.63+.52*grain+.34*mottle;
          relief=grain;bump=.011;
        }else if(kind==17){
          vec2 board=uvSource;
          board.x+=.37*mod(floor(board.y),2.);
          vec2 seamDist=abs(fract(board+.5)-.5);
          vec2 pixel=max(fwidth(uvSource),vec2(.006));
          vec2 seam=1.-smoothstep(vec2(.014,.004),vec2(.016,.006)+pixel,seamDist);
          float detail=1.-smoothstep(.12,.65,pixel.x);
          float joint=max(seam.x,seam.y)*detail;
          float variation=hash(vec2(mod(floor(board.x),120.),floor(board.y)));
          float grain=texture2D(timber,vec2(uvSource.x*.071,uvSource.y*4.2)).r;
          base=mix(vec3(.307,.266,.200),vec3(.405,.347,.248),mix(.5,variation,detail));
          base=mix(base*(.84+.22*grain),vec3(.179,.155,.116),joint*.92);
          relief=grain*.45-joint*.55;bump=.004;
        }else if(kind==9){
          base=mix(base,vec3(.43,.46,.49),.37);metal=.83;rough=.25;
        }else if(kind==10){
          base=max(base,vec3(.013,.015,.017));rough=max(rough,.43);
        }else if(kind==5){
          base*=.94+.13*texture2D(aggregate,vertical*.51).r;
          rough=max(rough,.52);
        }

        if(uReflecting<0.5){
          normal=microNormal(g,normal,relief,bump*(1.-smoothstep(9.,26.,d)));
        }

        // === null² (X04) Mirror Membrane Micro-Ripple & Horn Blue-Violet LED ===
        bool inNull=p.x>-36.&&p.x<6.&&p.z>121.&&p.z<176.&&p.y>.4;
        bool isNullMirror=inNull&&metal>.82&&rough<.16;
        bool isNullLed=inNull&&kind==0&&metal>.28&&metal<.50&&rough<.28&&base.b>base.r*1.12&&max(base.r,max(base.g,base.b))<.05;
        float mirrorMask=smoothstep(.68,.95,metal)*(1.-smoothstep(.04,.32,rough));
        if(isNullMirror&&uReflecting<.5){
          // Subtle living membrane tension & acoustic undulation matching Blender Bump + Noise
          vec3 mP=p*.44;
          float nTex=texture2D(aggregate,p.xz*.045+vec2(p.y*.035)).r-.5;
          float nTex2=texture2D(aggregate,vec2(p.x+p.z,p.y)*.085).r-.5;
          float waveA=sin(mP.x*1.85+mP.y*1.25+uTime*.48)*cos(mP.z*1.7-mP.y*1.05);
          vec3 filmGrad=vec3(
            cos(mP.x*1.85+mP.y*1.25+uTime*.48)*.026+nTex*.028+nTex2*.014,
            sin(mP.y*2.05+mP.z*1.45+uTime*.38)*.022+nTex2*.018,
            sin(mP.z*1.7-mP.y*1.05)*.026+nTex*.028-nTex2*.014
          );
          float curveMask=1.-max(abs(normal.x),max(abs(normal.y),abs(normal.z)));
          float rippleStrength=mix(.55,1.45,smoothstep(.04,.32,curveMask))*(1.-smoothstep(45.,140.,d));
          normal=normalize(normal+filmGrad*rippleStrength+vec3(waveA*.008));
        }

        float direction=max(dot(g,sun),0.);
        float diffuse=max(dot(normal,sun),0.)*smoothstep(.003,.09,direction);
        float lit=sunlit(g,direction,kind==15),cover=max(shelter(g),(1.-smoothstep(-.5,-.02,g.y))*.55);
        vec3 skyCol=mix(uGround,uZenith,normal.y*.5+.5);
        vec3 bounce=mix(skyCol,uGround*.85,cover*.44);
        float diffuseSky=mix(.86,.49,cover);
        vec3 irradiance=bounce*diffuseSky+uSolar*diffuse*lit;
        if(kind==3||kind==5){
          float wrap=max(dot(-normal,sun),0.);
          irradiance+=uSolar*lit*(.12+.17*wrap);
        }
        vec3 reflected=reflect(-v,normal);
        float skyMix=smoothstep(-.17,.23,reflected.y);
        vec3 reflectedSky=mix(uGround,mix(uHorizon,uZenith,max(reflected.y,0.)),skyMix);
        // Real-time sun / sunset horizon sheen for fallback & reflection highlights
        float sunReflDot=max(0.,dot(reflected,normalize(vec3(sunReal.x,max(sunReal.y,.05),sunReal.z))));
        reflectedSky+=uSunGlow*(pow(sunReflDot,18.)*.22+pow(sunReflDot,180.)*.95)*(1.-uNightMix*.85);

        vec3 envRefl=reflectedSky*mix(1.,.51,cover);
        if(uEnvEnabled>.5&&uEnvCapturing<.5&&(kind==4||metal>.18)){
          float mip=clamp(rough,.02,.95)*6.0;
          #ifdef USE_CUBE_LOD
            vec3 cubeCol=textureCubeLodEXT(uEnvMap,reflected,mip).rgb;
          #else
            vec3 cubeCol=textureCube(uEnvMap,reflected,mip*.85).rgb;
          #endif
          // Preserve crisp mirror brilliance in curved cavities while gently shading deep overhangs
          float envShade=mix(mix(1.,.58,cover),mix(1.,.86,cover),mirrorMask);
          // Crisp chrome contrast: deepen shadowed reflections & keep sky/clouds vivid silver-blue
          vec3 chrome=pow(max(cubeCol,vec3(0.)),vec3(1.68))*1.18;
          cubeCol=mix(cubeCol,chrome,mirrorMask*.92);
          // Blend live sunset / firework / sun glint over the cached cubemap
          vec3 liveSkyHint=uSunGlow*(pow(sunReflDot,90.)*.55)*(1.-uNightMix*.9);
          envRefl=cubeCol*envShade+liveSkyHint*(1.-rough);
        } else {
          envRefl*=mix(1.,1.18,mirrorMask);
        }

        float ndv=max(.025,dot(normal,v));
        vec3 f0=mix(vec3(.039),base,metal);
        vec3 fresnel=f0+(1.-f0)*pow(1.-ndv,5.);
        vec3 halfSun=normalize(v+sun);
        float ndh=max(0.,dot(normal,halfSun));
        float alpha=rough*rough,alpha2=alpha*alpha;
        float denominator=ndh*ndh*(alpha2-1.)+1.;
        float spec=alpha2/(3.14159*denominator*denominator);
        float k=(rough+1.)*(rough+1.)*.125;
        float geometry=1./max(.11,(ndv*(1.-k)+k)*(diffuse*(1.-k)+k)*4.);
        float environment=(kind==6||kind==7)?.23:1.;
        float reflWeight=mix(.78-.45*rough,1.06,mirrorMask);
        vec3 color=base*irradiance*(1.-metal*mix(.91,.98,mirrorMask))+fresnel*(
          envRefl*environment*reflWeight+uSolar*min(spec*geometry,9.)*lit*diffuse);
        if(kind==4){
          float glassFresnel=.24+.72*pow(1.-ndv,3.8);
          color=mix(base*(.24+.38*lit),envRefl,glassFresnel);
          color+=fresnel*uSolar*min(spec*geometry,7.)*lit*diffuse;
        }
        if(isNullLed){
          // Fine deep-indigo / electric-blue digital circuit filaments inside null² horn recesses
          vec3 q=p*24.0;
          float n1=sin(q.x*1.3+sin(q.y*1.9+uTime*1.4))*cos(q.z*1.4-cos(q.y*1.6-uTime*1.1));
          float micro=hash(floor(p.xy*32.+p.zy*32.));
          float vein=smoothstep(.45,.92,abs(n1))*.75+smoothstep(.65,.98,micro)*.45;
          vec3 deepVoid=vec3(.006,.012,.042);
          vec3 arcBlue=mix(vec3(.05,.22,.95),vec3(.26,.76,1.35),smoothstep(.4,.95,micro));
          color=mix(deepVoid,arcBlue*mix(.72,1.45,uNightMix),vein);
        }

        // Architectural night lights + real-time firework bounce
        color+=nightIllumination(kind,normal,base);
        color+=fireworkBounce(normal,base,metal,rough,false,v);

        float fog=1.-exp(-max(d-36.,0.)*uFogDensity);
        color=mix(color,uFog,fog);
        gl_FragColor=vec4(color,1.);
        if(uOutputLinear<0.5){
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      }`
  });

  material.applyAtmosphere=(atm,time,flashes,fountain,outputLinear)=>{
    uniforms.sun.value.copy(atm.lightDir);
    uniforms.sunReal.value.copy(atm.sunDir);
    uniforms.uSolar.value.copy(atm.solar);
    uniforms.uZenith.value.copy(atm.zenith);
    uniforms.uHorizon.value.copy(atm.horizon);
    uniforms.uGround.value.copy(atm.ground);
    uniforms.uFog.value.copy(atm.fog);
    uniforms.uFogDensity.value=atm.fogDensity;
    uniforms.uSunGlow.value.copy(atm.sunGlow);
    uniforms.uWaterDeep.value.copy(atm.waterDeep);
    uniforms.uWaterShallow.value.copy(atm.waterShallow);
    uniforms.uSunsetMix.value=atm.sunsetMix;
    uniforms.uNightMix.value=atm.nightMix;
    uniforms.uShowMix.value=atm.showMix;
    uniforms.uShadowStrength.value=atm.shadowStrength;
    uniforms.uTime.value=time;
    uniforms.uOutputLinear.value=outputLinear?1.0:0.0;
    if(flashes){
      for(let i=0;i<4;i++){
        const f=flashes[i];
        if(f&&f.intensity>0.001){
          uniforms.uFlashPos.value[i].copy(f.pos);
          uniforms.uFlashCol.value[i].copy(f.color).multiplyScalar(f.intensity);
        }else{
          uniforms.uFlashCol.value[i].set(0,0,0);
        }
      }
    }
    if(fountain){
      uniforms.uFountainColor.value.copy(fountain.color);
      uniforms.uFountainPower.value=fountain.power;
    }
  };

  material.userData.dummyReflect=dummyReflect;
  material.userData.dummyCube=dummyCube;
  return material;
}

export function createOceanMaterial(aggregateTex){
  aggregateTex.wrapS=aggregateTex.wrapT=T.RepeatWrapping;
  const uniforms={
    uNoise:{value:aggregateTex},
    uTime:{value:0},
    sunReal:{value:sunDirection.clone()},
    uZenith:{value:new T.Color(0.28,0.34,0.43)},
    uHorizon:{value:new T.Color(0.66,0.77,0.85)},
    uFog:{value:new T.Color(0.65,0.79,0.88)},
    uFogDensity:{value:0.0014},
    uSunGlow:{value:new T.Color(1.4,1.18,0.86)},
    uWaterDeep:{value:new T.Color(0.045,0.145,0.235)},
    uWaterShallow:{value:new T.Color(0.095,0.255,0.315)},
    uSunsetMix:{value:0},
    uNightMix:{value:0},
    uOutputLinear:{value:0},
    uFlashPos:{value:[new T.Vector3(),new T.Vector3(),new T.Vector3(),new T.Vector3()]},
    uFlashCol:{value:[new T.Vector3(),new T.Vector3(),new T.Vector3(),new T.Vector3()]},
  };
  const mat=new T.ShaderMaterial({
    uniforms,
    vertexShader:`
      varying vec3 wp;
      void main(){
        vec4 world=modelMatrix*vec4(position,1.);
        wp=world.xyz;
        gl_Position=projectionMatrix*viewMatrix*world;
      }`,
    fragmentShader:`
      varying vec3 wp;
      uniform sampler2D uNoise;
      uniform float uTime,uFogDensity,uSunsetMix,uNightMix,uOutputLinear;
      uniform vec3 sunReal,uZenith,uHorizon,uFog,uSunGlow,uWaterDeep,uWaterShallow;
      uniform vec3 uFlashPos[4];
      uniform vec3 uFlashCol[4];
      void main(){
        vec3 eye=cameraPosition-wp;
        float d=length(eye);
        vec3 v=eye/max(d,0.001);
        float t=uTime;
        // Layered ocean swell + sparkling ripples
        float w1=texture2D(uNoise,wp.xz*0.018+vec2(t*0.018,-t*0.012)).r;
        float w2=texture2D(uNoise,wp.xz*0.042+vec2(-t*0.025,t*0.020)).r;
        float w3=texture2D(uNoise,wp.xz*0.11+vec2(t*0.036,t*0.016)).r;
        float damp=mix(1.0,0.35,smoothstep(180.,1500.,d));
        vec3 n=normalize(vec3(
          ((w1-0.5)*0.15+(w2-0.5)*0.11+(w3-0.5)*0.055)*damp,
          1.0,
          ((w2-0.5)*0.15-(w1-0.5)*0.11+(w3-0.5)*0.055)*damp
        ));
        float ndv=max(0.015,dot(n,v));
        float fresnel=0.04+0.94*pow(1.-ndv,4.4);
        vec3 rDir=reflect(-v,n);
        vec3 skyRefl=mix(uHorizon,uZenith,smoothstep(-0.04,0.42,rDir.y));
        vec2 rH=normalize(rDir.xz+vec2(1e-5));
        vec2 sH=normalize(sunReal.xz+vec2(1e-5));
        float towardSun=max(0.,dot(rH,sH));
        skyRefl+=uSunGlow*exp(-max(0.,rDir.y)*4.8)*pow(towardSun,2.0)*(uSunsetMix*0.88+0.12);

        vec3 body=mix(uWaterShallow,uWaterDeep,smoothstep(80.,900.,d));
        vec3 col=mix(body,skyRefl,clamp(fresnel*1.15,0.10,0.97));

        // Dramatic blazing sunset sun path stretching all the way to the horizon
        vec3 sunDir=normalize(vec3(sunReal.x,max(sunReal.y,0.042),sunReal.z));
        float sunVis=smoothstep(-0.045,0.025,sunReal.y);
        vec3 hSun=normalize(v+sunDir);
        float pathWide=pow(max(0.,dot(n,hSun)),22.);
        float pathGlint=pow(max(0.,dot(n,hSun)),180.);
        col+=uSunGlow*(pathWide*0.72+pathGlint*4.2)*sunVis*(1.-uNightMix*0.9)*mix(0.7,2.1,uSunsetMix);

        // Firework glow shimmering over Osaka Bay
        for(int i=0;i<4;i++){
          vec3 fc=uFlashCol[i];
          if(fc.x+fc.y+fc.z>0.001){
            vec3 toL=uFlashPos[i]-wp;
            float ld=length(toL);
            vec3 L=toL/max(ld,1.);
            vec3 H=normalize(L+v);
            float att=1./(1.+ld*ld*0.0000045);
            float sp=pow(max(0.,dot(n,H)),28.);
            col+=fc*att*(0.14+sp*3.2);
          }
        }

        // Smooth blend into atmospheric horizon color
        float fog=1.-exp(-max(d-120.,0.)*(uFogDensity*0.68));
        col=mix(col,mix(uFog,uHorizon,0.45),clamp(fog,0.,0.92));
        gl_FragColor=vec4(col,1.);
        if(uOutputLinear<0.5){
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      }`
  });
  mat.applyAtmosphere=(atm,time,flashes,outputLinear)=>{
    uniforms.uTime.value=time;
    uniforms.sunReal.value.copy(atm.sunDir);
    uniforms.uZenith.value.copy(atm.zenith);
    uniforms.uHorizon.value.copy(atm.horizon);
    uniforms.uFog.value.copy(atm.fog);
    uniforms.uFogDensity.value=atm.fogDensity;
    uniforms.uSunGlow.value.copy(atm.sunGlow);
    uniforms.uWaterDeep.value.copy(atm.waterDeep);
    uniforms.uWaterShallow.value.copy(atm.waterShallow);
    uniforms.uSunsetMix.value=atm.sunsetMix;
    uniforms.uNightMix.value=atm.nightMix;
    uniforms.uOutputLinear.value=outputLinear?1.0:0.0;
    if(flashes){
      for(let i=0;i<4;i++){
        const f=flashes[i];
        if(f&&f.intensity>0.001){
          uniforms.uFlashPos.value[i].copy(f.pos);
          uniforms.uFlashCol.value[i].copy(f.color).multiplyScalar(f.intensity);
        }else{
          uniforms.uFlashCol.value[i].set(0,0,0);
        }
      }
    }
  };
  return mat;
}

export function addSector(scene,bytes){
  const table=new DataView(bytes);
  if(table.getUint32(0,false)!==0x4d534833)throw Error('会場モデルの形式が一致しません');
  const tiles=[];
  let at=4;
  while(at<bytes.byteLength){
    const faces=table.getUint32(at,true),count=table.getUint32(at+4,true);
    const e=table.getFloat32(at+8,true),north=table.getFloat32(at+12,true),h=table.getFloat32(at+16,true);
    const de=table.getFloat32(at+20,true),dn=table.getFloat32(at+24,true),dh=table.getFloat32(at+28,true);
    at+=32;
    const coords=new Uint16Array(bytes,at,count*3);
    const tint=new Uint8Array(bytes,at+count*6,count*4);
    const factors=new Uint8Array(bytes,at+count*10,count*2);
    const normals=new Int8Array(bytes,at+count*12,count*2);
    const mapping=new Int16Array(bytes,at+count*14,count*2);
    const xyz=new Float32Array(count*3);
    for(let i=0;i<count;i++){
      const j=i*3;
      xyz[j]=e+coords[j]*de;xyz[j+1]=h+coords[j+2]*dh;xyz[j+2]=-(north+coords[j+1]*dn);
    }
    at+=(count*18+3)&~3;
    const IndexArray=count<=65536?Uint16Array:Uint32Array;
    const indices=new IndexArray(bytes,at,faces*3);
    for(let i=1;i<indices.length;i++)indices[i]+=indices[i-1];
    at+=(indices.byteLength+3)&~3;
    const geom=new T.BufferGeometry();
    geom.setIndex(new T.BufferAttribute(indices,1));
    geom.setAttribute('position',new T.BufferAttribute(xyz,3));
    geom.setAttribute('tint',new T.BufferAttribute(tint,4,true));
    geom.setAttribute('finish',new T.BufferAttribute(factors,2,true));
    geom.setAttribute('packedNormal',new T.BufferAttribute(normals,2,true));
    geom.setAttribute('sourceUV',new T.BufferAttribute(mapping,2));
    geom.computeBoundingBox();geom.computeBoundingSphere();
    for(const attr of [geom.index,...Object.values(geom.attributes)])attr.onUpload(function(){this.array=null;});
    const tile=new T.Mesh(geom,loadingMaterial);
    scene.add(tile);
    tiles.push(tile);
  }
  return tiles;
}

const loadingMaterial=new T.MeshBasicMaterial();

export function terrain(scene,mm,{width=1200,height=1000,minE=260,maxN=180}={},coastline,oceanMaterial=null){
  const spanE=width/4,spanN=height/4;
  const geometry=new T.PlaneGeometry(spanE,spanN,Math.ceil(spanE/2),Math.ceil(spanN/2));
  geometry.rotateX(-Math.PI/2);
  geometry.translate(minE+spanE/2,0,-maxN+spanN/2);
  const p=geometry.attributes.position,rgba=new Uint8Array(p.count*4);
  const normals=new Int8Array(p.count*2),finish=new Uint8Array(p.count*2);
  for(let i=0;i<p.count;i++){
    const col=Math.min(width-1,Math.max(0,Math.round((p.getX(i)-minE)*4)));
    const row=Math.min(height-1,Math.max(0,Math.round((maxN+p.getZ(i))*4)));
    p.setY(i,mm[row*width+col]*.001-.014);
    rgba.set([183,179,167,15],i*4);
    normals[i*2+1]=127;finish[i*2]=219;
  }
  geometry.setAttribute('tint',new T.BufferAttribute(rgba,4,true));
  geometry.setAttribute('packedNormal',new T.BufferAttribute(normals,2,true));
  geometry.setAttribute('finish',new T.BufferAttribute(finish,2,true));
  geometry.setAttribute('sourceUV',new T.BufferAttribute(new Int16Array(p.count*2),2));
  const surface=new T.Mesh(geometry,loadingMaterial);
  scene.add(surface);
  const shore=new T.Shape(coastline.map(([e,n])=>new T.Vector2(e,n)));
  const islandMat=new T.MeshBasicMaterial({color:0xc8c9bb});
  const island=new T.Mesh(new T.ShapeGeometry(shore),islandMat);
  island.rotation.x=-Math.PI/2;island.position.y=-1.48;scene.add(island);
  const bayMat=oceanMaterial??new T.MeshBasicMaterial({color:0x7294a1});
  const bay=new T.Mesh(new T.PlaneGeometry(5400,5400),bayMat);
  bay.rotation.x=-Math.PI/2;bay.position.y=-1.65;scene.add(bay);
  surface.userData.island=island;
  surface.userData.bay=bay;
  return surface;
}

export function terrainFill(scene,heights,{width,height,minE,maxN,cell}){
  const patches=[];
  for(let row=0;row<height-1;row+=32){
    for(let col=0;col<width-1;col+=32){
      const columns=Math.min(33,width-col),rows=Math.min(33,height-row);
      const count=columns*rows,positions=new Float32Array(count*3),tints=new Uint8Array(count*4);
      const normals=new Int8Array(count*2),finish=new Uint8Array(count*2),indices=[];
      for(let j=0;j<rows;j++){
        for(let i=0;i<columns;i++){
          const at=j*columns+i,k=(row+j)*width+col+i,h=heights[k];
          positions.set([minE+cell*(col+i),h< -9000?-.15:h*.001,-maxN+cell*(row+j)],at*3);
          tints.set([170,166,152,15],at*4);
          normals[at*2+1]=127;finish[at*2]=219;
          if(i+1===columns||j+1===rows)continue;
          const right=heights[k+1]>=-9000,below=heights[k+width]>=-9000;
          if(right&&below&&h>=-9000)indices.push(at,at+columns,at+1);
          if(right&&below&&heights[k+width+1]>=-9000)indices.push(at+1,at+columns,at+columns+1);
        }
      }
      if(!indices.length)continue;
      const geo=new T.BufferGeometry();
      geo.setIndex(indices);
      for(const [name,data,size,normalize] of [
        ['position',positions,3],['tint',tints,4,true],['packedNormal',normals,2,true],
        ['finish',finish,2,true],['sourceUV',new Int16Array(count*2),2]
      ])geo.setAttribute(name,new T.BufferAttribute(data,size,normalize));
      const mesh=new T.Mesh(geo,loadingMaterial);
      scene.add(mesh);patches.push(mesh);
    }
  }
  return patches;
}
