"""Offline optics illustration. Python 3 + NumPy + Pillow; no input media.
Run from any directory: python mobile/tools/bake-lens-preview.py
"""
from pathlib import Path
import math
import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = Path(__file__).resolve().parents[1]
ASSETS = ROOT / 'src/assets/lens-preview'
FOCALS = (14, 18, 24, 35, 40, 50, 65, 85, 100, 135, 200)
DEPTHS = ('open', 'soft', 'middle', 'deep', 'closed')
SCALES = (1., 1.10, 1.24, 1.43, 1.55, 1.72, 1.94, 2.16, 2.34, 2.58, 2.88)
W, H = 1572, 740
OUT = (516, 243)
F = W / 1.06
CAM = np.array([0, 1.78, -4.4], dtype='f')
FORWARD = np.array([0, -.091, .995851], dtype='f')
RIGHT = np.array([1, 0, 0], dtype='f')
UP = np.cross(FORWARD, RIGHT)
LIGHT = np.array([-.54, .72, -.43], dtype='f')
RASTER = np.mgrid[0:H, 0:W].astype('f')
RAYS = (FORWARD + (RASTER[1, :, :, None] + .5 - W/2) / F * RIGHT
        + (H/2 - RASTER[0, :, :, None] - .5) / F * UP)
RNG = np.random.default_rng(16)


def v(x):
    return np.array(x, dtype='f')


def unit(x):
    return x / np.maximum(1e-8, np.sqrt(np.sum(x*x, axis=-1, keepdims=True)))


def rgb(c):
    return v(c)/255


def mix(a, b, k):
    return a + (b-a)*np.asarray(k)[..., None]


def project(p):
    d = p-CAM
    z = d @ FORWARD
    return np.stack((W/2 + F*(d @ RIGHT)/z, H/2 - F*(d @ UP)/z), -1)


def xyz(z):
    return CAM + RAYS * ((z-CAM[2])/RAYS[...,2])[...,None]


def background():
    wall = xyz(8.8)
    x, y = wall[...,0], wall[...,1]
    grain = RNG.normal(0, 1.3, x.shape).astype('f')
    wall_light = np.clip(.51+.33*np.exp(-((x+2.4)/3)**2)+.22*y, .33, 1.03)
    base = rgb([113,139,133])*wall_light[...,None] + grain[...,None]/255
    # Mountain ridges and birch silhouettes are painted by procedural functions,
    # seen through a mullioned timber window, behind the tabletop focal plane.
    p = xyz(16)
    u, h = p[...,0], p[...,1]
    sky = mix(rgb([245,226,184]), rgb([150,188,181]), np.clip((h-.15)/5, 0, 1))
    cloud = .026*np.sin(u*.71+h*3.1)+.018*np.sin(u*.93+h*14)
    scene = np.clip(sky+cloud[...,None], 0, 1)
    for j, color in enumerate(([167,186,169],[134,165,153],[102,144,133],[86,127,113])):
        ridge = 2.55-j*.61 + .5*np.sin(u*(.39+j*.12)+1.6*j) + .22*np.sin(1.16*u+j)+.09*np.cos(2.33*u+2*j)
        edge = np.clip((ridge-h)*9,0,1)
        tone = np.clip(.23+.5*(ridge-h),0,.9)
        crag = .015*np.sin(14*u+4*h)+.013*np.sin(22*u-8*h)
        scene = mix(scene, mix(rgb(color)+.055, rgb(color)-.045, tone)+crag[...,None], edge)
    # Clusters of leaves over more distant slender trunks.
    for tx, ty, wide, tall in [(-5.6,1.6,1.2,3.3), (-4.78,.86,.63,2.38), (2.65,.93,.9,2.8), (3.75,1.19,1.1,3.45), (.66,.05,.7,1.36)]:
        branch = tx+.076*(h-ty)
        bark = (np.abs(u-branch)<.037) & (h>.05) & (h<ty+tall*.56)
        scene[bark] = rgb([85,103,87]);
        for _ in range(38):
            hy = RNG.uniform(-.45,.55)
            hx = RNG.uniform(-1,1)*wide*(.9-abs(hy))
            cy = ty + hy*tall
            r = RNG.uniform(.12,.41)
            d = (((u-tx-hx)/r)**2 + ((h-cy)/(r*.69))**2)
            fleck = (.17*np.sin(u*75+h*47)+.12*np.cos(u*91-h*76))
            leaf = np.clip((1.05-d+fleck)*4,0,.90)
            green = rgb([85,121,99])+RNG.uniform(-.052,.17)
            scene = mix(scene, green, leaf)
    wx = np.minimum(x+4.2,4.0-x)
    wy = np.minimum(y-.62,4.6-y)
    win = (wx>0) & (wy>0)
    base[win] = rgb([95,112,103]);
    interior = (wx>.21) & (wy>.2)
    base[interior] = scene[interior]
    mullion = (np.abs(x+1.15)<.082) | (np.abs(x-1.89)<.078) | (np.abs(y-2.65)<.079)
    base[interior & mullion] = rgb([172,181,155])
    lip = win & (~interior) & ((wx<.061) | (wy<.056))
    base[lip] = rgb([222,221,188])
    apron = (x>-4.31)&(x<4.13)&(y>.48)&(y<.66)
    base[apron] = mix(rgb([128,134,111]), rgb([214,210,165]), ((y[apron]-.48)/.18)**.7)
    # Oak top, lit by the window; coaxed grain, fine pores, plank seams and cast shadows.
    d = -CAM[1]/np.minimum(RAYS[...,1],-.00001)
    table = (d < (5.7-CAM[2])/RAYS[...,2])
    tp = CAM + RAYS[table]*d[table,None]
    xx, zz = tp[:,0], tp[:,2]
    warped = zz+.018*np.sin(xx*2)+.02*np.sin(xx*.71+zz*4.5)
    grain = (.033*np.sin(warped*46)+.017*np.sin(warped*157)+.01*np.cos(warped*212+xx*1.2))
    seam = np.minimum(np.mod(zz+.18,.81),.81-np.mod(zz+.18,.81))
    glow = np.exp(-((xx+.8)/2.9)**2)*(.085+.045*np.cos(zz*.7))
    surf = rgb([142,115,89])+((grain+glow)-.070*np.exp(-(seam/.018)**2))[...,None]
    for sx, sz, a, b, density in [(.29,2.85,1.1,.32,.22), (0,2.6,.38,.21,.38),(-1.75,3.1,.91,.43,.4),(1.9,3.5,.80,.33,.36)]:
        shade = np.exp(-((xx-sx)/a)**2-((zz-sz)/b)**2)
        surf *= 1-density*shade[...,None]
    base[table] = surf
    return raster(base), np.where(table,d,(8.8-CAM[2])/RAYS[...,2]).astype('f')


