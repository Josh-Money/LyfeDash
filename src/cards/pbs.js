(function(){
  var LD=window.LD=window.LD||{};LD.cards=LD.cards||{};
  var esc=LD.esc=LD.esc||function(s){return String(s==null?'':s).replace(/[&<>"']/g,function(c){return{'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];});};
  var observers=[],mqs=[],uid=0;
  // all data values go through textContent
  function h(tag,cls,text){var e=document.createElement(tag);if(cls)e.className=cls;if(text!=null)e.textContent=text;return e;}
  function split(title){var m=/^(.*?)\s*\(([^)]*)\)\s*$/.exec(title||'');return m&&!/^(Assisted|Weighted)$/i.test(m[2])?{name:m[1],tag:m[2]}:{name:title||'',tag:''};}
  function num(n){return Math.abs(n%1)<1e-9?String(Math.round(n)):String(Math.round(n*10)/10);}
  function ms(d){return new Date(d).getTime();}

  function spark(box,ex){
    var pts=ex.series||[];
    function draw(){
      var w=Math.round(box.clientWidth),H=Math.round(box.clientHeight);
      box.textContent='';
      if(w<20||H<10||pts.length<2)return;
      var ns='http://www.w3.org/2000/svg',pad=5;
      var vals=pts.map(function(p){return p.value;}),mn=Math.min.apply(null,vals),mx=Math.max.apply(null,vals);
      if(mx===mn){mx+=1;mn-=1;}
      var ts=pts.map(function(p){return ms(p.date);}),a=ts[0],b=ts[ts.length-1];
      var X=function(i){return pad+(b===a?i/(pts.length-1):(ts[i]-a)/(b-a))*(w-2*pad);};
      var Y=function(v){return H-pad-(v-mn)/(mx-mn)*(H-2*pad);};
      var svg=document.createElementNS(ns,'svg');
      svg.setAttribute('width',w);svg.setAttribute('height',H);svg.setAttribute('viewBox','0 0 '+w+' '+H);
      svg.setAttribute('role','img');svg.setAttribute('aria-label','Trend over '+pts.length+' sessions');
      var line=document.createElementNS(ns,'path');
      line.setAttribute('d',pts.map(function(p,i){return(i?'L':'M')+X(i).toFixed(1)+' '+Y(p.value).toFixed(1);}).join(''));
      line.setAttribute('class','spark-line');
      svg.appendChild(line);
      var pbI=-1;pts.forEach(function(p,i){if(p.value===ex.best.value)pbI=i;});
      function dot(i,r,fill){var c=document.createElementNS(ns,'circle');c.setAttribute('cx',X(i).toFixed(1));c.setAttribute('cy',Y(pts[i].value).toFixed(1));c.setAttribute('r',r);c.setAttribute('class',fill);svg.appendChild(c);}
      var last=pts.length-1;
      if(pbI>=0&&pbI!==last)dot(pbI,3.5,'spark-pb');
      dot(last,3.5,pbI===last?'spark-pb':'spark-last');
      box.appendChild(svg);
    }
    var ro=new ResizeObserver(draw);ro.observe(box);observers.push(ro);
    draw();
  }

  // Dumbbell stats are already per hand, so they read "40 kg/hand"; everything else is plain kg.
  function wt(v,ex,ctx){return ex.perHand?ctx.fmt.perHand(v):ctx.fmt.kg(v);}
  var WEEKS=12,MAX=6,MIN_SESSIONS=3;
  // Pure selector: up to 6 exercises with >=3 sessions in the 12 weeks before model.now, ranked by window
  // sessions (ties to most recent). Under 3 qualifiers, the most recent exercises instead.
  function pick(model){
    var exs=(model&&model.exercises)||[],end=ms((model&&model.now)||Date.now()),from=end-WEEKS*7*86400000,cnt={};
    ((model&&model.workouts)||[]).forEach(function(w){var t=ms(w.start);if(!(t>=from&&t<=end))return;var once={};
      (w.exercises||[]).forEach(function(e){if(!once[e.templateId]){once[e.templateId]=1;cnt[e.templateId]=(cnt[e.templateId]||0)+1;}});});
    var recent=function(a,b){return ms(b.lastDate||b.best.date)-ms(a.lastDate||a.best.date);};
    var q=exs.filter(function(e){return(cnt[e.templateId]||0)>=MIN_SESSIONS;});
    if(q.length>=3)return q.sort(function(a,b){return(cnt[b.templateId]-cnt[a.templateId])||recent(a,b);}).slice(0,MAX);
    return exs.filter(function(e){return(e.sessions||0)>=1;}).sort(recent).slice(0,MAX);
  }
  var popped=false; // the PB star pops in once per page, not on every live redraw

  // Lime five-point star with "PB" inside. Colours come from pbs.css.
  function star(pop){
    var ns='http://www.w3.org/2000/svg';
    var s=h('span','pbs-star'+(pop?' pop':''));s.setAttribute('role','img');s.setAttribute('aria-label','Personal best');
    var svg=document.createElementNS(ns,'svg');svg.setAttribute('viewBox','0 0 40 40');svg.setAttribute('aria-hidden','true');
    var p=document.createElementNS(ns,'polygon');
    p.setAttribute('points','20.0,1.0 26.2,11.5 38.1,14.1 30.0,23.2 31.2,35.4 20.0,30.5 8.8,35.4 10.0,23.2 1.9,14.1 13.8,11.5');
    svg.appendChild(p);s.appendChild(svg);
    var t=h('span',null,'PB');t.setAttribute('aria-hidden','true');s.appendChild(t);
    return s;
  }

  function item(ex,isPb,ctx,pop){
    var s=split(ex.title);
    var li=h('article','pbs-item'+(isPb?' is-pb':''));li.setAttribute('role','listitem');
    var top=h('div','pbs-top'),tw=h('div');
    tw.appendChild(h('h3','pbs-title',s.name));
    if(s.tag)tw.appendChild(h('span','pbs-tag',s.tag));
    top.appendChild(tw);
    li.appendChild(top);
    if(isPb)li.appendChild(star(pop));
    var best=h('div','pbs-best'),big,unit;
    if(ex.best.unit==='reps'){big=num(ex.best.value);unit='reps';}
    else{var f=wt(ex.best.value,ex,ctx),i=f.indexOf(' ');big=i<0?f:f.slice(0,i);unit=i<0?'':f.slice(i+1);}
    best.appendChild(h('span','num',big));best.appendChild(h('span','unit',unit));
    li.appendChild(best);
    li.appendChild(h('div','pbs-date',ctx.fmt.date(ex.best.date)));
    var sp=h('div','pbs-spark');li.appendChild(sp);
    var dl=h('dl','pbs-meta'),n=0;
    function row(k,v){var w=h('div');w.appendChild(h('dt',null,k));w.appendChild(h('dd',null,v));dl.appendChild(w);n++;}
    if(ex.kind!=='bodyweight'&&ex.e1rm)row('e1RM',wt(ex.e1rm.value,ex,ctx));
    if(ex.kind!=='bodyweight'&&ex.bestSetVolume){var b=ex.bestSetVolume;row('Best set',num(b.weight)+(ex.perHand?' kg/hand':' kg')+' × '+b.reps+' = '+num(b.value));}
    if(n)li.appendChild(dl);
    spark(sp,ex);
    return li;
  }

  function render(el,model,ctx){
    observers.forEach(function(o){o.disconnect();});observers=[];
    mqs.forEach(function(q){q.mq.removeEventListener('change',q.fn);});mqs=[];
    el.textContent='';
    var exs=(model&&model.exercises)||[],id='pbs-h-'+(++uid);
    var sec=h('section','card pbs-card');sec.setAttribute('aria-labelledby',id);
    // PB badge: PB set in the most recent session containing that exercise
    var pbIds={},seen={};
    (model.workouts||[]).forEach(function(w){(w.exercises||[]).forEach(function(e){if(!seen[e.templateId]){seen[e.templateId]=1;if(e.pb)pbIds[e.templateId]=1;}});});
    var now=new Date(model.now||Date.now());
    var pbMonth=exs.filter(function(e){var d=new Date(e.best.date);return d.getFullYear()===now.getFullYear()&&d.getMonth()===now.getMonth();});
    var latest=exs.slice().sort(function(a,b){return ms(b.best.date)-ms(a.best.date);})[0];
    var title;
    if(!exs.length)title='No PBs yet';
    else if(pbMonth.length>=2)title=pbMonth.length+' PBs this month';
    else{var hv=latest.best.unit==='reps'?num(latest.best.value)+' reps':wt(latest.best.value,latest,ctx);title='Latest PB: '+split(latest.title).name+', '+hv;}
    var head=h('div','pbs-head');
    var h2=h('h2',null,title);h2.id=id;head.appendChild(h2);
    sec.appendChild(head);
    if(!exs.length){sec.appendChild(h('div','empty','Log a few sessions and your best lifts land here.'));el.appendChild(sec);return;}
    var picks=pick(model);
    var row=h('div','pbs-row');row.setAttribute('role','list');
    var pop=!popped;popped=true;
    picks.forEach(function(e){row.appendChild(item(e,!!pbIds[e.templateId],ctx,pop));});
    sec.appendChild(row);
    el.appendChild(sec);
  }
  LD.cards.pbs={render:render,pick:pick};
  if(typeof module!=='undefined')module.exports=LD.cards.pbs;
})();
