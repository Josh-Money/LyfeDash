import json
new=json.load(open('finalpx.json')); cur=json.load(open('curpx.json'))
pal={}; A='0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ!#$%&()*+,-:;=?@[]^_{|}~'
def enc(g):
    s=[]
    for r in g:
        for c in r:
            if not c: s.append(' '); continue
            if c not in pal: pal[c]=A[len(pal)]
            s.append(pal[c])
    return ''.join(s)
data={}
for name,src in (('after',new),('before',cur)):
    data[name]={t:{f:{m:enc(src[t][f][m]) for m in ('happy','tired','dressed')} for f in src[t]} for t in src}
assert len(pal)<len(A), len(pal)
P={v:k for k,v in pal.items()}
html=open('tmpl.html',encoding='utf8').read().replace('/*DATA*/',json.dumps(data,separators=(',',':'))).replace('/*PAL*/',json.dumps(P,separators=(',',':')))
open('site/index.html','w',encoding='utf8').write(html); print(len(html),len(pal))