def raster(color):
    return Image.fromarray(np.uint8(np.clip(color,0,1)*255+.5))


class Layer:
    def __init__(self, depth):
        self.depth = depth.copy()
        self.pix = np.zeros((H,W,4), dtype='uint8')

    def region(self, low, high):
        a = project(v([[x,y,z] for x in [low[0],high[0]] for y in [low[1],high[1]] for z in [low[2],high[2]]]))
        lo = np.maximum(np.floor(a.min(axis=0)).astype(int)-2,0)
        hi = np.minimum(np.ceil(a.max(axis=0)).astype(int)+2,[W,H])
        return (slice(lo[1],hi[1]),slice(lo[0],hi[0])) if np.all(lo<hi) else None

    def paint(self, reg, t, getnormal, color, kind):
        depth = self.depth[reg]
        hit = (t>.001) & (t<depth)
        if not hit.any():
            return
        pr = RAYS[reg][hit]
        pos = CAM + pr*t[hit,None]
        n = unit(getnormal(pos,hit))
        nlight = np.maximum(0, n @ LIGHT)
        reflected = 2*n*nlight[...,None]-LIGHT
        speck = np.sin(pos[:,0]*513+pos[:,2]*79)*np.cos(pos[:,1]*452-pos[:,2]*111)
        detail = np.cos(pos[:,0]*137+pos[:,1]*47)*np.sin(pos[:,1]*202+pos[:,2]*77)
        diffuse = .52+.49*nlight+.15*np.maximum(0,n[:,1])
        raw = rgb(color)*diffuse[...,None]
        if kind == 'ceramic':
            rings = np.sin(pos[:,1]*243+.62*np.sin(pos[:,0]*27))
            vary = np.sin(pos[:,1]*18-pos[:,0]*2)*np.sin(pos[:,1]*15+pos[:,2]*5)
            raw += (.018*rings+.013*speck+.024*vary)[...,None]
            raw += (.25*np.maximum(0,np.sum(reflected*-unit(pr),axis=-1))**17)[...,None]*v([.95,1,.97])
            raw += ((1-np.maximum(0,np.sum(n*-unit(pr),axis=-1)))**4*.12)[...,None]
        elif kind == 'petal':
            vein = np.sin(pos[:,0]*345+pos[:,1]*164+pos[:,2]*91)
            raw = mix(raw, rgb(color)+.1, .22+.1*np.maximum(0, -n @ LIGHT))
            raw += (.018*vein+.011*speck+.016*detail)[...,None]
        else:
            raw += (.014*speck+.014*detail)[...,None]
            if kind in ('paper','linen'):
                raw += (.03*np.sin(pos[:,1]*370))[...,None]
        depth[hit] = t[hit]
        self.pix[reg][hit] = np.concatenate((np.uint8(np.clip(raw,0,1)*255+.5), np.full((len(raw),1),255,dtype='uint8')),axis=1)

    def ell(self, center, radii, color, kind='', rot=None):
        center, radii = v(center), v(radii)
        rot = np.eye(3,dtype='f') if rot is None else rot
        ext = np.sqrt(((rot*radii)**2).sum(axis=1))
        reg = self.region(center-ext,center+ext)
        if reg is None:
            return
        o = ((CAM-center) @ rot)/radii
        d = (RAYS[reg] @ rot)/radii
        a = (d*d).sum(-1)
        b = d @ o
        disc = b*b-a*((o*o).sum()-1)
        t = np.where(disc>0,(-b-np.sqrt(np.maximum(0,disc)))/a,np.inf)
        self.paint(reg,t,lambda p,_: (((p-center) @ rot)/(radii*radii)) @ rot.T,color,kind)

    def segment(self, start, end, thick, col, kind=''):
        a,b = v(start),v(end)
        axis = unit(b-a)
        q = unit(np.cross(axis,v([0,0,1]) if abs(axis[2])<.8 else v([0,1,0])))
        self.ell((a+b)/2,[np.linalg.norm(b-a)*.53,thick,thick],col,kind,np.stack([axis,q,np.cross(axis,q)],1))

    def lathe(self,x,z,profile,col,kind='ceramic'):
        # Each profile segment is an analytic truncated conical surface.
        for (y0,r0),(y1,r1) in zip(profile,profile[1:]):
            r=max(r0,r1)
            reg=self.region(v([x-r,y0,z-r]),v([x+r,y1,z+r]))
            if reg is None:
                continue
            d=RAYS[reg]
            dx,dy,dz=d[...,0],d[...,1],d[...,2]
            ox,oy,oz=CAM-v([x,y0,z]); k=(r1-r0)/(y1-y0)
            rr=r0+oy*k
            a=dx*dx+dz*dz-(dy*k)**2
            a=np.where(np.abs(a)<1e-7,1e-7,a)
            b=ox*dx+oz*dz-rr*dy*k
            disc=b*b-a*(ox*ox+oz*oz-rr*rr)
            q=np.sqrt(np.maximum(0,disc))
            roots=[(-b-q)/a,(-b+q)/a]
            t=np.full(a.shape,np.inf,dtype='f')
            for root in roots:
                y=oy+dy*root
                t=np.minimum(t,np.where((disc>0)&(root>0)&(y>=0)&(y<=y1-y0),root,np.inf))
            self.paint(reg,t,lambda p,_: np.stack((p[:,0]-x,-k*(r0+(p[:,1]-y0)*k),p[:,2]-z),1),col,kind)

    def box(self,low,high,col,kind=''):
        lo,hi=v(low),v(high)
        reg=self.region(lo,hi)
        if reg is None:
            return
        d=RAYS[reg]
        inv=1/np.where(np.abs(d)<1e-8,1e-8,d)
        a,b=(lo-CAM)*inv,(hi-CAM)*inv
        hit=np.minimum(a,b)
        t=hit.max(-1)
        axis=hit.argmax(-1)
        t=np.where(np.maximum(a,b).min(-1)>=t,t,np.inf)
        self.paint(reg,t,lambda _,m: -np.sign(d[m])*np.eye(3,dtype='f')[axis[m]],col,kind)

    def image(self):
        return Image.fromarray(self.pix)


