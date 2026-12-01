"""Deterministic original, offline thumbnail studies for the native prompt atlas.
Run this development tool with NumPy and Pillow; Android decodes only the JPEGs.
All geometry, lighting, composition and palettes are defined here (no source photos).
"""
from pathlib import Path
import math
import numpy as np
from PIL import Image, ImageEnhance

DEST = Path(__file__).resolve().parents[1] / 'src' / 'library' / 'plates'
W, H = 560, 280

def norm(a):
    return a / np.maximum(np.linalg.norm(a, axis=-1, keepdims=True), 1.e-9)

def rgb(h):
    return np.array(list(bytes.fromhex(h)), dtype=float) / 255.

def egg(c, scale, col): return ('ellipsoid', np.array(c), np.array(scale), rgb(col))
def tower(x, y, low, high, r0, r1, col): return ('lathe', np.array([x,y,low]), (high-low,r0,r1),rgb(col))

def hit(o, d, shape):
    kind, c, s, _ = shape
    q = o-c
    if kind == 'ellipsoid':
        p, v = q/s, d/s
        a = np.sum(v*v,axis=-1); b = np.sum(p*v,axis=-1); k = np.sum(p*p,axis=-1)-1
        disc = b*b-a*k; t = (-b-np.sqrt(np.maximum(0,disc)))/np.maximum(a,1.e-8)
        return np.where((disc>=0)&(t>1.e-4),t,1.e4)
    h,r0,r1 = s; g=(r1-r0)/h
    a=d[...,0]**2+d[...,1]**2-(g*d[...,2])**2
    rl=r0+g*q[...,2]; b=q[...,0]*d[...,0]+q[...,1]*d[...,1]-rl*g*d[...,2]
    k=q[...,0]**2+q[...,1]**2-rl**2; disc=b*b-a*k; root=np.sqrt(np.maximum(0,disc))
    safe=np.where(np.abs(a)>1.e-8,a,1.e-8); near=np.full_like(a,1.e4)
    for t in ((-b-root)/safe,(-b+root)/safe):
        z=q[...,2]+t*d[...,2]; near=np.minimum(near,np.where((disc>=0)&(t>1.e-4)&(z>=0)&(z<=h),t,1.e4))
    dz=np.where(np.abs(d[...,2])>1.e-8,d[...,2],1.e-8)
    for z,rad in ((0,r0),(h,r1)):
        t=(z-q[...,2])/dz; x=q[...,0]+t*d[...,0]; y=q[...,1]+t*d[...,1]
        near=np.minimum(near,np.where((t>1.e-4)&(x*x+y*y<=rad*rad),t,1.e4))
    return near

def normal(p,shape):
    kind,c,s,_=shape; q=p-c
    if kind=='ellipsoid':return norm(q/(s*s))
    h,r0,r1=s; g=(r1-r0)/h; n=norm(np.stack((q[...,0],q[...,1],-g*(r0+g*q[...,2])),axis=-1))
    n=np.where((q[...,2]<.0001)[...,None],[0,0,-1],n)
    return np.where((q[...,2]>h-.0001)[...,None],[0,0,1],n)

def coast(boat=0):
    s=[egg((0,0,-.22),(2.45,1.27,.63),'697a72'),egg((-.8,-.46,.05),(.91,.68,.34),'98a190'),egg((1.17,.24,-.08),(1.35,.88,.57),'a3a28d'),egg((-.26,0,.23),(1.52,.83,.24),'9aab82')]
    for x,y,z,ex,ey,ez in [(-1.88,.78,.03,.72,.43,.28),(.8,-1.1,-.03,.69,.34,.24),(-1.48,-.86,0,.36,.23,.18),(1.75,-.53,.01,.46,.28,.26),(2.48,-.48,-.05,.34,.23,.17)]:
        s.append(egg((x,y,z),(ex,ey,ez),'82938a'))
    for lo,hi,a,b,col in [(.42,.53,.49,.48,'b3b4a3'),(.53,1.27,.39,.324,'eee2c8'),(1.27,1.66,.325,.295,'b65d42'),(1.66,2.08,.296,.25,'eee2c8'),(2.08,2.18,.3,.3,'40545a'),(2.18,2.47,.22,.215,'f1bc6e'),(2.47,2.53,.29,.27,'364e52'),(2.53,2.76,.27,.016,'914733')]:s.append(tower(0,0,lo,hi,a,b,col))
    for a in np.linspace(0,2*np.pi,8,endpoint=False):s.append(tower(.216*np.cos(a),.216*np.sin(a),2.17,2.48,.012,.012,'475d5b'))
    for a in (-1.57,0,1.57,3.14):
        s.append(egg((.323*np.cos(a),.323*np.sin(a),1.21),(.038,.044,.082),'45565a'))
    bx=-3.0+boat*3.2;by=-1.9-boat*.34
    s+=[egg((bx,by,.07),(.35,.13,.085),'8d533c'),tower(bx,by,.10,.72,.012,.012,'584e41'),tower(bx+.054,by,.17,.67,.118,.002,'eee5cf')]
    return s

