# The outlines in this folder and 123.rectangle's, from a static Inter font: python3 inter/outlines.py InterDisplay-SemiBold.otf (fonttools), run in symbols/.
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
f=TTFont(sys.argv[1])
if 'fvar' in f: f=instantiateVariableFont(f,{a.axisTag:(600 if a.axisTag=='wght' else a.maxValue if a.axisTag=='opsz' else a.defaultValue) for a in f['fvar'].axes})
gs=f.getGlyphSet(); cm=f.getBestCmap(); u=f['head'].unitsPerEm; k=24/u; cap=f['OS/2'].sCapHeight*k
def write(name,text):
    pen=SVGPathPen(gs,ntos=lambda v:('%.2f'%v).rstrip('0').rstrip('.')); x=0
    for c in text:
        g=cm[ord(c)]; gs[g].draw(TransformPen(pen,(k,0,0,-k,x*k,cap))); x+=f['hmtx'][g][0]
    open(f'inter/{name}.svg','w').write(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {x*k:.2f} {cap:.2f}"><path d="{pen.getCommands()}"/></svg>\n')
for n in range(10,51): write(str(n),str(n))
for c in 'chpr': write(c,c.upper())
write('brazilianrealsign','R$')
for n,c in dict(sterlingsign='£',yensign='¥',bitcoinsign='₿',rublesign='₽',indianrupeesign='₹',wonsign='₩',francsign='₣',lirasign='₤',pesosign='₱',turkishlirasign='₺').items():
    if ord(c) in cm: write(n,c)
    else: print('no',n)
write('abc','abc'); write('123','123')
import re
d=re.search(r'd="([^"]+)"',open('inter/123.svg').read())[1]
import os; os.remove('inter/123.svg')
from fontTools.svgLib.path import parse_path
from fontTools.pens.recordingPen import RecordingPen
def scaled(k,x,y):
    pen=SVGPathPen(None,ntos=lambda v:('%.2f'%v).rstrip('0').rstrip('.')); parse_path(d,TransformPen(pen,(k,0,0,k,x,y))); return pen.getCommands()
g=scaled(.42,4.2,5.7)
rr=lambda x,y,w,h,r:f'M{x+r} {y}h{w-2*r:.4g}a{r} {r} 0 0 1 {r} {r}v{h-2*r:.4g}a{r} {r} 0 0 1 {-r} {r}h{2*r-w:.4g}a{r} {r} 0 0 1 {-r} {-r}v{2*r-h:.4g}a{r} {r} 0 0 1 {r} {-r}Z'
for n,f in(('123.rectangle',rr(0,0,24,18.7,3.4)+rr(1.7,1.7,20.6,15.3,1.7)),('123.rectangle.fill',rr(0,0,24,18.7,3.4))):
    open(f'own/{n}.svg','w').write(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 18.7"><path fill-rule="evenodd" d="{f}{g}"/></svg>\n')