def props(depth):
    p=Layer(depth)
    for x,y,z,w,h,length,col in [(-2.02,.027,2.6,1.45,.11,.89,[122,84,61]),(-2.08,.178,2.67,1.28,.105,.76,[84,108,103])]:
        p.box([x,y,z],[x+w,y+h,z+length],[224,212,182],'paper')
        for level in [y-.026,y+h]:
            p.box([x-.041,level,z-.047],[x+w+.04,level+.026,z+length+.038],col,'linen')
        p.box([x-.045,y-.018,z-.048],[x-.011,y+h+.021,z+length+.039],col,'linen')
        p.box([x+.23,y+h+.027,z+.17],[x+.66,y+h+.028,z+.21],[165,152,116])
        p.box([x+.28,y+h+.029,z+.23],[x+.61,y+h+.030,z+.24],[176,161,123])
    x,z=1.63,3.2
    p.ell((x,.042,z),(.50,.042,.36),[173,174,150],'ceramic')
    p.lathe(x,z,[(.07,.19),(.10,.251),(.16,.31),(.27,.343),(.42,.355),(.432,.354),(.444,.332)],[213,187,139])
    p.ell((x,.423,z),(.333,.008,.332),[103,71,47],'ceramic')
    ring=[(x+.326+.205*math.sin(a),.255+.148*math.cos(a),z) for a in np.linspace(0,np.pi,13)]
    for a,b in zip(ring,ring[1:]):
        a,b=v(a),v(b)
        p.segment(a-(b-a)*.65,b+(b-a)*.65,.033,[201,180,138],'ceramic')
    for i in range(5):
        x=1.05+i*.13; z=1.35+.24*math.sin(i)
        p.ell((x,.016,z),(.083,.016,.045),[153+i*9,117+i*4,67],'petal')
    return p.image()


