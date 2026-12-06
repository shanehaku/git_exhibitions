import {createScene} from '../viewer/scene.js?v=10';
import {comparisonTimeline,scientificControls,scientificLegend,revealEvidenceLink} from './activation-controls.js?v=10';

const $=id=>document.getElementById(id);
const size=$('pointSize'),scopeControls=$('viewScope'),reset=$('reset');
const message=$('message');
try {
  const url=new URL(location.href);
  const south=url.searchParams.get('scene')==='south_gable';
  const id=south?'south_gable':'freiburg1_room';
  $('scopeGuide').hidden=!south;
  if(url.searchParams.has('scene')&&url.searchParams.get('scene')!==id){
    url.searchParams.set('scene',id);
    history.replaceState(null,'',url);
  }
  const response=await fetch('../../manifests/loops/'+id+'.json');
  if(!response.ok)throw Error('無法取得案例資料');
  const m=await response.json();
  if(south){
    const title='南樓窗列｜跨窗錯位';
    document.title=title+' · Camera GO × Ours';
    $('title').textContent=title;$('meta').textContent='COLMAP · South Building';
    $('photo').src='../../figures/loops/south_gable/source.webp';
    $('photo').alt='South Building 正面實拍，綠框圈出兩窗共享的外牆';
    $('credit').href='https://colmap.github.io/datasets.html';$('credit').textContent='COLMAP · South Building · Christopher Zach';
    $('observation0').textContent='綠框內窗框右側的亮邊，以及相鄰的磚面。';
    $('observation1').textContent='切換修正前後，再開啟來源分色。青色是前一窗的重建，紫色是後一窗。局部範圍顯示兩窗對同一張照片的重建。';
    $('observation2').textContent='窗框邊緣在修正後略有橫向錯開。';
    $('observation3').textContent='同一帶的位移較明顯，磚面點覆到亮窗框前方。';
    $('southLink').setAttribute('aria-current','page');$('roomLink').removeAttribute('aria-current');
    $('metricDetail').textContent='所選外牆上 '+m.facade_pairs.toLocaleString()+' 組同影像像素的重投影間距中位數，依 Pre-LC、Camera GO、Ours 為 '+m.reprojection_px.map(v=>v.toFixed(2)).join('、')+' 像素。這是重複預測在影像上的間距。';
    $('observedMetric').hidden=false;
    $('sourceDetail').textContent='比較 W'+String(m.window).padStart(2,'0')+' 與 W'+String(m.neighbor).padStart(2,'0')+'，兩窗各自重建實拍影格 '+m.anchor_frame+'。完整範圍每欄顯示 '+m.count.toLocaleString()+' 個取樣點。';
  }else{
    $('sourceDetail').textContent='觀測窗 W'+String(m.window).padStart(2,'0')+'。'+m.frames.length+' 個來源影格，每欄顯示 '+m.count.toLocaleString()+' 個取樣點。此案例評估指定隔板邊緣的外觀。';
  }
  $('follow').textContent='進度改變時，兩欄共同跟隨同一來源影格的觀察視角。';
  if(m.point_size){size.value=m.point_size;$('pointValue').value=size.value+' px';}
  const viewer=await createScene($('scene'),m,e=>{if(e.error)message.textContent=e.error;});
  await viewer.setMethod('k');await viewer.setMode('split');viewer.setPointSize(+size.value);
  let scope=m.default_roi||'all',color='rgb',queue=Promise.resolve();
  if(m.default_roi){
    if(scopeControls)scopeControls.hidden=false;
    if(reset)reset.hidden=true;
  }
  const showSupport=comparisonTimeline(viewer);
  const sources=south?['青色 · 前一窗的觀測','紫色 · 後一窗的觀測']:['青色 · 前五個影格','紫色 · 後四個影格'];
  async function select(key){
    const support=key==='support';
    if(support)showSupport(true);
    await viewer.setColor(key,{roi:support?'all':scope});
    if(!support)showSupport(false);
    color=key;
    for(const b of document.querySelectorAll('[data-color]'))b.setAttribute('aria-pressed',String(b.dataset.color===key));
    scientificLegend(key,sources);
  }
  function act(fn){queue=queue.then(fn).catch(e=>{message.textContent=e.message;});}
  scientificControls(viewer,m,select,act);
  for(const input of scopeControls?.querySelectorAll('input')??[]){
    input.onchange=()=>act(async()=>{
      scope=input.value==='focus'?m.default_roi:'all';
      await select(color);
      await viewer.setPreset(scope==='all'?'all':'presentation');
    });
  }
  if(reset)reset.onclick=()=>act(()=>viewer.setPreset('presentation'));
  size.oninput=()=>{viewer.setPointSize(+size.value);$('pointValue').value=size.value+' px';};
  await select('rgb');await viewer.setPreset('presentation');
  revealEvidenceLink();
  message.textContent='';
  window.exhibitViewer=viewer;document.body.dataset.ready='true';
} catch(e){message.textContent='載入失敗 · '+e.message;}
