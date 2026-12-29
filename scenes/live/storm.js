// {"kit":1,"names":{"en":"Storm over the plains","de":"Sturm über der Prärie","es":"Tormenta en la pradera","fr":"Orage sur la plaine","it":"Tempesta sulla prateria","nl":"Storm boven de vlakte","pl":"Burza nad prerią","pt":"Tempestade na planície","pt-BR":"Tempestade na pradaria","tr":"Ovada fırtına"}}
Object.defineProperties(exports,{__esModule:{value:!0},[Symbol.toStringTag]:{value:`Module`}});let e=require("three"),t=require("kit"),n=require("plants");const r=[17,0,-66],i=(e,n)=>1.8*(0,t.fbm)(e*.012+3,n*.012,3)+.25*(0,t.fbm)(e*.09,n*.09,3)+2.2*(0,t.smooth)(-30,8,n)*(0,t.smooth)(4,-22,e),a=(e,n)=>(0,t.mix)(i(e,n),.5,(0,t.smooth)(30,14,Math.hypot((e-r[0]-2)*.8,n-r[2]))),o=e=>3+(r[0]-5)*(0,t.smooth)(2,-58,e)+3.5*Math.sin(e*.075),s={az:1.15,lo:-.02,hi:.66},c=`float ph=mod(uT,17.); float flash=smoothstep(8.,8.12,ph)*(1.-smoothstep(8.25,9.3,ph));`,l=-.2;function u(n){let r=/* @__PURE__ */ new Uint8Array(262144),i=(0,t.rand)(77),a=/* @__PURE__ */ new Uint8Array(65536);for(let e=0;e<65536;e++)a[e]=i()*256|0;for(let e=0;e<256;e++)for(let t=0;t<256;t++)r.set([a[e*256+t],a[(e-17&255)*256+(t-37&255)],0,255],(e*256+t)*4);let o=n.keep(new e.DataTexture(r,256,256));o.wrapS=o.wrapT=e.RepeatWrapping,o.magFilter=o.minFilter=e.LinearFilter,o.needsUpdate=!0;let u=[1024,1600,2048][n.q],d=[320,500,640][n.q],f=[0,1,2].map(()=>n.keep(new e.WebGLRenderTarget(u,d,{type:e.HalfFloatType,depthBuffer:!1}))),p=n.keep(new e.ShaderMaterial({uniforms:{uN:{value:o},uTime:{value:0},uSun:n.u.uSun,uTile:{value:new e.Vector2(0,1)}},vertexShader:`varying vec2 vU; uniform vec2 uTile; void main(){ vU=vec2(mix(uTile.x,uTile.y,uv.x),uv.y); gl_Position=vec4(vU*2.-1.,0.,1.); }`,fragmentShader:`
precision highp float;
varying vec2 vU; uniform sampler2D uN; uniform float uTime; uniform vec3 uSun;
float n3(vec3 x){ vec3 i=floor(x), f=fract(x); f=f*f*(3.-2.*f); vec2 uv=i.xy+vec2(37.,17.)*i.z+f.xy; vec2 g=textureLod(uN,(uv+.5)/256.,0.).rg; return mix(g.y,g.x,f.z); }
float f4(vec3 p){ return .5*n3(p)+.25*n3(p*2.03+7.)+.125*n3(p*4.1+19.)+.0625*n3(p*8.3+3.)+.031; }
float f2(vec3 p){ return .6*n3(p)+.3*n3(p*2.03+7.)+.05; }
const vec2 CEN=vec2(-1.8,-12.6);
float cloud(vec3 p, bool fine){
  float h=p.y; if(h<.45||h>9.6) return 0.;
  vec2 q=p.xz-CEN; float r=length(q*vec2(.92,1.12));
  float d=0.;
  if(h<8.4&&r<11.){
    float an=uTime*.004+h*.2-r*.07; vec2 t=mat2(cos(an),-sin(an),sin(an),cos(an))*q;
    vec3 s=vec3(t.x*.62,h*1.25,t.y*.62);
    float n=fine?f4(s):f2(s);
    float R=mix(7.2,4.3,smoothstep(1.4,3.8,h))+1.6*smoothstep(4.6,7.4,h);
    float base=1.3+(n3(vec3(t*.8,3.))-.5)*.28;
    d=clamp((R-r)*.55+(n-.52)*4.2,0.,1.)*smoothstep(base-.04,base+.1,h)*(1.-smoothstep(7.2,8.4,h));
    /* the shelf: a low wedge running round the front of the base */
    float front=smoothstep(-.1,.6,q.y/(r+.01));
    float low=mix(.82,1.2,n3(vec3(t*1.3,9.)));
    float wedge=1.-length(vec2((r-7.)*.62,(h-low-.34-(7.-r)*.17)*1.9));
    float n2=f4(vec3(t.x*1.5,h*3.6,t.y*1.5));
    d=max(d,clamp(wedge*1.25+(n2-.53)*3.6,0.,1.)*front*smoothstep(.62,.95,h+(n2-.5)*.6));
    /* scud: torn rags hanging under the base */
    if(h<1.25&&r<8.4) d=max(d,smoothstep(.6,.82,f4(vec3(p.x*2.1+uTime*.01,h*3.2,p.z*2.1)))*front*smoothstep(4.4,6.2,r)*smoothstep(.55,.85,h)*smoothstep(1.25,.95,h)*.7);
  }
  if(h>6.6){
    vec2 e=(p.xz-vec2(3.,-18.))/vec2(23.,14.); float a=1.-length(e);
    if(a>-.5){ float n=f2(vec3(p.x*.12-uTime*.002,h*.6,p.z*.3))+.05*(n3(vec3(p.x*.5,h,p.z*1.6))-.5); d=max(d,clamp(a*1.3+(n-.53)*1.9,0.,1.)*smoothstep(6.6,7.5,h+(n-.5))*(1.-smoothstep(8.3,9.6,h))*.34); }
  }
  if(fine&&d>0.&&d<.85) d=clamp(d-(1.-d)*(f2(p*4.2+vec3(uTime*.012,0.,0.))-.25)*.75,0.,1.);
  return d;
}
float rain(vec3 p){
  if(p.y>1.45) return 0.;
  float x=p.x-p.y*.75; vec2 q=(vec2(x,p.z)-vec2(-1.7,-7.6))/vec2(1.55,1.3);
  float e=smoothstep(1.25,.25,length(q)+(n3(vec3(x*1.1,p.y*.25,p.z*1.1))-.5)*.9);
  if(e<=0.) return 0.;
  return e*(.35+.9*n3(vec3(x*5.5,p.y*.3,p.z*5.5))+.35*n3(vec3(x*17.,p.y*.6,p.z*17.)));
}
void main(){
  float az=mix(-AZ,AZ,vU.x), el=mix(LO,HI,vU.y);
  vec3 d=vec3(sin(az)*cos(el), sin(el), -cos(az)*cos(el));
  float far=min(34., 9.8/max(d.y,.003)), t=clamp(.45/max(d.y,.001),2.6,4.6);
  float j=fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.5453);
  t+=j*max(.04,t*.008);
  vec3 sun=normalize(vec3(.85,.2,-.25)), col=vec3(0.); float T=1.;
  float toward=pow(max(dot(d,uSun),0.),3.);
  for(int i=0;i<200;i++){
    if(t>far||T<.012) break;
    vec3 p=d*t; float dt=max(.055,t*.0125);
    float c=cloud(p,true), rn=rain(p);
    if(c>.003){
      float tau=0., s=.12;
      for(int k=0;k<5;k++){ tau+=cloud(p+sun*s,false)*s; s*=1.85; }
      float h=p.y;
      vec3 amb=mix(vec3(.010,.017,.022),vec3(.085,.115,.14),smoothstep(1.15,3.6,h));
      amb=mix(amb,vec3(.3,.33,.36),smoothstep(4.5,8.,h));
      amb+=vec3(.11,.075,.035)*smoothstep(1.9,.9,h)*smoothstep(-6.,7.,p.x);
      vec3 li=vec3(1.05,.74,.46)*(exp(-tau*2.1)*(.5+1.6*toward)+.16*exp(-tau*.35))*smoothstep(.8,3.,h);
      vec3 lc=amb*(.75+.5*f2(p*1.7))+li;
      lc=mix(vec3(.24,.2,.15),lc,exp(-max(t-5.,0.)*.035));
      float a=1.-exp(-c*3.1*dt);
      col+=T*a*lc; T*=1.-a;
    }
    if(rn>.003){
      vec3 rc=mix(vec3(.05,.072,.088),vec3(.17,.165,.145),toward*.7+.06)*(.85+.3*smoothstep(1.2,.0,p.y));
      float a=1.-exp(-rn*1.05*dt);
      col+=T*a*rc; T*=1.-a;
    }
    t+=dt;
  }
  gl_FragColor=vec4(col, T<.012?0.:T);
}`.replace(/\bAZ\b/g,s.az.toFixed(3)).replace(/\bLO\b/g,s.lo.toFixed(3)).replace(/\bHI\b/g,s.hi.toFixed(3)),depthTest:!1,depthWrite:!1})),m=new e.Scene,h=new e.OrthographicCamera(-1,1,1,-1,0,1),g=new e.Mesh(n.keep(new e.PlaneGeometry(2,2)),p);g.frustumCulled=!1,m.add(g);let _=(e,t)=>{p.uniforms.uTile.value.set(t/40,(t+1)/40);let r=n.r.autoClear;n.r.autoClear=!1,n.r.setRenderTarget(e),n.r.render(m,h),n.r.setRenderTarget(null),n.r.autoClear=r},v={value:f[0].texture},y={value:f[1].texture},b={value:0},x=n.mat({side:e.DoubleSide,noAir:!0,place:`w+=cameraPosition;`,uniforms:{uA:v,uB:y,uMix:b},decl:`uniform sampler2D uA,uB; uniform float uMix;`,frag:`vec3 d=normalize(vW-cameraPosition); c=skyBase(d); float az=atan(d.x,-d.z), el=asin(clamp(d.y,-1.,1.));
float st=fb(vec2(az*3.+uT*.002,el*34.+fb(vec2(az*7.,el*20.))*1.5)); c=mix(c,vec3(.15,.17,.17),smoothstep(.46,.74,st)*smoothstep(.0,.03,el)*smoothstep(.3,.09,el)*.7);
float hi=fb(vec2(az*2.2+el*3.,el*11.)+fb(vec2(az*5.,el*9.))); c=mix(c,vec3(.62,.55,.45),smoothstep(.55,.85,hi)*smoothstep(.12,.3,el)*.5);
vec2 uv=vec2((az+${s.az})/${2*s.az}, (el-(${s.lo}))/${(s.hi-s.lo).toFixed(3)});
vec2 px=.8/vec2(textureSize(uA,0)); vec4 k=vec4(0.); for(int i=0;i<4;i++){ vec2 o=uv+px*vec2(float(i%2)*2.-1.,float(i/2)*2.-1.); k+=.25*mix(texture2D(uA,o),texture2D(uB,o),uMix); } float in_=step(abs(uv.x-.5),.5)*step(uv.y,1.); k=mix(vec4(0.,0.,0.,1.),k,in_);
c*=mix(1.,.45,smoothstep(.06,.34,el)*smoothstep(.45,-.55,az)); c=c*k.a+k.rgb*mix(1.,.62,smoothstep(.16,.42,el)*smoothstep(.1,-.7,az));
${c} float lit_=fb(vec2(az*17.,el*30.)); c+=(c*1.1+vec3(.03,.035,.06))*flash*(1.-k.a*.8)*smoothstep(.34,.0,length(vec2(az-(${l}),(el-.15)*1.7))+(lit_-.5)*.3)*(.4+1.2*lit_);`}),S=new e.SphereGeometry(1,48,32);S.scale(6e3,6e3,6e3),n.add(S,x,void 0,{order:-10});let C=-1;n.each(e=>{if(C<0){p.uniforms.uTime.value=e;for(let e of[f[0],f[1]])for(let t=0;t<40;t++)_(e,t),n.r.getContext().flush();C=0}else C===0&&(p.uniforms.uTime.value=e),_(f[2],C++),b.value=C/40,C>=40&&(C=0,f=[f[1],f[2],f[0]],v.value=f[0].texture,y.value=f[1].texture,b.value=0)})}function d(n){let r=[],i=[],a=(0,t.rand)(23),o=(t,n,a)=>{let o=new e.Vector3(n.y-t.y,t.x-n.x,0).normalize().multiplyScalar(a),s=[t.clone().sub(o),t.clone().add(o),n.clone().sub(o),n.clone().add(o)];for(let[e,t]of[[0,0],[1,1],[2,0],[1,1],[3,1],[2,0]])r.push(s[e].x,s[e].y,s[e].z),i.push(t,0)},s=(t,n,r,i,c)=>{let l=t;for(let t=0;t<n&&l.y>1;t++){let u=l.clone().add(new e.Vector3((a()-.5)*r*1.7+c,-r*(.4+a()*.7),0));o(l,u,i*(1-t/n*.6)),i>.25&&a()<.2&&s(u,3+(a()*7|0),r*.65,i*.45,(a()-.5)*8),l=u}};s(new e.Vector3(Math.sin(l)*820,128,-Math.cos(l)*820),40,5.5,.55,.5);let u=new e.BufferGeometry;u.setAttribute(`position`,new e.BufferAttribute(new Float32Array(r),3)),u.setAttribute(`uv`,new e.BufferAttribute(new Float32Array(i),2)),u.computeVertexNormals(),n.add(u,n.mat({blend:!0,add:!0,noAir:!0,side:e.DoubleSide,frag:`${c} float e=1.-abs(vU.x*2.-1.); al=flash*e*.85*smoothstep(130.,95.,vW.y); if(al<.01) discard; c=vec3(1.7,1.85,2.6);`}),void 0,{order:5})}const f=`c*=mix(.42,1.08,smoothstep(.38,.64,fb(vW.xz*.016+vec2(-uT*.012,3.))))*mix(1.,.6,smoothstep(-90.,-420.,vW.z));`,p=t=>t.mat({colors:!0,side:e.DoubleSide,frag:`float u=(vW.x+vW.z)*3.8, a=fb(vec2(floor(u)*3.7,vW.y*.8)), g=fb(vec2(u*5.,vW.y*1.3)); float gap=smoothstep(.09,.0,min(fract(u),1.-fract(u)))*step(abs(n.y),.5);
float peel=smoothstep(.56,.72,fb(vec2(u*.9,vW.y*.55))+.18*vn(vec2(u*7.,vW.y*9.))), rain_=fb(vec2(u*2.2,vW.y*.22));
c=vC*(.62+.45*a+.25*g); c=mix(c,vec3(.1,.075,.052)*(.6+.8*g),peel*.7); c*=1.-.4*smoothstep(.5,.75,rain_); c*=mix(.55,1.,smoothstep(.5,1.7,vW.y)); c*=1.-.55*gap;
if(abs(n.y)>.5) c=vC*(.6+.6*a)*(.75+.5*vn(vec2(vW.x*1.7,vW.z*9.)))*(1.-.3*smoothstep(.12,.0,fract(vW.y*3.4)));
if(vC.r>.95) c=vC*(.55+.2*vn(vW.xy*4.)); else c=lit(c,n,vW,0.,.35);`});function m(n,r,i,a,o,s,c,l,u){let d=Math.cos(i),f=Math.sin(i),p=(e,t,n)=>[r[0]+d*e+f*n,r[1]+t,r[2]-f*e+d*n];n.push({g:(0,t.box)(a,s+.6,o),c:l,at:p(0,s/2-.3,0),turn:[0,i,0]});for(let t of[-1,1]){let r=t*(a/2-.01),u=[[0,0,-o/2],[0,0,o/2],[0,c,0]].flatMap(e=>e),d=new e.BufferGeometry;d.setAttribute(`position`,new e.BufferAttribute(new Float32Array(u),3)),d.setAttribute(`uv`,new e.BufferAttribute(/* @__PURE__ */ new Float32Array(6),2)),d.computeVertexNormals(),n.push({g:d,c:l,at:p(r,s,0),turn:[0,i,0]})}let m=Math.atan2(c,o/2),h=Math.hypot(c,o/2)+.45;for(let e of[-1,1])n.push({g:(0,t.box)(a+.7,.16,h),c:u,at:p(0,s+c/2+.02-.08,e*(o/4+.14)),turn:[e*m,i,0]});return n.push({g:(0,t.box)(a+.75,.14,.34),c:`#2a2320`,at:p(0,s+c+.05,0),turn:[0,i,0]}),p}function h(e){let[n,,i]=r,a=.5,o=[],s=.42,c=m(o,[n,a,i],s,9,6.4,5.2,2.5,`#a9a195`,`#4b423e`),l=(e,n,r,i,a,s)=>o.push({g:(0,t.box)(1.2,1.45,.1),c:`#3a2c26`,at:e(n,i,r),turn:[0,a,0]},{g:(0,t.box)(.95,1.2,.14),c:s?`#f7b468`:`#1c2428`,at:e(n,i,r),turn:[0,a,0]},{g:(0,t.box)(.07,1.2,.17),c:`#3a2c26`,at:e(n,i,r),turn:[0,a,0]});for(let e of[-2.9,0,2.9])l(c,e,3.22,3.9,s,e<0);for(let e of[-2.9,2.9])l(c,e,3.22,1.5,s,!0);o.push({g:(0,t.box)(1.15,2.2,.1),c:`#5a2e24`,at:c(0,1.3,3.22),turn:[0,s,0]}),o.push({g:(0,t.box)(9.4,.25,2.4),c:`#6a5848`,at:c(0,.12,4.3),turn:[0,s,0]},{g:(0,t.box)(9.8,.14,2.8),c:`#4a3a38`,at:c(0,2.85,4.45),turn:[.2,s,0]});for(let e of[-4.5,-1.5,1.5,4.5])o.push({g:(0,t.box)(.16,2.6,.16),c:`#a99f90`,at:c(e,1.35,5.3),turn:[0,s,0]});o.push({g:(0,t.box)(.8,3,.8),c:`#7a4636`,at:c(-2.8,7.3,-.6),turn:[0,s,0]});let u=m(o,[n+15,a,i-6],-.62,10,9,4.6,3.6,`#6e3a2e`,`#6a6664`);o.push({g:(0,t.box)(3.4,3.4,.12),c:`#4a1f18`,at:u(0,1.7,4.52),turn:[0,-.62,0]},{g:(0,t.box)(1.4,1.3,.12),c:`#2a1814`,at:u(0,5.6,4),turn:[0,-.62,0]});for(let e of[-1,1])o.push({g:(0,t.box)(.14,4.6,.14),c:`#9d9384`,at:u(0,1.7,4.6),turn:[0,-.62,e*.78]},{g:(0,t.box)(.16,3.4,.14),c:`#9d9384`,at:u(e*1.7,1.7,4.6),turn:[0,-.62,0]});o.push({g:(0,t.box)(2.6,.6,1),c:`#54493f`,at:[n-9.3,.8,i+4.6]});for(let[e,r]of[[8,4],[9.3,3.6],[8.7,4]])o.push({g:(0,t.rod)(.7,.7,1.2,16),c:`#8f7c4c`,at:[n+e,a+(e===8.7?1.85:.68),i+r],turn:[Math.PI/2,.2,0]});e.add((0,t.solid)(o),p(e),void 0,{cast:!0})}function g(e){let n=[],r=e=>{for(let r=0;r<e.length-1;r++){let[i,o]=e[r],[s,c]=e[r+1],l=Math.ceil(Math.hypot(s-i,c-o)/2.6);for(let e=0;e<l;e++){let r=(0,t.mix)(i,s,e/l),u=(0,t.mix)(o,c,e/l),d=(0,t.mix)(i,s,(e+1)/l),f=(0,t.mix)(o,c,(e+1)/l),p=a(r,u),m=a(d,f),h=Math.hypot(d-r,f-u);n.push({g:(0,t.rod)(.07,.09,1.55,7),c:`#4a4036`,at:[r,p+.62,u],turn:[(0,t.noise)(r,u)*.1,0,(0,t.noise)(u,r)*.1]});for(let e of[.7,1.18])n.push({g:(0,t.box)(Math.hypot(h,m-p),.08,.05),c:`#564a3e`,at:[(r+d)/2,(p+m)/2+e,(u+f)/2],turn:[0,-Math.atan2(f-u,d-r),Math.atan2(m-p,h)]})}}};r([-4,-12,-20,-28,-36,-44,-52].map(e=>[o(e)-2.6,e])),r([-4,-12,-20,-28,-36,-44].map(e=>[o(e)+2.6,e])),e.add((0,t.solid)(n),p(e),void 0,{cast:!0})}function _(e){let n=r[0]-9,i=r[2]+4,a=.5,o=[],s=`#2e3236`;for(let[e,r]of[[-1,-1],[1,-1],[-1,1],[1,1]]){let a=1.4/12;o.push({g:(0,t.rod)(.07,.09,12.4),c:s,at:[n+e*1,6.3,i+r*1],turn:[-r*a*.85,0,e*a*.85]})}for(let e=0;e<4;e++){let r=e*2.8+.4,c=2*(1.55-r/12*1.2)*.98,l=2.6;for(let e of[-1,1])for(let u of[-1,1])o.push({g:(0,t.box)(Math.hypot(c,l),.06,.06),c:s,at:[n,a+r+l/2,i+e*c/2],turn:[0,0,u*Math.atan2(l,c)]},{g:(0,t.box)(.06,.06,Math.hypot(c,l)),c:s,at:[n+e*c/2,a+r+l/2,i],turn:[u*Math.atan2(l,c),0,0]})}o.push({g:(0,t.box)(1.3,.14,1.3),c:s,at:[n,12.5,i]},{g:(0,t.rod)(.09,.09,1.2),c:s,at:[n,13.1,i]},{g:(0,t.rod)(.04,.04,12),c:s,at:[n,6.5,i]});let c=-.5,l=Math.sin(c),u=Math.cos(c),d=13.75;o.push({g:(0,t.box)(.08,.08,3),c:s,at:[n-l*1.4,d,i-u*1.4],turn:[0,c,0]},{g:(0,t.box)(.05,1.2,1.3),c:`#8c6a58`,at:[n-l*3.1,d,i-u*3.1],turn:[0,c,0]});let f=(0,t.paint)(e,{wear:.55,scale:3,rim:.7});e.add((0,t.solid)(o),f,void 0,{cast:!0});let p=[{g:(0,t.rod)(.24,.24,.4),c:s,turn:[Math.PI/2,0,0]}];for(let e=0;e<18;e++){let n=e/18*Math.PI*2;p.push({g:(0,t.box)(.34,1.35,.04),c:`#a8aaa6`,at:[-Math.sin(n)*1.55,Math.cos(n)*1.55,0],turn:[0,0,n],size:[1,1,1]},{g:(0,t.box)(.82,.05,.05),c:s,at:[-Math.sin(n+.17)*2.2,Math.cos(n+.17)*2.2,0],turn:[0,0,n+.17]},{g:(0,t.box)(.045,1.2,.045),c:s,at:[-Math.sin(n)*.55,Math.cos(n)*.55,0],turn:[0,0,n]})}let m=e.add((0,t.solid)(p),f,[n+l*.55,d,i+u*.55]);e.each(e=>{m.rotation.set(0,c,-e*1.1-Math.sin(e*.4)*.6),m.updateMatrix()})}const v={look:{sun:[.8,.13,-.58],sunCol:`#f4cf9c`,sunPow:2.7,disc:0,glow:`#f0c48a`,glowPow:.6,top:`#3a4f5e`,mid:`#7b8e90`,hor:`#dcc193`,sky:`#76898f`,ground:`#4a4232`,amb:1,haze:[85e-5,.012,0,.85],exposure:1,dark:`#1c3038`,light:`#f6dcb4`,tint:.22,sat:.92,contrast:1.34,bloom:.22,rays:.08,vignette:.4},shot:{from:[0,5.6,5],to:[2.5,14,-100],fov:47,sway:[.35,.08,.15]},make(e){u(e),d(e);let i=e.mat({decl:`uniform vec3 uA,uB,uC;`,uniforms:{uA:{value:(0,t.rgb)(`#6e6038`)},uB:{value:(0,t.rgb)(`#a89360`)},uC:{value:(0,t.rgb)(`#4e5334`)}},frag:`vec2 p=vW.xz; float a=fb(p*.018), b=fb(p*.11+a*3.), g=vn(p*vec2(3.,9.));
c=mix(uA,uB,smoothstep(.35,.66,b)); c=mix(c,uC,smoothstep(.46,.62,fb(p*.0075+31.))); c*=.7+.45*g*smoothstep(160.,20.,length(vW-cameraPosition))+.15*b;
float rows=vn(vec2(p.x*.02,p.y*.11)); c*=.8+.4*smoothstep(.3,.7,rows);
float rx=p.x-(3.+12.*smoothstep(2.,-58.,p.y)+3.5*sin(p.y*.075)); float rd=smoothstep(2.1,1.5,abs(rx)+(vn(p*1.3)-.5)*.7)*step(-58.,p.y);
float rut=smoothstep(.45,.1,abs(abs(rx)-.8)); c=mix(c,vec3(.14,.1,.07)*(.8+.4*vn(p*5.))*(1.-.35*rut),rd);
c=lit(c,mix(n,vec3(0.,1.,0.),.3),vW,.25,0.); ${f}`});e.add((0,t.field)(-1100,1100,-1900,18,340,300,a,2.4),i),h(e),g(e),_(e);let s=(0,t.rand)(41),c=[];for(let[e,t,r,i]of[[-330,-520,46,190],[-120,-900,60,300],[240,-640,34,120],[430,-1100,60,380],[-700,-1300,60,420],[66,-240,9,26]])for(let o=0;o<r;o++){let l=e+o/r*i+(s()-.5)*8,u=t+(s()-.5)*10,d=2.6+s()*3.4;c.push((0,n.place)([l,a(l,u)+d*.75,u],s()*6,[d*.95,d*(.9+s()*.5),d*.95]))}e.many((0,t.boulder)(12,1,16),e.mat({frag:`float a=fb(vec2(vW.x+vW.z,vW.y)*.9); c=mix(vec3(.012,.022,.014),vec3(.06,.075,.035),a); n=bend(n,vec2(vW.x+vW.z,vW.y)*.8,3.); c=lit(c,n,vW,.3,.1); c=mix(c,air(c,vW),.55);`,noAir:!0}),c);let l=(e,t)=>Math.abs(e-o(t))>2.3&&Math.hypot((e-r[0]-3)*.7,t-r[2]-3)>14,p=e=>{let t=e.material;t.fragmentShader=t.fragmentShader.replace(`
c=air(c,vW);`,`\n${f}\nc=air(c,vW);`)};p((0,n.plumes)(e,7600,{stalk:`#776b40`,head:`#bba56e`,tall:.92,full:22,slim:.045},{near:4,far:66,h:a,ok:l,seed:5,power:1.25})),p((0,n.grass)(e,32e3,{root:`#24240f`,tip:`#8f8a4e`,dry:`#a08c5a`,tall:.55,wide:.014,thru:.55},{near:3,far:90,h:a,ok:l,seed:2,power:1.3})),e.shadow([10,0,-58],42),(0,n.flakes)(e,60,{kind:`leaf`,a:`#a89460`,b:`#6e6440`,box:[26,6,18],at:[0,6,-14],size:.028,fall:.18,drift:2.2})}};exports.default=v;