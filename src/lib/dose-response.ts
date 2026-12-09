export type DosePoint={concentration:number;response:number};
export type FourPLResult={bottom:number;top:number;log10EC50:number;ec50:number;hillSlope:number;r2:number;rmse:number;iterations:number;converged:boolean;predicted:number[];residuals:number[];log10EC50CiLow:number;log10EC50CiHigh:number;ec50CiLow:number;ec50CiHigh:number;standardErrors:[number,number,number,number]};
const sigmoid=(x:number,p:number[])=>p[0]+(p[1]-p[0])/(1+Math.pow(10,(p[2]-Math.log10(x))*p[3]));
function solve(a:number[][],b:number[]){const n=b.length;const m=a.map((r,i)=>[...r,b[i]]);for(let c=0;c<n;c++){let pivot=c;for(let r=c+1;r<n;r++)if(Math.abs(m[r][c])>Math.abs(m[pivot][c]))pivot=r;if(Math.abs(m[pivot][c])<1e-12)throw new Error("Singular fit matrix");[m[c],m[pivot]]=[m[pivot],m[c]];const d=m[c][c];for(let j=c;j<=n;j++)m[c][j]/=d;for(let r=0;r<n;r++){if(r===c)continue;const f=m[r][c];for(let j=c;j<=n;j++)m[r][j]-=f*m[c][j];}}return m.map(r=>r[n]);}
export function fitFourPL(points:DosePoint[]):FourPLResult{
 if(points.some(p=>!Number.isFinite(p.concentration)||p.concentration<=0||!Number.isFinite(p.response)))throw new Error("Concentrations must be positive finite numbers and responses must be finite.");
 const xs=points.map(p=>Math.log10(p.concentration)),ys=points.map(p=>p.response);if(new Set(xs).size<4)throw new Error("A four-parameter logistic curve cannot be identified from fewer than four distinct positive concentrations. Your observations remain available in the assay register; add measurements at additional concentrations or use a descriptive analysis.");
 const min=Math.min(...ys),max=Math.max(...ys);if(max-min<1e-9)throw new Error("Responses are effectively constant; a dose-response curve cannot be estimated.");
 const median=(a:number[])=>[...a].sort((x,y)=>x-y)[Math.floor(a.length/2)];
 let p=[min,max,median(xs),1],lambda=.01,converged=false,iterations=0;
 const sse=(q:number[])=>xs.reduce((s,x,i)=>s+(ys[i]-(q[0]+(q[1]-q[0])/(1+Math.pow(10,(q[2]-x)*q[3]))))**2,0);
 let best=sse(p);
 for(iterations=0;iterations<300;iterations++){
  const pred=xs.map(x=>p[0]+(p[1]-p[0])/(1+Math.pow(10,(p[2]-x)*p[3])));
  const jac=xs.map(x=>{const h=1e-5;return p.map((_,j)=>{const q=[...p];q[j]+=h;const z=q[0]+(q[1]-q[0])/(1+Math.pow(10,(q[2]-x)*q[3]));return (z-(p[0]+(p[1]-p[0])/(1+Math.pow(10,(p[2]-x)*p[3]))))/h;});});
  const residual=ys.map((y,i)=>y-pred[i]),a=Array.from({length:4},()=>Array(4).fill(0)),b=Array(4).fill(0);
  for(let i=0;i<xs.length;i++)for(let j=0;j<4;j++){b[j]+=jac[i][j]*residual[i];for(let k=0;k<4;k++)a[j][k]+=jac[i][j]*jac[i][k];}
  for(let j=0;j<4;j++)a[j][j]+=lambda*(a[j][j]+1e-8);
  let delta:number[];try{delta=solve(a,b);}catch{break;}
  const q=p.map((v,i)=>v+delta[i]);if(!q.every(Number.isFinite)||Math.abs(q[1]-q[0])>1e8||Math.abs(q[3])>10){lambda*=10;continue;}
  const score=sse(q);if(score<best){p=q;const improvement=best-score;best=score;lambda=Math.max(1e-9,lambda/3);if(improvement<1e-10||Math.max(...delta.map(Math.abs))<1e-7){converged=true;break;}}else{lambda*=10;if(lambda>1e12)break;}
 }
 const predicted=points.map(x=>sigmoid(x.concentration,p)),residuals=ys.map((y,i)=>y-predicted[i]),mean=ys.reduce((a,b)=>a+b,0)/ys.length,total=ys.reduce((s,y)=>s+(y-mean)**2,0),rss=residuals.reduce((s,r)=>s+r*r,0);
 const jacobian=xs.map(x=>p.map((_,j)=>{const h=1e-5,q=[...p];q[j]+=h;return (sigmoid(Math.pow(10,x),q)-sigmoid(Math.pow(10,x),p))/h;}));
 const information=Array.from({length:4},()=>Array(4).fill(0));
 for(const row of jacobian)for(let j=0;j<4;j++)for(let k=0;k<4;k++)information[j][k]+=row[j]*row[k];
 let standardErrors:[number,number,number,number]=[NaN,NaN,NaN,NaN],logLow=NaN,logHigh=NaN,ecLow=NaN,ecHigh=NaN;
 if(points.length>4){try{const inverse=Array.from({length:4},(_,col)=>solve(information,Array.from({length:4},(_,i)=>i===col?1:0)));const variance=rss/(points.length-4);standardErrors=[0,1,2,3].map(i=>Math.sqrt(Math.max(0,inverse[i][i]*variance))) as [number,number,number,number];logLow=p[2]-1.96*standardErrors[2];logHigh=p[2]+1.96*standardErrors[2];ecLow=Math.pow(10,logLow);ecHigh=Math.pow(10,logHigh);}catch{/* Singular information matrix: report CI as unavailable. */}}
 return {bottom:p[0],top:p[1],log10EC50:p[2],ec50:Math.pow(10,p[2]),hillSlope:p[3],r2:total>0?1-rss/total:NaN,rmse:Math.sqrt(rss/ys.length),iterations:iterations+1,converged,predicted,residuals,log10EC50CiLow:logLow,log10EC50CiHigh:logHigh,ec50CiLow:ecLow,ec50CiHigh:ecHigh,standardErrors};
}
