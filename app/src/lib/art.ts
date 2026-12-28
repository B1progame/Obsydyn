// @ts-nocheck
// Procedural artwork, ported from the approved mockup. Every game and wallpaper gets a layered painted scene
// drawn from four colours and a seed. Real SteamGridDB artwork replaces these later. Scenes render once into a cached JPEG.
import type { Scene } from './types'
type Pal = [string, string, string, string]

function rng(seed){let a=seed>>>0;return()=>{a|=0;a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296}}
const hex=h=>{h=h.replace("#","");return[parseInt(h.slice(0,2),16),parseInt(h.slice(2,4),16),parseInt(h.slice(4,6),16)]};
const rgba=(c,a=1)=>`rgba(${c[0]|0},${c[1]|0},${c[2]|0},${a})`;
const mix=(a,b,t)=>a.map((v,i)=>v+(b[i]-v)*t);
const BLK=[0,0,0], WHT=[255,255,255];
function skyGrad(x,W,H,d,m,gl,hy){const g=x.createLinearGradient(0,0,0,H);g.addColorStop(0,rgba(mix(d,BLK,.45)));g.addColorStop(hy*.62,rgba(m));g.addColorStop(hy,rgba(mix(gl,m,.35)));g.addColorStop(Math.min(hy+.02,1),rgba(mix(d,BLK,.3)));g.addColorStop(1,rgba(mix(d,BLK,.5)));x.fillStyle=g;x.fillRect(0,0,W,H)}
function stars(x,W,H,R,n,maxY){for(let i=0;i<n;i++){const s=R()*1.5+.3;x.fillStyle=`rgba(255,255,255,${R()*.7+.12})`;x.beginPath();x.arc(R()*W,R()*H*maxY,s*.8,0,7);x.fill()}}
function glow(x,cx,cy,r,col,a){const g=x.createRadialGradient(cx,cy,0,cx,cy,r);g.addColorStop(0,rgba(col,a));g.addColorStop(1,rgba(col,0));x.fillStyle=g;x.fillRect(cx-r,cy-r,r*2,r*2)}
function ridgePts(W,R,base,amp,rough){const ph=[R()*9,R()*9,R()*9,R()*9],p=[];for(let i=0;i<=W;i+=6){const t=i/W;const v=Math.sin(t*2.6*rough+ph[0])*.5+Math.sin(t*6.1*rough+ph[1])*.3+Math.sin(t*13*rough+ph[2])*.15+Math.sin(t*29*rough+ph[3])*.05;p.push([i,base-amp*(v*.5+.5)])}return p}
function fillRidge(x,p,H,col,rim,rw){x.beginPath();x.moveTo(0,H);p.forEach(q=>x.lineTo(q[0],q[1]));x.lineTo(p[p.length-1][0],H);x.closePath();x.fillStyle=col;x.fill();if(rim){x.beginPath();p.forEach((q,i)=>i?x.lineTo(q[0],q[1]):x.moveTo(q[0],q[1]));x.strokeStyle=rim;x.lineWidth=rw||2;x.stroke()}}
function fog(x,W,H,y0,col,a,h){const g=x.createLinearGradient(0,y0,0,y0+h);g.addColorStop(0,rgba(col,0));g.addColorStop(.5,rgba(col,a));g.addColorStop(1,rgba(col,0));x.fillStyle=g;x.fillRect(0,y0,W,h)}
const SC={
 peaks(x,W,H,R,d,m,gl,ac){skyGrad(x,W,H,d,m,gl,.62);stars(x,W,H,R,160,.5);const sx=W*(.6+R()*.12),sy=H*.4;glow(x,sx,sy,H*.75,gl,.6);glow(x,sx,sy,H*.22,mix(ac,WHT,.4),.5);x.fillStyle=rgba(mix(ac,WHT,.55));x.beginPath();x.arc(sx,sy,H*.05,0,7);x.fill();
  for(let l=0;l<5;l++){const base=H*(.52+l*.085),amp=H*(.22-l*.03),col=mix(mix(m,d,.35+l*.14),gl,.14*(1-l/5));const p=ridgePts(W,R,base,amp,1+l*.4);fillRidge(x,p,H,rgba(col),l<3?rgba(ac,.3-l*.08):null,2.2);fog(x,W,H,base-amp*.5,gl,.12,H*.3)}},
 blocks(x,W,H,R,d,m,gl,ac){const u=30;skyGrad(x,W,H,d,m,gl,.66);stars(x,W,H,R,70,.4);const sx=Math.round(W*.7/u)*u,sy=Math.round(H*.26/u)*u;glow(x,sx+u*1.5,sy+u*1.5,H*.8,gl,.55);
  for(let k=0;k<3;k++){const g=x.createLinearGradient(0,sy,0,H);g.addColorStop(0,rgba(gl,.16));g.addColorStop(1,rgba(gl,0));x.fillStyle=g;x.beginPath();x.moveTo(sx+u*1.5,sy+u*1.5);x.lineTo(sx-W*(.1+k*.18),H);x.lineTo(sx-W*(.02+k*.18),H);x.fill()}
  x.fillStyle=rgba(mix(ac,WHT,.25),.9);x.fillRect(sx,sy,u*3,u*3);
  for(let i=0;i<7;i++){const cx=Math.round(R()*W/u)*u,cy=Math.round((R()*.3+.08)*H/u)*u,n=3+Math.floor(R()*4);x.fillStyle="rgba(255,255,255,.12)";for(let j=0;j<n;j++)x.fillRect(cx+j*u,cy+(j%2?-u:0),u,u*(j%2?2:1))}
  for(let l=0;l<4;l++){const base=H*(.56+l*.1),col=mix(mix(m,d,.25+l*.18),gl,.12*(1-l/4)),top=mix(col,ac,.22),off=R()*50,ys=[];
   for(let i=0;i<W;i+=u){const t=i/W,hh=(Math.sin(t*5+off+l)*.5+Math.sin(t*11+off*1.7)*.3+Math.sin(t*23+off)*.12+.6)*H*.1*(1+.07*(3-l)),y=Math.round((base-hh)/u)*u;ys.push(y);x.fillStyle=rgba(col);x.fillRect(i,y,u+1,H-y);x.fillStyle=rgba(top);x.fillRect(i,y,u+1,u*.28)}
   if(l>=1)for(let k=0;k<6;k++){const ci=Math.floor(R()*ys.length),tx=ci*u,y=ys[ci],lc=mix(col,BLK,.25);x.fillStyle=rgba(mix(BLK,m,.2));x.fillRect(tx+u*.3,y-u*2,u*.4,u*2);x.fillStyle=rgba(lc);x.fillRect(tx-u,y-u*4,u*3,u*2);x.fillRect(tx-u*.0,y-u*5,u,u)}}},
 city(x,W,H,R,d,m,gl,ac){const hy=.6;skyGrad(x,W,H,d,m,gl,hy);stars(x,W,H,R,60,.4);const sx=W*.5,sy=H*hy,r=H*.26,sg=x.createLinearGradient(0,sy-r,0,sy);sg.addColorStop(0,rgba(ac));sg.addColorStop(1,rgba(gl));x.fillStyle=sg;x.beginPath();x.arc(sx,sy,r,Math.PI,0);x.fill();
  for(let i=0;i<6;i++){x.fillStyle=rgba(mix(gl,m,.35));x.fillRect(sx-r-2,sy-r+H*.07+i*H*.04,r*2+4,2+i*2.2)}glow(x,sx,sy,H*.7,gl,.35);
  for(let l=0;l<2;l++){let px=-20;while(px<W){const w=50+R()*90,h=(R()*.28+.06)*H*(l?1:.8),col=mix(d,BLK,l?.3:.1);x.fillStyle=rgba(mix(col,m,l?0:.25));x.fillRect(px,H*hy-h,w,h);
    if(l){for(let wy=H*hy-h+10;wy<H*hy-6;wy+=16)for(let wx=px+6;wx<px+w-8;wx+=14)if(R()<.3){x.fillStyle=rgba(R()<.5?ac:gl,.8);x.fillRect(wx,wy,6,8)}}px+=w+R()*10}}
  const gg=x.createLinearGradient(0,H*hy,0,H);gg.addColorStop(0,rgba(mix(d,BLK,.2)));gg.addColorStop(1,rgba(BLK));x.fillStyle=gg;x.fillRect(0,H*hy,W,H*(1-hy));
  x.strokeStyle=rgba(ac,.4);x.lineWidth=1.5;for(let i=-20;i<=20;i++){x.beginPath();x.moveTo(W/2,H*hy);x.lineTo(W/2+i*W*.14,H);x.stroke()}
  for(let j=1;j<12;j++){const t=Math.pow(j/12,2.2),y=H*hy+t*H*(1-hy);x.globalAlpha=.15+t*.4;x.beginPath();x.moveTo(0,y);x.lineTo(W,y);x.stroke()}x.globalAlpha=1;fog(x,W,H,H*hy-20,gl,.35,60)},
 ocean(x,W,H,R,d,m,gl,ac){const hy=.58;skyGrad(x,W,H,d,m,gl,hy);stars(x,W,H,R,70,.45);const sx=W*.62;glow(x,sx,H*hy,H*.85,gl,.55);x.fillStyle=rgba(mix(ac,WHT,.5));x.beginPath();x.arc(sx,H*hy-H*.02,H*.045,0,7);x.fill();
  const sg=x.createLinearGradient(0,H*hy,0,H);sg.addColorStop(0,rgba(mix(gl,m,.5)));sg.addColorStop(.25,rgba(m));sg.addColorStop(1,rgba(mix(d,BLK,.5)));x.fillStyle=sg;x.fillRect(0,H*hy,W,H*(1-hy));
  for(let i=0;i<70;i++){const t=i/70,y=H*hy+4+t*H*(1-hy)*.9,w=(18+t*210)*(.5+R()*.8);x.fillStyle=rgba(mix(ac,gl,t),.5*(1-t)+.05);x.fillRect(sx-w/2+(R()-.5)*30*t,y,w,1.5+t*3)}
  for(let k=0;k<22;k++){const y=H*hy+Math.pow(k/22,1.6)*H*(1-hy);x.strokeStyle=rgba(ac,.05+k*.004);x.lineWidth=1.2+k*.12;x.beginPath();for(let i=0;i<=W;i+=12){const yy=y+Math.sin(i*.02*(1+k*.05)+k)*(1+k*.5);i?x.lineTo(i,yy):x.moveTo(i,yy)}x.stroke()}
  const p=ridgePts(W*.42,R,H*hy+3,H*.1,1.5);fillRidge(x,p,H*hy+3,rgba(mix(d,BLK,.35)),null);x.fillStyle=rgba(mix(d,BLK,.6));x.beginPath();x.moveTo(W*.5,H*hy+2);x.lineTo(W*.52,H*hy-H*.1);x.lineTo(W*.545,H*hy+2);x.fill();x.fillRect(W*.495,H*hy,W*.06,5)},
 forest(x,W,H,R,d,m,gl,ac){const hy=.66;skyGrad(x,W,H,d,m,gl,hy);stars(x,W,H,R,90,.4);glow(x,W*.3,H*.28,H*.8,gl,.45);x.fillStyle=rgba(mix(ac,WHT,.6),.9);x.beginPath();x.arc(W*.3,H*.28,H*.045,0,7);x.fill();
  for(let l=0;l<4;l++){const base=H*(.64+l*.1),col=mix(mix(m,d,.3+l*.2),BLK,l*.08),n=22+l*8;for(let i=0;i<n;i++){const tx=R()*W,th=(H*.16+R()*H*.14)*(1+l*.35),tw=th*.34;x.fillStyle=rgba(col);for(let k=0;k<3;k++){const ap=base-th+k*th*.24,bs=ap+th*.5,hw=tw*(.45+k*.2);x.beginPath();x.moveTo(tx,ap);x.lineTo(tx+hw,bs);x.lineTo(tx-hw,bs);x.fill()}x.fillRect(tx-tw*.05,base-th*.2,tw*.1,th*.2)}
   fog(x,W,H,base-H*.16,gl,.12+l*.02,H*.3)}
  for(let i=0;i<40;i++){const fx=R()*W,fy=H*(.55+R()*.4);glow(x,fx,fy,12+R()*14,ac,.7);x.fillStyle=rgba(WHT,.9);x.fillRect(fx-1,fy-1,2,2)}},
 ember(x,W,H,R,d,m,gl,ac){const hy=.68,g=x.createLinearGradient(0,0,0,H);g.addColorStop(0,rgba(mix(d,BLK,.4)));g.addColorStop(.5,rgba(m));g.addColorStop(hy,rgba(gl));g.addColorStop(1,rgba(d));x.fillStyle=g;x.fillRect(0,0,W,H);glow(x,W*.7,H*hy,H*.95,gl,.7);glow(x,W*.7,H*hy,H*.3,ac,.55);
  for(let l=0;l<4;l++){const base=H*(.62+l*.09),p=ridgePts(W,R,base,H*(.34-l*.05),2+l*.8);fillRidge(x,p,H,rgba(mix(d,BLK,.35+l*.15)),l<2?rgba(gl,.45-l*.2):null,2)}
  const lg=x.createLinearGradient(0,H*.78,0,H);lg.addColorStop(0,rgba(ac,.0));lg.addColorStop(.3,rgba(gl,.32));lg.addColorStop(1,rgba(mix(gl,BLK,.5),.55));x.fillStyle=lg;x.beginPath();x.moveTo(W*.66,H*.8);x.lineTo(W*.72,H*.8);x.lineTo(W*.8,H);x.lineTo(W*.52,H);x.fill();
  for(let i=0;i<170;i++){const ex=R()*W,ey=R()*H,r=R()*2.2+.4;if(r>1.5)glow(x,ex,ey,r*6,ac,.5);x.fillStyle=rgba(R()<.5?ac:gl,.5+R()*.5);x.beginPath();x.arc(ex,ey,r,0,7);x.fill()}},
 space(x,W,H,R,d,m,gl,ac){x.fillStyle=rgba(mix(d,BLK,.5));x.fillRect(0,0,W,H);x.globalCompositeOperation="screen";const cs=[m,gl,ac,m,gl,m];for(let i=0;i<6;i++)glow(x,R()*W,R()*H*.9,H*(.35+R()*.4),cs[i],.28);x.globalCompositeOperation="source-over";stars(x,W,H,R,380,1);
  const cx=W*.68,cy=H*.62,r=H*.33,pg=x.createRadialGradient(cx-r*.4,cy-r*.4,r*.1,cx,cy,r);pg.addColorStop(0,rgba(mix(m,WHT,.2)));pg.addColorStop(1,rgba(mix(d,BLK,.4)));x.fillStyle=pg;x.beginPath();x.arc(cx,cy,r,0,7);x.fill();
  const sh=x.createRadialGradient(cx-r*.5,cy-r*.5,r*.2,cx,cy,r*1.05);sh.addColorStop(0,rgba(BLK,0));sh.addColorStop(.7,rgba(BLK,.55));sh.addColorStop(1,rgba(BLK,.92));x.fillStyle=sh;x.beginPath();x.arc(cx,cy,r,0,7);x.fill();
  x.strokeStyle=rgba(ac,.7);x.lineWidth=3;x.beginPath();x.arc(cx,cy,r,Math.PI*1.05,Math.PI*1.55);x.stroke();glow(x,cx-r*.7,cy-r*.7,r*.6,ac,.22);
  x.save();x.translate(cx,cy);x.rotate(-.32);x.scale(1,.2);for(let k=0;k<5;k++){x.strokeStyle=rgba(mix(ac,gl,k/5),.28-k*.04);x.lineWidth=14-k*2;x.beginPath();x.arc(0,0,r*(1.5+k*.1),0,7);x.stroke()}x.restore();
  x.fillStyle=rgba(mix(m,WHT,.5));x.beginPath();x.arc(W*.2,H*.28,H*.035,0,7);x.fill()},
 facets(x,W,H,R,d,m,gl,ac){const g=x.createLinearGradient(0,0,W,H);g.addColorStop(0,rgba(mix(d,m,.15)));g.addColorStop(1,rgba(mix(d,BLK,.3)));x.fillStyle=g;x.fillRect(0,0,W,H);glow(x,W*.82,H*.2,H*.95,gl,.3);glow(x,W*.08,H*.95,H*.7,m,.4);glow(x,W*.5,H*.5,H*.5,ac,.07);
  for(let i=0;i<18;i++){const cx=R()*W,cy=R()*H,s=H*(.2+R()*.5),a=R()*6.3;x.beginPath();for(let k=0;k<3+Math.floor(R()*2);k++){const aa=a+k*(Math.PI*2/3)+R()*.6;x.lineTo(cx+Math.cos(aa)*s,cy+Math.sin(aa)*s)}x.closePath();x.fillStyle=`rgba(255,255,255,${R()*.035})`;x.fill();x.strokeStyle="rgba(255,255,255,.055)";x.lineWidth=1.2;x.stroke()}
  const sg=x.createLinearGradient(0,H,W,0);sg.addColorStop(.35,"rgba(255,255,255,0)");sg.addColorStop(.5,"rgba(255,255,255,.05)");sg.addColorStop(.65,"rgba(255,255,255,0)");x.fillStyle=sg;x.fillRect(0,0,W,H)}
};
Object.assign(SC,{
 aurora(x,W,H,R,d,m,gl,ac){const g=x.createLinearGradient(0,0,0,H);g.addColorStop(0,rgba(mix(d,BLK,.5)));g.addColorStop(.7,rgba(mix(m,d,.4)));g.addColorStop(1,rgba(d));x.fillStyle=g;x.fillRect(0,0,W,H);stars(x,W,H,R,300,.7);
  x.globalCompositeOperation="screen";const cols=[gl,ac,mix(gl,ac,.5),mix(ac,WHT,.15)];
  for(let b=0;b<4;b++){const ph=R()*6,amp=H*(.05+R()*.05),y0=H*(.2+b*.06),col=cols[b];for(let i=0;i<W;i+=3){const t=i/W,yy=y0+Math.sin(t*4.6+ph)*amp+Math.sin(t*11+ph*2)*amp*.4,hh=H*(.26+.1*Math.sin(t*3+ph*1.3)+.05*b),gr=x.createLinearGradient(0,yy-hh,0,yy+hh*.12);gr.addColorStop(0,rgba(col,0));gr.addColorStop(.78,rgba(col,.27+.1*Math.sin(t*22+ph)));gr.addColorStop(1,rgba(col,0));x.fillStyle=gr;x.fillRect(i,yy-hh,3,hh*1.12)}}
  x.globalCompositeOperation="source-over";const hy=H*.76;fillRidge(x,ridgePts(W,R,hy,H*.13,1.2),H,rgba(mix(d,BLK,.65)),rgba(ac,.2),1.5);
  const lk=x.createLinearGradient(0,hy,0,H);lk.addColorStop(0,rgba(mix(gl,d,.55),.92));lk.addColorStop(1,rgba(mix(d,BLK,.7)));x.fillStyle=lk;x.fillRect(0,hy,W,H-hy);
  x.globalCompositeOperation="screen";for(let i=0;i<70;i++){const px=R()*W,py=hy+R()*(H-hy),w=40+R()*160;x.fillStyle=rgba(cols[i%4],.05+R()*.08);x.fillRect(px,py,w,1.5)}x.globalCompositeOperation="source-over"},
 snowpeaks(x,W,H,R,d,m,gl,ac){skyGrad(x,W,H,d,m,gl,.62);stars(x,W,H,R,140,.4);glow(x,W*.3,H*.32,H*.9,gl,.38);
  for(let l=0;l<4;l++){const B=H*(.62+l*.075),n=3+l,col=mix(mix(m,d,.2+l*.2),gl,.1);
   for(let i=0;i<n;i++){const cx=W*((i+.25+R()*.5)/n),pk=H*(.3+R()*.14-l*.04),hw=W*(.13+R()*.1),ty=B-pk;
    x.fillStyle=rgba(mix(col,BLK,.28));x.beginPath();x.moveTo(cx-hw,B+H*.1);x.lineTo(cx,ty);x.lineTo(cx+hw,B+H*.1);x.fill();
    x.fillStyle=rgba(mix(col,WHT,.14));x.beginPath();x.moveTo(cx,ty);x.lineTo(cx-hw,B+H*.1);x.lineTo(cx+(R()-.5)*hw*.25,B+H*.1);x.fill();
    const cy=ty+(B+H*.1-ty)*.4,cwl=hw*.4,pts=7;x.fillStyle=rgba(mix(WHT,ac,.25),.96);x.beginPath();x.moveTo(cx,ty);x.lineTo(cx-cwl,cy);for(let k=1;k<pts;k++){x.lineTo(cx-cwl+2*cwl*k/pts,cy+(k%2?1:-1)*(8+R()*18)+10)}x.lineTo(cx+cwl,cy);x.closePath();x.fill();
    x.fillStyle=rgba(mix(d,m,.3),.22);x.beginPath();x.moveTo(cx,ty);x.lineTo(cx+cwl,cy);x.lineTo(cx,cy+16);x.fill()}
   fog(x,W,H,B-H*.18,mix(gl,WHT,.4),.2,H*.3)}
  const g0=x.createLinearGradient(0,H*.86,0,H);g0.addColorStop(0,rgba(mix(WHT,gl,.35)));g0.addColorStop(1,rgba(mix(WHT,m,.4)));x.fillStyle=g0;x.beginPath();x.moveTo(0,H);for(let i=0;i<=W;i+=10)x.lineTo(i,H*.9+Math.sin(i*.004+1)*H*.03);x.lineTo(W,H);x.fill();
  for(let i=0;i<26;i++){const tx=R()*W,th=H*(.1+R()*.1),ty0=H*(.9+R()*.08);x.fillStyle=rgba(mix(d,BLK,.4));for(let k=0;k<3;k++){const ap=ty0-th+k*th*.26,bs=ap+th*.46,hw=th*.22*(.6+k*.3);x.beginPath();x.moveTo(tx,ap);x.lineTo(tx+hw,bs);x.lineTo(tx-hw,bs);x.fill();x.fillStyle=rgba(WHT,.7);x.beginPath();x.moveTo(tx,ap);x.lineTo(tx+hw*.55,ap+(bs-ap)*.45);x.lineTo(tx-hw*.55,ap+(bs-ap)*.45);x.fill();x.fillStyle=rgba(mix(d,BLK,.4))}}
  for(let i=0;i<220;i++){x.fillStyle=`rgba(255,255,255,${R()*.5+.2})`;x.beginPath();x.arc(R()*W,R()*H,R()*2+.5,0,7);x.fill()}},
 dunes(x,W,H,R,d,m,gl,ac){skyGrad(x,W,H,d,m,gl,.5);stars(x,W,H,R,50,.3);const sx=W*.68,sy=H*.38;glow(x,sx,sy,H,gl,.65);x.fillStyle=rgba(mix(ac,WHT,.5));x.beginPath();x.arc(sx,sy,H*.06,0,7);x.fill();
  for(let l=0;l<6;l++){const base=H*(.52+l*.09),amp=H*(.1-l*.008),ph=R()*6,col=mix(mix(gl,d,.2+l*.15),m,.25),ys=[];for(let i=0;i<=W;i+=8){const t=i/W;ys.push(base-amp*(Math.sin(t*2.2+ph)*.6+Math.sin(t*5.3+ph*2)*.25+.6))}
   x.beginPath();x.moveTo(0,H);ys.forEach((y,i)=>x.lineTo(i*8,y));x.lineTo(W,H);x.closePath();x.fillStyle=rgba(col);x.fill();
   x.beginPath();ys.forEach((y,i)=>i?x.lineTo(i*8,y):x.moveTo(0,y));x.strokeStyle=rgba(mix(ac,WHT,.2),.38-l*.05);x.lineWidth=2;x.stroke();
   x.globalAlpha=.1;x.fillStyle=rgba(BLK);x.beginPath();ys.forEach((y,i)=>i?x.lineTo(i*8,y+amp*.35):x.moveTo(0,y+amp*.35));x.lineTo(W,H);x.lineTo(0,H);x.fill();x.globalAlpha=1;fog(x,W,H,base-amp,gl,.13,H*.2)}},
 sakura(x,W,H,R,d,m,gl,ac){const g=x.createLinearGradient(0,0,0,H);g.addColorStop(0,rgba(mix(d,BLK,.2)));g.addColorStop(.55,rgba(m));g.addColorStop(1,rgba(mix(gl,d,.5)));x.fillStyle=g;x.fillRect(0,0,W,H);glow(x,W*.25,H*.3,H,gl,.4);stars(x,W,H,R,50,.3);
  fillRidge(x,ridgePts(W,R,H*.84,H*.22,1),H,rgba(mix(m,d,.55)),rgba(gl,.2),1.5);fog(x,W,H,H*.6,gl,.18,H*.3);
  const bl=(bx,by)=>{for(let k=0;k<5;k++){const rr=5+R()*11;x.fillStyle=rgba(R()<.5?mix(ac,WHT,.25):mix(gl,WHT,.55),.5+R()*.35);x.beginPath();x.arc(bx+(R()-.5)*34,by+(R()-.5)*34,rr,0,7);x.fill()}};
  x.lineCap="round";const br=(x0,y0,ang,len,w,dep)=>{if(dep>7||len<12)return;const x1=x0+Math.cos(ang)*len,y1=y0+Math.sin(ang)*len;x.strokeStyle=rgba(mix(d,BLK,.6));x.lineWidth=w;x.beginPath();x.moveTo(x0,y0);x.lineTo(x1,y1);x.stroke();if(dep>=4)bl(x1,y1);br(x1,y1,ang+.28+R()*.4,len*.8,w*.7,dep+1);if(R()<.85)br(x1,y1,ang-.28-R()*.4,len*.78,w*.68,dep+1)};
  br(W+30,H*.12,Math.PI*.96,H*.26,22,0);br(W+30,H*.5,Math.PI*1.02,H*.2,14,1);br(-30,H*.22,-.1,H*.17,12,2);
  for(let i=0;i<120;i++){const px=R()*W,py=R()*H,s=3+R()*5;x.save();x.translate(px,py);x.rotate(R()*6);x.fillStyle=rgba(mix(ac,WHT,.3),.35+R()*.45);x.beginPath();x.ellipse(0,0,s,s*.55,0,0,7);x.fill();x.restore()}},
 liquid(x,W,H,R,d,m,gl,ac){const g=x.createLinearGradient(0,0,W,H);g.addColorStop(0,rgba(mix(d,BLK,.25)));g.addColorStop(1,rgba(mix(d,m,.35)));x.fillStyle=g;x.fillRect(0,0,W,H);
  x.globalCompositeOperation="screen";[m,gl,ac,gl,m].forEach(c=>glow(x,R()*W,R()*H,H*(.5+R()*.4),c,.33));x.globalCompositeOperation="source-over";
  for(let b=0;b<6;b++){const y0=H*(.12+b*.14),ph=R()*6,amp=H*(.07+R()*.06),th=H*.17,top=[],bot=[];for(let i=0;i<=W;i+=10){const t=i/W;top.push(y0+Math.sin(t*3.2+ph)*amp+Math.sin(t*7+ph*2)*amp*.35);bot.push(y0+th+Math.sin(t*3.2+ph+.8)*amp+Math.sin(t*6+ph)*amp*.4)}
   x.beginPath();top.forEach((y,i)=>i?x.lineTo(i*10,y):x.moveTo(0,y));for(let i=bot.length-1;i>=0;i--)x.lineTo(i*10,bot[i]);x.closePath();const gr=x.createLinearGradient(0,y0-amp,0,y0+th+amp);gr.addColorStop(0,rgba(mix(gl,WHT,.25),.3));gr.addColorStop(.5,rgba(mix(m,gl,.5),.1));gr.addColorStop(1,rgba(ac,.05));x.fillStyle=gr;x.fill();
   x.strokeStyle=rgba(WHT,.24);x.lineWidth=2;x.beginPath();top.forEach((y,i)=>i?x.lineTo(i*10,y):x.moveTo(0,y));x.stroke();x.strokeStyle=rgba(mix(ac,WHT,.4),.12);x.lineWidth=1.2;x.beginPath();bot.forEach((y,i)=>i?x.lineTo(i*10,y):x.moveTo(0,y));x.stroke()}
  const gg=x.createRadialGradient(W*.8,H*.1,0,W*.8,H*.1,H);gg.addColorStop(0,"rgba(255,255,255,.1)");gg.addColorStop(1,"rgba(255,255,255,0)");x.fillStyle=gg;x.fillRect(0,0,W,H)},
 galaxy(x,W,H,R,d,m,gl,ac){x.fillStyle=rgba(mix(d,BLK,.6));x.fillRect(0,0,W,H);stars(x,W,H,R,320,1);const cx=W*.62,cy=H*.5;x.globalCompositeOperation="screen";glow(x,cx,cy,H*.95,m,.38);glow(x,W*.2,H*.8,H*.6,gl,.14);
  x.save();x.translate(cx,cy);x.rotate(-.5);x.scale(1,.44);for(let arm=0;arm<2;arm++)for(let i=0;i<5200;i++){const t=Math.pow(R(),.8)*4.8,a=t*1.3+arm*Math.PI+(R()-.5)*.55*(1-t/6),r=t*H*.24+R()*12;x.fillStyle=rgba(mix(ac,gl,Math.min(1,t/4.8)),.05+R()*.3*(1-t/6));x.beginPath();x.arc(Math.cos(a)*r,Math.sin(a)*r,R()*2.2+.3,0,7);x.fill()}x.restore();
  glow(x,cx,cy,H*.28,mix(ac,WHT,.5),.7);x.globalCompositeOperation="source-over"}
});

