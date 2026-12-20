// Dial Tone   /   unit 404
// Twin backlit moving-coil meters, signal traces and peak lamps.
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
}