def still():
    s=[tower(-.77,.05,0,.38,.77,.77,'c5bcaa'),tower(.71,.08,0,.23,.69,.69,'bd9680'),egg((-.77,.05,1.02),(.58,.58,.65),'7d9fce')]
    for i in range(16):
        z=-.56+i*1.12/15; r=.58*math.sqrt(max(0,1-(z/.65)**2));s.append(egg((-.77,.05,1.02+z),(r+.012,r+.012,.038),'8cafd5'))
    s += [egg((.7,.1,.77),(.46,.45,.57),'c57861'),tower(.7,.1,1.05,1.45,.30,.19,'d28d74'),tower(.7,.1,1.45,1.49,.21,.21,'b36655'),tower(.7,.1,1.49,1.50,.14,.14,'81584e'),egg((.06,-.77,.205),(.20,.20,.205),'dbc98a')]
    return s

def fox():
    s=[tower(0,0,0,.13,.98,.95,'c1ad8d'),egg((0,.06,.65),(.42,.34,.57),'b76b42'),egg((0,-.23,.68),(.31,.13,.39),'ecd5ad'),egg((0,-.035,1.39),(.57,.40,.48),'ca814e'),egg((-.405,-.09,1.27),(.22,.32,.22),'e6b783'),egg((.405,-.09,1.27),(.22,.32,.22),'e6b783')]
    for k in (-1,1):
        s+=[tower(k*.357,.005,1.62,2.16,.22,.012,'bd754b'),tower(k*.36,-.105,1.665,2.04,.113,.006,'704f47'),egg((k*.219,-.39,1.456),(.076,.055,.088),'4a4743'),egg((k*.219-.012,-.442,1.48),(.024,.012,.023),'f5ecd5'),egg((k*.138,-.403,1.267),(.18,.117,.139),'efd9b4'),egg((k*.244,-.17,.23),(.18,.2,.16),'784f40')]
    return s+[egg((0,-.517,1.311),(.085,.044,.048),'484640'),egg((.45,.20,.58),(.29,.21,.47),'b9633e'),egg((.56,.22,.92),(.18,.17,.22),'eee0ba')]

def shot(size, shapes, camera, target, fov, outside=False, dusk=False, seed=123):
    w,h=size; yy,xx=np.mgrid[0:h,0:w];o=np.array(camera,dtype=float);f=norm(np.array(target)-o);right=norm(np.cross(f,[0,0,1]));up=np.cross(right,f)
    lens=math.tan(math.radians(fov)/2);d=norm(f+((xx+.5-w/2)*2/h*lens)[...,None]*right+((h/2-yy-.5)*2/h*lens)[...,None]*up)
    near=np.full((h,w),1.e4);which=np.full((h,w),-1);z0=-.052 if outside else 0.
    t=(z0-o[2])/np.where(np.abs(d[...,2])>.000001,d[...,2],.000001);mask=(t>.0001)&(t<150)
    near[mask]=t[mask];which[mask]=-2
    for i,shape in enumerate(shapes):
        t=hit(o,d,shape);q=t<near;near[q]=t[q];which[q]=i
    p=o+d*np.minimum(near,150)[...,None];n=np.zeros_like(d);n[...,2]=1
    albedo=np.zeros_like(d); floor=which==-2
    light=norm(np.array([-3., -4.,2.1 if dusk else 5.4]));half=norm(light-d)
    if outside:
        level=np.clip(d[...,2]*2.2+.05,0,1)[...,None];sky=rgb('efcba4' if dusk else 'e8dfcd')*(1-level)+rgb('647e91' if dusk else '93b3bd')*level
        ray=np.maximum(0,d@light);sky=np.minimum(1,sky+ray[...,None]**58*rgb('d0a881')*.23)
        x,y=p[...,0],p[...,1];wave=(np.sin(5*y+.7*x+np.sin(.68*x))+np.sin(11*y-1.6*x+.6*np.sin(x*.9)))*.5
        horizon=np.exp(-np.minimum(near,150)/17); albedo[:]=rgb('729796' if dusk else '89acaa')+wave[...,None]*.042*horizon[...,None];n[...,1]=.047*wave*horizon;n[:]=norm(n)
    else:
        level=np.clip((p[...,1]+2)*.06,0,1)[...,None];sky=np.broadcast_to(rgb('d5d8c8'),d.shape).copy()
        albedo[:]=rgb('b8c9be')*(1-level)+rgb('cdd2be')*level
    for i,s in enumerate(shapes):
        q=which==i
        if np.any(q):n[q]=normal(p[q],s);albedo[q]=s[3]
    q=which!=-1;flatp=p[q]+.002*n[q];flatn=n[q];shade=np.ones(flatp.shape[0]);
    for v in (np.array([-.13,.055,0]),np.array([.13,-.055,0])):
        ray=np.broadcast_to(norm(light+v),flatp.shape); blocked=np.zeros(flatp.shape[0],bool)
        for s in shapes:blocked|=hit(flatp,ray,s)<30
        shade-=blocked*.195
    diffuse=np.maximum(0,flatn@light);spec=np.clip(np.sum(n*half,axis=-1),0,1)[q]**42
    lit=albedo[q]*(.41+.13*flatn[:,2,None]+.63*diffuse[:,None]*shade[:,None]);lit+=spec[:,None]*.09*shade[:,None]
    if outside:
        haze=np.clip((near[q]-6)/75,0,.82)[:,None];lit=lit*(1-haze)+sky[q]*haze
    img=sky.copy();img[q]=lit
    grain=np.random.default_rng(seed).normal(0,.003,(h,w,1));return Image.fromarray((255*np.clip(img+grain,0,1)).astype('uint8'))

