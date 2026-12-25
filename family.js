// ===== Yawmi Jameel — family link (cloud sync) + mother's dashboard =====
// Runs after the main script; shares its globals (family, state, render, save, ...).

const FIREBASE_CONFIG = {
  apiKey: "AIzaSyANixGEuek4_XaZFVlUjJaY3wIzKK8JVqc",
  authDomain: "yawmi-jameel-4ff34.firebaseapp.com",
  projectId: "yawmi-jameel-4ff34",
  storageBucket: "yawmi-jameel-4ff34.firebasestorage.app",
  messagingSenderId: "832180054558",
  appId: "1:832180054558:web:0690e6cb21e22906269c0f"
};
const WEB_DASH_URL = 'birdpink515-byte.github.io/yawmi-web';

// ---------- this device ----------
const DEV_KEY = 'yawmi_device_v1';
var device = (()=>{ try{ return JSON.parse(localStorage.getItem(DEV_KEY)) || {}; }catch(e){ return {}; } })();
if(!device.id){ device.id = 'd' + Date.now().toString(36) + Math.random().toString(36).slice(2,7); }
function saveDevice(){ try{ localStorage.setItem(DEV_KEY, JSON.stringify(device)); }catch(e){} }
saveDevice();
window.device = device;
function saveLocalOnly(){ try{ localStorage.setItem(KEY, JSON.stringify(family)); }catch(e){} }

// ---------- data normalisation ----------
if(!family.settings) family.settings = { approve:false };
if(!Array.isArray(family.feed)) family.feed = [];
const isHomework = t => /واجب|دروس|homework/i.test(t.name||'') || t.emoji==='📚' || t.emoji==='✏️';
function normKid(k){
  if(!k) return;
  if(!k.pending || typeof k.pending !== 'object') k.pending = {};
  if(!k.created){ const n = parseInt(String(k.id||'').replace(/\D/g,'').slice(0,13)); k.created = n || Date.now(); }
  if((k.tasks||[]).some(t=>t.once && t.once < today())) k.tasks = k.tasks.filter(t=>!(t.once && t.once < today()));
  (k.tasks||[]).forEach(t=>{ if(t.check == null) t.check = isHomework(t); });
}
function normAll(){ family.kids.forEach(normKid); }
normAll();
const nameOf = k => (k && k.name) || 'طفلك';
const isRealPhoto = p => !!p && !String(p).startsWith('data:image/svg');
const avatarOf = (k,i) => (k && k.photo) ? k.photo : AVATARS[((i||0)*3) % AVATARS.length];

// ---------- events / activity feed ----------
const myEvents = new Set();
function addEvent(k, type, text){
  const e = { id:'e'+Date.now().toString(36)+Math.random().toString(36).slice(2,6), kid:k ? k.id : '', kidName:nameOf(k), type, text, ts:Date.now(), dev:device.id };
  myEvents.add(e.id);
  family.feed.unshift(e); family.feed = family.feed.slice(0,40);
  saveLocalOnly(); Cloud.addEvent(e);
  if(dashOpen) renderDash();
}

// ---------- cloud ----------
const FAM_FIELDS = ['rewards','sound','plus','settings'];
function kidOut(k){
  const o = JSON.parse(JSON.stringify(k));
  if(isRealPhoto(o.photo)) o.photo = null;     // real photos never leave the device
  delete o._local;
  return o;
}
function fieldsOf(o){ const m = {}; Object.keys(o).forEach(f=>{ m[f] = JSON.stringify(o[f]); }); return m; }
function genCode(){
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; let s = '';
  const r = new Uint32Array(8); (window.crypto||{}).getRandomValues ? crypto.getRandomValues(r) : r.forEach((_,i)=>r[i]=Math.random()*1e9);
  for(let i=0;i<8;i++) s += A[r[i] % A.length];
  return s.slice(0,4) + '-' + s.slice(4);
}

