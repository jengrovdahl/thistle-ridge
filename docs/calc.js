// Quote and job math, shared by the app, the PDF and the tests.
const n$=v=>{const x=parseFloat(String(v==null?'':v).replace(/[$,]/g,''));return isFinite(x)?x:0;};
const r2=v=>Math.round((n$(v)+Number.EPSILON)*100)/100;
const DOOR=21,WINDOW=15;
function roomArea(r){const L=n$(r.len),W=n$(r.wid),H=n$(r.ht);return{walls:Math.max(0,2*(L+W)*H-n$(r.doors)*DOOR-n$(r.windows)*WINDOW),ceil:L*W};}
function areas(rooms){const a={walls:0,ceil:0};(rooms||[]).forEach(r=>{const x=roomArea(r);a.walls+=x.walls;a.ceil+=x.ceil;});a.walls=Math.round(a.walls);a.ceil=Math.round(a.ceil);a.both=a.walls+a.ceil;return a;}
function calcLine(l,rooms){
  if(l.type==='flat')return{qty:1,unit:'job',price:r2(l.rate),total:r2(l.rate),cost:0};
  const qty=l.type==='sqft'&&l.src&&l.src!=='manual'&&(rooms||[]).length?areas(rooms)[l.src]:n$(l.qty);
  if(l.type==='material'){const price=r2(n$(l.cost)*(1+n$(l.markup)/100));return{qty,unit:l.unit||'each',price,total:r2(qty*price),cost:r2(qty*n$(l.cost))};}
  return{qty,unit:l.type==='labor'?'hour':(l.unit||'sq ft'),price:n$(l.rate),total:r2(qty*n$(l.rate)),cost:0};
}
function quoteTotals(q){
  const lines=(q.lines||[]).map(l=>({...calcLine(l,q.rooms),id:l.id,desc:l.desc||'',type:l.type}));
  const sub=r2(lines.reduce((s,l)=>s+l.total,0));
  const disc=Math.min(sub,q.discType==='pct'?r2(sub*n$(q.discVal)/100):r2(q.discVal));
  const tax=q.taxOn?r2((sub-disc)*n$(q.taxRate)/100):0,total=r2(sub-disc+tax);
  return{lines,sub,disc,tax,total,deposit:r2(total*n$(q.depositPct)/100),matCost:r2(lines.reduce((s,l)=>s+l.cost,0))};
}
function invTotals(v){const sub=r2((v.lines||[]).reduce((s,l)=>s+r2(l.total),0)),disc=Math.min(Math.max(sub,0),r2(v.disc)),tax=r2((sub-disc)*n$(v.taxRate)/100);return{sub,disc,tax,total:r2(sub-disc+tax)};}
// Mileage rates by the date of the trip. Add a line when the IRS changes it.
const IRS=[['2027-01-01',.765],['2026-07-01',.76],['2026-01-01',.725],['2025-01-01',.70],['2024-01-01',.67]];
const irsRate=d=>(IRS.find(x=>(d||new Date().toLocaleDateString('en-CA'))>=x[0])||IRS[IRS.length-1])[1];
// A day worked for another company. The day can override whether the company pays for the break.
function workPay(x,co){const m=t=>{const[a,b]=String(t||'').split(':');return +a*60+ +b;};let e=m(x.end)-m(x.start);if(!isFinite(e))e=0;if(e<0)e+=1440;const paidBreak=x.breakPay?x.breakPay==='paid':!!(co&&co.paidBreak),hours=Math.max(0,e-(paidBreak?0:n$(x.brk)))/60;return{hours,pay:x.companyId==='own'?0:r2(hours*n$(x.rate)),paidBreak};}
const paidFor=(jobId,payments)=>!jobId?0:r2(payments.filter(p=>p.jobId===jobId).reduce((s,p)=>s+(p.refund?-1:1)*n$(p.amount),0));
function jobMoney(j,d){
  const inv=d.invoices.find(i=>i.jobId===j.id&&!i.void),q=d.quotes.find(x=>x.id===j.quoteId);
  const total=inv?invTotals(inv).total:q?quoteTotals(q).total:r2(j.price),tax=inv?invTotals(inv).tax:q?quoteTotals(q).tax:0;
  const paid=paidFor(j.id,d.payments),exp=r2(d.expenses.filter(e=>e.jobId===j.id).reduce((s,e)=>s+n$(e.amount),0)),trips=d.mileage.filter(m=>m.jobId===j.id);
  const mile=r2(trips.reduce((s,m)=>s+n$(m.deduction),0)),days=(d.hours||[]).filter(x=>x.jobId===j.id).map(x=>workPay(x,(d.companies||[]).find(c=>c.id===x.companyId))),work=r2(days.reduce((s,x)=>s+x.pay,0)),logged=days.reduce((s,x)=>s+x.hours,0),profit=r2(total-tax+work-exp-mile),hours=n$(j.hours)+logged;
  return{inv,q,total,tax,paid,bal:r2(total-paid),exp,mile,work,logged,miles:trips.reduce((s,m)=>s+n$(m.miles),0),profit,hours,perHour:hours?r2(profit/hours):null};
}
if(typeof module!=='undefined')module.exports={n$,r2,areas,calcLine,quoteTotals,workPay,invTotals,irsRate,jobMoney,paidFor};
