/* This week: four glass stat tiles over the figure.
   Sessions and Volume open a weekly bar chart over the tile (hover, focus or tap); bars are buttons that select a week.
   Weekly streak hosts the minion slot (LD.minion owns that tile's click). Avg session has a Wk / Mo / Yr toggle.
   Numbers count up the first time they scroll into view; a live re-render shows them settled. */
(function(){
var LD=window.LD=window.LD||{};LD.cards=LD.cards||{};
var esc=LD.esc||(LD.esc=function(s){return String(s==null?'':s).replace(/[&<>"']/g,function(c){return{'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]})});
var hasWin=typeof window!=='undefined'&&window.matchMedia;
function reduced(){return hasWin?window.matchMedia('(prefers-reduced-motion: reduce)').matches:true}
function int(n){return Math.round(n).toLocaleString('en-US')}
function mk(tag,cls,text){var e=document.createElement(tag);if(cls)e.className=cls;if(text!=null)e.textContent=text;return e}
var wkDate=new Intl.DateTimeFormat('en-GB',{day:'numeric',month:'short'});
function kfmt(v){return v>=10000?Math.round(v/1000)+'k':v>=1000?(Math.round(v/100)/10)+'k':String(Math.round(v))}
var PERIODS=[{k:'week',short:'Wk',name:'This week',field:'avgSessionMinWeek'},{k:'month',short:'Mo',name:'This month',field:'avgSessionMinMonth'},{k:'year',short:'Yr',name:'This year',field:'avgSessionMinYear'}];
var CHARTS={
  sessions:{title:'Sessions per week',val:function(w){return w.sessions||0},fmt:function(v){return String(Math.round(v*10)/10)},unit:function(v){return v===1?'session':'sessions'}},
  volume:{title:'Volume per week (kg)',val:function(w){return w.volume||0},fmt:kfmt,unit:function(){return 'kg'}}
};

// Survives re-renders (live refresh redraws this card often): what has counted up, the avg period, which chart is open.
var ui={counted:{},avg:0,open:null,cleanup:[],charts:[]};

function countUp(el,to,fmt){
  var t0=performance.now(),d=1100;
  (function f(t){if(!el.isConnected)return;var p=Math.min(1,(t-t0)/d),e=1-Math.pow(1-p,3);el.textContent=fmt(to*e);if(p<1)requestAnimationFrame(f)})(t0);
}
// A big number: shows its final value unless it has never been seen, in which case it waits at 0 to count up.
function big(key,value,fmt,len){
  var n=mk('span','num hl-big');n.style.setProperty('--len',String(Math.max(3,len||String(fmt(value)).length)));
  if(value==null){n.textContent='–';return n}
  if(ui.counted[key]||reduced()||typeof IntersectionObserver==='undefined'){ui.counted[key]=true;n.textContent=fmt(value);return n}
  n.textContent=fmt(0);n.dataset.count=key;n._to=value;n._fmt=fmt;return n;
}

function cue(){
  var NS='http://www.w3.org/2000/svg',s=document.createElementNS(NS,'svg');s.setAttribute('class','hl-cue');s.setAttribute('viewBox','0 0 16 16');s.setAttribute('aria-hidden','true');
  [[1,8,7],[6.5,4,11],[12,1,14]].forEach(function(r){var e=document.createElementNS(NS,'rect');e.setAttribute('x',r[0]);e.setAttribute('y',r[1]);e.setAttribute('width',3);e.setAttribute('height',r[2]);e.setAttribute('rx',1);s.appendChild(e)});
  return s;
}

function tile(cls,label){var c=mk('div','glass hl-cell '+cls);c.appendChild(mk('p','hl-lab',label));return c}
function val(numEl,unit){var v=mk('div','hl-val');v.appendChild(numEl);if(unit)v.appendChild(mk('span','hl-unit',unit));return v}

// ---------- weekly chart covering a tile ----------
function chart(c,kind,weeks,ariaNow){
  var d=CHARTS[kind],W=weeks.map(function(w,i){var v=d.val(w);return{v:v,lab:i===weeks.length-1?'Now':wkDate.format(new Date(w.start)),start:w.start}});
  var last=W.length-1,max=Math.max.apply(null,W.map(function(w){return w.v}))||1;
  var avg=W.reduce(function(s,w){return s+w.v},0)/(W.length||1);
  c.classList.add('hl-chart');c.dataset.chart=kind;c.tabIndex=0;c.setAttribute('role','group');
  c.setAttribute('aria-label',ariaNow+'. Weekly chart: '+d.title.toLowerCase()+', last '+W.length+' weeks');
  c.insertBefore(cue(),c.firstChild);
  var pop=mk('div','hl-pop');
  var t=mk('p','hl-pop-t');t.appendChild(mk('span',null,d.title));t.appendChild(mk('span','hl-avgk','avg '+d.fmt(Math.round(avg*10)/10)));pop.appendChild(t);
  var host=mk('div','hl-plot');
  var cols=W.map(function(w,i){
    var b=mk('button','hl-col');b.type='button';
    b.setAttribute('aria-label',(i===last?'This week':'Week of '+w.lab)+': '+int(w.v)+' '+d.unit(w.v));
    b.appendChild(mk('span','hl-bv',d.fmt(w.v)));
    var bar=mk('i','hl-bar');bar.dataset.v=String(w.v);b.appendChild(bar);
    // Day over month ("26" / "Oct") so eight labels fit side by side at 13px.
    var bl=mk('span','hl-bl');w.lab.split(' ').forEach(function(part){bl.appendChild(mk('span',null,part))});b.appendChild(bl);
    host.appendChild(b);return b;
  });
  var line=mk('i','hl-avg');host.appendChild(line);pop.appendChild(host);
  var cap=mk('p','hl-cap');cap.setAttribute('aria-hidden','true');pop.appendChild(cap);
  c.appendChild(pop);

  var open=false,selI=last;
  function select(i){selI=i;cols.forEach(function(b,j){b.classList.toggle('sel',j===i);b.setAttribute('aria-pressed',String(j===i))});cap.textContent=W[i].lab+' · '+d.fmt(W[i].v)}
  function shown(e){return e&&getComputedStyle(e).display!=='none'}
  function layout(stagger){
    var c0=cols[0];if(!c0)return;
    var bv=c0.querySelector('.hl-bv'),bl=c0.querySelector('.hl-bl'),gap=parseFloat(getComputedStyle(c0).rowGap)||0;
    var labH=shown(bl)?bl.offsetHeight+gap:0;
    var BAR=Math.max(0,host.clientHeight-bv.offsetHeight-gap-labH);
    line.style.bottom=(labH+avg/max*BAR).toFixed(1)+'px';
    var rm=reduced();
    cols.forEach(function(b,i){var bar=b.querySelector('.hl-bar');bar.style.transitionDelay=(stagger&&!rm)?(60+i*30)+'ms':'0ms';bar.style.height=(bar.dataset.v/max*BAR).toFixed(1)+'px'});
  }
  function grow(stagger){
    if(open)return;
    ui.charts.forEach(function(o){if(o!==api)o.close()});
    open=true;ui.open=kind;c.classList.add('open');layout(stagger!==false);
  }
  function shrink(force){
    if(!force&&(c.matches(':hover')||c.contains(document.activeElement)))return;
    if(!open)return;open=false;if(ui.open===kind)ui.open=null;c.classList.remove('open');select(last);
    cols.forEach(function(b){var bar=b.querySelector('.hl-bar');bar.style.transitionDelay='0ms';bar.style.height='0'});
  }
  cols.forEach(function(b,i){b.addEventListener('click',function(e){e.stopPropagation();grow();select(i)})});
  c.addEventListener('mouseenter',function(){if(!c._muted)grow()});
  c.addEventListener('focusin',function(){if(!c._quiet)grow()});
  c.addEventListener('mouseleave',function(){
    c._muted=false;
    // A bar clicked with the mouse keeps focus; drop it (keyboard focus stays) so the chart closes with the pointer.
    var a=document.activeElement;if(a&&a!==c&&c.contains(a)&&!a.matches(':focus-visible'))a.blur();
    setTimeout(function(){shrink(false)});
  });
  c.addEventListener('focusout',function(){setTimeout(function(){shrink(false)})});
  c.addEventListener('keydown',function(e){
    if(e.target===c&&(e.key==='Enter'||e.key===' ')&&!open){e.preventDefault();grow();return}
    if(e.key!=='Escape'||!open)return;
    // Close and leave focus on the tile itself (Enter or Space opens it again).
    e.stopPropagation();c._muted=c.matches(':hover');
    c._quiet=true;c.focus({preventScroll:true});c._quiet=false;shrink(true);
  });
  select(last);
  var api={kind:kind,el:c,reopen:function(){grow(false)},relayout:function(){if(open)layout(false)},
    close:function(){if(!open)return;var a=document.activeElement;if(a&&c.contains(a)&&a.blur)a.blur();shrink(true)}};
  ui.charts.push(api);
  return api;
}

// ---------- avg session toggle ----------
function avgTile(h){
  var c=tile('hl-avg-t','Avg session');
  var lab=c.querySelector('.hl-lab'),row=mk('div','hl-lrow');c.replaceChild(row,lab);row.appendChild(lab);
  var seg=mk('div','hl-seg');seg.setAttribute('role','radiogroup');seg.setAttribute('aria-label','Average over');
  var pill=mk('i','hl-seg-pill');pill.setAttribute('aria-hidden','true');
  var values=PERIODS.map(function(p){return h[p.field]==null?null:h[p.field]});
  var btns=PERIODS.map(function(p,i){
    var b=mk('button',null,p.short);b.type='button';b.setAttribute('role','radio');b.setAttribute('aria-label',p.name);b.dataset.k=p.k;seg.appendChild(b);return b;
  });
  seg.appendChild(pill);row.appendChild(seg);
  var numEl=big('avg',values[ui.avg],int,3);
  var cur=values[ui.avg];
  c.appendChild(val(numEl,'min'));
  function paint(i){btns.forEach(function(b,j){b.setAttribute('aria-checked',String(j===i));b.tabIndex=j===i?0:-1});pill.style.transform='translateX('+(i*100)+'%)'}
  function tween(to){
    if(to==null){numEl.textContent='–';cur=null;return}
    delete numEl.dataset.count;ui.counted.avg=true;
    var from=cur==null?0:cur;cur=to;
    if(reduced()){numEl.textContent=int(to);return}
    var t0=performance.now(),dur=500;
    (function f(t){if(!numEl.isConnected)return;var p=Math.min(1,(t-t0)/dur),e=1-Math.pow(1-p,3);numEl.textContent=int(from+(to-from)*e);if(p<1&&cur===to)requestAnimationFrame(f)})(t0);
  }
  function pick(i){if(i===ui.avg)return;ui.avg=i;paint(i);tween(values[i])}
  btns.forEach(function(b,i){b.addEventListener('click',function(){pick(i)})});
  seg.addEventListener('keydown',function(e){
    var n=null,i=ui.avg;
    if(e.key==='ArrowRight'||e.key==='ArrowDown')n=(i+1)%3;else if(e.key==='ArrowLeft'||e.key==='ArrowUp')n=(i+2)%3;else if(e.key==='Home')n=0;else if(e.key==='End')n=2;
    if(n!==null){e.preventDefault();pick(n);btns[n].focus()}
  });
  paint(ui.avg);
  return c;
}

// ---------- freshness ----------
function fresh(ctx){
  var s=ctx&&ctx.stale||{},fmt=(ctx&&ctx.fmt)||{},t=s.storedAt?new Date(s.storedAt):null,txt,cls='';
  if(s.state==='offline'){txt=s.message||'Offline - showing saved data';cls='offline'}
  else if(s.state==='refreshing'){txt='Refreshing...'}
  else if(s.state==='live'){txt='Live'+(t?' · updated '+(fmt.rel?fmt.rel(t):t.toLocaleTimeString()):'');cls='live'}
  else{txt=t?'Snapshot from '+(fmt.date?fmt.date(t):t.toDateString()):'Snapshot'}
  var f=mk('p','hl-fresh '+cls);f.appendChild(mk('span','hl-dot'));f.appendChild(mk('span',null,txt));return f;
}

// Where focus was inside the card, so a redraw can put it back on the same control.
function focusKey(el){
  var a=document.activeElement;if(!a||!el.contains(a))return null;
  var t=a.closest('.hl-cell');if(!t)return null;
  var k=t.dataset.tile;
  if(a===t)return {tile:k};
  var list=Array.prototype.slice.call(t.querySelectorAll('button'));
  return {tile:k,btn:list.indexOf(a)};
}
function restoreFocus(el,f){
  if(!f)return;var t=el.querySelector('.hl-cell[data-tile="'+f.tile+'"]');if(!t)return;
  var target=f.btn!=null&&f.btn>=0?t.querySelectorAll('button')[f.btn]:t;
  if(target&&target.focus)target.focus({preventScroll:true});
}

function render(el,model,ctx){
  ui.cleanup.forEach(function(fn){fn()});ui.cleanup=[];ui.charts=[];
  var focus=focusKey(el),wasOpen=ui.open;
  var h=(model&&model.headline)||{};
  var weeks=(h.weeks&&h.weeks.length)?h.weeks:[{start:new Date(),sessions:h.sessionsThisWeek||0,volume:h.volumeThisWeek||0}];
  var sec=mk('section','card hl');sec.setAttribute('aria-labelledby','hl-h');
  sec.appendChild(Object.assign(mk('h2',null,'This week'),{id:'hl-h'}));
  var g=mk('div','hl-grid'),charts=[];

  // Sessions this week
  var st=h.sessionsThisWeek||0,s=tile('hl-sess','Sessions this week');s.dataset.tile='sessions';
  s.appendChild(val(big('sessions',st,int)));s.appendChild(mk('div','hl-note',(h.sessionsThisMonth||0)+' this month'));
  charts.push(chart(s,'sessions',weeks,'Sessions this week: '+st));
  g.appendChild(s);

  // Weekly streak (goal-hit streak from the minion when it is there)
  var ms=LD.minion&&LD.minion.streak,sv=typeof ms==='function'?ms.call(LD.minion,model):ms;
  var streak=typeof sv==='number'&&isFinite(sv)?sv:(h.streakWeeks||0);
  var k=tile('hl-streak','Weekly streak');k.dataset.tile='streak';
  k.appendChild(val(big('streak',streak,int)));
  var slot=mk('div','hl-minion');slot.setAttribute('data-minion-slot','');k.appendChild(slot);
  g.appendChild(k);

  // Volume this week
  var vt=h.volumeThisWeek||0,vl=h.volumeLastWeekToDate||0,note,cls='';
  if(vl>0){var p=Math.round((vt-vl)/vl*100);note=(p>0?'+':p<0?'−':'')+Math.abs(p)+'% vs last week so far';cls=p>0?'up':'down'}
  else note=vt>0?'nothing logged by now last week':'no comparison yet';
  var v=tile('hl-vol','Volume this week');v.dataset.tile='volume';
  v.appendChild(val(big('volume',vt,int,int(vt).length),'kg'));v.appendChild(mk('div','hl-note'+(cls?' '+cls:''),note));
  charts.push(chart(v,'volume',weeks,'Volume this week: '+int(vt)+' kg'));
  g.appendChild(v);

  // Avg session
  var a=avgTile(h);a.dataset.tile='avg';g.appendChild(a);

  sec.appendChild(g);sec.appendChild(fresh(ctx));
  el.replaceChildren(sec);

  if(LD.minion&&typeof LD.minion.mountTile==='function'){
    try{LD.minion.mountTile(slot,model)}catch(e){console.error('minion tile',e)}
  }

  charts.forEach(function(ch){if(ch.kind===wasOpen&&(ch.el.matches(':hover')||(focus&&focus.tile===ch.kind)))ch.reopen()});
  restoreFocus(el,focus);

  // Count-ups: one observer per render, disconnected on the next one.
  var pending=el.querySelectorAll('[data-count]');
  if(pending.length&&typeof IntersectionObserver!=='undefined'){
    var io=new IntersectionObserver(function(es){es.forEach(function(en){
      if(!en.isIntersecting)return;io.unobserve(en.target);var n=en.target;
      if(!n.dataset.count)return;ui.counted[n.dataset.count]=true;delete n.dataset.count;countUp(n,n._to,n._fmt);
    })},{threshold:.6});
    pending.forEach(function(n){io.observe(n)});
    ui.cleanup.push(function(){io.disconnect()});
  }
  // Chart bars are sized in px from the tile; resize while open re-lays them out.
  if(typeof window!=='undefined'){
    var onResize=function(){charts.forEach(function(ch){ch.relayout()})};
    window.addEventListener('resize',onResize);ui.cleanup.push(function(){window.removeEventListener('resize',onResize)});
  }
}
LD.cards.headline={render:render};
if(typeof module!=='undefined')module.exports=LD.cards.headline;
})();
