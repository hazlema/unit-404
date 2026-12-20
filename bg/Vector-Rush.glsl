// Vector Rush   /   unit 404
// The tunnel banks and accelerates with phase. Each syllable heats up the rails.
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
}