const Cloud = {
  on:false, F:null, db:null, uid:null, fid:null, applying:false, unsub:[], firstFeed:true, status:'off', starting:null,
  last:{ kids:{}, fam:{} },
  available(){ return !!(window.YFB && FIREBASE_CONFIG && FIREBASE_CONFIG.apiKey); },
  start(){
    if(!this.available()) return Promise.resolve(false);
    if(this.starting) return this.starting;
    this.starting = (async ()=>{
      const F = window.YFB; this.F = F;
      const app = F.initializeApp(FIREBASE_CONFIG);
      try{ this.db = F.initializeFirestore(app, { localCache: F.persistentLocalCache({ tabManager: F.persistentSingleTabManager() }) }); }
      catch(e){ this.db = F.getFirestore(app); }
      const auth = F.getAuth(app);
      await new Promise((res)=>{
        let done = false;
        const un = F.onAuthStateChanged(auth, u=>{ if(u && !done){ done = true; this.uid = u.uid; un(); res(); } });
        F.signInAnonymously(auth).catch(e=>{ this.setStatus('error'); console.log('auth', e && e.code); });
      });
      this.setStatus('ready');
      if(device.fid) this.listen(device.fid);
      return true;
    })();
    return this.starting;
  },
  setStatus(s){ this.status = s; const el = document.getElementById('dLive'); if(el) paintLive(el); },
  err(e){ console.log('cloud', e && (e.code || e.message)); if(e && e.code === 'permission-denied'){ this.setStatus('denied'); } },

  async createFamily(){
    await this.start(); const F = this.F, db = this.db;
    let code, fid;
    for(let i=0;i<5;i++){
      code = genCode();
      const fref = F.doc(F.collection(db,'families')); fid = fref.id;
      try{
        await F.setDoc(F.doc(db,'codes',code), { fid, createdAt:F.serverTimestamp() });
      }catch(e){ continue; }
      await F.setDoc(fref, { code, members:{ [this.uid]:'parent' }, createdAt:F.serverTimestamp(),
        rewards:family.rewards||[], sound:family.sound!==false, plus:family.plus||null, settings:family.settings||{approve:false} });
      break;
    }
    normAll();
    const batch = F.writeBatch(db);
    family.kids.forEach(k=>{ const o = kidOut(k); batch.set(F.doc(db,'families',fid,'kids',k.id), o); this.last.kids[k.id] = fieldsOf(o); });
    await batch.commit();
    FAM_FIELDS.forEach(f=>{ this.last.fam[f] = JSON.stringify(family[f] === undefined ? null : family[f]); });
    Object.assign(device, { fid, code, role: device.role || 'parent' }); saveDevice();
    this.listen(fid);
    return code;
  },

  async joinFamily(rawCode, role){
    await this.start(); const F = this.F, db = this.db;
    const code = String(rawCode||'').toUpperCase().replace(/[^A-Z0-9]/g,'').replace(/^(.{4})(.{4}).*$/,'$1-$2');
    const c = await F.getDoc(F.doc(db,'codes',code));
    if(!c.exists()) throw new Error('nocode');
    const fid = c.data().fid;
    await F.updateDoc(F.doc(db,'families',fid), { ['members.'+this.uid]: role, joinCode: code });
    // the family's data replaces what was on this device
    family.kids = []; family.cur = 0; state = null; this.last = { kids:{}, fam:{} };
    Object.assign(device, { fid, code, role }); saveDevice(); saveLocalOnly();
    this.listen(fid);
    return fid;
  },

  leave(){
    this.unsub.forEach(u=>{ try{ u(); }catch(e){} }); this.unsub = [];
    this.on = false; this.fid = null; this.last = { kids:{}, fam:{} };
    delete device.fid; delete device.code; delete device.kidId; device.role = 'kid'; saveDevice();
  },

  listen(fid){
    const F = this.F, db = this.db; this.fid = fid; this.firstFeed = true;
    this.unsub.forEach(u=>{ try{ u(); }catch(e){} }); this.unsub = [];
    this.unsub.push(F.onSnapshot(F.doc(db,'families',fid), s=>{
      if(!s.exists()) return;
      const d = s.data(); this.applying = true;
      FAM_FIELDS.forEach(f=>{ if(d[f] !== undefined && d[f] !== null){ family[f] = d[f]; } this.last.fam[f] = JSON.stringify(d[f] === undefined ? null : d[f]); });
      if(d.code && device.code !== d.code){ device.code = d.code; saveDevice(); }
      this.applying = false; this.on = true; this.setStatus('live');
      saveLocalOnly(); refreshAll();
    }, e=>this.err(e)));
    this.unsub.push(F.onSnapshot(F.collection(db,'families',fid,'kids'), qs=>{
      this.applying = true;
      qs.docChanges().forEach(ch=>{
        const id = ch.doc.id;
        if(ch.type === 'removed'){ family.kids = family.kids.filter(k=>k.id !== id); delete this.last.kids[id]; return; }
        const d = ch.doc.data();
        let k = family.kids.find(x=>x.id === id);
        const before = k ? { pending:{...(k.pending||{})}, done:{...(k.done||{})}, noteTs: k.note && k.note.ts, taskIds: (k.tasks||[]).map(t=>t.id) } : null;
        const localPhoto = k && isRealPhoto(k.photo) ? k.photo : null;
        if(!k){ k = { id }; family.kids.push(k); }
        Object.keys(k).forEach(f=>{ if(f !== 'id' && !(f in d)) delete k[f]; });
        Object.assign(k, JSON.parse(JSON.stringify(d)));
        if(localPhoto) k.photo = localPhoto;
        this.last.kids[id] = fieldsOf(d);
        normKid(k);
        if(before){ kidChanged(k, before); kidNewTasks(k, before); }
      });
      family.kids.sort((a,b)=>(a.created||0)-(b.created||0));
      this.applying = false; this.on = true; this.setStatus('live');
      // a new day: reset on this device too (writes only if something changes)
      family.kids.forEach(k=>{ if(k.day !== today()) fixKid(k); });
      saveLocalOnly(); refreshAll();
      this.push();
    }, e=>this.err(e)));
    this.unsub.push(F.onSnapshot(F.query(F.collection(db,'families',fid,'events'), F.orderBy('ts','desc'), F.limit(40)), qs=>{
      const fresh = [];
      qs.docChanges().forEach(ch=>{ if(ch.type === 'added' && !this.firstFeed) fresh.push(ch.doc.data()); });
      family.feed = qs.docs.map(d=>d.data()); this.firstFeed = false; saveLocalOnly();
      fresh.filter(e=>!myEvents.has(e.id) && e.dev !== device.id).forEach(toastEvent);
      if(dashOpen) renderDash();
    }, e=>this.err(e)));
  },

  push(){
    if(!this.on || !this.fid || this.applying) return;
    const F = this.F, db = this.db;
    family.kids.forEach(k=>{
      normKid(k);
      const out = kidOut(k), cur = fieldsOf(out), prev = this.last.kids[k.id];
      const ref = F.doc(db,'families',this.fid,'kids',k.id);
      if(!prev){ F.setDoc(ref, out).catch(e=>this.err(e)); this.last.kids[k.id] = cur; return; }
      const upd = {};
      Object.keys(cur).forEach(f=>{
        if(cur[f] === prev[f]) return;
        if((f === 'done' || f === 'pending') && prev[f] !== undefined){
          const a = JSON.parse(prev[f] || '{}') || {}, b = out[f] || {};
          Object.keys(b).forEach(x=>{ if(JSON.stringify(a[x]) !== JSON.stringify(b[x])) upd[f+'.'+x] = b[x]; });
          Object.keys(a).forEach(x=>{ if(!(x in b)) upd[f+'.'+x] = F.deleteField(); });
        } else upd[f] = out[f];
      });
      Object.keys(prev).forEach(f=>{ if(!(f in cur)) upd[f] = F.deleteField(); });
      if(Object.keys(upd).length){
        autoEvents(k, prev, cur);
        F.updateDoc(ref, upd).catch(e=>this.err(e));
        this.last.kids[k.id] = cur;
      }
    });
    Object.keys(this.last.kids).forEach(id=>{
      if(!family.kids.find(k=>k.id === id)){ F.deleteDoc(F.doc(db,'families',this.fid,'kids',id)).catch(e=>this.err(e)); delete this.last.kids[id]; }
    });
    const fu = {};
    FAM_FIELDS.forEach(f=>{ const v = family[f] === undefined ? null : family[f]; const j = JSON.stringify(v); if(j !== this.last.fam[f]){ fu[f] = v; this.last.fam[f] = j; } });
    if(Object.keys(fu).length) F.updateDoc(F.doc(db,'families',this.fid), JSON.parse(JSON.stringify(fu))).catch(e=>this.err(e));
  },

  addEvent(e){
    if(!this.on || !this.fid) return;
    this.F.setDoc(this.F.doc(this.db,'families',this.fid,'events',e.id), e).catch(err=>this.err(err));
  }
};
window.Cloud = Cloud;

// events that come from data changes on this device (rewards, badges, a full day)
function autoEvents(k, prev, cur){
  try{
    const pr = JSON.parse(prev.redeemed || '[]') || [], cr = JSON.parse(cur.redeemed || '[]') || [];
    if(cr.length > pr.length && cr[0]) addEvent(k, 'reward', `🎁 ${nameOf(k)}: استبدال نقاط بـ «${cr[0].name}»`);
    const pb = JSON.parse(prev.badges || '{}') || {}, cb = JSON.parse(cur.badges || '{}') || {};
    Object.keys(cb).filter(b=>!pb[b]).forEach(b=>{ const B = BADGES.find(x=>x.id === b); if(B) addEvent(k, 'badge', `${B.icon} ${nameOf(k)}: وسام جديد «${B.name}»`); });
    const pc = JSON.parse(prev.cheered || '{}') || {}, cc = JSON.parse(cur.cheered || '{}') || {};
    if(cc.__day && !pc.__day) addEvent(k, 'allday', `🏆 ${nameOf(k)}: كل مهام اليوم مكتملة!`);
  }catch(e){}
}

