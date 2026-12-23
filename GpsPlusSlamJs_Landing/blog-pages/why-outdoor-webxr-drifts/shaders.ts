// The shaders of the square. Lengths are metres, screen places are pixels.
//
// S0/V0 is the shadow map of the real square, S1/V1 the one of the virtual
// things. rect is the phone's centre and half size, rim its corner radius, its
// turn and the smear of a jolt. The alpha of the first pass says how far out
// of focus a pixel is.

import { BENCHES, PLINTH_WIDTH } from "./world";

const PLINTH_HALF = (PLINTH_WIDTH / 2 - 0.05).toFixed(2);
const BENCH_SHADE = BENCHES.map(
  ([x, y, turn]) =>
    `ao*=1.-.55*exp(-bx(P.xy,vec2(${x.toFixed(2)},${y.toFixed(2)}),vec2(.95,.2),${turn.toFixed(2)})*5.);`,
).join("\n    ");

/** Signed distance to the phone's outline, negative on its screen. */
const IN_PHONE = `float inPhone(){ vec2 d=gl_FragCoord.xy-rect.xy; float a=cos(rim.y),b=sin(rim.y);
  d=abs(vec2(a*d.x+b*d.y,-b*d.x+a*d.y))-rect.zw+rim.x;
  return length(max(d,0.))+min(max(d.x,d.y),0.)-rim.x; }`;

export const SCENE_VERTEX = `#version 300 es
layout(location=0) in vec3 p; layout(location=1) in vec3 n;
layout(location=2) in vec3 c; layout(location=3) in vec3 m;
uniform mat4 VP; uniform vec4 T; uniform vec3 Z;
out vec3 P; out vec3 N; out vec3 C; out vec3 U;
void main(){
  float a=cos(T.w), b=sin(T.w); vec3 q=p*vec3(Z.x,Z.y,Z.z);
  P=vec3(a*q.x-b*q.y+T.x, b*q.x+a*q.y+T.y, q.z+T.z);
  N=vec3(a*n.x-b*n.y, b*n.x+a*n.y, n.z); C=c; U=m;
  gl_Position=VP*vec4(P,1.);
}`;

export const SHADOW_FRAGMENT = `#version 300 es
precision mediump float; void main(){}`;

