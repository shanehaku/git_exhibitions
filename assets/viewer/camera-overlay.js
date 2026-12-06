import {Vector3} from 'three';
import {protocol} from './activation.js?v=10';

export function cameraOverlay(container,root,path,signal){
  let data, request, canvas, context, enabled=false;
  const palette=protocol.camera, v=new Vector3();
  function load(){
    if(!request){
      const url=new URL(path,root);
      if(!path||!url.href.startsWith(root.href))throw Error('此案例沒有封存相機資料');
      request=fetch(url,{signal}).then(r=>{
        if(!r.ok)throw Error('無法載入封存相機資料');
        return r.json();
      }).then(m=>data=m.windows).catch(e=>{request=null;throw e;});
    }
    return request;
  }
  function begin(width,height){
    if(!canvas||!enabled)return;
    const ratio=Math.min(devicePixelRatio,2);
    const w=Math.round(width*ratio),h=Math.round(height*ratio);
    if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h;}
    context.setTransform(ratio,0,0,ratio,0,0);context.clearRect(0,0,width,height);
  }
  function draw(camera,alpha,left,width,height){
    if(!data||!enabled)return;
    const ctx=context;
    function coords(pre,go){
      v.fromArray(pre).lerp(new Vector3().fromArray(go),alpha).project(camera);
      return v.z>=-1&&v.z<=1&&Number.isFinite(v.x)?[left+(v.x+1)*width/2,(1-v.y)*height/2]:null;
    }
    function line(a,b){
      if(a&&b){ctx.moveTo(...a);ctx.lineTo(...b);}
    }
    ctx.save();ctx.beginPath();ctx.rect(left,0,width,height);ctx.clip();
    for(const group of data){
      const points=group.cameras.map(frame=>frame.pre.map((p,i)=>coords(p,frame.go[i])));
      ctx.strokeStyle='#C3CEDA';ctx.lineWidth=1.3;ctx.setLineDash([4,3]);ctx.beginPath();
      for(let i=1;i<points.length;i++)line(points[i-1][0],points[i][0]);
      ctx.stroke();ctx.setLineDash([]);
      ctx.beginPath();
      for(let i=1;i<points.length;i++){
        const a=points[i-1][0],b=points[i][0];
        if(!a||!b)continue;
        const d=Math.hypot(b[0]-a[0],b[1]-a[1]);if(d<14)continue;
        const x=(a[0]+b[0])/2,y=(a[1]+b[1])/2,dx=(b[0]-a[0])/d,dy=(b[1]-a[1])/d;
        line([x-5*dx-3*dy,y-5*dy+3*dx],[x,y]);line([x,y],[x-5*dx+3*dy,y-5*dy-3*dx]);
      }
      ctx.stroke();
      const order=group.cameras.map((frame,i)=>i).sort((a,b)=>Number(group.cameras[a].role!=='frame')-Number(group.cameras[b].role!=='frame'));
      for(const i of order){
        const frame=group.cameras[i],p=points[i],center=p[0],control=frame.role!=='frame';
        if(!center)continue;
        ctx.beginPath();
        for(let j=1;j<p.length;j++){line(center,p[j]);line(p[j],p[j===p.length-1?1:j+1]);}
        ctx.strokeStyle='#E3E9F0';ctx.lineWidth=control?3.8:1.9;ctx.globalAlpha=control?.85:.48;ctx.stroke();
        ctx.lineWidth=control?2.1:1;ctx.strokeStyle=palette[frame.role];ctx.globalAlpha=1;ctx.stroke();
        ctx.beginPath();ctx.arc(...center,control?4:2.1,0,2*Math.PI);ctx.fillStyle=palette[frame.role];ctx.fill();
        if(frame.lc){
          ctx.beginPath();ctx.arc(...center,control?7:5,0,2*Math.PI);ctx.strokeStyle=palette.lc;ctx.lineWidth=2;
          ctx.stroke();
        }
        if(frame.attachment){
          const r=control||frame.lc?10:7;
          ctx.beginPath();ctx.rect(center[0]-r,center[1]-r,2*r,2*r);
          ctx.strokeStyle=palette.lc;ctx.lineWidth=2;ctx.setLineDash([3,2]);
          ctx.stroke();ctx.setLineDash([]);
        }
      }
    }
    ctx.restore();
  }
  return {
    begin,draw,
    async set(on){
      if(on)await load();
      enabled=on;
      if(!canvas&&enabled){
        canvas=document.createElement('canvas');
        canvas.style.cssText='position:absolute;inset:0;width:100%;height:100%;pointer-events:none';
        canvas.setAttribute('aria-hidden','true');container.append(canvas);context=canvas.getContext('2d');
      }
      if(canvas)canvas.hidden=!enabled;
    },
    async supports(){return (await load()).flatMap(g=>[g.early,g.late]);},
    stats(){return {cameras:enabled,trajectory:enabled,frames:data?.reduce((n,g)=>n+g.cameras.length,0)||0,
      lc:Boolean(data?.some(g=>g.cameras.some(f=>f.lc))),attachment:Boolean(data?.some(g=>g.cameras.some(f=>f.attachment)))};},
    dispose(){canvas?.remove();}
  };
}
