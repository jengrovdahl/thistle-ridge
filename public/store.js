// Data layer. Every list is kept on this device and synced. Edits made offline are merged in later,
// item by item, so two people using the app do not overwrite each other.
const LISTS=['catalog','customers','quotes','jobs','invoices','payments','expenses','recurring','mileage','routes','pending'];
const KEYS=[...LISTS,'settings'];
const eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
function mergeObj(b,m,t){b=b||{};const o={...t};for(const k of new Set([...Object.keys(b),...Object.keys(m)])){if(!eq(m[k],b[k])){if(m[k]===undefined)delete o[k];else o[k]=m[k];}}return o;}
function merge3(base,mine,theirs){
  if(theirs==null)return mine;if(mine==null)return theirs;
  if(!Array.isArray(mine)||!Array.isArray(theirs))return typeof mine==='object'&&typeof theirs==='object'?mergeObj(base,mine,theirs):mine;
  const B=new Map((base||[]).map(x=>[x.id,x])),M=new Map(mine.map(x=>[x.id,x])),T=new Map(theirs.map(x=>[x.id,x])),out=[];
  for(const id of new Set([...T.keys(),...M.keys()])){const b=B.get(id),m=M.get(id),t=T.get(id);
    if(m&&t)out.push(eq(m,b)?t:eq(t,b)?m:mergeObj(b,m,t));
    else if(m){if(!b||!eq(m,b))out.push(m);}
    else if(t){if(!b||!eq(t,b))out.push(t);}}
  return out;
}
const IDB={db:null,
  open(){return new Promise(r=>{try{const q=indexedDB.open('thistle-ridge',1);q.onupgradeneeded=()=>q.result.createObjectStore('d');q.onsuccess=()=>{IDB.db=q.result;r();};q.onerror=()=>r();q.onblocked=()=>r();}catch(e){r();}});},
  all(){return new Promise(r=>{if(!IDB.db)return r([]);const s=IDB.db.transaction('d').objectStore('d'),k=s.getAllKeys(),v=s.getAll();v.onsuccess=()=>r(k.result.map((x,i)=>[x,v.result[i]]));v.onerror=()=>r([]);});},
  put(k,v){return new Promise(r=>{if(!IDB.db)return r(false);try{const t=IDB.db.transaction('d','readwrite');t.objectStore('d').put(v,k);t.oncomplete=()=>r(true);t.onerror=t.onabort=()=>r(false);}catch(e){r(false);}});}};
