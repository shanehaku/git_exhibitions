import {createScene} from '../viewer/scene.js?v=9';
import {activationLegend,scientificControls,scientificLegend} from './activation-controls.js?v=9';
const $=id=>document.getElementById(id);
const buttons=[...document.querySelectorAll('[data-color]')];
const progress=$('progress'),play=$('play'),size=$('pointSize');
const scopeControls=$('viewScope'),focus=$('scopeFocus'),reset=$('reset');
let timer=0;
function stop(){cancelAnimationFrame(timer);timer=0;play.textContent=+progress.value===100?'重播':'播放';}
try {
  const scene=new URL(location.href).searchParams.get('scene');
  const south=scene==='south_gable';
  const id=south?scene:'freiburg1_room';
  if(south){
    document.title='南樓窗列 · 跨窗錯位';
    $('title').textContent='南樓窗列';$('photo').src='../../figures/loops/south_gable/source.webp';
    $('photo').alt='South Building 正面實拍，綠框圈出兩窗共享的外牆';
    $('credit').href='https://colmap.github.io/datasets.html';$('credit').textContent='COLMAP · South Building · Christopher Zach';
    $('look').textContent='看窗框右側的亮邊';
    $('finding').textContent='兩窗各重建了同一張照片。從 0% 拉到 100%，觀察右窗的窗框與磚面橫向錯開。兩層分色可辨認兩次觀測。';
    $('southLink').setAttribute('aria-current','page');$('roomLink').removeAttribute('aria-current');
  }
  if(new URL(location.href).searchParams.has('scene'))history.replaceState(null,'','?scene='+id);
  const response=await fetch('../../manifests/loops/'+id+'.json');
  if(!response.ok)throw Error('無法取得展示資料');
  const m=await response.json();
  if(m.point_size){size.value=m.point_size;$('pointValue').value=size.value+' px';}
  const viewer=await createScene($('scene'),m,e=>{if(e.error)$('message').textContent=e.error;});
  await viewer.setMethod('k');await viewer.setMode('split');viewer.setPointSize(+size.value);
  let scope=m.default_roi||'all';
  if(m.default_roi){
    // Cached HTML and separately uploaded batches can omit either optional control.
    if(focus)focus.checked=true;
    if(scopeControls)scopeControls.hidden=false;
    if(reset)reset.hidden=true;
    await viewer.setROI(scope);
  }
  await viewer.setPreset('presentation');
  const layer=south?'青色 W05 · 紫色 W06，同一張實拍的兩次重建。':'青色為前五幀，紫色為後四幀。';
  const legend=$('legend');
  const descriptions={rgb:'原始影像色彩',layer};
  let queue=Promise.resolve(),color='rgb';
  async function select(key){
    const support=key==='support';
    if(support){stop();seek(0);}
    play.disabled=progress.disabled=support;
    await viewer.setROI(support?'all':scope);await viewer.setColor(key);color=key;
    for(const b of document.querySelectorAll('[data-color]'))b.setAttribute('aria-pressed',String(b.dataset.color===key));
    if(key==='lambda')activationLegend(legend);
    else if(support)scientificLegend(legend,key);
    else legend.textContent=descriptions[key];
  }
  function act(fn){queue=queue.then(fn).catch(e=>{$('message').textContent=e.message;});}
  scientificControls(viewer,m,select,act);
  for(const b of buttons)b.onclick=()=>act(async()=>{
    await select(b.dataset.color);
  });
  function seek(v){progress.value=v;viewer.setAlpha(+progress.value/100);$('progressValue').value=progress.value+'%';}
  progress.oninput=()=>{stop();seek(+progress.value);};
  play.onclick=()=>act(async()=>{
    if(timer){stop();return;}
    if(+progress.value===100)seek(0);
    const start=performance.now()-progress.value*50;play.textContent='暫停';
    function tick(now){seek(Math.min(100,(now-start)/50));if(+progress.value<100)timer=requestAnimationFrame(tick);else stop();}
    timer=requestAnimationFrame(tick);
  });
  size.oninput=()=>{viewer.setPointSize(+size.value);$('pointValue').value=size.value+' px';};
  for(const input of scopeControls?.querySelectorAll('input')??[]){
    input.onchange=()=>act(async()=>{
      scope=input.value==='focus'?m.default_roi:'all';
      await select(color);
      await viewer.setPreset(scope==='all'?'all':'presentation');
    });
  }
  if(reset)reset.onclick=()=>act(()=>viewer.setPreset('presentation'));
  $('follow').textContent='跟隨影格 '+(m.anchor_frame||m.frames[4])+' · 拖曳旋轉，滾輪縮放，雙擊回正';
  $('meta').textContent=south?'South Building · W05 ＋ W06 · 17 張實拍 · '+m.facade_pairs.toLocaleString()+' 對外牆像素':
    'Freiburg 1 · W02 · '+m.frames.length+' 張實拍 · '+m.count.toLocaleString()+' 點／窗';
  seek(100);play.disabled=progress.disabled=false;$('message').textContent='';
  window.exhibitViewer=viewer;document.body.dataset.ready='true';
  window.addEventListener('pagehide',stop,{once:true});
} catch(e){$('message').textContent='載入失敗 · '+e.message;}
