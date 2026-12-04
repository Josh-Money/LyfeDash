(function(){
var LD=window.LD=window.LD||{};LD.cards=LD.cards||{};
LD.esc=LD.esc||function(s){return String(s==null?'':s).replace(/[&<>"']/g,function(c){return{'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]})};
var ORDER=['Chest','Back','Shoulders','Biceps','Triceps','Legs','Core'];
function mk(tag,cls,text){var e=document.createElement(tag);if(cls)e.className=cls;if(text!=null)e.textContent=text;return e}
function r1(n){return Math.round(n*10)/10}
function render(el,model){
  var wk=(model&&model.muscles&&model.muscles.week)||{},lw=(model&&model.muscles&&model.muscles.lastWeek)||{};
  var K=function(o,g){return o[g.toLowerCase()]||o[g]||0};var rows=ORDER.filter(function(g){return g!=='Core'||K(wk,g)>0}).map(function(g){return{g:g,v:K(wk,g),p:K(lw,g)}});
  var max=Math.max.apply(null,rows.map(function(r){return Math.max(r.v,r.p)}).concat([1]));
  var sec=mk('section','card mu');sec.setAttribute('aria-labelledby','mu-h');
  var top=rows.slice().sort(function(a,b){return b.v-a.v})[0];
  var zero=rows.filter(function(r){return r.v===0&&r.g!=='Core'});
  var title,sub;
  if(!top||top.v===0){title='No sets logged this week';sub='Sets per muscle group, Mon to Sun'}
  else{
    title=top.g+' leads this week';
    if(zero.length)title+=' · '+zero.map(function(r){return r.g.toLowerCase()}).join(', ')+' untouched';
    sub='Sets per muscle group, Mon to Sun';
  }
  var h=mk('h2',null,title);h.id='mu-h';sec.appendChild(h);sec.appendChild(mk('p','sub',sub));
  var ul=mk('ul','mu-list');
  rows.forEach(function(r){
    var li=mk('li','mu-row'+(r.v===0?' zero':''));
    li.appendChild(mk('span','mu-lab',r.g));
    var tr=mk('div','mu-track');
    if(r.v>0){var f=mk('i','bar-fill');f.style.width=(r.v/max*100)+'%';tr.appendChild(f)}
    if(r.p>0){var t=mk('i','mu-tick');t.style.left=(r.p/max*100)+'%';tr.appendChild(t)}
    li.appendChild(tr);
    var v=mk('div','mu-val');v.appendChild(mk('span','num',r1(r.v)));
    v.appendChild(mk('span','mu-prev',r.v===0&&r.p===0?'rest':'last '+r1(r.p)));
    li.appendChild(v);ul.appendChild(li);
    li.setAttribute('aria-label',r.g+': '+r1(r.v)+' sets this week, '+r1(r.p)+' last week');
  });
  sec.appendChild(ul);
  var lg=mk('p','mu-legend');lg.appendChild(mk('i'));lg.appendChild(mk('span',null,'Last week'));
  sec.appendChild(lg);
  el.replaceChildren(sec);
}
LD.cards.muscles={render:render};
if(typeof module!=='undefined')module.exports=LD.cards.muscles;
})();
