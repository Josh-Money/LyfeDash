(function(){
  var LD=window.LD=window.LD||{};LD.cards=LD.cards||{};
  var uid=0,ui={}; // transient choices keyed by prompt id, so polling re-renders keep them
  var DAY=86400000;
  function h(tag,cls,text){var e=document.createElement(tag);if(cls)e.className=cls;if(text!=null)e.textContent=text;return e;}

  // Pure helpers (exported for tests).
  function isDumbbell(t){return !!t&&(t.equipment==='dumbbell'||/\(Dumbbell\)/.test(t.title||''));}
  // Enabled routine performed least recently among those done in the last 28 days; else the enabled one updated most recently.
  function nextRoutine(routines,now){
    var en=(routines||[]).filter(function(r){return r.enabled;}),t=function(r){return new Date(r.lastPerformed).getTime();};
    var recent=en.filter(function(r){return r.lastPerformed&&t(r)>=now-28*DAY;});
    if(recent.length)return recent.sort(function(a,b){return t(a)-t(b);})[0];
    return en.sort(function(a,b){return new Date((b.data||{}).updated_at||0)-new Date((a.data||{}).updated_at||0);})[0]||null;
  }
  // Deload is pre-selected; with no deload targets (zero weight jump) hold is.
  function defaultChoice(p){return p&&p.deload&&p.deload.length?'deload':'hold';}
  function validRange(s,e){s=Number(s);e=Number(e);return Number.isInteger(s)&&Number.isInteger(e)&&s>=1&&e<=50&&s<=e;}
  function weightText(kg,tpl,fmt){return isDumbbell(tpl)?fmt.perHand(kg/2):fmt.kg(kg);}
  function rangeText(s){return s.rep_range&&s.rep_range.start!=null?s.rep_range.start+'–'+s.rep_range.end:'';}
  // Target "weight × reps"; the range is shown after it, faint (rangeText).
  function setText(s,tpl,fmt){
    var w=s.weight_kg?weightText(s.weight_kg,tpl,fmt)+' × ':'';
    return w+(s.reps==null?'?':s.reps)+(w||rangeText(s)?'':' reps');
  }

  function rangeInputs(box,st,label,onChange){
    var row=h('div','nx-range');
    [['start','Start'],['end','End']].forEach(function(k,i){
      if(i)row.appendChild(h('span','faint','–'));
      var inp=h('input');inp.type='number';inp.min=1;inp.max=50;inp.step=1;inp.inputMode='numeric';inp.value=st[k[0]];
      inp.setAttribute('aria-label',label+' range '+k[1].toLowerCase());
      inp.addEventListener('input',function(){st[k[0]]=inp.value;if(onChange)onChange();});
      row.appendChild(inp);
    });
    box.appendChild(row);
  }
  function btn(text,cls,fn,busy){var b=h('button',cls,text);b.type='button';b.disabled=!!busy;b.addEventListener('click',fn);return b;}
  function errLine(box,s){if(s.err){var p=h('p','nx-err',s.err);p.setAttribute('role','alert');box.appendChild(p);}}

  function run(s,rerender,ctx,promise,id){
    s.busy=true;s.err='';rerender();
    ctx.act(promise,{quiet:true}).then(function(r){
      if(r&&r.ok){delete ui[id];return;} // main re-renders with the new State
      s.busy=false;s.err=(r&&r.error&&r.error.message)||'Something went wrong';rerender();
    });
  }

  function stallCard(p,ctx,rerender){
    var pl=p.payload||{},tpl=ctx.state.templates[p.template_id],s=ui[p.id]=ui[p.id]||{};
    var canDeload=!!(pl.deload&&pl.deload.length);
    if(!s.choice)s.choice=defaultChoice(pl);
    if(!s.start&&pl.range)s.start=String(pl.range.start),s.end=String(pl.range.end); // range is null when none was known
    var c=h('div','nx-prompt');
    c.appendChild(h('h3',null,pl.title+' has stalled for '+pl.count+' sessions'));
    c.appendChild(h('p','muted','No extra rep or weight in that time. Pick what happens next. Nothing is written until you confirm.'));
    var opts=[['deload','Deload',canDeload?'Drop to '+pl.deload.map(function(t){return weightText(t.weight_kg,tpl,ctx.fmt)+' × '+t.reps;}).join(', '):null],
      ['hold','Hold','Keep the targets as they are'],['range','Change range','Try a new rep range']];
    var name='nx-'+p.id;
    opts.forEach(function(o){
      if(o[2]==null)return; // deload not offered
      var l=h('label','nx-opt'),r=h('input');r.type='radio';r.name=name;r.value=o[0];r.checked=s.choice===o[0];r.disabled=!!s.busy;
      r.addEventListener('change',function(){s.choice=o[0];rerender();});
      var t=h('span');t.appendChild(h('b',null,o[1]));t.appendChild(h('span','faint',' '+o[2]));
      l.appendChild(r);l.appendChild(t);c.appendChild(l);
    });
    if(s.choice==='range')rangeInputs(c,s,pl.title);
    errLine(c,s);
    c.appendChild(btn('Confirm','primary',function(){
      var body={choice:s.choice};
      if(s.choice==='range'){if(!validRange(s.start,s.end)){s.err='Use whole numbers from 1 to 50, start no more than end';rerender();return;}body.range={start:+s.start,end:+s.end};}
      run(s,rerender,ctx,ctx.data.answerPrompt(p.id,body),p.id);
    },s.busy));
    return c;
  }

  function newCard(p,ctx,rerender){
    var pl=p.payload||{},s=ui[p.id]=ui[p.id]||{},rt=ctx.state.routines.filter(function(r){return r.id===p.routine_id;})[0];
    if(!s.start)s.start=String(pl.suggestion.start),s.end=String(pl.suggestion.end);
    var c=h('div','nx-prompt');
    c.appendChild(h('h3',null,'New in '+(rt?rt.title:'your routine')+': '+pl.title+'. Rep range?'));
    rangeInputs(c,s,pl.title);
    errLine(c,s);
    c.appendChild(btn('Save','primary',function(){
      if(!validRange(s.start,s.end)){s.err='Use whole numbers from 1 to 50, start no more than end';rerender();return;}
      run(s,rerender,ctx,ctx.data.answerPrompt(p.id,{choice:'range',range:{start:+s.start,end:+s.end}}),p.id);
    },s.busy));
    return c;
  }

  function setupCard(p,ctx,rerender){
    var pl=p.payload||{},rows=pl.rows||[],s=ui[p.id]=ui[p.id]||{ranges:{},editing:null};
    var c=h('div','nx-prompt');
    c.appendChild(h('h3',null,rows.length?'Set up '+pl.title:pl.title+': Ranges already set'));
    function send(on){
      var ranges={};
      if(on)for(var i=0;i<rows.length;i++){
        var r=rows[i],v=s.ranges[r.exerciseIndex]||{start:String(r.start),end:String(r.end)};
        if(!validRange(v.start,v.end)){s.editing=r.exerciseIndex;s.err='Use whole numbers from 1 to 50, start no more than end';rerender();return;}
        ranges[r.exerciseIndex]={start:+v.start,end:+v.end};
      }
      run(s,rerender,ctx,ctx.data.setupRoutine(p.routine_id||pl.routineId,{enabled:on,ranges:ranges}),p.id);
    }
    if(rows.length){
      c.appendChild(h('p','muted','Rep ranges from your recent history. Confirming writes them into the routine.'));
      var ul=h('ul','nx-rows');
      rows.forEach(function(r){
        var v=s.ranges[r.exerciseIndex]||(s.ranges[r.exerciseIndex]={start:String(r.start),end:String(r.end)}),li=h('li');
        var b=btn('',null,function(){s.editing=s.editing===r.exerciseIndex?null:r.exerciseIndex;rerender();},s.busy);
        b.className='nx-row';b.setAttribute('aria-expanded',String(s.editing===r.exerciseIndex));
        b.appendChild(h('span',null,r.title));b.appendChild(h('b','num',v.start+'–'+v.end));
        li.appendChild(b);
        if(s.editing===r.exerciseIndex)rangeInputs(li,v,r.title);
        ul.appendChild(li);
      });
      c.appendChild(ul);
    }
    errLine(c,s);
    var bar=h('div','nx-actions');
    bar.appendChild(btn(rows.length?'Looks right':'Turn on','primary',function(){send(true);},s.busy));
    bar.appendChild(btn('Not now',null,function(){send(false);},s.busy));
    c.appendChild(bar);
    return c;
  }

  function targets(rt,ctx){
    var wrap=h('div','nx-routine');
    ((rt.data||{}).exercises||[]).forEach(function(e){
      var tpl=ctx.state.templates[e.exercise_template_id],box=h('div','nx-ex');
      box.appendChild(h('h3',null,(tpl&&tpl.title)||e.title||'Exercise'));
      var sets=h('div','nx-sets');
      (e.sets||[]).forEach(function(st){var el=h('span','nx-set'+(st.type==='warmup'?' faint':''),setText(st,tpl,ctx.fmt)),r=rangeText(st);
        if(r)el.appendChild(h('span','faint',' · '+r));
        sets.appendChild(el);});
      box.appendChild(sets);wrap.appendChild(box);
    });
    return wrap;
  }

  function render(el,model,ctx){
    el.textContent='';
    var st=ctx.state,id='nx-h-'+(++uid),sec=h('section','card nx-card');sec.setAttribute('aria-labelledby',id);
    var rerender=function(){render(el,model,ctx);};
    var h2=h('h2',null,'Next session');h2.id=id;sec.appendChild(h2);
    if(!st.sync||!st.sync.firstSyncAt){sec.appendChild(h('div','empty','Reading your Hevy history…'));el.appendChild(sec);return;}
    var open=st.prompts||[],live={};
    open.forEach(function(p){live[p.id]=1;});
    Object.keys(ui).forEach(function(k){if(!live[k])delete ui[k];});
    open.forEach(function(p){
      if(p.kind==='stall')sec.appendChild(stallCard(p,ctx,rerender));
      else if(p.kind==='new_exercise')sec.appendChild(newCard(p,ctx,rerender));
    });
    var setups=ctx.showSetup?open.filter(function(p){return p.kind==='range_setup';}):[];
    setups.forEach(function(p){sec.appendChild(setupCard(p,ctx,rerender));});
    var rt=nextRoutine(st.routines,Date.now());
    if(rt){
      var head=h('div','nx-head');head.appendChild(h('b',null,rt.title));
      head.appendChild(h('span','faint',rt.lastPerformed?'Last done '+ctx.fmt.rel(new Date(rt.lastPerformed)):'Not done yet'));
      sec.appendChild(head);sec.appendChild(targets(rt,ctx));
    }else if(!setups.length)sec.appendChild(h('div','empty','No routine is on yet. Set up a routine to get targets.'));
    el.appendChild(sec);
  }
  LD.cards.next={render:render,nextRoutine:nextRoutine,defaultChoice:defaultChoice,validRange:validRange,isDumbbell:isDumbbell,weightText:weightText,setText:setText,rangeText:rangeText};
  if(typeof module!=='undefined')module.exports=LD.cards.next;
})();