// what the child sees when mum acts from her device
function kidChanged(k, before){
  if(device.role === 'parent' || !state || k.id !== state.id) return;
  Object.keys(before.pending).forEach(id=>{
    if(k.pending[id]) return;
    const t = (k.tasks||[]).find(x=>x.id === id); if(!t) return;
    if(k.done[id] && !before.done[id]){ sparkle(30); cheer(); showModal('✅','ماما أكّدت!', `أحسنت! حصلت على نقطة «${t.name}» ⭐`); }
    else if(!k.done[id]) showModal('🔁','ماما تقول', `«${t.name}» لم تكتمل بعد، جرّب مرة ثانية 💪`);
  });
}
function kidNewTasks(k, before){
  if(device.role === 'parent' || !state || k.id !== state.id || !before.taskIds) return;
  const fresh = (k.tasks||[]).filter(t=>!before.taskIds.includes(t.id) && t.byParent);
  fresh.forEach(t=>{ sparkle(10); showModal('📝','مهمة جديدة من ماما وبابا', `${t.emoji} ${t.name}${t.once ? ' (لليوم فقط)' : ''}`); });
}
function checkBonus(){
  if(device.role === 'parent' || !state || !state.bonus || state.bonus.seen) return;
  const b = state.bonus; state.bonus = { ...b, seen:true }; save();
  sparkle(35); cheer(); showModal('🎉', `+${b.n} ${b.n === 1 ? 'نقطة' : (b.n === 2 ? 'نقطتان' : 'نقاط')} من ماما وبابا!`, b.reason ? `لأنك ${b.reason} 💛` : 'فخورين فيك 💛');
}
function checkNote(){
  if(device.role === 'parent' || !state || !state.note || state.note.seen) return;
  const n = state.note; state.note = { ...n, seen:true }; save();
  sparkle(12); showModal('💌','رسالة من ماما', n.text);
}

// ---------- hooks into the child's app ----------
const _render = render;
render = function(){
  normAll();
  if(state && !family.kids.includes(state)){ state = family.kids.find(k=>k.id === state.id) || null; }
  if(state){
    _render();
    document.querySelectorAll('.task[data-tid]').forEach(b=>{
      const id = b.dataset.tid;
      if(state.pending && state.pending[id] && !state.done[id]){
        b.classList.add('pendingT');
        const tx = b.querySelector('.txt'); if(tx && !tx.querySelector('.pTag')){ const s = document.createElement('small'); s.className = 'pTag'; s.textContent = '⏳ بانتظار تأكيد ماما'; tx.appendChild(s); }
        const ck = b.querySelector('.check'); if(ck) ck.textContent = '⏳';
      }
    });
    const lb = document.getElementById('linkBtn'); if(lb) lb.textContent = device.fid ? '🔗 الأجهزة المرتبطة' : '🔗 ربط جوال الأم والأجهزة';
    const ap = document.getElementById('approveBtn'); if(ap) ap.textContent = family.settings.approve ? '✋ تأكيد ماما للواجبات: يعمل' : '✋ تأكيد ماما للواجبات: مطفأ';
    checkNote(); checkBonus();
  }
  if(dashOpen) renderDash();
};

const _toggle = toggle;
toggle = function(t, ev){
  const k = state; normKid(k);
  if(!k.done[t.id] && family.settings.approve && t.check){
    if(k.pending[t.id]){ delete k.pending[t.id]; save(); render(); addEvent(k,'cancel',`↩️ ${nameOf(k)}: سحب «${t.name}»`); return; }
    k.pending[t.id] = Date.now(); save(); render();
    addEvent(k, 'pending', `⏳ ${nameOf(k)}: أنهيت «${t.name}» — بانتظار تأكيدك`);
    showModal('⏳','أرسلناها لماما!', `عندما تؤكد ماما أنك أنهيت «${t.name}» تحصل على نقطتك ⭐`);
    return;
  }
  const wasDone = !!k.done[t.id];
  if(k.pending[t.id]) delete k.pending[t.id];
  _toggle(t, ev);
  addEvent(k, wasDone ? 'undo' : 'done', wasDone ? `↩️ ${nameOf(k)}: إلغاء «${t.name}»` : `✅ ${nameOf(k)}: ${t.emoji} ${t.name}`);
};

const _stopScreen = stopScreen;
stopScreen = function(){
  const k = state; const was = k && k.screenStart;
  _stopScreen();
  if(was){ k.otSent = false; save();
    addEvent(k, k.screenLate > 0 ? 'late' : 'screen_off', k.screenLate > 0 ? `⚠️ ${nameOf(k)}: إغلاق الجهاز متأخراً ${k.screenLate} د` : `📵 ${nameOf(k)}: إغلاق الجهاز في الوقت 👏`); }
};
(function(){
  const sb = document.getElementById('sBtn'), orig = sb.onclick;
  sb.onclick = function(){ const before = !!(state && state.screenStart); orig(); if(!before && state && state.screenStart) addEvent(state, 'screen_on', `📱 ${nameOf(state)}: بدء وقت الجهاز (المسموح ${state.screenLimit} د)`); };
})();
setInterval(()=>{
  if(device.role === 'parent') return;
  const k = state;
  if(k && k.screenStart && leftSec(k) <= 0 && !k.otSent){ k.otSent = true; save(); addEvent(k, 'overtime', `⏰ ${nameOf(k)}: انتهى وقت الجهاز ولم يُغلق بعد`); }
}, 5000);

// ---------- mother's actions ----------
function approveTask(k, tid){
  const t = (k.tasks||[]).find(x=>x.id === tid); if(!t) return;
  delete k.pending[tid];
  if(!k.done[tid]){ k.done[tid] = true; k.stars = (k.stars||0) + 1; k.earned = (k.earned||0) + 1; }
  const keep = state; state = k; try{ logDay(); }catch(e){} state = keep;
  save(); addEvent(k, 'approved', `👍 تم تأكيد «${t.name}» لـ ${nameOf(k)} (+١ نقطة)`);
}
function rejectTask(k, tid){
  const t = (k.tasks||[]).find(x=>x.id === tid); if(!t) return;
  delete k.pending[tid]; save();
  addEvent(k, 'rejected', `🔁 طلبتِ من ${nameOf(k)} إكمال «${t.name}»`);
}
function addTaskFor(k, t){
  normKid(k);
  k.tasks.push(t); save();
  addEvent(k, 'task_added', `📝 مهمة جديدة لـ ${nameOf(k)}: ${t.emoji} ${t.name}${t.once ? ' (اليوم فقط)' : ''}`);
}
function givePoints(k, n, reason){
  n = Math.max(1, Math.min(20, parseInt(n)||1)); reason = String(reason||'').trim();
  k.stars = (k.stars||0) + n; k.earned = (k.earned||0) + n;
  k.bonus = { n, reason, ts:Date.now(), seen:false };
  const keep = state; state = k; try{ checkBadges(); }catch(e){} state = keep;
  save(); addEvent(k, 'bonus', `🏅 +${n} لـ ${nameOf(k)}${reason ? ': ' + reason : ''}`);
}
function sendNote(k, text){
  text = String(text||'').trim(); if(!text) return;
  k.note = { text, ts:Date.now(), seen:false }; save();
  addEvent(k, 'note', `💌 رسالة إلى ${nameOf(k)}: ${text}`);
}

