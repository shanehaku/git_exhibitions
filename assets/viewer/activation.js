import {Color,SRGBColorSpace} from 'three';

const response=await fetch(new URL('./activation.json?v=10',import.meta.url));
if(!response.ok)throw Error('無法載入 Activation λ 色階');
export const protocol=await response.json();
export const sourceColors=['#58c4bd','#be8eff'];
export function hasReferenceLambda(manifest){
  const count=manifest.attributes?.lambda?.count;
  return manifest.identity?.verified===true&&Boolean(count)&&manifest.methods.every(m=>m.geometry.count===count);
}
const stops=protocol.srgb.map(c=>new Color(c));
const missing=new Color(protocol.invalid);
export function activationColor(value,out=new Color()){
  if(!Number.isFinite(value)||value<protocol.domain[0]||value>protocol.domain[1])return out.copy(missing);
  const knots=protocol.knots;
  const i=knots.findIndex((k,j)=>j>0&&value<=k)-1;
  return out.copy(stops[i]).lerp(stops[i+1],(value-knots[i])/(knots[i+1]-knots[i]));
}
export function activationHex(value){
  const c=activationColor(value);
  return '#'+c.setRGB(Math.fround(c.r),Math.fround(c.g),Math.fround(c.b)).getHexString(SRGBColorSpace);
}
const gradient=Array.from({length:257},(_,i)=>activationHex(i/256)).join(',');
export function activationLegend(legend,reference){
  legend.innerHTML='<span class="activation-description"></span><span class="activation-key"><span class="activation-bar"></span><span class="activation-ticks"></span></span>';
  legend.querySelector('.activation-description').textContent=reference
    ? '左右同色 · 依同一原生點的 Ours λ 比較位置。Camera GO 仍依來源相機修正搬運點。'
    : '左側 · Frame identity（來源影格）｜右側 · Ours Activation λ（逐點空間修正權重）';
  legend.querySelector('.activation-bar').style.background='linear-gradient(90deg,'+gradient+')';
  const ticks=legend.querySelector('.activation-ticks');
  for(const v of protocol.knots){
    const tick=document.createElement('span');
    tick.textContent=v;
    tick.style.left=100*v+'%';
    ticks.append(tick);
  }
  const labels=document.createElement('span');
  labels.className='activation-endpoints';
  for(const endpoint of ['Early 支援主導','Late 支援主導']){
    const label=document.createElement('span');label.textContent=endpoint;labels.append(label);
  }
  legend.querySelector('.activation-key').append(labels);
}
