import {activationLegend,scientificControls,scientificLegend} from './activation-controls.js?v=9';
const query=s=>document.querySelector(s);
const buttons=[...document.querySelectorAll('[data-color]')];
const photos=[...document.querySelectorAll('[data-frame]')];
const play=query('#play'), slider=query('#progress'), msg=query('#message');
let timer=0;
function stop(){cancelAnimationFrame(timer);timer=0;play.textContent=+slider.value===100?'重播':'播放';}
function fail(e){stop();msg.textContent='點雲載入失敗 · '+e.message;}
try {
  const response=await fetch(document.body.dataset.manifest);
  if(!response.ok) throw Error('無法取得案例資料');
  const m=await response.json();
  const {createScene}=await import('../viewer/scene.js?v=9');
  const viewer=await createScene(query('#scene'),m,e=>{if(e.error) fail(Error(e.error));});
  const size=query('#pointSize');
  document.body.dataset.layout='split';
  await viewer.setMethod('k');await viewer.setMode('split');
  size.oninput=()=>{viewer.setPointSize(+size.value);query('#pointValue').value=size.value+' px';};
  size.oninput();await viewer.setPreset('presentation');
  const focusScope=document.body.dataset.focusScope||'within';
  let hotspot=false,angle='front',texture=false,region=m.within?focusScope:'all';
  function seek(value){
    slider.value=value;query('#progressValue').value=value+'%';viewer.setAlpha(value/100);
  }
  function run(){
    if(timer){stop();return;}
    if(+slider.value===100) seek(0);
    const start=performance.now()-slider.value*65;
    play.textContent='暫停';
    function tick(now){
      const value=Math.min(100,Math.max(0,Math.floor((now-start)/65)));
      if(value!==+slider.value) seek(value);
      if(value===100)stop();else timer=requestAnimationFrame(tick);
    }
    timer=requestAnimationFrame(tick);
  }
  async function frame(index){
    await viewer.setSource(index,'frame');
    query('#allFrames').setAttribute('aria-pressed',String(index==='all'));
    for(const p of photos)p.setAttribute('aria-pressed',String(p.dataset.frame===index));
  }
  async function windowScope(on){
    if(!m.whole_window)return;
    hotspot=on;texture=false;query('#texture').setAttribute('aria-pressed','false');viewer.setAngle(angle,false);
    if(on){await frame('all');stop();seek(100);stop();}
    await viewer.setROI(on?'hotspot':'all');
    await viewer.setPreset('presentation');
    query('#wholeWindow').setAttribute('aria-pressed',String(!on));
    query('#focusRegion').setAttribute('aria-pressed',String(on));
  }
  function regionInfo(value){
    region=value;
    for(const b of document.querySelectorAll('[data-scope]'))b.setAttribute('aria-pressed',String(b.dataset.scope===region));
    const dl=query('.trial dl'),cover=query('#regionPhoto');
    const rows=region==='within'?m.within_rows:region==='cross'?m.trial_rows:[['完整範圍',m.windows.map(w=>'W'+w).join('／')+' · '+m.summary.points.toLocaleString()+' 點／狀態']];
    dl.replaceChildren(...rows.flatMap(([term,value])=>{const t=document.createElement('dt'),v=document.createElement('dd');t.textContent=term;v.textContent=value;return [t,v];}));
    cover.src=cover.dataset.root+(region==='within'?m.within_photo:m.figures[0].path);
  }
  async function color(key){
    if(key==='layer'){
      await frame('all');
      if(m.whole_window&&hotspot)await windowScope(false);
      if(m.within&&region==='all')regionInfo(focusScope);
    }
    const support=key==='support';
    if(support){stop();seek(0);await frame('all');}
    slider.disabled=play.disabled=support;
    const within=region==='within';
    const scope=within?'within_mask':key==='layer'&&m.attributes.layer_mask?'layer_mask':region==='cross'?'trial_crop':hotspot?'hotspot':'all';
    await viewer.setROI(support||key==='strain'?'all':scope);
    await viewer.setColor(within&&key==='layer'?'within_layer':key);
    if(key==='layer')await viewer.setPreset('presentation');
    for(const b of document.querySelectorAll('[data-color]'))b.setAttribute('aria-pressed',String(b.dataset.color===key));
    const legend=query('#legend');
    if(key==='rgb')legend.textContent='原始影像色彩';
    if(key==='layer'){
      const names=within?m.within_labels:m.layer_labels;
      legend.textContent='青色 '+names[0]+' · 紫色 '+names[1];
    }
    if(key==='lambda')activationLegend(legend);
    if(support||key==='strain')scientificLegend(legend,key);
  }
  // Serialize data/color/filter changes so a slow fetch cannot repaint a newer user selection.
  let queue=Promise.resolve();
  function apply(task){queue=queue.then(task).catch(fail);}
  scientificControls(viewer,m,color,apply);
  for(const b of buttons)b.onclick=()=>apply(()=>color(b.dataset.color));
  for(const b of document.querySelectorAll('[data-scope]'))b.onclick=()=>apply(async()=>{
    regionInfo(b.dataset.scope);stop();seek(100);stop();await color(region==='within'?'layer':'rgb');
    await viewer.setPreset('presentation');
  });
  if(m.whole_window){
    query('#texture').onclick=()=>apply(async()=>{
      const keep=!texture;
      await windowScope(false);await frame('all');await color('rgb');
      stop();seek(100);stop();
      texture=keep;
      angle='front';
      viewer.setAngle(angle,texture);
      query('#texture').setAttribute('aria-pressed',String(texture));
    });
    query('#focusRegion').onclick=()=>apply(async()=>{await windowScope(true);await color('rgb');});
    query('#wholeWindow').onclick=()=>apply(async()=>{await windowScope(false);await frame('all');await color('rgb');});
  }
  for(const p of photos)p.onclick=()=>apply(async()=>{
    if(hotspot){await windowScope(false);await color('rgb');}
    if(buttons.some(b=>b.dataset.color==='layer'&&b.getAttribute('aria-pressed')==='true')) await color('rgb');
    await frame(p.getAttribute('aria-pressed')==='true'?'all':p.dataset.frame);
  });
  query('#allFrames').onclick=()=>apply(async()=>{if(hotspot){await windowScope(false);await color('rgb');}await frame('all');});
  const reset=query('#reset');
  if(reset)reset.onclick=()=>viewer.setPreset('presentation');
  play.onclick=run;
  slider.oninput=()=>{stop();seek(+slider.value);stop();};
  seek(100);slider.disabled=play.disabled=false;window.exhibitViewer=viewer;
  if(m.local_focus){
    const crossLink=()=>location.hash==='#cross'||location.hash==='#seam';
    const update=async()=>{
      regionInfo(crossLink()?'cross':focusScope);
      await color(region==='within'?'layer':'rgb');viewer.setAngle('front');
    };
    await update();
    window.addEventListener('hashchange',()=>{if(crossLink())apply(update);});
  }
  if(m.whole_window){await windowScope(true);await color('rgb');}
  msg.textContent='';document.body.dataset.ready='true';
  window.addEventListener('pagehide',stop,{once:true});
} catch(e){fail(e);for(const b of [...buttons,...photos,play,slider]) b.disabled=true;}