def blossom(p, center, size, color, facing):
    c=v(center); n=unit(v(facing)); u=unit(np.cross(n,v([0,1,0]))); w=np.cross(n,u)
    col=v(color)
    for ring,(count,radial,long,wide,relief) in enumerate([(8,.42,.38,.248,.01),(11,.33,.32,.194,.118),(9,.215,.259,.135,.172),(7,.124,.175,.112,.229)]):
        for j in range(count):
            ang=(j+.43*ring)*math.tau/count+RNG.uniform(-.09,.09)
            r=u*np.cos(ang)+w*np.sin(ang)
            tang=np.cross(n,r)
            axis=unit(r + n*RNG.uniform(-.40,.07))
            p.ell(c+size*(r*radial+n*(relief+RNG.uniform(-.047,.042))),
                  [size*long*RNG.uniform(.82,1.19),size*wide*RNG.uniform(.87,1.14),size*(.091-.01*ring)],
                  np.clip(col + RNG.uniform(-24,18)+ring*4,0,255),'petal',np.stack([axis,tang,np.cross(axis,tang)],1))
    p.ell(c+n*size*.257,[size*.135,size*.135,size*.073],np.maximum(col*.73,[128,87,43]),'petal',np.stack([u,w,n],1))
    for j in range(18):
        ang=j*2.39996
        r=size*.115*math.sqrt(j/18)
        q=c+n*size*(.329-r*.13)+r*(u*np.cos(ang)+w*np.sin(ang))
        p.ell(q,[size*.014,size*.013,size*.012],[208,158+int(RNG.integers(-14,18)),63],'petal')


def subject(depth):
    p=Layer(depth)
    profile=[(.015,.286),(.04,.313),(.095,.34),(.18,.384),(.31,.418),(.48,.427),(.59,.41),(.69,.371),(.76,.309),(.80,.249),(.84,.205),(.89,.184),(.96,.181),(1.035,.19),(1.056,.215),(1.086,.213),(1.101,.188)]
    p.lathe(0,2.68,profile,[91,149,142])
    p.ell((0,1.078,2.68),(.177,.017,.175),[41,64,56],'ceramic')
    flowers=[((-.59,1.41,2.66),.234,[237,206,143],[-.48,.30,-1]),
             ((-.29,1.80,2.64),.303,[237,157,124],[-.15,.41,-1]),
             ((.377,1.60,2.79),.284,[235,194,156],[.34,.29,-1]),
             ((.095,1.468,2.42),.275,[211,112,91],[.03,.10,-1]),
             ((.47,1.26,2.89),.149,[229,174,125],[.61,.15,-1])]
    green=[75,115,80]
    for i,(loc,size,col,face) in enumerate(flowers):
        end=v(loc); mid=(v([0,1.06,2.65])+end)/2
        mid[0]-=.033*(i%2); mid[2]+=.035
        p.segment([.022*(i-2),1.055,2.67],mid,.014,green)
        p.segment(mid,end,.013,green)
        for k in range(2):
            twig=mid+(end-mid)*(k*.33-.13)
            tip=twig+v([(-1 if (i+k)%2==0 else 1)*(.23+.084*k),.133-.09*k,.022])
            vec=tip-twig; a=unit(vec); b=unit(np.cross(v([.04,.58,-1]),a))
            p.ell(twig+vec*.60,[np.linalg.norm(vec)*.56,.058-.011*k,.014],[80+7*i,126+4*i,84+4*k],'petal',np.stack([a,b,np.cross(a,b)],1))
            p.segment(twig,tip,.004,[118,149,95])
    # Airy eucalyptus sprig balances the blossoms without cluttering the focal area.
    a=v([-.09,1.04,2.75]); b=v([.06,1.99,2.82]); p.segment(a,b,.013,[93,129,95])
    for i in range(7):
        twig=a+(b-a)*(.46+.076*i)
        tip=twig+v([(-1)**i*(.31-.026*i),.085,.095])
        p.segment(twig,tip,.006,[106,137,103]); axis=unit(tip-twig); m=unit(np.cross(v([0,.41,-1]),axis))
        p.ell((tip+twig)/2,[.171-.012*i,.051-.003*i,.016],[94,148,117],'petal',np.stack([axis,m,np.cross(axis,m)],1))
    for loc,size,col,face in flowers:
        blossom(p,loc,size,col,face)
    return p.image()


