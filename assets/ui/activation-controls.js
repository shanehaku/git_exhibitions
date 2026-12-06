import {activationLegend,protocol} from '../viewer/activation.js?v=9';

export {activationLegend};
export function scientificControls(viewer,manifest,select,queue){
  const toolbar=document.querySelector('.toolbar');
  const colors=toolbar.querySelector('[aria-label="著色"]');
  function mode(key,label){
    const b=document.createElement('button');b.dataset.color=key;b.textContent=label;
    b.setAttribute('aria-pressed','false');b.onclick=()=>queue(()=>select(key));colors.append(b);
  }
  if(manifest.attributes?.strain)mode('strain','形變應變');
  if(!manifest.camera_overlay)return;
  mode('support','支援點');
  const row=document.createElement('div');
  row.className='camera-controls';row.setAttribute('role','group');row.setAttribute('aria-label','相機疊圖');
  row.innerHTML='<label><input type="checkbox" id="showCameras" checked> 相機位置與軌跡</label>';
  const key=document.createElement('div');key.className='camera-key';key.hidden=true;
  for(const [role,label] of Object.entries({frame:'一般相機',first:'First',interior:'Interior',last:'Last',lc:'LC 影格／圖錨點',trajectory:'軌跡'})){
    const item=document.createElement('span'),marker=document.createElement('i');
    if(protocol.camera[role])marker.style.setProperty('--marker',protocol.camera[role]);
    marker.className=role;
    item.append(marker,label);key.append(item);
  }
  row.append(key);toolbar.after(row);
  const toggle=row.querySelector('input');
  function update(){
    queue(async()=>{
      const shown=toggle.checked;
      try {
        await viewer.setCameraOverlay(shown);
        key.hidden=!shown;
      } catch(error){
        toggle.checked=false;key.hidden=true;
        throw error;
      }
    });
  }
  toggle.onchange=update;
  update();
}
export function scientificLegend(legend,key){
  if(key==='support'){
    legend.innerHTML='<span class="support-key"><i></i>Early support</span><span class="support-key late"><i></i>Late support</span><span>Pre-LC · 實際取樣支援點</span>';
    [...legend.querySelectorAll('i')].forEach((i,j)=>i.style.background=protocol.support[j?'late':'early']);
  }
  if(key==='strain'){
    legend.innerHTML='<span>右窗 · 鄰點的相對伸縮</span><span class="strain-key">0 <i></i> 100%</span><span>灰色 · 區域外／無資料</span>';
    legend.querySelector('i').style.background='linear-gradient(90deg,'+protocol.strain.srgb.join(',')+')';
  }
}