def sea(size,yaw,dist,eye,aim=1.0,wide=31,progress=.55,dusk=False,offset=0.):
    a=np.deg2rad(yaw);return shot(size,coast(progress),(dist*np.cos(a),dist*np.sin(a),eye),(offset,0,aim),wide,True,dusk)

def sheet(n,specs):
    base=Image.new('RGB',(W,H),'#ece5d8');gap=3 if n<4 else 2
    for i,(yaw,dist,eye,aim,wide,pr) in enumerate(specs):
        cx,cy=i%n,i//n;x0=round(cx*W/n); y0=round(cy*H/n);x1=round((cx+1)*W/n)-int(cx<n-1)*gap;y1=round((cy+1)*H/n)-int(cy<n-1)*gap
        base.paste(sea((x1-x0,y1-y0),yaw,dist,eye,aim,wide,pr),(x0,y0))
    return base

def main():
    DEST.mkdir(parents=True,exist_ok=True)
    def save(name,pic):
        pic.save(DEST/(name+'.jpg'),quality=90,optimize=True,subsampling=0)
    save('angles',sheet(3,[(a,d,z,aim,f,.42) for a,d,z,aim,f in [(-107,7,2.2,1,30),(-45,5.8,1.25,1.2,34),(-5,4.4,2.65,1.4,29),(31,5.6,3.9,.8,34),(88,4.4,1.14,1.5,31),(149,5.4,2.3,1.2,33),(189,4,6,.6,35),(222,3.0,.45,1.85,40),(260,4,2.9,1.5,31)]]))
    save('sequence',sheet(2,[(-103,8.3,3.6,.75,31,.06),(-71,6.1,1.6,.95,32,.32),(-49,3.7,1.05,1.50,36,.70),(-105,5,2.7,1.15,34,.98)]))
    save('continuity',sheet(5,[(-155+i*5,6.6-2.6*math.sin(i*math.pi/27),2.3+1.15*math.sin(i/3.35),1.0+.43*math.sin(i/5.),33,i/24) for i in range(25)]))
    ungraded=sea((W//2-1,H),-62,5.3,2.4,1.12,35,.45,True);base=Image.new('RGB',(W,H),'#e6dfd2');base.paste(ImageEnhance.Contrast(ImageEnhance.Color(ungraded).enhance(.32)).enhance(.68),(0,0));base.paste(ImageEnhance.Color(ungraded).enhance(1.24),(W//2+1,0));save('grading',base)
    save('volume',shot((W,H),still(),(2.65,-4.8,2.9),(0,0,.75),28));save('character',shot((W,H),fox(),(1.40,-4.2,2.1),(0,0,1.0),31))
    cinematic=sea((W,H),-114,5.5,.86,1.45,33,.77,True,.5);save('cinema',ImageEnhance.Contrast(cinematic).enhance(1.10))
    print('Wrote seven 560x280 original offline study plates.')
if __name__=='__main__':main()
