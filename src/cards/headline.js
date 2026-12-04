(function(){
var LD=window.LD=window.LD||{};LD.cards=LD.cards||{};
var esc=LD.esc||(LD.esc=function(s){return String(s==null?'':s).replace(/[&<>"']/g,function(c){return{'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]})});
function int(n){return Math.round(n).toLocaleString('en-US')}
function mk(tag,cls,text){var e=document.createElement(tag);if(cls)e.className=cls;if(text!=null)e.textContent=text;return e}
function cell(label,val,unit,note,noteCls){
  var c=mk('div','hl-cell');
  c.appendChild(mk('div','hl-lab',label));
  var v=mk('div','hl-val');v.appendChild(mk('span','num',val));if(unit)v.appendChild(mk('span','hl-unit',unit));
  c.appendChild(v);
  c.appendChild(mk('div','hl-note'+(noteCls?' '+noteCls:''),note||''));
  return c;
}
function fresh(ctx){
  var s=ctx&&ctx.stale||{},fmt=(ctx&&ctx.fmt)||{},t=s.storedAt?new Date(s.storedAt):null,txt,cls='';
  if(s.state==='offline'){txt=s.message||'Offline - showing saved data';cls='offline'}
  else if(s.state==='refreshing'){txt='Refreshing...'}
  else if(s.state==='live'){txt='Live'+(t?' · updated '+(fmt.rel?fmt.rel(t):t.toLocaleTimeString()):'');cls='live'}
  else{txt=t?'Snapshot from '+(fmt.date?fmt.date(t):t.toDateString()):'Snapshot'}
  var f=mk('p','hl-fresh '+cls);f.appendChild(mk('span','hl-dot'));f.appendChild(mk('span',null,txt));return f;
}
function render(el,model,ctx){
  var h=(model&&model.headline)||{};
  var sec=mk('section','card hl');sec.setAttribute('aria-labelledby','hl-h');
  sec.appendChild(Object.assign(mk('h2',null,'This week'),{id:'hl-h'}));
  var g=mk('div','hl-grid');
  g.appendChild(cell('Sessions this week',String(h.sessionsThisWeek||0),'',(h.sessionsThisMonth||0)+' this month'));
  var w=h.streakWeeks||0;
  g.appendChild(cell('Weekly streak',String(w),w===1?'week':'weeks',w?'at least 1 session each week':'start one this week'));
  var vt=h.volumeThisWeek||0,vl=h.volumeLastWeekToDate||0,note,cls='';
  if(vl>0){var p=Math.round((vt-vl)/vl*100);note=(p>0?'+':p<0?'−':'')+Math.abs(p)+'% vs last week so far';cls=p>0?'up':'down'}
  else note=vt>0?'nothing logged by now last week':'no comparison yet';
  g.appendChild(cell('Volume this week',int(vt),'kg',note,cls));
  g.appendChild(cell('Avg session',h.avgSessionMin?String(h.avgSessionMin):'–','min','last 10 sessions'));
  sec.appendChild(g);sec.appendChild(fresh(ctx));
  el.replaceChildren(sec);
}
LD.cards.headline={render:render};
if(typeof module!=='undefined')module.exports=LD.cards.headline;
})();
