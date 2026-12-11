"""Extract a verified dataset from live texasrepaircosts.com guide pages (fetched Dec 11, 2026).
Every number is copied verbatim from a published page and keeps its [n] citation + source list."""
import re,glob,html,json,os
def clean(x):
    x=re.sub(r'<[^>]+>','',x); return re.sub(r'\s+',' ',html.unescape(x)).strip()
MONEY=r'\$([\d,]+(?:\.\d+)?)'
def rng(t):
    m=re.search(MONEY+r'\s*(?:–|-|to)\s*'+MONEY,t)
    if m: return [float(m.group(1).replace(',','')),float(m.group(2).replace(',',''))]
    return None
def one(t):
    m=re.search(MONEY,t); return float(m.group(1).replace(',','')) if m else None
CITY_FIX={'midland-odessa':'Midland–Odessa','south-padre-island':'South Padre Island','el-paso':'El Paso','san-antonio':'San Antonio','fort-worth':'Fort Worth','corpus-christi':'Corpus Christi','grand-prairie':'Grand Prairie','mckinney':'McKinney'}
guides=[]
for f in sorted(glob.glob('live-pages/*.html')):
    slug=os.path.basename(f)[:-5]
    if 'cost' not in slug and 'costo' not in slug: continue
    s=open(f).read()
    m=re.match(r'(.+?)-cost(?:-(.+?)-tx|-texas)?$',slug)
    if not m: continue
    trade=m.group(1); cs=m.group(2)
    city=(CITY_FIX.get(cs) or cs.replace('-',' ').title()) if cs else 'Texas (statewide)'
    h1=clean((re.search(r'<h1[^>]*>(.*?)</h1>',s,re.S) or [None,''])[1])
    desc=html.unescape((re.search(r'<meta name="description" content="([^"]*)"',s) or [None,''])[1])
    dm=(re.search(r'"dateModified":\s*"([^"]+)"',s) or [None,None])[1]
    avg=None; a=re.search(r'<div class="avg"><span>(.*?)</span><b>(.*?)</b><small>(.*?)</small></div>',s,re.S)
    if a:
        lab,val,small=clean(a.group(1)),clean(a.group(2)),clean(a.group(3))
        r=rng(small) or rng(val)
        avg={'label':lab,'value':val,'note':small,'typical':one(val) if not rng(val) else None,'range':r}
    rows=[]
    t=re.search(r'<table[^>]*>(.*?)</table>',s,re.S)
    if t:
        for tr in re.findall(r'<tr>(.*?)</tr>',t.group(1),re.S):
            tds=re.findall(r'<td[^>]*>(.*?)</td>',tr,re.S)
            if len(tds)>=2:
                c=clean(tds[1]); rows.append({'item':clean(tds[0]),'cost':c,'range':rng(c)})
    permit=None
    p=re.search(r'<h2>([^<]*[Pp]ermit[^<]*)</h2>\s*((?:<p>.*?</p>\s*)+)',s,re.S)
    if p: permit={'heading':clean(p.group(1)),'text':' '.join(clean(x) for x in re.findall(r'<p>(.*?)</p>',p.group(2),re.S))[:1400]}
    srcs=[]
    sl=re.search(r'<h2>Sources</h2>\s*<ol class="src">(.*?)</ol>',s,re.S)
    if sl:
        for n,(u,lbl) in enumerate(re.findall(r'<li><a href="([^"]+)"[^>]*>(.*?)</a>',sl.group(1),re.S),1):
            srcs.append({'n':n,'title':clean(lbl),'url':html.unescape(u)})
    guides.append({'slug':slug,'url':'https://texasrepaircosts.com/'+slug,'trade':trade,'city':city,
      'city_slug':cs or 'texas','lang':'es' if slug.startswith('costo') else 'en','title':h1,'summary':desc,
      'date_modified':dm,'headline':avg,'price_table':rows,'permit':permit,'sources':srcs})
out={'name':'Texas Repair Costs verified dataset','source':'https://texasrepaircosts.com','extracted':'2026-12-11',
     'method':'Parsed from the live published guide pages; every figure keeps its [n] citation to the page Sources list.','guides':guides}
os.makedirs('src/data',exist_ok=True)
json.dump(out,open('src/data/trc-dataset.json','w'),ensure_ascii=False,separators=(',',':'))
print(len(guides),'guides; with headline',sum(1 for g in guides if g['headline']),'; with range',sum(1 for g in guides if g['headline'] and g['headline']['range']),
 '; with table',sum(1 for g in guides if g['price_table']),'; permit',sum(1 for g in guides if g['permit']),'; sources',sum(1 for g in guides if g['sources']))
from collections import Counter
print(Counter(g['trade'] for g in guides).most_common())
print(sorted(set(g['city'] for g in guides)))
print([ (g['slug'],g['headline']) for g in guides if not (g['headline'] and g['headline']['range'])][:40])

# Contractor checklist page (Texas rules, verbatim list items + sources)
s=open('live-pages/dont-get-ripped-off-contractor-checklist.html').read()
secs=[]
for h,body in re.findall(r'<h2>(.*?)</h2>\s*(.*?)(?=<h2>|$)',s,re.S):
    h=clean(h)
    if h=='Sources' or not body: continue
    items=[clean(x) for x in re.findall(r'<li>(.*?)</li>',body,re.S)]
    if items and len(items)<20: secs.append({'heading':h,'items':items})
srcs=[]
sl=re.search(r'<h2>Sources</h2>\s*<ol class="src">(.*?)</ol>',s,re.S)
if sl:
    for n,(u,lbl) in enumerate(re.findall(r'<li><a href="([^"]+)"[^>]*>(.*?)</a>',sl.group(1),re.S),1): srcs.append({'n':n,'title':clean(lbl),'url':html.unescape(u)})
json.dump({'url':'https://texasrepaircosts.com/dont-get-ripped-off-contractor-checklist','sections':secs,'sources':srcs},open('src/data/contractor-checklist.json','w'),ensure_ascii=False)
print('checklist sections',[ (x['heading'],len(x['items'])) for x in secs], len(srcs))
