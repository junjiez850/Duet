'use strict';
// Interwoven contour fields, joined by a wave. The canvas is drawn locally.
function paintDuet(canvas,count=2) {
  if(!canvas)return;
  const ctx=canvas.getContext('2d');
  const w=760,h=176,pi=Math.PI, tau=2*pi;
  canvas.width=w*2;canvas.height=h*2;ctx.scale(2,2);
  const gradient=(x0,x1,colors)=>{
    let g=ctx.createLinearGradient(x0,0,x1,0);
    colors.forEach((c,i)=>g.addColorStop(i/(colors.length-1),c));
    return g;
  };
  const strokes=gradient(9,750,['#29debd00','#21ceab91','#00a58c','#0eafbf','#4792f1','#7065f9','#7461f6','#9a6bea92','#9a6bea00']);
  function glow(cx,cy,r,c) {
    let g=ctx.createRadialGradient(cx,cy,0,cx,cy,r);
    g.addColorStop(0,c+'32');g.addColorStop(.65,c+'19');g.addColorStop(1,c+'00');
    ctx.fillStyle=g;ctx.fillRect(cx-r,cy-r,r*2,r*2);
  }
  if(count<3){glow(275,84,88,'#3cddc6');glow(485,87,88,'#8573ff');}
  else {glow(225,84,74,'#3cddc6');glow(380,84,82,'#408dff');glow(535,87,74,'#8573ff');}
  ctx.strokeStyle=strokes;
  for(let k=0;k<33;k++) {
    ctx.beginPath();ctx.lineWidth=.73;ctx.globalAlpha=.39;
    const t=(k/32-.5)*2;
    for(let i=0;i<=430;i++){
      const x=i/430*w, f=(x-380)/380;
      const y=88+Math.cos(pi*f*4.7+t*1.12)*Math.sin(f*6+t*.38)*(26-12*Math.abs(f))+t*9*Math.cos(f*8.7);
      ctx.lineTo(x,y);
    }
    ctx.stroke();
  }
  for(let side of count<3?[-1,1]:[-1,0,1]){
    ctx.globalAlpha=.95;
    const x=380+side*(count<3?103:155),y=86;
    ctx.save();ctx.translate(x,y);ctx.scale(side||1,1);ctx.rotate(side===0?1.03:.13);if(count>=3&&side)ctx.scale(.82,.82);
    ctx.strokeStyle=gradient(-75,75,side===0?['#0cb9c0','#468dea','#406ff0']:side===1?['#4789f4','#5d63f6','#8054ea']:['#1cadd0','#00ac98','#01b68c']);
    for(let i=0;i<54;i++){
      const t=i/54*tau;
      ctx.beginPath();ctx.lineWidth=.89;ctx.globalAlpha=.67;
      for(let j=0;j<=146;j++){
        const a=j/146*tau;
        const radius=49+17*Math.cos(2*a+t)+7*Math.sin(3*a-t)+4*Math.sin(a+2*t);
        const dx=radius*Math.cos(a)+9*Math.cos(t), dy=radius*Math.sin(a)+8*Math.sin(t+.8);
        ctx.lineTo(dx,dy);
      }
      ctx.closePath();ctx.stroke();
    }
    ctx.restore();
  }
  ctx.globalAlpha=1;
  for(let [x,y,r,c] of [[139,56,2,'#08b6a5'],[180,132,3,'#8dddc8'],[90,105,1.6,'#85cfca'],[381,40,2,'#81c6f0'],[393,134,2,'#81aafa'],[575,45,3,'#a497fa'],[634,121,2,'#a497fa'],[670,66,1.7,'#baaffa']]){
    ctx.fillStyle=c;ctx.beginPath();ctx.arc(x,y,r,0,tau);ctx.fill();
  }
}