// ---------- UI: styles + panels ----------
(function injectUI(){
  const css = document.createElement('style');
  css.textContent = `
  .task.pendingT{background:#FFF6DD;border:3px dashed #FFC94D}
  .pTag{display:block;color:#B7791F!important;font-weight:800!important;font-size:12.5px!important}
  #dash{position:fixed;inset:0;z-index:15;background:linear-gradient(180deg,#F3EEFF,#FFF8EE 320px);overflow-y:auto;display:none;padding:calc(14px + env(safe-area-inset-top)) 16px 90px}
  #dash.show{display:block}
  .dWrap{max-width:1500px;margin:0 auto}
  .dHead{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px;margin-bottom:14px}
  .dHead h1{margin:0;font-size:clamp(22px,2.6vw,36px)}
  .dHead small{color:var(--muted);font-size:clamp(13px,1.2vw,17px)}
  .dBtns{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
  .dBtns button{border:none;border-radius:14px;padding:10px 14px;font:inherit;font-weight:800;background:#fff;color:var(--ink);box-shadow:0 2px 0 rgba(0,0,0,.06);cursor:pointer}
  .live{display:inline-flex;align-items:center;gap:6px;font-weight:800;font-size:14px;background:#fff;border-radius:14px;padding:9px 12px}
  .live i{width:10px;height:10px;border-radius:50%;background:#bbb;display:inline-block}
  .live.on i{background:#2ECC71;box-shadow:0 0 0 4px rgba(46,204,113,.2);animation:pulse 1.6s infinite}
  @keyframes pulse{50%{box-shadow:0 0 0 8px rgba(46,204,113,0)}}
  .dPend{background:#FFF4D6;border:3px solid #FFC94D;border-radius:22px;padding:12px 14px;margin-bottom:14px}
  .dPend h3{margin:0 0 8px}
  .pRow{display:flex;flex-wrap:wrap;align-items:center;gap:10px;background:#fff;border-radius:16px;padding:10px 12px;margin-top:8px}
  .pRow .pT{flex:1;min-width:180px;font-weight:800;font-size:clamp(15px,1.3vw,19px)}
  .pRow button{border:none;border-radius:12px;padding:10px 14px;font:inherit;font-weight:800;cursor:pointer}
  .okB{background:#4CC38A;color:#fff}.noB{background:#FFE3EA;color:#C2405F}
  .dMain{display:grid;grid-template-columns:1fr;gap:16px}
  @media(min-width:980px){.dMain{grid-template-columns:1fr 340px}}
  .dKids{display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:16px;align-content:start}
  .kc{background:#fff;border-radius:24px;padding:16px;box-shadow:0 4px 18px rgba(59,47,74,.08);border-top:8px solid var(--kc)}
  .kcTop{display:flex;align-items:center;gap:12px}
  .kcAv{width:clamp(56px,5vw,74px);height:clamp(56px,5vw,74px);border-radius:50%;background:#F7F2FB center/cover no-repeat;border:4px solid var(--kc);flex:0 0 auto;display:grid;place-items:center;font-size:28px}
  .kcN{flex:1}.kcN b{font-size:clamp(19px,1.7vw,26px);display:block}
  .kcN small{color:var(--muted);font-weight:700}
  .kcPts{background:#FFF0C2;border-radius:14px;padding:6px 10px;font-weight:800;font-size:clamp(16px,1.4vw,22px);white-space:nowrap}
  .kcBar{height:12px;background:#F1EAF7;border-radius:8px;overflow:hidden;margin:12px 0 6px}
  .kcBar i{display:block;height:100%;background:var(--kc);transition:width .5s}
  .hw{border-radius:14px;padding:9px 12px;font-weight:800;margin:8px 0;font-size:clamp(14px,1.2vw,17px)}
  .hw.ok{background:#E9F9EF;color:#1F7A4D}.hw.wait{background:#FFF4D6;color:#9A6A00}.hw.no{background:#F6F1FB;color:#6E6380}
  .scr{border-radius:14px;padding:9px 12px;font-weight:800;margin:8px 0;background:#EEF7FF;color:#165A8A;font-size:clamp(14px,1.2vw,17px)}
  .scr.over{background:#FFE3E3;color:#B42323;animation:blink 1s infinite}
  @keyframes blink{50%{opacity:.65}}
  .per{margin-top:8px}
  .per .ph{font-size:13px;font-weight:800;color:var(--muted);margin-bottom:4px}
  .chips{display:flex;flex-wrap:wrap;gap:6px}
  .chip{display:inline-flex;align-items:center;gap:4px;border-radius:12px;padding:4px 8px;font-size:clamp(12.5px,1vw,15px);font-weight:700;background:#F6F1FB;color:#6E6380}
  .chip.d{background:#E3F7EB;color:#1F7A4D}.chip.p{background:#FFF0C2;color:#9A6A00}
  .kcAct{display:flex;gap:8px;margin-top:12px}
  .kcAct button{flex:1;border:none;border-radius:12px;padding:9px;font:inherit;font-weight:800;background:#F1EAF7;color:var(--ink);cursor:pointer}
  .dFeed{background:#fff;border-radius:24px;padding:14px;box-shadow:0 4px 18px rgba(59,47,74,.08);align-self:start;position:sticky;top:10px}
  .dFeed h3{margin:0 0 8px}
  .fe{display:flex;gap:10px;padding:8px 0;border-bottom:1px solid #F3EEF8;font-size:clamp(14px,1.1vw,16px)}
  .fe:last-child{border-bottom:none}
  .fe .dot{width:10px;height:10px;border-radius:50%;margin-top:7px;flex:0 0 auto}
  .fe small{display:block;color:var(--muted);font-size:12px}
  .empty2{color:var(--muted);text-align:center;padding:16px}
  #toasts{position:fixed;top:calc(12px + env(safe-area-inset-top));left:50%;transform:translateX(-50%);z-index:60;display:flex;flex-direction:column;gap:8px;width:min(520px,92vw);pointer-events:none}
  .toast{background:#3B2F4A;color:#fff;border-radius:18px;padding:12px 16px;font-weight:800;box-shadow:0 8px 24px rgba(0,0,0,.25);animation:tin .35s;pointer-events:auto}
  .toast.pending{background:#B7791F}.toast.overtime,.toast.late{background:#C2405F}.toast.done,.toast.approved{background:#1F8A5B}
  @keyframes tin{from{transform:translateY(-14px);opacity:0}}
  .lnk h2{margin:4px 0}
  .codeBig{font-size:34px;font-weight:800;letter-spacing:3px;direction:ltr;background:#F5F2FF;border:3px dashed var(--theme);border-radius:18px;padding:10px;margin:10px 0}
  .lnk input{width:100%;font:inherit;font-size:22px;text-align:center;letter-spacing:3px;direction:ltr;text-transform:uppercase;padding:10px;border-radius:14px;border:3px solid #EEE6F5;margin:6px 0 10px}
  .roleRow{display:flex;gap:8px;margin-bottom:10px}
  .roleRow button{flex:1;border:3px solid #EEE6F5;background:#FCFAFE;border-radius:16px;padding:10px;font:inherit;font-weight:800;cursor:pointer}
  .roleRow button.sel{border-color:var(--theme);background:#F5F2FF}
  .stepsL{text-align:right;font-size:14.5px;line-height:1.8;background:#FCFAFE;border-radius:14px;padding:10px 14px;margin:8px 0}
  .errT{color:#C2405F;font-weight:800;min-height:20px}
  `;
  document.head.appendChild(css);
  const wrap = document.createElement('div');
  wrap.innerHTML = `
  <div id="dash"><div class="dWrap">
    <div class="dHead">
      <div><h1>👨‍👩‍👧 لوحة متابعة العائلة</h1><small id="dDate"></small></div>
      <div class="dBtns">
        <span id="dLive" class="live"><i></i><span></span></span>
        <button id="dSound">🔔 تفعيل الصوت</button>
        <button id="dFull">🖥️ ملء الشاشة</button>
        <button id="dLinkB">🔗 الربط</button>
        <button id="dKid">🧒 شاشة الطفل</button>
      </div>
    </div>
    <div id="dPending"></div>
    <div class="dMain">
      <div id="dKids" class="dKids"></div>
      <aside class="dFeed"><h3>📰 آخر الأحداث</h3><div id="dFeedList"></div></aside>
    </div>
  </div></div>
  <div id="toasts"></div>
  <div class="modal" id="linkBox"><div class="box lnk" id="linkInner"></div></div>
  <div class="modal" id="taskBox"><div class="box" style="text-align:right;max-height:90vh;overflow-y:auto">
    <div class="big" style="font-size:46px;text-align:center">📝</div><h2 id="tbTitle" style="margin:4px 0;text-align:center">مهمة جديدة</h2>
    <input id="tbName" maxlength="40" placeholder="مثلاً: أقرأ سورة الكهف" style="width:100%;font:inherit;font-size:17px;padding:10px 12px;border-radius:14px;border:2px solid #EEE6F5;margin:6px 0">
    <div class="emojis" id="tbEmoji" style="margin:4px 0 8px"></div>
    <div style="font-weight:800;margin-bottom:4px">الوقت</div>
    <div class="chips" id="tbPer" style="margin-bottom:10px"></div>
    <div class="roleRow"><button data-o="today" class="sel">📅 اليوم فقط</button><button data-o="daily">🔁 كل يوم</button></div>
    <label style="display:flex;gap:8px;align-items:center;font-weight:800;margin:6px 0"><input type="checkbox" id="tbStar"> ⭐ مهمة مهمة (إطار ذهبي)</label>
    <label style="display:flex;gap:8px;align-items:center;font-weight:800;margin:6px 0 12px"><input type="checkbox" id="tbCheck"> ✋ تحتاج تأكيدي قبل احتساب النقطة</label>
    <p class="errT" id="tbErr"></p>
    <div class="row"><button class="btn ghost" id="tbCancel">إلغاء</button><button class="btn" id="tbSave">إضافة ✅</button></div>
  </div></div>
  <div class="modal" id="ptsBox"><div class="box">
    <div class="big" style="font-size:50px">🏅</div><h2 id="pbTitle" style="margin:4px 0">نقاط إضافية</h2>
    <p style="margin:0 0 8px;color:var(--muted)">كافئي طفلك على تصرّف جميل</p>
    <div class="roleRow" id="pbN" style="direction:ltr"><button data-n="1" class="sel">+١</button><button data-n="2">+٢</button><button data-n="3">+٣</button><button data-n="5">+٥</button></div>
    <div class="chips" id="pbQuick" style="justify-content:center;margin-bottom:8px"></div>
    <input id="pbReason" maxlength="60" placeholder="السبب (اختياري): مثلاً ساعد أخته" style="width:100%;font:inherit;font-size:16px;padding:10px 12px;border-radius:14px;border:2px solid #EEE6F5;margin:4px 0 12px">
    <div class="row"><button class="btn ghost" id="pbCancel">إلغاء</button><button class="btn" id="pbSave">إعطاء النقاط 🎉</button></div>
  </div></div>
  <div class="modal" id="noteBox"><div class="box">
    <div class="big" style="font-size:50px">💌</div><h2 id="noteTitle" style="margin:4px 0">رسالة</h2>
    <textarea id="noteText" rows="3" maxlength="200" style="width:100%;font:inherit;font-size:17px;padding:10px;border-radius:14px;border:2px solid #EEE6F5;margin:8px 0"></textarea>
    <div class="chips" id="noteQuick" style="justify-content:center;margin-bottom:10px"></div>
    <div class="row"><button class="btn ghost" id="noteCancel">إلغاء</button><button class="btn" id="noteSend">إرسال 💌</button></div>
  </div></div>`;
  document.body.appendChild(wrap);
  // approval toggle in the parent panel
  const ab = document.createElement('button'); ab.className = 'btn ghost'; ab.id = 'approveBtn';
  const sb = document.getElementById('soundBtn'); sb.parentNode.insertBefore(ab, sb);
  ab.onclick = ()=>{ if(!requirePlus('تأكيد ماما للواجبات من مزايا بلس ✋')) return; family.settings = { ...family.settings, approve: !family.settings.approve }; save(); render(); };
})();

