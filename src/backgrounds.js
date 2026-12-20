// Background shader library. Each pattern is a GLSL function:
//   vec3 bg(vec2 p, float t, float lvl, vec3 a, vec3 b)
// p   : centered coords, y in [-1, 1], x scaled by aspect ratio
// t   : time (speeds up while the robot is talking)
// lvl : current voice loudness 0..1
// a, b: palette colors (dark, bright)
// Helpers available: line(v, w), rot(angle), hash(vec2)

// Add new ones at the end, here and in PALETTES: settings and clips remember them by position.
export const PATTERNS = [
  { id: 'sunburst', name: 'Sunburst', glsl: `
vec3 bg(vec2 p, float t, float lvl, vec3 a, vec3 b) {
  vec2 q = rot(t * .4) * p;
  float k = atan(q.y, q.x) / 6.28318 * 28.;
  return mix(a, b, line(k, .12) * smoothstep(0., .35, length(p)));
}` },
  { id: 'tunnel', name: 'Grid tunnel', glsl: `
vec3 bg(vec2 p, float t, float lvl, vec3 a, vec3 b) {
  vec2 q = rot(sin(t * .3) * .25) * p;
  float d = max(abs(q.x) * .5625, abs(q.y));
  float z = .35 / max(d, .02) + t * 1.6;
  float m = max(line(z, .06), line(atan(q.y, q.x) / 6.28318 * 16., .05)) * smoothstep(.02, .25, d);
  return mix(a, b, m);
}` },
  { id: 'squares', name: 'Nested squares', glsl: `
vec3 bg(vec2 p, float t, float lvl, vec3 a, vec3 b) {
  float m = 0.;
  for (int i = 0; i < 3; i++) {
    float fi = float(i);
    vec2 q = rot(t * (.25 + fi * .17) * (mod(fi, 2.) * 2. - 1.)) * p;
    float d = max(abs(q.x), abs(q.y));
    m = max(m, line(d * 4. - t * .8 + fi * .33, .07));
  }
  return mix(a, b, m);
}` },
  { id: 'lattice', name: 'Sliding lattice', glsl: `
vec3 bg(vec2 p, float t, float lvl, vec3 a, vec3 b) {
  vec2 q = rot(.6 + sin(t * .2) * .3) * p * 3.;
  return mix(a, b, max(line(q.x + t, .08), line(q.y * .5 - t * .7, .06) * .7));
}` },
  { id: 'plasma', name: 'Plasma contours', glsl: `
vec3 bg(vec2 p, float t, float lvl, vec3 a, vec3 b) {
  float v = sin(p.x * 3. + t) + sin(p.y * 4. - t * 1.3) + sin((p.x + p.y) * 3. + t * .7) + sin(length(p) * 5. - t * 2.);
  return mix(a, b, line(v * 1.5, .15) * .95) + b * .08 * sin(v);
}` },
  { id: 'warp', name: 'Warp streaks', glsl: `
vec3 bg(vec2 p, float t, float lvl, vec3 a, vec3 b) {
  float ang = atan(p.y, p.x) / 6.28318 * 90.;
  float id = floor(ang);
  float h = hash(vec2(id, 1.));
  float z = fract(h * 7. + t * (.25 + h * .5));
  float r = length(p);
  float m = smoothstep(.12 + z * .5, 0., abs(r - z * 2.2)) * step(.45, hash(vec2(id, 3.))) * line(ang, .3);
  return mix(a, b, m) + b * .06 * (1. - r);
}` },
  { id: 'floor', name: 'Grid floor', glsl: `
vec3 bg(vec2 p, float t, float lvl, vec3 a, vec3 b) {
  float y = p.y + .15;
  if (y < 0.) {
    float z = .4 / max(-y, .02);
    float m = max(line(z * 1.5 - t * 2., .05), line(p.x * z * 1.2, .04)) * smoothstep(.01, .2, -y);
    return mix(a, b, m);
  }
  return mix(a, b, line(y * 9. - t * .4, .05) * (1. - y) * .5);
}` },
  { id: 'rings', name: 'Rings', glsl: `
vec3 bg(vec2 p, float t, float lvl, vec3 a, vec3 b) {
  float m = line(length(p) * 5. - t * 1.5, .1) + line(atan(p.y, p.x) / 6.28318 * 8. + t * .2, .04) * .5;
  return mix(a, b, min(1., m));
}` },
  { id: 'checker', name: 'Twisted checker', glsl: `
vec3 bg(vec2 p, float t, float lvl, vec3 a, vec3 b) {
  vec2 q = rot(t * .2 + length(p) * .6) * p * 3.;
  float m = step(0., sin(q.x * 3.14159) * sin(q.y * 3.14159));
  return mix(a, mix(a, b, .55), m);
}` },
  // From here on they bring their own colors: the palette only shows in the flash of a cut.
  // The skyline moves with the voice.
  { id: 'synthwave', name: 'Synthwave sunset', glsl: `
vec3 bg(vec2 p, float t, float lvl, vec3 a, vec3 b) {
  vec3 neon = vec3(.06, .874, .946);
  vec3 dark = vec3(.061, .054, .20);
  vec3 warm = vec3(.97, .146, .53);
  float y = p.y + .39;
  float light = exp(-2.15 * abs(y));
  vec3 c = mix(dark, vec3(.335, .133, .55), light);
  vec2 cell = p * vec2(24., 24.);
  float star = hash(floor(cell));
  float dot1 = 1. - smoothstep(.0, .085, length(fract(cell) - .5));
  c += vec3(.56, .72, .98) * dot1 * step(.932, star) * (.8 + .2 * cos(t * 3. + star * 150.));
  float d = length(vec2(p.x * .93, y - .19));
  c += exp(-12. * abs(d - .994)) * warm * .33;
  if (d < .99) {
    c = mix(warm, vec3(1., .61, .24), smoothstep(.08, 1.5, y));
    c = mix(c, vec3(.21, .072, .39), step(fract(y * 11.0 - t * .23), clamp(.78 - y, 0., .85)));
  }
  float area = abs(p.x) * 7.6;
  float row = floor(area);
  float hh = .075 + .25 * hash(vec2(row, 85.)) + .33 * lvl * abs(sin(row * 23. + t * 3.5)) + .05 * sin(row + t);
  if (y < hh && y > 0.) {
    float meter = step(fract(area), .88) * step(fract(y * 27.), .81);
    c = mix(c, mix(vec3(.11, .156, .445), neon, .55 * smoothstep(-.1, .42, y)), meter * .99);
  }
  if (y < .0) {
    float z = 1. / (.08 - y);
    float track = max(line(p.x * z * 2.8, .042), line(z * 1.17 + t * .92, .047)) * smoothstep(.0, .12, -y);
    c = mix(dark, neon * .8, track * .76);
  }
  c += exp(-48. * abs(y)) * vec3(.42, .55, .64);
  return c;
}` },
  // The curtains brighten on vowels. The mountain and tree silhouettes are reflected in the lake.
  { id: 'aurora', name: 'Aurora Lake', glsl: `
float lakeNoise(float s) {
  float i=floor(s),f=fract(s);
  return mix(hash(vec2(i,3.1)),hash(vec2(i+1.,3.1)),f*f*(3.-2.*f));
}
vec3 bg(vec2 p, float t, float lvl, vec3 a, vec3 b) {
  p=floor(p*255.)/255.;
  vec3 mint=vec3(.11,1.,.76), lilac=vec3(.40,.18,.82), night=vec3(.019,.037,.145);
  float h=p.y+.35;
  float ripple=sin(267.*h+t*3.3+sin(47.*h))*sin(37.*h+t);
  float r=step(h,0.);
  float x=p.x+r*(ripple*.022+.017*sin(121.*h+t*3.));
  float y=abs(h)*(1.+r*.5)+r*ripple*.024;
  vec3 c=mix(vec3(.6,.39,.73),night,smoothstep(0.,1.15,y));
  vec2 stars=vec2(x,y)*23.;
  float lum=hash(floor(stars));
  vec2 q=abs(fract(stars)-.5);
  c+=vec3(.79,.96,1.)*step(.925,lum)*(1.-smoothstep(.015,.082,length(q)))*(.72+.27*sin(t*4.+lum*256.));
  if(lum>.992) c+=vec3(.48,.87,.99)*exp(-29.*min(q.x,q.y)-7.*max(q.x,q.y));
  for(int i=0;i<3;i++){
    float k=float(i);
    float xx=x+t*(.17+.04*k)+k*8.;
    float band=.58+.21*k+.15*sin(2.8*xx+.5*t)+.09*cos(xx*4.8)+.026*sin(xx*9.3-t);
    float d=y-band;
    float curtain=(.45+.4*lakeNoise(xx*11.)+.24*lakeNoise(xx*57.));
    float g=smoothstep(-.024,.055,d)*exp(-max(0.,d)*5.);
    vec3 hue=mix(mint,lilac,.49+.43*sin(x*2.+k*3.1+t*.41));
    c+=hue*(g+.16*exp(-abs(d)*15.))*curtain*(.67+lvl*.69);
  }
  vec2 moon=vec2(x+1.16,y-.99);
  c+=vec3(.15,.45,.65)*exp(-length(moon)*9.);
  if(length(moon)<.139 && length(moon-vec2(.044,.046))>.120)c=vec3(.98,.98,.85);
  for(int i=0;i<3;i++){
    float k=float(i);
    float aX=x+.02*t*(k+.4)+k*12.;
    float ridge=.089+.065*(2.-k)+.18*lakeNoise(aX*2.7)+.065*lakeNoise(aX*8.)+.034*lakeNoise(aX*24.);
    ridge-=.059*k;
    vec3 rock=mix(vec3(.16,.135,.387),vec3(.025,.036,.139),k*.5);
    if(y<ridge)c=rock;
    if(y<ridge && ridge-y<.039*(lakeNoise(x*21.+k)+.2) && k<.5)c=vec3(.53,.59,.88);
  }
  for(int i=0;i<2;i++){
    float k=float(i);
    float tr=(x+.046*t)*9.+.51*k;
    float size=.12+.12*hash(vec2(floor(tr),k))+.28*smoothstep(1.17,1.72,abs(x));
    float ty=y/size;
    float dx=abs(fract(tr)-.5);
    if(ty<1. && (dx<.58*(1.-ty)*(.53+.47*fract(ty*5.))||dx<.033))c=vec3(.012,.025,.086);
  }
  if(r>.5){
    c=c*vec3(.51,.72,.90)+vec3(.012,.045,.114);
    float caustic=sin(165.*h+3.*sin(13.*x+t)+t);
    c+=mint*max(0.,caustic-.61)*(.23+.34*ripple);
    c+=vec3(.39,.72,.79)*exp(-13.*abs(x+1.16))*step(.1,ripple);
  }
  return c+vec3(.34,.52,.85)*exp(-490.*abs(h));
}` },
  // Twin backlit moving-coil meters, signal traces and peak lamps.
  { id: 'dialtone', name: 'Dial Tone', glsl: `
float dtBox(vec2 p, vec2 size, float rad) {
  vec2 d=abs(p)-size+rad;
  return length(max(d,0.))+min(max(d.x,d.y),0.)-rad;
}
vec3 bg(vec2 p, float t, float lvl, vec3 a, vec3 b) {
  float side=sign(p.x);
  vec3 black=vec3(.016,.022,.028), amber=vec3(1.,.51,.12), green=vec3(.025,1.,.67), red=vec3(1.,.13,.04);
  float x=abs(p.x);
  float v=clamp(lvl*(1.28+side*.19)+.035+.033*cos(t*3.6+side),.0,1.);
  vec3 c=black+vec3(.02,.08,.085)*(.9-p.y*.32);
  float grid=max(line(p.x*7.,.04),line(p.y*7.,.04));
  c+=grid*green*.098;
  float w=p.x*8.-t*5.;
  float wave=(.025+.22*v)*(.84*sin(w)+.29*cos(3.*w+.64*t)+.21*sin(w*6.2));
  float d=abs(wave-p.y+.46);
  c+=green*(exp(-36.*d)*.88+exp(-8.*d)*.27);
  c+=vec3(.67,1.,.91)*exp(-160.*d);
  c+=green*.2*exp(-10.*abs(wave*.6-p.y+.46));
  vec2 q=vec2(p.x-1.15*side,p.y+.18);
  float frame=dtBox(q,vec2(.511,.397),.066);
  if(frame<.0){
    c=vec3(.05,.058,.073)+.035*sin(148.*q.y)+vec3(.16,.17,.15)*max(0.,q.y+.2);
    if(frame>-.009)c=vec3(.48,.48,.43);
    if(abs(q.x)>.445 && abs(q.y)>.334){
      vec2 e=abs(q)-vec2(.46,.348);
      if(length(e)<.019)c=vec3(.62,.55,.42)*step(.003,abs(e.x+e.y));
    }
    float dial=dtBox(q,vec2(.443,.287),.025);
    if(dial<.022)c=black;
    if(dial<.0){
      c=mix(vec3(1.,.57,.21),vec3(1.,.92,.66),1.-length(q)*1.44);
      c*=.82+.18*smoothstep(.0,.04,-dial);
      vec2 s=q+vec2(.0,.239);
      float r=length(s),th=atan(s.x,s.y);
      vec3 mark=mix(black,vec3(.79,.08,.01),step(.42,th));
      if(abs(th)<.91) {
        if(abs(r-.408)<.006)c=mark;
        if(r>.403 && r<.47 && line(th*5.6+.5,.067)>.2)c=mark;
        if(r>.408 && r<.438 && line(th*22.4+.5,.136)>.2)c=mark;
        if(r>.36 && r<.394 && th>.42)c=mark;
      }
      float needle=abs(th+.826-v*1.63)*r;
      if(needle<.009 && r<.45)c=vec3(.85,.10,.018);
      if(r<.068)c=black;
      if(r<.037)c=vec3(.54,.31,.16);
      c+=vec3(.085,.08,.04)*smoothstep(.02,.13,q.y);
    }
  }
  float dy=p.y+.75;
  if(abs(dy)<.087){
    float col=floor((q.x+.5)*25.);
    if(col>=0. && col<25.){
      vec3 lamp=col<17.?green:col<21.?amber:red;
      float lit=step(col,23.*v+.2);
      float bar=dtBox(vec2(fract((q.x+.5)*25.)-.5,dy*7.),vec2(.37,.46),.08);
      c=black+lamp*(.072+.99*lit)*(1.-smoothstep(-.04,.03,bar));
    }
  }
  c+=green*.06*exp(-12.*abs(dy));
  return c;
}` },
  // Window lights and the roadside strips take their energy from the voice.
  { id: 'midnight', name: 'Midnight Run', glsl: `
vec3 bg(vec2 p, float t, float lvl, vec3 a, vec3 b) {
  vec3 violet = vec3(.62,.12,.93), pink = vec3(1.,.09,.41), ice = vec3(.075,.88,1.);
  vec3 ink = vec3(.022,.026,.114);
  float h = p.y+.15;
  float x = abs(p.x);
  float z = 1./max(.08,abs(h));
  float road = step(h,0.);
  float streak = sin(p.y*401.+t*9.+sin(p.y*152.)*3.)*.006;
  float sky = abs(h) * (1.-road*.27);
  float xx = p.x+road*(streak+sin(131.*p.y)*.006)*x;
  vec3 c = mix(ink,vec3(.59,.09,.49),exp(-2.7*sky));
  c += vec3(.46,.14,.38)*exp(-2.6*sky-1.4*x);
  float stars = hash(floor(p*38.));
  c += step(.974,stars)*(1.-smoothstep(.0,.077,length(fract(p*38.)-.5)))*vec3(.8,.7,1.);
  for(int layer=0;layer<3;layer++){
    float k=float(layer);
    float speed=t*(.25+.3*k);
    float col=xx*(6.6-1.32*k)+sign(xx)*(-speed+8.2*k);
    float id=floor(col);
    float r=hash(vec2(id,7.+k));
    float f=fract(col)-.5;
    float height=(.21+.67*r)*(.67+.34*min(1.,x))-.105*k;
    float w=.44+.052*cos(r*31.);
    float dy=sky-height;
    float glass=step(abs(f),w);
    vec3 neon=mix(ice,pink,step(.48,fract(r*78.)));
    if(abs(f)<.017 && dy>0. && dy<.12 && r>.45){
      c=ink;
      if(dy>.10)c=pink*(.75+.24*cos(6.*t+id));
    }
    if(glass>.5 && dy<0.) {
      c=ink+vec3(.13,.04,.22)*(1.-k*.47);
      c+=vec3(.03,.01,.064)*step(.18,f);
      vec2 windows = vec2(col*(5.+k),dy*36.);
      float lit=hash(floor(windows)+k*4.8);
      float lamps=step(.59,lit)*step(.32,fract(windows.x))*step(.46,fract(windows.y));
      c+=mix(neon,vec3(1.,.76,.53),step(.84,lit))*lamps*(.31+.16*k+.45*lvl);
      if(r>.30 && abs(f+.36)<.026 && dy>-.29)c=neon;
      if(abs(dy)<.008)c=neon*(.8+.28*lvl);
      if(r<.37 && dy>-.16 && abs(f)<.33) {
        c=mix(c,neon,step(.45,fract(dy*39.)));
      }
    }
    if(abs(dy)<.045)c+=neon*exp(-105.*abs(dy))*.25;
  }
  if(road>.5) {
    float u=x*z;
    float d=fract(z*.46-t*2.3);
    float sh=.45+.20*cos(630.*p.y+streak*326.);
    c=c*sh + ink + violet*.08;
    c+=vec3(.72,.035,.22)*exp(-3.8*abs(u-2.05))*(.51+sh);
    c+=ice*.58*exp(-6.*abs(u-3.35))*(.45+sh);
    c+=ice*exp(-54.*abs(u-3.35))*(.7+lvl);
    c+=pink*(1.-smoothstep(.03,.06,abs(u-2.13)))*step(.49,d);
    c+=vec3(.94,.76,.89)*step(.58,d)*(1.-smoothstep(.02,.04,abs(u-1.07)));
    c+=violet*.13*step(.95,d)*smoothstep(.1,.5,-h);
  }
  c+=vec3(.86,.18,.43)*exp(-51.*abs(h));
  for(int i=0;i<2;i++){
    float k=float(i);
    float time=t*(1.84+k*.92);
    vec2 rain=vec2((p.x-.28*p.y)*16.+48.*k,p.y*3.+time);
    float r=hash(floor(rain));
    c+=vec3(.33,.55,.82)*(1.-smoothstep(.0,.032,abs(fract(rain.x)-r)))*step(.62,r)*smoothstep(.4,.98,fract(rain.y))*(.36+k*.31);
  }
  return c;
}` },
  // The tunnel banks and accelerates with phase. Each syllable heats up the rails.
  { id: 'vector', name: 'Vector Rush', glsl: `
vec3 bg(vec2 p, float t, float lvl, vec3 a, vec3 b) {
  vec3 orange=vec3(1.,.243,.033), lemon=vec3(1.,.84,.32);
  vec3 magenta=vec3(1.,.035,.43), blue=vec3(.245,.136,1.);
  vec3 c=vec3(.041,.015,.135);
  vec2 q=rot(.18*sin(t*.74))*p;
  float radius=max(.035,length(q));
  float theta=atan(q.y,q.x);
  float beam=theta*4./3.14159265;
  float octagon=cos((fract(beam+.5)-.5)*.785398)*radius;
  float z=1.54/octagon;
  float ride=z+t*1.34;
  float row=floor(ride);
  float u=fract(ride);
  float span=abs(u-.5);
  float ray=abs(fract(beam)-.5);
  float bank=fract(row*.25);
  vec3 hot=mix(magenta,orange,step(.5,bank));
  vec3 color=mix(blue,hot,.5+.5*cos(row*2.04));
  float light=.5+lvl*.72;
  float focus=smoothstep(.32,1.16,radius);
  c+=mix(blue,magenta,.5+.5*sin(theta*4.))*.26*(1.-span);
  c+=blue*exp(-17.*ray)*.48;
  c+=magenta*exp(-113.*ray)*.58;
  float gate=span/max(z,1.);
  c+=color*(exp(-19.*gate)*.24+exp(-75.*gate)*1.14)*(.55+focus*.7);
  c+=lemon*exp(-258.*gate)*light;
  float inset=abs(u-.70)/max(1.,z);
  c+=color*exp(-220.*inset)*.83;
  float id=floor(beam*9.);
  float lane=abs(fract(beam*9.)-.5);
  float speed=hash(vec2(id,7.));
  float streak=fract(z*.19+t*(1.17+.8*speed)+speed*5.);
  if(speed>.44) {
    float e=smoothstep(.5,.97,streak)*exp(-11.*lane)*focus;
    c+=mix(orange,lemon,speed)*e*(1.8+lvl);
  }
  float strip=abs(fract(beam+.5)-.5);
  if(strip<.27 && strip>.196) {
    float tick=fract(ride*8.);
    c+=mix(magenta,orange,lvl)*(.34+.94*lvl)*smoothstep(.32,.41,tick)*focus;
  }
  c+=vec3(.32,.025,.036)*exp(-abs(radius-.84)*4.)*light;
  return c*(.37+.65*focus);
}` },
  // Words type themselves in at the bottom and scroll out of memory at the top. When the host speaks, lines of
  // attention reach from behind its head to the words that matter.
  { id: 'context', name: 'Context Window', glsl: `
float edge(float i, float row) { return i + .56 * (hash(vec2(i, row)) - .5); }
float middle(float i, float row) { return .5 * (edge(i, row) + edge(i + 1., row)); }
float ending(float row) { float h = hash(vec2(row, 5.)); return h < .34 ? 4.6 + h * 24. : 99.; }
vec3 ink(float n) {
  return n < .42 ? vec3(.93, .47, .31) : n < .64 ? vec3(1., .72, .36) : n < .82 ? vec3(.97, .87, .74) : n < .92 ? vec3(.89, .42, .50) : vec3(.36, .78, .70);
}
vec3 bg(vec2 p, float t, float lvl, vec3 a, vec3 b) {
  const float H = .205, W = .56;
  vec2 head = vec2(0., .2);
  vec2 q = p * (1. + .035 * dot(p, p));
  float far = length((p - head) * vec2(.75, 1.));
  vec3 c = mix(vec3(.105, .075, .20), vec3(.022, .022, .07), smoothstep(.1, 1.7, far));
  c += vec3(.46, .16, .22) * exp(-2.8 * far) * (.3 + .6 * lvl);
  float s = t * .34 + 40.;
  float down = s - (q.y + 1.12) / H, row = floor(down), age = s - row - .5;
  float x = q.x / W + 9., i = floor(x);
  i += step(edge(i + 1., row), x) - step(x, edge(i, row));
  float l = edge(i, row), r = edge(i + 1., row), n = hash(vec2(i, row + 7.));
  float typed = (age - .5) * 9.4 + 4.6, last = ending(row);
  float memory = smoothstep(11.5, 4.5, age);
  vec2 cell = vec2((x - l) * W, (fract(down) - .5) * H);
  float wide = (r - l) * W - .022;
  vec2 d = abs(vec2(cell.x - .011 - wide * .5, cell.y)) - vec2(wide * .5, H * .37) + .016;
  float box = length(max(d, 0.)) + min(max(d.x, d.y), 0.) - .016;
  float lit = 0., beam = 0.;
  for (int k = 0; k < 6; k++) {
    float f = float(k), side = mod(f, 2.) * 2. - 1.;
    float beat = t * .55 + f * .37, id = floor(beat), w = fract(beat);
    float on = smoothstep(0., .12, w) * smoothstep(1., .72, w) * (.16 + 1.25 * lvl);
    float from = s + (.5 - w) / .55 * .34;
    float tr = floor(from) - 3. - floor(hash(vec2(id, f + 3.)) * 6.);
    float ti = floor(9. + side * (1.6 + 1.2 * hash(vec2(id, f + 11.))));
    on *= step(ti, ending(tr) - 1.);
    vec2 to = vec2((middle(ti, tr) - 9.) * W, (s - tr - .5) * H - 1.12);
    lit = max(lit, on * step(abs(ti - i) + abs(tr - row), .5));
    float u = clamp((q.x - head.x) / (to.x - head.x), 0., 1.);
    float arch = mix(head.y, to.y, u) + .34 * u * (1. - u) * (hash(vec2(id, f)) * 3. - .8);
    float slope = (to.y - head.y + .34 * (1. - 2. * u)) / (to.x - head.x);
    float gap = abs(q.y - arch) / sqrt(1. + slope * slope) + 9. * max(0., (q.x - to.x) * side) + 9. * max(0., -q.x * side);
    beam += on * (exp(-210. * gap) + .22 * exp(-26. * gap)) * smoothstep(.0, .5, u) * (.75 + .5 * sin(u * 26. - t * 9.));
  }
  vec3 hue = ink(n);
  if (x < typed && age > 0. && i < last - .5) {
    float body = smoothstep(.004, -.004, box), rim = smoothstep(.007, .0, abs(box));
    c = mix(c, mix(c, hue, .085 + .34 * lit), body * memory);
    c += hue * rim * memory * lit * .9;
    vec2 g = vec2((cell.x - .036) / .0165, cell.y / .0185 + 2.5);
    float letter = floor(g.x / 4.), room = floor((wide - .034) / .066);
    vec2 px = floor(vec2(mod(g.x, 4.), g.y));
    if (letter >= 0. && letter < room && px.x < 3. && px.y >= 0. && px.y < 5.) {
      float bit = step(.45, hash(vec2(px.x + letter * 5. + i * 31., px.y + row * 17.)));
      vec2 dot2 = abs(fract(g) - .5);
      c += hue * bit * step(max(dot2.x, dot2.y), .44) * memory * (.44 + 1. * lit);
    }
  }
  if (age > 0. && abs(x - min(typed, edge(last, row)) - .07) < .035 && abs(cell.y) < H * .31 && typed < 14.) c = vec3(1., .86, .66) * (.75 + .35 * lvl);
  c += vec3(1., .62, .34) * beam;
  return c;
}` },
];

