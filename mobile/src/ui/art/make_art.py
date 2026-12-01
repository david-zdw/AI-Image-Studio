"""Build the committed, local UI bitmaps with Pillow; not needed for an Android build.
The mark follows the MIT desktop icon. Fades are small static textures rather than
live blur filters so a scrolling Android surface never captures its own backdrop.
"""
import math
import sys
from pathlib import Path
from PIL import Image, ImageDraw
D=Path(__file__).resolve().parent
S=10
selected=set(sys.argv[1:])
def wanted(name): return not selected or name in selected

def canvas(n):
    return Image.new('RGBA',(n*S,n*S),(0,0,0,0))
def rect(dr, box, radius=0, fill=None, outline=None, w=1):
    dr.rounded_rectangle([int(round(v*S)) for v in box],radius=int(radius*S),fill=fill,outline=outline,width=round(w*S))
def line(dr, pts, color='white',w=1.65):
    pts=[(round(x*S),round(y*S)) for x,y in pts]; wd=round(w*S); r=wd/2
    dr.line(pts,fill=color,width=wd,joint='curve')
    for x,y in (pts[0],pts[-1]): dr.ellipse((x-r,y-r,x+r,y+r),fill=color)
def arc(d,b,a,z,w=1.65,color='white'):
    x,y,X,Y=b; pts=[]
    for i in range(49):
        ang=math.radians(a+(z-a)*i/48);pts.append(((X+x)/2+(X-x)/2*math.cos(ang),(Y+y)/2+(Y-y)/2*math.sin(ang)))
    line(d,pts,color,w)
def c(d,x,y,r,w=1.65): arc(d,(x-r,y-r,x+r,y+r),0,360,w)
def save(im,name,k):
    if wanted(name):im.resize((k,k),Image.Resampling.LANCZOS).save(D/(name+'.png'),optimize=True)
