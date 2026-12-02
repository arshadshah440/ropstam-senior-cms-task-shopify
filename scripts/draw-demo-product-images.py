"""Draws the placeholder product images in docs/demo-store (demo store only)."""
from PIL import Image, ImageDraw, ImageFilter, ImageFont
import math
S=2048; K=2  # supersample
W=S*K
def canvas(top,bottom):
    im=Image.new('RGB',(W,W),top); d=ImageDraw.Draw(im)
    for y in range(W):
        t=y/W; c=tuple(int(top[i]*(1-t)+bottom[i]*t) for i in range(3)); d.line([(0,y),(W,y)],fill=c)
    return im
def shadow(im, box, radius=60*K, opacity=90):
    sh=Image.new('L',(W,W),0); d=ImageDraw.Draw(sh)
    d.ellipse(box,fill=opacity); sh=sh.filter(ImageFilter.GaussianBlur(radius))
    dark=Image.new('RGB',(W,W),(20,30,45)); im.paste(dark,(0,0),sh)
def rrect(d,box,r,fill,outline=None,width=0): d.rounded_rectangle(box,r,fill=fill,outline=outline,width=width)
def font(sz,w='Bold'): return ImageFont.truetype(f'/usr/share/fonts/opentype/inter/Inter-{w}.otf',sz*K)
def finish(im,name): im.resize((S,S),Image.LANCZOS).save(name,quality=90)
cx=W//2

# 1 Board wax
im=canvas((236,242,248),(205,218,232)); shadow(im,(cx-620*K,1380*K,cx+620*K,1520*K))
d=ImageDraw.Draw(im)
rrect(d,(cx-560*K,820*K,cx+560*K,1440*K),90*K,(24,52,92))
rrect(d,(cx-560*K,820*K,cx+560*K,960*K),90*K,(52,96,156))
d.rectangle((cx-560*K,890*K,cx+560*K,960*K),fill=(52,96,156))
rrect(d,(cx-420*K,1030*K,cx+420*K,1330*K),40*K,(238,244,250))
d.text((cx,1135*K),"COLD",font=font(120),fill=(24,52,92),anchor='mm')
d.text((cx,1250*K),"-8°C  AND BELOW",font=font(54,'Medium'),fill=(70,100,140),anchor='mm')
finish(im,'cold-snow-board-wax.jpg')

# 2 Padded board bag
im=canvas((242,238,232),(222,214,204)); shadow(im,(cx-860*K,1560*K,cx+860*K,1700*K))
d=ImageDraw.Draw(im)
rrect(d,(cx-820*K,560*K,cx+820*K,1620*K),380*K,(36,38,44))
rrect(d,(cx-770*K,610*K,cx+770*K,1570*K),340*K,None,outline=(80,84,94),width=10*K)
# zipper
d.line([(cx-700*K,700*K),(cx+700*K,700*K)],fill=(150,154,162),width=12*K)
rrect(d,(cx+560*K,670*K,cx+640*K,760*K),12*K,(200,204,210))
# handle
rrect(d,(cx-260*K,980*K,cx+260*K,1110*K),60*K,(240,110,60))
d.text((cx,1360*K),"ROPSTAM",font=font(110),fill=(230,232,236),anchor='mm')
finish(im,'padded-board-bag.jpg')

# 3 Grip stomp pad
im=canvas((232,244,238),(204,226,214)); shadow(im,(cx-560*K,1460*K,cx+560*K,1600*K))
d=ImageDraw.Draw(im)
pts=[]
for i in range(6):
    a=math.pi/6+i*math.pi/3; pts.append((cx+560*K*math.cos(a), 1024*K+520*K*math.sin(a)))
d.polygon(pts,fill=(26,32,30))
for r in range(0,9):
    for c in range(0,9):
        x=cx-400*K+c*100*K; y=624*K+r*100*K
        if (x-cx)**2/(460*K)**2+(y-1024*K)**2/(420*K)**2<1:
            d.polygon([(x,y-30*K),(x+30*K,y),(x,y+30*K),(x-30*K,y)],fill=(242,186,48))
finish(im,'grip-stomp-pad.jpg')

# 4 Snowboard lock
im=canvas((240,240,244),(214,214,224)); shadow(im,(cx-460*K,1520*K,cx+460*K,1640*K))
d=ImageDraw.Draw(im)
d.arc((cx-720*K,420*K,cx+180*K,1320*K),start=150,end=40,fill=(214,40,52),width=48*K)
rrect(d,(cx-60*K,900*K,cx+460*K,1580*K),110*K,(40,44,52))
d.ellipse((cx+40*K,1000*K,cx+360*K,1320*K),fill=(70,76,88))
for i,a in enumerate(range(0,360,36)):
    x=cx+200*K+120*K*math.cos(math.radians(a)); y=1160*K+120*K*math.sin(math.radians(a))
    d.text((x,y),str(i),font=font(46),fill=(230,232,236),anchor='mm')
rrect(d,(cx+120*K,1400*K,cx+280*K,1480*K),30*K,(214,40,52))
finish(im,'snowboard-lock.jpg')

# 5 Minimal snowboard
im=canvas((236,240,246),(212,220,232)); shadow(im,(cx-300*K,1820*K,cx+300*K,1920*K))
d=ImageDraw.Draw(im)
bw=360*K; top=180*K; bot=1860*K
d.rounded_rectangle((cx-bw//2,top,cx+bw//2,bot),bw//2,fill=(248,248,250),outline=(30,34,40),width=14*K)
d.rectangle((cx-bw//2+7*K,880*K,cx+bw//2-7*K,1160*K),fill=(30,34,40))
d.text((cx,1020*K),"MIN",font=font(80),fill=(248,248,250),anchor='mm')
finish(im,'the-minimal-snowboard.jpg')
