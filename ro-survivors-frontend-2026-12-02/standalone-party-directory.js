import {uiText} from "./standalone-ui-text.js";
import {partyInvitationURL} from "./standalone-party-invite.js";
import {quickPartyTrip} from "./standalone-town-quick-party.js";
import {listOpenParties,partyErrorText} from "./standalone-party-client.js";
import {RAID_OPEN} from "./standalone-raid-menu.js";
import {PARTY_STAGES,PARTY_DEFAULT_TRIP,PARTY_PACES,RAID_LIMIT,RAID_STAGES,DARK_LORD_RAID,isRaidStage,raidTrip,partyTripLimit} from "./standalone-party-protocol.js";
import {partyDifficultyLabel} from "./standalone-party-window.js";

const escape=value=>String(value??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const icons={
  more:'<g fill="currentColor" stroke="none"><circle cx="4" cy="12" r="2.2"/><circle cx="12" cy="12" r="2.2"/><circle cx="20" cy="12" r="2.2"/></g>',
  close:'<path d="m6 6 12 12M18 6 6 18" stroke-width="3.4"/>',
  refresh:'<path d="M20 10a8 8 0 1 0-.7 6M20.4 4.5V10H15"/>',
  plus:'<path d="M12 5v14M5 12h14" stroke-width="2.7"/>',
  people:'<circle cx="9" cy="8" r="3.5"/><path d="M2 20v-2c0-5 14-5 14 0v2M16 5a3.4 3.4 0 0 1 0 6.5M18 14q4 1 4 5"/>',
  flag:'<path d="M5 21V3m0 2c6-5 8 4 15-1v10c-7 4-10-4-15 0"/>',
  sword:'<path d="m5 20 4-5m-4-3 7 7m-5-5L17 3l4-1-1 5-10 10M3 18l3 3"/>',
  tick:'<path d="m4 12 5 5L20 6" stroke-width="3"/>',
  back:'<path d="m12 5-7 7 7 7M5 12h15"/>',
  expand:'<path d="m5 9 7 7 7-7"/>',
  sparkle:'<path d="M11 1 13.2 9 21 12 13.2 14 11 23 8.4 14 1 12 8.4 9Z" stroke="none" fill="#ffe09b"/>',
  time:'<circle cx="12" cy="12" r="9"/><path d="M12 6v6l4 2"/>'
 }
const icon=(name,size=18)=>`<svg width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">${icons[name]}</svg>`
const crown=()=>`<svg class="sg-crown pd-crown" viewBox="0 0 24 20" aria-label="${uiText("隊長")}" role="img"><path d="M4 17 1 5l6 4 5-7 5 7 6-4-3 12z" fill="#ffc447" stroke="#a6652a" stroke-linejoin="round"/><path d="m3 7 1 6 16 0 1-6-4 4-5-7-5 7z" fill="#ffec7e"/><path d="M5 15h14" stroke="#fff7c2"/><path d="m12 7 2 3-2 3-2-3z" fill="#e04e44"/></svg>`
const badge=`<svg class="sg-mark" viewBox="0 0 80 72" aria-hidden="true"><use href="#rx-emblem" width="80" height="72"/></svg>`
const emblem=`<svg width="0" height="0" aria-hidden="true" style="position:absolute;overflow:hidden">
<defs>
 <linearGradient id="rxmetal" x2=".25" y2="1"><stop stop-color="#fffae1"/><stop offset=".4" stop-color="#ffce54"/><stop offset=".6" stop-color="#cd8429"/><stop offset="1" stop-color="#ffef9f"/></linearGradient>
 <linearGradient id="rxgem" x2=".7" y2="1"><stop stop-color="#b9f8ff"/><stop offset=".46" stop-color="#4194e7"/><stop offset="1" stop-color="#314294"/></linearGradient>
 <symbol id="rx-emblem" viewBox="0 0 80 72">
  <g stroke="#8c652c" stroke-width="1.3" stroke-linejoin="round">
   <path fill="#e2f3ff" d="M31 29 2 12q1 9 6 14l-5-1q1 6 9 10l-4 1q6 10 19 11l13-8 13 8q13-1 19-11l-4-1q8-4 9-10l-5 1q5-5 6-14L49 29z"/>
   <path d="M8 26l17 9m-13 0 13 5m47-14-17 9m13 0-13 5" stroke="#81a6db"/>
   <path d="M40 1 63 16l-3 30q-4 12-20 21-16-9-20-21l-3-30z" fill="url(#rxmetal)"/>
   <path d="M40 8 58 19l-3 25q-3 10-15 17-12-7-15-17l-3-25z" fill="url(#rxgem)" stroke="#fff6b4"/>
   <path d="M40 10 43 22l12 4-12 3-3 12-4-12-11-3 11-4z" fill="#fff6bb" stroke="#fcde81"/>
   <path d="M14 57 54 17m12 40L26 17" stroke="#fff2cf" stroke-width="3"/>
   <path d="M25 16Q35 12 44 4l-2 8 10-1-14 17z" fill="#78e6ff"/>
   <path d="M55 16Q45 12 36 4l2 8-10-1 14 17z" fill="#ffe490"/>
   <path d="M40 31 49 41l-9 12-9-12z" fill="#ffdf81"/><path d="M40 34 45 41l-5 8-5-8z" fill="#479cf1" stroke="#fff4cf"/>
  </g>
 </symbol>
</defs>
</svg>`;
function portraitJob(jobName,look){
  try{return look?jobName?.(look)||"":"";}catch{return "";}
}
// Reuse the same face painter as the in-town party panel. A delayed asset
// load only touches the originating slot, never a row from a newer refresh.
function paintPortraits(root,members,drawPortrait,jobName){
  for(const node of root.querySelectorAll("[data-portrait]")){
    const member=members[Number(node.dataset.portrait)];
    const name=portraitJob(jobName,member?.look)||member?.name||uiText("隊員");
    node.textContent=Array.from(name)[0];
    node.title=name;
    if(!drawPortrait||!member?.look)continue;
    const canvas=document.createElement("canvas");
    canvas.setAttribute("aria-label",name);
    drawPortrait(canvas,member.look).then(()=>node.replaceChildren(canvas)).catch(()=>{});
  }
}



// Keep the original five illustrations together on the first two phone rows.
// Additional expeditions scroll inside the same map picker.
const featured=["prontera","payon_cave","orc_village","labyrinth","gl_knt01"];
const maps=[...new Set([...featured.filter(id=>PARTY_STAGES.includes(id)),...PARTY_STAGES])];
const raids=RAID_STAGES.filter(id=>id!==DARK_LORD_RAID||RAID_OPEN);
const destinations=[...maps,...raids];
const supports=id=>destinations.includes(id);
const categories=()=>({all:uiText("全部"),normal:uiText("一般遠征"),festival:uiText("節慶活動"),raid:uiText("大型遠征")});
function categoryBar(active){
  const tabs=Object.entries(categories()).map(([key,label])=>btn("category",label,"pd-tab","",
    `data-category="${key}" aria-pressed="${key===active}"`));
  return `<nav class="pd-tabs" aria-label="${uiText("招募目標")}">${tabs.join("")}</nav>`;
}
const svg=(name,size=18)=>name?icon(name,size):"";
const image=(src,cls,alt="")=>src?`<img draggable="false" class="${cls}" alt="${escape(alt)}" src="${escape(src)}">`:"";
const btn=(key,text,cls="sg-btn",glyph="",attrs="")=>`<button type="button" class="${cls}" data-party-action="${key}" ${attrs}>${svg(glyph)}${text}</button>`;
const action=(key,text,color="",glyph="",disabled=false)=>btn(key,text,"sg-btn "+color,glyph,disabled?"disabled":"");
const nav=(key,text,glyph,attrs="")=>btn(key,text,"sg-nav",glyph,attrs);
const footer=(...buttons)=>`<div class="sg-footer">${buttons.join("")}</div>`;
const note=text=>text?`<p class="sg-note party-note" role="status">${escape(text)}</p>`:"";
const warning=text=>text?`<p class="sg-note error" role="alert">${escape(text)}</p>`:"";
const count=(n,limit)=>`<span class="sg-rule">${uiText("{0} / {1} 人",n,limit)}</span>`;
function difficulty(trip,stageInfo){
  const level=isRaidStage(trip.stage)?stageInfo(trip.stage).levels?.[trip.diff.raid]??uiText("固定難度"):uiText(partyDifficultyLabel(trip.diff));
  return `${escape(level)} · ${trip.diff.pace}×`;
}
const bar=(title,tools="")=>`<div class="rx-head">${title}<span class="sg-grow"></span>${tools}</div>`;
const close=(key="close",label=uiText("關閉，返回南門"))=>btn("close","","sg-close","close",`aria-label="${label}" data-dismiss="${key}"`);
const emptySlot=()=>`<span class="rx-slot none" aria-label="${uiText("空位")}">${icon("plus",17)}</span>`;
const refresh=()=>btn("refresh",uiText("重新整理"),"sg-btn","refresh","data-party-refresh");
const moreIcon=()=>`<summary title="${uiText("更多組隊方式")}" aria-label="${uiText("更多組隊方式")}">${icon("more")}</summary>`;
function banner(info,big=false,tools=""){
  return `<div class="rx-banner pd-banner${big?" rx-big":""}">
    ${image(info.art,"rx-art")}${info.level?`<span class="rx-lv">${escape(info.level)}</span>`:""}
    <h3><strong>${escape(info.name)}</strong></h3><p>${escape(info.subtitle)}</p>
    ${image(info.boss,"rx-mob "+info.id)}${tools}</div>`;
}
function filters(stage,stageInfo,route,choices){
  const all=btn("map",icon("people")+uiText("全部地圖"),"rx-filter rx-all","",`data-directory-map="" aria-pressed="${!stage}"`);
  const cards=choices.map(id=>{
    const info=stageInfo(id);
    return btn("map",image(info.art,"rx-art")+`<span>${escape(info.name)}<small>${escape(info.level)}</small></span>`,
      "rx-filter","",`data-directory-map="${id}" aria-pressed="${id===stage}" aria-label="${escape(info.name)}"`);
  });
  return `<aside class="sg-side" aria-label="${uiText("遠征地圖")}"><div class="sg-sidehead">${route?uiText("選擇地圖"):uiText("招募目標")}</div>
    <nav class="pd-maps${choices.length===3?" pd-four":""}">${all}${cards.join("")}</nav></aside>`;
}
function slot(members,person,leader=false,interactive=true){
  if(!person)return emptySlot();
  const i=members.push(person)-1;
  const content=`<span class="pw-portrait" data-portrait="${i}"></span>${leader?crown():""}`;
  return interactive?btn("portrait",content,"rx-slot","",`data-member="${i}" aria-label="${escape(uiText("查看{0}的頭像",person.name||uiText("隊員")))}"`)
    :`<span class="rx-slot">${content}</span>`;
}
function card(entry,members,ctx,stage,ownListing){
  const {id,leader,size,trip,looks,review}=entry;
  const own=ownListing===id;
  const blocked=ownListing?null:ctx.canStart(trip,"coop");
  const jobs=looks.map(look=>portraitJob(ctx.jobName,look));
  const limit=partyTripLimit(trip);
  const slots=Array.from({length:limit},(_,i)=>slot(members,i<size?{name:i?jobs[i]||uiText("隊員"):leader,look:looks[i]}:null,i===0)).join("");
  const line=stage?jobs.filter(Boolean).join("、"):ctx.tripName(trip);
  const text=review?uiText("申請"):uiText("加入");
  const join=btn("join-listing",text,"sg-btn sg-green","",`data-party-join="${id}" aria-label="${escape(uiText("{0} {1} 的隊伍",text,leader))}"${blocked||ownListing?" disabled":""}`);
  return `<div class="party-listing sg-card${isRaidStage(trip.stage)?" pd-raid":""}${own?" sel pd-own":""}">
    <div class="sg-avatars">${slots}</div>
    <div class="sg-copy"><span class="sg-name">${escape(uiText("{0}的隊伍",leader))}</span><span class="rx-jobs">${escape(line)}</span>
      <span class="sg-meta">${difficulty(trip,ctx.stageInfo)}</span>${blocked?`<small class="error">${escape(blocked)}</small>`:""}</div>
    <div class="sg-admit">${count(size,limit)}${own?`<strong class="sg-rule">${uiText("招募中")}</strong>`:join}</div></div>`;
}

// This controller owns only the view and the unsubmitted form. All membership,
// availability, readiness and departure decisions use the live party client.
export function createPartyDirectory(ctx){
  const {stageInfo,showDialog,dialogRoot,drawPortrait,jobName,render}=ctx;
  let page="list",stage=null,locked=false,back=null,previousPage="list",draft;
  let category="all",defaults=null;
  // Classify lazily so loading the town does not paint every map and MVP.
  const groups=new Map();
  function group(id){
    if(!groups.has(id))groups.set(id,isRaidStage(id)?"raid":stageInfo(id).festival?"festival":"normal");
    return groups.get(id);
  }
  const matches=id=>supports(id)&&(category==="all"||group(id)===category);
  const choicesForMap=()=>locked?[stage]:destinations.filter(matches);
  const allLabel=()=>category==="all"?uiText("全部隊伍"):categories()[category];
  let detail=null,selecting=false,posted=false,applying=null,scroll=0;
  let supportsOpen, supportsReview=false, stop=null;
  const dispose=()=>{stop?.();stop=null;};
  function reset(id=null,returnTo=null,form=null,settings=null){
    category="all";defaults=settings;
    dispose();stage=id;locked=!!id;back=returnTo;scroll=0;
    page=form?"create":"list";draft=form;previousPage="list";
    posted=selecting=false;detail=applying=null;
  }
  function clearOverlay(){detail=null;selecting=posted=false;}
  function frame({title,content,controls="",tools="",x,side="",directory=false,scoped=false,extraClass=""}){
    const html=`<div id="ro-exp" class="standalone-party${directory?" party-directory":""}${scoped?" pd-locked":""}${extraClass}">
      ${emblem}<section class="sg-win" aria-label="${title}"><header class="sg-top">${badge}<h2>${title}</h2>
      <span class="sg-stars">${icon("sparkle",16)}</span>${tools}${x}</header>
      ${side?categoryBar(category):""}<div class="sg-layout${side?"":" sg-wide"}">${side}<div class="sg-pane">${content}${controls}</div></div></section></div>`;
    showDialog(title,html,[]);
    return dialogRoot().querySelector("#ro-exp");
  }

  function quickWait(trip,cancel){
    const root=frame({title:uiText("快速組隊"),x:close("stop",uiText("停止配對")),extraClass:" pd-quick",
      content:banner(stageInfo(trip.stage),true)+`<div class="sg-center">
        ${image(ctx.poring?.(),"rx-wait",uiText("波利"))}<h3>${uiText("正在南門尋找隊友")}</h3><p>${uiText("同一張地圖 · 一般 · 3×")}</p>
        <p data-match-status role="status"></p>${action("stop",uiText("停止配對"))}</div>`});
    root.onclick=event=>{if(event.target.closest("button"))cancel();};
    root.onkeydown=event=>{if(event.key==="Escape"){event.stopPropagation();cancel();}};
    root.querySelector('[data-party-action="stop"]').focus({preventScroll:true});
  }
  function show(state){
    dispose();
    const {room,coop,me,application,run,busy,connection,error,notice}=state;
    const enabled=!busy&&connection==="online"&&!state.challengeLocked;
    const trip=state.trip,limit=partyTripLimit(trip);
    const reviewing=posted&&room?.listingId&&room.members.length<limit;
    if(!reviewing)posted=false;
    const members=[];

    const job=person=>[person.level?`Lv.${person.level}`:"",portraitJob(jobName,person.look)].filter(Boolean).join(" ");
    const person=(member,leader,status,form=false)=>`<div class="rx-person">
      ${slot(members,member,leader)}<strong class="sg-name">${escape(member.name)}${!form&&member.mid===me?uiText("（我）"):""}</strong>
      <span class="sg-meta">${escape(job(member))}</span><span class="sg-rule">${status}</span>
      ${form&&ctx.characters?action("characters",uiText("換角色")):""}</div>`;
    let title,content,tools="",side="",controls="",x=close("close",back&&!room?uiText("返回關卡"):uiText("關閉，返回南門"));
    let directory=false,route=false,invites=[],choices=[];
    const selection=reviewing?trip.stage:stage;
    const info=selection?stageInfo(selection):null;
    const restricted=selection&&!room?ctx.canStart(isRaidStage(selection)?raidTrip(selection):{...PARTY_DEFAULT_TRIP,stage:selection},"coop"):null;
    const pending=run?ctx.pendingBox(run):"";
    const guard=restricted&&!run?warning(uiText("尚未滿足組隊條件，{0}",restricted)):"";
    const fast=selection&&ctx.quick&&quickPartyTrip(selection)?action("quick-party",uiText("快速組隊"),"sg-blu","people",!!restricted||!!run):"";
    const create=action("create",uiText("建立隊伍"),"sg-gold","plus",!!restricted);
    const routeAction=action("route",uiText("選擇地圖"),"sg-blu","sword");
    const extra=`<details class="party-more pd-menu" data-extras>${moreIcon()}</details>`;
    const policy=text=>btn("toggle-open",text,"sg-btn","flag",`id="party-open" role="switch" aria-checked="${!!room.open}"${enabled?"":" disabled"}`);
    if(application&&applying){
      title=uiText("申請入隊");
      content=banner(stageInfo(applying.trip.stage),true)+`<div class="sg-center">
        ${image(ctx.poring?.(),"rx-wait",uiText("波利"))}<h3>${escape(uiText("已向{0}送出申請",applying.leader))}</h3>
        <p>${uiText("等待隊長同意…")}</p>${action("cancel-apply",uiText("取消申請"))}</div>`;
      x=close("cancel-apply",uiText("取消申請"));
    }else if(detail){
      title=uiText("角色外觀");
      content=`<div class="sg-detail rx-focus"><figure>${slot(members,detail,false,false)}
        <figcaption><strong>${escape(detail.name)}</strong>${escape(job(detail))}</figcaption></figure></div>`;
      controls=footer(action("return",uiText("返回"),"","back"),page==="create"&&!room&&ctx.characters?action("characters",uiText("換角色"),"sg-blu"):"");
      x=close("return",uiText("關閉角色外觀"));
    }else if(!room&&selecting){
      title=uiText("選擇角色");choices=ctx.characters();
      content=`<div class="rx-hero-list">${choices.map((c,i)=>btn("pick",slot(members,c,false,false)+`<b>${escape(c.name)}</b><small>${escape(job(c))}</small>`,
        "rx-choice","",`data-choice="${i}" aria-pressed="${c.current}"`)).join("")}</div>`;
      controls=footer(action("return",uiText("返回"),"","back"));x=close("return",uiText("關閉角色選擇"));
    }else if(room&&!reviewing){
      title=coop.departing?uiText("組隊出發"):uiText("我的隊伍");
      const leader=room.members.find(m=>m.mid===room.leader);
      const ordered=[leader,...room.members.filter(m=>m!==leader)].filter(Boolean);
      const full=ordered.length>=limit;
      const listed=coop.leader&&room.open&&!full;
      const canQuick=coop.leader&&room.members.length<=2;
      const url=partyInvitationURL(document.baseURI,room.code);
      tools=(listed&&room.listingId?nav("posted",uiText("查看列表"),"flag","data-party-view"):"")+
        `<details class="party-more pd-menu">${moreIcon()}<div class="party-more-body sg-detail">
           <label for="party-invite-link">${uiText("邀請連結")}</label><input id="party-invite-link" value="${escape(url)}" readonly>
           <label for="party-current-code">${uiText("房號")}</label><input id="party-current-code" value="${escape(room.code)}" readonly>
           ${canQuick?action("quick-pvp",uiText("快速對戰")):""}</div></details>`;
      const edit=coop.leader&&ctx.pickTrip?action("trip",uiText("選擇地圖"),"","",!coop.canPick):"";
      const tripTools=`<div class="pd-edit">${edit}${!full?action("share",navigator.share?uiText("分享邀請"):uiText("複製邀請")):""}</div>`;
      const rows=ordered.map(m=>{
        const armed=state.armedRemoval===m.mid;
        const remove=!m.online&&enabled&&state.canRemove
          ?btn("remove",armed?uiText("確定移出？"):uiText("移出隊伍"),"sg-btn party-remove","",`data-party-remove="${m.mid}" aria-label="${escape(uiText(armed?"再按一次將 {0} 移出隊伍":"將 {0} 移出隊伍",m.name))}"`):"";
        const status=!m.online?uiText("重新連線中"):m===leader&&!coop.raid?uiText("隊長"):m.ready?(m.raidTank?uiText("坦克 · 已準備"):uiText("已準備")):uiText("未準備");
        return `<li>${person(m,m===leader,remove||status)}</li>`;
      }).join("");
      const empty=`<div class="rx-person pd-vacancy">${emptySlot()}<span class="sg-name">${uiText("空位")}</span><span class="sg-meta">${uiText("等待加入")}</span></div>`;
      const roster=`<div class="rx-crew pd-crew${coop.raid?" pd-raid":""}"><ul class="party-members" style="--occupied:${ordered.length}">${rows}</ul>${empty.repeat(Math.max(0,limit-ordered.length))}</div>`;
      const heading=coop.raid?`<div class="party-trip-text pd-raid-trip">${ctx.tripSummary(trip)}</div>`:
        `<details class="party-trip party-trip-text"${dialogRoot().querySelector("details.party-trip[open]")?" open":""}>
        <summary class="rx-head" title="${uiText("遠征設定")}"><strong>${escape(uiText("{0}的隊伍",leader?.name))}</strong>　${count(ordered.length,limit)}
          <span class="sg-grow"></span>${difficulty(trip,stageInfo)}${icon("expand",14)}</summary>
        <div class="sg-detail pd-summary">${ctx.tripSummary(trip)}</div></details>`;
      const readiness=coop.raid?bar(`<strong>${uiText("隊伍成員")} ${count(ordered.length,limit)}</strong>`,
        `${uiText("已準備")} ${ordered.filter(m=>m.ready&&m.online).length} / ${ordered.length}`):"";
      content=banner(stageInfo(trip.stage),coop.departing,tripTools)+heading+readiness+roster+(coop.stance||"");
      if(coop.leader&&!full){
        const auto=listed&&typeof room.review==="boolean"?`<label class="pd-auto"><input type="checkbox" id="party-auto"${room.review?"":" checked"}${enabled?"":" disabled"}>${uiText("自動同意申請")}</label>`:"";
        content+=`<div class="rx-pair"><span class="sg-rule">${listed?uiText("已刊登在組隊列表"):uiText("私人隊伍")}</span>${auto}${typeof room.open==="boolean"?policy(listed?uiText("停止招募"):uiText("開放組隊")):""}</div>`;
        invites=listed?room.applicants??[]:(ctx.peers?.()??[]).filter(peer=>!ordered.some(m=>m.name===peer.name));
        const applicants=invites.map((item,i)=>`<div class="sg-applicant">${slot(members,item)}<div class="sg-copy">
          <span class="sg-name">${escape(item.name)}</span><span class="sg-meta">${escape(job(item))}</span></div>
          ${listed?btn("deny",uiText("拒絕"),"sg-btn","",`data-deny="${escape(item.id)}"`):""}
          ${listed?btn("admit",uiText("同意"),"sg-btn sg-green","",`data-admit="${escape(item.id)}"`):btn("invite",uiText("邀請"),"sg-btn sg-green","",`data-index="${i}"`)}</div>`).join("");
        content+=`<div class="sg-caption">${listed?uiText("入隊申請（{0}）",invites.length):uiText("邀請好友")}</div>
          <div class="sg-detail pd-applications">${applicants||`<div class="rx-pair"><span>${listed?uiText("尚無申請"):uiText("目前沒有可邀請的玩家")}</span>${refresh()}</div>`}</div>`;
      }else content+=note(coop.leader&&full&&room.open?uiText("隊伍已滿，已停止招募。"):coop.status);
      if(connection!=="online")content+=note(uiText("正在連線戰鬥服務…"));
      content+=pending||warning(coop.blocked);
      const self=room.members.find(m=>m.mid===me);
      const ready=action("ready",self?.ready?uiText("取消準備"):uiText("準備"),self?.ready?"":"sg-green",self?.ready?"":"tick",state.readyBlocked);
      controls=footer(action("leave",coop.leader&&!full&&ordered.length===1?uiText("解散隊伍"):uiText("離開隊伍")),
        coop.raid||!coop.leader?ready:"",
        coop.leader?action("start",coop.departing?uiText("出發中…"):uiText("出發"),"sg-gold","sword",!coop.canDepart):"");
    }else if(page==="create"&&!room){
      title=uiText("建立隊伍");
      const selected=stageInfo(draft.stage),raid=isRaidStage(draft.stage);
      const field=(id,label,items,current,disabled=false)=>`<label class="sg-formline"><span>${label}</span>
        <select id="pd-${id}"${disabled?" disabled":""}>${items.map(([value,text])=>`<option value="${value}"${value===current?" selected":""}>${escape(text)}</option>`).join("")}</select></label>`;
      const check=(id,label,checked,disabled)=>`<label class="sg-formline">${label}<input type="checkbox" id="party-${id}"${checked?" checked":""}${disabled?" disabled":""}></label>`;
      const blocked=ctx.canStart(draftTrip(),"coop");
      const hint=!draft.open?uiText("私人隊伍，只有受邀或持有房號的玩家可以加入。"):draft.auto?uiText("顯示在組隊列表，其他玩家可直接加入。"):uiText("顯示在組隊列表，由你審核入隊申請。");
      content=banner(selected)+`<div class="sg-detail rx-form">${person(ctx.profile(),true,uiText("隊長"),true)}<div>
        ${field("map",uiText("遠征地圖"),choicesForMap().map(id=>[id,stageInfo(id).name]),draft.stage,locked)}
        ${selected.levels?field("difficulty",uiText("難度"),selected.levels.map((name,i)=>[i,name]),draft.raid):
          raid?note(uiText("固定五人難度 · 1 倍速")):field("difficulty",uiText("難度"),[[1,uiText("簡單")],[0,uiText("一般")]],draft.easy)}
        ${draft.stage===DARK_LORD_RAID?"":field("pace",uiText("戰鬥速度"),PARTY_PACES.map(p=>[p,p+"×"]),draft.pace)}
        ${selected.bankLabels?field("bank",selected.bankTitle,selected.bankLabels.map((name,i)=>[i,name]),draft.bank):""}
        ${check("open",uiText("開放組隊"),draft.open,supportsOpen===false)}
        ${check("auto",uiText("自動同意申請"),draft.auto,!draft.open||!supportsReview)}
      </div></div>`+note(hint)+(supportsOpen===false?warning(partyErrorText("directory_unsupported")):"")+(pending||warning(blocked));
      controls=footer(action("back",uiText("取消")),action("confirm",uiText("確認建立"),"sg-gold","flag",!!blocked||busy));
      x=close("back",uiText("取消建立"));
    }else{
      directory=true;route=page==="route"&&!reviewing;
      title=route?uiText("組隊遠征"):uiText("組隊列表");
      const all=!selection;
      tools=reviewing?"":(route?nav("list",uiText("組隊列表"),"people"):nav("route",uiText("組隊遠征"),"sword"))+(locked?"":extra);
      if(!locked&&!reviewing)side=filters(stage,stageInfo,route,choicesForMap());
      if(reviewing)x=close("overview",uiText("關閉列表"));
      content=info?banner(info,route):"";
      if(route){
        const stats=[[uiText("建議等級"),info.level],[info.floors?uiText("樓層"):uiText("遠征時間"),info.duration],
          [uiText("隊伍人數"),isRaidStage(selection)?uiText("1～{0} 人",RAID_LIMIT):uiText("2～3 人")]].filter(([,value])=>value);
        content+=`<div class="sg-detail rx-route"><div>${stats.map(([k,v])=>`<div class="sg-info-row"><strong>${k}</strong><span>${escape(v)}</span></div>`).join("")}
          <div class="sg-info-row"><strong>${uiText("招募中")}</strong><span data-directory-count>${uiText("讀取中…")}</span></div></div>
          ${image(info.minimap,"",uiText("{0}小地圖",info.name))}</div><div class="rx-quick">${icon("time",16)}${isRaidStage(selection)?uiText("難度不會隨人數改變，單人也能出發。"):fast?uiText("快速組隊採用一般難度、3× 速度"):uiText("這個關卡僅開放一般組隊")}</div><div class="pd-route-status"></div>`;
        controls=footer(fast,create,action("list",uiText("找隊伍"),"sg-blu"));
      }else{
        content+=bar(`<strong>${all?allLabel():uiText("招募中")}</strong>　<span data-directory-count></span>`,reviewing?uiText("已組隊"):refresh())+
          `<div class="party-directory-list" aria-live="polite">${note(uiText("正在讀取隊伍…"))}</div>`;
        controls=reviewing?footer(action("overview",uiText("返回我的隊伍"),"sg-blu","back")):footer(all?routeAction:fast,create);
      }
      if(!reviewing)content+=pending||guard;
    }

    const old=dialogRoot();
    const focused=old.querySelector(":focus"),focusId=focused?.id;
    const lastAction=focused?.dataset.partyAction;
    const listTop=old.querySelector(".party-directory-list")?.scrollTop??0;
    const oldTop=old.querySelector(".sg-layout")?.scrollTop??0;
    const sameTitle=old.querySelector(".sg-top h2")?.textContent===title;
    const menuOpen=old.querySelector(".pd-menu")?.open;
    content+=note(notice)+warning(error);
    if(busy&&!application&&!coop?.departing)content+=note(uiText("正在連線…"));
    const root=frame({title,content,controls,tools,x,side,directory,scoped:locked||reviewing});
    const layout=root.querySelector(".sg-layout"),picker=root.querySelector(".pd-maps");
    const list=root.querySelector(".party-directory-list");
    const menu=root.querySelector(".pd-menu");
    if(menu){
      if(menu.hasAttribute("data-extras")){
        menu.querySelector("summary").onclick=e=>{e.preventDefault();ctx.more();};
      }else{
        menu.open=!!menuOpen&&sameTitle;
        for(const input of menu.querySelectorAll("input"))input.onclick=()=>input.select();
      }
    }
    if(sameTitle)layout.scrollTop=oldTop;
    let pickerResize;
    if(picker){
      picker.scrollTop=scroll;
      const current=picker.querySelector('[aria-pressed="true"]');
      if(current){
        // Keep the selected map visible as the phone grid becomes a sidebar.
        pickerResize=new ResizeObserver(()=>{
          const bounds=picker.getBoundingClientRect(),card=current.getBoundingClientRect();
          if(card.top<bounds.top)picker.scrollTop+=card.top-bounds.top;
          else if(card.bottom>bounds.bottom)picker.scrollTop+=card.bottom-bounds.bottom;
        });
        pickerResize.observe(picker);
      }
      picker.onscroll=()=>{scroll=picker.scrollTop;};
    }
    const backPage=()=>{page=previousPage;render();};
    const switchTo=value=>{page=value;ctx.clearMessage();render();};
    const returnTo=()=>{detail=null;selecting=false;render();};
    const choose=()=>{
      if(page!=="create"||room)return;
      detail=null;selecting=true;render();
    };
    function draftTrip(){
      if(isRaidStage(draft.stage))return raidTrip(draft.stage,{pace:draft.pace,raid:draft.raid,bank:draft.bank||undefined});
      return {stage:draft.stage,diff:{...PARTY_DEFAULT_TRIP.diff,pace:draft.pace,...draft.easy?{easy:1}:{}}};
    }
    const actions={
      close:()=>{ctx.close();if(!room)back?.();},
      "cancel-apply":()=>application.abort(),back:backPage,return:returnTo,
      characters:choose,pick:node=>{
        const chosen=choices[node.dataset.choice];
        if(chosen.current)return returnTo();
        ctx.switchCharacter(chosen.id,locked?stage:null,{...draft});
      },
      portrait:node=>{detail=members[node.dataset.member];render();},
      category:node=>{
        category=node.dataset.category;stage=null;scroll=0;switchTo("list");
      },
      route:()=>{stage??=choicesForMap()[0];switchTo("route");},
      list:()=>switchTo("list"),
      map:node=>{stage=node.dataset.directoryMap||null;scroll=picker.scrollTop;switchTo(stage?page:"list");},
      create:()=>{
        previousPage=page;
        const id=stage??choicesForMap()[0];
        draft={stage:id,easy:0,pace:isRaidStage(id)?1:3,raid:1,bank:0,...defaults,open:false,auto:true};
        switchTo("create");
      },
      confirm:()=>{
        const trip=draftTrip();
        if(!ctx.canStart(trip,"coop"))void ctx.enter({trip,open:draft.open,review:draft.open&&!draft.auto});
      },
      "quick-party":()=>ctx.quick(quickPartyTrip(stage)),
      posted:()=>{posted=true;render();},overview:()=>{posted=false;render();},
      "toggle-open":node=>{if(ctx.setOpen(!room.open,!!room.review))node.disabled=true;},
      remove:node=>ctx.removeOffline(Number(node.dataset.partyRemove)),
      trip:()=>ctx.pickTrip(),leave:ctx.leave,ready:ctx.ready,start:coop?.raid?ctx.startRaid:ctx.depart,
      share:ctx.share,"quick-pvp":ctx.quickPvp,
      admit:node=>{if(ctx.admit(node.dataset.admit,true))node.disabled=true;},
      deny:node=>{if(ctx.admit(node.dataset.deny,false))node.disabled=true;},
      invite:async node=>{
        node.disabled=true;
        if(await ctx.invite(invites[node.dataset.index].id))node.textContent=uiText("已邀請");
        else node.disabled=false;
      },
      refresh:()=>render(),
    };
    root.onchange=({target})=>{
      if(room){
        if(target.hasAttribute("data-raid-tank"))ctx.setTank(target.checked);
        if(target.id==="party-auto"&&ctx.setOpen(true,!target.checked))target.disabled=true;
        return;
      }
      if(!draft||busy)return;
      if(target.id==="pd-map"){
        if(isRaidStage(draft.stage)!==isRaidStage(target.value))draft.pace=isRaidStage(target.value)?1:3;
        draft.stage=target.value;
      }else if(target.id==="pd-difficulty")draft[isRaidStage(draft.stage)?"raid":"easy"]=Number(target.value);
      else if(target.id==="pd-bank")draft.bank=Number(target.value);
      else if(target.id==="pd-pace")draft.pace=Number(target.value);
      else if(target.id==="party-open")draft.open=target.checked;
      else if(target.id==="party-auto")draft.auto=target.checked;
      else return;
      render();
    };
    root.onclick=event=>{
      const node=event.target.closest("button[data-party-action]");
      if(menu?.open&&!menu.contains(event.target))menu.open=false;
      if(!node||node.disabled||!root.isConnected)return;
      const key=node.dataset.dismiss??node.dataset.partyAction;
      if((busy||state.challengeLocked)&&!["close","cancel-apply"].includes(key))return;
      actions[key]?.(node);
    };
    root.onkeydown=e=>{
      if(e.key==="Escape"){
        e.preventDefault();e.stopPropagation();
        if(menu?.open)menu.open=false;
        else root.querySelector(".sg-close")?.click();
      }
    };
    paintPortraits(root,members,drawPortrait,jobName);
    const focus=state.removeFocus?root.querySelector(`[data-party-remove="${state.removeFocus}"]`):focusId?root.querySelector("#"+CSS.escape(focusId)):sameTitle&&lastAction?root.querySelector(`[data-party-action="${lastAction}"]`):null;
    (focus??root.querySelector(".sg-close"))?.focus({preventScroll:true});
    if(!directory){
      // A player may start creating before the listing request returns, or
      // carry the form across a change of character.
      if(page==="create"&&!room&&supportsOpen===undefined&&!detail&&!selecting&&!busy){
        listOpenParties(ctx.serverUrl,{stage:draft.stage,onSupport:support=>{
          supportsOpen=true;supportsReview=support.review;
        }}).catch(e=>{
          if(e.message==="directory_unsupported")supportsOpen=supportsReview=false;
        }).finally(()=>{
          if(!root.isConnected||supportsOpen===undefined)return;
          if(!supportsOpen)draft.open=false;
          if(!supportsReview)draft.auto=true;
          render();
        });
      }
      return;
    }
    let stopped=false,timer,previous="",entries=[],initialScroll=sameTitle?listTop:0;
    const active=()=>!stopped&&root.isConnected&&!root.closest(".hidden");
    const reload=root.querySelector("[data-party-refresh]");
    const label=root.querySelector("[data-directory-count]");
    const result=list??root.querySelector(".pd-route-status");
    const own=reviewing?room.listingId:null;
    const update=async()=>{
      if(!active()||reload?.disabled)return;
      clearTimeout(timer);
      if(document.hidden){timer=setTimeout(update,8000);return;}
      if(reload)reload.disabled=true;
      let html="",support;
      const portraits=[];
      try{
        entries=await listOpenParties(ctx.serverUrl,{stage:selection,onSupport:value=>{support=value;}});
        if(!active())return;
        entries=entries.filter(entry=>matches(entry.trip.stage));
        supportsOpen=true;supportsReview=!!support?.review;
        label.textContent=uiText("{0} 支隊伍",entries.length);
        if(own)entries.sort((a,b)=>Number(b.id===own)-Number(a.id===own));
        if(list)html=entries.length?entries.map(r=>card(r,portraits,ctx,selection,own)).join(""):note(selection?uiText("這個關卡目前沒有開放的隊伍。"):uiText("目前沒有開放的隊伍。"));
      }catch(reason){
        if(!active())return;
        const unsupported=reason.message==="directory_unsupported";
        if(unsupported)supportsOpen=supportsReview=false;
        html=warning(unsupported||["rate","upgrade_required"].includes(reason.message)?partyErrorText(reason.message):uiText("無法讀取組隊列表，請重新整理。"));
        label.textContent="";
      }
      const signature=html+JSON.stringify(portraits);
      if(previous!==signature){
        previous=signature;
        const pos=initialScroll||result.scrollTop;initialScroll=0;
        const focused=result.querySelector(":focus")?.dataset.partyJoin;
        result.innerHTML=html;
        members.splice(0,members.length,...portraits);
        paintPortraits(result,members,drawPortrait,jobName);
        result.scrollTop=pos;
        if(focused)result.querySelector(`[data-party-join="${focused}"]`)?.focus({preventScroll:true});
      }
      if(reload)reload.disabled=false;
      if(supportsOpen!==false)timer=setTimeout(update,8000);
    };
    actions.refresh=update;
    actions["join-listing"]=node=>{
      const entry=entries.find(item=>item.id===node.dataset.partyJoin);
      if(!entry||own||ctx.canStart(entry.trip,"coop"))return;
      applying=entry;
      void ctx.enter({listingId:entry.id,review:entry.review});
    };
    stop=()=>{stopped=true;clearTimeout(timer);pickerResize?.disconnect();};
    void update();
  }
  return {show,reset,dispose,clearOverlay,quickWait,supports};
}