export const PALETTES = [
  { name: 'Teal signal', a: '#0c1b2e', b: '#2bd3c4' },
  { name: 'Tomato', a: '#2a0d1e', b: '#ff5a36' },
  { name: 'Lime', a: '#0f2412', b: '#c8f169' },
  { name: 'Amber', a: '#251a05', b: '#ffc43d' },
  { name: 'Sky', a: '#160a2c', b: '#58b7ff' },
  { name: 'Bubblegum', a: '#2b0b0b', b: '#ff8fb1' },
  { name: 'Rust', a: '#06221f', b: '#ff6b3d' },
  { name: 'Newsprint', a: '#1e1e1e', b: '#e8e1d4' },
];

export const CUSTOM_TEMPLATE = `// Write your own background. Must define:
//   vec3 bg(vec2 p, float t, float lvl, vec3 a, vec3 b)
// p: centered coords (y -1..1), t: time, lvl: voice loudness 0..1
// a, b: palette colors. Helpers: line(v, w), rot(angle), hash(vec2)
vec3 bg(vec2 p, float t, float lvl, vec3 a, vec3 b) {
  float r = length(p) * (1. + lvl * .6);
  float spokes = line(atan(p.y, p.x) / 6.28318 * 12. + t * .3, .06);
  float rings = line(r * 6. - t * 2., .08);
  return mix(a, b, max(spokes, rings) * smoothstep(.05, .4, r));
}
`;