// ---------- dashboard ----------
let dashOpen = false;
function paintLive(el){
  const s = Cloud.status, on = s === 'live';
  el.className = 'live' + (on ? ' on' : '');
  el.querySelector('span').textContent = on ? 'متصل مباشرة' : (device.fid ? (s === 'denied' ? 'لا توجد صلاحية' : 'جاري الاتصال…') : 'هذا الجهاز فقط');
}
function openDash(){ dashOpen = true; document.getElementById('dash').classList.add('show'); renderDash(); }
function closeDash(){ dashOpen = false; document.getElementById('dash').classList.remove('show'); }
const ago = ts => { const s = Math.max(0, Math.round((Date.now()-ts)/1000)); if(s < 60) return 'الآن'; const m = Math.round(s/60); if(m < 60) return 'قبل ' + m + ' د'; const h = Math.round(m/60); if(h < 24) return 'قبل ' + h + ' س'; return 'قبل ' + Math.round(h/24) + ' يوم'; };
const curPeriod = ()=>{ const h = new Date().getHours(); if(h<7) return 'morning'; if(h<12) return 'school'; if(h<16) return 'after'; if(h<19) return 'evening'; return 'night'; };
const esc = s => String(s==null?'':s).replace(/[&<>"]/g, c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));

function renderDash(){
  if(!dashOpen) return;
  normAll();
  document.getElementById('dDate').textContent = new Date().toLocaleDateString('ar', { weekday:'long', day:'numeric', month:'long' });
  paintLive(document.getElementById('dLive'));
  // approvals waiting
  const pend = [];
  family.kids.forEach(k=>Object.keys(k.pending||{}).forEach(id=>{ if(k.day === today() && !k.done[id]){ const t = k.tasks.find(x=>x.id === id); if(t) pend.push({k,t}); } }));
  const pd = document.getElementById('dPending');
  pd.innerHTML = pend.length ? `<div class="dPend"><h3>✋ بانتظار تأكيدك (${pend.length})</h3>${pend.map((p,i)=>`<div class="pRow"><span class="pT">${esc(nameOf(p.k))}: ${p.t.emoji} ${esc(p.t.name)}</span><button class="okB" data-a="ok" data-i="${i}">✅ تأكيد</button><button class="noB" data-a="no" data-i="${i}">🔁 لم يكتمل</button></div>`).join('')}</div>` : '';
  pd.querySelectorAll('button').forEach(b=>b.onclick = ()=>{ const p = pend[+b.dataset.i]; (b.dataset.a === 'ok' ? approveTask : rejectTask)(p.k, p.t.id); renderDash(); });
  // kid cards
  const kd = document.getElementById('dKids');
  if(!family.kids.length){ kd.innerHTML = `<div class="kc" style="--kc:#8E7CFF"><div class="empty2">لا يوجد أطفال بعد.<br>${device.fid ? 'ستظهر بيانات الأطفال هنا عندما تُضاف من أجهزتهم.' : 'أضيفي طفلاً من شاشة الطفل، أو اربطي هذا الجهاز برمز العائلة.'}</div></div>`; }
  else kd.innerHTML = family.kids.map((k,i)=>{
    const isToday = k.day === today(), done = isToday ? (k.done||{}) : {}, pnd = isToday ? (k.pending||{}) : {};
    const tot = k.tasks.length, dn = k.tasks.filter(t=>done[t.id]).length;
    const hw = k.tasks.filter(t=>t.check);
    const hwLine = hw.length ? hw.map(t=> done[t.id] ? `<div class="hw ok">📚 ${esc(t.name)}: أُنجز ✅</div>` : (pnd[t.id] ? `<div class="hw wait">📚 ${esc(t.name)}: أُنجز ⏳ بانتظار تأكيدك</div>` : `<div class="hw no">📚 ${esc(t.name)}: لم يُنجز بعد</div>`)).join('') : '';
    let scr = '';
    if(isToday && k.screenStart){ const left = leftSec(k); scr = left > 0 ? `<div class="scr">📱 على الجهاز الآن — باقي ${fmt(left)}</div>` : `<div class="scr over">⚠️ تجاوز وقت الجهاز بـ ${fmt(-left)} ولم يُغلق</div>`; }
    else { const used = isToday ? Math.round(usedSec(k)/60) : 0; scr = `<div class="scr">📱 وقت الجهاز اليوم: ${used} من ${k.screenLimit||60} د${isToday && k.screenBonus ? ' — أُغلق في الوقت 👏' : ''}${isToday && k.screenLate ? ' — تأخير ' + k.screenLate + ' د ⚠️' : ''}</div>`; }
    const cp = curPeriod();
    const pers = PERIODS.map(p=>{ const ts = k.tasks.filter(t=>t.period === p.id); if(!ts.length) return '';
      const c = ts.filter(t=>done[t.id]).length;
      const chips = ts.map(t=>`<span class="chip ${done[t.id] ? 'd' : (pnd[t.id] ? 'p' : '')}" title="${esc(t.name)}">${t.emoji}${p.id === cp ? ' ' + esc(t.name) : ''}${done[t.id] ? ' ✓' : (pnd[t.id] ? ' ⏳' : '')}</span>`).join('');
      return `<div class="per"><div class="ph">${p.icon} ${p.name} (${c}/${ts.length})${p.id === cp ? ' ← الآن' : ''}</div><div class="chips">${chips}</div></div>`; }).join('');
    const av = avatarOf(k,i);
    return `<div class="kc" style="--kc:${k.color||'#8E7CFF'}">
      <div class="kcTop"><div class="kcAv" style="background-image:url(&quot;${av}&quot;)"></div>
        <div class="kcN"><b>${esc(nameOf(k))}</b><small>${dn} من ${tot} مهمة اليوم</small></div>
        <div class="kcPts">🏅 ${k.stars||0}</div></div>
      <div class="kcBar"><i style="width:${tot ? dn/tot*100 : 0}%"></i></div>
      ${hwLine}${scr}${pers}
      <div class="kcAct"><button data-a="task" data-k="${k.id}">➕ مهمة</button><button data-a="pts" data-k="${k.id}">🏅 نقاط</button></div>
      <div class="kcAct" style="margin-top:8px"><button data-a="note" data-k="${k.id}">💌 رسالة</button><button data-a="edit" data-k="${k.id}">✏️ كل المهام</button></div>
    </div>`;
  }).join('');
  kd.querySelectorAll('button[data-a]').forEach(b=>b.onclick = ()=>{
    const k = family.kids.find(x=>x.id === b.dataset.k); if(!k) return;
    if(b.dataset.a === 'note') openNote(k);
    else if(b.dataset.a === 'task') openTaskBox(k);
    else if(b.dataset.a === 'pts') openPtsBox(k);
    else { if(!requirePlus('تعديل المهام من مزايا بلس ✏️')) return; const i = family.kids.indexOf(k); closeDash(); family.cur = i; state = k; parentMode = true; render(); window.scrollTo(0, document.body.scrollHeight); }
  });
  // feed
  const fl = document.getElementById('dFeedList');
  const feed = (family.feed||[]).slice(0,30);
  fl.innerHTML = feed.length ? feed.map(e=>{ const k = family.kids.find(x=>x.id === e.kid); return `<div class="fe"><span class="dot" style="background:${(k && k.color) || '#bbb'}"></span><div>${esc(e.text)}<small>${ago(e.ts)}</small></div></div>`; }).join('') : '<div class="empty2">ستظهر هنا كل مهمة ينجزها الأطفال 👀</div>';
}
setInterval(()=>{ if(dashOpen) renderDash(); }, 15000);
setInterval(()=>{ if(dashOpen && family.kids.some(k=>k.screenStart)) renderDash(); }, 1000);

let chimeOn = false;
function chime(kind){
  if(!chimeOn || family.sound === false) return;
  try{
    audioCtx = audioCtx || new (window.AudioContext||window.webkitAudioContext)();
    const notes = (kind === 'overtime' || kind === 'late') ? [520, 390] : (kind === 'pending' ? [660, 880, 660] : [784, 1046]);
    notes.forEach((f,i)=>{ const o = audioCtx.createOscillator(), g = audioCtx.createGain(), t = audioCtx.currentTime + i*0.16;
      o.type = 'sine'; o.frequency.value = f; o.connect(g); g.connect(audioCtx.destination);
      g.gain.setValueAtTime(.22, t); g.gain.exponentialRampToValueAtTime(.001, t + .35); o.start(t); o.stop(t + .36); });
  }catch(e){}
}
function toastEvent(e){
  if(device.role !== 'parent' && !dashOpen) return;
  const box = document.getElementById('toasts'); const d = document.createElement('div');
  d.className = 'toast ' + e.type; d.textContent = e.text; box.prepend(d);
  setTimeout(()=>d.remove(), 6000); chime(e.type);
}

let tbEmoji = '⭐', tbPer = 'after', tbOnce = true;
function openTaskBox(k){
  if(!requirePlus('إضافة مهام خاصة من مزايا بلس ✏️')) return;
  document.getElementById('tbTitle').textContent = 'مهمة جديدة لـ ' + nameOf(k);
  document.getElementById('tbName').value = ''; document.getElementById('tbErr').textContent = '';
  document.getElementById('tbStar').checked = false; document.getElementById('tbCheck').checked = false;
  tbEmoji = '⭐'; tbPer = curPeriod(); tbOnce = true;
  const em = document.getElementById('tbEmoji'); em.innerHTML = '';
  ['⭐','📚','✏️','🕌','📖','🤲','🧹','🧺','🛏️','🪥','🍽️','💧','⚽','🎨','🎹','🐶','🌱','❤️','🤝','🎁'].forEach(e=>{ const b = document.createElement('button'); b.textContent = e; if(e === tbEmoji) b.classList.add('sel');
    b.onclick = ()=>{ tbEmoji = e; [...em.children].forEach(c=>c.classList.remove('sel')); b.classList.add('sel'); if(e === '📚' || e === '✏️') document.getElementById('tbCheck').checked = true; }; em.appendChild(b); });
  const pr = document.getElementById('tbPer'); pr.innerHTML = '';
  PERIODS.forEach(p=>{ const b = document.createElement('button'); b.className = 'chip'; b.style.cssText = 'border:none;cursor:pointer;padding:8px 10px'; b.textContent = p.icon + ' ' + p.name;
    const paint = ()=>[...pr.children].forEach((c,i)=>{ const on = PERIODS[i].id === tbPer; c.style.background = on ? 'var(--theme)' : ''; c.style.color = on ? '#fff' : ''; });
    b.onclick = ()=>{ tbPer = p.id; paint(); }; pr.appendChild(b); paint(); });
  const oo = document.querySelectorAll('#taskBox .roleRow button');
  oo.forEach(b=>{ b.classList.toggle('sel', b.dataset.o === 'today'); b.onclick = ()=>{ tbOnce = b.dataset.o === 'today'; oo.forEach(x=>x.classList.toggle('sel', x === b)); }; });
  document.getElementById('tbSave').onclick = ()=>{
    const name = document.getElementById('tbName').value.trim();
    if(!name){ document.getElementById('tbErr').textContent = 'اكتبي اسم المهمة'; return; }
    addTaskFor(k, { id:'p'+Date.now().toString(36), period:tbPer, emoji:tbEmoji, name, special:document.getElementById('tbStar').checked, check:document.getElementById('tbCheck').checked, byParent:true, once: tbOnce ? today() : undefined });
    document.getElementById('taskBox').classList.remove('show'); render(); renderDash();
  };
  document.getElementById('taskBox').classList.add('show');
  setTimeout(()=>document.getElementById('tbName').focus(), 50);
}
document.getElementById('tbCancel').onclick = ()=>document.getElementById('taskBox').classList.remove('show');
let pbN = 1;
function openPtsBox(k){
  document.getElementById('pbTitle').textContent = 'نقاط إضافية لـ ' + nameOf(k);
  const ri = document.getElementById('pbReason'); ri.value = ''; pbN = 1;
  const nb = document.querySelectorAll('#pbN button');
  nb.forEach(b=>{ b.classList.toggle('sel', b.dataset.n === '1'); b.onclick = ()=>{ pbN = +b.dataset.n; nb.forEach(x=>x.classList.toggle('sel', x === b)); }; });
  const q = document.getElementById('pbQuick'); q.innerHTML = '';
  ['ساعدت إخوتك','كنت مؤدباً','أنهيت الواجب بدون تذكير','رتّبت غرفتك','صليت في وقتها','قلت الصدق'].forEach(r=>{ const c = document.createElement('button'); c.className = 'chip'; c.style.cssText = 'border:none;cursor:pointer'; c.textContent = r; c.onclick = ()=>{ ri.value = r; }; q.appendChild(c); });
  document.getElementById('pbSave').onclick = ()=>{ givePoints(k, pbN, ri.value); document.getElementById('ptsBox').classList.remove('show'); render(); renderDash(); };
  document.getElementById('ptsBox').classList.add('show');
}
document.getElementById('pbCancel').onclick = ()=>document.getElementById('ptsBox').classList.remove('show');

function openNote(k){
  document.getElementById('noteTitle').textContent = 'رسالة إلى ' + nameOf(k);
  const ta = document.getElementById('noteText'); ta.value = '';
  const q = document.getElementById('noteQuick'); q.innerHTML = '';
  ['فخورة فيك ❤️','أحسنت يا بطل 🌟','لا تنسَ الواجب 📚','حان وقت النوم 🌙','أغلق الجهاز الآن 📵'].forEach(s=>{ const c = document.createElement('button'); c.className = 'chip'; c.style.border = 'none'; c.style.cursor = 'pointer'; c.textContent = s; c.onclick = ()=>{ ta.value = s; }; q.appendChild(c); });
  document.getElementById('noteSend').onclick = ()=>{ sendNote(k, ta.value); document.getElementById('noteBox').classList.remove('show'); renderDash(); };
  document.getElementById('noteBox').classList.add('show');
}
document.getElementById('noteCancel').onclick = ()=>document.getElementById('noteBox').classList.remove('show');
document.getElementById('dSound').onclick = (e)=>{ chimeOn = true; try{ audioCtx = audioCtx || new (window.AudioContext||window.webkitAudioContext)(); audioCtx.resume(); }catch(x){} e.target.textContent = '🔔 الصوت يعمل'; chime('done'); };
document.getElementById('dFull').onclick = ()=>{ try{ const el = document.documentElement; (document.fullscreenElement ? document.exitFullscreen() : el.requestFullscreen()).catch(()=>{}); }catch(e){} };
document.getElementById('dKid').onclick = ()=>parentGate(()=>{ closeDash(); if(!state && family.kids.length){ state = family.kids[0]; family.cur = 0; } if(!state) openSetup(true); else render(); });
document.getElementById('dLinkB').onclick = ()=>openLink();
document.getElementById('dashBtn').onclick = ()=>{ parentMode = false; render(); openDash(); };

// ---------- linking devices ----------
let joinRole = 'kid';
function openLink(view){
  const box = document.getElementById('linkInner');
  const close = '<button class="xBtn" id="lkX">✕</button>';
  if(!Cloud.available()){
    box.innerHTML = close + `<div class="big" style="font-size:50px">🔗</div><h2>ربط الأجهزة</h2><p>ربط جوال الأم والأجهزة يعمل في تطبيق «يومي الجميل» على الجوال وعلى صفحة المتابعة.</p>`;
  } else if(device.fid && view !== 'join'){
    const roleTxt = device.role === 'parent' ? 'جهاز ولي الأمر (لوحة المتابعة)' : 'جهاز طفل';
    box.innerHTML = close + `<div class="big" style="font-size:50px">👨‍👩‍👧</div><h2>عائلتكم مرتبطة ✅</h2>
      <p style="margin:4px 0;color:var(--muted)">هذا الجهاز: <b>${roleTxt}</b></p>
      <div>رمز العائلة</div><div class="codeBig">${esc(device.code||'…')}</div>
      <div class="stepsL">📱 <b>جهاز طفل جديد:</b> افتحوا التطبيق ← «عندي رمز عائلة» ← أدخلوا الرمز ← اختاروا «جهاز طفل».<br>
      💻 <b>جوال الأم أو اللابتوب أو الشاشة:</b> ${WEB_DASH_URL ? `افتحي <b style="direction:ltr;display:inline-block">${esc(WEB_DASH_URL)}</b> أو التطبيق` : 'افتحي التطبيق'} ← «عندي رمز عائلة» ← اختاري «جهاز ولي الأمر».</div>
      <p class="errT" id="lkErr"></p>
      <button class="btn ghost" id="lkLeave" style="width:100%;color:#C2405F">فك ربط هذا الجهاز</button>`;
    let armed = false;
    document.getElementById('lkLeave').onclick = (e)=>{ if(!armed){ armed = true; e.target.textContent = '⚠️ اضغطي مرة ثانية للتأكيد'; return; } Cloud.leave(); document.getElementById('linkBox').classList.remove('show'); render(); if(dashOpen) renderDash(); };
  } else if(view === 'join'){
    box.innerHTML = close + `<div class="big" style="font-size:50px">🔑</div><h2>الانضمام لعائلة</h2>
      <p style="margin:2px 0 6px;color:var(--muted)">أدخلي رمز العائلة الظاهر في جهاز ولي الأمر</p>
      <input id="lkCode" maxlength="9" placeholder="ABCD-1234" autocomplete="off">
      <div style="font-weight:800;margin-bottom:6px">هذا الجهاز هو:</div>
      <div class="roleRow"><button data-r="kid">🧒 جهاز طفل</button><button data-r="parent">👩 جهاز ولي الأمر</button></div>
      <p class="errT" id="lkErr"></p>
      <button class="btn" id="lkJoin" style="width:100%">ربط ✅</button>`;
    const rr = box.querySelectorAll('.roleRow button');
    const paint = ()=>rr.forEach(b=>b.classList.toggle('sel', b.dataset.r === joinRole)); paint();
    rr.forEach(b=>b.onclick = ()=>{ joinRole = b.dataset.r; paint(); });
    document.getElementById('lkJoin').onclick = async (e)=>{
      const err = document.getElementById('lkErr'); err.textContent = ''; e.target.disabled = true; e.target.textContent = 'جاري الربط…';
      try{
        await Cloud.joinFamily(document.getElementById('lkCode').value, joinRole);
        document.getElementById('linkBox').classList.remove('show'); document.getElementById('setup').classList.remove('show');
        if(joinRole === 'parent'){ openDash(); }
        else { pickKidWhenReady(); }
      }catch(x){
        err.textContent = (x && x.message === 'nocode') ? 'الرمز غير صحيح، تأكدي منه وحاولي مرة ثانية' : 'تعذّر الربط، تأكدي من الإنترنت وحاولي مرة ثانية';
        e.target.disabled = false; e.target.textContent = 'ربط ✅';
      }
    };
  } else {
    box.innerHTML = close + `<div class="big" style="font-size:50px">🔗</div><h2>ربط جوال الأم والأجهزة</h2>
      <div class="stepsL">✅ الطفل يضغط «خلصت» على جهازه<br>👀 ويظهر عندك فوراً على جوالك أو اللابتوب أو الشاشة<br>✋ وتقدرين تؤكدين الواجبات قبل احتساب النقاط</div>
      <p class="errT" id="lkErr"></p>
      <button class="btn" id="lkCreate" style="width:100%;margin-bottom:8px">👩 إنشاء رمز للعائلة من هذا الجهاز</button>
      <button class="btn ghost" id="lkHave" style="width:100%">🔑 عندي رمز عائلة</button>`;
    document.getElementById('lkCreate').onclick = async (e)=>{
      if(!requirePlus('ربط جوال الأم والأجهزة من مزايا بلس 🔗')){ document.getElementById('linkBox').classList.remove('show'); return; }
      e.target.disabled = true; e.target.textContent = 'جاري الإنشاء…';
      try{ if(device.role !== 'parent') device.role = 'kid'; await Cloud.createFamily(); openLink(); }
      catch(x){ document.getElementById('lkErr').textContent = 'تعذّر الإنشاء، تأكدي من الإنترنت وحاولي مرة ثانية'; e.target.disabled = false; e.target.textContent = '👩 إنشاء رمز للعائلة من هذا الجهاز'; }
    };
    document.getElementById('lkHave').onclick = ()=>openLink('join');
  }
  document.getElementById('lkX').onclick = ()=>document.getElementById('linkBox').classList.remove('show');
  document.getElementById('linkBox').classList.add('show');
}
document.getElementById('linkBtn').onclick = ()=>openLink();
document.getElementById('joinFromSetup').onclick = ()=>{ joinRole = 'parent'; openLink('join'); };

// after a child's device joins: choose which child uses it
function pickKidWhenReady(tries){
  tries = tries || 0;
  if(!family.kids.length){ if(tries < 40) return setTimeout(()=>pickKidWhenReady(tries+1), 300); openSetup(true); return; }
  if(family.kids.length === 1){ device.kidId = family.kids[0].id; saveDevice(); state = family.kids[0]; family.cur = 0; render(); return; }
  const box = document.getElementById('linkInner');
  box.innerHTML = `<div class="big" style="font-size:50px">🧒</div><h2>من يستخدم هذا الجهاز؟</h2><div class="avGrid" id="pkGrid" style="grid-template-columns:repeat(3,1fr)"></div>`;
  const g = document.getElementById('pkGrid');
  family.kids.forEach((k,i)=>{ const b = document.createElement('button'); b.style.cssText = 'aspect-ratio:auto;border-radius:18px;padding:8px;background:#FCFAFE;border:3px solid #EEE6F5;font:inherit;font-weight:800';
    b.innerHTML = `<div style="width:64px;height:64px;margin:0 auto 4px;border-radius:50%;background:center/cover no-repeat url(&quot;${avatarOf(k,i)}&quot;)"></div>${esc(nameOf(k))}`;
    b.onclick = ()=>{ device.kidId = k.id; saveDevice(); state = k; family.cur = i; document.getElementById('linkBox').classList.remove('show'); render(); };
    g.appendChild(b); });
  document.getElementById('linkBox').classList.add('show');
}

// ---------- after any remote change ----------
function refreshAll(){
  if(device.kidId && (!state || state.id !== device.kidId)){ const k = family.kids.find(x=>x.id === device.kidId); if(k){ state = k; family.cur = family.kids.indexOf(k); } }
  if(state && !family.kids.includes(state)) state = family.kids.find(k=>k.id === state.id) || null;
  if(!state && family.kids.length && device.role !== 'parent'){ state = family.kids[0]; family.cur = 0; }
  if(state){ family.cur = Math.max(0, family.kids.indexOf(state)); const su = document.getElementById('setup'); if(su.classList.contains('show') && device.fid && !document.getElementById('kidName').value) su.classList.remove('show'); }
  render();
}

// ---------- start ----------
if(device.role === 'parent'){ document.getElementById('setup').classList.remove('show'); openDash(); }
if(device.fid) Cloud.start();
// the web page (laptop / big screen) opens straight to linking as the parent's screen
if(!window.Capacitor && !window.YAWMI_DEMO && !device.fid && !family.kids.length){ document.getElementById('setup').classList.remove('show'); joinRole = 'parent'; openLink('join'); }
