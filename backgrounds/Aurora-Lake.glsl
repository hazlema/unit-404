// Aurora Lake   /   unit 404
// The curtains brighten on vowels. The mountain and tree silhouettes are reflected in the lake.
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
}