const cache = new Map<string, string>()

// Drawing one costs several milliseconds: a long grid draws them a few at a time, between frames.
const waiting: (() => void)[] = []
function draw() {
  const until = performance.now() + 8
  do waiting.shift()?.(); while (waiting.length && performance.now() < until)
  if (waiting.length) setTimeout(draw, 16)
}
/** `artUrl` without holding up the screen: at once when drawn before, else soon. Returns how to give up. */
export function artSoon(scene: Scene, pal: Pal, seed: number, done: (url: string) => void): () => void {
  const hit = cache.get(scene + pal.join('') + seed + 'tile')
  if (hit) { done(hit); return () => {} }
  const job = () => done(artUrl(scene, pal, seed))
  if (waiting.push(job) === 1) setTimeout(draw, 0)
  return () => { const i = waiting.indexOf(job); if (i >= 0) waiting.splice(i, 1) }
}
/** size: 'tile' for small covers, 'full' for wallpapers and heroes */
export function artUrl(scene: Scene, pal: Pal, seed: number, size: 'tile' | 'full' = 'tile'): string {
  const key = scene + pal.join('') + seed + size
  const hit = cache.get(key)
  if (hit) return hit
  const W = size === 'full' ? 1600 : 800, H = size === 'full' ? 900 : 450
  const c = document.createElement('canvas'); c.width = W; c.height = H
  const x = c.getContext('2d')!
  const R = rng(seed), P = pal.map(hex)
  ;(SC[scene] ?? SC.peaks)(x, W, H, R, P[0], P[1], P[2], P[3])
  const url = c.toDataURL('image/jpeg', size === 'full' ? 0.88 : 0.82)
  cache.set(key, url)
  return url
}
