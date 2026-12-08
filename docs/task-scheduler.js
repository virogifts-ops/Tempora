(() => {
  "use strict";
  const KEY = "tempora.taskPlans.v1";
  const $ = id => document.getElementById(id);
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  const read = () => { try { return JSON.parse(localStorage.getItem(KEY)) || []; } catch { return []; } };
  const write = plans => { localStorage.setItem(KEY, JSON.stringify(plans)); window.dispatchEvent(new Event("tempora-task-plans-saved")); render(); };
  const fmt = ms => new Date(ms).toLocaleTimeString([], {hour:"2-digit",minute:"2-digit"});
  const day = ms => new Date(ms).toLocaleDateString([], {weekday:"short",day:"numeric",month:"short"});
  const mins = n => n >= 60 ? Math.floor(n/60)+"h "+(n%60 ? n%60+"m" : "") : n+" min";
  let rows = [];
  let editing = null;

  function smart(total, focus, pause, longEvery, longPause) {
    const out=[]; let left=total, count=0;
    while(left>0) {
      const n=Math.min(focus,left); out.push({kind:"work",minutes:n}); left-=n; count++;
      if(left>0) out.push({kind:"break",minutes:count%longEvery===0?longPause:pause});
    }
    return out;
  }
  function preview() {
    const focus=rows.filter(r=>r.kind==="work").reduce((n,r)=>n+r.minutes,0);
    const all=rows.reduce((n,r)=>n+r.minutes,0);
    $("taskTotalPreview").textContent="Focus: "+mins(focus)+" · Total including breaks: "+mins(all);
  }
  function drawRows() {
    const host=$("taskIntervals"); host.replaceChildren();
    rows.forEach((r,i)=>{
      const line=document.createElement("div"); line.className="task-interval-edit";
      const type=document.createElement("select"); type.setAttribute("aria-label","Interval type");
      type.innerHTML='<option value="work">Focus</option><option value="break">Break</option>'; type.value=r.kind;
      type.onchange=()=>{r.kind=type.value;preview();};
      const duration=document.createElement("input"); duration.type="number";duration.min="1";duration.max="240";duration.value=r.minutes;duration.setAttribute("aria-label","Minutes");
      duration.onchange=()=>{r.minutes=Math.max(1,Math.min(240,Number(duration.value)||1));duration.value=r.minutes;preview();};
      const remove=document.createElement("button");remove.type="button";remove.textContent="Remove";remove.onclick=()=>{rows.splice(i,1);drawRows();};
      line.append(type,duration,document.createTextNode("min"),remove);host.append(line);
    });
    preview();
  }
  function buildPlan(title,start,items,id) {
    let cursor=start;
    const intervals=items.map(r=>{const s=cursor,e=s+r.minutes*60000;cursor=e;return {id:uid(),kind:r.kind,start:s,end:e,status:"pending"};});
    return {id:id||uid(),title,startAt:start,intervals};
  }
  function openEditor(plan) {
    editing=plan?.id||null;
    $("taskName").value=plan?.title||"";
    const start=plan?new Date(plan.startAt):new Date(Math.ceil(Date.now()/300000)*300000);
    $("taskStartAt").value=new Date(start.getTime()-start.getTimezoneOffset()*60000).toISOString().slice(0,16);
    $("taskMode").value=plan?"manual":"smart";
    $("taskTotalMinutes").value=60;$("taskFocusMinutes").value=25;$("taskBreakMinutes").value=5;$("taskLongEvery").value=4;$("taskLongBreak").value=15;
    rows=plan?plan.intervals.filter(i=>i.status!=="done").map(i=>({kind:i.kind,minutes:Math.max(1,Math.round((i.end-i.start)/60000))})):smart(60,25,5,4,15);
    $("taskCustomRows").hidden=!plan;$("taskEditor").showModal();drawRows();
  }
  function render() {
    const host=$("taskPlanList");if(!host)return;
    const allPlans=read(),now=Date.now();
    let changed=false;
    // A scheduled interval is complete once its full end time has passed.
    // Persist this on every render so it also catches up after the app was closed.
    for(const plan of allPlans) for(const interval of (plan.intervals||[])) {
      if(interval.status!=="done" && Number.isFinite(interval.end) && interval.end<=now) {
        interval.status="done";
        interval.completedAt=interval.end;
        changed=true;
      }
    }
    if(changed) {
      try { localStorage.setItem(KEY,JSON.stringify(allPlans)); window.dispatchEvent(new Event("tempora-task-plans-saved")); } catch {}
    }
    // Finished plans from before today disappear on a new day. Wait while the daily report still needs them.
    let reportPending=false; try { reportPending=!!localStorage.getItem("tempora.dailyReport.v1"); } catch {}
    if(!reportPending) {
      const midnight=new Date().setHours(0,0,0,0);
      const old=p=>(p.intervals||[]).length>0&&p.intervals.every(i=>i.status==="done"&&i.end<midnight);
      if(allPlans.some(old)) {
        const keep=allPlans.filter(p=>!old(p)); allPlans.length=0; allPlans.push(...keep);
        try { localStorage.setItem(KEY,JSON.stringify(allPlans)); window.dispatchEvent(new Event("tempora-task-plans-saved")); } catch {}
      }
    }
    const plans=allPlans.filter(plan=>(plan.intervals||[]).some(interval=>interval.status!=="done")).sort((a,b)=>a.startAt-b.startAt);
    host.replaceChildren();
    $("taskEmpty").hidden=plans.length>0;
    $("taskEmpty").textContent=allPlans.length && !plans.length
      ? "All Focus Sessions completed. Great work!"
      : "No focus plans yet.";
    plans.forEach(plan=>{
      const card=document.createElement("article");card.className="task-plan";
      const work=plan.intervals.filter(i=>i.kind==="work"),done=work.filter(i=>i.status==="done");
      const total=work.reduce((n,i)=>n+i.end-i.start,0),complete=done.reduce((n,i)=>n+i.end-i.start,0);
      const active=plan.intervals.find(i=>i.status==="pending"&&i.start<=now&&now<i.end);
      const next=plan.intervals.find(i=>i.status==="pending"&&i.end>now);
      const head=document.createElement("div");head.className="task-plan-heading";
      const titleWrap=document.createElement("span");titleWrap.className="task-plan-title-wrap";
      const swatch=document.createElement("i");swatch.className="task-plan-colour-swatch";
      swatch.style.backgroundColor="#365844";
      const title=document.createElement("strong");title.textContent=plan.title;titleWrap.append(swatch,title);
      const state=document.createElement("span");state.className="task-plan-status";state.textContent=active?(active.kind==="work"?"Focus session":"Break"):"Scheduled";head.append(titleWrap,state);
      const meta=document.createElement("small");meta.textContent=day(plan.startAt)+" · "+fmt(plan.startAt)+" · "+mins(total/60000)+" focus";
      const bar=document.createElement("div");bar.className="task-plan-progress";const fill=document.createElement("i");fill.style.width=(total?complete/total*100:0)+"%";bar.append(fill);
      const detail=document.createElement("p");detail.className="task-plan-detail";
      if(active){const left=Math.max(0,Math.ceil((active.end-now)/1000));detail.textContent=(active.kind==="work"?"Focus":"Break")+" · "+String(Math.floor(left/60)).padStart(2,"0")+":"+String(left%60).padStart(2,"0")+" remaining";}
      else if(next)detail.textContent=(next.kind==="work"?"Next focus ":"Next break ")+fmt(next.start);
      else detail.textContent="Waiting for the next interval.";
      const segments=document.createElement("div");segments.className="task-segments";
      plan.intervals.forEach(i=>{const s=document.createElement("span");s.className="task-segment "+i.kind+(i.status==="done"?" done":"");s.title=(i.kind==="work"?"Focus":"Break")+" · "+fmt(i.start)+"–"+fmt(i.end);segments.append(s);});
      const controls=document.createElement("div");controls.className="task-plan-controls";
      if(active){const finish=document.createElement("button");finish.type="button";finish.className="primary";finish.textContent=active.kind==="work"?"Complete session":"End break";finish.onclick=()=>{iStatus(plan.id,active.id);};controls.append(finish);}
      const edit=document.createElement("button");edit.type="button";edit.textContent="Edit";edit.onclick=()=>openEditor(plan);
      const del=document.createElement("button");del.type="button";del.textContent="Delete";del.onclick=()=>{if(confirm("Delete this focus plan?"))write(read().filter(p=>p.id!==plan.id));};controls.append(edit,del);
      card.append(head,meta,bar,detail,segments,controls);host.append(card);
    });
  }
  function iStatus(pid,iid){const plans=read(),p=plans.find(x=>x.id===pid),i=p?.intervals.find(x=>x.id===iid);if(i)i.status="done";write(plans);}
  $("taskAdd").onclick=()=>openEditor(null);
  $("taskMode").onchange=()=>{const manual=$("taskMode").value==="manual";$("taskCustomRows").hidden=!manual;$("taskSmartOptions").hidden=manual;if(!manual){rows=smart(Math.max(1,+$("taskTotalMinutes").value||60),Math.max(1,+$("taskFocusMinutes").value||25),Math.max(1,+$("taskBreakMinutes").value||5),Math.max(1,+$("taskLongEvery").value||4),Math.max(1,+$("taskLongBreak").value||15));drawRows();}};
  ["taskTotalMinutes","taskFocusMinutes","taskBreakMinutes","taskLongEvery","taskLongBreak"].forEach(id=>$(id).onchange=()=>{if($("taskMode").value==="smart")$("taskMode").dispatchEvent(new Event("change"));});
  $("taskAddInterval").onclick=()=>{rows.push({kind:"work",minutes:25});drawRows();};
  $("taskAddBreak").onclick=()=>{rows.push({kind:"break",minutes:5});drawRows();};
  $("taskCancel").onclick=()=>{$("taskEditor").close();editing=null;};
  $("taskForm").onsubmit=e=>{
    e.preventDefault();const title=$("taskName").value.trim(),start=new Date($("taskStartAt").value).getTime();
    if(!title||!Number.isFinite(start)||!rows.some(r=>r.kind==="work"))return;
    const plans=read(),old=plans.find(p=>p.id===editing),fresh=buildPlan(title,start,rows,editing);
    const pending=fresh.intervals.filter(i=>i.status!=="done").map(i=>({id:i.id,title:title+" · "+(i.kind==="break"?"Break":"Focus"),start:i.start,end:i.end,kind:i.kind}));
    const guard=window.TemporaScheduleGuard;
    const conflicts=guard?guard.conflicts(pending,{excludePlanId:editing}):[];
    if(conflicts.length){
      const details=guard.describe(conflicts),next=guard.nearestStart(pending,{excludePlanId:editing});
      const choice=confirm("Scheduling conflict: this focus plan overlaps another commitment.\\n\\n"+details+"\\n\\nPress OK to move the whole plan to the nearest available start ("+(next?fmt(next):"no free slot found")+"). Press Cancel to decide whether to keep the overlap.");
      if(choice){
        if(!next){alert("Tempora could not find a free slot automatically. Please change the start time.");return;}
        const shift=next-fresh.startAt;fresh.startAt=next;fresh.intervals.forEach(i=>{i.start+=shift;i.end+=shift;});
        $("taskStartAt").value=new Date(next-new Date(next).getTimezoneOffset()*60000).toISOString().slice(0,16);
      }else if(!confirm("Save anyway and deliberately keep this overlap? It will remain visible on your day timeline."))return;
    }
    if(old){fresh.intervals=[...old.intervals.filter(i=>i.status==="done"),...fresh.intervals];plans[plans.findIndex(p=>p.id===editing)]=fresh;}
    else plans.push(fresh);
    write(plans);$("taskEditor").close();editing=null;
  };
  setInterval(render,1000);window.addEventListener("focus",render);document.addEventListener("visibilitychange",()=>{if(!document.hidden)render();});
  render();
})();
