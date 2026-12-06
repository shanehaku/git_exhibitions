import {createScene} from '../viewer/scene.js?v=10';
import {comparisonTimeline,scientificControls,scientificLegend,revealEvidenceLink} from './activation-controls.js?v=10';

const query=s=>document.querySelector(s);
const msg=query('#message');
try {
  const response=await fetch(document.body.dataset.manifest);
  if(!response.ok)throw Error('無法取得案例資料');
  const m=await response.json();
  const viewer=await createScene(query('#scene'),m,e=>{if(e.error)msg.textContent=e.error;});
  const size=query('#pointSize');
  document.body.dataset.layout='split';
  await viewer.setMethod('k');await viewer.setMode('split');
  size.oninput=()=>{viewer.setPointSize(+size.value);query('#pointValue').value=size.value+' px';};
  size.oninput();
  const focusScope=document.body.dataset.focusScope;
  const crossLink=()=>location.hash==='#cross'||location.hash==='#seam';
  const scopes={within:'within_mask',cross:'trial_crop',hotspot:'hotspot',all:'all'};
  let region=m.whole_window?'hotspot':crossLink()?'cross':focusScope;
  let source='all',texture=false,color='rgb',queue=Promise.resolve();
  const photos=[...document.querySelectorAll('[data-frame]')];
  const primaryPhoto=query('#regionPhoto');
  const sourceInfo=[query('#observation0')?.textContent,query('#observation1')?.textContent];
  const showSupport=comparisonTimeline(viewer);

  function regionInfo(){
    for(const b of document.querySelectorAll('[data-scope]'))b.setAttribute('aria-pressed',String(b.dataset.scope===region));
    if(m.whole_window){
      query('#wholeWindow').setAttribute('aria-pressed',String(region==='all'));
      query('#focusRegion').setAttribute('aria-pressed',String(region==='hotspot'));
      query('#texture').setAttribute('aria-pressed',String(texture));
      query('#allFrames').setAttribute('aria-pressed',String(source==='all'));
      for(const p of photos)p.setAttribute('aria-pressed',String(p.dataset.frame===source));
    }
    if(!m.within)return;
    const rows=region==='within'?m.within_rows:region==='cross'?m.trial_rows:
      [['完整兩窗',m.summary.points.toLocaleString()+' 個取樣點／方法']];
    const dl=query('#scopeMetrics');
    dl.replaceChildren(...rows.map(([term,value])=>{
      const row=document.createElement('div'),t=document.createElement('dt'),v=document.createElement('dd');
      t.textContent=term.replace('PreLC','Pre-LC');v.textContent=value.replace('PreLC／GO','Pre-LC／Camera GO');
      row.append(t,v);return row;
    }));
    dl.nextElementSibling.hidden=region==='all';
    primaryPhoto.src=primaryPhoto.dataset.root+(region==='within'?m.within_photo:m.figures[0].path);
    if(focusScope==='within'){
      query('#observation0').textContent=region==='cross'?'綠框內同一張照片拍到的外牆與窗列。':sourceInfo[0];
      query('#observation1').textContent=region==='cross'?'切換來源分色，旋轉視角比較兩窗的接縫。':sourceInfo[1];
    }
  }
  function sourceLegend(){
    if(region==='within')return ['青色 · 同窗的基準影格','紫色 · 同窗另一影格'];
    if(region==='cross')return ['青色 · 前一窗的重建','紫色 · 後一窗的重建'];
    if(source!=='all'||region==='hotspot')return '目前只顯示一個來源影格。';
    return '每個來源影格各有顏色，用來辨認表面的不同觀測。';
  }
  async function select(key){
    const support=key==='support';
    if(support)showSupport(true);
    const coloring=key==='layer'?(region==='within'?'within_layer':region==='cross'?'layer':'frame'):key;
    await viewer.setColor(coloring,{roi:support?'all':scopes[region],source:support?'all':source});
    if(!support)showSupport(false);
    color=key;
    for(const b of document.querySelectorAll('[data-color]'))b.setAttribute('aria-pressed',String(b.dataset.color===key));
    scientificLegend(key,key==='layer'?sourceLegend():null);
  }
  function apply(task){queue=queue.then(task).catch(e=>{msg.textContent=e.message;});}
  async function scope(next,frame='all',nearTexture=false){
    region=next;source=frame;texture=nearTexture;
    regionInfo();
    await select(color);
    if(texture)viewer.setAngle('front',true);
    else if(region==='all'&&m.within)await viewer.setPreset('all');
    else viewer.setAngle('front',false);
  }

  scientificControls(viewer,m,select,apply);
  for(const b of document.querySelectorAll('[data-scope]'))b.onclick=()=>apply(()=>scope(b.dataset.scope));
  if(m.whole_window){
    query('#texture').onclick=()=>apply(()=>scope('all','all',!texture));
    query('#focusRegion').onclick=()=>apply(()=>scope('hotspot'));
    query('#wholeWindow').onclick=()=>apply(()=>scope('all'));
    for(const p of photos)p.onclick=()=>apply(()=>scope('all',source===p.dataset.frame?'all':p.dataset.frame));
    query('#allFrames').onclick=()=>apply(()=>scope('all'));
  }
  const reset=query('#reset');
  if(reset)reset.onclick=()=>viewer.setPreset('presentation');
  if(m.within)window.addEventListener('hashchange',()=>{if(crossLink())apply(()=>scope('cross'));});
  await scope(region);
  revealEvidenceLink();
  msg.textContent='';window.exhibitViewer=viewer;document.body.dataset.ready='true';
} catch(e){msg.textContent='點雲載入失敗 · '+e.message;}
