import {createScene} from '../viewer/scene.js?v=integrated-4';
import {activationHex,sourceColors} from '../viewer/activation.js?v=14';

const by=id=>document.getElementById(id);
const root=new URL('../../',import.meta.url);
const params=new URLSearchParams(location.search);
const courtyard=params.get('scene')==='court';
const scene=courtyard?'court':'office';
const featureTab=courtyard?'texture':'local';
const featureButton=document.querySelector('[data-tab="local"]');
if(courtyard){
  featureButton.dataset.tab=featureTab;
  featureButton.textContent='紋理錯誤';
}
const officeWallView={
  "view": "whole",
  "scope": "all",
  "phase": 100,
  "color": "rgb",
  "pointSize": 2.2,
  "camera": {
    "position": [
      0.9445404604356089,
      -8.11954103492064,
      -2.1699106637105867
    ],
    "up": [
      0.5918517091908274,
      -0.4025203537971661,
      0.6983472768665328
    ],
    "target": [
      0.7913592682752358,
      -0.7854127338548489,
      2.187228785000043
    ],
    "fov": 17.732775244746495,
    "zoom": 1,
    "near": 0.0002512444469236872,
    "far": 25124.44469236872,
    "aspect": 1.8140589569160999
  }
};
const tabs=[...document.querySelectorAll('[data-tab]')];
const archive=courtyard?'exhibits/E21/?legacy=1':'exhibits/rgb-loops/?scene=freiburg1_room&legacy=1';
const cases=courtyard
  ?[['court-49-lc','RGB 17／432','GT 輔助閉環'],['court-50-lc','RGB 20／534','GT 輔助閉環']]
  :[['office-desk-lc','RGB 149／1106','RGB 量測'],['office-wall-lc','RGB 191／1191','GT 點對擬合']];
const localPhoto=courtyard?'figures/E21/within.jpg':'figures/loops/freiburg1_room/source.webp';
const file=path=>new URL(path,root).href;
const assetVersion=id=>id==='court-local'||id==='office-full'?'?v=7':id==='office-local'?'?v=6':'?v=5';
const layers=['參考子窗','移動子窗'];
const cache=new Map();
const defaultView=courtyard?featureTab:officeWallView.view;
let tab=tabs.some(b=>b.dataset.tab===params.get('view'))?params.get('view'):defaultView;
const defaultScope=()=>!courtyard&&tab===officeWallView.view?officeWallView.scope:'';
let scope=params.get('scope')||defaultScope();
const atWall=()=>!courtyard&&tab===officeWallView.view&&scope===officeWallView.scope;
const defaultPhase=()=>atWall()?officeWallView.phase:tab==='whole'?0:100;
let phase=defaultPhase();
let viewer,data,work=Promise.resolve();
by('meta').textContent=courtyard?'Oxford Spires · Keble-03':'TUM RGB-D · Freiburg 1 Room';
by(scene+'-link').setAttribute('aria-current','page');
by('archive').href=file(archive);
const selected=id=>by(id).querySelector('input:checked')?.value;
const initialPair=cases.some(([key])=>key===params.get('pair'))?params.get('pair'):cases[0][0];
showChoices('pair',cases,initialPair);

function showChoices(id,options,value){
  const group=by(id);
  const restoreFocus=group.contains(document.activeElement);
  group.replaceChildren(...options.map(([key,name])=>{
    const label=document.createElement('label');
    const radio=document.createElement('input');
    const caption=document.createElement('span');
    Object.assign(radio,{type:'radio',name:id,value:key,checked:key===value});
    caption.textContent=name;
    label.append(radio,caption);
    return label;
  }));
  if(restoreFocus)group.querySelector('input:checked')?.focus({preventScroll:true});
}

