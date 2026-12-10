import * as THREE from 'three';
import { TrackballControls } from './TrackballControls.js';
import {activationColor,activationHex,hasReferenceLambda,protocol,sourceColors} from './activation.js?v=10';
import {cameraOverlay} from './camera-overlay.js?v=10';

const root = new URL('../../',import.meta.url);
const types = {uint8:Uint8Array,int8:Int8Array,uint16:Uint16Array,int16:Int16Array,uint32:Uint32Array,int32:Int32Array,float32:Float32Array,float64:Float64Array};
const vec = (arr, i=0) => new THREE.Vector3().fromArray(arr, i*3);
const boxOf = points => new THREE.Box3().setFromPoints(points.map(p=>vec(p)));
const fitBox = descriptor => new THREE.Box3(vec(descriptor.bounds[0]),vec(descriptor.bounds[1]));
const rgbLinear = Float32Array.from({length:256},(_,i)=>THREE.ColorManagement.toWorkingColorSpace(new THREE.Color(i/255,0,0),THREE.SRGBColorSpace).r);
const palette = [...sourceColors,'#eab66f','#71a9f5','#f091ab','#8ac295','#ef885f','#9b9eda'].map(c=>new THREE.Color(c));
const heat = ['#34425D','#526DA9','#928AC4','#D992B9','#F6C285'].map(c=>new THREE.Color(c));
const strain=protocol.strain.srgb.map(c=>new THREE.Color(c));
const framePalette = new Map();

function frameColor(index) {
  // Advance by the golden-ratio fraction to separate consecutive frames without cycling the layer palette.
  if(!framePalette.has(index)) framePalette.set(index,new THREE.Color().setHSL(.48+index*.61803398875,.74,.63,THREE.SRGBColorSpace));
  return framePalette.get(index);
}

function destroy(group) {
  group.traverse(o=>{o.geometry?.dispose();o.material?.dispose();});
  group.clear();
}

function material(size, color, opacity=1) {
  return new THREE.PointsMaterial({size,sizeAttenuation:false,color:color||0xffffff,
    vertexColors:!color,transparent:opacity<1,opacity,depthWrite:opacity===1});
}

function shape(group,pos,color,size=0,index=null,opacity=1) {
  const geo=new THREE.BufferGeometry();
  geo.setAttribute('position',pos instanceof THREE.BufferAttribute ? pos : new THREE.Float32BufferAttribute(pos,3));
  if(index) geo.setIndex(index instanceof THREE.BufferAttribute ? index : new THREE.Uint32BufferAttribute(index,1));
  const object=size ? new THREE.Points(geo,material(size,color,opacity)) :
    new THREE.LineSegments(geo,new THREE.LineBasicMaterial({color,transparent:opacity<1,opacity,depthWrite:false}));
  object.frustumCulled=false;
  group.add(object);
  return object;
}

function arrows(group, start, end, rows, color) {
  const lines=[];
  for(const i of rows) {
    const a=vec(start,i), b=vec(end,i), direction=b.clone().sub(a), length=direction.length();
    if(!length) continue;
    direction.multiplyScalar(1/length);
    const side=new THREE.Vector3().crossVectors(direction,Math.abs(direction.y)<.9?new THREE.Vector3(0,1,0):new THREE.Vector3(1,0,0)).normalize();
    const neck=b.clone().addScaledVector(direction,-.15*length);
    lines.push(...a.toArray(),...b.toArray());
    for(const sign of [-1,1]) lines.push(...b.toArray(),...neck.clone().addScaledVector(side,sign*.065*length).toArray());
  }
  if(lines.length) shape(group,lines,color);
}

