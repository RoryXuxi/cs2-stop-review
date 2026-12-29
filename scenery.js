import * as T from './three.module.min.js';
// Original procedural surface grain, with repeatable tiling and filtered mip levels.
function grain() {
  const n = 256,
    data = new Uint8Array(n * n * 4);
  let seed = 36418;
  const rnd = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const field = new Float32Array(n * n);
  for (let block = 32; block >= 1; block /= 2) {
    const dim = n / block,
      levels = Float32Array.from({ length: dim * dim }, rnd);
    const at = (x, y) => levels[(x % dim) + (y % dim) * dim];
    const smooth = (x) => x * x * (3 - 2 * x);
    for (let i = 0; i < n * n; i++) {
      const x = (i % n) / block,
        y = (i >> 8) / block,
        u = x | 0,
        v = y | 0;
      const s = smooth(x - u),
        t = smooth(y - v);
      const a = (1 - s) * at(u, v) + s * at(u + 1, v),
        b = (1 - s) * at(u, v + 1) + s * at(u + 1, v + 1);
      field[i] += ((1 - t) * a + t * b) / 6;
    }
  }
  for (let i = 0; i < field.length; i++) {
    data[i * 4] = Math.max(0, Math.min(255, 128 + 475 * (field[i] - 0.5)));
    data[i * 4 + 1] = rnd() * 255;
    data[i * 4 + 2] = rnd() * 255;
    data[i * 4 + 3] = 255;
  }
  const tex = new T.DataTexture(data, n, n, T.RGBAFormat);
  tex.wrapS = tex.wrapT = T.RepeatWrapping;
  tex.minFilter = T.LinearMipmapLinearFilter;
  tex.magFilter = T.LinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}
