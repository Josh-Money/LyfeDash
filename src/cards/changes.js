(function(){
  var LD=window.LD=window.LD||{};LD.cards=LD.cards||{};
  var uid=0,ui={},showAll=false,MAX=10; // per-change busy/error and the "Show all" toggle survive re-renders
  function h(tag,cls,text){var e=document.createElement(tag);if(cls)e.className=cls;if(text!=null)e.textContent=text;return e;}
  var TAGS={deload:1,hold:1,range:1,undo:1};
  // Undoable: not already undone, not an undo, not a hold (it wrote nothing).
  function canUndo(c){return !c.undone_at&&c.kind!=='undo'&&c.kind!=='hold';}
  function visible(list,all){return all?list:list.slice(0,MAX);}

  function render(el,model,ctx){
    el.textContent='';
    var st=ctx.state,list=st.changes||[],id='ch-h-'+(++uid),sec=h('section','card ch-card');sec.setAttribute('aria-labelledby',id);
    var rerender=function(){render(el,model,ctx);};
    var h2=h('h2',null,'Recent changes');h2.id=id;sec.appendChild(h2);
    if(!list.length){sec.appendChild(h('div','empty','No changes yet. After your next workout, new targets show up here.'));el.appendChild(sec);return;}
    var ul=h('ul','ch-list');
    visible(list,showAll).forEach(function(c){
      var s=ui[c.id]=ui[c.id]||{},li=h('li','ch-row'+(c.undone_at?' is-undone':''));
      var top=h('div','ch-top');top.appendChild(h('span','ch-sum',c.summary));
      if(TAGS[c.kind])top.appendChild(h('span','ch-tag',c.kind));
      li.appendChild(top);
      var rt=(st.routines||[]).filter(function(r){return r.id===c.routine_id;})[0];
      li.appendChild(h('div','faint ch-meta',(rt?rt.title+' · ':'')+ctx.fmt.rel(new Date(c.created_at))+(c.undone_at?' · Undone':'')));
      if(c.conflicts&&c.conflicts.length)li.appendChild(h('div','faint ch-meta','Some sets were skipped: edited in Hevy'));
      if(canUndo(c)){
        var b=h('button',null,'Undo');b.type='button';b.disabled=!!s.busy;b.setAttribute('aria-label','Undo: '+c.summary);
        b.addEventListener('click',function(){
          s.busy=true;s.err='';rerender();
          ctx.act(ctx.data.undo(c.id),{quiet:true}).then(function(r){
            if(r&&r.ok){delete ui[c.id];return;}
            s.busy=false;s.err=(r&&r.error&&r.error.message)||'Something went wrong';rerender();
          });
        });
        li.appendChild(b);
      }
      if(s.err){var p=h('p','ch-err',s.err);p.setAttribute('role','alert');li.appendChild(p);}
      ul.appendChild(li);
    });
    sec.appendChild(ul);
    if(list.length>MAX){
      var t=h('button',null,showAll?'Show fewer':'Show all ('+list.length+')');t.type='button';
      t.addEventListener('click',function(){showAll=!showAll;rerender();});sec.appendChild(t);
    }
    el.appendChild(sec);
  }
  LD.cards.changes={render:render,canUndo:canUndo,visible:visible};
  if(typeof module!=='undefined')module.exports=LD.cards.changes;
})();
