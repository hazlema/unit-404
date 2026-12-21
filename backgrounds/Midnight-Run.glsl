// Midnight Run   /   unit 404
// Window lights and the roadside strips take their energy from the voice.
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
}
