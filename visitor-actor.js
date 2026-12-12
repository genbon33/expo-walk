// A summer visitor, modelled in metres. Each joint shares a single coloured surface.
export function createVisitor(THREE) {
  const root = new THREE.Group();
  root.name = '万博を歩く来場者';
  const cloth = new THREE.MeshLambertMaterial({ vertexColors: true });
  const skin = 0xd89064, skinLight = 0xf1b682, hair = 0x34272c;
  const tee = 0xfff1ce, cuff = 0xd27642, ink = 0x203245, blue = 0x1463ab;
  const sky = 0x378acf, webbing = 0x15395c, shorts = 0x2c485b, white = 0xfff9e9;
  const tau = Math.PI * 2;
  const { cos, sin, sqrt, min, max, abs, acos, atan2 } = Math;
  const clamp = x => max(0, min(1, x));
  const makeJoint = (name, parent, x, y, z) => {
    const joint = new THREE.Group();
    joint.name = name;
    joint.position.set(x, y, z);
    parent.add(joint);
    return joint;
  };

  // Loft rings along Y. Radius, front offset and squareness vary at each seam.
  function sculpt(joint, draw) {
    const vertices = [], colors = [], colour = new THREE.Color();
    function triangle(a, b, c) {
      vertices.push(...a, ...b, ...c);
      for (let n = 0; n < 3; n++) colors.push(colour.r, colour.g, colour.b);
    }
    const signPow = (v, p) => Math.sign(v) * Math.pow(abs(v), p);
    function shape(hex, rings, count = 12, power = 1) {
      colour.setHex(hex);
      let lower;
      for (const [y, w, d, z = 0, x = 0] of rings) {
        const upper = Array.from({length: count}, (_, i) => {
          const angle = tau * (i + .5) / count;
          return [x + w * signPow(cos(angle), power), y, z + d * signPow(sin(angle), power)];
        });
        const centre = [x, y, z];
        for (let i = 0; i < count; i++) {
          const j = (i + 1) % count;
          if (lower) {
            triangle(lower[i], upper[i], upper[j]);
            triangle(lower[i], upper[j], lower[j]);
          } else triangle(centre, upper[i], upper[j]);
          if (rings.at(-1)[0] === y) triangle(centre, upper[j], upper[i]);
        }
        lower = upper;
      }
    }
    const egg = (hex, x, y, z, w, h, d, sides = 10) =>
      shape(hex, [-.96, -.58, 0, .58, .96].map(t => {
        const r = sqrt(1 - t*t);
        return [y+h*t, w*r, d*r, z, x];
      }), sides);
    const tab = (hex, x, y, z, w, h, d) =>
      shape(hex, [[y-h/2, w/2, d/2, z, x], [y+h/2, w/2, d/2, z, x]], 8, .25);
    draw(shape, egg, tab);
    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
    geom.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geom.computeVertexNormals();
    const piece = new THREE.Mesh(geom, cloth);
    piece.castShadow = true;
    piece.receiveShadow = true;
    joint.add(piece);
  }

  const hips = makeJoint('腰', root, 0, .919, 0);
  const trunk = makeJoint('上体', hips, 0, .005, 0);
  const head = makeJoint('顔と帽子', trunk, 0, .46, .018);
  sculpt(hips, shape => {
    shape(shorts, [[-.094,.127,.086],[-.056,.163,.121],[.054,.155,.102]], 12, .76);
  });
  sculpt(trunk, (shape, egg, tab) => {
    shape(tee, [[.019,.162,.129],[.053,.165,.126],[.183,.145,.108],[.324,.181,.125],
      [.388,.195,.103],[.418,.139,.09],[.43,.076,.073]], 12, .83);
    shape(0xe7ce9f, [[.018,.164,.13],[.028,.165,.13]], 12, .83);
    shape(skin, [[.406,.062,.061,.005],[.50,.060,.066,.013]]);
    shape(cuff, [[.425,.079,.077,.007],[.439,.075,.075,.007]]);
    for (const side of [-1, 1]) {
      const x = side*.113;
      shape(webbing, [[.103,.018,.017,.072,x],[.227,.023,.016,.094,x],
        [.324,.024,.014,.112,x*.88],[.39,.024,.034,.089,x],[.42,.022,.074,.013,x],
        [.427,.019,.067,-.007,x]], 8, .43);
      tab(ink,x,.231,.109,.044,.026,.013);
      tab(0x8395a1,x,.232,.118,.031,.011,.006);
    }
    // Backpack shell, folded lid, zip, pocket, badge and side bottle.
    shape(webbing, [[-.012,.123,.059,-.142],[.024,.155,.08,-.155],[.277,.151,.079,-.148],
      [.373,.123,.067,-.141],[.394,.082,.047,-.138]], 12, .6);
    shape(blue, [[-.002,.116,.058,-.161],[.039,.155,.077,-.167],[.285,.154,.069,-.171],
      [.332,.143,.065,-.17],[.366,.111,.051,-.157]], 12, .52);
    shape(sky, [[.274,.156,.076,-.171],[.291,.158,.078,-.169],[.342,.144,.069,-.161],
      [.378,.113,.053,-.147],[.39,.081,.044,-.141]], 12, .62);
    shape(webbing, [[.265,.156,.073,-.17],[.277,.157,.075,-.172]],12,.53);
    shape(0x2676ba, [[.016,.101,.013,-.239],[.041,.129,.024,-.244],
      [.146,.127,.024,-.244],[.175,.104,.017,-.241]], 12, .48);
    tab(webbing,0,.15,-.265,.217,.009,.006);
    tab(0xffb54a,-.083,.132,-.273,.012,.035,.009);
    tab(0xffad43,.098,.251,-.246,.012,.043,.01);
    tab(0xffecd2,0,.315,-.248,.061,.035,.007);
    tab(0xc65a34,0,.315,-.253,.045,.013,.007);
    shape(0x9ecfdb, [[.038,.034,.036,-.159,.169],[.191,.034,.037,-.159,.169],
      [.211,.024,.022,-.159,.169]], 9);
    tab(white,.169,.221,-.159,.041,.023,.043);
    shape(webbing, [[.02,.031,.037,-.16,.163],[.129,.04,.046,-.16,.163]], 10);
  });
  sculpt(head, (shape, egg, tab) => {
    shape(skinLight, [[.006,.044,.056,.035],[.037,.09,.087,.031],[.108,.118,.114,.016],
      [.176,.115,.116,.009],[.213,.081,.084]], 14, .86);
    egg(hair,0,.151,-.026,.135,.143,.132,14);
    for (const s of [-1,1]) {
      egg(skinLight,s*.115,.088,.006,.023,.034,.019,8);
      egg(hair,s*.108,.135,.039,.016,.048,.032,8);
      egg(ink,s*.047,.104,.122,.008,.012,.006,7);
      tab(hair,s*.046,.129,.12,.029,.006,.007);
    }
    egg(skin,0,.081,.129,.013,.011,.014,8);
    tab(0x9b5039,0,.052,.122,.034,.005,.005);
    shape(0xc8945e, [[.158,.209,.216,.008],[.17,.213,.22,.009],[.193,.139,.15]], 24);
    shape(0xf6d598, [[.169,.213,.22,.009],[.182,.21,.214,.009],[.205,.143,.15],
      [.289,.128,.133],[.321,.111,.111],[.33,.082,.082]],24);
    shape(0x164960, [[.2,.148,.155],[.226,.144,.151]],24);
    tab(0xf59b48,.103,.215,-.11,.026,.028,.018);
  });
  const limbs = [-1,1].map(side => {
    const thigh = makeJoint('太腿', hips, side*.092, 0, 0);
    const shin = makeJoint('すね', thigh, 0, -.427, 0);
    const foot = makeJoint('スニーカー', shin, 0, -.418, 0);
    sculpt(thigh, (shape, egg, tab) => {
      shape(shorts, [[-.345,.084,.084],[-.313,.09,.089],[-.112,.091,.105],[-.03,.083,.101],[.031,.068,.084]],10);
      shape(ink, [[-.348,.085,.085],[-.321,.09,.089]],10);
      shape(skin, [[-.428,.053,.056],[-.336,.062,.072]],10);
      tab(0x345266,side*.081,-.203,.0,.018,.119,.124);
    });
    sculpt(shin, (shape, egg) => {
      egg(skin,0,0,.001,.055,.056,.059);
      shape(skin, [[-.313,.037,.04],[-.169,.059,.061,-.012],[-.079,.054,.058,-.004],[.005,.049,.052]],10);
      shape(white, [[-.423,.045,.044],[-.259,.047,.05],[-.249,.046,.048]],10);
      shape(blue, [[-.279,.047,.051],[-.266,.048,.052]],10);
    });
    sculpt(foot, (shape, egg, tab) => {
      shape(ink, [[-.09,.062,.129,.064],[-.074,.064,.136,.064]],12,.66);
      shape(white, [[-.075,.065,.138,.064],[-.049,.065,.138,.064],[-.024,.06,.115,.051],
        [.033,.053,.063,.002]],12,.69);
      tab(blue,0,-.01,-.058,.085,.045,.014);
      tab(0xffb23e,0,.013,-.064,.026,.039,.012);
      for (const z of [.054,.078,.102]) tab(0x496179,0,.046-.52*z,z,.075,.009,.011);
    });
    const shoulder = makeJoint('袖', trunk, side*.198,.371,0);
    const elbow = makeJoint('肘', shoulder,0,-.275,0);
    sculpt(shoulder, (shape, egg) => {
      shape(tee, [[-.17,.074,.076],[-.058,.074,.084],[.003,.066,.067],[.034,.042,.051]],10);
      shape(cuff, [[-.17,.075,.077],[-.157,.076,.078]],10);
      shape(skinLight,[[-.28,.045,.044],[-.159,.052,.052]],10);
    });
    sculpt(elbow, (shape, egg) => {
      egg(skinLight,0,0,0,.045,.045,.044);
      shape(skinLight, [[-.244,.032,.03],[-.085,.046,.048],[.002,.043,.041]],10);
      if (side>0) shape(ink,[[-.228,.036,.034],[-.204,.037,.036]],10);
      egg(skinLight,0,-.269,.011,.036,.066,.045);
      egg(skinLight,-side*.024,-.251,.033,.018,.033,.021,7);
    });
    return {side, thigh, shin, foot, shoulder, elbow};
  });

  // Ground shadow remains usable on devices without a shadow map.
  const pixels = new Uint8Array(64*64*4);
  for (let i=0; i<4096; ++i) {
    const r2 = ((i%64-31.5)**2 + (Math.floor(i/64)-31.5)**2) / 1024;
    pixels.set([255,255,255,Math.round(130*clamp(1-r2)**2)],4*i);
  }
  const tex = new THREE.DataTexture(pixels,64,64);
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(.95,1.02),
    new THREE.MeshBasicMaterial({color:0x141b31,map:tex,transparent:true,depthWrite:false,
      polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-1}));
  shadow.rotation.x = -Math.PI/2;
  shadow.position.y = .012;
  root.add(shadow);

  let time=0, phase=0, velocity=0, sit=0;
  const blend = (a,b,t) => a + (b-a)*t;
  function update(dt, speed, sitting) {
    dt = max(0, min(.12, dt));
    time += dt;
    velocity = blend(velocity, sitting ? 0 : abs(speed), 1-Math.exp(-dt*13));
    sit = blend(sit, Number(!!sitting), 1-Math.exp(-dt*11));
    const walk = clamp(velocity/.75)*(1-sit);
    const run = clamp((velocity-2.1)/2.25);
    const breath = sin(2.9*time);
    phase += dt * tau * (.88 + min(velocity,5)*.17) * walk;
    const stride = cos(phase)*walk;
    const reach = min(.405,.145+.096*velocity) * walk;
    const drop = min(.837,sqrt(.843**2 - (reach*cos(phase))**2));
    hips.position.x = .023*sin(phase)*walk;
    hips.position.y = blend(.09 + drop - .009*walk + .002*breath, .524, sit);
    trunk.rotation.x = .017 + .07*walk + .11*run + .085*sit + .006*breath;
    trunk.rotation.y = -.12*stride;
    trunk.rotation.z = -.021*sin(phase)*walk;
    head.rotation.y = .09*stride + .079*sin(.81*time)*(1-walk);
    head.rotation.x = -.66*trunk.rotation.x + .012*breath;
    for (const {side, thigh, shin, foot, shoulder, elbow} of limbs) {
      const t = ((phase/tau)+(side<0?.5:0))%1;
      const swing = max(0,-sin(t*tau))*walk;
      const z = blend((t<.5 ? 1-4*t : -cos((t-.5)*tau))*reach, .456, sit);
      const y = hips.position.y - .09 - (.087+.162*run)*swing;
      // Analytic two-bone IK keeps the shoe on the floor through the stance.
      const d = min(.84499,Math.hypot(y,z));
      const knee = acos(max(-1,min(1,(d*d-.427**2-.418**2)/(2*.427*.418))));
      const hip = -atan2(z, y) - atan2(.418*sin(knee),.427+.418*cos(knee));
      thigh.rotation.x = hip;
      shin.rotation.x = knee;
      foot.rotation.x = -hip-knee + (.27+.34*run)*swing*sin((t-.5)*tau*2);
      shoulder.rotation.z = side*(.098+.025*walk+.02*sit);
      shoulder.rotation.x = blend(.085+side*stride*(.46+.22*run)+.24*run,-.27,sit);
      elbow.rotation.x = blend(-.155-.16*walk-1.04*run,-1.17,sit);
    }
    shadow.position.z = .042+.18*sit;
  }
  head.position.y = .468;
  update(0,0,false);
  return {root, update};
}