const surface = `
uniform sampler2D noiseTex, sunDepth;
uniform mat4 lightM;
uniform vec3 sunDir;
uniform float warm;
uniform vec3 actors[12];
varying vec3 w,n;
float shadow(vec3 norm) {
  vec4 sc=lightM*vec4(w+norm*2.6,1.);
  vec3 d=sc.xyz*.5+.5;
  if(any(lessThan(d,vec3(0.)))||any(greaterThan(d,vec3(1.))))return 1.;
  float sum=0.;
  for(int i=-1;i<=1;i++)for(int j=-1;j<=1;j++){
    float dep=textureLod(sunDepth,d.xy+vec2(float(i),float(j))*.77/3072.,0.).r;
    sum += smoothstep(-.00012,.00012,dep-d.z+.00018);
  }
  return sum/9.;
}
float lines(vec2 uv,float weight){
  vec2 width=max(fwidth(uv),vec2(.00001));
  vec2 c=abs(fract(uv-.5)-.5)/width;
  return (1.-smoothstep(.0,weight,min(c.x,c.y)))*clamp(1.-max(width.x,width.y)*2.,0.,1.);
}
void main(){
  vec3 N=gl_FrontFacing?n:-n;
  vec2 uv=abs(N.z)>.69?w.xy:(abs(N.x)>.69?w.yz:w.xz);
  float height=w.z;
  float dist=length(cameraPosition-w);
  vec3 grain=texture2D(noiseTex,uv/146.).rgb;
  vec3 large=texture2D(noiseTex,uv/621.).rgb;
  float grit=grain.g-.5;
  float dirt=(grain.r-.5)*.12+(large.r-.5)*.16+grit*.095;
  float floorMix=smoothstep(.50,.85,abs(N.z));
  float region=.5+.48*sin(dot(N,w)*.011);
  vec3 plaster=mix(vec3(.82,.70,.54),vec3(.94,.87,.74),smoothstep(.27,.84,region));
  vec3 wall=mix(vec3(.61,.69,.73),plaster,warm);
  float worn = smoothstep(.27,.65,large.r+.2*grain.r);
  float bottom=1.0-smoothstep(8.,10.,mod(height+9.,160.)+grain.r);
  vec3 trim=mix(vec3(.21,.38,.51),vec3(.48,.38,.27),warm);
  vec3 floorColor=mix(vec3(.49,.55,.58),vec3(.74,.64,.49),warm);
  vec3 paint=mix(wall,trim,bottom*(.27+.36*worn));
  paint=mix(paint,trim,(1.-warm)*smoothstep(.46,.47,region)*.25);
  vec3 base=mix(paint,floorColor,floorMix);
  vec2 blockSize=vec2(70.,34.);
  vec2 brick=uv/blockSize;
  brick.x+=mod(floor(brick.y),2.)*.5;
  float joint=lines(brick+.006*grain.r,1.18);
  float panel=lines(uv/vec2(82.,94.),1.2);
  float jointMask=mix(.45,.11+.47*(1.-worn),warm);
  float pattern=mix(mix(panel,joint,warm)*jointMask,lines(uv/58.,1.25)*.27,floorMix);
  base=base+vec3(dirt)-pattern*vec3(.40,.35,.31);
  base+=.038*(region-.5);
  float light=shadow(N);
  float diffuse=max(0.,dot(N,sunDir));
  float ambient=.62+.13*N.z+.09*N.y-.05*N.x;
  vec3 indirect=vec3(.81,.94,1.12)*ambient;
  vec3 bright=vec3(1.02,.91,.73)*(.16+.44*diffuse)*light;
  vec3 result=base*(indirect+bright);
  float contact=1.;
  for(int i=0;i<12;i++){
    vec3 v=actors[i]-w;
    contact*=1.-.50*max(0.,1.-dot(v,v)/630.);
  }
  result*=contact;
  float haze=1.-exp(-dist*.00018);
  result=mix(result,vec3(.70,.78,.84),haze);
  gl_FragColor=vec4(result,1.);
}
`;
export function scenery(renderer, scene, geometry, map) {
  const sunny = /dust|mirage|anubis|inferno/i.test(map),
    tex = grain();
  const sunDir = new T.Vector3(-0.58, 0.46, 0.96).normalize();
  const center = new T.Vector3(0, 700, 80);
  const sun = new T.OrthographicCamera(-3900, 3900, 3900, -3900, 100, 15800);
  sun.up.set(0, 0, 1);
  sun.position.copy(center).addScaledVector(sunDir, 8000);
  sun.lookAt(center);
  sun.updateMatrixWorld();
  const lightM = new T.Matrix4().multiplyMatrices(sun.projectionMatrix, sun.matrixWorldInverse);
  const target = new T.WebGLRenderTarget(3072, 3072, {
    minFilter: T.NearestFilter,
    magFilter: T.NearestFilter,
  });
  target.depthTexture = new T.DepthTexture(3072, 3072, T.UnsignedIntType);
  const shadowWorld = new T.Scene();
  const silhouette = new T.MeshBasicMaterial({ side: T.DoubleSide, colorWrite: false });
  shadowWorld.add(new T.Mesh(geometry, silhouette));
  renderer.setRenderTarget(target);
  renderer.render(shadowWorld, sun);
  renderer.setRenderTarget(null);
  silhouette.dispose();
  shadowWorld.clear();
  const actors = Array.from({ length: 12 }, () => new T.Vector3(0, 0, -100000));
  const mat = new T.ShaderMaterial({
    side: T.DoubleSide,
    uniforms: {
      noiseTex: { value: tex },
      warm: { value: sunny ? 1 : 0 },
      actors: { value: actors },
      sunDir: { value: sunDir },
      lightM: { value: lightM },
      sunDepth: { value: target.depthTexture },
    },
    vertexShader:
      'varying vec3 w,n;void main(){w=position;n=normal;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: surface,
  });
  const sky = new T.Mesh(
    new T.SphereGeometry(6950, 24, 16),
    new T.ShaderMaterial({
      side: T.BackSide,
      depthWrite: false,
      vertexShader:
        'varying vec3 ray;void main(){ray=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
      uniforms: { cloud: { value: tex } },
      fragmentShader: `
    varying vec3 ray;uniform sampler2D cloud;
    void main(){
      vec3 dir=normalize(ray);
      float v=clamp(dir.z,0.,1.);
      vec3 c=mix(vec3(.90,.89,.85),vec3(.22,.53,.80),sqrt(v));
      vec2 uv=dir.xy/(v+.10)*.13;
      float a=texture2D(cloud,uv).r+.22*texture2D(cloud,uv*3.).r;
      gl_FragColor=vec4(mix(c,vec3(.95,.95,.92),smoothstep(.61,.91,a)*.43*v),1.);
    }
   `,
    }),
  );
  sky.renderOrder = -1;
  // Group terrain by position so the camera skips most off-screen faces.
  const pts = geometry.attributes.position.array;
  const bins = new Map();
  for (let i = 0; i < pts.length; i += 9) {
    const x = Math.floor((pts[i] + pts[i + 3] + pts[i + 6]) / 2148);
    const y = Math.floor((pts[i + 1] + pts[i + 4] + pts[i + 7]) / 2148);
    const key = x * 8192 + y;
    if (!bins.has(key)) bins.set(key, []);
    bins.get(key).push(i);
  }
  for (const bin of bins.values()) {
    const pos = new Float32Array(bin.length * 9),
      normal = new Int8Array(bin.length * 9);
    // Flat faces share one normal. Pack it per vertex in each visible tile,
    // avoiding a second full-size floating point copy on very large maps.
    for (let j = 0; j < bin.length; j++) {
      const p = bin[j];
      const ax = pts[p + 3] - pts[p],
        ay = pts[p + 4] - pts[p + 1],
        az = pts[p + 5] - pts[p + 2];
      const bx = pts[p + 6] - pts[p],
        by = pts[p + 7] - pts[p + 1],
        bz = pts[p + 8] - pts[p + 2];
      const nx = ay * bz - az * by,
        ny = az * bx - ax * bz,
        nz = ax * by - ay * bx;
      const gain = 127 / (Math.sqrt(nx * nx + ny * ny + nz * nz) || 1);
      for (let k = 0; k < 9; k++) pos[j * 9 + k] = pts[p + k];
      for (let k = j * 9; k < j * 9 + 9; k += 3) {
        normal[k] = Math.round(nx * gain);
        normal[k + 1] = Math.round(ny * gain);
        normal[k + 2] = Math.round(nz * gain);
      }
    }
    const part = new T.BufferGeometry();
    part.setAttribute('position', new T.BufferAttribute(pos, 3));
    part.setAttribute('normal', new T.BufferAttribute(normal, 3, true));
    part.computeBoundingSphere();
    scene.add(new T.Mesh(part, mat));
  }
  geometry.dispose();
  scene.add(sky);
  return {
    update(cam, people) {
      sky.position.copy(cam.position);
      actors.forEach((a, i) => {
        const p = people[i];
        if (p) a.set(p.x, p.y, p.z);
        else a.z = -100000;
      });
    },
    close() {
      tex.dispose();
      target.dispose();
    },
  };
}