export async function createScene(container,m,apiNotify=()=>{}) {
  if(!m.methods?.length) throw new Error('此案例沒有可載入的三維端點');
  const renderer=new THREE.WebGLRenderer({antialias:true,alpha:false});
  renderer.setPixelRatio(Math.min(window.devicePixelRatio,2));
  renderer.setClearColor(0x11202a);
  renderer.outputColorSpace=THREE.SRGBColorSpace;
  renderer.toneMapping=THREE.NoToneMapping;
  renderer.localClippingEnabled=true;
  const canvas=renderer.domElement;
  canvas.style.cssText='display:block;width:100%;height:100%;touch-action:none';
  canvas.setAttribute('aria-label','互動點雲。左鍵旋轉、右鍵平移、滾輪縮放、雙擊重設，單擊選點。');
  canvas.tabIndex=0;
  container.append(canvas);
  const camera=new THREE.PerspectiveCamera(60,1,.00001,100000);
  camera.position.set(0,-2,1);
  const controls=new TrackballControls(camera,canvas);
  // These settings, right-drag pan, wheel and double-click are from the specified whole-map template.
  Object.assign(controls,{noZoom:true,noPan:true,staticMoving:true,dynamicDampingFactor:0,
    rotateSpeed:2.2,zoomSpeed:.75,panSpeed:.8,minDistance:.000001,maxDistance:Infinity});
  Object.assign(controls.mouseButtons,{LEFT:THREE.MOUSE.ROTATE,MIDDLE:-1,RIGHT:-1});
  const scene=new THREE.Scene();
  const first=m.methods[0];
  const allBox=fitBox(first.geometry);
  const count=m.interactive_preview_points;
  const previewPoints=Number.isSafeInteger(count)&&count>0&&count<first.geometry.count?count:0;
  let redraw=true,previewUntil=0,wasPreview=false;
  function easeMotion(){if(previewPoints){previewUntil=performance.now()+140;redraw=true;}}
  const baseSpan=Math.max(...allBox.getSize(new THREE.Vector3()).toArray());
  const state={id:m.initial_split_color?m.methods.at(-1).method_id:first.method_id,
    mode:m.initial_split_color?'split':'single',color:m.initial_split_color||'rgb',alpha:1,crossfade:.5,size:2,
    arrows:false,gt:false,diagnostic:false,wire:false,slab:0,source:'all',sourceKey:null,roi:'all',pairs:[0,0],rows:[],overlays:new Set()};
  const life=new AbortController();
  const listener={signal:life.signal};
  const cameraLayer=cameraOverlay(container,root,m.camera_overlay,life.signal);
  const cache=new Map();
  let closed=false, gen=0, task=null, pending=null, current=[], selection=null,selectedGeneration=0;
  let width=1,height=1,raf=0,frames=0,fps=0,lastFps=performance.now(),lastMs=0,visiblePoints=0;
  let clipPlanes=[], focusTicket=0;
  let pickRequest=null;
  let originalView=null;
  function note(message) { if(!closed) apiNotify(message); }
  function panelCount(){return state.mode==='triple'?3:state.mode==='split'?2:1;}
  function paneWidth(){return Math.max(1,Math.floor(width/panelCount()));}
  function projection() {
    redraw=true;
    camera.aspect=paneWidth()/height;
    camera.updateProjectionMatrix();
    if(originalView) {
      // Apply the saved off-axis image center, preserving the source aspect with letterbox-equivalent framing.
      const c=originalView;
      const unit=Math.max(c.unit_per_px*c.viewport[0]/width,c.unit_per_px*c.viewport[1]/height);
      const spanX=paneWidth()*unit, spanY=height*unit;
      const n=camera.near/c.distance;
      camera.projectionMatrix.makePerspective((c.center[0]-spanX/2)*n,(c.center[0]+spanX/2)*n,
        (c.center[1]+spanY/2)*n,(c.center[1]-spanY/2)*n,camera.near,camera.far);
      camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
    }
  }
  function resize() {
    width=Math.max(1,container.clientWidth);height=Math.max(1,container.clientHeight);
    renderer.setSize(width,height,false);projection();controls.handleResize();
  }
  const observer=new ResizeObserver(resize);observer.observe(container);resize();
  function fit(box,local=false) {
    originalView=null;
    controls.target.copy(box.getCenter(new THREE.Vector3()));
    const dim=box.getSize(new THREE.Vector3());
    const r=Math.max(dim.x,dim.y,dim.z,local ? baseSpan*.025 : 1);
    camera.fov=60;camera.zoom=1;camera.up.set(0,1,0);
    camera.position.copy(controls.target).add(new THREE.Vector3(0,-r*1.6,r*.9));
    camera.near=Math.max(r/100000,.000001);camera.far=Math.max(r*100000,1000);
    projection();controls.update();camera.updateMatrixWorld();
  }
  function all() {
    const box=allBox.clone();
    for(const lay of m.overlays||[]) if(state.overlays.has(lay.label)) for(const p of lay.xyz||[]) box.expandByPoint(vec(p));
    fit(box);
  }
  function useOriginal() {
    const c=m.original_camera;
    if(!c?.basis) return all();
    originalView=c;
    const axis=i=>new THREE.Vector3(...c.basis.map(row=>row[i]));
    controls.target.copy(vec(c.target));camera.position.copy(controls.target).addScaledVector(axis(2),c.distance);
    camera.up.copy(axis(1));camera.near=Math.max(c.distance/100000,.000001);camera.far=Math.max(c.distance*1000,1000);
    camera.fov=THREE.MathUtils.radToDeg(2*Math.atan(c.viewport[1]*c.unit_per_px/(2*c.distance)));
    camera.zoom=1;projection();controls.update();camera.updateMatrixWorld();
  }
  let viewAngle='front', focusTexture=false;
  function presentation() {
    if(m.saved_camera) {
      const c=m.saved_camera;
      originalView=null;
      controls.target.fromArray(c.target);camera.position.fromArray(c.position);camera.up.fromArray(c.up);
      const fitWidth=Math.max(1,(c.aspect??0)/(paneWidth()/height));
      camera.fov=fitWidth>1?THREE.MathUtils.radToDeg(2*Math.atan(fitWidth*Math.tan(THREE.MathUtils.degToRad(c.fov/2)))):c.fov;
      camera.zoom=c.zoom;camera.near=c.near;camera.far=c.far;
      projection();controls.update();camera.updateMatrixWorld();return;
    }
    const v=state.roi==='within_mask'?m.within_view:state.roi==='hotspot'||state.roi==='trial_crop'||(m.local_focus&&['layer_mask','seam_mask'].includes(state.roi))||focusTexture ? m.hot_view : state.roi==='seam_mask' ? m.seam_view : m.presentation;
    if(!v) return all();
    if(v.archived==='original_camera') return useOriginal();
    originalView=null;
    controls.target.copy(vec(v.target));
    const front=vec(v.eye_direction), vertical=vec(v.up);
    const side=new THREE.Vector3().crossVectors(vertical,front).normalize();
    const oblique=['left-oblique','right-oblique'].includes(viewAngle);
    const yaw=THREE.MathUtils.degToRad(viewAngle==='left-oblique'?58:-58);
    const pitch=THREE.MathUtils.degToRad(12);
    const direction=oblique ? front.clone().multiplyScalar(Math.cos(yaw)*Math.cos(pitch)).addScaledVector(side,Math.sin(yaw)*Math.cos(pitch)).addScaledVector(vertical,Math.sin(pitch)) :
                    viewAngle==='overhead' ? vertical : viewAngle==='top' ? vertical.clone().addScaledVector(front,.22).normalize() :
                    viewAngle==='side' && state.roi==='seam_mask' ? front.clone().addScaledVector(vertical,.08).normalize() :
                    viewAngle==='side' ? side.addScaledVector(front,.20).normalize() : front;
    camera.position.copy(controls.target).addScaledVector(direction,v.distance);
    camera.up.copy(['top','overhead'].includes(viewAngle)?front.clone().negate():vertical);camera.zoom=1;
    const spanY=Math.max(v.span[1],v.span[0]/camera.aspect);
    camera.fov=THREE.MathUtils.radToDeg(2*Math.atan(spanY/(2*v.distance)));
    camera.near=Math.max(v.distance/100000,.000001);camera.far=Math.max(v.distance*1000,1000);
    projection();controls.update();camera.updateMatrixWorld();
  }
  presentation();
  let pan=null, click=null;
  canvas.addEventListener('contextmenu',e=>e.preventDefault(),listener);
  canvas.addEventListener('pointerdown',e=>{
    easeMotion();
    controls.handleResize();
    if(panelCount()>1) {
      controls.screen.width/=panelCount();
      controls.screen.left+=Math.min(panelCount()-1,Math.floor((e.clientX-canvas.getBoundingClientRect().left)/controls.screen.width))*controls.screen.width;
    }
    if(e.button===0) click={id:e.pointerId,x:e.clientX,y:e.clientY};
    if(e.button!==2) return;
    e.preventDefault();e.stopImmediatePropagation();
    pan={id:e.pointerId,x:e.clientX,y:e.clientY};canvas.setPointerCapture(e.pointerId);
  },{...listener,capture:true});
  canvas.addEventListener('pointermove',e=>{
    if(e.buttons)easeMotion();
    if(!pan||pan.id!==e.pointerId) return;
    e.preventDefault();e.stopImmediatePropagation();
    const dx=e.clientX-pan.x,dy=e.clientY-pan.y;pan.x=e.clientX;pan.y=e.clientY;
    const visibleHeight=2*camera.position.distanceTo(controls.target)*Math.tan(THREE.MathUtils.degToRad(camera.fov*.5));
    const units=visibleHeight/Math.max(1,canvas.clientHeight);
    const right=new THREE.Vector3().setFromMatrixColumn(camera.matrix,0),up=new THREE.Vector3().setFromMatrixColumn(camera.matrix,1);
    const offset=right.multiplyScalar(-dx*units*controls.panSpeed).add(up.multiplyScalar(dy*units*controls.panSpeed));
    camera.position.add(offset);controls.target.add(offset);camera.lookAt(controls.target);camera.updateMatrixWorld();
  },{...listener,capture:true});
  function finishPointer(e) {
    if(pan?.id===e.pointerId) {
      e.preventDefault();e.stopImmediatePropagation();
      if(canvas.hasPointerCapture(e.pointerId)) canvas.releasePointerCapture(e.pointerId);
      pan=null;
    }
    if(click?.id===e.pointerId) {
      if(e.type==='pointerup' && Math.hypot(e.clientX-click.x,e.clientY-click.y)<4) pick(e);
      click=null;
    }
  }
  for(const type of ['pointerup','pointercancel']) canvas.addEventListener(type,finishPointer,{...listener,capture:true});
  canvas.addEventListener('wheel',e=>{
    e.preventDefault();
    easeMotion();
    const scale=e.deltaMode===1?.03:e.deltaMode===2?.6:.0015;
    const eye=camera.position.clone().sub(controls.target);
    camera.position.copy(controls.target).add(eye.setLength(THREE.MathUtils.clamp(eye.length()*Math.exp(e.deltaY*scale),controls.minDistance,controls.maxDistance)));
    projection();controls.update();
  },{...listener,passive:false});
  canvas.addEventListener('dblclick',presentation,listener);
  async function binary(d,signal,used,allowMissing=false) {
    if(!d?.path) throw new Error('索引缺少二進位檔路徑');
    const Type=types[d.dtype], address=new URL(d.path,root);
    if(!address.href.startsWith(root.href)||!Type||d.endianness!=='little'||!Number.isSafeInteger(d.count)||d.count<1||
        !Number.isInteger(d.stride)||d.stride%Type.BYTES_PER_ELEMENT||d.count*d.stride!==d.bytes)
      throw new Error('無效的二進位索引 '+d.path);
    used?.add(d.path);
    if(cache.has(d.path)) return cache.get(d.path);
    const r=await fetch(address,{signal});
    if(!r.ok || (r.headers.get('content-type')||'').includes('text/html')) throw new Error(d.path+' · HTTP '+r.status);
    const buffer=d.codec==='gzip'
      ?await new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
      :await r.arrayBuffer();
    if(buffer.byteLength!==d.bytes) throw new Error(d.path+' · 檔案長度 '+buffer.byteLength+' / '+d.bytes);
    const a=new Type(buffer);
    if((Type===Float32Array||Type===Float64Array)&&!allowMissing&&!a.every(Number.isFinite)) throw new Error(d.path+' · 非有限值');
    signal.throwIfAborted();cache.set(d.path,a);
    return a;
  }
  const methodBy=id=>m.methods.find(v=>v.method_id===id);
  const attrFor=(method,key)=>method?.attributes?.[key]||m.attributes?.[key];
  function colors(key,data,position,base,id,d,tintValues) {
    const count=position.length/3, out=new Float32Array(count*3),c=new THREE.Color();
    const categorical=['within_layer','layer','window','source','occurrence','group','component','segment','physical_rgb'];
    const range=m.color_scales?.[key]||d?.bounds||[0,1], denominator=Math.max(1e-12,range[1]-range[0]);
    const tinted=key==='tinted';
    for(let i=0;i<count;i++) {
      if((key==='rgb'||tinted)&&data) {
        for(let j=0;j<3;j++) out[3*i+j]=rgbLinear[data[3*i+j]];
        if(tinted){
          const j=3*i,tone=.2126*out[j]+.7152*out[j+1]+.0722*out[j+2];
          c.copy(palette[tintValues[i]%2]);
          c.multiplyScalar(.68*(.12+1.4*tone));
          out[j]=.32*out[j]+c.r;out[j+1]=.32*out[j+1]+c.g;out[j+2]=.32*out[j+2]+c.b;
        }
        continue;
      }
      if(key==='lambda'||key==='reference_lambda') activationColor(data?.[i],c);
      else if(key==='support') c.set(protocol.support.background);
      else if(key==='strain'){
        const t=2*THREE.MathUtils.clamp(data?.[i]||0,0,1),j=Math.min(1,Math.floor(t));
        if(id!=='k'||!tintValues?.[i])c.set(protocol.invalid);
        else c.copy(strain[j]).lerp(strain[j+1],t-j);
      } else if(key==='displacement' && base) {
        const j=3*i;const delta=Math.hypot(position[j]-base[j],position[j+1]-base[j+1],position[j+2]-base[j+2]);
        const t=Math.min(4,4*delta/Math.max(baseSpan*.1,1e-12)),k=Math.min(3,Math.floor(t));c.copy(heat[k]).lerp(heat[k+1],t-k);
      } else if((key==='frame'||(key==='window'&&m.distinct_windows))&&data) c.copy(frameColor(data[i]));
      else if(key==='survey_error' && data?.[i]<0) c.set('#35434a');
      else if(categorical.includes(key)&&data) c.copy(palette[Math.abs(data[i])%palette.length]);
      else if(data && d.stride===data.BYTES_PER_ELEMENT) {
        const t=4*THREE.MathUtils.clamp((data[i]-range[0])/denominator,0,1),k=Math.min(3,Math.floor(t));c.copy(heat[k]).lerp(heat[k+1],t-k);
      } else c.copy(id===first.method_id?palette[0]:palette[2]);
      c.toArray(out,i*3);
    }
    return out;
  }
  function attrForSource(method) {
    return state.sourceKey || (attrFor(method,'source')?'source':attrFor(method,'window')?'window':'occurrence');
  }
  async function loadModel(method,base,signal,used,baseline,pairs) {
    const load=d=>binary(d,signal,used);
    const attrs={...(m.attributes||{}),...(method.attributes||{})};
    let selectedColor=state.color;
    if(selectedColor==='lambda'&&method.method_id!=='k') selectedColor=attrs.frame?'frame':'rgb';
    const valueKey=selectedColor==='reference_lambda'?'lambda':selectedColor;
    if(selectedColor==='reference_lambda') attrs.lambda=m.attributes.lambda;
    const layerKey=state.roi==='within_mask'?'within_layer':attrs.layer?'layer':'source';
    const tintKey=selectedColor==='tinted'?layerKey:null;
    const keys=tintKey?['rgb',tintKey]:[valueKey];
    if(selectedColor==='strain')keys.push('hotspot');
    if(state.source!=='all') keys.push(attrForSource(method));
    if(state.roi!=='all') keys.push(state.roi);
    const desc=state.diagnostic&&m.diagnostic&&!baseline?m.diagnostic.geometry:method.geometry;
    const [xyz,entries,roi]=await Promise.all([load(desc),Promise.all([...new Set(keys)].filter(key=>attrs[key]).map(async key=>[key,await binary(attrs[key],signal,used,key==='lambda')])),
      state.roi!=='all'&&!attrs[state.roi]&&m.roi?.rows ? load(m.roi.rows):null]);
    const data=Object.fromEntries(entries);
    if(desc.stride!==12 || xyz.length!==3*desc.count) throw new Error('XYZ 維度不符');
    const n=desc.count;
    for(const [key,value] of entries) if(attrs[key].count!==n || (key==='rgb' && value.length!==3*n)) throw new Error('逐點屬性列數不符 '+key);
    let ids=null;
    const pairSubset=m.exhibit_id==='E08' && pairs && state.pairs[1] ?
      new Set(pairs.subarray(2*state.pairs[0],2*(state.pairs[0]+state.pairs[1]))) : null;
    if(pairSubset||roi||state.roi!=='all'&&data[state.roi]||state.source!=='all'||selectedColor==='survey_error') {
      const source=data[attrForSource(method)],mask=data[state.roi];
      const candidates=roi||pairSubset||Array.from({length:n},(_,i)=>i);
      ids=Uint32Array.from(Array.from(candidates).filter(i=>(!mask||mask[i])&&(selectedColor!=='survey_error'||data.survey_error[i]>=0)&&(state.source==='all'||source?.[i]===+state.source)));
    }
    const own=new THREE.Group();
    const work=method.method_id!==first.method_id && m.capabilities.point_morph && !baseline;
    const pos=new THREE.BufferAttribute(work ? xyz.slice():xyz,3);
    const points=shape(own,pos,null,state.size,ids);
    const key=selectedColor;
    const colored=colors(key,tintKey?data.rgb:data[valueKey],xyz,base,method.method_id,attrs[valueKey],key==='strain'?data.hotspot:data[tintKey]);
    points.geometry.setAttribute('color',new THREE.BufferAttribute(colored,3));
    if(previewPoints) points.frustumCulled=false;
    else points.geometry.computeBoundingSphere();
    if(key==='support'){
      const supports=await cameraLayer.supports();
      supports.forEach((p,i)=>{
        const markers=shape(own,p.flat(),i%2?protocol.support.late:protocol.support.early,state.size+2);
        markers.material.depthTest=false;markers.renderOrder=6;
      });
    }
    if(state.mode==='overlay') {
      points.material.transparent=true;points.material.depthWrite=false;
    }
    return {own,id:method.method_id,method,xyz,pos,points,n,ids,work,base,key};
  }
  function slimIndices(model,index,stride) {
    if(!model.ids) return index;
    const mask=new Uint8Array(model.n);
    for(const i of model.ids) mask[i]=1;
    const ret=[];
    for(let i=0;i<index.length;i+=stride) {
      let ok=true;
      for(let j=0;j<stride;j++) if(!mask[index[i+j]]) ok=false;
      if(ok) for(let j=0;j<stride;j++) ret.push(index[i+j]);
    }
    return Uint32Array.from(ret);
  }
  function validRows(indices,n) {
    for(const i of indices) if(!Number.isSafeInteger(i)||i<0||i>=n) throw new Error('索引超出原生點列數');
    return indices;
  }
  function decorate(model,{pairs,edges,tri,gt}) {
    const g=model.own, p=model.pos;
    for(const lay of m.overlays||[]) {
      if(!state.overlays.has(lay.label) || (lay.method_id && lay.method_id!==model.id)) continue;
      const coords=lay.xyz.flat();
      shape(g,coords,lay.color||'#f6bc65',Math.max(state.size+2,4));
      if(lay.segments?.length) shape(g,coords,lay.color||'#f6bc65',0,lay.segments.flat());
    }
    if(pairs && state.pairs[1]) {
      const [offset,count]=state.pairs;
      const ix=pairs.subarray(2*offset,2*(offset+count));
      validRows(ix,model.n);
      shape(g,p,'#ffd374',0,slimIndices(model,ix,2),.9);
    }
    if(edges) shape(g,p,'#87d8cf',0,slimIndices(model,validRows(edges,model.n),2),.8);
    if(tri) {
      const triangles=slimIndices(model,validRows(tri,model.n),3);
      const geo=new THREE.BufferGeometry().setAttribute('position',p);
      geo.setIndex(new THREE.BufferAttribute(triangles,1));
      const mesh=new THREE.Mesh(geo,new THREE.MeshBasicMaterial({color:'#82d7c8',side:THREE.DoubleSide,wireframe:true,transparent:true,opacity:.74}));
      mesh.frustumCulled=false;g.add(mesh);
    }
    if(state.rows.length && (m.identity?.verified || !state.rowMethod || state.rowMethod===model.id)) {
      const rows=state.rows.filter(i=>Number.isInteger(i)&&i>=0&&i<model.n);
      const marks=shape(g,p,'#ffcc42',Math.max(state.size+5,8),rows);
      marks.material.depthTest=false;marks.renderOrder=3;
      if(rows.length===2 || rows.length===3) shape(g,p,'#ffd54b',0,rows.length===2?rows:[rows[0],rows[1],rows[1],rows[2],rows[2],rows[0]]);
    }
    if(state.arrows && model.work && model.base) {
      const total=model.ids?.length??model.n;
      const count=Math.min(220,total);
      const choices=state.rows.length?state.rows:Array.from({length:count},(_,i)=>{
        const row=Math.floor(i*total/count);return model.ids?model.ids[row]:row;
      });
      arrows(g,model.base,model.xyz,choices,'#f6ac55');
    }
    if(gt) {
      if(gt.length!==model.xyz.length) throw new Error('參考點與原生索引數不同');
      shape(g,gt,'#ff83a2',state.size,model.ids,.45);
      const rows=state.rows;
      if(rows.length) {
        const pgt=new THREE.BufferAttribute(gt,3);
        const marks=shape(g,pgt,'#ff718b',state.size+5,rows);
        marks.material.depthTest=false;marks.renderOrder=4;
        if(rows.length===2) shape(g,pgt,'#ff718b',0,rows);
        arrows(g,model.xyz,gt,rows,'#ff718b');
      }
    }
  }
  function applyAlpha() {
    redraw=true;
    for(const model of current) {
      if(model.work && model.base) {
        const value=state.alpha,out=model.pos.array;
        if(value===1) out.set(model.xyz);
        else if(value===0) out.set(model.base);
        else for(let i=0;i<out.length;i++) out[i]=model.base[i]+(model.xyz[i]-model.base[i])*value;
        model.pos.needsUpdate=true;
        if(!previewPoints)model.points.geometry.computeBoundingSphere();
      }
      if(state.mode==='overlay') model.points.material.opacity=model===current[0]&&current.length>1 ? 1-state.crossfade : state.crossfade;
    }
    if(selection?.points?.length) {
      let changed=false;
      for(const point of selection.points){
        const model=current.find(item=>item.work && item.id===point.method);
        if(model && point.display_alpha!==state.alpha){
          point.xyz=vec(model.pos.array,point.row).toArray();
          point.display_alpha=state.alpha;
          changed=true;
        }
      }
      if(changed)note({selection,coordinatesOnly:true});
    }
  }
  function applyClip() {
    redraw=true;
    clipPlanes=[];
    if(state.slab>0) {
      const half=Math.max(baseSpan*state.slab*.5,1e-8),z=controls.target.z;
      clipPlanes=[new THREE.Plane(new THREE.Vector3(0,0,1),half-z),new THREE.Plane(new THREE.Vector3(0,0,-1),half+z)];
    }
    for(const {own} of current) own.traverse(o=>{
      if(!o.material) return;
      const changed=o.material.clippingPlanes?.length!==clipPlanes.length;
      o.material.clippingPlanes=clipPlanes;
      if(changed) o.material.needsUpdate=true;
    });
  }
  async function build(version,token) {
    if(closed||version!==gen) return;
    const signal=token.signal,used=new Set(),made=[];
    try {
      const target=methodBy(state.id);
      if(!target) throw new Error('未知方法 '+state.id);
      const needBase=m.capabilities.point_morph&&target!==first || state.mode!=='single' || state.color==='displacement';
      const base=needBase?await binary(first.geometry,signal,used):null;
      const left=methodBy(m.split_left)||first;
      const display=state.mode==='triple'?[first,left,target]:state.mode!=='single'?[left,target]:[target];
      const [pairs,edges,tri,gt]=await Promise.all([state.pairs[1]&&m.pairs,state.wire&&m.edges,state.wire&&m.triangles,state.gt&&m.reference].map(d=>d?binary(d,signal,used):null));
      for(const method of display) {
        const model=await loadModel(method,base,signal,used,method===first,pairs);
        made.push(model);
        decorate(model,{pairs,edges,tri,gt});
      }
      if(closed||version!==gen) return;
      for(const old of current) {scene.remove(old.own);destroy(old.own);}
      current=made.splice(0);
      for(const item of current) scene.add(item.own);
      for(const key of cache.keys()) if(!used.has(key)) cache.delete(key);
      applyAlpha();applyClip();projection();
      visiblePoints=current.reduce((a,s)=>a+(s.ids?.length??s.n),0);
      note({status:'已載入 '+target.label+' · '+visiblePoints.toLocaleString()+' 個顯示點',ready:true,points:visiblePoints});
    } catch(e) {
      if(signal.aborted||version!==gen||closed) return;
      note({error:e.message,status:'載入失敗 · '+e.message});throw e;
    } finally {for(const model of made) destroy(model.own);}
  }
  function refresh() {
    if(closed) return Promise.resolve();
    pending?.abort();const controller=new AbortController();pending=controller;
    const version=++gen;
    note({status:'正在載入 '+methodBy(state.id).label+'…'});
    const promise=Promise.resolve().then(()=>build(version,controller));
    task=promise;promise.catch(()=>{});
    return promise;
  }
  function set(key,value) {state[key]=value;return refresh();}
  // Orbit in the GO endpoint chart. Each panel is rendered from its own time on the same source track.
  const followCamera=camera.clone();
  const track=m.camera_track;
  const startQ=track && new THREE.Quaternion().fromArray(track.pre.rotation);
  const endQ=track && new THREE.Quaternion().fromArray(track.go.rotation);
  function panelCamera(model) {
    if(!track || !model)return camera;
    const t=model.id===first.method_id?0:state.alpha;
    if(t===1)return camera;
    const q=startQ.clone().slerp(endQ,t).multiply(endQ.clone().invert());
    const pivot=vec(track.pre.pivot).lerp(vec(track.go.pivot),t);
    const scale=(1-t)*track.pre.scale/track.go.scale+t;
    followCamera.copy(camera,false);
    followCamera.position.sub(vec(track.go.pivot)).multiplyScalar(scale).applyQuaternion(q).add(pivot);
    followCamera.quaternion.premultiply(q);
    followCamera.up.applyQuaternion(q);followCamera.updateMatrixWorld();
    return followCamera;
  }
  function render(now) {
    if(closed) return;
    controls.update();
    if(previewPoints) {
      // The dense payload starts with the published preview. Draw all points once the view settles.
      const preview=now<previewUntil;
      if(!redraw&&preview===wasPreview){raf=requestAnimationFrame(render);return;}
      redraw=false;wasPreview=preview;
      for(const model of current)model.points.geometry.setDrawRange(0,preview?previewPoints:Infinity);
    }
    const split=panelCount()>1&&current.length===panelCount();
    renderer.setScissorTest(split);cameraLayer.begin(width,height);
    if(split) {
      for(let side=0;side<current.length;side++) {
        const w=paneWidth(),left=Math.round(side*(width-w)/(current.length-1));
        current.forEach((item,index)=>{item.own.visible=index===side;});
        renderer.setViewport(left,0,w,height);renderer.setScissor(left,0,w,height);
        const eye=panelCamera(current[side]);
        renderer.render(scene,eye);
        cameraLayer.draw(eye,current[side].id===first.method_id?0:state.alpha,left,w,height);
      }
    } else {
      renderer.setViewport(0,0,width,height);
      for(const item of current) item.own.visible=true;
      const model=current[current.length-1],eye=panelCamera(model);
      renderer.render(scene,eye);
      cameraLayer.draw(eye,model?.id===first.method_id?0:state.alpha,0,width,height);
    }
    frames++;
    if(now-lastFps>=650){fps=frames*1000/(now-lastFps);frames=0;lastFps=now;}
    lastMs=now;raf=requestAnimationFrame(render);
  }
  function focusXYZ(points) {if(points?.length) fit(boxOf(points),true);}
  async function focusRows(rows) {
    const ticket=++focusTicket;
    if(!rows.length) return;
    const a=await binary(first.geometry,life.signal);
    if(ticket!==focusTicket||closed) return;
    const points=rows.map(i=>vec(a,i).toArray());
    for(const l of m.overlays||[]) {
      if(state.overlays.has(l.label) && (l.label.includes('4NN') || l.label===m.probe?.label)) points.push(...l.xyz);
    }
    focusXYZ(points);
  }
  async function fitROI(key) {
    const ticket=++focusTicket;
    if(m.roi?.fixed_chart_box) {fit(boxOf(m.roi.fixed_chart_box),true);return;}
    const mask=attrFor(first,key), rows=mask?null:m.roi?.rows;
    if(!mask&&!rows) return;
    const [a,selected]=await Promise.all([binary(first.geometry,life.signal),binary(mask||rows,life.signal)]);
    if(ticket!==focusTicket||closed) return;
    const box=new THREE.Box3(),v=new THREE.Vector3();
    for(let i=0;i<selected.length;i++) {
      if(mask&&!selected[i]) continue;
      box.expandByPoint(v.fromArray(a,(mask?i:selected[i])*3));
    }
    if(!box.isEmpty()) fit(box,true);
  }
  async function setPreset(name) {
    focusTicket++;
    if(name==='presentation') {presentation();return;}
    if(name==='original') {useOriginal();return;}
    if(name==='all'||name==='全圖'){all();return;}
    if(name==='roi'||name==='metric_roi'){await fitROI(name);return;}
    const j=/^\d+$/.test(String(name))?+name:m.features?.findIndex(f=>f.label===name);
    const f=m.features?.[j];
    if(f) {
      await showRows(f.rows,!(f.mask_attribute||m.roi?.fixed_chart_box));
      if(f.mask_attribute || m.roi?.fixed_chart_box) await fitROI(f.mask_attribute||'roi');
    }
  }
  async function rowInfo(rows,model) {
    if(!model||!rows.length) return;
    const ticket=++selectedGeneration;
    pickRequest?.abort();pickRequest=new AbortController();
    const signal=pickRequest.signal;
    const attrs={...m.attributes,...model.method.attributes};
    const loaded=await Promise.all(Object.entries(attrs).filter(([k])=>k!=='rgb').map(async ([k,d])=>{
      const a=await binary(d,signal);return [k,a,d.stride/a.BYTES_PER_ELEMENT];
    }));
    const gt=state.gt && m.reference ? await binary(m.reference,signal) : null;
    if(ticket!==selectedGeneration||closed) return;
    const sample=rows.map(row=>{
      const fields={row,method:model.id,xyz:vec(model.pos.array,row).toArray(),endpoint_xyz:vec(model.xyz,row).toArray()};
      if(model.work) fields.display_alpha=state.alpha;
      if(gt) {
        const endpoint=vec(model.xyz,row),ref=vec(gt,row);
        fields.reference_xyz=ref.toArray();fields.error_vector=endpoint.clone().sub(ref).toArray();
        fields.error_length=endpoint.distanceTo(ref);
      }
      if(state.diagnostic)fields.method=m.diagnostic.label;
      for(const [k,a,stride] of loaded) fields[k]=stride===1?a[row]:Array.from(a.subarray(row*stride,(row+1)*stride));
      return fields;
    });
    selection={row:rows[0],rows:[...rows],points:sample};note({selection});
  }
  function showRows(rows,focus=true,model=null) {
    const valid=[...new Set(rows||[])].filter(i=>Number.isSafeInteger(i)&&i>=0&&i<first.geometry.count);
    state.rows=valid;state.rowMethod=model?.id||state.id;
    if(!valid.length){
      selectedGeneration++;pickRequest?.abort();selection=null;
      note({selection:null});
      return refresh();
    }
    if(focus) focusRows(valid).catch(e=>{if(!closed)note({error:e.message});});
    rowInfo(valid,model||current.at(-1)).catch(e=>{if(!closed&&e.name!=='AbortError')note({error:e.message});});
    return refresh();
  }
  const raycaster=new THREE.Raycaster();
  function pick(event) {
    if(!current.length) return;
    const rect=canvas.getBoundingClientRect(),split=panelCount()>1&&current.length===panelCount();
    const w=rect.width/(split?current.length:1);
    const side=split?Math.min(current.length-1,Math.floor((event.clientX-rect.left)/w)):0;
    const x=(event.clientX-rect.left-side*w)/w*2-1,y=1-(event.clientY-rect.top)/rect.height*2;
    const view=panelCamera(current[split?side:current.length-1]);
    raycaster.setFromCamera(new THREE.Vector2(x,y),view);
    raycaster.params.Points.threshold=2*camera.position.distanceTo(controls.target)*Math.tan(camera.fov*Math.PI/360)*(state.size+6)/height;
    const candidates=split?[current[side]]:current;
    let best=null;
    for(const model of candidates) for(const hit of raycaster.intersectObject(model.points,false)) {
      const at=vec(model.pos.array,hit.index);
      if(clipPlanes.some(p=>p.distanceToPoint(at)<0)) continue;
      const ndc=at.clone().project(view);
      const pixel=Math.hypot((ndc.x-x)*w/2,(ndc.y-y)*height/2);
      const score=pixel+hit.distance*1e-7;
      if(pixel<=state.size+6&&(!best||score<best.score)) best={score,model,row:hit.index};
    }
    if(best) {
      let rows=[best.row];
      if(state.pairs[1] && m.pairs) {
        const arr=cache.get(m.pairs.path);
        for(let j=state.pairs[0];arr&&j<state.pairs[0]+state.pairs[1];j++) {
          if(arr[2*j]===best.row||arr[2*j+1]===best.row){rows=[arr[2*j],arr[2*j+1]];break;}
        }
      }
      showRows(rows,false,best.model);
    }
  }
  async function inspectPair(index) {
    if(!m.pairs || !Number.isInteger(index)||index<0||index>=m.pairs.count) throw new Error('配對列超出固定母體');
    const pairs=await binary(m.pairs,life.signal);
    const rows=Array.from(pairs.subarray(2*index,2*index+2));
    const info={rows};
    for(const key of ['u','v']) if(m.attributes[key]) {
      const a=await binary(m.attributes[key],life.signal);
      info[key]=a[rows[0]];
    }
    for(const method of m.methods) {
      const p=await binary(method.geometry,life.signal);
      info[method.method_id]=rows.map(i=>vec(p,i).toArray());
    }
    if(m.pair_attributes) {
      info.attributes={};
      for(const [key,d] of Object.entries(m.pair_attributes)) {
        const a=await binary(d,life.signal),n=d.stride/a.BYTES_PER_ELEMENT;
        info.attributes[key]=n===1?a[index]:Array.from(a.subarray(index*n,(index+1)*n));
      }
    }
    return info;
  }
  function stats() {
    return {fps,pointSize:state.size,visiblePoints,points:visiblePoints,geometries:renderer.info.memory.geometries,textures:renderer.info.memory.textures,
      memory:{...renderer.info.memory},drawCalls:renderer.info.render.calls,drawnPoints:renderer.info.render.points,arrays:cache.size,
      bytes:[...cache.values()].reduce((s,a)=>s+a.byteLength,0),time:lastMs,method:state.id,mode:state.mode,
      alpha:state.alpha,observer:track?.label,eyePositions:current.map(model=>panelCamera(model).position.toArray()),
      shownMethods:current.map(model=>model.id),shownColors:current.map(model=>model.key),cameraOverlay:cameraLayer.stats(),
      camera:{position:camera.position.toArray(),up:camera.up.toArray(),target:controls.target.toArray(),fov:camera.fov,zoom:camera.zoom,near:camera.near,far:camera.far}};
  }
  function dispose() {
    if(closed) return;
    closed=true;gen++;pending?.abort();pickRequest?.abort();life.abort();cancelAnimationFrame(raf);observer.disconnect();
    controls.dispose();cameraLayer.dispose();
    for(const item of current) destroy(item.own);
    current=[];cache.clear();renderer.dispose();renderer.forceContextLoss();canvas.remove();
  }
  window.addEventListener('pagehide',dispose,listener);
  canvas.addEventListener('webglcontextlost',e=>{if(!closed){e.preventDefault();note({error:'WebGL 圖形環境中斷，請重新載入檢視器。'});}},listener);
  try {await refresh();raf=requestAnimationFrame(render);} catch(e){dispose();throw e;}
  return {dispose,stats,activationHex,setAngle:(angle,focus=false)=>{viewAngle=angle;focusTexture=focus;presentation();},inspectPair,showRows,focusXYZ,setPreset,getSelection:()=>selection,retry:refresh,
    ready:()=>task, setMethod:id=>{
      if(!methodBy(id))throw new Error('未知方法');
      if(!m.identity?.verified && state.id!==id){state.rows=[];selection=null;note({selection:null});}
      selectedGeneration++;pickRequest?.abort();
      return set('id',id);
    },
    setMode:mode=>set('mode',['single','split','triple','overlay'].includes(mode)?mode:'single'),
    setColor:(key,display)=>{
      if(key==='reference_lambda'&&!hasReferenceLambda(m))throw Error('尚無一致的原生點身份可共用參考 λ');
      if(display){state.roi=display.roi;state.source=display.source??'all';state.sourceKey='frame';}
      return set('color',key==='tinted_lambda'?'lambda':key);
    },setCameraOverlay:cameraLayer.set,
    overlay:(label,on)=>{if(on)state.overlays.add(label);else state.overlays.delete(label);return refresh();},
    setPairs:(start,count)=>{const n=m.pairs?.count||0;start=THREE.MathUtils.clamp(Math.floor(start)||0,0,n);return set('pairs',[start,THREE.MathUtils.clamp(Math.floor(count)||0,0,n-start)]);},
    setAlpha:a=>{if(m.capabilities.point_morph){state.alpha=THREE.MathUtils.clamp(+a,0,1);
        if(state.alpha>0&&state.alpha<1)easeMotion();
        applyAlpha();}
      else if(state.mode==='overlay'){state.crossfade=THREE.MathUtils.clamp(+a,0,1);applyAlpha();}},
    setCrossfade:a=>{state.crossfade=THREE.MathUtils.clamp(+a,0,1);applyAlpha();},
    setArrows:on=>set('arrows',Boolean(on)&&m.capabilities.displacement),
    setGT:on=>set('gt',Boolean(on)&&Boolean(m.reference)),setDiagnostic:on=>set('diagnostic',Boolean(on)&&Boolean(m.diagnostic)),
    setWire:on=>set('wire',!!on),setROI:key=>set('roi',key||'all'),
    setSlab:value=>{state.slab=THREE.MathUtils.clamp(+value,0,1);applyClip();},
    setSource:(value,key)=>{state.sourceKey=key||null;return set('source',value);},
    setPointSize:value=>{redraw=true;state.size=THREE.MathUtils.clamp(+value,.3,20);for(const model of current)model.points.material.size=state.size;},
    reset:all};
}