export const SCENE_FRAGMENT = `#version 300 es
precision highp float; precision highp sampler2DShadow;
in vec3 P; in vec3 N; in vec3 C; in vec3 U;
uniform sampler2DShadow S0; uniform sampler2DShadow S1;
uniform mat4 V0; uniform mat4 V1;
uniform vec3 sun; uniform vec3 eye; uniform vec4 rect; uniform vec3 rim;
uniform vec4 plain; uniform float virt;
out vec4 o;
float h1(vec2 q){ q=fract(q*vec2(123.34,456.21)); q+=dot(q,q+45.32); return fract(q.x*q.y); }
float ns(vec2 q){ vec2 i=floor(q),f=fract(q); f=f*f*(3.-2.*f);
  return mix(mix(h1(i),h1(i+vec2(1,0)),f.x),mix(h1(i+vec2(0,1)),h1(i+1.),f.x),f.y); }
float fbm(vec2 q){ return .5*ns(q)+.3*ns(q*2.1+7.)+.2*ns(q*4.3+3.); }
${IN_PHONE}
float pcf(sampler2DShadow s, mat4 m, float r, float bias){
  vec4 q=m*vec4(P+N*bias,1.); vec3 t=q.xyz*.5+.5;
  if(t.x<.01||t.y<.01||t.x>.99||t.y>.99) return 1.;
  float k=0.;
  for(int i=0;i<14;i++){ float f=float(i); float a=f*2.39996; float l=sqrt((f+.5)/14.)*r;
    k+=texture(s,vec3(t.xy+vec2(cos(a),sin(a))*l,t.z-.0012)); }
  return k/14.; }
float bx(vec2 p, vec2 c, vec2 h, float r){ p-=c; float a=cos(r),b=sin(r); p=vec2(a*p.x+b*p.y,-b*p.x+a*p.y);
  vec2 d=abs(p)-h; return length(max(d,0.)); }
vec3 skyAt(vec3 d){ float z=max(d.z,0.);
  vec3 c=mix(vec3(.93,.95,.96),vec3(.34,.56,.86),pow(z,.55));
  return c+vec3(1.,.85,.6)*pow(max(dot(d,sun),0.),12.)*.35; }
vec3 env(vec3 d){
  vec3 up=skyAt(d)*1.25;
  vec3 wall=vec3(.62,.56,.48)*(.75+.5*max(dot(normalize(d.xy+1e-4),normalize(-sun.xy)),0.));
  vec3 g=vec3(.5,.46,.4);
  vec3 c=mix(wall,up,smoothstep(.3,.42,d.z));
  c=mix(g,c,smoothstep(-.05,.02,d.z));
  return c+vec3(1.,.93,.82)*smoothstep(.985,.996,dot(d,sun))*9.; }
float finder(vec2 g, vec2 a){ vec2 d=abs(g-a-3.); float m=max(d.x,d.y);
  return m<1.6?1.:(m<2.6?0.:(m<3.6?1.:-1.)); }
void main(){
  float phone=inPhone();
  if(virt>.5 && phone>0.) discard;
  float d=length(eye-P);
  float coc=clamp((d-6.)/16.,0.,1.);
  if(plain.a>.5){ o=vec4(sqrt(plain.rgb),0.); return; }
  float mat=floor(U.x+.5); vec3 n=normalize(N); vec3 v=normalize(eye-P); vec3 c=C;
  float ao=1.;
  if(mat==5.){ o=vec4(sqrt(min(skyAt(normalize(P-eye)),1.)),1.); return; }
  if(mat==1.){
    vec2 q=P.xy/vec2(1.5,.75); q.x+=.5*mod(floor(q.y),2.);
    vec2 id=floor(q), f=fract(q)*vec2(1.5,.75);
    float w=fwidth(P.x)+fwidth(P.y);
    vec2 e=min(f,vec2(1.5,.75)-f); float j=1.-smoothstep(.006,.012+w,min(e.x,e.y));
    float near=1.-smoothstep(6.,26.,d);
    float t=h1(id+3.7);
    c*=mix(1.,.9+.2*t,mix(.35,1.,near));
    c=mix(c,c*vec3(1.05,.98,.9),h1(id+9.1)*.6);
    c*=1.+(fbm(P.xy*9.)-.5)*.16*near+(ns(P.xy*70.)-.5)*.12*(1.-smoothstep(2.,7.,d));
    c*=1.-j*.5*mix(.25,1.,near);
    ao*=1.-.62*exp(-bx(P.xy,vec2(0),vec2(${PLINTH_HALF}),0.)*4.2);
    ${BENCH_SHADE}
  } else if(mat==0.){
    float s=fbm(vec2(dot(P.xy,vec2(1.7,1.3)),P.z*16.)); c*=.9+.2*s;
    c*=1.+(ns(vec2(P.x+P.y,P.z)*60.)-.5)*.1*(1.-smoothstep(2.,8.,d));
    ao*=1.-.42*exp(-P.z*4.)*(1.-n.z);
  } else if(mat==2.){
    float fl=floor((P.z-4.2)/3.2); vec2 q=vec2(U.y,P.z-4.2-fl*3.2);
    float cell=2.35; float x=abs(fract(U.y/cell)*cell-cell*.5);
    vec3 glass=mix(vec3(.10,.13,.16),vec3(.36,.45,.54),clamp((P.z-4.)/9.,0.,1.))*(.8+.5*h1(vec2(floor(U.y/cell),fl)));
    if(P.z<4.2){
      float r=.78; float top=P.z>2.5?length(vec2(x,P.z-2.5)):x;
      float in_=1.-smoothstep(r-.03,r+.03,top);
      c=mix(c*.97,vec3(.10,.09,.08)*(1.+P.z*.3),in_);
      c*=1.-.25*smoothstep(.05,.0,abs(P.z-4.1));
    } else {
      float in_=(1.-smoothstep(.52,.55,x))*smoothstep(.42,.45,q.y)*(1.-smoothstep(2.32,2.35,q.y));
      float bar=max(1.-smoothstep(.02,.04,x),1.-smoothstep(.02,.04,abs(q.y-1.7)));
      vec3 g=mix(glass,vec3(.7,.68,.64),bar); g*=1.-.55*smoothstep(2.12,2.3,q.y);
      float sill=(1.-smoothstep(.62,.64,x))*smoothstep(.32,.34,q.y)*(1.-smoothstep(.42,.44,q.y));
      c=mix(c,g,in_); c*=1.+.18*sill;
    }
    ao*=.75+.25*smoothstep(0.,5.,P.z);
  } else if(mat==3.){
    vec2 e=(U.yz/.5)*1.2-.1; vec2 g=floor(e*21.); vec2 gc=g+.5; float b=step(.5,h1(g*.37+2.));
    float k=finder(gc,vec2(.5)); if(k<0.) k=finder(gc,vec2(14.5,.5)); if(k<0.) k=finder(gc,vec2(.5,14.5));
    if(k>=0.) b=k; else if((g.x<8.&&g.y<8.)||(g.x>12.&&g.y<8.)||(g.x<8.&&g.y>12.)) b=0.;
    if(e.x<0.||e.y<0.||e.x>1.||e.y>1.) b=0.;
    c=mix(vec3(.92),vec3(.02),b);
  }
  float sh=pcf(S0,V0,.0022,.03);
  if(phone<0.) sh*=pcf(S1,V1,virt>.5?.006:.012,virt>.5?.03:.012);
  float nl=dot(n,sun); float lit=max(nl,0.);
  if(mat==4.){ lit=.35+.65*smoothstep(-.6,1.,nl); ao=.35+.65*smoothstep(.55,1.05,U.y); }
  vec3 sunC=vec3(1.,.88,.7)*2.55; vec3 up=vec3(.62,.76,.98)*.78; vec3 dn=vec3(.55,.48,.4)*.6;
  vec3 am=mix(dn,up,n.z*.5+.5);
  vec3 r=c*(sunC*lit*sh+am*ao);
  if(mat==4.) r+=c*vec3(1.,1.1,.3)*sh*pow(max(dot(-v,sun),0.),3.)*1.2;
  if(mat==6.){
    vec3 rf=reflect(-v,n); float fr=.05+.95*pow(1.-max(dot(n,v),0.),5.);
    r=c*(sunC*lit*sh*.82+am*.95)+env(rf)*fr*(.55+.45*sh)*1.15;
    r+=vec3(1.,.95,.85)*pow(max(dot(rf,sun),0.),220.)*4.*sh;
  }
  float fog=1.-exp(-max(d-7.,0.)*.016); if(mat<5.) r=mix(r,vec3(.98,.98,.97)*1.1,fog);
  r*=.74; r=r*(1.+r*.16)/(1.+r*.62)*1.12;
  o=vec4(sqrt(clamp(r,0.,1.)),coc);
}`;

