import {Color,SRGBColorSpace} from 'three';

const response=await fetch(new URL('./activation.json?v=9',import.meta.url));
if(!response.ok)throw Error('無法載入 Activation λ 色階');
export const protocol=await response.json();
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
export function activationLegend(legend){
  legend.innerHTML='<span>左窗 · 逐幀分色</span><span class="activation-key">右窗 · Ours Activation λ <span class="activation-bar"></span><span class="activation-ticks"></span></span>';
  legend.querySelector('.activation-bar').style.background='linear-gradient(90deg,'+gradient+')';
  const ticks=legend.querySelector('.activation-ticks');
  for(const [i,v] of protocol.knots.entries()){
    const tick=document.createElement('span');
    tick.textContent=v;
    tick.style.left=100*v+'%';
    ticks.append(tick);
  }
  const labels=document.createElement('span');
  labels.className='activation-endpoints';
  for(const endpoint of protocol.endpoints){
    const label=document.createElement('span');label.textContent=endpoint;labels.append(label);
  }
  legend.querySelector('.activation-key').append(labels);
}
