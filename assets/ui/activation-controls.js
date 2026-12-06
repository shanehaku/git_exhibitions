import {activationLegend,hasReferenceLambda,protocol,sourceColors} from '../viewer/activation.js?v=10';

export function scientificControls(viewer,manifest,select,queue){
  const toolbar=document.querySelector('.toolbar');
  const colors=toolbar.querySelector('[aria-label="著色"]');
  function mode(key,label){
    const b=document.createElement('button');
    b.type='button';b.dataset.color=key;b.textContent=label;
    b.setAttribute('aria-pressed','false');colors.append(b);
  }
  if(hasReferenceLambda(manifest))mode('reference_lambda','共用參考 λ');
  if(manifest.camera_overlay)mode('support','Early／Late supports');
  if(manifest.attributes?.strain)mode('strain','局部伸縮');
  for(const button of colors.querySelectorAll('[data-color]')){
    button.onclick=()=>queue(()=>select(button.dataset.color));
  }
  if(!manifest.camera_overlay)return;
  const row=document.createElement('div');
  row.className='camera-controls';row.setAttribute('role','group');row.setAttribute('aria-label','相機疊圖');
  row.innerHTML='<label><input type="checkbox" id="showCameras"> 相機位置與軌跡</label>';
  const key=document.createElement('div');
  key.className='camera-key';key.id='cameraKey';key.hidden=true;
  for(const [role,label] of Object.entries({
    frame:'一般相機',first:'First control',interior:'Interior control',last:'Last control',
    lc:'LC 支援影格',attachment:'閉環量測掛接節點',trajectory:'相機軌跡'
  })){
    const item=document.createElement('span'),marker=document.createElement('i');
    marker.style.setProperty('--marker',role==='attachment'?protocol.camera.lc:protocol.camera[role]||'');
    marker.setAttribute('aria-hidden','true');marker.className=role;
    item.append(marker,label);key.append(item);
  }
  row.append(key);toolbar.after(row);
  const toggle=row.querySelector('input');
  toggle.setAttribute('aria-controls',key.id);
  toggle.onchange=()=>queue(async()=>{
    const shown=toggle.checked;
    try {
      await viewer.setCameraOverlay(shown);
      const stats=viewer.stats().cameraOverlay;
      for(const role of ['lc','attachment'])key.querySelector('.'+role).parentElement.hidden=!stats[role];
      key.hidden=!shown;
    } catch(error){
      toggle.checked=false;key.hidden=true;
      throw error;
    }
  });
}

export function scientificLegend(key,sources){
  const legend=document.querySelector('#legend');
  if(key==='lambda'||key==='reference_lambda'){
    activationLegend(legend,key==='reference_lambda');
  }else if(key==='support'){
    legend.innerHTML='<span class="support-key"><i aria-hidden="true"></i>Early support</span><span class="support-key late"><i aria-hidden="true"></i>Late support</span>';
    [...legend.querySelectorAll('i')].forEach((i,j)=>i.style.background=protocol.support[j?'late':'early']);
  }else if(key==='strain'){
    legend.innerHTML='<span>右側 · 相對 Camera GO 的鄰點邊長變化</span><span class="strain-key">0% <i aria-hidden="true"></i> 100%</span><span>灰色 · 無局部量測</span>';
    legend.querySelector('i').style.background='linear-gradient(90deg,'+protocol.strain.srgb.join(',')+')';
  }else if(key==='layer'&&Array.isArray(sources)){
    legend.replaceChildren(...sources.map((label,i)=>{
      const item=document.createElement('span'),marker=document.createElement('i');
      marker.className='swatch';marker.style.background=sourceColors[i];marker.setAttribute('aria-hidden','true');
      item.className='source-key';item.append(marker,label);
      return item;
    }));
  }else{
    legend.textContent=key==='layer'?sources:'影像原色，用於比較表面與紋理。';
  }
}

export function comparisonTimeline(viewer){
  const slider=document.querySelector('#progress'),output=document.querySelector('#progressValue');
  const play=document.querySelector('#play'),ends=[...document.querySelectorAll('[data-progress]')];
  const supportNote=document.querySelector('#supportNote');
  const scope=[...document.querySelectorAll('[data-scope], #viewScope input, #wholeWindow, #focusRegion, #texture, #allFrames, [data-frame]')];
  let timer=0,previous=null;
  function stop(){
    cancelAnimationFrame(timer);timer=0;
    play.textContent=+slider.value===100?'重播':'播放';
  }
  function seek(value){
    slider.value=value;output.value=value+'%';viewer.setAlpha(value/100);
  }
  function choose(value){stop();seek(value);stop();}
  slider.oninput=()=>choose(+slider.value);
  for(const button of ends)button.onclick=()=>choose(+button.dataset.progress);
  play.onclick=()=>{
    if(timer){stop();return;}
    if(+slider.value===100)seek(0);
    const start=performance.now()-slider.value*55;
    play.textContent='暫停';
    function tick(now){
      const value=Math.min(100,Math.floor((now-start)/55));
      if(+slider.value!==value)seek(value);
      if(value===100)stop();else timer=requestAnimationFrame(tick);
    }
    timer=requestAnimationFrame(tick);
  };
  choose(100);
  for(const control of [play,slider,...ends])control.disabled=false;
  window.addEventListener('pagehide',stop,{once:true});
  return on=>{
    if(on&&previous===null){previous=+slider.value;choose(0);}
    if(!on&&previous!==null){choose(previous);previous=null;}
    for(const control of [play,slider,...ends,...scope])control.disabled=on;
    supportNote.hidden=!on;
  };
}

export function revealEvidenceLink(){
  const reveal=()=>{
    const link=document.getElementById(location.hash.slice(1));
    const details=link?.closest('details');
    if(details&&!details.open){details.open=true;link.scrollIntoView();}
  };
  reveal();window.addEventListener('hashchange',reveal);
}