export const POST_VERTEX = `#version 300 es
void main(){ vec2 q=vec2((gl_VertexID<<1)&2, gl_VertexID&2); gl_Position=vec4(q*2.-1.,0.,1.); }`;

export const POST_FRAGMENT = `#version 300 es
precision highp float;
uniform sampler2D C; uniform vec2 wh; uniform vec4 rect; uniform vec3 rim; uniform float px;
out vec4 f;
${IN_PHONE}
void main(){
  vec2 u=gl_FragCoord.xy/wh; vec4 c=texture(C,u); float ph=inPhone();
  float r=ph>0.?px*(5.+5.*c.a):px*(3.2*c.a*c.a+22.*rim.z);
  if(r>.6){
    float l=max(0.,log2(r*.55)); vec3 s=vec3(0.);
    for(int i=0;i<18;i++){ float a=float(i)*2.39996; float q=sqrt((float(i)+.5)/18.)*r;
      vec3 t=textureLod(C,(gl_FragCoord.xy+vec2(cos(a),sin(a))*q)/wh,l).rgb; s+=t*t; }
    c.rgb=sqrt(s/18.);
  }
  vec3 x=c.rgb; x=mix(x,x*x*(3.-2.*x),.28);
  if(ph>0.) x=mix(x,vec3(.965,.972,.978),.2);
  else { float g=dot(x,vec3(.3,.6,.1)); x=mix(vec3(g),x,1.12); }
  float n=fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.5)-.5;
  f=vec4(x+n/255.,1.);
}`;