def annotate(frames,out):
    which=[14,50,200]
    rows=[('open','f/1.2  |  shallow focus'),('middle','f/4  |  medium focus'),('closed','f/16  |  deeper focus')]
    cell=(350,165); gutter=15; header=54; caption=29
    sheet=Image.new('RGB',(cell[0]*3+gutter*4,header+(cell[1]+gutter+caption)*3+gutter),'#e8efed')
    draw=ImageDraw.Draw(sheet)
    try:
        title=ImageFont.truetype('DejaVuSans.ttf',22); label=ImageFont.truetype('DejaVuSans.ttf',15)
    except OSError:
        title=ImageFont.load_default(size=22); label=ImageFont.load_default(size=15)
    draw.text((gutter,16),'WINDOW STILL LIFE   /   OFFLINE OPTICS STUDY',font=title,fill='#274743')
    for j,(dep,ap) in enumerate(rows):
        for i,focal in enumerate(which):
            x=gutter+i*(cell[0]+gutter); y=header+j*(cell[1]+gutter+caption)
            draw.text((x,y+1),f'{focal} mm   /   {ap}',font=label,fill='#274743')
            sheet.paste(frames[focal,dep].resize(cell,Image.Resampling.LANCZOS),(x,y+caption))
    out.parent.mkdir(parents=True,exist_ok=True)
    sheet.save(out)


def main():
    bg, depth=background()
    prop=props(depth)
    front=subject(depth)
    ASSETS.mkdir(parents=True,exist_ok=True)
    frames={}
    # Defocus measured in source pixels, on separate planes, not a full-frame filter.
    # The soft background grows with the long-lens crop; the foreground remains sharp.
    layer=prop.convert('RGBa')
    for dep,blur in zip(DEPTHS,(26,16,9,4,1.2)):
        # Filter premultiplied channels so blurred prop edges don't darken.
        pc=Image.merge('RGBA',layer.split()).filter(ImageFilter.GaussianBlur(blur*.39))
        pc=Image.merge('RGBa',pc.split()).convert('RGBA')
        merged=Image.alpha_composite(bg.filter(ImageFilter.GaussianBlur(blur)).convert('RGBA'),pc)
        merged=Image.alpha_composite(merged,front).convert('RGB')
        for focal,scale in zip(FOCALS,SCALES):
            cx,cy=W*.502,H*.485
            crop=(cx-W/(2*scale),cy-H/(2*scale),cx+W/(2*scale),cy+H/(2*scale))
            crop=tuple(round(q) for q in crop)
            frame=merged.resize(OUT,Image.Resampling.LANCZOS,box=(max(0,crop[0]),max(0,crop[1]),min(W,crop[2]),min(H,crop[3])))
            output=ASSETS/f'window_{focal}_{dep}.jpg'
            frame.save(output,quality=88,optimize=True,subsampling=0)
            if focal in (14,50,200) and dep in ('open','middle','closed'):
                with Image.open(output) as shipped:
                    frames[focal,dep]=shipped.copy()
    rows=[]
    for focal in FOCALS:
        files=','.join(f"require('./window_{focal}_{dep}.jpg')" for dep in DEPTHS)
        rows.append(f'  {focal}: [{files}],')
    (ASSETS/'frames.js').write_text('// Generated by mobile/tools/bake-lens-preview.py; static Metro assets.\nexport const lensPreviewFrames={\n'+'\n'.join(rows)+'\n};\n',encoding='utf-8')
    annotate(frames, ROOT/'tools/lens-preview/contact-sheet.jpg')
    print(f'{len(FOCALS)*len(DEPTHS)} frames: {sum(p.stat().st_size for p in ASSETS.glob("window_*.jpg")):,} bytes')


if __name__=='__main__':
    main()