mark=canvas(64); o=ImageDraw.Draw(mark);rect(o,(2,2,62,62),15,'#F3F1EC','#DED8CE',1.5);rect(o,(13,17,51,47),5,None,'#4E5663',2.4)
o.ellipse((35.2*S,24.2*S,41.2*S,30.2*S),fill='#9AA2AE');line(o,[(14,42.5),(25.2,31.3),(26.8,30.6),(28.4,30.8),(29.5,31.4),(36,37.8)],'#4E5663',2.4);line(o,[(47,9.5),(47,16.5)],'#B08968',2.2);line(o,[(43.5,13),(50.5,13)],'#B08968',2.2);save(mark,'mark',96)
sets={
 'home':[[(3,10),(12,3),(21,10)],[(5,9),(5,20),(10,20),(10,14),(14,14),(14,20),(19,20),(19,9)]],
 'history':[[(3,6),(3,11),(8,11)],[(12,7),(12,12),(15.5,14)]],
 'settings':[[(3,7),(8.5,7)],[(13.5,7),(21,7)],[(3,17),(12.5,17)],[(17.5,17),(21,17)]],
 'pen':[[(4,19.5),(5.2,15),(15.6,4.5),(19.5,8.4),(9,18.8),(4,19.5)],[(13.8,6.5),(17.5,10.1)],[(14,20),(21,20)]],
 'book':[[(3,5.5),(6,5),(9,5.4),(12,7),(15,5.4),(18,5),(21,5.5),(21,18),(18,17.5),(15,17.8),(12,19.5),(9,17.8),(6,17.5),(3,18),(3,5.5)],[(12,7),(12,19.5)]],
 'expand':[[(4,9),(4,4),(9,4)],[(15,4),(20,4),(20,9)],[(20,15),(20,20),(15,20)],[(9,20),(4,20),(4,15)]],
 'spark':[[(14,3),(15.7,8.6),(21,10),(15.7,11.5),(14,17),(12.3,11.5),(7,10),(12.3,8.6),(14,3)],[(5,13),(5.9,16.1),(9,17),(5.9,17.9),(5,21),(4.1,17.9),(1.2,17),(4.1,16.1),(5,13)]],
 'plus':[[(12,5),(12,19)],[(5,12),(19,12)]], 'close':[[(6,6),(18,18)],[(18,6),(6,18)]],
 'down':[[(6,9),(12,15),(18,9)]], 'right':[[(9,5),(16,12),(9,19)]], 'check':[[(4.4,12.3),(9.5,17),(20,7)]],
 'image':[[(3.4,17.5),(8,12),(12,16),(14.5,13.5),(20.5,19.3)]],
 'download':[[(12,3),(12,15)],[(7,10),(12,15),(17,10)],[(4,16),(4,20),(20,20),(20,16)]],
 'key':[[(13,12),(20,19),(19,21),(16,20),(16,18),(14,18),(11,15)]],
 'copy':[], 'share':[[(8,11.1),(16.5,6.8)],[(8,13),(16.5,17.3)]],
 'trash':[[(4,6.5),(20,6.5)],[(8,6),(9,3.5),(15,3.5),(16,6)],[(6,7),(7,20),(17,20),(18,7)],[(10,10),(10.5,17)],[(14,10),(13.5,17)]],
 'marker':[[(8,19),(12,21),(16,19)],[(12,6),(12,12)]],
 'lens':[[(5,8),(8,8),(9.5,5),(14.5,5),(16,8),(19,8)]],
 'folder':[[(3,7),(3,5),(9,5),(12,8),(20,8),(21,10),(20,19),(3,19),(3,7)]],
 'arrow':[[(4,12),(20,12)],[(14,6),(20,12),(14,18)]],
 'grid':[], 'text':[[(4,5),(20,5)],[(4,10),(17,10)],[(4,15),(20,15)],[(4,20),(13,20)]],
 'back':[[(14.5,5),(7.5,12),(14.5,19)]], 'minus':[[(5,12),(19,12)]],
 'reset':[[(3,6),(3,11),(8,11)]], 'info':[[(12,11),(12,16)]],
}
for name,segments in sets.items():
    im=canvas(24);d=ImageDraw.Draw(im)
    if name in ('history','reset'):arc(d,(3.2,3.2,20.8,20.8),204,495)
    if name=='settings':c(d,11,7,2.5);c(d,15,17,2.5)
    if name=='image':rect(d,(2.7,4.2,21.3,19.8),3,None,'white',1.65);c(d,15.8,8.8,1.25,1.2)
    if name=='key':c(d,8.7,8.9,5);c(d,7.5,7.6,.65,1)
    if name=='copy':rect(d,(8,8,20,20),2,None,'white',1.65);line(d,[(6,15),(4,15),(4,4),(15,4),(15,6)])
    if name=='share':
        for x,y in [(6,12),(18,6),(18,18)]:c(d,x,y,2.5)
    if name=='marker':c(d,12,9,7);c(d,12,14,.35,.7)
    if name=='lens':rect(d,(2.5,7.5,21.5,20),3,None,'white',1.65);c(d,12,13.7,3)
    if name=='grid':
        for x in (3,13):
            for y in (3,13):rect(d,(x,y,x+7.6,y+7.6),1.5,None,'white',1.65)
    if name=='info':c(d,12,12,9);c(d,12,7.5,.45,.9)
    for segment in segments:line(d,segment)
    save(im,name,72)
fade=Image.new('RGBA',(4,200)); px=fade.load()
for y in range(200):
    v=y/199; a=round(147*max(0,(v-.3)/.7)**1.35+23*max(0,1-v/.3));
    for x in range(4):px[x,y]=(10,35,35,a)
if wanted('fade'):fade.save(D/'fade.png',optimize=True)
if wanted('frost'):
    W,H=96,144; im=Image.new('RGBA',(W,H)); px=im.load()
    for y in range(H):
        for x in range(W):
            u=x/(W-1);v=y/(H-1)
            diffuse=math.exp(-((u-.14)/.6)**2-((v-.08)/.44)**2)
            grain=(x*41+y*79+x*y*11)%11-5
            px[x,y]=(255,255,255,round(max(0,5+90*diffuse+grain)))
    im.save(D/'frost.png',optimize=True)
for name,clr in [('mist',((249,249,239),(220,235,226),(235,242,232))),('paper',((253,255,247),(233,244,235),(245,249,237)))]:
    if not wanted(name):continue
    W,H=100,160; im=Image.new('RGB',(W,H)); px=im.load(); a,b,z=clr
    for y in range(H):
        for x in range(W):
            u=x/W;v=y/H;w=.25*u+.75*v; light=max(0,1-math.hypot((u-.02)*1.3,(v-.36)*1.8));
            px[x,y]=tuple(round((a[i]*(1-w)+z[i]*w)*(1-.85*light)+b[i]*.85*light) for i in range(3))
    im.save(D/(name+'.png'),optimize=True)