const ls={get(k){try{return localStorage.getItem(k);}catch(e){return null;}},set(k,v){try{localStorage.setItem(k,v);}catch(e){}},del(k){try{localStorage.removeItem(k);}catch(e){}}};
const Store={D:{},subs:new Set(),offline:false,error:'',key:'',preview:!!window.TRS_PREVIEW,timers:{},busy:{},
  emit(){this.subs.forEach(f=>f());},
  get(k){return (this.D[k]||{}).data;},
  cache(k){const d=this.D[k];if(this.preview)return;IDB.put(k,{rev:d.rev,base:d.base,data:d.data,dirty:d.dirty}).then(ok=>{if(!ok&&d.dirty&&this.offline)this.error='This device could not save a copy. Stay on this page until you are back online.';});},
  set(k,v){const d=this.D[k]||(this.D[k]={rev:0,base:null,data:null,dirty:false});const n=typeof v==='function'?v(d.data):v;if(n===d.data)return;d.data=n;d.dirty=true;this.cache(k);this.emit();
    if(!this.preview){clearTimeout(this.timers[k]);this.timers[k]=setTimeout(()=>this.push(k),700);}},
  async call(p,o={}){const r=await fetch(p,{...o,headers:{...(o.headers||{}),'X-Key':this.key}});if(r.status===409)return{conflict:await r.json()};if(!r.ok){const e=new Error('HTTP '+r.status);e.status=r.status;throw e;}return r.json();},
  fail(e){if(e.status===413)this.error='That file is too big to save.';else if(e.status===401)this.error='This device has lost its access. Open the private link again.';this.offline=true;this.emit();},
  async push(k){const d=this.D[k];if(!d||!d.dirty||this.busy[k])return;this.busy[k]=true;
    try{for(let i=0;i<6&&d.dirty;i++){const snap=d.data;
      const r=await this.call('/api/doc?k='+k,{method:'PUT',body:JSON.stringify({base:d.rev,data:snap})});
      if(r.conflict){const t=r.conflict;d.data=merge3(d.base,d.data,t.data);d.base=t.data;d.rev=t.rev;d.dirty=!eq(d.data,d.base);}
      else{d.rev=r.rev;d.base=snap;d.dirty=d.data!==snap;}
      this.offline=false;this.error='';this.cache(k);this.emit();}}
    catch(e){this.fail(e);}finally{this.busy[k]=false;}},
  async pull(){if(this.preview)return;try{const revs=await this.call('/api/revs');
      await Promise.all(KEYS.map(async k=>{const d=this.D[k];if(this.busy[k]||(revs[k]||0)===d.rev)return;const t=await this.call('/api/doc?k='+k);if(this.busy[k]||t.rev<=d.rev)return;
        if(d.dirty){d.data=merge3(d.base,d.data,t.data);d.dirty=!eq(d.data,t.data);}else d.data=t.data;d.base=t.data;d.rev=t.rev;this.cache(k);}));
      this.offline=false;this.emit();return true;}catch(e){this.fail(e);return false;}},
  flush(){for(const k in this.D)if(this.D[k].dirty)this.push(k);},
  pending(){return Object.values(this.D).filter(d=>d.dirty).length;},
  link(){return location.origin+'/#k='+this.key;},
  // returns 'ok' or 'locked' or 'nonet'
  async start(defaults){
    KEYS.forEach(k=>this.D[k]={rev:0,base:null,data:defaults[k]!==undefined?defaults[k]:[],dirty:false});
    if(this.preview)return 'ok';
    await IDB.open();const saved=await IDB.all();saved.forEach(([k,v])=>{if(KEYS.includes(k)||v.dirty)this.D[k]=v;});
    const hk=(location.hash.match(/k=([\w-]{24,})/)||[])[1];this.key=hk||ls.get('trs_key')||'';
    let st;try{st=await this.call('/api/status');}catch(e){this.offline=true;return this.key&&saved.length?this.run('ok'):'nonet';}
    if(!st.claimed){this.key=this.key||(crypto.randomUUID()+crypto.randomUUID()).replace(/-/g,'');try{await this.call('/api/claim',{method:'POST'});}catch(e){return e.status===403?'locked':'nonet';}}
    else if(!st.ok)return 'locked';
    ls.set('trs_key',this.key);if(!hk)history.replaceState({},'',location.pathname+location.search+'#k='+this.key);
    const ok=await this.pull();
    if(ok)for(const k of ['catalog','settings'])if(this.D[k].rev===0&&!this.D[k].dirty){this.D[k].dirty=true;this.push(k);}
    return this.run('ok');},
  run(r){setInterval(()=>{if(this.pending())this.flush();},15000);setInterval(()=>{if(document.visibilityState==='visible')this.pull();},45000);
    addEventListener('online',()=>{this.flush();this.pull();});document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')this.pull();else this.flush();});this.flush();return r;},
  async blob(k){if(this.D[k]&&this.D[k].data)return this.D[k].data;if(this.preview)return null;const r=await this.call('/api/doc?k='+k);return r.data;}
};
function useDoc(k){const[,f]=React.useState(0);React.useEffect(()=>{const g=()=>f(n=>n+1);Store.subs.add(g);return()=>Store.subs.delete(g);},[]);return[Store.get(k),v=>Store.set(k,v)];}
if(typeof module!=='undefined')module.exports={merge3};