function run(fn){
  work=work.then(fn).catch(e=>{
    by('message').textContent='載入失敗 · '+e.message;
    document.body.dataset.ready='false';
  });
}
async function fetchAsset(id){
  if(!cache.has(id)){
    const r=await fetch(file('data/integrated/'+id+'.json'+assetVersion(id)));
    if(!r.ok)throw new Error('點雲資料暫缺');
    cache.set(id,await r.json());
  }
  return cache.get(id);
}
function url(){
  const next=new URL(location.href);
  next.searchParams.set('scene',scene);
  next.searchParams.set('view',tab);
  if(tab!=='texture'&&next.hash==='#texture-reference')next.hash='';
  if(tab==='measurement'){
    next.searchParams.set('pair',selected('pair'));
    next.searchParams.delete('scope');
  }else{
    next.searchParams.set('scope',scope);
    next.searchParams.delete('pair');
  }
  history.replaceState(null,'',next);
}
function drawLegend(){
  const key=by('legend');
  key.replaceChildren();
  const color=selected('color');
  if(color==='lambda'){
    const bar=document.createElement('i');
    bar.className='integrated-bar';
    bar.style.background='linear-gradient(90deg,'+Array.from({length:65},(_,i)=>activationHex(i/64)).join(',')+')';
    const left=document.createElement('span');
    left.textContent='左側影格分色';
    const right=document.createElement('span');
    right.textContent='右側 λ · 0 Early';
    key.append(left,right,bar,'1 Late');
  }
  if(color==='layer'){
    const names=data.layers||layers;
    names.forEach((label,i)=>{
      const tag=document.createElement('span'),dot=document.createElement('i');
      tag.className='integrated-label';
      dot.style.background=sourceColors[i];
      tag.append(dot,label);key.append(tag);
    });
  }
  if(color==='window')key.textContent='顏色區分不同子窗';
}
function showPhase(){
  by('phase').value=phase;
  by('phase-value').value=phase+'%';
  viewer?.setAlpha(phase/100);
}
async function style(){
  await viewer.setColor(selected('color'),{roi:data.scopes[scope].roi});
  drawLegend();
}
async function mount(resetColor=true){
  document.body.dataset.ready='false';
  by('message').textContent='載入點雲…';
  const measure=tab==='measurement';
  const texture=courtyard&&tab===featureTab;
  const key=measure?selected('pair'):scene+'-'+(tab===featureTab?'local':'full');
  data=await fetchAsset(key);
  const keys=Object.keys(data.scopes);
  if(!keys.includes(scope))scope=keys[0];
  by('title').textContent=courtyard?'庭院窗列':tab==='whole'?'辦公室窗下牆面':'辦公室隔板';
  tabs.forEach(b=>b.setAttribute('aria-pressed',b.dataset.tab===tab));
  by('pair-row').hidden=!measure||cases.length<2;
  by('range-row').hidden=measure||keys.length<2;
  const rangeLabels={'all':'全部子窗','1-2':'1–2','1-4':'1–4','3-6':'3–6','5-8':'5–8','6-8':'6–8'};
  showChoices('range',keys.map(id=>[id,rangeLabels[id]||id]),scope);
  by('timeline').hidden=measure;
  by('left').textContent=measure?'Before LC':courtyard?'Camera GO · Sim(3)':'Camera GO · SL(4)';
  by('right').textContent=measure?'套用 LC 量測':'Ours';
  by('evidence').hidden=tab==='whole';
  by('texture-sampled').hidden=!texture;
  by('texture-reference').hidden=!texture;
  by('texture-link').hidden=!texture;
  if(tab!=='whole'){
    by('photo').src=file(measure?data.photo:localPhoto);
    by('photo-caption').textContent=measure?cases.find(r=>r[0]===key).slice(1).join(' · '):
      courtyard?'窗框與磚帶 · W17＋W18':'木隔板 · 完整子窗';
  }
  const oldColor=selected('color');
  const options=measure?[['layer','雙色觀測'],['rgb','原色']]:[['rgb','原色'],['lambda','影格分色／Activation λ']];
  if(tab==='whole')options.push(['window','Pre-LC 子窗分色']);
  const color=!resetColor&&options.some(([id])=>id===oldColor)
    ?oldColor:atWall()&&phase===officeWallView.phase?officeWallView.color:tab==='whole'&&phase===0?'window':options[0][0];
  showChoices('color',options,color);
  viewer?.dispose();
  const version=assetVersion(key);
  const resolved=d=>({...d,path:file(d.path+version)});
  const dense=texture&&Boolean(data.interactive_preview_points);
  viewer=await createScene(by('scene'),{...data,presentation:data.scopes[scope].view,
    initial_split_color:dense?color:null,
    distinct_windows:courtyard,
    attributes:Object.fromEntries(Object.entries(data.attributes).map(([k,d])=>[k,resolved(d)])),
    methods:data.methods.map(method=>({...method,geometry:resolved(method.geometry)})),
    saved_camera:atWall()?officeWallView.camera:null,
    camera_track:null,
    camera_overlay:data.camera_overlay?file(data.camera_overlay+version):null
  });
  if(!dense){
    await viewer.setMethod(measure?'lc':'k');
    await viewer.setMode('split');
  }
  await viewer.setPreset('presentation');
  if(atWall()&&resetColor){
    by('point-size').value=officeWallView.pointSize;
    by('point-value').value=officeWallView.pointSize.toFixed(1);
  }
  viewer.setPointSize(by('point-size').value);
  if(dense)drawLegend();
  else await style();
  if(!measure)showPhase();
  window.exhibitViewer=viewer;
  by('message').textContent='';
  document.body.dataset.ready='true';
  url();
  if(texture&&location.hash==='#texture-reference')by('texture-reference').scrollIntoView();
}
tabs.forEach(b=>b.onclick=()=>run(async()=>{
  tab=b.dataset.tab;scope=defaultScope();phase=defaultPhase();await mount();
}));
by('range').onchange=()=>run(async()=>{
  scope=selected('range');await mount(false);
});
by('pair').onchange=()=>run(()=>mount());
by('color').onchange=()=>run(async()=>{
  if(selected('color')==='window'){phase=0;showPhase();}
  await style();
});
by('phase').oninput=()=>{phase=+by('phase').value;showPhase();};
document.querySelectorAll('[data-at]').forEach(b=>b.onclick=()=>{phase=+b.dataset.at;showPhase();});
by('point-size').oninput=()=>{
  const value=+by('point-size').value;
  by('point-value').value=value.toFixed(1);viewer?.setPointSize(value);
};
run(()=>mount());
