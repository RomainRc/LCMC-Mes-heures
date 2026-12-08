const STORE_KEY='lcdc-time-v1';
const monthNames=['janvier','février','mars','avril','mai','juin','juillet','août','septembre','octobre','novembre','décembre'];
const shortMonths=['janv.','févr.','mars','avr.','mai','juin','juil.','août','sept.','oct.','nov.','déc.'];
const dateFormatters=new Map();
const currencyFormatter=new Intl.NumberFormat('fr-FR',{style:'currency',currency:'EUR',minimumFractionDigits:0,maximumFractionDigits:2});
const defaultState={defaultRateVersion:1,rate:0,contactType:'client',profile:normaliseProfile(),farms:[],entries:[],nonWorkingDays:[],absenceReasons:{},absenceOptions:[],deletedFarmIds:[],lastFarmId:'',lastEntryId:''};
let state=loadState();let activeMonth=new Date();activeMonth.setDate(1);let selectedDate=isoDate(new Date());let installPrompt;let editingEntryId=null;let entryTemplateSourceId=null;
const $=s=>document.querySelector(s);const $$=s=>[...document.querySelectorAll(s)];
// Une réponse réseau ne doit jamais reconstruire un bouton pendant un appui.
const appInteraction={pointers:new Set(),quietUntil:0};
function appInteractionInProgress(){return appInteraction.pointers.size>0||performance.now()<appInteraction.quietUntil}
document.addEventListener('pointerdown',event=>{appInteraction.pointers.add(event.pointerId)},{capture:true,passive:true});
function finishAppInteraction(event){
  appInteraction.pointers.delete(event.pointerId);
  // Le clic est émis après pointerup : laisser sa cible en place jusque-là.
  appInteraction.quietUntil=performance.now()+120;
}
document.addEventListener('pointerup',finishAppInteraction,{capture:true,passive:true});
document.addEventListener('pointercancel',finishAppInteraction,{capture:true,passive:true});
function resetAppInteraction(){appInteraction.pointers.clear();appInteraction.quietUntil=performance.now()+120}
window.addEventListener('blur',resetAppInteraction);
document.addEventListener('visibilitychange',()=>{if(document.hidden)resetAppInteraction()});
function kilometresFor(entry){const n=Number(String(entry.kilometres??'').replace(',','.'));return Number.isFinite(n)&&n>=0?Math.round(n*10)/10:0}
function displayKm(n){return n.toLocaleString('fr-FR',{maximumFractionDigits:1})+' km'}
function totalKm(entries){return Math.round(entries.reduce((n,e)=>n+kilometresFor(e),0)*10)/10}
const kmLabel=document.createElement('label');
kmLabel.textContent='Kilomètres parcourus (aller-retour)';
const kmInput=document.createElement('input');kmInput.id='entryKilometres';kmInput.type='text';kmInput.inputMode='decimal';kmInput.placeholder='Ex. 24,5';
kmLabel.appendChild(kmInput);
const kmHelp=document.createElement('small');kmHelp.textContent='Facultatif. Total pour cette intervention. Ne recompte pas un trajet déjà saisi ailleurs.';kmHelp.style.cssText='font-weight:400;line-height:1.4';kmLabel.appendChild(kmHelp);
$('#entryNotes').closest('label').insertAdjacentElement('beforebegin',kmLabel);
const kmMonthly=$('#monthlyKilometres');
function validDayDate(value){return typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&isoDate(localDate(value))===value}
function normaliseContactType(type){return type==='employer'?'employer':'client'}
function contactNoun(){return state.contactType==='employer'?'employeur':'client'}
function renderContactLabels(){
  const type=state.contactType,employer=type==='employer',noun=contactNoun();
  $('#contactType').value=type;
  $$('[data-employer-text]').forEach(label=>{
    const text=employer?label.dataset.employerText:label.dataset.clientText;
    if(label.textContent!==text)label.textContent=text;
  });
  $('#homeClientPrev').setAttribute('aria-label',`${capitalize(noun)} précédent`);
  $('#homeClientNext').setAttribute('aria-label',`${capitalize(noun)} suivant`);
  $('#homeClientPosition').setAttribute('aria-label',`Position du ${noun}`);
}
function normaliseProfile(profile){
  const field=(value,limit)=>typeof value==='string'?value.trim().replace(/\s+/g,' ').slice(0,limit):'';
  return {name:field(profile?.name,80),company:field(profile?.company,100),town:field(profile?.town,60)};
}
function renderProfile(){
  const {name,company,town}=state.profile;
  const title=name||company;
  $('#profileDisplayName').textContent=title||'Ton profil';
  $('#profileDisplayCompany').textContent=company;
  $('#profileDisplayCompany').hidden=!name||!company;
  $('#profileDisplayTown').textContent=town;
  $('#profileDisplayTown').hidden=!town;
  $('#profileInitials').textContent=title.split(/\s+/).slice(0,2).map(word=>Array.from(word)[0]||'').join('').toLocaleUpperCase('fr');
  $('#profileInitials').hidden=!title;
  $('#profileAvatarIcon').toggleAttribute('hidden',!!title);
}
function openProfileForm(){
  $('#profileName').value=state.profile.name;
  $('#profileCompany').value=state.profile.company;
  $('#profileTown').value=state.profile.town;
  $('#profileDialog').showModal();
}
function applyProfile(event){
  event.preventDefault();
  state.profile=normaliseProfile(Object.fromEntries(new FormData(event.currentTarget)));
  saveState();$('#profileDialog').close();toast('Profil enregistré');
}

function optionalRate(value){
  if(value===null||value===undefined||value==='')return undefined;
  const n=Number(value);
  return Number.isFinite(n)&&n>=0?Math.round(n*100)/100:undefined;
}
function migrateDefaultRate(data){
  if(data.defaultRateVersion===1)return data;
  const updated={...data,defaultRateVersion:1};
  if(optionalRate(data.rate)!==25)return updated;
  // Figer la valeur effectivement utilisée par chaque ancienne saisie avant de changer le défaut.
  const farmRates=new Map((data.farms||[]).map(farm=>[farm.id,optionalRate(farm.hourlyRate)]));
  updated.entries=(data.entries||[]).map(entry=>optionalRate(entry.hourlyRate)===undefined
    ?{...entry,hourlyRate:farmRates.get(entry.farmId)??25}:entry);
  updated.rate=0;
  return updated;
}
function farmRate(id){return optionalRate(getFarm(id).hourlyRate)??state.rate}
function appliedRate(entry){return optionalRate(entry.hourlyRate)??farmRate(entry.farmId)}
function amountCents(entry){return Math.round(Math.round(hoursFor(entry)*60)*Math.round(appliedRate(entry)*100)/60)}
function totalRevenue(entries){return entries.reduce((sum,e)=>sum+amountCents(e),0)/100}
function reasonText(text){return typeof text==='string'?text.trim().slice(0,60):''}
function absenceDetails(data,days){
  const reasons={};
  for(const date of days){const reason=reasonText(data.absenceReasons?.[date]);if(reason)reasons[date]=reason}
  const custom=Array.isArray(data.absenceOptions)?data.absenceOptions.map(reasonText).filter(Boolean):[];
  return {absenceReasons:reasons,absenceOptions:[...new Set(custom)].sort()};
}
function absenceLabel(date){return state.absenceReasons?.[date]||'Non travaillé'}
function absenceDates(date,scope){
  if(!validDayDate(date))return [];
  if(scope!=='week')return [date];
  const monday=localDate(date);monday.setDate(monday.getDate()-(monday.getDay()+6)%7);
  return Array.from({length:7},(_,i)=>isoDate(new Date(monday.getFullYear(),monday.getMonth(),monday.getDate()+i)));
}
function openAbsence(date){
  const form=$('#absenceForm');form.reset();$('#absenceDate').value=date;
  const chosen=absenceLabel(date);
  const reasons=[...new Set(['Non travaillé','RTT','Vacances','Arrêt de travail',...state.absenceOptions,chosen])];
  const select=$('#absenceReason');select.replaceChildren(...reasons.map(r=>new Option(r,r)),new Option('Ajouter un motif…',''));
  select.value=chosen;refreshAbsence();$('#absenceDialog').showModal();
}
function refreshAbsence(){
  const custom=$('#absenceReason').value==='';$('#customReasonLabel').hidden=!custom;$('#customReason').required=custom;
  const dates=absenceDates($('#absenceDate').value,$('#absenceScope').value);
  const worked=new Set(state.entries.map(e=>e.date)),blocked=dates.filter(d=>worked.has(d)).length;
  const old=dates.filter(d=>isNonWorkingDay(d));const count=dates.length-blocked;
  const range=dates.length>1?`Du ${formatDate(dates[0],{day:'numeric',month:'short'})} au ${formatDate(dates.at(-1),{day:'numeric',month:'short',year:'numeric'})}. `:'';
  $('#absencePreview').textContent=dates.length?`${range}${count} jour${count>1?'s':''} à marquer.`+(blocked?` Heures déjà saisies conservées sur ${blocked} jour${blocked>1?'s':''}.`:'')+(dates.length>1&&old.length?' Le motif choisi remplacera les motifs déjà indiqués sur cette période.':''):'';
  $('#absenceClear').hidden=!old.length;$('#absenceSave').disabled=!count;
}
function applyAbsence(clear=false){
  const dates=absenceDates($('#absenceDate').value,$('#absenceScope').value);if(!dates.length)return;
  const custom=$('#absenceReason').value==='';const reason=reasonText(custom?$('#customReason').value:$('#absenceReason').value);
  if(!clear&&!reason){$('#customReason').focus();return}
  const worked=new Set(state.entries.map(e=>e.date));const eligible=dates.filter(d=>!worked.has(d));if(!eligible.length)return;
  const days=new Set(state.nonWorkingDays);
  for(const date of eligible){
    if(clear){days.delete(date);delete state.absenceReasons[date]}
    else{days.add(date);state.absenceReasons[date]=reason}
  }
  if(custom&&!clear&&!state.absenceOptions.includes(reason))state.absenceOptions.push(reason);
  state.nonWorkingDays=[...days];saveState();$('#absenceDialog').close();toast(clear?'Période remise à renseigner':`${reason} enregistré`);
}
function openFarmForm(id=''){
  const f=id?getFarm(id):null,form=$('#farmForm');form.reset();form.dataset.id=id;
  const noun=contactNoun();
  form.querySelector('.eyebrow').textContent=f?'Fiche':'Nouveau '+noun;
  form.querySelector('h2').textContent=f?'Modifier la fiche':'Ajouter un '+noun;
  form.querySelector('[type=submit]').textContent=f?'Enregistrer':'Ajouter';
  $('#farmName').value=f?.name||'';$('#farmTown').value=f?.town||'';
  if(f)$('#farmColor').value=f.color;
  $('#farmRate').value=f?.hourlyRate??'';$('#farmRate').placeholder=`Par défaut : ${state.rate} €/h`;
  $('#applyRateLabel').hidden=!f||!state.entries.some(e=>e.farmId===id);$('#farmDialog').showModal();
}
function saveFarmForm(event){
  event.preventDefault();const form=event.currentTarget,id=form.dataset.id;
  const name=$('#farmName').value.trim();if(!name){$('#farmName').focus();return}
  const rate=optionalRate($('#farmRate').value),old=id?state.farms.find(f=>f.id===id):null;
  if(id&&!old)return;
  if(old){
    for(const entry of state.entries.filter(e=>e.farmId===id)){
      if($('#applyRateHistory').checked)entry.hourlyRate=rate??state.rate;
      else if(optionalRate(entry.hourlyRate)===undefined)entry.hourlyRate=appliedRate(entry);
    }
  }
  const farm=old||{id:crypto.randomUUID()};Object.assign(farm,{name,town:$('#farmTown').value.trim(),color:$('#farmColor').value||farm.color||'#28755b'});
  if(rate===undefined)delete farm.hourlyRate;else farm.hourlyRate=rate;
  if(!old)state.farms.push(farm);
  saveState();$('#farmDialog').close();toast(old?'Fiche enregistrée':`${capitalize(contactNoun())} ajouté`);
}

// Ces dates sont séparées des saisies : elles ne comptent jamais comme du travail.
function normaliseNonWorkingDays(days,entries,strict=false){
  if(days===undefined)return [];
  if(!Array.isArray(days)){
    if(strict)throw Error('La liste des journées non travaillées est invalide.');
    return [];
  }
  if(strict&&days.some(date=>!validDayDate(date)))throw Error('Une date non travaillée est invalide.');
  const worked=new Set(entries.map(entry=>entry.date));
  // Une saisie d'heures est toujours conservée, même après une fusion hors ligne.
  return [...new Set(days.filter(date=>validDayDate(date)&&!worked.has(date)))].sort();
}
// Garder la fiche permet de conserver le nom du client dans les anciennes heures.
function normaliseDeletedFarmIds(ids,strict=false){
  if(ids===undefined)return [];
  const valid=id=>typeof id==='string'&&id!=='undefined'&&/^[\w-]+$/.test(id);
  if(!Array.isArray(ids)){
    if(strict)throw Error('La liste des clients supprimés est invalide.');
    return [];
  }
  if(strict&&ids.some(id=>!valid(id)))throw Error('Un identifiant de client supprimé est invalide.');
  return [...new Set(ids.filter(valid))].sort();
}
function activeFarms(){const deleted=new Set(state.deletedFarmIds);return state.farms.filter(farm=>!deleted.has(farm.id))}
function preferredEntryFarmId(){
  const farms=activeFarms(),ids=new Set(farms.map(farm=>farm.id));
  // Préférence conservée sur cet appareil et dans ses sauvegardes, sans conflit de synchronisation.
  if(ids.has(state.lastFarmId))return state.lastFarmId;
  // À la première ouverture après la mise à jour, reprendre le dernier client de l'historique actif.
  let latest=null;
  for(const entry of state.entries)if(ids.has(entry.farmId)&&(!latest||entry.date>=latest.date))latest=entry;
  return latest?.farmId||farms[0]?.id||'';
}
function loadState(){
  try{
    const stored=JSON.parse(localStorage.getItem(STORE_KEY)||'null');
    const loaded={...structuredClone(defaultState),...migrateDefaultRate(stored||{})};
    loaded.nonWorkingDays=normaliseNonWorkingDays(loaded.nonWorkingDays,loaded.entries);
    loaded.deletedFarmIds=normaliseDeletedFarmIds(loaded.deletedFarmIds);
    loaded.profile=normaliseProfile(loaded.profile);
    loaded.contactType=normaliseContactType(loaded.contactType);
    loaded.rate=optionalRate(loaded.rate)??defaultState.rate;
    Object.assign(loaded,absenceDetails(loaded,loaded.nonWorkingDays));
    if(stored&&stored.defaultRateVersion!==1){
      try{localStorage.setItem(STORE_KEY,JSON.stringify(loaded))}catch{/* Réessayer à la prochaine sauvegarde. */}
    }
    return loaded;
  }catch{return structuredClone(defaultState)}
}
function saveState(){state.nonWorkingDays=normaliseNonWorkingDays(state.nonWorkingDays,state.entries);Object.assign(state,absenceDetails(state,state.nonWorkingDays));state.deletedFarmIds=normaliseDeletedFarmIds(state.deletedFarmIds);localStorage.setItem(STORE_KEY,JSON.stringify(state));renderAll()}
function isNonWorkingDay(date){return state.nonWorkingDays.includes(date)&&!state.entries.some(entry=>entry.date===date)}
function setDayNonWorking(date,checked){
  if(!validDayDate(date))return;
  if(checked&&state.entries.some(entry=>entry.date===date)){
    renderSelectedDay();toast('Des heures sont déjà enregistrées pour ce jour.');return;
  }
  const days=new Set(state.nonWorkingDays);
  if(checked)days.add(date);else days.delete(date);
  state.nonWorkingDays=[...days];
  saveState();
  $('#nonWorkingDay')?.focus({preventScroll:true});
  toast(checked?'Journée marquée non travaillée':'Journée à nouveau à renseigner');
}
function isoDate(d){return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`}
function localDate(value){const [y,m,d]=value.split('-').map(Number);return new Date(y,m-1,d)}
function formatDate(value,opts={weekday:'long',day:'numeric',month:'long'}){const key=JSON.stringify(opts);let formatter=dateFormatters.get(key);if(!formatter){formatter=new Intl.DateTimeFormat('fr-FR',opts);dateFormatters.set(key,formatter)}return formatter.format(localDate(value))}
function decimalHours(s,e){if(!s||!e)return 0;const [sh,sm]=s.split(':').map(Number),[eh,em]=e.split(':').map(Number);return Math.max(0,(eh*60+em-sh*60-sm)/60)}
function hoursFor(e){return Math.max(0,decimalHours(e.morningStart,e.morningEnd)+decimalHours(e.afternoonStart,e.afternoonEnd)-(Number(e.breakMinutes)||0)/60)}
function entryTimeIssue(entry){
  const minutes=value=>/^([01]\d|2[0-3]):[0-5]\d$/.test(value)?Number(value.slice(0,2))*60+Number(value.slice(3)):NaN;
  let total=0;
  for(const [start,end,label] of [['morningStart','morningEnd','du matin'],['afternoonStart','afternoonEnd','de l’après-midi']]){
    if(Boolean(entry[start])!==Boolean(entry[end]))return {message:'Complète le début et la fin '+label+'.',fields:[entry[start]?end:start]};
    if(!entry[start])continue;
    const from=minutes(entry[start]),to=minutes(entry[end]);
    if(!Number.isFinite(from)||!Number.isFinite(to))return {message:'Vérifie les horaires '+label+'.',fields:[start,end]};
    if(to<=from)return {message:'La fin '+label+' doit être après son heure de début.',fields:[start,end]};
    total+=to-from;
  }
  if(entry.morningEnd&&entry.afternoonStart&&minutes(entry.afternoonStart)<minutes(entry.morningEnd)){
    return {message:'Les horaires se chevauchent : l’après-midi doit commencer après la fin du matin.',fields:['morningEnd','afternoonStart']};
  }
  const pause=Number(entry.breakMinutes??0);
  if(!Number.isFinite(pause)||pause<0||!Number.isInteger(pause))return {message:'Indique une pause en minutes entières, supérieure ou égale à zéro.',fields:['breakMinutes']};
  if(!total)return {message:'Renseigne au moins une plage horaire complète.',fields:['morningStart']};
  if(pause>=total)return {message:'La pause doit être plus courte que le temps de travail saisi.',fields:['breakMinutes']};
  return null;
}
function entryOverlapIssue(draft,entries,editingId){
  const periods=[['morningStart','morningEnd'],['afternoonStart','afternoonEnd']];
  const sameDay=entries.filter(item=>item.date===draft.date&&item.id!==editingId);
  for(const [start,end] of periods){
    if(!draft[start]||!draft[end])continue;
    for(const other of sameDay){
      for(const [from,to] of periods){
        if(other[from]&&other[to]&&other[from]<other[to]&&draft[start]<other[to]&&other[from]<draft[end]){
          const farm=getFarm(other.farmId).name;
          return {message:`Ce créneau chevauche la saisie de ${farm} (${other[from]}–${other[to]}).`,fields:[start,end]};
        }
      }
    }
  }
  return null;
}
function isEmptyEntryDraft(entry){
  return ['morningStart','morningEnd','afternoonStart','afternoonEnd'].every(field=>!entry[field])&&Number(entry.breakMinutes??0)===0&&Number(entry.kilometres??0)===0&&!String(entry.notes||'').trim();
}
function displayHours(n){const h=Math.floor(n),m=Math.round((n-h)*60);return m?`${h} h ${String(m).padStart(2,'0')}`:`${h} h`}
function monthEntries(){
  const prefix=isoDate(activeMonth).slice(0,7)+'-';
  return state.entries.filter(entry=>entry.date.startsWith(prefix));
}
function getFarm(id){return state.farms.find(f=>f.id===id)||{name:'Fiche supprimée',town:'',color:'#698094'}}
function euro(n){return currencyFormatter.format(n)}
function renderStats(){
  const entries=monthEntries(),hours=entries.reduce((sum,entry)=>sum+hoursFor(entry),0),days=new Set(entries.map(entry=>entry.date)).size;
  kmMonthly.textContent=displayKm(totalKm(entries));
  $('#statHours').textContent=displayHours(hours);$('#statRevenue').textContent=euro(totalRevenue(entries));
  $('#statDays').textContent=days;$('#statDaysUnit').textContent=days===1?'jour':'jours';$('#statDaysLabel').textContent=days===1?'travaillé':'travaillés';
  $('#statAverage').textContent=displayHours(days?hours/days:0);
  $('#monthPicker').textContent=`${capitalize(monthNames[activeMonth.getMonth()])} ${activeMonth.getFullYear()}`;
  ['statHours','statRevenue','monthlyKilometres','statAverage'].forEach(id=>$(`#${id}`).classList.toggle('stat-value-long',$(`#${id}`).textContent.length>8));
}
const homeClientSummary={clients:[],index:0,context:'',date:''};

function renderHomeClients(){
  const today=isoDate(new Date());
  const currentMonth=today.startsWith(isoDate(activeMonth).slice(0,7));
  // Les anciennes versions créaient cette fiche automatiquement. Une fois renommée, elle est utilisable.
  const farms=activeFarms().filter(farm=>!(farm.id==='lcdc'&&farm.name==='Client principal'));
  const farmIds=new Set(farms.map(farm=>farm.id));
  // Pour un mois passé, ouvrir la dernière semaine travaillée chez un client du bilan.
  const date=currentMonth?today:monthEntries().reduce((latest,entry)=>farmIds.has(entry.farmId)&&entry.date>latest?entry.date:latest,'');
  const week=absenceDates(date,'week');
  const [monday]=week,sunday=week.at(-1);
  const entries=week.length?state.entries.filter(entry=>farmIds.has(entry.farmId)&&entry.date>=monday&&entry.date<=sunday):[];
  entries.sort((a,b)=>Number(b.date===date)-Number(a.date===date)||b.date.localeCompare(a.date)
    ||Number(b.id===state.lastEntryId)-Number(a.id===state.lastEntryId)
    ||(b.afternoonEnd||b.morningEnd||'').localeCompare(a.afternoonEnd||a.morningEnd||''));
  const clients=new Map();
  for(const entry of entries){
    if(!clients.has(entry.farmId))clients.set(entry.farmId,[]);
    clients.get(entry.farmId).push(entry);
  }
  // Les fiches sans saisie restent consultables après celles travaillées dans la semaine.
  if(date){
    for(const farm of farms){
      if(!clients.has(farm.id))clients.set(farm.id,[]);
    }
  }
  const summary=homeClientSummary;
  const selected=summary.clients[summary.index]?.[0];
  const context=`${date}/${entries[0]?.id||''}`;
  summary.clients=[...clients];
  summary.index=context===summary.context?Math.max(0,summary.clients.findIndex(([id])=>id===selected)):0;
  summary.context=context;
  summary.date=date;
  $('#homeClientEmpty').textContent=farms.length?'Aucune heure enregistrée pour ce mois.':`Aucun ${contactNoun()} enregistré.`;
  $('#homeClientDetails').hidden=!clients.size;
  $('#homeClientEmpty').hidden=!!clients.size;
  $('#homeClientNav').hidden=!clients.size;
  $('#homeClientPosition').hidden=clients.size<2;
  if(!clients.size)return;
  const shortDate={day:'numeric',month:'short'};
  $('#homeClientDayLabel').textContent=date===today?'Aujourd’hui':formatDate(date,shortDate);
  $('#homeClientWeekLabel').textContent=`${formatDate(monday,shortDate)} – ${formatDate(sunday,shortDate)}`;
  showHomeClient();
}

function showHomeClient(){
  const {clients,index,date}=homeClientSummary;
  const [id,entries]=clients[index];
  const today=entries.filter(entry=>entry.date===date);
  const sumHours=rows=>displayHours(rows.reduce((minutes,row)=>minutes+Math.round(hoursFor(row)*60),0)/60);
  $('#homeClientName').textContent=getFarm(id).name;
  $('#homeClientDayHours').textContent=sumHours(today);
  $('#homeClientDayRevenue').textContent=euro(totalRevenue(today));
  $('#homeClientWeekHours').textContent=sumHours(entries);
  $('#homeClientWeekRevenue').textContent=euro(totalRevenue(entries));
  $('#homeClientPosition').textContent=`${index+1} / ${clients.length}`;
  $('#homeClientPrev').disabled=clients.length<2;
  $('#homeClientNext').disabled=clients.length<2;
}

function moveHomeClient(delta){
  const summary=homeClientSummary;
  const count=summary.clients.length;
  if(count<2)return;
  summary.index=(summary.index+delta+count)%count;
  showHomeClient();
}

const clientCard=$('#homeClientSummary');
let clientSwipe=null;
$('#homeClientPrev').onclick=()=>moveHomeClient(-1);
$('#homeClientNext').onclick=()=>moveHomeClient(1);
clientCard.addEventListener('pointerdown',event=>{
  if(!event.isPrimary||event.button!==0||event.target.closest('button')||homeClientSummary.clients.length<2)return;
  clientSwipe={id:event.pointerId,x:event.clientX,y:event.clientY};
});
clientCard.addEventListener('pointerup',event=>{
  if(clientSwipe?.id!==event.pointerId)return;
  const x=event.clientX-clientSwipe.x,y=event.clientY-clientSwipe.y;
  clientSwipe=null;
  if(Math.abs(x)>=40&&Math.abs(x)>1.4*Math.abs(y))moveHomeClient(x<0?1:-1);
});
clientCard.addEventListener('pointercancel',event=>{if(clientSwipe?.id===event.pointerId)clientSwipe=null});
clientCard.addEventListener('keydown',event=>{
  if(event.key!=='ArrowLeft'&&event.key!=='ArrowRight')return;
  event.preventDefault();
  moveHomeClient(event.key==='ArrowLeft'?-1:1);
});

function renderHomeDay(){
  const today=isoDate(new Date()),entries=state.entries.filter(entry=>entry.date===today);
  const off=isNonWorkingDay(today),button=$('#homeDayOff');
  button.classList.toggle('is-day-off',off);button.setAttribute('aria-pressed',String(off));
  button.querySelector('span').textContent=off?absenceLabel(today)+' ✓':'Non travaillé';
  button.title='Choisir le motif d’une journée ou d’une semaine non travaillée';
  $('#todayLabel').textContent=capitalize(formatDate(today));
  $('#homeDayHours').textContent=displayHours(reportMinutes(entries)/60);
  $('#homeAddLabel').textContent=activeFarms().length?'Ajouter mes heures':`Ajouter mon premier ${contactNoun()}`;
  const visits=[];
  for(const entry of entries){
    for(const period of ['morning','afternoon']){
      const start=entry[period+'Start'],end=entry[period+'End'];
      if(start&&end)visits.push({entry,start,end});
    }
  }
  visits.sort((a,b)=>a.start.localeCompare(b.start)||a.end.localeCompare(b.end));
  $('#homeVisits').innerHTML=visits.length?visits.map(({entry,start,end})=>{
    const name=escapeHtml(getFarm(entry.farmId).name),time=escapeHtml(start+'–'+end);
    return `<button class="home-visit" type="button" data-home-edit="${escapeHtml(entry.id)}" aria-label="Modifier ${name}, ${time}">
      <span class="visit-time">${time}</span><strong>${name}</strong><svg class="ui-icon" aria-hidden="true"><use href="#ui-chevron"/></svg>
    </button>`;
  }).join(''):'';
}
$('#homeVisits').onclick=event=>{
  const button=event.target.closest('[data-home-edit]');
  if(button)openEntry(isoDate(new Date()),button.dataset.homeEdit);
};
function renderRecent(){
  const rows=[...state.entries].sort((a,b)=>b.date.localeCompare(a.date)).slice(0,3);
  $('#recentEntries').innerHTML=rows.length?rows.map(e=>{
    const d=localDate(e.date),f=getFarm(e.farmId),h=hoursFor(e);
    const editLabel=`Modifier la journée du ${formatDate(e.date)}`;
    return `<article class="entry-item" data-entry-id="${escapeHtml(e.id)}" tabindex="0" aria-describedby="recentEntriesHint"><div class="entry-date"><strong>${d.getDate()}</strong><span>${shortMonths[d.getMonth()]}</span></div><div class="entry-info"><strong>${escapeHtml(f.name)}</strong></div><div class="entry-hours"><strong>${displayHours(h)}</strong><button class="edit-inline" type="button" data-edit="${escapeHtml(e.id)}" aria-label="${escapeHtml(editLabel)}"><svg class="ui-icon" aria-hidden="true"><use href="#ui-chevron"/></svg></button></div></article>`;
  }).join(''):'<div class="empty">Aucune heure enregistrée pour le moment.</div>';
  bindEditButtons();
}
function formatSchedule(e){const parts=[];if(e.morningStart&&e.morningEnd)parts.push(`${e.morningStart}–${e.morningEnd}`);if(e.afternoonStart&&e.afternoonEnd)parts.push(`${e.afternoonStart}–${e.afternoonEnd}`);return parts.join(' · ')||'Horaires non renseignés'}
function renderEntryFarmOptions(selectedId='',historicalEntry=null){
  const farms=activeFarms();
  const historical=historicalEntry&&!farms.some(farm=>farm.id===historicalEntry.farmId);
  if(historical)farms.push({id:historicalEntry.farmId,...getFarm(historicalEntry.farmId)});
  const noun=contactNoun();
  $('#entryFarm').innerHTML=`<option value="">Choisir un ${noun}</option>`+farms.map(farm=>`<option value="${escapeHtml(farm.id)}">${escapeHtml(farm.name)}${historical&&farm.id===historicalEntry.farmId?' (fiche supprimée)':''}</option>`).join('');
  $('#entryFarm').value=farms.some(farm=>farm.id===selectedId)?selectedId:'';
  $('#deletedFarmNotice').hidden=!(historical&&selectedId===historicalEntry.farmId);
  const direct=farms.length>1&&farms.length<=5&&!historical;
  $('#entryFarmLabel').hidden=direct;
  $('#entryFarm').required=!direct;
  $('#farmPicker').hidden=!direct;
  $('#farmPickButtons').innerHTML=direct?farms.map(farm=>`<button type="button" data-pick-farm="${escapeHtml(farm.id)}" aria-pressed="${farm.id===selectedId}">${escapeHtml(farm.name)}</button>`).join(''):'';

}
let farmPeriod='day';
$$('[data-farm-period]').forEach(button=>button.onclick=()=>{
  farmPeriod=button.dataset.farmPeriod;
  renderFarms();
});
$('#farmDay').onchange=event=>{
  if(!validDayDate(event.target.value)){event.target.value=selectedDate;return}
  selectedDate=event.target.value;
  activeMonth=localDate(selectedDate);activeMonth.setDate(1);
  renderAll();
};
function renderFarms(){
  const farms=activeFarms(),month=isoDate(activeMonth).slice(0,7);
  const daily=farmPeriod==='day',monthly=farmPeriod==='month';
  const byFarm=new Map();
  for(const entry of state.entries){
    if(daily&&entry.date!==selectedDate||monthly&&!entry.date.startsWith(month+'-'))continue;
    if(!byFarm.has(entry.farmId))byFarm.set(entry.farmId,[]);
    byFarm.get(entry.farmId).push(entry);
  }
  $$('[data-farm-period]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.farmPeriod===farmPeriod)));
  $('#farmDay').value=selectedDate;
  $('#farmDay').hidden=!daily;
  $('#farmPeriodLabel').hidden=daily;
  $('#farmPeriodLabel').textContent=monthly?pdfMonthLabel(month):'Depuis le début';
  $('#farmList').innerHTML=farms.map(farm=>{
    const visits=byFarm.get(farm.id)||[];
    const total=reportMinutes(visits);
    const schedules=daily&&visits.length?visits.sort(compareEntryStarts).map(entry=>escapeHtml(formatSchedule(entry))).join(' · '):'';
    return `<article class="farm-item" data-farm-id="${escapeHtml(farm.id)}"><span class="farm-color" style="background:${farm.color}"></span><div class="farm-info"><strong>${escapeHtml(farm.name)}</strong><span>${escapeHtml(farm.town||'Commune non renseignée')}</span><span>${euro(farmRate(farm.id))} / h</span></div><div class="farm-actions"><div class="farm-totals">${displayHours(total/60)}</div><button type="button" class="delete-farm-button" data-delete-farm="${escapeHtml(farm.id)}" aria-label="Supprimer ${escapeHtml(farm.name)}">Supprimer</button></div>${schedules?`<p class="farm-visits">${schedules}</p>`:''}<div class="client-tools"><button type="button" data-client-entry="${escapeHtml(farm.id)}">Ajouter des heures</button><button type="button" data-client-edit="${escapeHtml(farm.id)}">Modifier le taux horaire</button><button type="button" data-client-report="${escapeHtml(farm.id)}">Relevé / PDF</button></div></article>`;}).join('')||`<div class="empty">Aucun ${contactNoun()} dans ta liste. Appuie sur « + Ajouter » pour en créer un.</div>`;
  $$('[data-client-edit]').forEach(b=>b.onclick=()=>openFarmForm(b.dataset.clientEdit));
  $$('[data-client-entry]').forEach(b=>b.onclick=()=>openEntry(daily?selectedDate:isoDate(new Date()),null,null,b.dataset.clientEntry));
  $$('[data-client-report]').forEach(b=>b.onclick=()=>openClientReport(b.dataset.clientReport));
  $$('[data-delete-farm]').forEach(button=>button.onclick=()=>requestFarmDeletion(button.dataset.deleteFarm));
}
let pendingFarmDeletionId=null;
function requestFarmDeletion(id){
  if(document.querySelector('dialog[open]'))return;
  const farm=activeFarms().find(item=>item.id===id);if(!farm)return;
  pendingFarmDeletionId=id;
  const entries=state.entries.filter(entry=>entry.farmId===id),days=new Set(entries.map(entry=>entry.date)).size;
  const hours=entries.reduce((sum,entry)=>sum+hoursFor(entry),0);
  $('#deleteFarmSummary').innerHTML=`<div class="deletion-entry"><strong>${escapeHtml(farm.name)}</strong>${farm.town?`<span>${escapeHtml(farm.town)}</span>`:''}<span>${entries.length?`${days} ${days>1?'journées conservées':'journée conservée'} · ${displayHours(hours)} · ${displayKm(totalKm(entries))}`:'Aucune heure liée à cette fiche.'}</span></div>`;
  $('#deleteFarmDialog').showModal();
}
function cancelFarmDeletion(){pendingFarmDeletionId=null;$('#deleteFarmDialog').close()}
$('#deleteFarmCancel').onclick=cancelFarmDeletion;
$('#deleteFarmClose').onclick=cancelFarmDeletion;
$('#deleteFarmDialog').addEventListener('cancel',()=>{pendingFarmDeletionId=null});
$('#deleteFarmDialog').addEventListener('close',()=>{pendingFarmDeletionId=null});
$('#deleteFarmConfirm').onclick=()=>{
  const id=pendingFarmDeletionId;
  if(!id)return;
  const exists=activeFarms().some(farm=>farm.id===id);
  cancelFarmDeletion();
  if(!exists)return;
  state.deletedFarmIds.push(id);
  saveState();
  $('#addFarmButton').focus({preventScroll:true});
  toast('Fiche supprimée — historique conservé');
};
function renderCalendar(){
  const y=activeMonth.getFullYear(),m=activeMonth.getMonth(),start=new Date(y,m,1),gridStart=new Date(y,m,1-((start.getDay()+6)%7));
  $('#calendarTitle').textContent=`${capitalize(monthNames[m])} ${y}`;
  const worked=new Set(state.entries.map(entry=>entry.date)),daysOff=new Set(state.nonWorkingDays);
  let html='';
  for(let i=0;i<42;i++){
    const d=new Date(gridStart);d.setDate(gridStart.getDate()+i);
    const iso=isoDate(d),has=worked.has(iso),off=!has&&daysOff.has(iso),selected=iso===selectedDate;
    const label=capitalize(formatDate(iso,{weekday:'long',day:'numeric',month:'long',year:'numeric'}))+', '+(has?'heures enregistrées':off?absenceLabel(iso):'à renseigner');
    html+=`<button type="button" class="day ${d.getMonth()!==m?'other':''} ${iso===isoDate(new Date())?'today':''} ${has?'has-hours':''} ${off?'is-non-working':''} ${selected?'selected':''}" data-date="${iso}" aria-haspopup="dialog" aria-controls="dayDialog" aria-label="${escapeHtml(label)}" aria-pressed="${selected}"><span class="day-number">${d.getDate()}</span>${has?'<i aria-hidden="true"></i>':''}</button>`;
  }
  $('#calendarGrid').innerHTML=html;
  $$('.day').forEach(button=>button.onclick=()=>selectCalendarDay(button.dataset.date));
  if($('#dayDialog').open)renderSelectedDay();
}
function selectCalendarDay(date){
  selectedDate=date;
  $$('#calendarGrid .day').forEach(button=>{
    const selected=button.dataset.date===date;
    button.classList.toggle('selected',selected);
    button.setAttribute('aria-pressed',String(selected));
  });
  renderSelectedDay();
  if(!$('#dayDialog').open)$('#dayDialog').showModal();
}
$('#dayDialog').addEventListener('close',()=>{
  if($('#calendarView').classList.contains('active')&&!document.querySelector('dialog[open]')){
    $('#calendarGrid .day.selected')?.focus({preventScroll:true});
  }
});
function compareEntryStarts(a,b){
  const first=entry=>entry.morningStart||entry.afternoonStart||'';
  return first(a).localeCompare(first(b))||getFarm(a.farmId).name.localeCompare(getFarm(b.farmId).name);
}
function renderDayEntry(entry){
  const name=escapeHtml(getFarm(entry.farmId).name);
  const id=escapeHtml(entry.id);
  return `<article class="day-detail-entry">
    <div class="day-detail-heading"><strong>${name}</strong><b>${displayHours(hoursFor(entry))}</b></div>
    <p>${escapeHtml(formatSchedule(entry))}</p>
    <p>${entry.breakMinutes?`Pause : ${Number(entry.breakMinutes)} min · `:''}${displayKm(kilometresFor(entry))}</p>
    ${entry.notes?`<p class="day-detail-notes">${escapeHtml(entry.notes)}</p>`:''}
    <div class="day-detail-actions">
      <button type="button" class="primary-button" data-day-edit="${id}" aria-label="Modifier la saisie · ${name}">Modifier la saisie</button>
      <button type="button" class="text-button" data-day-delete="${id}" aria-label="Supprimer la saisie · ${name}">Supprimer</button>
    </div>
  </article>`;
}
function renderSelectedDay(){
  const rows=state.entries.filter(entry=>entry.date===selectedDate).sort(compareEntryStarts);
  const off=isNonWorkingDay(selectedDate);
  $('#dayTitle').textContent=capitalize(formatDate(selectedDate,{weekday:'long',day:'numeric',month:'long',year:'numeric'}));
  const detail=$('#selectedDay');
  const addButton='<button type="button" class="outline-button day-add-hours" id="addSelectedDayHours">Ajouter mes heures</button>';
  detail.innerHTML=rows.length
    ? `<p class="day-total">Total de la journée <strong>${displayHours(rows.reduce((sum,e)=>sum+hoursFor(e),0))}</strong></p>${addButton}${rows.map(renderDayEntry).join('')}`
    : `<p>${off?escapeHtml(absenceLabel(selectedDate)):'Aucune heure enregistrée.'}</p>
       ${addButton}
       <label class="day-off-toggle ${off?'is-checked':''}" for="nonWorkingDay">
         <input id="nonWorkingDay" type="checkbox" ${off?'checked':''}><span>Journée non travaillée</span>
       </label>`;
  const dayOff=$('#nonWorkingDay');
  if(dayOff)dayOff.onchange=()=>{
    if(dayOff.checked){dayOff.checked=false;openAbsence(selectedDate)}
    else setDayNonWorking(selectedDate,false);
  };
  const add=$('#addSelectedDayHours');
  if(add)add.onclick=()=>openEntry(selectedDate,null,null,rows.length?'':preferredEntryFarmId());
  detail.querySelectorAll('[data-day-edit]').forEach(button=>{
    button.onclick=()=>openEntry(selectedDate,button.dataset.dayEdit);
  });
  detail.querySelectorAll('[data-day-delete]').forEach(button=>{
    button.onclick=()=>requestEntryDeletion([button.dataset.dayDelete]);
  });
}
// Le calendrier, les fiches et le sélecteur PDF sont construits à l’ouverture de leur onglet.
function renderTab(view){
  if(view==='calendar')renderCalendar();
  if(view==='farms')renderFarms();
  if(view==='profile')renderPdfMonthPicker();
}
function renderAll(){
  renderContactLabels();
  renderStats();
  renderHomeClients();
  renderRecent();
  renderHomeDay();
  renderRepeatShortcut();
  renderProfile();
  $('#rateInput').value=state.rate;
  renderEntryFarmOptions($('#entryFarm').value,editingEntryId?state.entries.find(entry=>entry.id===editingEntryId):null);
  renderTab($('.nav-button.active').dataset.view);
  document.dispatchEvent(new Event('lcmc:state-rendered'));
}
function navigate(view){
  $$('.view').forEach(section=>section.classList.toggle('active',section.id===view+'View'));
  $$('.nav-button').forEach(button=>{
    const active=button.dataset.view===view;
    button.classList.toggle('active',active);
    if(active)button.setAttribute('aria-current','page');
    else button.removeAttribute('aria-current');
  });
  if(view==='home'){renderHomeClients();renderHomeDay()}
  else renderTab(view);
  scrollTo({top:0,behavior:'auto'});
}
// Navigation tactile dans l’ordre des onglets de la barre du bas.
(() => {
  const tabs=$$('.bottom-nav .nav-button');
  const reserved='#homeClientSummary,.bottom-nav,dialog,input,select,textarea,label,a,[contenteditable]';
  let swipe=null;
  let suppressClickUntil=0;

  document.addEventListener('pointerdown',event=>{
    swipe=null;
    suppressClickUntil=0;
    if(event.pointerType!=='touch'||!event.isPrimary||event.button!==0||appInteraction.pointers.size!==1)return;
    const target=event.target;
    if(!(target instanceof Element)||!target.closest('.app-shell')||target.closest(reserved)||document.querySelector('dialog[open]'))return;
    // Laisser les gestes système partir du bord de l’écran.
    if(event.clientX<20||event.clientX>window.innerWidth-20)return;
    swipe={id:event.pointerId,x:event.clientX,y:event.clientY,tab:$('.nav-button.active')};
  },{passive:true});

  document.addEventListener('pointermove',event=>{
    if(swipe?.id!==event.pointerId)return;
    const dx=Math.abs(event.clientX-swipe.x),dy=Math.abs(event.clientY-swipe.y);
    if(dy>12&&dy>dx)swipe=null;
  },{passive:true});

  document.addEventListener('pointerup',event=>{
    if(swipe?.id!==event.pointerId)return;
    const {x,y,tab}=swipe;
    swipe=null;
    const dx=event.clientX-x;
    if(Math.abs(dx)<52||Math.abs(dx)<1.5*Math.abs(event.clientY-y))return;
    if(!tab.classList.contains('active')||document.querySelector('dialog[open]'))return;
    // Le relâchement sur un bouton après un balayage ne doit pas l’activer.
    suppressClickUntil=performance.now()+450;
    const direction=dx<0?1:-1;
    const next=tabs[tabs.indexOf(tab)+direction];
    if(!next)return;
    navigate(next.dataset.view);
    if(!window.matchMedia('(prefers-reduced-motion: reduce)').matches&&entryMotionPreference!=='off'){
      $('.view.active').animate([{transform:'translateX('+direction*14+'px)'},{transform:'translateX(0)'}],{duration:140,easing:'ease-out'});
    }
  },{passive:true});

  function cancelSwipe(){swipe=null;}
  document.addEventListener('pointercancel',cancelSwipe,{passive:true});
  document.addEventListener('visibilitychange',cancelSwipe);
  window.addEventListener('blur',cancelSwipe);
  document.addEventListener('click',event=>{
    if(event.detail===0||performance.now()>=suppressClickUntil)return;
    suppressClickUntil=0;
    event.preventDefault();
    event.stopImmediatePropagation();
  },true);
})();

function lastReusableEntry(){
  const active=new Set(activeFarms().map(farm=>farm.id));
  const entries=state.entries.filter(entry=>active.has(entry.farmId));
  const remembered=entries.find(entry=>entry.id===state.lastEntryId);
  if(remembered)return remembered;
  const preferred=entries.filter(entry=>entry.farmId===state.lastFarmId);
  return (preferred.length?preferred:entries).reduce((latest,entry)=>!latest||entry.date>=latest.date?entry:latest,null);
}
function renderRepeatShortcut(){
  const entry=lastReusableEntry(),button=$('#homeRepeatButton');
  button.hidden=!entry;
  if(entry)button.title=`Reprendre la saisie du ${formatDate(entry.date)} — ${getFarm(entry.farmId).name}`;
}
function repeatLastEntry(){
  if(document.querySelector('dialog[open]'))return;
  const entry=lastReusableEntry();if(!entry){toast('Enregistre une première journée pour pouvoir la reprendre.');return;}
  const today=isoDate(new Date()),existing=state.entries.filter(item=>item.date===today&&item.farmId===entry.farmId);
  if(existing.length===1){openEntry(today,existing[0].id);toast('La saisie d’aujourd’hui est déjà enregistrée : elle a été ouverte.');return;}
  if(existing.length>1){selectedDate=today;activeMonth=localDate(today);activeMonth.setDate(1);renderAll();navigate('calendar');selectCalendarDay(today);toast('Plusieurs saisies existent aujourd’hui : choisis celle à modifier.');return;}
  openEntry(today,null,entry);
}
function openEntry(date=isoDate(new Date()),entryId=null,template=null,clientId=null){
  if(document.querySelector('dialog[open]:not(#dayDialog)'))return;
  const entry=state.entries.find(item=>item.id===entryId),farms=activeFarms();
  if(!entry&&!farms.length){if($('#dayDialog').open)$('#dayDialog').close();navigate('farms');openFarmForm();toast(`Ajoute d’abord un ${contactNoun()}`);return;}
  $('#entryForm').reset();clearEntryError();editingEntryId=null;entryTemplateSourceId=null;
  $('#entrySavedNotice').hidden=true;
  $('#entryDate').value=entry?.date||date;$('#breakMinutes').value=0;
  if(template){entryTemplateSourceId=template.id;renderEntryFarmOptions(template.farmId);fillEntryFields(template);renderEntryContext()}
  else if(entry){renderEntryFarmOptions(entry.farmId,entry);loadEntry(entry)}
  else{renderEntryFarmOptions(clientId??preferredEntryFarmId());renderEntryContext()}
  updateEntryTotal();showEntryDialog();
}
// Animation du panneau intérieur : compatible avec les dialogues des WebView.
const entryDialogMotion={timer:null,closing:false};
const ENTRY_MOTION_KEY='lcmc-entry-motion-v1';
let entryMotionPreference='auto';
try{
  const stored=localStorage.getItem(ENTRY_MOTION_KEY);
  if(['auto','on','off'].includes(stored))entryMotionPreference=stored;
}catch{}
function entryDialogCanAnimate(){
  return entryMotionPreference==='on'||(entryMotionPreference==='auto'&&!window.matchMedia('(prefers-reduced-motion: reduce)').matches);
}
function updateEntryMotionSetting(){
  $('#entryMotionSelect').value=entryMotionPreference;
  $('#entryMotionHint').textContent=entryDialogCanAnimate()?'La fenêtre s’agrandit à l’ouverture et rétrécit à la fermeture.':'Pour voir le zoom sur cet appareil, choisis « Zoom visible ».';
}
$('#entryMotionSelect').addEventListener('change',event=>{
  entryMotionPreference=event.target.value;
  try{localStorage.setItem(ENTRY_MOTION_KEY,entryMotionPreference)}catch{}
  updateEntryMotionSetting();
});
updateEntryMotionSetting();
function resetEntryDialogMotion(){
  clearTimeout(entryDialogMotion.timer);
  entryDialogMotion.timer=null;
  entryDialogMotion.closing=false;
  const dialog=$('#entryDialog');
  dialog.classList.remove('is-opening','is-closing');
  dialog.style.removeProperty('--entry-close-transform');
  dialog.style.removeProperty('--entry-close-opacity');
}
function showEntryDialog(){
  const dialog=$('#entryDialog');
  resetEntryDialogMotion();
  dialog.dataset.motion=entryDialogCanAnimate()?'on':'off';
  if(dialog.dataset.motion==='on')dialog.classList.add('is-opening');
  dialog.showModal();
  $('#entryForm').scrollTop=0;
  if(dialog.dataset.motion==='on')entryDialogMotion.timer=setTimeout(()=>{
    dialog.classList.remove('is-opening');
    entryDialogMotion.timer=null;
  },260);
}
function finishEntryDialogClose(){
  if(!entryDialogMotion.closing)return;
  $('#entryDialog').close();
  resetEntryDialogMotion();
}
function closeEntryDialog(){
  const dialog=$('#entryDialog');
  if(!dialog.open||entryDialogMotion.closing)return;
  clearTimeout(entryDialogMotion.timer);
  entryDialogMotion.closing=true;
  if(dialog.dataset.motion!=='on'){
    finishEntryDialogClose();
    return;
  }
  const current=getComputedStyle($('#entryForm'));
  dialog.style.setProperty('--entry-close-transform',current.transform==='none'?'scale(1)':current.transform);
  dialog.style.setProperty('--entry-close-opacity',current.opacity);
  dialog.classList.remove('is-opening');
  dialog.classList.add('is-closing');
  // Le repli garantit la fermeture même si Android interrompt l'animation.
  entryDialogMotion.timer=setTimeout(finishEntryDialogClose,180);
}
$('#entryForm').addEventListener('animationend',event=>{
  if(event.target!==$('#entryForm'))return;
  if(event.animationName==='lcmc-entry-zoom-out')finishEntryDialogClose();
  else if(event.animationName==='lcmc-entry-zoom-in'&&!entryDialogMotion.closing){
    clearTimeout(entryDialogMotion.timer);
    entryDialogMotion.timer=null;
    $('#entryDialog').classList.remove('is-opening');
  }
});
$('#entryDialog').addEventListener('cancel',event=>{
  event.preventDefault();
  closeEntryDialog();
});
$('#entryDialog').addEventListener('close',()=>{
  if(!$('#entryDialog').open)resetEntryDialogMotion();
});

// Une confirmation précise les saisies concernées avant toute suppression.
let pendingDeletionIds=[];
function requestEntryDeletion(ids){
  if(document.querySelector('dialog[open]:not(#dayDialog)'))return;
  const wanted=new Set(ids),entries=state.entries.filter(entry=>wanted.has(entry.id));
  if(!entries.length)return;
  pendingDeletionIds=entries.map(entry=>entry.id);
  $('#deleteEntryTitle').textContent=entries.length===1?'Supprimer la journée ?':'Supprimer ces '+entries.length+' saisies ?';
  $('#deleteEntrySummary').innerHTML=entries.map(entry=>`<div class="deletion-entry"><strong>${escapeHtml(capitalize(formatDate(entry.date,{weekday:'long',day:'numeric',month:'long',year:'numeric'})))}</strong><span>${escapeHtml(getFarm(entry.farmId).name)}</span><span>${displayHours(hoursFor(entry))} · ${displayKm(kilometresFor(entry))}</span></div>`).join('');
  $('#deleteEntryDialog').showModal();
}
function cancelEntryDeletion(){
  pendingDeletionIds=[];
  $('#deleteEntryDialog').close();
}
$('#deleteEntryCancel').onclick=cancelEntryDeletion;
$('#deleteEntryClose').onclick=cancelEntryDeletion;
$('#deleteEntryDialog').addEventListener('cancel',()=>{pendingDeletionIds=[]});
$('#deleteEntryDialog').addEventListener('close',()=>{if(!$('#deleteEntryDialog').open)pendingDeletionIds=[]});
$('#deleteEntryConfirm').onclick=()=>{
  if(!pendingDeletionIds.length)return;
  const removedIds=new Set(pendingDeletionIds);
  const remaining=state.entries.filter(entry=>!removedIds.has(entry.id));
  const removedCount=state.entries.length-remaining.length;
  pendingDeletionIds=[];
  $('#deleteEntryDialog').close();
  if(!removedCount)return;
  state.entries=remaining;
  saveState();
  toast(removedCount===1?'Journée supprimée':'Saisies supprimées');
};

// L'appui long est annulé dès qu'un défilement, un déplacement ou un second
// doigt est détecté. Le clic de relâchement ne peut pas valider la suppression.
let entryPress=null,suppressEntryPressClick=false;
function entryPressTarget(target){
  return target instanceof Element?target.closest('[data-entry-id],.day.has-hours[data-date]'):null;
}
function stopEntryPress(){
  if(!entryPress)return;
  clearTimeout(entryPress.timer);
  entryPress.target.classList.remove('is-pressing');
  entryPress=null;
}
function idsForEntryTarget(target){
  return target.dataset.entryId?[target.dataset.entryId]:state.entries.filter(entry=>entry.date===target.dataset.date).map(entry=>entry.id);
}
document.addEventListener('pointerdown',event=>{
  stopEntryPress();
  suppressEntryPressClick=false;
  if(!event.isPrimary||event.button!==0||document.querySelector('dialog[open]'))return;
  const target=entryPressTarget(event.target);
  if(!target)return;
  const control=event.target.closest('button,input,select,textarea,a');
  if(control&&control!==target)return;
  const press={target,pointerId:event.pointerId,x:event.clientX,y:event.clientY,timer:null};
  target.classList.add('is-pressing');
  press.timer=setTimeout(()=>{
    if(entryPress!==press||!target.isConnected)return;
    const ids=idsForEntryTarget(target);
    stopEntryPress();
    suppressEntryPressClick=true;
    requestEntryDeletion(ids);
  },650);
  entryPress=press;
},{passive:true});
document.addEventListener('pointermove',event=>{
  if(entryPress&&event.pointerId===entryPress.pointerId&&Math.hypot(event.clientX-entryPress.x,event.clientY-entryPress.y)>12)stopEntryPress();
},{passive:true});
document.addEventListener('pointerup',stopEntryPress,{passive:true});
document.addEventListener('pointercancel',stopEntryPress,{passive:true});
document.addEventListener('scroll',stopEntryPress,{capture:true,passive:true});
window.addEventListener('blur',stopEntryPress);
document.addEventListener('visibilitychange',stopEntryPress);
document.addEventListener('click',event=>{
  if(!suppressEntryPressClick||event.detail===0)return;
  event.preventDefault();
  event.stopImmediatePropagation();
  suppressEntryPressClick=false;
},true);
document.addEventListener('contextmenu',event=>{
  const target=entryPressTarget(event.target);
  if(!target)return;
  event.preventDefault();
  const control=event.target.closest('button,input,select,textarea,a');
  if(control&&control!==target)return;
  // Certains Android émettent contextmenu puis pointercancel lors d'un appui long.
  stopEntryPress();
  suppressEntryPressClick=true;
  requestEntryDeletion(idsForEntryTarget(target));
});
document.addEventListener('keydown',event=>{
  const target=entryPressTarget(event.target);
  if(!target||target!==event.target||!(event.key==='Delete'||(event.shiftKey&&event.key==='F10')))return;
  event.preventDefault();
  stopEntryPress();
  requestEntryDeletion(idsForEntryTarget(target));
});

function renderEntryContext(){
  const entry=state.entries.find(item=>item.id===editingEntryId);
  renderEntryFarmOptions($('#entryFarm').value,entry);
  $('#entryMode').textContent=entry?'Modifier une intervention':'Nouvelle intervention';
  $('#resumeNotice').hidden=!entry;
  $('#entryRepeatNotice').hidden=!entryTemplateSourceId;
  const others=state.entries.filter(item=>item.id!==editingEntryId&&item.date===$('#entryDate').value&&item.farmId===$('#entryFarm').value);
  $('#entryOtherNotice').hidden=!others.length;
  $('#entryOtherNotice').textContent=others.length>1?'D’autres saisies existent pour cette fiche à cette date. Elles seront conservées séparément.':'Une autre saisie existe pour cette fiche à cette date. Elle sera conservée séparément.';
}
function fillEntryFields(entry){$('#morningStart').value=entry.morningStart||'';$('#morningEnd').value=entry.morningEnd||'';$('#afternoonStart').value=entry.afternoonStart||'';$('#afternoonEnd').value=entry.afternoonEnd||'';$('#breakMinutes').value=entry.breakMinutes||0;$('#entryNotes').value=entry.notes||'';$('#entryKilometres').value=entry.kilometres==null?'':kilometresFor(entry)}
function loadEntry(entry){editingEntryId=entry.id;fillEntryFields(entry);renderEntryContext()}
function startNextEntry(saved){
  $('#entryForm').reset();
  editingEntryId=null;
  entryTemplateSourceId=null;
  $('#entryDate').value=saved.date;
  $('#breakMinutes').value=0;
  renderEntryFarmOptions('');
  renderEntryContext();
  updateEntryTotal();
  const notice=$('#entrySavedNotice');
  notice.textContent=getFarm(saved.farmId).name+' · '+formatSchedule(saved)+' enregistré.';
  notice.hidden=false;
  $('#entryForm').scrollTop=0;
  ($('#farmPicker').hidden?$('#entryFarm'):$('#farmPickButtons button'))?.focus({preventScroll:true});
}
function bindEditButtons(){$$('[data-edit]').forEach(b=>b.onclick=()=>openEntry(state.entries.find(e=>e.id===b.dataset.edit)?.date||isoDate(new Date()),b.dataset.edit))}
function readEntryDraft(){
  return {date:$('#entryDate').value,farmId:$('#entryFarm').value,morningStart:$('#morningStart').value,morningEnd:$('#morningEnd').value,afternoonStart:$('#afternoonStart').value,afternoonEnd:$('#afternoonEnd').value,breakMinutes:$('#breakMinutes').value,kilometres:$('#entryKilometres').value.trim().replace(',','.'),notes:$('#entryNotes').value.trim()};
}
function clearEntryError(){
  const error=$('#entryError');error.hidden=true;error.textContent='';
  $('#entryForm').querySelectorAll('[aria-invalid="true"]').forEach(field=>{field.removeAttribute('aria-invalid');field.removeAttribute('aria-describedby')});
}
function showEntryError(issue){
  clearEntryError();
  const error=$('#entryError');error.textContent=issue.message;error.hidden=false;
  for(const id of issue.fields||[]){const field=$('#'+id);field?.setAttribute('aria-invalid','true');field?.setAttribute('aria-describedby','entryError')}
  error.focus({preventScroll:true});error.scrollIntoView({block:'nearest'});
}
function updateEntryTotal(){
  $('#entryNonWorkingNotice').hidden=!isNonWorkingDay($('#entryDate').value);
  const temp=readEntryDraft(),hasTime=['morningStart','morningEnd','afternoonStart','afternoonEnd'].some(field=>!!temp[field]);
  const invalid=hasTime&&!!(entryTimeIssue(temp)||entryOverlapIssue(temp,state.entries,editingEntryId));
  $('#entryTotal').textContent=invalid?'À corriger':displayHours(hoursFor(temp));
  $$('[data-clear-time]').forEach(button=>{button.disabled=!$('#'+button.dataset.clearTime).value});
  const resetting=editingEntryId&&isEmptyEntryDraft(temp);
  $('#entrySaveNext').hidden=!!resetting||!activeFarms().length;
  $('#entrySubmit').textContent=resetting?'Remettre cette saisie à zéro':editingEntryId?'Mettre à jour la saisie':'Enregistrer mes heures';
}
function changeMonth(delta){activeMonth=new Date(activeMonth.getFullYear(),activeMonth.getMonth()+delta,1);selectedDate=isoDate(activeMonth);renderAll()}
function escapeHtml(v=''){return String(v).replace(/[&<>'"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;',"'":'&#39;','"':'&quot;'}[c]))}
function capitalize(s){return s.charAt(0).toUpperCase()+s.slice(1)}
function toast(message){const t=$('#toast');t.textContent=message;t.classList.add('show');clearTimeout(t.timer);t.timer=setTimeout(()=>t.classList.remove('show'),2300)}
$$('[data-nav]').forEach(b=>b.onclick=()=>navigate(b.dataset.nav));$$('.nav-button').forEach(b=>b.onclick=()=>navigate(b.dataset.view));$$('[data-open-entry]').forEach(b=>b.onclick=()=>openEntry());
$$('[data-close-dialog]').forEach(b=>b.onclick=()=>b.dataset.closeDialog==='entryDialog'?closeEntryDialog():document.getElementById(b.dataset.closeDialog).close());
$('#prevMonth').onclick=$('#calPrev').onclick=()=>changeMonth(-1);$('#nextMonth').onclick=$('#calNext').onclick=()=>changeMonth(1);$('#menuButton').onclick=()=>navigate('profile');$('#addFarmButton').onclick=()=>openFarmForm();
$('#networkBadge').onclick=()=>{navigate('profile');$('#lcmcSyncPanel')?.scrollIntoView({block:'start',behavior:'smooth'})};
$('#homeRepeatButton').onclick=repeatLastEntry;
$('#editProfile').onclick=openProfileForm;
$('#profileForm').onsubmit=applyProfile;
$('#homeDayOff').onclick=()=>openAbsence(isoDate(new Date()));
$('#absenceForm').onsubmit=e=>{e.preventDefault();applyAbsence()};
$('#absenceClear').onclick=()=>applyAbsence(true);
for(const id of ['absenceDate','absenceScope','absenceReason'])$('#'+id).onchange=refreshAbsence;
$('#homePdfButton').onclick=()=>openPdfPreview(isoDate(activeMonth).slice(0,7));
['morningStart','morningEnd','afternoonStart','afternoonEnd','breakMinutes','entryKilometres','entryNotes'].forEach(id=>$(`#${id}`).addEventListener('input',()=>{clearEntryError();updateEntryTotal()}));
$$('[data-clear-time]').forEach(button=>button.addEventListener('click',()=>{
  const field=$('#'+button.dataset.clearTime);field.value='';field.dispatchEvent(new Event('input',{bubbles:true}));
}));
$('#entryForm').addEventListener('invalid',event=>{
  event.preventDefault();
  showEntryError({message:event.target.validationMessage||'Vérifie ce champ avant d’enregistrer.',fields:[event.target.id]});
},true);
$('#farmPickButtons').onclick=event=>{
  const button=event.target.closest('button[data-pick-farm]');
  if(!button)return;
  $('#entryFarm').value=button.dataset.pickFarm;
  $('#entryFarm').dispatchEvent(new Event('change'));
  $('#farmPickButtons button[aria-pressed="true"]')?.focus({preventScroll:true});
};
for(const field of ['entryDate','entryFarm']){
  $('#'+field).addEventListener('change',()=>{clearEntryError();renderEntryContext();updateEntryTotal()});
}
$('#entryForm').addEventListener('submit',event=>{
  event.preventDefault();
  if(entryDialogMotion.closing)return;
  clearEntryError();
  const previous=state.entries.find(item=>item.id===editingEntryId),draft=readEntryDraft(),selectedFarmId=draft.farmId;
  if(!validDayDate(draft.date)){showEntryError({message:'Choisis une date valide.',fields:['entryDate']});return}
  if(!selectedFarmId||(!activeFarms().some(farm=>farm.id===selectedFarmId)&&previous?.farmId!==selectedFarmId)){
    showEntryError({message:`Choisis un ${contactNoun()} actif pour cette saisie.`,fields:['entryFarm']});return;
  }
  const km=draft.kilometres===''?0:Number(draft.kilometres);
  if(!Number.isFinite(km)||km<0||!/^\d*(?:\.\d*)?$/.test(draft.kilometres)){
    showEntryError({message:'Renseigne un nombre de kilomètres positif, par exemple 24,5.',fields:['entryKilometres']});return;
  }
  const entry={...draft,hourlyRate:previous?.farmId===selectedFarmId?appliedRate(previous):farmRate(selectedFarmId),kilometres:Math.round(km*10)/10,id:previous?.id||crypto.randomUUID(),breakMinutes:Number(draft.breakMinutes||0)};
  // An existing, fully emptied intervention is reset; other entries on the date stay intact.
  const resetting=!!previous&&isEmptyEntryDraft(entry);
  if(!resetting){
    const issue=entryTimeIssue(entry)||entryOverlapIssue(entry,state.entries,editingEntryId);
    if(issue){
      if(previous&&!entry.morningStart&&!entry.morningEnd&&!entry.afternoonStart&&!entry.afternoonEnd&&(entry.kilometres||entry.notes)){
        issue.message='Complète un horaire pour conserver les kilomètres ou les notes. Pour tout remettre à zéro, vide aussi ces champs.';
      }
      showEntryError(issue);return;
    }
  }
  const index=state.entries.findIndex(item=>item.id===previous?.id),entries=[...state.entries];
  if(resetting)entries.splice(index,1);
  else if(index>=0)entries[index]=entry;
  else entries.push(entry);
  const before=state,beforeSelected=selectedDate,beforeMonth=activeMonth;
  state={...state,entries,lastFarmId:selectedFarmId,lastEntryId:resetting?(state.lastEntryId===previous.id?'':state.lastEntryId):entry.id};
  selectedDate=entry.date;activeMonth=localDate(entry.date);activeMonth.setDate(1);
  try{saveState()}catch{
    state=before;selectedDate=beforeSelected;activeMonth=beforeMonth;
    showEntryError({message:'Enregistrement impossible sur cet appareil. Tes modifications restent dans cette fenêtre : réessaie ou fais une sauvegarde.',fields:[]});return;
  }
  if(!resetting&&event.submitter?.id==='entrySaveNext'){startNextEntry(entry);return}
  editingEntryId=null;entryTemplateSourceId=null;
  closeEntryDialog();
  toast(resetting?'Saisie remise à zéro':index>=0?'Journée mise à jour':'Horaires enregistrés');
});
$('#farmForm').addEventListener('submit',saveFarmForm);
$('#contactType').onchange=event=>{state.contactType=normaliseContactType(event.target.value);saveState()};
$('#rateInput').onchange=()=>{
  const rate=optionalRate($('#rateInput').value);if(rate===undefined){$('#rateInput').value=state.rate;return}
  for(const entry of state.entries)if(optionalRate(entry.hourlyRate)===undefined)entry.hourlyRate=appliedRate(entry);
  state.rate=rate;saveState();toast('Taux horaire par défaut mis à jour');
};
$('#exportButton').onclick=()=>{const rows=[['Date',capitalize(contactNoun()),'Matin début','Matin fin','Après-midi début','Après-midi fin','Pause (min)','Total heures','Montant (€)','Kilomètres','Notes'],...state.entries.sort((a,b)=>a.date.localeCompare(b.date)).map(e=>[e.date,getFarm(e.farmId).name,e.morningStart,e.morningEnd,e.afternoonStart,e.afternoonEnd,e.breakMinutes,hoursFor(e).toFixed(2),(amountCents(e)/100).toFixed(2),kilometresFor(e),e.notes])];download('\ufeff'+rows.map(r=>r.map(v=>`"${String(v??'').replaceAll('"','""')}"`).join(';')).join('\n'),`heures-lcmc-${activeMonth.getFullYear()}-${String(activeMonth.getMonth()+1).padStart(2,'0')}.csv`,'text/csv')};
$('#backupButton').textContent='Enregistrer une sauvegarde';
$('#backupButton').onclick=async()=>{
  const button=$('#backupButton');
  if(button.disabled)return;
  button.disabled=true;
  button.textContent='Enregistrement…';
  try{await download(JSON.stringify(state,null,2),`sauvegarde-lcmc-${isoDate(new Date())}.json`,'application/json')}
  finally{button.disabled=false;button.textContent='Enregistrer une sauvegarde'}
};
$('#restoreInput').onchange=async e=>{try{if(!e.target.files?.length)return;const data=JSON.parse(await e.target.files[0].text());if(!Array.isArray(data.entries)||!Array.isArray(data.farms))throw 0;const migrated=migrateDefaultRate(data);const restored={...structuredClone(defaultState),...migrated,rate:optionalRate(migrated.rate)??defaultState.rate,profile:normaliseProfile(Object.hasOwn(data,'profile')?data.profile:state.profile),contactType:normaliseContactType(data.contactType??state.contactType)};restored.nonWorkingDays=normaliseNonWorkingDays(data.nonWorkingDays,data.entries,true);restored.deletedFarmIds=normaliseDeletedFarmIds(data.deletedFarmIds,true);Object.assign(restored,absenceDetails(restored,restored.nonWorkingDays));state=restored;saveState();toast('Sauvegarde restaurée')}catch{toast('Fichier de sauvegarde invalide')}finally{e.target.value=''}};
function showFileResult(message,failed=false){
  let status=document.getElementById('fileSaveResult');
  if(!status){
    status=document.createElement('p');status.id='fileSaveResult';
    status.setAttribute('role','status');status.setAttribute('aria-live','polite');
    status.style.cssText='padding:14px;margin:0;font-size:14px;line-height:1.5;overflow-wrap:anywhere;white-space:pre-line';
    $('#backupButton').insertAdjacentElement('afterend',status);
  }
  status.style.color=failed?'#a63f3f':'#386221';status.textContent=message;
}
async function download(content,name,type){
  try{
    const capacitor=window.Capacitor;
    if(capacitor?.isNativePlatform?.()){
      const filesystem=capacitor.Plugins?.Filesystem;
      if(!filesystem)throw new Error('Le module de sauvegarde manque dans cet APK.');
      let permission=await filesystem.checkPermissions();
      if(permission.publicStorage!=='granted')permission=await filesystem.requestPermissions();
      if(permission.publicStorage!=='granted')throw new Error('L’accès aux documents a été refusé.');
      const uniqueName=name.replace(/(\.[^.]+)$/,`-${Date.now()}$1`);
      const options={path:`LCMC/${uniqueName}`,directory:'DOCUMENTS',encoding:'utf8'};
      showFileResult('Enregistrement en cours…');
      await filesystem.writeFile({...options,data:content,recursive:true});
      const saved=await filesystem.readFile(options);
      if(saved.data!==content)throw new Error('Le contenu du fichier enregistré n’a pas pu être vérifié.');
      showFileResult(`Fichier enregistré et vérifié.\nMes fichiers → Stockage interne → Documents → LCMC\n${uniqueName}`);
      toast('Fichier enregistré et vérifié');
      return true;
    }
    const a=document.createElement('a');const url=URL.createObjectURL(new Blob([content],{type}));
    try{a.href=url;a.download=name;a.style.display='none';document.body.appendChild(a);a.click()}
    finally{a.remove();setTimeout(()=>URL.revokeObjectURL(url),1500)}
    showFileResult('Téléchargement demandé au navigateur. Vérifie le fichier dans Téléchargements.');
    return true;
  }catch(error){
    showFileResult(`Échec de l’enregistrement : ${error?.message||'erreur inconnue'}. Tes heures restent dans l’application.`,true);
    toast('Le fichier n’a pas pu être enregistré');
    return false;
  }
}
function updateNetwork(){const el=$('#networkStatus'),online=navigator.onLine,badge=$('#networkBadge');el.textContent=online?'En ligne':'Hors ligne — saisies conservées';el.classList.toggle('online',online);badge.classList.toggle('is-offline',!online);if(!online)badge.classList.remove('is-synced');badge.title=online?'Connexion et synchronisation des appareils':'Hors ligne — tes saisies restent sur cet appareil'}window.addEventListener('online',updateNetwork);window.addEventListener('offline',updateNetwork);updateNetwork();
window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();installPrompt=e;$('#installButton').hidden=false});$('#installButton').onclick=async()=>{if(installPrompt){installPrompt.prompt();await installPrompt.userChoice;installPrompt=null;$('#installButton').hidden=true}};
if('serviceWorker'in navigator&&!window.Capacitor?.isNativePlatform?.())window.addEventListener('load',()=>navigator.serviceWorker.register('sw.js'));
if(document.modelContext?.registerTool){document.modelContext.registerTool({name:'add_work_entry',title:'Ajouter une journée de travail',description:'Enregistre des horaires de travail dans l’application LCMC.',inputSchema:{type:'object',properties:{date:{type:'string'},farmId:{type:'string'},morningStart:{type:'string'},morningEnd:{type:'string'},afternoonStart:{type:'string'},afternoonEnd:{type:'string'},breakMinutes:{type:'number'},notes:{type:'string'}},required:['date','farmId'],additionalProperties:false},annotations:{readOnlyHint:false,untrustedContentHint:false},execute(input){const e={id:crypto.randomUUID(),morningStart:'',morningEnd:'',afternoonStart:'',afternoonEnd:'',breakMinutes:0,notes:'',...input};if(!validDayDate(e.date)||!activeFarms().some(f=>f.id===e.farmId))throw new Error('Date ou exploitation invalide');const issue=entryTimeIssue(e)||entryOverlapIssue(e,state.entries,null);if(issue)throw new Error(issue.message);state.entries.push(e);state.lastFarmId=e.farmId;state.lastEntryId=e.id;saveState();return{id:e.id,totalHours:hoursFor(e)}}}).catch?.(()=>{})}
renderAll();

function reportMinutes(entries){
  return entries.reduce((sum,entry)=>sum+Math.round(hoursFor(entry)*60),0);
}
function reportDuration(minutes){
  const hours=Math.floor(minutes/60),remainder=String(minutes%60).padStart(2,'0');
  const decimal=(minutes/60).toFixed(2).replace('.',',');
  return `${hours} h ${remainder} (${decimal} h)`;
}

function createReportCanvas(){
  const navy='#203E53',line='#CBD4CE';
  const rgb=value=>[1,3,5].map(i=>(parseInt(value.slice(i,i+2),16)/255).toFixed(3)).join(' ');
  const printable=value=>String(value).replace(/[’‘]/g,"'").replace(/[–—]/g,'-').replace(/[\u00a0\u202f]/g,' ').replace(/œ/g,'oe');
  // Polices embarquées inchangées : le PDF reste disponible hors connexion.
  const objects=["<< /Type /Catalog /Pages 2 0 R >>", "", "<< /Type /Font /Subtype /TrueType /BaseFont /LCMCRegular /Encoding /WinAnsiEncoding /FirstChar 32 /LastChar 255 /Widths [318 401 460 838 636 950 780 275 390 390 500 838 318 361 318 337 636 636 636 636 636 636 636 636 636 636 337 337 838 838 838 531 1000 684 686 698 770 632 575 775 752 295 295 656 557 863 748 787 603 787 695 635 611 732 684 989 685 611 685 390 337 390 838 500 500 613 635 550 635 615 352 635 634 278 278 579 278 974 634 612 635 635 411 521 392 634 592 818 592 592 525 636 337 636 838 600 636 531 318 352 518 1000 500 500 500 1342 635 400 1070 531 685 531 531 318 318 518 518 590 500 1000 500 1000 521 400 1023 531 525 611 318 401 636 636 636 636 337 500 500 1000 471 612 838 361 1000 500 500 838 401 401 500 636 636 318 500 401 471 612 969 969 969 531 684 684 684 684 684 684 974 698 632 632 632 632 295 295 295 295 775 748 787 787 787 787 787 838 787 732 732 732 732 611 605 630 613 613 613 613 613 613 982 550 615 615 615 615 278 278 278 278 612 634 612 612 612 612 612 838 612 634 634 634 634 592 635 592] /FontDescriptor 5 0 R >>", "<< /Type /Font /Subtype /TrueType /BaseFont /LCMCBold /Encoding /WinAnsiEncoding /FirstChar 32 /LastChar 255 /Widths [348 456 521 838 696 1002 872 306 457 457 523 838 380 415 380 365 696 696 696 696 696 696 696 696 696 696 400 400 838 838 838 580 1000 774 762 734 830 683 683 821 837 372 372 775 637 995 837 850 733 850 770 720 682 812 774 1103 771 724 725 457 365 457 838 500 500 675 716 593 716 678 435 716 712 343 343 665 343 1042 712 687 716 716 493 595 478 712 652 924 645 652 582 712 365 712 838 600 696 580 380 435 657 1000 500 500 500 1440 720 412 1167 580 725 580 580 380 380 657 657 639 500 1000 500 1000 595 412 1094 580 582 724 348 456 696 696 636 696 365 500 500 1000 564 646 838 415 1000 500 500 838 438 438 500 736 636 380 500 438 564 646 1035 1035 1035 580 774 774 774 774 774 774 1085 734 683 683 683 683 372 372 372 372 838 837 850 850 850 850 850 838 850 812 812 812 812 724 738 719 675 675 675 675 675 675 1048 593 678 678 678 678 343 343 343 343 687 712 687 687 687 687 687 838 687 712 712 712 712 652 716 652] /FontDescriptor 6 0 R >>", "<< /Type /FontDescriptor /FontName /LCMCRegular /Flags 32 /FontBBox [-1100 -500 2100 1500] /ItalicAngle 0 /Ascent 928 /Descent -236 /CapHeight 730 /StemV 80 /FontFile2 7 0 R >>", "<< /Type /FontDescriptor /FontName /LCMCBold /Flags 32 /FontBBox [-1100 -500 2100 1500] /ItalicAngle 0 /Ascent 928 /Descent -236 /CapHeight 730 /StemV 80 /FontFile2 8 0 R >>", "<< /Length 88057 /Length1 44028 /Filter /ASCIIHexDecode >>\nstream\n00010000001201000004002047444546045b050b000092540000003447504f53facf1df500009288000015cc4753554299daaa640000a854000000f44d415448897dd5160000a948000002b24f532f326a32102d000001a800000056636d6170ce92712d000005f4000000bc6376742000691d3900000cc4000001fe6670676d7134766a000006b0000000ab6761737000070007000092480000000c676c79669d8bc7bc000010c400007f8e686561642e098ed80000012c00000036686865610e72085d0000016400000024686d7478aa4e81e100000200000003f26c6f6361d019f24100000ec4000002006d617870053b034100000188000000206e616d6527ed3dbe00009054000001d4706f7374ffdb005a0000922800000020707265703b07f1000000075c000005680001000000025eb8cdd9223c5f0f3cf5001f080000000000e0fad13900000000e6d8146efcb6fdea0a4c079200000008000200000000000000010000076dfe1d00000abcfcb6fe890a4c0001000000000000000000000000000000fa0001000000ff004d0007004200040002001000990008000004150216000300010001040e019000050000053305990000011e05330599000003d7006602120000020b06030308040202048000002f0000000a0000000000000000506645640040002021220614fe14019a076d01e30000000100000000000004cd0066028b00000335013503ae00c506b4009e051700aa079a0071063d0081023300c5031f00b0031f00a40400003d06b400d9028b009e02e30064028b00db02b2000005170087051700e1051700960517009c051700640517009e0517008f051700a80517008b0517008102b200f002b2009e06b400d906b400d906b400d9043f00930800008705790010057d00c905960073062900c9050e00c9049a00c906330073060400c9025c00c9025cff96053f00c9047500c906e700c905fc00c9064c007304d300c9064c0073058f00c90514008704e3fffa05db00b20579001007e90044057b003d04e3fffc057b005c031f00b002b20000031f00c706b400d90400ffec040000aa04e7007b051400ba046600710514007104ec007102d1002f05140071051200ba023900c10239ffdb04a200ba023900c107cb00ba051200ba04e50071051400ba05140071034a00ba042b006f03230037051200ae04bc003d068b005604bc003b04bc003d043300580517010002b201040517010006b400d9028b000003350135051700ac051700810517005e0517005202b201040400005c040000d70800011b03c5007304e5009e06b400d902e300640800011b040000d5040000c306b400d90335005e0335006204000173051700ae0517009e028b00db040001230335008903c5006004e500c107c1008907c1008907c10062043f008f05790010057900100579001005790010057900100579001007cb000805960073050e00c9050e00c9050e00c9050e00c9025c003b025c00a2025cfffe025c00060633000a05fc00c9064c0073064c0073064c0073064c0073064c007306b40119064c006605db00b205db00b205db00b205db00b204e3fffc04d700c9050a00ba04e7007b04e7007b04e7007b04e7007b04e7007b04e7007b07db007b0466007104ec007104ec007104ec007104ec00710239ffc7023900900239ffde0239fff404e50071051200ba04e5007104e5007104e5007104e5007104e5007106b400d904e50048051200ae051200ae051200ae051200ae04bc003d051400ba04bc003d023900c1088f0073082f007105140087042b006f04e3fffc057b005c0433005802d1ff7f040000c1040000c1040000ee040000b60000fcc50400006408000064028b00ae028b00b2028b00ae042500ae042500ae042500ae040000390400003904b80133080000ec0abc00710333009e033300c10156fe890335003f0517000008000127040000b0040000b0040000b0040000b00400028d040000b0040000b0040000b0040000b0040000b00400028d040000b0060002a3060000a8060002a3060002a3060000a8060002a3060000a80583002f050a002f050a002f07bc002f07bc002f0000fcd7fd73fcb6fd0cfccffccf00000000000200000003000000140003000100000014000400a800000026002000040006007e00ff015301610178017e019202c602dc2014201a201e202220262030203a20ac2122ffff0000002000a0015201600178017d019202c602dc20132018201c202020262030203920ac2122ffffffe1ffc0ff6fff63ff4dff49ff36fe03fdf0e0bbe0b8e0b7e0b6e0b3e0aae0a2e033dfbe00010000000000000000000000000000000000000000000000000000000000000000000000000000b707060504030201002c2010b002254964b040515820c859212d2cb002254964b040515820c859212d2c20100720b00050b00d7920b8ffff5058041b0559b0051cb0032508b0042523e120b00050b00d7920b8ffff5058041b0559b0051cb0032508e12d2c4b505820b0fd454459212d2cb002254560442d2c4b5358b00225b0022545445921212d2c45442d2cb00225b0022549b00525b005254960b0206368208a108a233a8a10653a2d00b8028040fffbfe03fa1403f92503f83203f79603f60e03f5fe03f4fe03f32503f20e03f19603f02503ef8a4105effe03ee9603ed9603ecfa03ebfa03eafe03e93a03e84203e7fe03e63203e5e45305e59603e48a4105e45303e3e22f05e3fa03e22f03e1fe03e0fe03df3203de1403dd9603dcfe03db1203da7d03d9bb03d8fe03d68a4105d67d03d5d44705d57d03d44703d3d21b05d3fe03d21b03d1fe03d0fe03cffe03cefe03cd9603cccb1e05ccfe03cb1e03ca3203c9fe03c6851105c61c03c51603c4fe03c3fe03c2fe03c1fe03c0fe03bffe03befe03bdfe03bcfe03bbfe03ba1103b9862505b9fe03b8b7bb05b8fe03b7b65d05b7bb03b78004b6b52505b65d40ff03b64004b52503b4fe03b39603b2fe03b1fe03b0fe03affe03ae6403ad0e03acab2505ac6403abaa1205ab2503aa1203a98a4105a9fa03a8fe03a7fe03a6fe03a51203a4fe03a3a20e05a33203a20e03a16403a08a4105a096039ffe039e9d0c059efe039d0c039c9b19059c64039b9a10059b19039a1003990a0398fe0397960d0597fe03960d03958a410595960394930e05942803930e0392fa039190bb0591fe03908f5d0590bb039080048f8e25058f5d038f40048e25038dfe038c8b2e058cfe038b2e038a8625058a410389880b05891403880b03878625058764038685110586250385110384fe038382110583fe0382110381fe0380fe037ffe0340ff7e7d7d057efe037d7d037c64037b5415057b25037afe0379fe03780e03770c03760a0375fe0374fa0373fa0372fa0371fa0370fe036ffe036efe036c21036bfe036a1142056a530369fe03687d036711420566fe0365fe0364fe0363fe0362fe03613a0360fa035e0c035dfe035bfe035afe0359580a0559fa03580a035716190557320356fe035554150555420354150353011005531803521403514a130551fe03500b034ffe034e4d10054efe034d10034cfe034b4a13054bfe034a4910054a1303491d0d05491003480d0347fe0346960345960344fe0343022d0543fa0342bb03414b0340fe033ffe033e3d12053e14033d3c0f053d12033c3b0d053c40ff0f033b0d033afe0339fe033837140538fa033736100537140336350b05361003350b03341e03330d0332310b0532fe03310b03302f0b05300d032f0b032e2d09052e10032d09032c32032b2a25052b64032a2912052a25032912032827250528410327250326250b05260f03250b0324fe0323fe03220f03210110052112032064031ffa031e1d0d051e64031d0d031c1142051cfe031bfa031a42031911420519fe031864031716190517fe031601100516190315fe0314fe0313fe031211420512fe0311022d05114203107d030f64030efe030d0c16050dfe030c0110050c16030bfe030a100309fe0308022d0508fe030714030664030401100504fe03401503022d0503fe0302011005022d0301100300fe0301b80164858d012b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b002b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b1d013500b800cb00cb00c100aa009c01a600b800660000007100cb00a002b20085007500b800c301cb0189022d00cb00a600f000d300aa008700cb03aa0400014a003300cb000000d9050200f4015400b4009c01390114013907060400044e04b4045204b804e704cd0037047304cd04600473013303a2055605a60556053903c5021200c9001f00b801df007300ba03e9033303bc0444040e00df03cd03aa00e503aa0404000000cb008f00a4007b00b80014016f007f027b0252008f00c705cd009a009a006f00cb00cd019e01d300f000ba018300d5009803040248009e01d500c100cb00f600830354027f00000333026600d300c700a400cd008f009a0073040005d5010a00fe022b00a400b4009c00000062009c0000001d032d05d505d505d505f0007f007b005400a406b80614072301d300b800cb00a601c301ec069300a000d3035c037103db0185042304a80448008f0139011401390360008f05d5019a0614072306660179046004600460047b009c00000277046001aa00e904600762007b00c5007f027b000000b4025205cd006600bc00660077061000cd013b01850389008f007b0000001d00cd074a042f009c009c0000077d006f0000006f0335006a006f007b00ae00b2002d0396008f027b00f600830354063705f6008f009c04e10266008f018d02f600cd03440029006604ee007300001400009600000000000000000031006600d2017d02100344036d03a503d0041d044704630479048d04b204f4052b05aa061e067b06da0745078a07f3085d087c08a408e00901093c09a70a670ae40b3c0b870bc60bf50c1f0c720ca00cc40cfb0d8e0db00e2d0e810ec60f060f6c0ff6107210aa10ec115c1239128b12ec134b137a13a013ca13ec1401142914bf150b155615a2160c165816bc16f81720175d17d517f31854189018e1192f197e19b51a641aa11ae31b741c861d481e2d1e931f011f181f8e1fd01fd02019207e20d9216521f6221922bd231923aa2418247d249924af2555257a25b525ec263b269926c027192747275c278c27b827fc2863287328832893290f291b2927293c2953296a2a0a2a752a812a8d2a992aaa2abc2ac82ad42ae52af62b5b2b722b7e2b8a2b9f2bb82bcf2c332ccf2cdb2ce72cfe2d192d252d682dfb2e0d2e1f2e2f2e452e612e802f5d2f692f752f812f922fa32faf2fbb2fcc2fdd30b530c130cc30d730e730fd3113314131fb32063211322132393244329332aa32d0331f33b333c633d933ea33f6340a3465349234c034f635553588359d35b235cf35ec360836363664369236be37003720374a380f3847388138a5392b3a053a4a3a663a733a8f3aab3ab93ad53ae53af23b033b143b213b313b4b3b773b923b9f3bba3be63c003c583caa3ce93d583db73e1c3e693ed13f243f713fc7000201350000020005d5000300090035400f07008304810208070501030400000a10fc4bb00b5458b90000ffc038593cec32393931002fe4fccc3001b6000b200b500b035d253315231133110323030135cbcbcb14a215fefe05d5fd71fe9b016500000200c503aa02e905d5000300070042400f05018404008108040506000502040810fc4bb012544bb013545b58b90002ffc03859fcdcec310010f43cec323001400f30094009500960097009a009bf09075d0111231121112311016faa0224aa05d5fdd5022bfdd5022b0002009e0000061705be0003001f006040311b0b008707041d0905190d028717130f15111f1e1c1b1a17161514131211100e0d0c090807060504030201001a0a18062010fccc173931002f3cd43c3cfc3c3cd43c3cc432ec32323040110b010b020b0c0b0d14041a111a12141f08015d01210321030321133303211521032115210323132103231321352113213521130417fedd5401254468012469a0670138fea152013efe9b68a067fedb67a168fec5016054febe0169660385feb20387fe61019ffe619afeb299fe62019efe62019e99014e9a019f00000300aafed3046d061400210028002f00bd405522020a0b0a27012628020b0b0a1d011e1c022f292f1b0229292f42131110220a1b29041706092a21050217861606860511231a8a168910002a8a0589022d08160a1e07291a1203000922100903010726080d05063010fc4bb0095458b90005ffc038594bb00c544bb010545b4bb00f545b58b90005004038593cecf4173cfc173cf4e4ec31002fe4ecc4d4e4ec32c410ee10ee111239113911121739111239304b5358071004ed07100eed11173907100eed111739071004ed592201230326262735161617112626353436373533151616171526262711161615140607031106061514161711363635342602b4640169d26a66d16fddc9dacc645dae5353af5ce3d6e3d664747a71e17f817bfed3012d022d2db440410101c824ac96a3bc0eebe8041f1baf2a2e04fe5523b49ca9c30f0300019a0d6a585660d5fe4f116e5a58680000050071ffe3072905f0000b001700230027003300894036240f252625260f2724274200920c1e922e8d18922406920c8d26128c2824913427211b2509030d150e090d0f210d2b0e1b0d0f310b3410fc4bb009544bb00b545b4bb00c545b4bb014545b4bb00e545b4bb00d545b58b90031ffc03859c4ecf4ec10eef6ee1139111239310010e432f43ce4ec10eef6ee10ee304b5358071005ed071005ed59220122061514163332363534262732161514062322263534360122061514163332363534262533012313321615140623222635343605d157636357556363559ebabb9da0babbfc97566362575763640331a0fc5aa01f9ebcbb9f9fb9ba029194848295958283957fdcbbbbdbdbbbbcdb026195828494948481967ff9f3060ddbbbbddadbbcbadc0000020081ffe305fe05f00009003001cd40960d010e0c861112110b860a0b12121109860009151615070106088616161502010301861d1e1d008609001e1e1d201f02211e110a130a17161503181411130a07080206091113130a0201020300110a130a171602181511130a141113130a42120b090306000a1e0328150e0628270695182b9527942491188c0e130a2e0b0e09002e1215270e1e032e1227210e110f132103121b103110fcecc4d4d4ec10c6ee1139111239391139391139113931002fc6e4f6e6ee10ee10c6111239111739111739304b5358071005ed0705ed111739071005ed111739071005ed1117390705ed111739071005ed111739071008ed07100eed11173907100eed111739071008ed071008ed07100eed1117395922b20f3201015d40b2070b052209291c001c011f02170b2a002a0126123a003412440b5e0059015a0a55125a1a5a1f5930671e7b009b009a0199029708950b931595169522992d1f090b090c08110c270c2818021b09190b190c19111c141c15161d1f3227002701290923122a132a1428152f323b09341239133f324a094c144b1546194f3256015a09590c551259135c1f5f326a0c691160327501790c7a1193009301970295059c079c089f089a099b0b9a0c9032a032b032395d005d0106061514163332363701013636373306020701232706062322003534363726263534363332161715262623220615141601f25b55d4a05fa649fe7b01fc3b4206ba0c685d0117fc8f68e483f1fece86863032deb853a555579e4469833b032351a15892c23f40028ffdf859cb7284fefe7efee39359570113d780e1633f7d3ca2c52424b62f316f583367000100c503aa016f05d500030037400a0184008104000502040410fc4bb012544bb013545b58b90002ffc03859ec310010f4ec3001400d40055005600570059005a005065d01112311016faa05d5fdd5022b000100b0fef2027b0612000d0037400f069800970e0d070003120600130a0e10dc4bb0135458b9000affc038594bb00f5458b9000a00403859e432ec113939310010fcec300106021514121723260235341237027b86828385a0969594970612e6fe3ee7e7fe3be5eb01c6e0df01c4ec000100a4fef2026f0612000d001f400f079800970e0701000b12041308000e10dc3cf4ec113939310010fcec301333161215140207233612353402a4a096959596a08583830612ecfe3cdfe0fe3aebe501c5e7e701c20001003d024a03c305f00011004e402c100d0b00040c090704020408039905110c990a010e9112080c0a030906110301030200140f040b09140d061210d43ce432dc3ce432173911121739310010f4d43cec32c4ec3217391217393001050507251123110527252537051133112503c3fe9901673afeb072feb03a0167fe993a015072015004dfc2c362cbfe870179cb62c3c263cb0179fe87cb000100d9000005db0504000b002340110009019c07030502150400170a0615080c10dcfc3cfc3cec31002fd43cfc3cc43001112115211123112135211103ae022dfdd3a8fdd3022d0504fdd3aafdd3022daa022d0001009eff1201c300fe00050019400c039e0083060304011900180610fcecd4cc310010fcec30373315032313f0d3a48152feacfec001400001006401df027f028300030011b6009c020401000410dccc310010d4ec301321152164021bfde50283a400000100db000001ae00fe00030011b7008302011900180410fcec31002fec3037331523dbd3d3fefe00010000ff4202b205d50003002d4014001a010201021a03000342029f008104020001032fc43939310010f4ec304b5358071005ed071005ed5922013301230208aafdf8aa05d5f96d0000020087ffe3048f05f0000b00170023401306a01200a00c91128c18091c0f1e031c151b1810fcecf4ec310010e4f4ec10ee30012202111012333212111002273200111000232200111000028b9c9d9d9c9d9d9d9dfb0109fef7fbfbfef701090550fecdfeccfecdfecd0133013301340133a0fe73fe86fe87fe73018d0179017a018d00000100e10000045a05d5000a004040154203a00402a005810700a009081f061c03001f010b10d44bb00f5458b9000100403859ecc4fcec31002fec32f4ecd4ec304b5358592201b40f030f04025d3721110535253311211521fe014afe990165ca014afca4aa047348b848fad5aa000100960000044a05f0001c009e4027191a1b03181c11050400110505044210a111940da014910400a00200100a02010a1c171003061d10fc4bb015544bb016545b4bb014545b58b90003ffc03859c4d4ecc0c011123931002fec32f4ecf4ec304b5358071005ed0705ed01b01c1011173959220140325504560556077a047a05761b87190704000419041a041b051c74007606751a731b741c82008619821a821b821ca800a81b115d005d2521152135360037363635342623220607353636333204151406070600018902c1fc4c73018d33614da7865fd3787ad458e80114455b19fef4aaaaaa7701913a6d974977964243cc3132e8c25ca5701dfeeb0001009cffe3047305f000280070402e0015130a86091f862013a0150da00993061ca020932391068c15a329161c13000314191c2620101c03141f09062910fc4bb016544bb014545b58b90009ffc03859c4c4d4ecf4ec11173939310010ece4f4e4ec10e6ee10ee10ee10ee11123930014009641e611f6120642104005d0116161514042122262735161633323635342623233533323635342623220607353636333204151406033f91a3fed0fee85ec76a54c86dbec7b9a5aeb6959ea39853be7273c959e6010c8e03251fc490ddf22525c33132968f8495a67770737b2426b42020d1b27cab0000020064000004a405d50002000d0081401d010d030d0003030d4200030b07a00501038109010c0a001c0608040c0e10dc4bb00b544bb00d545b58b9000cffc03859d43cc4ec32113931002fe4d43cec321239304b5358071004c9071005c9592201402a0b002a0048005900690077008a000716012b0026012b0336014e014f0c4f0d5601660175017a0385010d5d005d01012103331133152311231121350306fe0201fe35fed5d5c9fd5e0525fce303cdfc33a8fea00160c30001009effe3046405d5001d005e4023041a071186101d1aa00714a010890d02a000810d8c07a41e171c010a031c000a10061e10fc014bb016544bb014545b58b90010ffc038594bb00f5458b9001000403859c4d4ec10c4ee310010e4e4f4ec10e6ee10fec410ee11123930132115211136363332001514002122262735161633323635342623220607dd0319fda02c582cfa0124fed4feef5ec3685ac06badcacaad51a15405d5aafe920f0ffeeeeaf1fef52020cb3130b69c9cb624260002008fffe3049605f0000b0024005840241306000d860c00a01606a01c16a510a00c8922911c8c250c22091c191e131c03211f1b2510fcececf4ece4310010e4f4e4fce410ee10ee10ee111239304014cb00cb01cd02cd03cd04cb05cb0607a41eb21e025d015d0122061514163332363534260115262623220203363633320015140023200011100021321602a4889f9f88889f9f01094c9b4cc8d30f3bb26be10105fef0e2fefdfeee0150011b4c9b033bbaa2a1bbbba1a2ba0279b82426fef2feef575dfeefebe6feea018d0179016201a51e00000100a80000046805d5000600634018051102030203110405044205a0008103050301040100060710fcccc411393931002ff4ec304b5358071005ed071005ed5922014bb0165458bd00070040000100070007ffc03811373859401258020106031a05390548056703b000b006075d005d13211501230121a803c0fde2d301fefd3305d556fa81052b000003008bffe3048b05f0000b0023002f00434025180c00a02706a01e2da012911e8c27a330180c242a1c15241c0f091c151b1e031c0f211b3010fcc4ecf4c4ec10ee10ee113939310010ece4f4ec10ee10ee393930012206151416333236353426252626353436333216151406071616151404232224353436131416333236353426232206028b90a5a59090a6a5fea58291ffdedffe918192a3fef7f7f7fef7a448918382939382839102c59a87879a9b86879a5620b280b3d0d0b380b22022c68fd9e8e8d98fc60161748282747482820000020081ffe3048705f00018002400584023071f1901860019a00aa504a00089161fa01091168c25071c1c21131e0022221c0d1b2510fcece4f4ecec310010e4f4ec10e6fef5ee10ee111239304016c419c21ac01bc01cc01dc21ec41f07aa12bc12e912035d015d37351616333212130606232200353400332000111000212226013236353426232206151416e14c9c4bc8d30f3ab26ce0fefb0110e201030111feb1fee54c9c013e889f9f88889f9f1fb82426010d0112565c010febe60116fe73fe86fe9ffe5b1e0297baa2a1bbbba1a2ba00000200f0000001c3042300030007001c400e068304a60083020501030400180810fc3cec3231002fecf4ec303733152311331523f0d3d3d3d3fefe0423fe0002009eff1201c304230003000900254013028300079e048300a60a07080501190400180a10fc3cec32d4cc310010e4fcec10ee3013331523113315032313f0d3d3d3a481520423fefdd9acfec00140000100d9005e05db04a60006004d402a029c030403019c0001040403019c0201050605009c06054205040201000503a806a7070102002404230710fcec3239310010f4ec1739304b53580704ed071008ed071008ed071004ed592209021501350105dbfbf80408fafe050203f0fe91fe93b601d1a601d100000200d9016005db03a200030007001c400d009c02069c040805010400230810fc3cc432310010d4ecd4ec301321152115211521d90502fafe0502fafe03a2a8f0aa000100d9005e05db04a60006004f402b069c0006030403059c040403009c010201069c05060202014206050302000504a801a7070602240400230710fc3cec39310010f4ec1739304b5358071008ed071004ed071004ed071008ed592213350115013501d90502fafe040603f0b6fe2fa6fe2fb6016d00020093000003b005f0000300240065402b241e0906040a1d13040014861388109517910083021d1a0d0905040a1e010d1c1a041c05010300261a132510dc4bb00c5458b90013ffc03859c4fcecd4ec10ee11393911123911123931002feef6fef4ee10cd11393917393001b679097a0a7a20035d253315231323353436373736363534262322060735363633321615140607070606070606150187cbcbc5bf385a5a3933836c4fb3615ec167b8df485a582f27080606fefe01919a65825659355e31596e4643bc3938c29f4c8956562f3519153c3400020087fe9c077105a2000b004c00954032180c0309a919151b03a94c0f34330fac30a93715ac24a937434d33341e1a00281206180c281a2b1e2849122b2a28492c3d4d10dcecfcec10fefdfe3cc610ee11123939310010d4c4fcec10feedd4c610c5ee3210c4ee11393930004bb009544bb00c545b4bb010545b4bb013545b4bb014545b58bd004dffc00001004d004d0040381137385940090f4e1f4e2f4e3f4e04015d011416333236353426232206010606232226353436333216173533113636353426272624232206070602151412171604333236371706042322242726023534123736243332041716161510000502fa8e7c7b8d907a798f02213c9b67acd7d8ab679c3b8f92a53f4068fed5b07be2609db1736d6901149d81f9685a7dfed998b9feb8808086887e810152bdd4016b7b4b4ffec2fee802198fa3a48e8ca5a4fe484d49f9c8c8fa4b4c83fd2016dfb16bbc50838b414066feb5c19ffeea6a686d57516f6167837d7d0149bdb6014a7d7f87aea062e67bfef9fed00600000200100000056805d50002000a00c2404100110100040504021105050401110a030a0011020003030a0711050406110505040911030a08110a030a4200030795010381090509080706040302010009050a0b10d4c4173931002f3ce4d4ec1239304b5358071005ed0705ed071005ed0705ed071008ed071005ed071005ed071008ed5922b2200c01015d40420f010f020f070f080f005800760070008c000907010802060309041601190256015802500c67016802780176027c0372047707780887018802800c980299039604175d005d010121013301230321032302bcfeee0225fe7be50239d288fd5f88d5050efd1903aefa2b017ffe81000300c9000004ec05d5000800110020004340231900950a0995128101950aad1f110b080213191f05000e1c1605191c2e09001c12042110fcec32fcecd4ec111739393931002fececf4ec10ee3930b20f2201015d01112132363534262301112132363534262325213216151406071616151404232101930144a39d9da3febc012b94919194fe0b0204e7fa807c95a5fef0fbfde802c9fddd878b8c850266fe3e6f727170a6c0b189a21420cb98c8da00010073ffe3052705f000190036401a0da10eae0a951101a100ae04951791118c1a07190d003014101a10fcec32ec310010e4f4ecf4ec10eef6ee30b40f1b1f1b02015d0115262623200011100021323637150606232000111000213216052766e782ff00fef00110010082e7666aed84feadfe7a0186015386ed0562d55f5efec7fed8fed9fec75e5fd34848019f01670168019f47000200c9000005b005d500080011002e4015009509810195100802100a0005190d32001c09041210fcecf4ec113939393931002fecf4ec30b2601301015d0111332000111000212521200011100021210193f40135011ffee1fecbfe42019f01b20196fe68fe50fe61052ffb770118012e012c0117a6fe97fe80fe7efe96000100c90000048b05d5000b002e401506950402950081089504ad0a05010907031c00040c10fcec32d4c4c431002fececf4ec10ee30b21f0d01015d132115211121152111211521c903b0fd1a02c7fd3902f8fc3e05d5aafe46aafde3aa000100c90000042305d50009002940120695040295008104ad08050107031c00040a10fcec32d4c431002fecf4ec10ee30b20f0b01015d13211521112115211123c9035afd700250fdb0ca05d5aafe48aafd370000010073ffe3058b05f0001d0039402000051b0195031b950812a111ae15950e91088c1e02001c1134043318190b101e10fcecfce4fcc4310010e4f4ecf4ec10fed4ee1139393025112135211106042320001110002132041715262623200011100021323604c3feb6021275fee6a0fea2fe75018b015e9201076f70fc8bfeeefeed011301126ba8d50191a6fd7f53550199016d016e01994846d75f60fecefed1fed2fece25000100c90000053b05d5000b002c4014089502ad0400810a0607031c053809011c00040c10fcec32fcec3231002f3ce432fcec30b2500d01015d133311211133112311211123c9ca02decacafd22ca05d5fd9c0264fa2b02c7fd3900000100c90000019305d50003002eb700af02011c00040410fc4bb0105458b9000000403859ec31002fec3001400d30054005500560058f059f05065d13331123c9caca05d5fa2b000001ff96fe66019305d5000b004240130b0200079505b000810c05080639011c00040c10fc4bb0105458b9000000403859ece43939310010e4fcec1139393001400d300d400d500d600d8f0d9f0d065d133311100623233533323635c9cacde34d3f866e05d5fa93fef2f4aa96c2000100c90000056a05d5000a00ef4028081105060507110606050311040504021105050442080502030300af09060501040608011c00040b10fcec32d4c4113931002f3cec321739304b5358071004ed071005ed071005ed071004ed5922b2080301015d4092140201040209081602280528083702360534084702460543085502670276027705830288058f0894029b08e702150603090509061b031907050a030a07180328052b062a073604360536063507300c41034004450540064007400c62036004680567077705700c8b038b058e068f078f0c9a039d069d07b603b507c503c507d703d607e803e904e805ea06f703f805f9062c5d71005d711333110121010121011123c9ca029e0104fd1b031afef6fd33ca05d5fd890277fd48fce302cffd3100000100c90000046a05d500050025400c0295008104011c033a00040610fcecec31002fe4ec304009300750078003800404015d133311211521c9ca02d7fc5f05d5fad5aa000100c90000061f05d5000c00bf403403110708070211010208080702110302090a0901110a0a09420a070203080300af080b050908030201050a061c043e0a1c00040d10fcecfcec11173931002f3cc4ec32111739304b5358071005ed071008ed071008ed071005ed5922b2700e01015d405603070f080f09020a15021407130a260226072007260a200a3407350a69027c027b07790a80028207820a90021604010b0313011b0323012c032708280934013c035608590965086a097608790981018d0395019b03145d005d13210101211123110123011123c9012d017d017f012dc5fe7fcbfe7fc405d5fc0803f8fa2b051ffc000400fae1000100c90000053305d500090079401e071101020102110607064207020300af0805060107021c0436071c00040a10fcecfcec11393931002f3cec323939304b5358071004ed071004ed5922b21f0b01015d40303602380748024707690266078002070601090615011a06460149065701580665016906790685018a0695019a069f0b105d005d13210111331121011123c901100296c4fef0fd6ac405d5fb1f04e1fa2b04e1fb1f00020073ffe305d905f0000b00170023401306951200950c91128c1809190f33031915101810fcecfcec310010e4f4ec10ee300122001110003332001110002720001110002120001110000327dcfefd0103dcdc0101feffdc013a0178fe88fec6fec5fe870179054cfeb8fee5fee6feb80148011a011b0148a4fe5bfe9efe9ffe5b01a40162016201a5000200c90000048d05d500080013003a40180195100095098112100a0802040005190d3f11001c09041410fcec32fcec11173931002ff4ecd4ec30400b0f151f153f155f15af1505015d01113332363534262325213204151404232311230193fe8d9a9a8dfe3801c8fb0101fefffbfeca052ffdcf92878692a6e3dbdde2fda800020073fef805d905f0000b001d0052402a1110020f010c0d0c0e010d0d0c420f1e0c06951200951891128c0d1e0d1b0f0c0309191b33031915101e10fcecfcec1139391139310010c4e4f4ec10ee391239304b5358071005ed071005ed173959220122001110003332001110001301232706062320001110002120001110020327dcfefd0103dcdc0101feff3f010af4dd212310fec5fe870179013b013a0178d1054cfeb8fee5fee6feb80148011a011b0148facffeddef020201a50161016201a5fe5bfe9efefcfe8e00000200c90000055405d50013001c00b14035090807030a061103040305110404034206040015030415950914950d810b040506031109001c160e050a191904113f140a1c0c041d10fcec32fcc4ec1117391139393931002f3cf4ecd4ec123912391239304b5358071005ed071005ed1117395922b2401e01015d40427a1301050005010502060307041500150114021603170425002501250226032706260726082609201e3601360246014602680575047505771388068807980698071f5d005d0116161713230326262323112311212016151406011133323635342623038d417b3ecdd9bf4a8b78dcca01c80100fc83fd89fe9295959202bc16907efe68017f9662fd8905d5d6d88dba024ffdee878383850000010087ffe304a205f00027007e403c0d0c020e0b021e1f1e080902070a021f1f1e420a0b1e1f0415010015a11494189511049500942591118c281e0a0b1f1b0700221b190e2d071914222810dcc4ecfcece4111239393939310010e4f4e4ec10eef6ee10c6111739304b535807100eed11173907100eed1117395922b20f2901015db61f292f294f29035d01152626232206151416171716161514042122262735161633323635342627272626353424333216044873cc5fa5b377a67ae2d7feddfee76aef807bec72adbc879a7be2ca0117f569da05a4c53736807663651f192bd9b6d9e0302fd04546887e6e7c1f182dc0abc6e426000001fffa000004e905d50007004a400e0602950081040140031c0040050810d4e4fce431002ff4ec3230014bb00a5458bd00080040000100080008ffc03811373859401300091f00100110021f071009400970099f09095d03211521112311210604effdeecbfdee05d5aafad5052b00000100b2ffe3052905d50011004040160802110b0005950e8c09008112081c0a38011c00411210fc4bb0105458b90000ffc03859ecfcec310010e432f4ec11393939393001b61f138f139f13035d133311141633323635113311100021200011b2cbaec3c2aecbfedffee6fee5fedf05d5fc75f0d3d3f0038bfc5cfedcfed6012a012400000100100000056805d5000600b7402704110506050311020306060503110403000100021101010042030401af0006040302000505010710d4c4173931002fec3239304b5358071005ed071008ed071008ed071005ed5922b2500801015d406200032a03470447055a037d038303070600070208040906150114021a041a052a002601260229042905250620083800330133023c043c053706480045014502490449054706590056066602690469057a0076017602790479057506800898009706295d005d21013301013301024afdc6d301d901dad2fdc705d5fb1704e9fa2b00010044000007a605d5000c017b4049051a0605090a09041a0a09031a0a0b0a021a01020b0b0a061107080705110405080807021103020c000c011100000c420a050203060300af0b080c0b0a09080605040302010b07000d10d4cc173931002f3cec32321739304b5358071005ed071008ed071008ed071005ed071008ed071005ed0705ed071008ed5922b2000e01015d40f206020605020a000a000a120a2805240a200a3e023e05340a300a4c024d05420a400a59026a026b05670a600a7b027f027c057f05800a960295051d070009020803000406050005000601070408000807090009040a0a0c000e1a0315041508190c100e200421052006200720082309240a250b200e200e3c023a033504330530083609390b3f0c300e460046014a0240044505400542064207420840084009440a4d0c400e400e58025608590c500e66026703610462056006600760086409640a640b770076017b027803770474057906790777087008780c7f0c7f0e860287038804890585098a0b8f0e97049f0eaf0e5b5d005d1333010133010133012301012344cc013a0139e3013a0139cdfe89fefec5fec2fe05d5fb1204eefb1204eefa2b0510faf00001003d0000053b05d5000b006640060d0406000a0c10d4c4dcc4c431b480007f0a025d0040050300af09062f3cec32304bb04250584014071106060509110a0b0a03110405040111000b00050710ec0710ec0710ec0710ec40140b0a03070008090407000509040601020a0306010f0f0f0f5913330101330101230101230181d901730175d9fe200200d9fe5cfe59da021505d5fdd5022bfd33fcf8027bfd85031d000001fffc000004e705d500080094402803110405040211010205050402110302080008011100000842020300af0602070440051c0040070910d4e4fce4123931002fec3239304b5358071005ed071008ed071008ed071005ed5922b2000a01015d403c05021402350230023005300846024002400540085102510551086502840293021016011a031f0a2601290337013803400a670168037803700a9f0a0d5d005d03330101330111231104d9019e019bd9fdf0cb05d5fd9a0266fcf2fd3902c7000001005c0000051f05d500090090401b03110708070811020302420895008103950508030001420400060a10dc4bb009544bb00a545b58b90006ffc03859c4d4e411393931002fecf4ec304b5358071005ed071005ed592201404005020a0718072902260738074802470748080905030b08000b16031a08100b2f0b350339083f0b47034a084f0b55035908660369086f0b770378087f0b9f0b165d005d13211501211521350121730495fc5003c7fb3d03b0fc6705d59afb6faa9a0491000100b0fef2025806140007003b400f04a906b202a900b10805010343000810dc4bb00c5458b90000004038594bb012544bb013545b58b90000ffc03859fccc32310010fcecf4ec301321152311331521b001a8f0f0fe5806148ff9fc8f00010000ff4202b205d50003002d4014021a010100001a03030242019f008104020001032fc43939310010f4ec304b5358071005ed071005ed592213012301aa0208aafdf805d5f96d069300000100c7fef2026f061400070030401003a901b205a900b1080043040602040810fc4bb00f544bb010545b58b90002004038593cdcec310010fcecf4ec300111213533112335026ffe58efef0614f8de8f06048f000100d903a805db05d500060018400a0304010081070301050710dccc39310010f4cc3239300101230101230103bc021fc9fe48fe48c9021f05d5fdd3018bfe75022d000001ffecfe1d0414feac0003000fb500a90100020410c4c43100d4ec30011521350414fbd8feac8f8f00000100aa04f00289066600030031400901b400b3040344010410dcec310010f4ec30004bb009544bb00e545b58bd0004ffc00001000400040040381137385901012301016f011a99feba0666fe8a01760002007bffe3042d047b000a002500bc4027191f0b17090e00a91706b90e1120861fba1cb923b8118c170c001703180d09080b1f030814452610fcecccd4ec323211393931002fc4e4f4fcf4ec10c6ee10ee11391139123930406e301d301e301f3020302130223f27401d401e401f402040214022501d501e501f50205021502250277027851d871e871f8720872185229027a027f0271e301e301f30203021401e401f40204021501e501f50205021601e601f60206021701e701f70207021801e801f80208021185d015d012206151416333236353537112335060623222635343633213534262322060735363633321602bedfac816f99b9b8b83fbc88accbfdfb0102a79760b65465be5af3f00233667b6273d9b4294cfd81aa6661c1a2bdc0127f8b2e2eaa2727fc00000200baffe304a40614000b001c0038401903b90c0f09b918158c0fb81b971900121247180c06081a461d10fcec3232f4ec31002fece4f4c4ec10c6ee30b6601e801ea01e03015d013426232206151416333236013636333212111002232226271523113303e5a79292a7a79292a7fd8e3ab17bccffffcc7bb13ab9b9022fcbe7e7cbcbe7e702526461febcfef8fef8febc6164a806140000010071ffe303e7047b0019003f401b00860188040e860d880ab91104b917b8118c1a07120d004814451a10fce432ec310010e4f4ec10fef4ee10f5ee30400b0f1b101b801b901ba01b05015d011526262322061514163332363715060623220011100021321603e74e9d50b3c6c6b3509d4e4da55dfdfed6012d010655a20435ac2b2be3cdcde32b2baa2424013e010e0112013a2300020071ffe3045a06140010001c003840191ab9000e14b905088c0eb801970317040008024711120b451d10fcecf4ec323231002fece4f4c4ec10c4ee30b6601e801ea01e03015d011133112335060623220211101233321601141633323635342623220603a2b8b83ab17ccbffffcb7cb1fdc7a79292a8a89292a703b6025ef9eca86461014401080108014461fe15cbe7e7cbcbe7e70000020071ffe3047f047b0014001b00704024001501098608880515a90105b90c01bb18b912b80c8c1c1b1502081508004b02120f451c10fcecf4ecc4111239310010e4f4ece410ee10ee10f4ee1112393040293f1d701da01dd01df01d053f003f013f023f153f1b052c072f082f092c0a6f006f016f026f156f1b095d71015d01152116163332363715060623200011100033320007262623220607047ffcb20ccdb76ac76263d06bfef4fec70129fce20107b802a5889ab90e025e5abec73434ae2a2c0138010a01130143feddc497b4ae9e000001002f000002f8061400130059401c0510010c08a906018700970e06bc0a02130700070905080d0f0b4c1410fc4bb00a5458b9000b004038594bb00e5458b9000bffc038593cc4fc3cc4c412393931002fe432fcec10ee321239393001b640155015a015035d011523220615152115211123112335333534363302f8b0634d012ffed1b9b0b0aebd0614995068638ffc2f03d18f4ebbab00020071fe56045a047b000b0028004a4023190c1d0912861316b90f03b92623b827bc09b90fbd1a1d261900080c4706121220452910fcc4ecf4ec323231002fc4e4ece4f4c4ec10fed5ee1112393930b6602a802aa02a03015d013426232206151416333236171002212226273516163332363535060623220211101233321617353303a2a59594a5a59495a5b8fefefa61ac51519e52b5b439b27ccefcfcce7cb239b8023dc8dcdcc8c7dcdcebfee2fee91d1eb32c2abdbf5b6362013a01030104013a6263aa00000100ba000004640614001300344019030900030e0106870e11b80c970a010208004e0d09080b461410fcec32f4ec31002f3cecf4c4ec1112173930b2601501015d01112311342623220615112311331136363332160464b87c7c95acb9b942b375c1c602a4fd5c029e9f9ebea4fd870614fd9e6564ef00000200c100000179061400030007002b400e06be04b100bc020501080400460810fc3cec3231002fe4fcec30400b1009400950096009700905015d1333112311331523c1b8b8b8b80460fba00614e9000002ffdbfe5601790614000b000f0044401c0b0207000ebe0c078705bd00bc0cb110081005064f0d01080c00461010fc3cec32e4391239310010ece4f4ec10ee1112393930400b1011401150116011701105015d13331114062323353332363511331523c1b8a3b54631694cb8b80460fb8cd6c09c61990628e9000100ba0000049c0614000a00bc40290811050605071106060503110405040211050504420805020303bc009709060501040608010800460b10fcec32d4c4113931002f3cece41739304b5358071004ed071005ed071005ed071004ed5922b2100c01015d405f04020a081602270229052b0856026602670873027705820289058e08930296059708a3021209050906020b030a072803270428052b062b07400c6803600c8903850489058d068f079a039707aa03a705b607c507d607f703f003f704f0041a5d71005d1333110133010123011123bab90225ebfdae026bf0fdc7b90614fc6901e3fdf4fdac0223fddd000100c100000179061400030022b7009702010800460410fcec31002fec30400d10054005500560057005f00506015d13331123c1b8b80614f9ec00000100ba0000071d047b0022005a4026061209180f00061d07150c871d2003b81bbc19100700110f0808065011080f501c18081a462310fcec32fcfcfcec11123931002f3c3ce4f43cc4ec32111217393040133024502470249024a024a024bf24df24ff2409015d0136363332161511231134262322061511231134262322061511231133153636333216042945c082afbeb972758fa6b972778da6b9b93fb0797aab03897c76f5e2fd5c029ea19cbea4fd87029ea29bbfa3fd870460ae67627c00000100ba00000464047b001300364019030900030e0106870e11b80cbc0a010208004e0d09080b461410fcec32f4ec31002f3ce4f4c4ec1112173930b46015cf1502015d01112311342623220615112311331536363332160464b87c7c95acb9b942b375c1c602a4fd5c029e9f9ebea4fd870460ae6564ef00020071ffe30475047b000b0017004a401306b91200b90cb8128c1809120f51031215451810fcecf4ec310010e4f4ec10ee3040233f197b007b067f077f087f097f0a7f0b7b0c7f0d7f0e7f0f7f107f117b12a019f01911015d012206151416333236353426273200111000232200111000027394acab9593acac93f00112feeef0f1feef011103dfe7c9c9e7e8c8c7e99cfec8feecfeedfec70139011301140138000200bafe5604a4047b0010001c003e401b1ab9000e14b90508b80e8c01bd03bc1d11120b471704000802461d10fcec3232f4ec310010e4e4e4f4c4ec10c4ee304009601e801ea01ee01e04015d25112311331536363332121110022322260134262322061514163332360173b9b93ab17bccffffcc7bb10238a79292a7a79292a7a8fdae060aaa6461febcfef8fef8febc6101ebcbe7e7cbcbe7e700020071fe56045a047b000b001c003e401b03b90c0f09b91815b80f8c1bbd19bc1d180c06081a47001212451d10fcecf4ec3232310010e4e4e4f4c4ec10c6ee304009601e801ea01ee01e04015d0114163332363534262322060106062322021110123332161735331123012fa79292a8a89292a702733ab17ccbffffcb7cb13ab8b8022fcbe7e7cbcbe7e7fdae646101440108010801446164aaf9f600000100ba0000034a047b001100304014060b0700110b03870eb809bc070a06080008461210fcc4ec3231002fe4f4ecc4d4cc11123930b450139f1302015d012626232206151123113315363633321617034a1f492c9ca7b9b93aba85132e1c03b41211cbbefdb20460ae666305050001006fffe303c7047b002700e7403c0d0c020e0b531f1e080902070a531f1f1e420a0b1e1f041500860189041486158918b91104b925b8118c281e0a0b1f1b0700521b080e07081422452810fcc4ecd4ece4111239393939310010e4f4ec10fef5ee10f5ee121739304b535807100eed111739070eed1117395922b2002701015d406d1c0a1c0b1c0c2e092c0a2c0b2c0c3b093b0a3b0b3b0c0b200020012402280a280b2a132f142f152a16281e281f292029212427860a860b860c860d12000000010202060a060b030c030d030e030f03100319031a031b031c041d09272f293f295f297f2980299029a029f029185d005d7101152626232206151416171716161514062322262735161633323635342627272626353436333216038b4ea85a898962943fc4a5f7d85ac36c66c661828c65ab40ab98e0ce66b4043fae282854544049210e2a99899cb62323be353559514b50250f2495829eac1e0000010037000002f2059e0013003840190e05080f03a9001101bc08870a0b08090204000810120e461410fc3cc4fc3cc432393931002fecf43cc4ec3211393930b2af1501015d01112115211114163333152322263511233533110177017bfe854b73bdbdd5a28787059efec28ffda0894e9a9fd202608f013e00000200aeffe30458047b00130014003b401c030900030e0106870e118c0a01bc14b80c0d0908140b4e020800461510fcecf439ec3231002fe4e432f4c4ec1112173930b46f15c01502015d131133111416333236351133112335060623222601aeb87c7c95adb8b843b175c1c801cf01ba02a6fd619f9fbea4027bfba0ac6663f003a8000001003d0000047f0460000600fb402703110405040211010205050402110302060006011100000642020300bf0506050302010504000710d44bb00a5458b90000004038594bb014544bb015545b58b90000ffc03859c4173931002fec3239304b5358071005ed071008ed071008ed071005ed592201408e48026a027b027f02860280029102a402080600060109030904150015011a031a0426002601290329042008350035013a033a0430084600460149034904460548064008560056015903590450086600660169036904670568066008750074017b037b0475057a068500850189038904890586069600960197029a03980498059706a805a706b008c008df08ff083e5d005d133301013301233dc3015e015ec3fe5cfa0460fc5403acfba000010056000006350460000c01eb404905550605090a0904550a0903550a0b0a025501020b0b0a061107080705110405080807021103020c000c011100000c420a050203060300bf0b080c0b0a09080605040302010b07000d10d44bb00a544bb011545b4bb012545b4bb013545b4bb00b545b58b9000000403859014bb00c544bb00d545b4bb010545b58b90000ffc03859cc173931002f3cec32321739304b5358071005ed071008ed071008ed071005ed071008ed071005ed0705ed071008ed59220140ff050216021605220a350a49024905460a400a5b025b05550a500a6e026e05660a79027f0279057f05870299029805940abc02bc05ce02c703cf051d0502090306040b050a080b09040b050c1502190316041a051b081b09140b150c2500250123022703210425052206220725082709240a210b230c390336043608390c300e460248034604400442054006400740084409440a440b400e400e560056015602500451055206520750085309540a550b6300640165026a0365046a056a066a076e09610b670c6f0e7500750179027d0378047d057a067f067a077f07780879097f097b0a760b7d0c870288058f0e97009701940293039c049b05980698079908402f960c9f0ea600a601a402a403ab04ab05a906a907ab08a40caf0eb502b103bd04bb05b809bf0ec402c303cc04ca05795d005d1333131333131333012303032356b8e6e5d9e6e5b8fedbd9f1f2d90460fc96036afc96036afba00396fc6a0001003b000004790460000b014340460511060706041103040707060411050401020103110202010b110001000a11090a0101000a110b0a0708070911080807420a070401040800bf05020a0704010408000208060c10d44bb00a544bb00f545b4bb010545b4bb011545b58b90006004038594bb0145458b90006ffc03859c4d4c411173931002f3cec321739304b5358071005ed071008ed071008ed071005ed071005ed071008ed071008ed071005ed59220140980a04040a1a04150a260a3d04310a55045707580a660a76017a047607740a8d04820a99049f049707920a900aa601a904af04a507a30aa00a1c0a03040505090a0b1a03150515091a0b2903260525092a0b200d3a013903370534073609390b300d4903460545094a0b400d590056015902590357055606590756085609590b500d6f0d78017f0d9b019407ab01a407b00dcf0ddf0dff0d2f5d005d09022301012301013301010464fe6b01aad9febafebad901b3fe72d9012901290460fddffdc101b8fe48024a0216fe71018f000001003dfe56047f0460000f018b40430708020911000f0a110b0a00000f0e110f000f0d110c0d00000f0d110e0d0a0b0a0c110b0b0a420d0b0910000b058703bd0e0bbc100e0d0c0a09060300080f040f0b1010d44bb00a544bb008545b58b9000b004038594bb0145458b9000bffc03859c4c4111739310010e432f4ec113911391239304b5358071005ed071008ed071008ed071005ed071008ed0705ed173259220140f0060005080609030d160a170d100d230d350d490a4f0a4e0d5a095a0a6a0a870d800d930d120a000a09060b050c0b0e0b0f1701150210041005170a140b140c1a0e1a0f2700240124022004200529082809250a240b240c270d2a0e2a0f201137003501350230043005380a360b360c380d390e390f30114100400140024003400440054006400740084209450a470d490e490f40115400510151025503500450055606550756085709570a550b550c590e590f501166016602680a690e690f60117b08780e780f89008a09850b850c890d890e890f9909950b950c9a0e9a0fa40ba40cab0eab0fb011cf11df11ff11655d005d0506062323353332363737013301013302934e947c936c4c543321fe3bc3015e015ec368c87a9a488654044efc94036c0000010058000003db04600009009d401a081102030203110708074208a900bc03a905080301000401060a10dc4bb00b544bb00c545b58b90006ffc038594bb0135458b9000600403859c432c411393931002fecf4ec304b5358071005ed071005ed592201404205021602260247024907050b080f0b18031b082b08200b36033908300b400140024503400440054308570359085f0b6001600266036004600562087f0b800baf0b1b5d005d1321150121152135012171036afd4c02b4fc7d02b4fd650460a8fcdb93a803250000010100feb204170614002400774034190f150b0625091a10151d0b05202103000ba90900a901c00915a913b1250c090a05241619001d0a05130214002019430a0f052510d44bb00c5458b90005004038593cc4fc3cc43239391112391112393911123939310010fcecc4f4ec10ee1217391239113939111239111239393001b20026015d0515232226353534262323353332363535343633331523220615151406071616151514163304173ef9a96c8e3d3d8f6ba9f93e448d565b6e6f5a568dbe9094ddef97748f7395f0dd938f588df89d8e191b8e9cf88d580000010104fe1d01ae061d00030012b70100b1040005020410d4ec310010fccc300111231101aeaa061df80008000000010100feb2041706140024008740361f251b160c0f081b0b15190f040520030019a91b00a923c01b0fa911b1251c191a150f010400081a15231204001a1f154310000b042510d44bb00a5458b90004ffc038594bb00e5458b90004004038593cc432fc3cc4111239391112391112393911123939310010fcecc4f4ec10ee1217391112393911391139391112393001b20026015d053332363535343637262635353426232335333216151514163333152322061515140623230100468c555a6f6f5a558c463ff9a76c8e3e3e8e6ca7f93fbe568ff89c8e1b198e9df88e578f93ddf095738f7497efdd9400000100d901d305db0331001d0023401001101b0c0013049c1b139c0c1e000f1e10d4c4310010d4fcd4ec10c0111239393001150606232227262726272623220607353636333217161716171633323605db69b3616e920b05070f9b5e58ac6269b3616e930a05080e9b5e56a90331b24f443b040203053e4d53b24f453c040203053e4c0000020135fe8b020004600003000900654011070083048102bc0a08070400030501000a10fc3cec323939310010f4e4fccc30014bb00b5458bd000a00400001000a000affc03811373859014bb00f544bb010545b4bb013545b58bd000affc00001000a000a00403811373859b6000b200b500b035d012335331123111333130200cbcbcb15a2140362fefa2b028f0165fe9b000200acfec704230598000600210051402b131614000f0c010b078608880b10860f880cb914160bb91d1f1cb8168c221c1500091e130b0f070412192210dcecd43cd43c3cec3232310010e4f43cc4ec10c4fef4ee10f5ee1239111239111239302511060615141601152626270336363715060607112311260011100037113313161602a693a4a402104a88440146894841894d66f1fef70109f16601498983035812e2b8b9e203a1ac292a03fca0052a27aa1e2307fee4012014013301010102013216011ffee10421000100810000046205f0001b00604021071608018600120aa914080c04a000941991100ca00e000d090b071c130f15111c10dc3cccccfc3cc4d4c431002fec32f4e4ec10d43cee3210ee11393930014bb00c5458bd001cffc00001001c001c00403811373859b43601360202005d01152626232206151521152111211521353311233533351036333216044e4c883d94740187fe79022dfc1fecc7c7d6e83d9705b4b629299bd4d78ffe2faaaa01d18fee0105f31f000002005e005204bc04b20023002f0083404903091b15042d1e00271c02211d0c122d140b0a03130f011d2db913eb0fec27b91deb21301e0c0012042a2414301c151b2a1d131c180903240b0a0103022428027306742a281c73183010dce4ecf4e4ec1217391239391112393912393911123911121739310010d4e4ecf4e4ec10c0111217391239391112393911393912173930013717071616151406071707270606232226270727372626353436372737173636333216133426232206151416333236037bcf72ce25242628d172cf3b743d3a783dcf71cf25252626cf73cf3774403c755c9b72709e9d71719c03e1d173ce3b773e3f7339cf71cf28262525cf73ce3e763a407438ce73cf272524fe7c709a9a70729c9d0000010052000004c305d5001800c6404610021116110f020e0f1616110f02100f080d080e020d0d08420f0b090400d31706120bd31409100d81020c090e0305160f0315121003001166130065011c0d660a056507031910d43cec32ecfcec32ec12173912393911173931002fe432d43cec32d43cec32111239304b5358071005ed071008ed071008ed071005ed5922014bb00c5458bd0019ffc0000100190019004038113738594028860f900fa60fa00fb50f05270c270d270e291028112812370e3910870c8812a60da50eaa10a9110e5d005d01211123112135213527213521013301013301211521071521048dfe63c9fe6001a054feb40108fec3be017b0179bffec20108feb554019f01c7fe3901c77b339b7b024afd4402bcfdb67b9b330000020104fea201ae059800030007001c400d01f50004f5050804000506020810dc3cec32310010d4ecd4ec30011123111311231101aeaaaaaa0198fd0a02f60400fd0a02f6000002005cff3d03a205f0000b003e0091403c2f302a0600171d3036040d278a260d8a0c2ac626c52310c60cc53c91233f2f0600173004131d2d0936031357392d572009570c221a3926220357333f10dcece4c4d4e4ecd4ec10ee113911123911173939310010c4f4e4ec10e6ee10ee10ee111739393911123930014bb00a544bb00b545b4bb00c545b4bb00e545b58bd003f00400001003f003fffc03811373859010606151416173636353426131526262322061514171617161615140607161615140623222627351616333236353427272626353436372626353436333216017b3f3e8bfa3f3e8fcc538f38616cce1a0ed3835c5d3e39ccad499a5857943a6671dd19d6805d5b3b3bc8a6499903a82e5a2e4c85872d5b2e4b880293a4272750475a730f08779a655a8c35346d408ea81d1da42727544c667b0e7899665b8f312c7045829f1d00000200d7054603290610000300070092400e0602ce0400cd080164000564040810dcfcd4ec310010fc3cec3230004bb00a544bb00d545b58bd00080040000100080008ffc03811373859014bb00c544bb00d545b4bb00e545b4bb017545b58bd0008ffc000010008000800403811373859014bb00f544bb019545b58bd00080040000100080008ffc03811373859401160016002600560067001700270057006085d0133152325331523025ecbcbfe79cbcb0610cacaca000003011b000006e505cd0017002f0049004340263dcb3e3acc41ca2431cb3034cc47ca18c900c824c90c3761443d305e2a0906445e1e0906124a10dcccfcec10feed3210ee31002feef6fefdeed6ee10fdeed6ee30013204171612151402070604232224272602353412373624172206070606151416171616333236373636353426272626171526262322061514163332363715060623222635343633321604009801076d6d6c6c6d6dfef99898fef96d6d6c6c6d6d01079883e25e5e60605e5ee28384e35e5d5d5e5c5ee3a742824295a7ab9b407a42438946d8fbfbd8498805cd6e6d6dfefa9a98fefb6d6d6e6e6d6d0105989a01066d6d6e675e5e5ee58281e35e5e5f5f5e5de28385e35d5e5ef5812120af9d9fae1f227f1d1cf4d0d1f21c000003007301d5033b05f00003001e0029005f4033280725041f12181002e3001fdd1000e125dd050a19df18de15dd0ae01c912a00180d1f10220602012811066b046c18226b0d2a10dcecccfcec3232c0c011123939111239310010f4e4fcf4ec10c4eeedd6ee10ee1112391239113939301321152101112335060623222635343633333534262322060735363633321605220615141633323635358b02b0fd5002ae952c905d8098bfbcb675753e8844499145b7b3feeca17e6252688202507b02b8fe40703f448771878a045b5b22227f1c1cb0f0434f404d90721d0002009e008d042504230006000d0086404903e804050402e8010205050402e8030206000601e80000060ae80b0c0b09e808090c0c0b09e80a090d070d08e807070d4209020b04e70700a60e090c05020703006f050a076f0c6e0e10fcfc3cd4ec321139111239310010f43cec323939304b5358071004ed071008ed071008ed071004ed071004ed071008ed071008ed071004ed592201150101150135131501011501350425fed3012dfe2b23fed3012dfe2b0423bffef4fef4bf01a25201a2bffef4fef4bf01a25200000100d9011f05db035e00050017400a049c020006031701000610dcd4ec310010d4c4ec30132111231121d90502a8fba6035efdc10195000001006401df027f028300030011b6009c020401000410dccc310010d4ec301321152164021bfde50283a4000004011b000006e505cd0017002f0038004c006040364542433f32c94830c9394a43ca0c39ca00c918c80cc924484533300431423c3f39364931604b3660433c5e12091e4b5e06091e5f2a4d10dce4fcec10fefdc4ee10ee32113939123912173931002feef6feed10ed3210eed6ee39123939300122060706061514161716163332363736363534262726262732041716121514020706042322242726023534123736241323113332363534262732161514060716161717232726262323112311040083e25e5e60605e5ee28384e35e5d5d5e5c5ee3849801076d6d6c6c6d6dfef99898fef96d6d6c6c6d6d01077d7b7b6e575866b0ae696018432e89ac813b4936429b05665e5e5ee58281e35e5e5f5f5e5de28385e35d5e5e676e6d6dfefa9a98fefb6d6d6e6e6d6d0105989a01066d6d6efe62feec3e4b4c3f677779567011084d49dfd16033fe9c0344000100d50562032b05f60003002fb702ef00ee0401000410d4cc310010fcec30004bb009544bb00e545b58bd0004ffc00001000400040040381137385913211521d50256fdaa05f69400000200c30375033d05f0000b001a0020401106c315c400c30c911b095a125b035a181b10dcecfcec310010f4ecfcec300122061514163332363534262732161716161514062322263534360200506e6e50506e6f4f40762b2e2eb98687b4b8056f6f504f6d6d4f4f7081312e2d724284b7b48786ba00000200d9000005db0504000b000f002e401805d007039c00d009010c9c0e0d02150400170c08150a061010d43cec32fc3cec3231002fecd43cecfc3cec300111211521112311213521110121152103ae022dfdd3a8fdd3022dfdd30502fafe0504fe7daafe7d0183aa0183fba6aa0001005e029c02b405f00018004a4024007d060400177d060604420402000edd0f00dd02f70bdd0f129119000e087e01150e031910dcc4d4c4ec1139310010f4c4ecfcec10ee111239304b5358071005ed17320705ed592201211521353637003534262322060735363633321615140106010c01a8fdaa223f01586855347a484d853991aefeb538030e726e1f3801315e425123237b1c1c846c8bfee43000010062028d02cd05f00028004840270015130add091fdd2013dd150ddd09f806f71cdd20f823912916130014197e26107e03141f092910dcc4c4d4ecd4ec11393939310010f4e4ecfce4ecd4ec10ee10ee111239300116161514062322262735161633323635342623233533323635342623220607353636333216151406020c5c65beb1397d463477436d786f6c565e5e61645f28665149803790a95a0460126d527c861514791b1a4f464a4c6c3f3c3a3d1217731112766345600001017304ee0352066600030031400902b400b3040344010410d4ec310010f4ec30004bb009544bb00e545b58bd0004ffc00001000400040040381137385901330123028bc7feba990666fe8800000100aefe5604e504600020004d402513191f03160603090c0301120f06871c168c0a01bc00bd2119091209080b4e1f020800462110fcec32f4ecc41239310010e4e432f43cecdcc41117391112173930b61f226022cf2203015d131133111416333236351133111416333236371506062322262706062322262711aeb88a879495b8232509201c29492345520f329162668f2afe56060afd489194a8a8028dfca23c390b0c9417164e504f4f4e4efdd7000001009eff3b043905d5000d00254012080204c1008106020e00075d05035d010b0e10d4d4fcdcec39310010c432f4ec1139300121112311231123112626353424027901c08dbe8ed7eb010405d5f966061ff9e1034e11ddb8bee800000100db024801ae034600030012b7028300040119000410d4ec310010d4ec3013331523dbd3d30346fe00010123fe7502c100000013001f400e09060a0df306001300102703091410dcd4ecd4cc31002fd4fcc412393021161615140623222627351616333236353426270254373678762e572b224a2f3b3c2b2d3e6930595b0c0c83110f302e1e573d00010089029c02c505df000a002c40180700dd0903dd0402dd09f705910b087c065d037c017c000b10dcf4e4fce4310010f4ececd4ec10ee323013331107353733113315219cccdfe689cdfdd7030a0263297427fd2b6e000003006001d5036405f00003000f001b002e401902e300e116dd0ae010dd04911c00130d01196b076c136b0d1c10dcecfcec39111239310010f4ecf4ecfcec30132115210132161514062322263534361722061514163332363534268b02b0fd500158b3ceceb3b3d0d0b3697e7f68697d7c02507b041bddbfbfdbdcbebfdd73a18885a0a08589a0000200c1008d044804230006000d008640490ce80d0c090a090be80a0a090de80708070ce80b0c08080705e8060502030204e803030206e800010005e80405010100420c050a03e70700a60e0c08010500086f0a07016f0300700e10fc3cfcd43cec1239111239310010f43cec323939304b5358071008ed071004ed071004ed071008ed071008ed071004ed071004ed071008ed59221301150135010125011501350101c101d5fe2b012dfed301b201d5fe2b012dfed30423fe5e52fe5ebf010c010cbffe5e52fe5ebf010c010cffff0089ffe3077f05f0102600790000102700de048bfd64100700dd03350000ffff0089ffe3073f05f010260079000010270072048bfd64100700dd03350000ffff0062ffe3077f05f0102600730000102700de048bfd64100700dd033500000002008ffe6e03ac0460002000240086402f201a05020406190010860f880c002183230c9513bd23bc2506221916090501001a2209001c01221c21260f091c162510dcecd4fcecd4ec1112391112391112391239310010e4f4ec10fecd10f4ee123939173930014bb010544bb012545b4bb013545b58bd0025ffc000010025002500403811373859400b7404740574067407761c055d0133151406070706061514163332363715060623222635343637373636373636351323353301f4be375a5a3a33836d4eb4605ec067b8e04959583026080706c4caca02cf9c65825758355e31596e4643bc3938c29f4c8956562f3519153c36010efeffff001000000568076b122600220000100700fc04bc0175ffff001000000568076b122600220000100700fa04bc0175ffff001000000568076d122600220000110700fd04bc01750010b4050d110a072b40050f0d0011025d31ffff001000000568075e122600220000110700fb04bc01750014b40a142305072b400940144f2320142f23045d31ffff001000000568074e122600220000110700f904bc01750014b40a120d05072b400930123f0d00120f0d045d310003001000000568076d000b000e002100cb40540c110d0c1b1c1b0e111c1b1e111c1b1d111c1c1b0d11210f210c110e0c0f0f2120110f211f11210f21420c1b0f0d0903c115091e950d098e201c1e1d1c18201f210d12060e180c061b0056181c0f0656121c212210d4c4d4ec3210d4ee32113911391112391139391112393931002f3ce6d6ee10d4ee1112393939304b5358071005ed0705ed071008ed071005ed071005ed0705ed0705ed071008ed5922b2202301015d40201a0c730c9b0c03070f081b5023660d690e750d7b0e791c791d7620762180230c5d005d013426232206151416333236030121012626353436333216151406070123032103230354593f4057583f3f5998fef00221fe583d3e9f7372a13f3c0214d288fd5f88d5065a3f5957413f5858fef3fd19034e29734973a0a172467629fa8b017ffe8100000200080000074805d5000f00130087403911110e0f0e10110f0f0e0d110f0e0c110e0f0e420595030b951101951095008111079503ad0d0911100f0d0c050e0a00040806021c120a0e1410d4d43cec32d4c4c41112173931002f3cececc4f4ecec10ee10ee304b5358071005ed0705ed071005ed071005ed5922b2801501015d4013671177107711860c851096119015a015bf15095d01152111211521112115211121032301170121110735fd1b02c7fd3902f8fc3dfdf0a0cd02718bfeb601cb05d5aafe46aafde3aa017ffe8105d59efcf00310ffff0073fe75052705f012260024000010070078012d0000ffff00c90000048b076b122600260000100700fc049e0175ffff00c90000048b076b122600260000100700fa049e0175ffff00c90000048b076d122600260000110700fd049e017500074003400c015d3100ffff00c90000048b074e122600260000110700f9049e017500094005400c4010025d3100ffff003b000001ba076b1226002a0000100700fc032f0175ffff00a20000021f076b1226002a0000100700fa032f0175fffffffe00000260076d1226002a0000110700fd032f01750008b401060a00072b31ffff000600000258074e1226002a0000110700f9032f01750008b4000a0701072b310002000a000005ba05d5000c0019006740201009a90b0d95008112950e0b0707011913040f0d161904320a110d1c0800791a10f43cec32c4f4ec10c4173931002fc632eef6ee10ee32304028201b7f1bb01b039f099f0a9f0b9f0c9f0e9f0f9f109f11bf09bf0abf0bbf0cbf0ebf0fbf10bf11105d015d1321200011100021211123353313112115211133200011100021d301a001b10196fe69fe50fe60c9c9cb0150feb0f30135011ffee1fecb05d5fe97fe80fe7efe9602bc9001e3fe1d90fdea0118012e012c0117ffff00c900000533075e1226002f0000110700fb04fe01750014b400132204072b400930133f2210131f22045d31ffff0073ffe305d9076b122600300000100700fc05270175ffff0073ffe305d9076b122600300000100700fa05270175ffff0073ffe305d9076d122600300000110700fd052701750010b40f1a1e15072b40051f1a101e025d31ffff0073ffe305d9075e122600300000110700fb052701750018b403213009072b400d30213f3020212f3010211f30065d31ffff0073ffe305d9074e122600300000110700f9052701750014b4031f1a09072b4009401f4f1a101f1f1a045d3100010119003f059c04c5000b0085404d0a9c0b0a070807099c080807049c0304070706059c060706049c0504010201039c0202010b9c0001000a9c090a010100420a080706040201000805030b090c0b0a09070504030108020008060c10d43ccc321739310010d43ccc321739304b5358071008ed071005ed071005ed071008ed071005ed071008ed071005ed071008ed59220902070101270101370101059cfe3701c977fe35fe357601c8fe387601cb01cb044cfe35fe377901cbfe357901c901cb79fe3501cb00030066ffba05e5061700090013002b009e403c1d1f1a0d2b2c130a0100040d292620140d042a261e1a0495260d951a91268c2c2b2c2a141710201e23130a0100041d2910071f07192333101917102c10fcecfcecc0111239391739123939111239391139310010e4f4ec10ee10c010c011123939123912173912391112393930402a57005a15571955216a1565217b15761c7521094613590056136a006413641c6a287c007313761c7a280b5d015d010116163332001134262726262322001114161707260235100021321617371707161215100021222627072704b6fd333ea15fdc010127793da15fdcfefd2727864e4f0179013b82dd57a266aa4e50fe88fec680dd5ba2670458fcb240430148011a70b8b84043feb8fee570bc449e660108a0016201a54d4bbf59c667fef69efe9ffe5b4b4bbf58ffff00b2ffe30529076b122600360000100700fc04ee0175ffff00b2ffe30529076b122600360000100700fa04ee0175ffff00b2ffe30529076d122600360000110700fd04ee01750014b40a141800072b40092f1420181f141018045d31ffff00b2ffe30529074e122600360000110700f904ee0175001cb401191409072b401150195f1440194f1420192f1410191f14085d31fffffffc000004e7076b1226003a0000100700fa04730175000200c90000048d05d5000c0015003d401b0e95090d9502f600810b150f090304011219063f0d0a011c00041610fcec3232fcec11173931002ff4fcecd4ec3040090f171f173f175f1704015d13331133320415140423231123131133323635342623c9cafefb0101fefffbfecacafe8d9a998e05d5fef8e1dcdce2feae0427fdd192868691000100baffe304ac0614002f009a40302d27210c04060d2000042a1686171ab9132ab90397138c2e0c090d1d2021270908242708061d082410162d081000463010fcc4fccc10c6eed4ee10ee1139391239123931002fe4feee10fed5ee12173917393040400f050f060f070f270f288a0c8a0d070a060a070a0b0a0c0a0d0a1f0d200a210c220426190d191f19203a203a214d1f4d20492149226a1f6a20a506a507a620185d015d133436333216170606151416171716161514062322262735161633323635342627272626353436372626232206151123baefdad0db0397a83a4139a660e1d3408849508c4174783b655c6057a7970883718288bb0471c8dbe8e00873602f512a256a8e64acb71918a41e1d5f5b3f543e373b875b7fac1d67708b83fb9300ffff007bffe3042d0666122600420000110600415200000b40073f262f261f26035d3100ffff007bffe3042d0666122600420000110600745200000b40073f262f261f26035d3100ffff007bffe3042d0666122600420000110600c952000008b40b282c14072b31ffff007bffe3042d0637122600420000110600cc52000014b4142e3c0b072b4009202e2f3c102e1f3c045d31ffff007bffe3042d06101226004200001106006852000020b4142d280b072b40157f286f28502d5f28402d4f28302d3f28002d0f280a5d31ffff007bffe3042d0706122600420000110600cb52000025400e262c142c260b0732381438320b072b10c42b10c4310040093f353f2f0f350f2f045d30000003007bffe3076f047b00060033003e01034043272d253d0e0d0034a925168615881200a90e3a12b91c192e862dba2a03b90ebb07310ab81f198c253f343726060f0025371c07260f1500080d3d26080f2d370822453f10fcecccd4fc3cd4ecc4111239391139111239111239310010c4e432f43cc4e4fc3cf4ec10c4ee3210ee10f4ee10ee11391139111239304081302b302c302d302e302f3030402b402c402d402e402f4030502b502c502d502e502f5030852b853080409040a040b040c040d040e040e040f0401d3f003f063f0d3f0e3f0f05302c302d302e302f402c402d402e402f502c502d502e502f6f006f066f0d6f0e6f0f602c602d602e602f702c702d702e702f802c802d802e802f1d5d71015d01262623220607033636333200151521161633323637150606232226270606232226353436332135342623220607353636333216032206151416333236353506b601a58999b90e444ad484e20108fcb20cccb768c86464d06aa7f84d49d88fbdd2fdfb0102a79760b65465be5a8ed5efdfac816f99b9029497b4ae9e01305a5efeddfa5abfc83535ae2a2c79777878bba8bdc0127f8b2e2eaa272760fe18667b6273d9b429ffff0071fe7503e7047b12260044000010070078008f0000ffff0071ffe3047f066612260046000010070041008b0000ffff0071ffe3047f066612260046000010070074008b0000ffff0071ffe3047f0666122600460000110700c9008b00000008b4151e221b072b31ffff0071ffe3047f061012260046000011070068008b0000000740034020015d3100ffffffc7000001a6066610270041ff1d0000120600c00000ffff00900000026f066610270074ff1d0000120600c00000ffffffde0000025c0666122600c00000110700c9ff1d00000008b401070b00072b31fffffff4000002460610122600c0000011070068ff1d00000008b4000b0801072b3100020071ffe304750614000e00280127405e257b26251e231e247b23231e0f7b231e287b27281e231e262728272524252828272223221f201f2120201f42282726252221201f08231e030f2303b91b09b9158c1b23b1292627120c212018282523221f051e0f060c121251061218452910fcecf4ec113939173912393911123939310010ecc4f4ec10ee12391239121739304b535807100ec9071008c9071008c907100ec9071008ed070eed071005ed071008ed5922b23f2a01015d407616252b1f28222f232f2429252d262d272a283625462558205821602060216622752075217522132523252426262627272836243625462445255a205a21622062217f007f017f027a037b097f0a7f0b7f0c7f0d7f0e7f0f7f107f117f127f137f147b157a1b7a1c7f1d7f1e762076217822a02af02a275d005d01262623220615141633323635342613161215140023220035340033321617270527252733172517050346325829a7b9ae9291ae36097e72fee4e6e7fee50114dd12342a9ffec1210119b5e47f014d21fed903931110d8c3bcdedebc7abc01268ffee0adfffec90137fffa01370505b46b635ccc916f616200ffff00ba0000046406371226004f0000100700cc00980000ffff0071ffe304750666122600500000100600417300ffff0071ffe304750666122600500000100600747300ffff0071ffe304750666122600500000110600c973000008b40f1a1e15072b31ffff0071ffe304750637122600500000110600cc73000014b415202e0f072b400920202f2e10201f2e045d31ffff0071ffe3047506101226005000001106006873000014b4031f1a09072b4009401f4f1a301f3f1a045d31000300d9009605db046f00030007000b0029401400ea0206ea0402089c040a0c090501720400080c10dcd43cfc3cc4310010d4c4fcc410ee10ee3001331523113315230121152102dff6f6f6f6fdfa0502fafe046ff6fe12f50241aa00030048ffa2049c04bc00090013002b00e4403c2b2c261f1d1a130a0100040d292620140d042a261e1a04b9260db91ab8268c2c2b2c2a141710201e23130a01000410071f1d0712235129101217452c10fcec32f4ec32c011121739123939111239391139310010e4f4ec10ee10c010c011123939123912173911393911123930407028013f2d5914561c551d56206a1566217f007b047f057f067f077f087f097f0a7f0b7f0c7b0d7a157b1a7f1b7f1c7f1d7f1e7f1f7f207b217f227f237f247f257b269b199525a819a02df02d2659005613551d5a2869006613651c6a287a007413761c7a28891e95189a24a218ad24115d015d01011616333236353426272626232206151416170726263510003332161737170716161510002322262707270389fe1929674193ac145c2a673e97a913147d36360111f15d9f438b5f923536feeef060a13f8b600321fdb02a28e8c84f759a2929ebd3486e2e974dc577011401383334a84fb34dc678feedfec73433a84effff00aeffe304580666122600560000100600417b00ffff00aeffe304580666122600560000100600747b00ffff00aeffe304580666122600560000110600c97b000008b40b171b01072b31ffff00aeffe304580610122600560000110600687b000018b4021b180a072b400d401b4f18301b3f18001b0f18065d31ffff003dfe56047f06661226005a0000100600745e00000200bafe5604a406140010001c003e401b14b905081ab9000e8c08b801bd03971d11120b471704000802461d10fcec3232f4ec310010ece4e4f4c4ec10c6ee304009601e801ea01ee01e04015d25112311331136363332121110022322260134262322061514163332360173b9b93ab17bccffffcc7bb10238a79292a7a79292a7a8fdae07befda26461febcfef8fef8febc6101ebcbe7e7cbcbe7e700ffff003dfe56047f06101226005a0000110600685e000016b418171219072b400b30173f1220172f121f12055d31000200c100000179047b00030004002c400b04b800bf0204010800460510fcec3931002fece43040110404340444041006400650066006700608015d1333112313c1b8b85c0460fba0047b00000200730000080c05d500100019003b401f059503110195008118079503ad091812100a1506021c1100040815190d101a10fcecd4c4c4d4ec32123939393931002fecec32f4ec3210ee30011521112115211121152120001110002117232000111000213307fafd1a02c7fd3902f8fbd7fe4ffe4101bf01b16781febffec0014001418105d5aafe46aafde3aa017c0170016d017caafee1fee0fedffedf00030071ffe307c3047b0006002700330084403107080010860f880c00a9082e0cb916132803b908bb22251fb819138c340600162231090f0008074b311209512b121c453410fcecf4fcf4ecc4111239391239310010e432f43cc4e4ec3210c4ee3210ee10f4ee1112393040253f355f3570359f35cf35d035f035073f003f063f073f083f09056f006f066f076f086f09055d71015d01262623220607051521161633323637150606232226270606232200111000333216173636333200252206151416333236353426070a02a48999b90e0348fcb20cccb76ac86264d06aa0f25147d18cf1feef0111f18cd3424ee88fe20108fab094acab9593acac029498b3ae9e355abec73434ae2a2c6e6d6e6d01390113011401386f6c6b70fedd87e7c9c9e7e8c8c7e900ffff0087ffe304a2076d122600340000110700fe048b0175000bb42b200e22221049633a3100ffff006fffe303c70666122600540000110700cd04270000000bb42b200e22221049633a3100fffffffc000004e7074e1226003a0000110700f9047301750008b400100b04072b31ffff005c0000051f076d1226003b0000100700fe04be0175ffff0058000003db06661226005b0000110600ca1b000010b4010f0b00072b40050f0f000b025d310001ff7ffe5602f80614001b00654023130a0f870dbd1d0518011408a906018700971606bc1c021b0700070905081517134c1c10fc4bb00a5458b90013004038594bb0165458b90013ffc038593cc4fc3cc4c4123939310010e432fcec10ee3212393910f4ec39393001b6401d501da01d035d0115232206151521152111140623233533323635112335333534363302f8b0634d012ffed1aebdaeb0634db0b0aebd0614995068638ffbebbbab995068042a8f4ebbab000100c104ee033f066600060037400c040502b400b307040275060710dcec39310010f4ec323930004bb009544bb00e545b58bd0007ffc0000100070007004038113738590133132327072301b694f58bb4b48b0666fe88f5f5000100c104ee033f066600060037400c0300b40401b307030575010710dcec39310010f43cec3930004bb009544bb00e545b58bd0007ffc0000100070007004038113738590103331737330301b6f58bb4b48bf504ee0178f5f5fe88000200ee04e103120706000b00170020401103c115f209c10ff11800560c780656121810d4ecf4ec310010f4ecf4ec30013426232206151416333236371406232226353436333216029858404157574140587a9f73739f9f73739f05f43f5857404157584073a0a073739f9f000100b6051d034a0637001b006340240012070e0b040112070f0b0412c3190704c3150bed1c0f010e000715561677075608761c10f4ecfcec1139393939310010fc3cfcd43cec11123911123911123911123930004bb009544bb00c545b58bd001cffc00001001c001c004038113738590127262623220607233636333216171716163332363733060623222601fc3916210d2624027d02665b2640253916210d2624027d02665b2640055a371413495287931c21371413495287931c000002fcc5047bff43066600060007003c400f0300b40401b307b80807030575010810dcec3939310010e4f43cec3930004bb009544bb00e545b58bd0007ffc0000100070007004038113738590103331737330307fdbaf58bb4b48bf54e04ee0178f5f5fe88730001006401e9039c027900030010b602a900e90401002fc6310010fcec3013211521640338fcc80279900001006401e9079c02790003000fb502a9000401002fcc310010d4ec3013211521640738f8c802799000000100ae03e901d305d500050018400b009e03810603040019010610dcfcd4cc310010f4ec300123351333030181d3a4815203e9ad013ffec100000100b203fe01d705d500050018400b039e00810603040119000610dcecd4cc310010f4ec300133150323130104d3a4815205d598fec1013f00000100aeff1201d300fe00050018400b039e00830603040119000610d4ecd4cc310010fcec302533150323130100d3a48152feacfec00140000200ae03e9036d05d50005000b0027401306009e0903810c090a0619070304070019010c10dcfcccd4cc10fed4ce310010f43cec32300123351333030523351333030181d3a48152019ad3a4815203e9ad013ffec1adad013ffec1000200ae03e9036d05d50005000b0027401309039e0600810c090a0719060103040119000c10dcecd4cc10dceed4ce310010f43cec32300133150323132533150323130100d3a48152019ad3a4815205d5acfec00140acacfec00140000200aeff12036d00fe0005000b0027401309039e0600830c030401190007090a0719060c10dcecd4cc10dceed4ce310010fc3cec3230253315032313253315032313029ad3a48152fe66d3a48152feacfec00140acacfec001400000010039ff3b03c705d5000b002740140804b90a02008106c20c0359050157095907000c10d43cecfc3cec310010e4f4d43cec323001331121152111231121352101a8b0016ffe91b0fe91016f05d5fe5c99fba3045d990000010039ff3b03c705d50013003e40201206b9001008b90a0400020e0a0c8102c2140f0059110d01570905590b07031410d43c3cec32fc3c3cec32310010e4f4c43210c43210ee3210ee3230252111231121352111213521113311211521112103c7fe91b0fe91016ffe91016fb0016ffe91016fdffe5c01a49a021f9901a4fe5c99fde10001013301d103850421000b0012b709c7030c065c000c10d4ec310010d4ec300134363332161514062322260133ad7e7cabac7d7dac02fa7cabab7c7dacac00000300ec0000071400fe00030007000b00234011080400830a06020419050019010919080c10d4fcd4ecd4ec31002f3c3cec3232302533152325331523253315230396d4d402a9d5d5faadd5d5fefefefefefe0000070071ffe30a4c05f0000b0017002300270033003f004b00ae4044240f252625260f272427424000920c2e921e8d289218460692340c8d3a26128c2418914c25494327312b430d3d090d0f0e030d15310d1b3d0e490d15372b0d1b0e210b4c10fce4ecd4c4ece410ee10eef6ee10ee111239111239310010e432f43c3ce432ec3210eef6ee10ee32304b5358071005ed071005ed5922014bb014544bb009545b4bb00b545b4bb00c545b4bb00d545b4bb00e545b58bd004c00400001004c004cffc038113738590122061514163332363534262732161514062322263534360132161514062322263534362133012313220615141633323635342601321615140623222635343617220615141633323635342608f457646457556363559ebabb9da0babbf9749ebcbb9f9fb9ba0425a0fc5aa01f5663625757636403b29ebabb9da0babb9f57636357556363029194848295958283957fdcbbbbdbdbbbbcdb02e0dbbbbddadbbcbadcf9f3058e9582849494848196fd9fdcbbbbdbdbbbbcdb7f9484829595828395000001009e008d0273042300060047402503e804050402e8010205050402e8030206000601e80006420204e700a6070203006f056e0710fcec3239310010f4ec39304b53580704ed071008ed071008ed071004ed5922011501011501350273fed3012dfe2b0423bffef4fef4bf01a25200000100c1008d0296042300060049402605e8060502030204e803030206e800010005e80405010100420503e700a60705016f0300700710fc3cec39310010f4ec39304b5358071008ed071004ed071004ed071008ed592213011501350101c101d5fe2b012dfed30423fe5e52fe5ebf010c010c000001fe89ffe302cd05f00003002b4013000f010201020f03000342028c00910401030410d4cc310010e4e4304b5358071005ed071005ed592201330123022da0fc5ca005f0f9f3000002003f029c02f405df0002000d00d4401600030b07dd050109f703910e010c0a005d0608040c0e10dcd43cc4ec321139310010f4fcd43cec32123930014bb00e544bb00f545b4bb010545b4bb011545b4bb00b545b4bb00a545b58bd000e00400001000e000effc03811373859004bb011544bb00e545b58bd000effc00001000e000e0040381137385940540b011d012f01390149014603590369038b03ab03bb030b01000f010f020f050f060f070f080f0b0f0c0f0d13001f011f021f051f061f071f081f0b1f0c1f0d2200350047004b0d53005b0d65008400a500b5001e5d015d010121033311331523152335213501ddfecb013516a6878790fe620566fe5d021cfde46dbaba790000010000ffe3048f05f00031011c403a2012d322102b07d30919a11aae16951d01a100ae04952f911d8c2909322b222129232612100a030d0911082c202613071108110d1c1900262a212f3cd4c432fcc4c4123939123939111239111739123939113939310010c432e4f4ecf4ec10eef6ee10ee32dd3cee3230014bb009544bb00c545b4bb00d545b4bb00f545b4bb017545b4bb018545b58bd0032ffc000010032003200403811373859407a0e000e010b020b315414690c6c0e6e0f6f106f116f126f1369146b1f6f206f216f226f236e246c256927692d9f079f089f099f0a9f0b9f0c9f0d9f0e9f0f9f109f119f129f13961f9f209f219f229f239f249f259f269f279f289f299f2a9f2b9f2c9d2d320008000910081009200820095515531e6a15671f0a5d005d0115262623220607210721060615141617210721161633323637150606232200032337333426353436352337331200333216048f5ba9669dca20024137fde60201010201be38fe8a20ca9d66a95b59b960edfecb28d3378b0101c2379c280136ec62b90562d5695ac8bb7b182e23202e187bbbca5a69d34848012201037b172f20232f177b0101012247000201270393064605d5000c0014003e4021010607100a04120e090306c90d02008115010905620309620b0d630f621363111510d4e4fce4d4ecd4ec1139310010f43c3cec1732d43c3cc4113930011313331123110323031123112315231123112335044aaea4aa71c337cb7271cb72c905d5ff000100fdbe01e4fed1012ffe1c02425efe1c01e45e00000100b0fdfc03500792000b00000123351013121333000302110173c3a0baa6a0fefc5a7ffdfcea039701e202300103fdf3fe86fdeefced000100b0fdfc017307890003000013331123b0c3c30789f67300000100b0fe1403500789000b000001151013121323020302113501737f93cba0d090a00789eafca5fe57fe14fe65014501ee02260332ea00000100b0fdfc03500792000b0000013510030201331213121115028d7f5afefca0a6baa0fdfcea031302120179020efefdfdd0fe1efc69ea0001028dfdfc035007890004000001112311300350c30789f673098d000100b0fe1403500789000b0000013315100302032312131211028dc3a090d0a0cb937f0789eafccdfddbfe12febb019b01ec01a9035b00000100b0fdfc0350076d000500000123112115210173c302a0fe23fdfc0971c3000100b0fdfc017307890003000013331123b0c3c30789f67300000100b0fe140350078900050000011121152111017301ddfd600789f74ec3097500000100b0fdfc0350076d00050000011121352111028dfe2302a0fdfc08aec3f68f000001028dfdfc0350077a0003000001331123028dc3c3077af682000100b0fe140350077a00050000013311213521028dc3fd6001dd077af69ac3000102a3fdea0558076d000d00000123113437363321152122070615035dba6f79ba0113fee7654439fdea0775df919eb0665799000100a8fdfc035d0786001800000116171611112311102726252735332037361111331110070602943a2a65ba6e4bfefb3d3d01034d6eba652802c1203d93fe43fde8020c01b75f410401bb456301b3020cfde8fe48983c000102a3fe1405580786000d00000111141716332115212227263511035d3944650119feedb87b6f0786f8949a5666b09e8fe1076400000102a3fdf4035d078c0003000001231133035dbabafdf40998000100a8fdea035d076d000d0000011134272623213521321716151102a3394465fee70113ba796ffdea077d995766b09e91dff88b00000102a3fdfc055807860018000001262726111133111017162133150704070611112311103736036c3c2865ba6e4d01033d3dfefb4b6eba652a02c1213c9801b80218fdf4fe4d6345bb0104415ffe49fdf4021801bd933d000100a8fe14035d0786000d0000013311140706232135213237363502a3ba6f7bb8feed01196544390786f89ce18f9eb066569a0001002f000005aa06140024004840132600070905080c21180d1e08110c2110144c2510fc3cc432c4fc3cc4103cfc3cc4c4c431004011090d11a912021a87001897061f12bc0b0f2f3ce63232fe3cee3210ee3232300115232206151521152111231121112311233533353436333315232207061515213534363305aab0634d012ffed1b9fe07b9b0b0aebdaeb063272601f9aebd0614995068638ffc2f03d1fc2f03d18f4ebbab99282868634ebbab0002002f0000044a061400150019005240111b46001708160f1404080803160a064c1a10fc3cc432c4fc3cc410fe3cec310040120803a90010870e18be16b10e970900bc05012f3ce632eefeee10ee10ee3230400bff1ba01b901b801b101b05015d0111231121112311233533353436333315232206151501331523044ab9fe07b9b0b0adb3b9b0634d01f9b9b90460fba003d1fc2f03d18f4eb7af9950686301b2e9000001002f0000044a061400150037400f17460108040a0c08081004120e4c1610fc3cc4c4fc3cc410feec3100400d0f0ba909048700971109bc0d022f3ce632feee10ee323001211123112122061515211521112311233533353436024a0200b9feb7634d012ffed1b9b0b0ae0614f9ec057b5068638ffc2f03d18f4ebbab0002002f000006fc06140029002d005a40182f46172b082a101b15081a2a09001f0608241e0922264c2e10fc3cc432c4fc3cc410c432fc3cc410fc3cec310040171b1f23a924110187002dbe2ab1100097160724bc191d212f3c3ce43232e432f4ec10ec3210ec3232300115232207061515213534373637363333152322061515211123112111231121112311233533353436330533152302f8b063272601f9571c274e83aeb0634d02b2b9fe07b9fe07b9b0b0aebd03f9b9b9061499282868634ebb551c132799506863fba003d1fc2f03d1fc2f03d18f4ebbab02e9000001002f000006fc06140026004e401628460d0810161814081009001c0608211b091f234c2710fc3cc432c4fc3cc410c4fc3cc410fcec31004012181c20a9211102870c2697150721bc0f1a1e2f3c3ce43232f43cec3210ec32323001152322070615152135343633211123112122061515211521112311211123112335333534363302f8b063272601f9aebd0200b9feb7634d012ffed1b9fe07b9b0b0aebd061499282868634ebbabf9ec057b5068638ffc2f03d1fc2f03d18f4ebbab0002fcd7050eff2905d90003000700a5400d0400ce0602080164000564040810d4fcdcec310010d43cec3230004bb00e544bb011545b58bd00080040000100080008ffc03811373859014bb00e544bb00d545b4bb017545b58bd0008ffc000010008000800403811373859014bb011544bb019545b58bd00080040000100080008ffc03811373859004bb0185458bd0008ffc00001000800080040381137385940116001600260056006700170027005700608015d0133152325331523fe5ecbcbfe79cbcb05d9cbcbcb0001fd7304eefef005f60003007f40110203000301000003420002fa040103030410c410c0310010f4cc304b5358071005c9071005c95922004bb00c5458bd0004ffc000010004000400403811373859004bb00e5458bd00040040000100040004ffc03811373859402006021502250125023602460256026a016702090f000f011f001f012f002f01065d015d01330323fe37b9e49905f6fef80001fcb6050eff4a05e9001d0075402116100f03130c0701000308170cc30413c31b08fa1e10010f00071656180756091e10d4ecd4ec1139393939310010f43cecd4ec321217391112173930004bb00c5458bd001effc00001001e001e00403811373859004bb00e5458bd001e00400001001e001effc03811373859b4100b1f1a025d012726262322061515233436333216171716163332363535330606232226fdfc39191f0c24287d6756243d303917220f20287d026754223b0539210e0b322d066576101b1e0d0c3329066477100001fd0c04eefe8b05f60003008940110102030200030302420001fa040103030410c410c0310010f4cc304b5358071005c9071005c95922004bb00c5458bd0004ffc000010004000400403811373859004bb00e5458bd00040040000100040004ffc03811373859402a06000601160012012400240135014301550055019f009f01af00af010e0f000f031f001f032f002f03065d015d01132303fdc7c499e605f6fef801080001fccf04eeff3105f800060077400a04000502fa070402060710d4c439310010f43cc43930004bb00c5458bd0007ffc000010007000700403811373859004bb00e5458bd00070040000100070007ffc03811373859014bb00e5458bd0007ffc00001000700070040381137385940130f000f010c041f001f011d042f002f012d0409005d01331323270723fda2bcd38ba6a68b05f8fef6b2b20001fccf04eeff3105f800060086400a03040100fa070305010710d4c439310010f4c4323930004bb00c544bb009545b4bb00a545b4bb00b545b58bd0007ffc000010007000700403811373859004bb00e5458bd00070040000100070007ffc03811373859014bb00e5458bd0007ffc000010007000700403811373859401300000303000610001203100620002203200609005d01033317373303fda2d38ba6a68bd304ee010ab2b2fef600000000000007005a00030001040900000130000000030001040900010016013000030001040900020008014600030001040900030016013000030001040900040016013000030001040900050018014e0003000104090006001401660043006f0070007900720069006700680074002000280063002900200032003000300033002000620079002000420069007400730074007200650061006d002c00200049006e0063002e00200041006c006c0020005200690067006800740073002000520065007300650072007600650064002e000a0043006f00700079007200690067006800740020002800630029002000320030003000360020006200790020005400610076006d006a006f006e00670020004200610068002e00200041006c006c0020005200690067006800740073002000520065007300650072007600650064002e000a00440065006a0061005600750020006300680061006e006700650073002000610072006500200069006e0020007000750062006c0069006300200064006f006d00610069006e000a00440065006a006100560075002000530061006e00730042006f006f006b00560065007200730069006f006e00200032002e0033003700440065006a00610056007500530061006e00730003000000000000ffd8005a00000000000000000000000000000000000000000000000200080002ffff000300010000000c00000000000000020006000100bf000100c100c9000100cc00cc000100ce00dc000100df00f3000100f400f8000200010000000a002e003c000244464c54000e6c61746e0018000400000000ffff0000000400000000ffff0001000000016b65726e0008000000010000000100040002000000010008000211fe00040000129413ee002d00330000000000000000ffd3ffb7000000000000004b00720039004b0000ff440000ff88ffadff9aff0d000000000000000000000000000000000000000000260000000000000000ffc900000000ffdc0000000000000000000000000000002600000000000000000000ffd3ffdcffdc00390000ffdc00000000ffdc0000ffdcffdc0000ff610000ff7dff900000ff6100000000ffdcffdcffdcffb70000000000000000ffdc00000000ffdc0000ff88ffad0000ff75ffb700000000ffdc0000ffdc0000ffdc0000fef8ff03002f000000000000000000000000ffdc00000000ffdc0000ffdc0000ffdc00000000ffc1ffb70000ff900000000000000000000000000000000000000000000000000000000000000000000000000000ffc1ffdc0000ffdc00000000000000000000ff90ff90ffad0000000000000000000000000000000000000000000000000000000000000000000000000000ffdc0000000000000000000000000000000000000000000000000000000000000000000000000000ffdcffdc00000000000000000000000000000000002600000000000000000000ffdc00000000000000000000000000000000000000000000ffdc00000000ff900000000000000000000000000000000000000000000000000000000000000000000000000000ffdcffdc0000000000000000000000000000ffd3ffc9ff4400000000feb7ff61ff4400000000000000000000000000000000ffdcffdc000000000000000000000000ff4400000000ff9000000000ff6b00000000ffb7ff6b00000000ff90000000000000ff440000000000000000ff44ff900000ffb7ff90ffd30000fe8800000000000000000000000000000000000000000000000000000000ffb70000000000000000ff9a0000000000000000000000000000000000000000000000000000000000000000000000000000ffdcffdc0000000000000000000000000000ffd3ffd3ffc900000000ffdc000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000ffb7ffc1ffb70000ffb700000000ffdc0000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000ffdcffdc0000000000000000000000000000ffb7ffc1ff900000ff2900000000ffdc0000ff900000000000000000ff9000000000ff61ffc90000ffb70000ffb70000ffdc00000000ff9a00000000000000000000ff9a000000000000ff9a000000000000ff6bff7d00000000ff90ffdcff9a0000ff9aff9affc1ffc100000000ffdc00000000002f000000000000000000000000ffb700000000fee6ff9aff1fff440000fef00000000000000000ffdc00000000000000000000ffdc000000000000ffdc000000000000ff4400000000000000000000ffdc0000ffdcffdcfe61fde6000000000039ffadffdcffdc00000000000000000000000000000000000000000000ffdc0000ff7dff900000000000000000000000000000000000000000000000000000000000000000000000000000ffdc00000000000000000000000000000000ffd3ffdcff440000ffd3fec10000ff7d00000000000000000000000000000000000000000000000000000000ffd30000ffa400000000ffb700000000ffd30000ffdcffb7ffdcffdc0000ffdc0000000000000000ffdc000000000000ffa4ffb70000ffb7ffdc00260026feb7000000390000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000ffd3ffdcff7d0000ffadffb7ffc1ffad0000ff9a0000000000000000000000000000ff6b0000ff90ffad0000ff7d0000ffd300000000ffa400000000000000000000ffa4000000000000ffa4000000000000ff90ff90ffdc0000ff9affd3ffa40000ffa4ffa4ff6bff7dffdc0000000000000000002600000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000ff44ff0dff1fff610000ff880000000000000000000000000000ffdc000000000000000000000000feadfea40000fea400000000ffc100000000fea4fed3fead0000fec90000fead0000fec1ff44ff900000ff88ff11fee00000fef4fee70000ffd3fef800000000000000000000000000000000000000000000000000000000000000000000000000000000ffdc0000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000ff88fef8ff59ff7d000000000000000000000000ffdc000000000000000000000000000000000000ff6100000000ff6100000000ffd300000000ff61000000000000ff75000000000000ffc9ff4eff9000000000ff61ff610000ff61ff7500000000fee60000ffadff15ff88ff900000000000000000000000000000000000000000000000000000000000000000ff7d00000000ff8800000000ffd300000000ff88ffa400000000ffb7000000000000ffdcff90ffdc00000000ff7dff880000ff88ffb7ffdc0000fef80000ff9a0000000000000000ff6b0000000000000000ff7d00000000ffdc000000000000000000000000000000000000ffa400000000000000000000000000000000000000000000000000000000ff9000000000ff6b0000ffa4000000000000ff61ffadffd30000ff0dfe61fef0ff610000ff900000000000000000ff90000000000000000000000000000000000000fee600000000fef000000000ffb700000000fef0000000000000ff150000000000000000ff1fff6b0000ff90fee6fef00000fef0ff15ff90ffdcfef80000ffdc0000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000ffdcffdcffdc0000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000ffdc00000000000000000000000000000000000000000000000000000000ff90ff6bffb700000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000ffdc00000000ffdc0000ffdcffb7ffdc000000000000000000000000000000410000ff15000000000000000000000000000000000000000000000000000000000000000000000000000000000000ffdc00000000ffb700000000000000000000ffb7000000000000ffc1000000000000ffb70000000000000000ffdcffb70000ffb7ffc1000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000ff6bff90ffa400000026ffdc0000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000ffc10000000000000000000000000000000000000000ff6bffb7ff7d0000ff7dff44ffdc000000000000000000000000000000000000000000000000000000000000000000000000ffd3ffdcffd30000ffdc00000000ffdcffd3ffdc00000000000000000000ffc90000ffb70000000000000000ffd30000ffd3000000000056fec90000ffc9ff61ff9000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000ffdcffdc00000000000000000000000000000000ffdcfef000000000ff44ff9000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000ffdcffdc000000000000000000000000000000000000ff290000000000000000000000000000000000000000000000000000000000000000000000000000000000000000ffdc0000ffc100000000000000000000ffc10000000000000000000000000000000000000000000000000000ffc10000ffc100000000000000000000ffdcfedcff6b00000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000ffdcffdc000000000000000000000000000000000000fed300000000000000000000ffdcffdcffdc0000ffdcffdc000000000000ff900000ff90ffdc0000ff6b000000000000000000000000000000000000000000000000000000000000ffdcffdc0000ffdc000000000097ffdc000000000000000000000000000000000000000000000000ffb7ffb7ffdcffdc00000000ffdcffdc00000000ff440000ff4eff90ff90ff1f000000000000000000000000000000000000000000000000000000000000ffdcffdc0000ffdc000000000000ffdc000000000000000000000000000000000000ffd3ffdcffdc00390000ffdc00000000ffdc0000ffdcffdc0000ff610000ff7dff900000ff6100000000ffdcffdcffdcffb70000000000000000ffdc00000000ffdc0000ff88ffad0000ff75ffb700000000ffdc0000ffdc0000ffdc0000fef8ff03002f0000ffd3ffdcffdc00390000ffdc00000000ffdc0000ffdcffdc0000ff610000ff7dff900000ff6100000000ffdcffdcffdcffb70000000000000000ffdc00000000ffdc0000ff88ffad0000ff75ffb700000000ffdc0000ffdc0000ffdc0000fef8ff03002f0000ffd3ffdcffdc00390000ffdc00000000ffdc0000ffdcffdc0000ff610000ff7dff900000ff6100000000ffdcffdcffdcffb70000000000000000ffdc00000000ffdc0000ff88ffad0000ff75ffb700000000ffdc0000ffdc0000ffdc0000fef8ff03002f000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000ffadffa4ff900000000000000000000000000000000000000000000000000000000000000000000000000000ffdc0000000000000000000000000000000000000000000000000000000000000000000000000000ffdcffdc000000000000000000000000000000000026000000000000ff6bffb700000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000ffdc0000ff44000000260000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000ff90ff90ffad000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000ffa4ff90ffb70000000000000000fef8ffc1ffb7ffc1ffc1ffb7ffc1ffb7ffb700000000000000000000ff880000ffdc0000000000000000ffb7000000000000ff90ff6bff90000000000000ffb7ffb70000ffb700000000fe7dffb700000000ffb7ff6b000000000000000000000000000000000026ffb7ff90ffb7ffb7ffb7002fff90ff900000fee60000fe88ff03ffb7fe8800000000000000000000ffdc000000000000ffb7ffb7ffb7000000000000ff15ff3c0000ff90000000000026ff9000000000ffb7ffb7000000000000000000010049000e0022002300240025002700280029002b002c002d0030003100320033003400350036003700380039003a003b00460047004c004f00500053005700580059005a006b007b00800081008200830084008600870090009200930094009500960099009a009b009c009d009e009f00a800a900aa00ab00b000b100b200b300b400b500b600bd00bf00c300c500c600d300d500020039002200220001002300230002002400240003002500250004002700270005002800280006002900290007002b002b0008002c002c0009002d002d000a00300030000b00310031000c00320032000d00330033000e00340034000f003500350010003600360011003700370012003800380013003900390014003a003a0015003b003b0016004600460017004700470018004c004c0019004f004f001a00500050001b00530053001c00570057001d00580058001e00590059001f005a005a0020006b006b0021007b007b002200800080002300810082002400830083002500840084002400860086002600870087002700900090000400920096000b0099009c0011009d009d0015009e009e0028009f009f002900a800ab001700b000b0002a00b100b1001a00b200b6001b00bd00bd002000bf00bf002000c300c3000f00c500c5001500c600c6001600d300d3002b00d500d5002c0001000e00c800010002000000000000000000000000000000000000000000000003000000000000000000000000000400050006000700000008000900080000000a0008000800000000000b0008000c0008000d000e000f00100011001200130014000000000000000000000000001500000016001700180019001a001a001b00000000001c001a001d001e00000017001f002000210022002300240025002600000000000000000000000000000000000000000000000000000000000000000027000000000000000000000000000000000000000000000000000000000000002800000000000000000004000400040004000400000029002a0000000000000000000000000000000000000000000b000b000b000b000b00000000000f000f000f000f001300080008002b0015002b002b002b002b00000016002c0018002c002c0000000000000000002d001d002e001e002e002e002e00000000002f0022002f002f002600000026000000000000000d00200013001400000000000000000000000000000000000000000000000000300031003200010000000a009e00ac001444464c54007a61726162009061726d6e009062726169009063616e7300906368657200906379726c009067656f7200906772656b009068616e6900906865627200906b616e6100906c616f2000906c61746e00846d61746800906e6b6f2000906f67616d009072756e72009074666e670090746861690090000400000000ffff0000000400000000ffff000100000000000000016c696761000800000001000000010004000400000001000800010036000100080005000c0014001c0022002800f800030047004d00f700030047004a00f60002004d00f50002004a00f40002004700010001004700010000000a00e000e80050003c0c0007dd00000000028200000460000005d50000000000000460000000000000000000000000000004600000000000000168000004600000005500000000000000000000000000000000000000000000000000000000000000000000010e0000027600000000000000000000000000000000000000000000000000000000000000000000005a0000010e0000005a0000005a0000010e00000000000000000000010e0000005a0000005a0000010e0000005a0000005a0000005a000001720000005a0000005a000002380000fb8f0000003c00000000000000000028001e003000070003003a0062008a00b200da011601340170018e01ac000100070009000a003c003e005c005d005e00010003001e0040006f0004000000000000000300e3000000280975000000e200280028098d000100e100280000099600000004000000000000000300e6000000280975000000e500280028098d000100e400280000099600000004000000000000000300e9000000280975000000e800280028098d000100e700280000097100000004000000000000000300ec000000280966000000eb00280028097e000100ea00280000097100000004000000000000000500ef000000280972000000f0002800280998000100ee00280028098a000000f0002800280998000100ed002800000983000000040000000000000002005d0000002808000000005d00280000080000010004000000000000000500f3000000280972000000f0002800280998000100f200280028098a000000f0002800280998000100f1002800000983000000040000000000000002001e0000002805020000001e002800000502000100040000000000000002004000000028042800000040002800000428000100040000000000000002006f0000002802560000006f00280000025600010000>\nendstream", "<< /Length 78481 /Length1 39240 /Filter /ASCIIHexDecode >>\nstream\n00010000001101000004001047444546044804e500008a480000003447504f5343723df300008a7c00000dd647535542998eaa5100009854000000f44f532f326b5c12940000019800000056636d6170ce92712d00000598000000bc637674203eb9310800000ea8000002546670676d5b026bf000000654000000ac676173700007000700008a3c0000000c676c7966b5027b50000012d800007542686561642ee38eec0000011c00000036686865610f4b08f20000015400000024686d7478bd465dfe000001f0000003a66c6f6361d1c3b703000010fc000001da6d617870070002f800000178000000206e616d652c0c41720000881c000001fe706f7374ffdb005a00008a1c00000020707265707c61a2e700000700000007a70001000000025eb860eda46c5f0f3cf5001f080000000000e0fad13900000000e6d8146efc85fe1d0b56077300010008000200000000000000010000076dfe1d00000b85fc85fe680b560001000000000000000000000000000000e70001000000ec004e0007004500040002001000400008000005ed0221000300020001049502bc00050000053305990000011e05330599000003d7006602120000020b08030306040202048000002f0000000a0000000000000000506645640020002021220614fe14019a076d01e30000000100000000000004cd006602c9000003a6011f042b00c306b4008b059100a00804004206fa007b027300c303a800b003a800a4042f002906b400d9030a006d0352006f030a00d102ec000005910062059100e7059100a2059100890591005c0591009e0591007f059100890591007d0591006a033300e50333008106b400d906b400d906b400d904a4008d080000870631000a061900bc05df006606a400bc057700bc057700bc0691006606b200bc02fa00bc02faff8d063300bc051900bc07f600bc06b200bc06cd006605dd00bc06cd0066062900bc05c300930575000a067f00bc0631000a08d3003d062b002705cbffec05cd005c03a800b002ec000003a8008b06b400cf040000000400005e0566005805ba00ac04be005805ba005c056d0058037b002705ba005c05b200ac02be00ac02beffbc055200ac02be00ac085600aa05b200ac057f005805ba00ac05ba005c03f200ac04c3006a03d3001b05b200a00537001f076400480529001f0537001904a8005c05b2010002ec010405b2010006b400d902c9000003a6011f059100ae0591007d0517004a0591001902ec01040400000e040000c50800011b0483009e052b009e06b400d90352006f0800011b040000c5040000b206b400d90381006d0381005a0400016d05e300ae05170081030a00d1040001060381007b04830075052b00c108480064084800640848006804a4008d0631000a0631000a0631000a0631000a0631000a0631000a08ae000005df0066057700bc057700bc057700bc057700bc02fa001602fa00bc02fa000302fa004106b4002106b200bc06cd006606cd006606cd006606cd006606cd006606b4010006cd002d067f00bc067f00bc067f00bc067f00bc05cbffec05e700bc05c100ac0566005805660058056600580566005805660058056600580862005804be0058056d0058056d0058056d0058056d005802beffd502be00ac02beffe502be0023057f005805b200ac057f0058057f0058057f0058057f0058057f005806b400d9057f004e05b200a005b200a005b200a005b200a00537001905ba00ac0537001902be00ac0956006608c1005805c3009304c3006a05cbffec05cd005c04a8005c037bff8b0400008704000087040000e3040000a40000fc850400006e0800006e030a00d3030a0081030a0093054200d3054200bc054200930400003504000033051d0127080000a20b850042034c009e034c00c10156fe68038100380591ffd908000127067b002705ee002b05ee002708ec002708ee00270000fcc5fd6dfca4fcb2fc87fc8700000000000200000003000000140003000100000014000400a800000026002000040006007e00ff015301610178017e019202c602dc2014201a201e202220262030203a20ac2122ffff0000002000a0015201600178017d019202c602dc20132018201c202020262030203920ac2122ffffffe1ffc0ff6fff63ff4dff49ff36fe03fdf0e0bbe0b8e0b7e0b6e0b3e0aae0a2e033dfbe00010000000000000000000000000000000000000000000000000000000000000000000000000000b707060504030201002c2010b002254964b040515820c859212d2cb002254964b040515820c859212d2c20100720b00050b00d7920b8ffff5058041b0559b0051cb0032508b0042523e120b00050b00d7920b8ffff5058041b0559b0051cb0032508e12d2c4b505820b80128454459212d2cb002254560442d2c4b5358b00225b0022545445921212d2c45442d2cb00225b0022549b00525b005254960b0206368208a108a233a8a10653a2d41840280012600fe000301250011000301240121003a0005012400fa000301230016000301220121003a0005012200fe00030121003a0003012000fa0003011f00bb0003011e00640003011d00fe0003011c00190003011b001e0003011a00fe0003011900fe0003011800fe0003011700fe0003011600fe000301150114000e0005011500fe00030114000e0003011300fe0003011200fe0003010f010e007d0005010f00fe0003010e007d0003010d010c008c0005010d00fe0003010d00c00004010c010b00590005010c008c0003010c00800004010b010a00260005010b00590003010b00400004010a00260003010900fe0003010800fe00030107000c00030107008000040106b2972e054113010600fa0003010500fa0003010400fe0003010300190003010200fa0003010100fa0003010040ff7d03ff3e03fefe03fcfb2c05fcfe03fb2c03fafe03f9f84705f97d03f84703f7fa03f6fe03f5fe03f4fe03f3bb03f2fe03f1fe03f0fe03ef1e03eefe03edec0a05edfe03ec0a03ec4004ebea0a05eb3203ea0a03e9fa03e8911605e8fe03e7fa03e6fa03e5911605e5fe03e4fe03e3fe03e2fe03e1fe03e0fe03dffe03defa03dddc1805dd6403dc1803dba01e05db6403dad92505dafa03d92503d8d12505d8fa03d7d61405d71603d6d51005d61403d51003d4d30b05d42003d30b03d2d12505d2fa03d1911605d12503d0940c05d02303cfce1405cf2603cecd1205ce1403cd1203cc911605cc1d03cb1403cac9bb05cafe03c9c85d05c9bb03c98004c840ffc72505c85d03c84004c72503c6fe03c56403c4901005c4fe03c31c03c2fe03c1fe03c0bf3a05c0fa03bfad1b05bf3a03bebd1a05be3203bdbc1105bd1a03bcbb0f05bc1103bbba0c05bb0f03ba0c03b9911605b9fe03b8fe03b71503b61203b5fe03b4fe03b3fe03b21703b11903b01603afad1b05affa03aead1b05aefa03ad911605ad1b03ac911605ac7d03abfe03aa2603a9fe03a8fe03a7fe03a6fe03a50a03a4fe03a3a20e05a3fe03a20e03a24004a1a01e05a1fa03a0911605a01e039f9116059ffa039e940c059e1c039dfe039c9bbb059cfe039b9a5d059bbb039b80049a8f25059a5d039a400499fe0398972e0598fe03972e0396911605961e40ff0395940c05952003940c0393911605934b039291160592fe03919010059116039010038f25038efe038dfe038cfe038bfe038afe0389fe038887250588fe0387250386fe0385fe0384320383960382fe0381fe038019037f0a037efe037dfe037cfe037bfa037afa0379fe037776a60577fe0376a60375741b0575fa03741b0373fa03727d0371fe03706f2c056f2c036efa036dfa036cfa036bfe036afe0369fe0368630c0568320367fe0366320365640a0565fe03640a0364400463620a05630c03620a0361601505619603600111056015035f0a035efe035dfe035c0111055cfe035b5a1b055bfe035a0111055a1b0359fe0358fa0357fe035601110540ff56fe0355fe03541e035314035251190552fa0351011105511903504f190550fa034f4e11054f19034e11034d1e034c4b14054c15034b4a11054b14034a490e054a1103490e0348fa034746140547150346140345fa0344430e05440f03430e034241250542fa0341011105412503403f0f0540fe033f3e0e053f0f033e0e033d3c0d053d16033c0d033b64033afe0339140338fe0337130336351a0536250335341405351a0335c004340a0d0534140334800433320c05331403334004320c033130a60531fe033001110530a6032f0c032e13032d2c3a052dfa032c1525052c3a032b64032a640329fe0328150327171105271e03262003251e0324231105402b241e0323110322000d0522fa03210f032140042014031f0a031e1e031d1c19051d25031c0f13051c19031cb801004091041b0d031a194b051a7d0319011105194b0318fe031711031615250516fa031501110515250314640313110312fe031101110511fe031064030f0e10050f13030fc0040e10030e80040d0111050dfa030c32030b0a0d050b16030b80040a0d030a400409fe0308fe0307fe0306050a0506fe03050a0305400404fa030364030201110502fe0301000d05011103000d0301b80164858d012b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b002b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b1d0001660133016600bc00e90000013d00a200fa031f00020002006601660002000200ac015400ec00bc006201660181048501540166016d04a400020166007f04cd000000020133006200710000002504a401bc00ba00e500660181018d0548055a0166016d000000000002000200f605c301f0053902390058046d043d04b2048104b2016601750466048100b00466043902d1049c047b04cf047b005801330166014c0166014c000200ac009a014a0123009a029a01440119014402cd00c100000166013f019a013b05cb05cb00d500d5015000ac00ac0077020a01c701f2012f015801b2012300f600f6011f012f0135023501ee01e70133009800d10358050a009a008f0112009800bc00cd00e500e500f2007304000166008f05d5022b05d500c300e100d700e50000006a01020000001d032d05d505d505f000a8006a00ec00e1010205d506140721046602f800ec018302a602f80123010201020112011f031f005e03cd046004c7048900ec01bc00ba01020333031f03420333035c0112011f05d5019a009a00e106660179046004600460047b000000ec02c302b802cd00be00dd00d50000006a025c027b029a00dd01ae01ba01120000008501ae04600762041b009a069a045800ee009a029a00d102cd019a015005cb05cb008b008b063100f6040600f0034c016004a800c10000002505c101000121074a06120096014a078300a800000337007b0014000000c9010005c105c105c105c101000108061d00960427039e00ec0102027d0133009800d10358017900cd02390362009c009c009c009301b8009300b800730000140003260000000000000029004c00ae013801b702a102b902e60311035a038403a203b903cf03e70429045604c7052a056a05ba0614064a06b807110734075f078407a507c8082408d0096d09cc0a170a5b0a8d0ab90b130b4c0b700ba90c060c220ca80cff0d480d850deb0e600ef30f200f5c0fb3108c1125118811d111f3120c122e12501264129b1324137113ba1407145c14a6150c154f157815b41616163316a216e5172a177817c7180318af1908195019cf1aaf1b8b1c461ca21d031d191d7b1dbd1dbd1de81e531ea01f301fb91fdc206f20af214221d0220b2227223e22e623162355238c23e4244a247424c824f6250d2549257a25c526022612262226322690269c26a826b826cd26ea27e3285d286928752881288d289f28b028c128d428ee296f297b29872993299f29b429d32a0c2aca2ad62ae22af22b0f2b232b912c0f2c1b2c272c332c442c502c662d2b2d372d432d4f2d5b2d6d2d7f2d902da32dbd2e7f2e8b2e972ea32eb32ec42ed52f092fae2fbf2fcb2fde2fef2ffb304a3056307330d43162316e317a318b319731a23201322e325d32a5333833413358336f338e33ad33cc33ff34323464349234d63508353835e43607362b364e366a36f1375137af380a385038c13927394839733a093a343a693aa100000002011f0000028705d500050009001f400f038c068b008d08040307010206000a10d43cec32393931002fe4fcec3001211103210311211121011f016833fefe330168fe9805d5fdc3fe5e01a2fdccfe9c00000200c303aa036805d500030007001e400f05018e04008d08000402040406030810fcfcdcec310010f43cec323001112311231123110368edcbed05d5fdd5022bfdd5022b000002008b0000062905be001b001f004b4031190501921c1707130f0b921e150903008f110d1f1e1d1c1b1a181716131211100f0e0d0c0a09080504030201001a06142010d4cc173931002f3ce432d43c3cec3232d43c3cec3232300103211333032115210321152103231321032313213521132135211301210321038f60010861dd610115feb645011cfeb060dd60fef860df60fee9014846fee50152600150fef846010805befe7f0181fe7fd5feeed7fe81017ffe81017fd70112d50181fdaafeee00000300a0fed3050606140023002a00310073403f1c0a06251b18111714240b1d2b041806092c2302059606952c179618951b9312142c9300020b28011d2f00050e06282411090301072b1b1303002f0617203210d4c4fcd4173cfc173cd4fcc411123911123931002fc4ecd4c4fcf4ec10f5ee1139113911121739111239111239123939300123032626271116161711272626353436373733151616171526262711171616151406070311060615141613113636353426031ba2017dea6f73eb7921efc9f5e301a264c86564c86520fecdf4f7a247554ef0575750fed3012d052e2901063b3f040137062ab4a9b3c909e7e308221bfe2a2f05fee10628bbb7b8c50e034201050445353b43feb1feea014242444300050042ffe307c305f0000b0017001b00270033006340351b0b1a1a19190b18181b25009d0c2e9d2299289d1a069d0c991812981c1a9c3419312b1b090308150909080f31081f092b080f253410dcc4ecf4ec10eef6ee1139111239310010e432f43ce4ec10eef6ee10ee304b5358071005ed071005ed5922012206151416333236353426273216151406232226353436012301332132161514062322263534361722061514163332363534260633474e4d48484c4d47bad6d6babad7d7fd25dd03a5defb8dbad5d5babad5d5ba484e4e48484d4e02687b72737b7b73727ba8d8bdbddbdbbdbcd9fcd3060dd9bdbddadabdbdd9a87c72737d7d73727c000002007bffe306a405f000260030013640590c010d0b0f09080a0f0809082c2d2e2f042b300f010100280129270f000100253027080104040b2d091400041e911d2da10e219f1d9e1a9c0e980409272a0024011d0805040b30241d142a240d1d1704010509172a0d110c3110fcecc4d4d4ec10c6ee12391112393911123912391139123931002fc6e4f6e6ee10ee10ee113939111239111739304b535807100eed11173907100eed111739071005ed0705ed1117395922b2082701005d408406000f030f0409090f0a0e0b09270b3016001f031f0419091d0a1d0b1c3025002f0a2f0b25263f0a3f0b40074b0a4b0b4b2f4b305a015a0255075a0a5a0b55285c2e5c3058325f326400690267076007690a690b642680322c090b0a27190b1a272a0b390b351c301d301e351f40024a0b49274928570157025c0b5b27670267076c0b155d015d01013636372106020701212706062320003534363726263534363332161711262623220615141603060615141633323637031f019935370501370f6f630125fe586269e882fef9febb8fa22a28fed35bc56b5ea8504d5531974142aa7743743203dffe3e46ae6eb6fee46bfebe6d46440115db92e16a356a3aa3c41d1dfeea302e3b362257fed32f774773a22929000100c303aa01b005d500030015400a018e008d04000402030410fcec310010f4ec300111231101b0ed05d5fdd5022b000100b0fef203040612000d001f400f00a407a30e07010408000b1104100e10fcfcc432123939310010fcec3001212602353412372106021514120304fed799929398012980807ffef2f701bddbdb01c1f5edfe3bddddfe3a00000100a4fef202f80612000d001c400d00a406a30e0d070a110600030e10d4c432ec3939310010fcec301336123534022721161215140207a480808080012998939299fef2ee01c6dddd01c5edf5fe3fdbdbfe43f700000100290239040605f0001100464028100d0b0a0907040201000a0c080305a5110c0e9c12080c0a0309061103010302000f040b090d061210d43cc432dc3cc432173911121739310010f4c432f4c432111739300105050725112311052725253705113311250406feb6014a4cfeb3aafeb24c014efeb24c014eaa014d04c1adae8db8fea80158b88daead8db60158fea8b6000100d9000005db0504000b00224010000703a70901a60508040012020a060c10d43cc4fc3cc431002ff43cfc3cc43001112115211123112135211103d1020afdf6eefdf6020a0504fdf4ecfdf4020cec020c000001006dfedd0239018300050019400c03a900a8060304010200130610fcecd4cc310010fcec30132111032313d10168f7d5640183fecffe8b0175000001006f01bc02e302df00030012b702ab00aa0401000410d4c4310010f4ec30132111216f0274fd8c02dffedd00000100d100000239018300030011b700a802010200130410fcec31002fec3013211121d10168fe980183fe7d00010000ff4202ec05d500030013b702008d04020001032fc43939310010f4cc3001330123020edefdf1dd05d5f96d0000020062ffe3052f05f0000b00170023401309ac0f03ac159c0f981800160c17061612141810fcecfcec310010e4f4ec10ee3001102623220611101633323601100021200011100021200003ae697c7c6a6a7c7b6a0181fec0fedafed9fec0014001270126014002ec0118e5e5fee8fee5e8e80118fe8dfe6d0193017301740193fe6d00000100e70000050405d5000a0028401503ae0402ae058d0700ae090818061a03001805010b10d4c4ecc4fcec31002fec32f4ecd4ec301321110511252111211121f00154fea3015b016e0154fbec010a03c548010648fb35fef6000100a2000004df05f00018008b4029001d040504170116181d050504250518000e900f0bac129c0400af02181505000e081615011b0e031910dc4bb00d5458b90003ffc03859c4fcd4ec113939113931002fec32f4ecd4ec113939304b535807100eed111739071005ed592201402602172a162a170303000e1705181717171822002217221835003517351842004a05461746180f5d005d01211121110136363534262322060711363633200415140607024e0291fbc3022149468d755ad67a82fe7a010c01297eca011bfee5011b01e1427e4469804d4c01482b2decd37ad3b100010089ffe304ee05f00028004c402b0015ac1309960ab10dac0620961fb11cac13b0239c0698291613191400101916261016031f141f20091e2910fce4c4fcecd4ec123911123939310010e4f4e4fcf4ec10fef5ee10ee3930011616151404212226271116163332363534262323353332363534262322060711363633200415140603ba979dfeacfeba73e7716cd56799a3a7a39aa2918e8a7e5dbe5e72e06c012301218a032527c195dee72525012936376a636669f85b5d565e2a29011a2020bfc083a70002005c0000053305d50002000d0043402001210d030d002103030d2500030b07ae0501038d09010c0a001a0608040c140e10fcd43cc4ec32113931002fe4d43cec321239304b5358071004ed071005ed5922010121032111331123112111211102f2fe5a01a64001acd5d5fe94fd6a0498fd8f03aefc52fee9fef00110014a0001009effe3050205d5001d003d402204071d951aac071096119514ac07b20d02af008d0d981e0322000117160a1f00101e10dcc4fcecc410ee310010e4f4ec10e6fef5ee10fee4123930132111211536363320001514002122262711161633323635342623220607d903bdfd762c593001110130feb5feda7ff97b7adb618ca1a18c53bc6c05d5fee5e70c0dfeeff4f2feee3132012f4646897576882b2d000002007fffe3052305ee000b00240037401f1300ac1606ac1c0c960d9510ac229c1c98250c091a190325131a19171f242510fcecfce410eec4310010e4f4fcf4ec10eed6ee39300122061514163332363534260111262623220607363633320015140021200011100021321602e56565656566656501765fa850acc010429a5be50119fec6fef8feddfec10175014567c202e1838383838383838302cdfeec2d2bbfbc3131fef4d9f0fedf01890169017201a72000010089000004ee05d5000600454017051902030204190303022505af008d030504030301000710dccc173931002ff4ec304b5358071005ed071005ed5922b2070301015d400b07031a05260335034603055d13211501210121890465fdbafe890227fd3105d5d9fb0404ba0003007dffe3051205f0000b0023002f00474028180c27ac0006ac1e00b02dac129c1e98301815090c03241a0f2a1a1526091a1b27031a0f2621243010fce4ecfcecf4ec10ee1239111239310010e4f4ece410ee10ee39393001220615141633323635342625262635342421200415140607161615140421202435343613141633323635342623220602c96c74746c6b7272fe7c888a011a0111010f011a8b88989bfed9fedefeddfed79bf2635c5a62625a5c63029c766e6e75756e6f757f29aa7fbdc6c5be7faa292abd90dee3e3de90bd015559606059595f60000002006affe3050e05ee001800240037401f0719ac0a0096019504ac160a1fac109c1698251c25071a131700221a0d242510fcecc4fcfce4310010e4f4ecc410fef5ee10ee393037111616333236370606232200353400212000111000212226013236353426232206151416cd5ca852acc011449a5ae5fee70139010701240140fe8afeba69c0017f656666656566662101142b2bbfbc3232010bdaf10122fe76fe98fe8efe591f02ee8383828484828383000200e50000024e046000030007001c400e02a800b304a8060501020400130810fc3cec3231002fecf4ec301321112111211121e50169fe970169fe970460fe7dfea6fe7d0000020081fedd024e0460000500090025401308a80603a900a806b30a03040701020600130a10fc3cec32d4c4310010e4fcec10ee3013211103231311211121e50169f8d5640169fe970183fecffe8b0175040efe7d00000100d9003d05db04c70006001f401005040201000503b506b407010200040710d4c43239310010f4ec17393009021501350105dbfc3c03c4fafe050203cdfeb4feb6fa01cfec01cf00000200d9012705db03db00030007001c400d00a702b606a70408050104000810d43cc432310010d4ecfcec301321152115211521d90502fafe0502fafe03dbebdced000100d9003d05db04c70006001f401006050302000504b501b407060204000710d43cc439310010f4ec17393013350115013501d90502fafe03c503cdfafe31ecfe31fa014a0002008d0000041f05f0001d0021004840271d1a05020406190f008c1e10910f950ca1138d1e8b20060509011a19000902160f1f00021e012210d43cec32d4d4ec1239391112393931002fecf4fcf4ec10ed1139391739300121353436373736363534262322060711363633320415140607070606150521112102c5fe97426a403935605651bc6679c85df401004e5e40442afe970169fe9701f831527f623a345c2e464f4342013a2a28c7bf629b59393e4b2dc1fe9c0000020087fe9c076f05a0000b004d006c403a0c0f0334304c4d330f1819091b03b80f333009b8191530b80fb73724b815b7438f4e33344c1a06180c2a1a002a121e291a284912282a29343d4e10d4c4ececd4ecec10ee10fe3cc612391139310010f4ececd4ecec10c4ee10c410ee3211123911123939113911123930011416333236353426232206010606232226353436333216173533113636353426272624232206070602151412171604333236371706042322242726023534123736243332041716161510002123033f695a596a6b5a5869019a1e8559acd7d8ab59851ed17c8e3a3b5ffee3a674d45a94a56b65640103937efc596b7dfed998b9feb8808086887e7e014fb4e0016e7b4b4dfebafed727021b7b8e8f7a798d8dfe5a474ff9c8c8fa504783fd4b13c99d64af497a843d3b62fec9b595fefb6462675e50a26167837d7d0149bdb6014a7d7c88aba162e57efef1fed4000002000a0000062705d50007000a00fe4040001d0605071d0606050a1d080a050605091d060605021d0403011d0403081d0304030a1d090a040403250a0400ae08048d06020a09080705040201000906030b10d4b21f03015dc4173931002f3ce4d4ec1239304b5358071008ed071005ed0705ed0705ed071005ed071008ed071005ed0705ed5922014080180a2f0a560a660a7f007f017f087f09740a8a0a9f0abf0abf0acf0acf0adf0a1012081c091f0c25082a09200c490446054708480958035904560557066803690466056706600c74007b017a0475057b08740989048605860889099904960595089a09b608b909cb00c501c502cb07c208cd09d900d601d602d907d508da092f5d005d01210321012101210121030446fda65ffe7d022901cb0229fe7dfda80199cc0110fef005d5fa2b0225025200000300bc0000058905d5000800110020005040251200b90fbe06b91a8d09b91806000703121e0c0f09181b040703161e0c161510071619032110fcec32d4ecd4ec1117391112391112393931002fecf4ecf4ec39304009002210222f22502204015d01323635342623231113323635342623231101161615140421211121200415140603125b5e5e5bd5e274757475e202487c88fedcfed6fd81024201370117660393504e4d51fec4fd7362636161fe79021924c28dd8d405d5bccf6d9900010066ffe3055c05f00019003b401a0c10090016030d101916ae0310ae099c03981a132d0c00062b1a10fcc432ec310010e4f4ec10fec410c511123911123930b42f1b5f1b02015d2506062320001110002132161711262623220215141233323637055c6ae67dfe8bfe4c01b401757de66a6bd073ceececce73d06b52373801a10165016601a13837fecb4944fef8e8e7fef84449000200bc0000063905d500080017002e401500c0098d01c0160802160a00052d102e001609031810fcecfcec113939393931002fecf4ec30b2501901015d011133323635342623012120041716121514020706042121023d8aecf9f8edfdf501960154014d776966666978feb0feb0fe6a04b2fc71eadfdee80123617465fef8a7a9fef765746100000100bc000004e105d5000b0030401404c006be02c0008d08c00a01050907031600030c10fcec32d4c4c431002fecf4ecf4ec30b6100d500d700d03015d132111211121112111211121bc040ffd720267fd9902a4fbdb05d5feddfeeafeddfeaafedd00000100bc000004cb05d50009002b401104c006be02c0008d08050107031600030a10fcec32d4c431002ff4ecf4ec30b6100b500b700b03015d13211121112111211121bc040ffd720267fd99fe7f05d5feddfeeafeddfd8700010066ffe305fa05f0001d004b4025191a160c10090016030d101ab91c16ae0310ae099c03981c1e1b19310c33002f132d062b1e10fcecf4e4fcc4310010c4e4f4ec10ee10ee10c511123911123911123930b25f1f01015d25060423200011100021320417112626232202151412333236371123112105fa90fecaa5fe8bfe4c01bc0182950111797df77ce6f9f0dd3c6729eb02586f464601a101650169019e3837fecb4746feffefedfefe0f100122010200000100bc000005f605d5000b003e401302c008be04008d0a060703160509011600030c10fcec32d4ec3231002f3cf43cf4ec3040150f030f040f050f060f070f08500d600d700d9f0d0a015d132111211121112111211121bc018102380181fe7ffdc8fe7f05d5fdc70239fa2b0279fd8700000100bc0000023d05d50003002cb700c102011600030410fc4bb00f544bb010545b58b9000000403859ec31002fec3001b6100540055005035d13211121bc0181fe7f05d5fa2b000001ff8dfe66023d05d5000b004140130b020007c005c2008d0c05080601160600030c10fc4bb00f544bb010545b58b9000000403859c4ec123939310010e4fcec1139393001b6100d400d500d035d132111100021231133323635bc0181fed1fecd4e3c787b05d5fabcfee9feec01238682000100bc0000067105d5000a00814013080502030300c109060501040608011600030b10fcec32d4c4113931002f3cec32173930405616051606100c3c033b074c034b075b0358055d076f036705670660066807600c7f0378077f07700c85048606aa0717270232023b0842024b085402590558085f08600266056d08700278057b087f088a058d08ab08135d015d1321110121010121011121bc0181022b01bffd310319fe1efdaefe7f05d5fddf0221fd3dfcee024cfdb400000100bc000004e105d500050017400b02c0008d0401160300030610fcc4ec31002fe4ec30132111211121bc018102a4fbdb05d5fb4efedd000100bc0000073905d5000c00ce403303360708070236010208080702360302090a0901360a0a09250a07020300080300c10b050908030201050a0631040a3100030d10fcecd4ec11173931002f3cec32c4111739304b5358071005ed071008ed071008ed071005ed5922b20f0301015d406609020f080f091f0215071f081f09150a2b023f0248024f024c074c0a57025907590a68026f076f0a950290089009a902b007b00a1a04010403000e16011903100e2a0125033a0135034f014003470856085909500e6801670365086a09600e85088a099708185d005d13210101211121110123011121bc01ea0154015601e9fe94fea8f4fea8fe9305d5fce1031ffa2b0444fcdb0325fbbc00000100bc000005f605d50009007c401d073601020102360607062507020300c10805060107023104073100030a10fcecd4ec11393931002f3cec323939304b5358071004ed071004ed5922b20f0701005d40340a06000b1906380147014a0656015906500b67016806600bba01b6060e19021a073e02330749024f02400755025a07660269070b5d015d13210111211121011121bc01ae021f016dfe52fde1fe9305d5fc000400fa2b0400fc000000020066ffe3066605f0000b00170032401306ae1200ae0c9c129818092d0f37032d152b1810fcecfcec310010e4f4ec10ee30400b0019171310192f193f1905015d0122021514123332123534020320001110002120001110000366b0c2c2b0b1c2c2b101680198fe68fe98fe99fe67019904d9fefcecebfefc0104ebec01040117fe64fe95fe96fe64019c016a016b019c000200bc0000058905d5000a0013003140160cae070bae008d09130d070108102d040b081600031410fcec32d4ec113939393931002ff4ecd4ec30b2001501015d1321200415140421231121011133323635342623bc027f011d0131fecffee3fefe7f0181d5707a7a7005d5fdeaebfdfdfa04befe5f6d64646c00020066fed5066605f0000f001b0062401a0d16ae0010ae079c00980e1c0e0a010d13192d0a37132d042b1c10fcecfcec1139391139310010c4e4f4ec10ee3930402c080c001d190c101d27002f1d560c530d660c600d770c770d700d0d070c590b590d591458186a0b690d780c085d015d05232000111000212000111402070121012202151416333212353402038f1efe8ffe6601990167016b0195d7ca012dfe91fee3b0c2beb4b1c2c21b0198016c016b019cfe68fe91fcfe945cfeb00604fefcecf0ff0104ebec0104000200bc0000060005d50008001c008740321b1a021c191d161716181d1717162519160a1300ae0906ae0c8d170a16131803101c190600040d07031617100907160b031d10fcec32d4c4ec1139173911173931002f3cf4ecd4ec39123939304b5358071005ed071005ed1117395922b2181c01015d401f1b181b191a1a1b1b1a1c361536164515451656155616501e65156516601e0f5d0132363534262323190221112120041514060716161713210326262302df79696979a2fe7f024c012701138f904f7d40d1fe66b637715e033f5a676658fe81fef6fdcb05d5c6d694be2d127f81fe580173705200010093ffe3052d05f0002700a7402a0025041418110a0b1e1f041501c30415c318ae1104ae259c1198281e0a0b1f1b07001b190e140719222810dcecc4d4ecc4111239393939310010e4f4ec10fee510e5111739111239111239304054702901391d391e391f39204a1e4a1f4a20580a5d1d5c1e5e1f5e205a216a1c6f1d6f1e6f1f68206f206e21740b740c740d7c1f7c207c21960b970c9b1e9a1f9c209a21a60ba60ca60daa1daa1eaa1faa20aa21285d015d0111262623220615141617171616151404212224271116043332363534262727262635342421320404cb7bea688a845975a4f9d2fedbfed38efee28f8f010b7c7e865b8895e0cf0120010e7b010405a6fec437384c503c43182132ccbcf7f1363501454c4d544e464c1e2130d2b2dff0250001000a0000056a05d500070033400e0602c0008d04013803160038050810d44bb00a544bb00e545b58b9000500403859ecfcec31002ff4ec323001b24009015d13211121112111210a0560fe11fe7ffe1005d5feddfb4e04b2000100bcffe305c305d5001100334017110b0802040005c00e9809008d1208160a39011600031210fcecfcec310010e432f4ec11173930b6401370139f1303015d132111141633323635112111100021200011bc018179898a790181fec2febafebbfec205d5fc81b99f9fb9037ffc81fec3feca0136013d0001000a0000062705d5000600834027031d040504021d0102050504021d0002060006011d00000625020300c10506050302010504000710d4b48f001f00025dc4173931002fec3239304b5358071005ed071008ed071008ed071005ed592201402c000210022002b002040701080317011803180417051f082008470047014803480445054a06570158038f08115d005d132101012101210a0183018c018b0183fdd7fe3505d5fbb2044efa2b000001003d0000089305d5000c016d404a061d070807051d04050808070a360b0a04050409360505040b360203020a36090a030302021d03020c000c011d00000c250a050203060300c10b080c0b0a09080605040302010b07000d10d44bb009544bb00a545b4bb00b545b4bb00c545b58b9000000403859cc173931002f3cec32321739304b5358071005ed071008ed071008ed071005ed071005ed071008ed071008ed071005ed59220140cc030a1502100214051005100a250a200a200a3a023f023a053f05330a300a300a400a400a400a5e025e05610ab802b10ab00ab00a1a05020a0509080909050b060c1602180317041905150814091a0b1a0c270228032704280525082a0c2f0e36023603320432053006300730083209340a360b3f0e49034604480545094a0b5d005d015a025a03550455055206520752085a09550b5d0c6f006f016f026e0368046807650868096b0a6e0b690c6f0c770377087809760b780c88078508890cb702ba03b604b805b108be0c4b5d005d132101012101012101210101213d017101020100017301000102016efea0fe44fef1fef4fe4405d5fbc3043dfbc3043dfa2b046ffb9100000100270000060205d5000b00f04045041d050605031d02030606050a1d0b000b091d080900000b091d0a09060706081d070706031d0403000100021d01002509060300040a07c104010906030004070b0107050c10d44bb00a544bb00f545b4bb011545b58b9000500403859c4dcc411173931002f3cec321739304b53580705ed071008ed071005ed071008ed071008ed071005ed071008ed071005ed592201405808030f03060900091f0310092f03260920093c0333095f0350098f038009bf03b00911090206040608090a1b02140414081b0a2b002b022504240625082b0a3a02350435083a0a500d65006a066f0db902b504b508ba0a1a5d005d01012101012101012101012103fc0206fe6ffea3fea6fe6d0206fe0e019201470146019402fafd0601fefe0202fa02dbfe1f01e10001ffec000005df05d5000800954028031d040504021d0102050504021d0302080008011d00000825020300c1060207043a0516003a070910d44bb009544bb00d545b4bb00f545b58b9000700403859ecfcec123931002fec3239304b5358071005ed071008ed071008ed071005ed592201402c000210022002250525083002400250026002b0020a0a00050415011a0325012a0335013a03300a4f0a6f0a0b5d005d0321010121011121111401a50154015401a6fdc7fe7f05d5fdec0214fca0fd8b0275000001005c0000057105d500090062401a031d070807081d0203022508c0008d03c005080300010400060a10d4b41f060f06025dc4dcc411393931002fecf4ec304b5358071005ed071005ed592201401f05030b0815031a0825032908360339083f0b460348084f0b56035f0b6f0b0f5d132115012111213501217304e7fcdf0338faeb0321fcf605d5e9fc37fedde903c900000100b0fef2031d06140007001f401004c406a402c400a3080501031100100810fcfccc32310010fcecfcec301321152111211521b0026dfee70119fd930614e1faa0e100010000ff4202ec05d500030013b700018d04020003012fc43939310010f4cc3005013301020efdf2dd020fbe0693f96d000001008bfef202f806140007001e400f02c400a404c406a30800110501030810d4cc32ec310010fcecfcec30012135211121352102f8fd930119fee7026dfef2e10560e1000100cf03a805e505d500060018400a030401008d070301050710d4cc39310010f4cc3239300101230101230103d50210f1fe66fe67f2021005d5fdd3012dfed3022d0000010000fe1d0400fedb0003000eb400010400022fc4310010d4cc30011521350400fc00fedbbebe0001005e04ee029306660003004eb701c600c50401030410d4cc310010f4ec30004bb009544bb00e545b58bd0004ffc000010004000400403811373859014bb0095458bd0004ffc000010004000400403811373859b41a021a03025d010123010179011ac4fe8f0666fe8801780000020058ffe304c5047b000a0025009d402a090600191f0b00d217cf069f0ed01120cc1fcb1c9f23ca11980c00231703180d090d0b3d1f030d143b2610fcecc4f4ec32321139393931002fe4f4fcf4ec10e6eef6ee39123911123930404c2f273d203d213f274d204d215d205d216e206e217e207e2170278c208c219d209d21ad20ad21bd20bd2115321e301f431e401f531e501f631e601f851e801f931e901fa21ea01fb21eb01f105d015d012206151416333236353525112135060623222635342421333534262322060711363633200402a270715b51658a0169fe9748b481aed9010f0122d3868e73c65573e874012f010d01f84c4a444d916d2987fd81a6665dcba2c5b81c554f2e2e01111c1def000200acffe3055e0614000b001c0038401b06a10cd00f00a115980fca1ba318d01903421240180c090d1a101d10fcec3232f4ec31002fe4ece4f4ec10e6ee30b44f1e601e02015d2532363534262322061514160336363332001110002322262715211121030073797973737b7b7b4ab475cf010afef6cf75b44afe9a0166e7a8a0a0a8a99f9fa902d5625dfeb7fefdfefdfeb75d62a206140000010058ffe30435047b00190037401a00cc01d4040ecc0dd40aa11104a117ca11981a07420d00143b1a10fcc432ec310010e4f4ec10fef4ee10f5ee30b45f1b7f1b02015d0111262623220615141633323637110606232000111000213216043549934f96a7a79654974054ad57fed1feaa0156012f58ab043dfedc3230af9d9daf3231fedb1f1f01370115011501371f000002005cffe3050e06140010001c0038401b17a100d00e11a105d008980eca01a3031404000d02401a420b3b1d10fcecf4ec323231002fece4f4e4ec10e4ee30b44f1e601e02015d011121112135060623220011100033321603323635342623220615141603a60168fe984ab275cffef6010acf74b3a27379797372797903bc0258f9eca2635c01490103010301495dfcc9a8a0a0a8a8a0a0a800020058ffe3050a047b0014001b004340210015d80109cc08d4059f0c01d7189f12ca0c981c1b150208150d0044020d0f3b1c10fcecf4ecc4111239310010e4f4ece410fef4ee10ee3930b42f1d3f1d02015d01152116163332363711060623200011100021200005342623220607050afcbb0d9c8c71ed7d7ffe7ffed0feaf014b01220108013dfe9077606882100233667e7e4344feec3031013501170112013afec293667d756e00000100270000038d061400130051401c1005010c08a106019f00a30e06b30a021307000709050d0d450f0b1410dc4bb00d544bb00e545b58b9000b004038593cecfc3cc4c412393931002fe432fcec10ee321239393001400580078008025d0115232206151521112111211123113335343633038dc64c3c0132fecefe9ab2b2ccd60614eb37444eff00fca0036001004eb7af000002005cfe46050e0479001c0028004b40261c0f030015cc16d4199f121da10cd009ca0db323a112da00d003260c000d0e40152042063b2910fcecc4f4ec323231002fe4e4ece4f4e4ec10fef5ee1112393930b44f2a602a02015d250606232200353400333216173521111000212226271116163332363503220615141633323635342603a64ab275cdfef4010ccd75b24a0168feabfebc69c4635eb45bb0a4ec6f7c7873707c7cbe625c0143fafb01415c63a6fc11fef2fee32021011736359aa40306a4969a9fa49596a4000100ac0000051206140017003540180d0400010adb12d015ca10a30e01020d0047110d0d0f101810fcec32f4ec31002f3cecf4e4ec1139393930b46019801902015d0111213511342627262623220615112111211136363332160512fe980d1015482e7080fe9a016651b66ec2c902aafd566f0199936e1a2327ad99fdd90614fda8625dee000200ac000002120614000300070029400e06dd00b304a30205010d0400100810fc3cec3231002fecf4ec304009500960097009800904015d1321112111211121ac0166fe9a0166fe9a0460fba00614fedc0002ffbcfe4602120614000b000f003d40190b0200079f050edd00b305da0ca3100508060d010d0c00101010fc3cec32c43939310010ece4f4ec10ee113939304009501160117011801104015d13211114062323353332363511211121ac0166d8cdb13e664c0166fe9a0460fbb4e1edeb5c870600fedc00000100ac000005790614000a008c40140805020303b300a309060501040608010d00100b10fcec32d4c4113931002f3cece4173930406019031904190519063b07490349075a035d0658075f076f0367057f03760476067b078803850487058b079f03950596069b07b9031a160216053a08440247054a0856025d086702600265057702700276057c08870288058b08920297059b08155d015d1321110121010121011121ac0166019c01a0fddd024efe4efe4bfe9a0614fcb1019bfdfefda201d3fe2d000100ac0000021206140003001eb700a302010d00100410fcec31002fec304009500560057005800504015d13211121ac0166fe9a0614f9ec00000100aa000007b4047b0025006940291b151209040700200607180fdb20d02303ca1eb31c13070014120c080d0648140d12481f1b0d1d102610fc4bb00f5458b9001d00403859fc3cfcecfcec3911123931002f3c3ce4f43ce4ec32113911391117393001400f1f2730275027702780279027af27075d013636333216151121113636353426232206071121113426232206151121112115363633321604ba44bb70c1cafe980101464e666f02fe9840526770fe98016842ab6774b203a6686deee3fd5602480d1c1a776ba89ffdda0248ba6ba99dfdd90460a45f607000000100ac00000512047b0017003540180d0400010adb12d015ca10b30e01020d0047110d0d0f101810fcec32f4ec31002f3ce4f4e4ec1139393930b46019801902015d0111213511342627262623220615112111211536363332160512fe980d1015482e7080fe9a016651b66ec2c902aafd566f019b916e1a2327ad99fdd90460a4625dee0000020058ffe30527047b000b0017002d401306a11200a10cca12981809420f4c0342153b1810fcecfcec310010e4f4ec10ee30b637133f19471303015d01220615141633323635342603200011100021200011100002c1777d7d77757c7c7501210145febbfedffedefeb90147037baba1a1ababa1a1ab0100fec8feecfeecfec8013801140114013800000200acfe56055e047b0010001c003b401d17a100d00e11a105d008ca0e9801de03b31d1a420b401404000d02101d10fcec3232f4ec310010e4e4e4f4e4ec10e4ee30b44f1e601e02015d25112111211536363332001110002322261322061514163332363534260212fe9a01664ab475cf010afef6cf75b4a4737b7b73737979a2fdb4060aa4625dfeb7fefdfefdfeb75d0337a99f9fa9a8a0a0a80002005cfe56050e0479000b001c003b401d06a10cd00f00a118d015ca19b31bde0f981d180c090d1a400342123b1d10fcecf4ec3232310010e4e4e4f4e4ec10e6ee30b44f1e601e02015d012206151416333236353426130606232200111000333216173521112102ba72797972737979794ab275cffef6010acf75b24a0168fe980377a8a0a0a8a8a0a0a8fd2b635c01490103010301475c63a6f9f600000100ac000003ec047b001100374016110e0906070003c00b940eca09b3070a060d0008101210fc4bb0135458b90008ffc03859c4ec3231002fe4f4e4fcc411391112393001262623220615112111211536363332161703ec2f5d2f8a95fe9a016645b37d122a28032f1615b1a5fdfc0460b86e650305000001006affe30462047b002700dc40400d0c020e0b361e1f1e050607080905040a361f1f1e250a0b1e1f041500cc01d40414cc15d4189f11049f25ca1198281e0a0b1f1b0700531b520e140750224d2810fcecc4d4ece4111239393939310010e4f4ec10fef5ee10f5ee121739304b535807100eed11173907100eed1117395922b2080b01015d405e0909090a090b0b0c0b0d090f05231a0c1a0d1a0e180f2c082e092e0a2e0b2e0c2e0d292039083b093b0a3b0b3a0c3a0d4b094a0a4a0b4a0c480d770c770dba08ba09ba0aba0bba0cba0d250e060e070e080e090e0a0d0b370d3f295f29095d005d01112626232206151416171704161514042122262711161633323635342627272626353436333216041773d65f66634b613f0113befef8fefa6fed7d6be174696a496d3fefc0f4fc63da043dfef0303033352b2e0b0923a0abb3b42323011034343a39302f0d081ea2a5b2ac1e000001001b000003a4059e0013006d401a0e05080f03a11101b308a1000a080b09020904000d10120e541410fc4bb00f544bb010545b4bb011545b4bb012545b58b9000e004038593cc4fc3cc4c412393931002fc4ecf43cec32113939300140183f003f1302000200030f100f1150025003501560026003095d005d011121112111141633331121222635112311331102330171fe8f3e5cb8fecdd4b1b2b2059efec2ff00fe254e37ff00b1d401db0100013e000100a0ffe3050604600019003b401b0f0300010cdb14d017981001b312060200130f0d1147020d00101a10fcecf4ec3211123931002fe432f4e4ec1139393930b4601b801b02015d1311211514021514161716163332363511211121350606232226a00168020e1116472e70800166fe9a51b56dc2cb01b402ac705bfeed2e87771b2326ac990229fba0a2625dee000001001f000005190460000600d34027031d040504021d0102050504021d0302060006011d00000625020300df0506050302010504000710d4b49f001f00025dc4173931002fec3239304b5358071005ed071008ed071008ed071005ed592201407c00020002100210022002300240025602660280029002a002b002b002b002b002c002c002d002d002e002e002e002f002f00219050002010d030a04150013011c031a04260024012b032904360034013903390430084600460149034904600878068701880387058806960096019903990495059a06a803b601b903245d005d132101012101211f0166011701160167fe47fe770460fcfa0306fba000000100480000071d0460000c0182404a061d070807051d04050808070a340b0a04050409340505040b340203020a34090a030302021d03020c000c011d00000c250a050203060300df0b080c0b0a09080605040302010b07000d10d44bb00a544bb00b545b4bb00c545b58b9000000403859cc173931002f3cec32321739304b5358071005ed071008ed071008ed071005ed071005ed071008ed071008ed071005ed59220140e6150a200a35023505300a470a400a400a5f0a6c0a7f0ab002b002b005b005b00ac002c005d10ad00ae002e005ef0a1716021403140412051006100710081209140a160b260124022b0529062a082b09240b250c2f0e3500350134023b053a063a073708380c3f0e47024903460448054708480c5903560456085b09540b590c5f0e660260046205600660076008640a600b750270047305700670077008740a700b8701880684088909860b8b0c8f0e94089b0c900ea602a903a604a905a508a909a60baa0cb601b906b608b90cc601c403ca04c906d502d903d704da05e508e909e60bea0c5b5d005d1321131321131321012103032148015cbcbd012bbcbd015cfed9fe79bdbcfe790460fcfc0304fd0402fcfba00302fcfe0001001f0000050a0460000b017940460a1d0b000b091d080900000b091d0a09060706081d070706041d050605031d0203060605031d0403000100021d0101002509060300040401df0a070906030004010507010b0c10d44bb00a544bb00f545b4bb012545b4bb014545b58b9000b00403859c4d4c411173931002f3cec321739304b5358071005ed071008ed071008ed071005ed071005ed071008ed071008ed071005ed59220140da00030f0910031f0920032f0933033c0943034c0952035c0962036c0973037a09810380038d098f0997009003900397069c099f09a003af09b003b003b003bf09bf09bf09c003c003cf09cf09d003d003df09df09e003e003ef09ef09f700f003f706ff093203020c040c08030a13021c041c08130a1f0d24022b042b08240a34023b043b08340a300d44024b044b08440a6f0d860080028f0489068f08800a970095029a0499069a08960aa706b002bf04bf08b00ac002cf04cf08c00ad700d002df04d806df08d00ae700e002ef04e806ef08e00af900f6063a5d005d01012113132101012103032101c7fe6c017be5e8017bfe6c01a8fe85fcf9fe85023d0223feb4014cfddffdc10162fe9e0000010019fe4605120460000f013640430f1d000f05040b0c0d030e1d050504031d040504021d0102050504021d03020f000f011d00000f250e0a021005000a9f08da0300b3100f0e0b0908050302010904001010d44bb00a544bb012545b4bb014545b58b9000000403859c41739310010e432f4ec113912391139304b5358071005ed071008ed071008ed071005ed071005ed17390708ed59220140a40002000210021002200240025002650274028602800294029002a002b402b002b002b002c002c002d402d002e002e00218040109030505050605070508160115051506150724052406240735003501380336063607390e390f450045014a034a044505450667026506860286058606880d880e970296059606990d990ea802aa03aa04a90ea90fb501bc03b804b009b00abf0bb90db90ec802cb0dcb0ec90fd602e502395d005d13210101210106062323353332363737190166012d01000166fe2947bd9bcf705b53170a0460fd0802f8fb36bb95eb3a4b1f0001005c00000446046000090089401a081d020302031d0708072508a100b303a105080300040100060a10d4b41f060f06025dc4cc3211393931002fecf4ec304b5358071005ed071005ed5922014044590256076902660779027607840793070800030f0810011002100310041005100b260329082f0b39083f0b4a085f0b8e089e08b103bd08c003cf08d003df08e303ec08195d005d132115012111213501217503d1fdb2024efc16024efdcb0460fafd9aff00fa026600010100feb204b206140024005e4031190f150b0625091a10151d0b052021030009c40be100c401e015c413a3251d190c090a052416130214002019110a0f052510d43cccfc3cc43239393939111239391239310010fcecf4ecf4ec111739113912393911123911123939300515232226353534262323353332363535343633331523220615151406071616151514163304b2d9dac86c8e3d3d8e6cc8dad9458d555a6e6f59558d6de1b0c1c09675df7496cdc1afe1578ea69d8e191b8e9ca68f5700010104fe1d01e7061d00030011b60100040004020410d4ec310010d4cc300111231101e7e3061df800080000010100feb204b206140024006040321f251b160c0f081b0b15190f04052003001bc419e100c423e00fc411a3251c191a08150f01231204001a1f151110000b042510d43ccc32fc3ccc1112393939391139123939310010fcecf4ecf4ec11173911123939113911393911123930053332363535343637262635353426232335333216151514163333152322061515140623230100468c555a6f6f5a558c46d9dac86c8e3d3d8e6cc8dad96d578fa69c8e1b198e9da68e57e1afc1cd9674df7596c0c1b0000100d901b205db0352001d0023401001101b0c001304a71b0ca7131e000f1e10d4c4310010d4ecdcec10c0111239393001150606232227262726272623220607353636333217161716171633323605db6ab3606b8f0e08070f9b5e58ac626bb2606b8f0f07070f9b5e56a90352f450453a060303063d4d53f450453a060303063d4b000002011ffe8b028704600005000900224011028c068b008d07b30a030208040206000a10dc3cec323939310010f4e4fcec3001111321131101112111011f33010233fe980168fe8b023d01a2fe5efdc304710164fe9c000200aefec704890598000600230057402e18141106100d000b07cc08d40b11cc10d40da1141f0ba1211eca14981624140b0720150c0710071e170003421b2410d4fcd43c3cc432ec3232113939310010c4e4f43cecc410fef4ee10f5ee12391112391112393001060615141617011126262323113636371106062323112311240011340025113313161602be4e4d4d4e01cb4a8f410f59973953923a0aa2fefafef6010e0102a2014793035a2c936c6d942a0339fedc3032fd6901322ffedb1e20fee4012028012e0102f4012323011ffee1031d000001007d000004e705f0001b004040211607080096019504120a9f0804ac199c100cac14080e000d090b071a0f1315111c10d43cc4c4fc3cc4d4c431002fc432ec32f4ec10ee3210f5ee123939300111262623220615152115211121112111331123353335103621321604db46944d76710175fe8b021afb96e3c2c2fe01135cb505bafee227267d83aaeffebafef6010a0146efaa010ff81b000002004a003d04cf04c50023002f008d401814120c0a04150f1e001c020421091b15031d2101130b2403410a0119000101180021011a002a00150119000b011840260f301c14131d1b1504181202300a1e0c120b09030104060027127d147c187e2d007d0a7c063010dcecec32fcecec3211121739123939111239111217391139310010d4ecec32fcecec3210c011123911123939121739111217393001072737262635343637273717363633321617371707161615140607170727060623222637323635342623220615141601b2cf99cf1c1c1e1ed199cf306c3d366c39cf98cf1d1c1d1ecf9acf2e6a3f3a6ca65b807f5c5b807e010ccf9acf316b3f3f6c2ecd9acf1e1d1b1ccf9acf376e363f692fcf99ce1e1d1bb67f5c5c7f7f5c5d7e000100190000057905d5001800b44042101d1112110f1d000f1212110f1d100f0c0d0c0e1d0d0d0c250f0d0b0400f717061409f7120b100d8d02090c050f03151200116e13006d16011a0d6e0a056d07031910d43cec32ecfc3cec32ec123939123911393931002fe432d43cfc3cd43cec32111239304b5358071005ed071008ed071008ed071005ed5922b2000f01005d402c050e0a10140e1b10240e2b10360e3a10460e49100a100f100f200f200f300f400f800f800f900fb00fb00f0b5d015d01211121112135213527213521012101012101211521071521054efe39fe83fe3a01c631fe6b0124feb1018f012101200190feb00125fe6a3101c701a0fe6001a0c24256c0021bfe3301cdfde5c0564200020104fea201e7059800030007001c400c01000504000804000406020810d43cec32310010c4d4c410c630011123111311231101e7e3e3e30598fd0a02f6fc00fd0a02f6000002000eff3d03f805f00033003f006b40381a40170031043a340b11252b041b01041b1ee81704e8319c17400b3d212b1a2537343a2107113d00075c2e215c143d5b000e2e375b1a284010dcc4ecc4d4c4ecd4ec10ee1112391112393912391139111239310010c4f4ec10fec510c5111739393911123911123930011526262322061514171617161615140607161615140623222627351616333236353427262726263534363726263534363332160106061514161736363534260375639e394b4cbc1a0dd29f71754d4bf2d555b56673b639414eb42413cba06f714b41e5c954b4fe9a44437bb641468a05b6e32727312f434f0b0559ad7d759f3029714991a71d1ded292b3228464a0e0857b382689a33336f4b90a21dfd851c4c32436242174f34436a00000200c5053b033b063100030007005c400e0602f10400f0080512040112000810d4fcd4ec310010f43cec3230004bb00a544bb00b545b4bb00f545b4bb013545b58bd00080040000100080008ffc03811373859014bb00c5458bd0008ffc0000100080008004038113738591333152325331523c5ebeb018bebeb0631f6f6f60003011b000006e505cd001900310049004840280e110a0017040d0aef110104ef17eb1ae632ed26e611eb3e0766142c580d0063386520581468444a10d4ececfcec32ec10ee31002feceefeeefcfec510fec4111239111239300115262623220615141633323637150606232226353436333216272206070606151416171616333236373636353426272626273204171612151402070604232224272602353412373624052b396f39717f7e7240732e41833ed3fefed34580ee79d0575757575756d1797bce575757575758cf799801076d6d6c6c6d6dfef99898fef96d6d6c6c6d6d01070466d725238072737e2423d51617eac2c3e915b7575757cf7a79cf575656555757cf797acf5758569a6e6d6dfefa9a98fefb6d6d6e6e6d6d0105989a01066d6d6e0003009e017503e905f00003000e0029009f40102427200d0a041d231b12100a0f1b0402b80108b200041b410e010700100106000a01020000010500150023010300200102001501044017279c2a002318010f0d041b1d1c030711730f230773182a10d4ecc4d4ec11173939391139111239310010f4e4fce410edeee4f6ce10ee11123911123911123911123911123930401d3f043f053b063b073b083f0d3f0e3b173b183b193f1a3f1b3f1c3b1d0e5d132115210122061514163332363535251123350606232226353436333335342623220607353636333216b0032dfcd301d38568423a5972010cf5378c5e91a4d2e289595557a64f5ca94be0d8023dc802c4343e333a72571654fe407f4c4886748d8414383b2323b41c1caf0002009e0089046a04270006000d0035b309020b04bb0113000700000112400f0e020c0509000a07790c030079050e10d4fc3cd4ec321139111239310010f43cec323939300115050515013501150505150135028bfedb0125fe1303ccfedc0124fe130427f2ddddf20171ba0173f2ddddf20171ba00000100d9011f05db038d00050017400a04a7020006031201000610d4d4ec310010d4c4ec30132111231121d90502ebfbe9038dfd920181000001006f01bc02e302df00030012b702ab00aa0401000410d4c4310010f4ec30132111216f0274fd8c02dffedd000004011b000006e505cd001700200034004c006240382d2a2b271aee3018ee21eb00e635ed0ce6322beb41272a2c0324302d181b041e192b2412211e311967331e66246312583b6506583363474d10d4ececfcecfcec10ee3211391112391112173911173931002fec32eefeeefceed6ee39123939300122060706061514161716163332363736363534262726260323153332363534262732161514060716161717232726262323112311013204171612151402070604232224272602353412373624040079d0575757575756d1797bce575757575758cfb223234e4f4d2bb0ae696029471d6fe56b263a1d0cd501319801076d6d6c6c6d6dfef99898fef96d6d6c6c6d6d01070533575757cf7a79cf575656555757cf797acf575856fed9cf353434328a777956701116503addd54e41fe9c034401376e6d6dfefa9a98fefb6d6d6e6e6d6d0105989a01066d6d6e00000100c50558033b061400030045b502000401000410d4c4310010d4cc30004bb00a544bb00e545b58bd00040040000100040004ffc03811373859014bb00e5458bd0004ffc00001000400040040381137385913211521c50276fd8a0614bc00000200b20364034c05fe000b001d001f401006e618e700e60c1e0958125903581b1e10d4ecfcec310010d4ecfcec3001220615141633323635342627321617161615140607060623222635343602004864634948646547427a302f31312d307c448dbfc1055c6448486263474864a2332f30784443792d3033bf8d8dc100000200d9000005db0504000b000f002e401805f50703a700f509010ca70e0d026c0400120c086c0a061010d43cec32fc3cec3231002fecd43cecfc3cec300111211521112311213521110121152103d1020afdf6eefdf6020afdf60502fafe0504fe9eecfe9e0162ec0162fbeaee0001006d029c030e05f00018005d401200050417011618050504250f120b05180e00b80120b2020e0bba01220002011e400f129c19181505000e088815010e031910dcc4d4d4ec1139391139310010f4ecfcc410ee113939111239304b5358071005c91117390705c9592201211521350136363534262322060735363633321615140607019c0172fd5f01393d34493b3e8e5457a34b9eb447650344a899010a355028323e2d2fba1b1b816f487956000001005a028d031205f000280057400b20231c090d060015130a0db80122b2061f1cbc0122001301230006011e4013239c29161319140010198826108803141f092910dcc4c4d4ecd4ec123911123939310010f4ececfcc410fec510ce3911123911123930011616151406232226273516163332363534262323353332363534262322060735363633321615140602505c66c6c951944442803c5f686b724a54625a4e50347b46419757a7b15a0460126e5181811716ae2425403b403d892f332d2d1a1ba6111270694560000001016d04ee03a2066600030037b702c600c50401030410d4cc310010f4ec30004bb009544bb00e545b58bd0004ffc000010004000400403811373859b41501150202015d012101230287011bfe8fc40666fe88000100aefe5405a20460002000424021120f0c0903050113191f0306db1c16980a01b300de2119090d120b1f020d00102110fcec32dcc4ec39310010e4e432f43cec173911173930b480221f2202015d131121111416333236351121111416333236371506062322262706062322262711ae01696466676401682127122113355d2d5971232f87594a681efe54060cfd7574717174028bfd1347380a0cfa17164b534f4f2f30fe1200010081ff3b046405d5000d002640120408008d06020e00050b07015e03075e050e10d4ecd4ec10c41239310010c432f4c4cc300121112311231123112626353424025c0208bebdbeccde010405d5f9660607f9f9034e19dbb2bee8000100d102060239038900030012b7020004010200130410fcec310010d4cc3013211121d10168fe980389fe7d0000010106fe6f02cb000000130035400c0a090d06001309001003091410d4d4cc39113931002fd4ccd4cc30014bb00a5458bd0014ffc0000100140014004038113738592116161514062322262727161633323635342627025a3a377b7f306634013253213a412b2d3e6a2f5f5b0d0d98100f2e281a523c000001007b029c030e05df000a0037b40204030700be012000090003011f00040009011e400c059a0b08850686030085010b10d4e4c4fce4310010f4ecd4ec10ee321112393013331107353733113315218dcfe1e5e2ccfd7f0339020934a031fd5a9d000300750175040e05f0000b000f001b0039410a000e0108000c0105001601020006010400100102400e009c1c0c13090d1975031375091c10d4ecd4ec39111239310010f4ecf4ecfcec30013216151406232226353436032115210122061514163332363534260242d5f7f6d6d6f7f7c60337fcc9019c545b5b54535b5b05f0debebedcdcbebedefc4dc803d17e74747c7c74747e00000200c10089048d04270006000d0035b30c050a03bb0113000700000112400f0e0508010c070179030008790a070e10d43cfcd43cec1239111239310010f43cec3239393001011501352d0201150135252502a001edfe130125fedbfe2101ebfe150124fedc0427fe8dbafe8ff2ddddf2fe8dbafe8ff2dddd00ffff0064ffe307a805f0102700de047afd64102700dd0396000010060079e900ffff0064ffe307e505f0102700dd039600001027007204d7fd6410060079e900ffff0068ffe307a805f0102700de047afd64102700dd03960000100600730e000002008dfe6e041f0460001d0021004d402a1d1a05020406190010910f950c008c1e8b200ca113da20b322060509011a19161f00021e010f0902162210dcecd4d43cec3211393911123939310010e4f4ec10feed10f4ee1239391739300121151406070706061514163332363711060623222435343637373636352521112101e70169416d403834605651bd6577cb5cf4ff004e5e40442a0169fe970169026631517e643a335c2f46504442fec62a28c7be639b583a3d4c2dc30164ffff000a00000627076b122600220000100700e905000175ffff000a00000627076b122600220000100700e705000175ffff000a00000627076b122600220000110700ea051801750006b10f0a103c31ffff000a000006270773122600220000110700e80518017b0010b406261503072b400530153f26025d31ffff000a00000627076b122600220000110700e6051201750020b406110e03072b4015900e9f11700e7f11400e4f11200e2f11100e1f110a5d310003000a00000627076d0012001e0021017b4053031d0100021d010100211d1f21000100201d010100051d0706041d07061f1d060706211d2021070706252107001603ae1f1ce20d168f1f05012113200019101f071305040a060302011955100113550a01062210d4c4d4ec10d4ee1239391112393911393911123939113931002f3cc6e6d6ee10ee12393939304b5358071008ed071005ed0705ed0705ed071005ed071008ed071005ed0705ed5922014bb00a5458bd0022ffc00001002200220040381137385940c00015001600172f212f213a216f217f037f047f1f7f20b609b611ba13b714b015b016b017b718ba19ba1abf1bbf1cbf1dba1ebf21bf211b06010906170119061f232009200a200b2f0f2f102f11201320142f182f192f1a201e221f2b20202345004b0755005a076009600a600b6f0f6f106f11601360146f186f196f1a601e661f692060237400750379047a077b1f742085008a07851f8a2095009a07b009b00ab00bb00cbf0ebf0fbf10bf11b013b014bf18bf19bf1ab71db01eb31fbc20445d005d010121032103210126263534363332161514062514163332363534262322060321030408021ffe7d5efda65ffe7d021f1716a77674a816fe774d36364d4e35364d4a0199cc05b8fa480110fef005b8224b2b75a8a8752f4c7b364d4d36364d4dfb9f025200000200000000081905d50003001300a14037011d0413001d040413121d0413111d1304132500060408c00a10ae0106c00abe048d0cc001120e121104010005130b07160f0205090d132fd4c4c4d43cec3212173931002f3cc4ecf4e4ec10ee10ee111239304b5358071005ed0705ed071005ed0705ed5922014bb009544bb00a545b58bd0014ffc000010014001400403811373859401903001600150119042601570186008601b300b301b511b5120c5d0101211101211121112111211121112111210321037bff000179fe7d0591fd730266fd9a02a4fbdbfe1293fe8d04d5fd9e02620100feddfeeafeddfeaafedd015efea2ffff0066fe6f055c05f01226002400001007007801730000ffff00bc000004e1076b122600260000100700e904b40175ffff00bc000004e1076b122600260000100700e704b40175ffff00bc000004e1076b122600260000100700ea04b40175ffff00bc000004e1076b122600260000110700e604b4017500094005400f4013025d3100ffff00160000023d076b1226002a0000110700e903640175000740034004015d3100ffff00bc000002b2076b1226002a0000110700e703640175000740034004015d3100ffff0003000002f5076b1226002a0000110700ea037c0175000bb408200100001049633a3100ffff0041000002b7076b1226002a0000110700e6037c01750019b4010b0600072b4bb0105158bb000b00400006ffc03838593100000200210000064c05d5000c001f0095401f1e01b91c0300c00d8d05c01a0c061a0e040200092d142e1d0400161b0d842010fc3cec32c4fcec10c4173931002feef6eed63cee32304058002150216021032f012f022f032f042f1c2f1d2f1e2f1f4f014f024f034f044f1c4f1d4f1e4f1f5f015f025f035f045f1c5f1d5f1e5f1f9f019f029f039f049f1c9f1d9f1e9f1fbf01bf02bf03bf04bf1cbf1dbf1ebf1f285d015d01113311231133323635342623012120041716121514020706042121112311330250ebeb89ecf9f8edfdf601950155014c786867676879feb0feb0fe6baeae04b2febffefcfeb6eadfdee80123617465fef8a7a9fef7657461026d0104ffff00bc000005f6076d1226002f0000100700e805350175ffff0066ffe30666076b122600300000100700e9054e0175ffff0066ffe30666076b122600300000100700e7054e0175ffff0066ffe30666076b122600300000100700ea054e0175ffff0066ffe30666076d122600300000110700e8056701750010b40f332215072b400540224f33025d31ffff0066ffe30666076b122600300000110700e6056601750024b40f1e1b15072b4019a01baf1e801b8f1e701b7f1e501b5f1e201b2f1e001b0f1e0c5d3100010100002905b404db000b002f401c0a080706040201000805030b090c0b0a09070504030108020008060c10d43ccc321739310010d43ccc32173930090207010127010137010105b4fe4e01b2a8fe4efe4ea801b2fe4ea801b201b20433fe4efe50a801b0fe50a801b001b2a8fe4e01b20003002dffb60696061f00090013002b00e8403e1d1f1a0d2b2c130a09000403201a0d2914032a261e1a03ae260dae1a9c26982c2b2c2a141710201e23130a090004062917101d061f062d2337102d172b2c10fcecfcecc01239111239121739113939111239391139310010e4f4ec10ee10c010c0123939111239121739113911123939304070002d1700190a102d2a15271d26212f2d3915371d362139293f2d471d5915561c5421592859296a156519671c65216a256a281918181724271d2929361d38294b14461d452049295a145e15531c561d5620542156225b286a0965136a146c15611c662063216b2878099909980aaa091e5d015d0116163332123534262727262623220215141617012626351000213216173717071616151000212226270727025c348353b1c20f104d338252b0c20e0efeea4a4a019901679af866c771c94d4cfe68fe9899ff66ca7101733e3b0104eb447531933a39fefcec40712efeea64fa97016b019c4b4dc773c763ff9afe96fe644f4fcb71ffff00bcffe305c3076b122600360000100700e905270175ffff00bcffe305c3076b122600360000100700e705270175ffff00bcffe305c3076b122600360000110700ea054001750006b11605103c31ffff00bcffe305c3076b122600360000110700e6054001750020b409181501072b4015a015af1890159f1870157f1860156f1830153f180a5d31ffffffec000005df076b1226003a0000110700e704cd0175000d400970096f095f090f09045d3100000200bc0000058905d5000c0015008c40180eae000dae05038d01150f0c0600122d090d04001602031610fcec3232d4ec113939393931002fe4d4ecd4ec30004bb009544bb00c545b4bb00e545b4bb013545b4bb014545b58bd0016ffc000010016001600403811373859402c001701000100020003000430013002300330045001500250035004a001a002a003a004b001b002b003b004145d015d01112111211133200415140421031133323635342623023dfe7f0181fe011d0131fecffee3fed5707a7a700102fefe05d5fefcfdebeafd02bafe5d6d63656e00000100acffe3056806140030006a40342e28220d07050e210600042b179f181b9f142b9f03a314982f221721180328250d0e1e060a61252e2861065f1e0d112e0d00103110fcecd4ecf4ec10ddee11123939111217393931002fe4feee10fed5ee121739173930400d001700182f324f3270329f3206015d13342421200415150606151416171716161514062322262735161633323635342627272626353436372626232206151121ac010e01110106010c9790315d45746be5e7418a4a387336485837624658548b9101605b6566fe9a045adedce0da470a4e4a2539342540a975bdbc1918f41b1c48392f44372731875a749e3255596e6dfbb400ffff0058ffe304c506661226004200001007004100ba0000ffff0058ffe304c506661226004200001007007400ba0000ffff0058ffe304c50666122600420000100700c900ba0000ffff0058ffe304c50639122600420000110700cc00ba00000008b40b3f301f072b31ffff0058ffe304c506311226004200001007006800ba0000ffff0058ffe304c5071b122600420000110700cb00ba00000011400d802680324f264f323f263f32065d310000030058ffe30800047b00060011003e00cc4042383e36101f1e0007d23600d81f27cc26d4230d9f36cf2d2a12cc3ecb3b039f1fd7181b15ca302a983f07100a06002d182036100a26000d1e37100d200a0d12333b3f10fcc4ecd4fc3cd4ecc41112391139391239111239310010e432f43cc4e4fc3cf4ec10c4e6fe3cf4ee10ee10ee1139113911123930404e3e123e133f404d124d134f405e125e135f406e126e136f407f408d128d139d129d139040ad12ad13bd12bd1316323d303e423d403e523d503e623d603e833d803e923d903ea43da03eb23db03e105d015d013426232206070522061514163332363535013636333216173636332000111521161633323637110606232224270606232226353424213335342623220607068f7760678010fde170715b51658afd5e77df6196d9474dcc7a0109013dfcba0e9b8d71ed7d7fff7eb3fef74865df8bc2e2010f0122d3868e73c65502aa667d756eb24c4a444d916d29024a1c1d4d4f4d4ffec2fef6667e7e4344feec30316b646b64c5a8c5b81c554f2e2e00ffff0058fe6f0435047b1226004400001007007800b80000ffff0058ffe3050a06661226004600001007004100d90000ffff0058ffe3050a06661226004600001007007400d90000ffff0058ffe3050a0666122600460000100700c900d90000ffff0058ffe3050a06311226004600001107006800d9000000094005701c7020025d3100ffffffd5000002120666122600c0000011070041ff7700000009400570044004025d3100ffff00ac000003190666122600c0000011070074ff770000000740037004015d3100ffffffe5000002d70666122600c00000110700c9ff5e0000000bb408200100001049633a3100ffff0023000002990631122600c0000011070068ff5e00000019b4010b0600072b4bb0105158bb000b00400006ffc0383859310000020058ffe305270614000e002800f54059262728272524252828272223221f201f2120201f222120031f35280f281c1d021e350f0f2825282726252221201f08231e030f2303a11b09a115981b23a3290f272603120c20212303182825221f041e060c42120642183b2910fcecd4ec1139173912173911121739310010ecc4f4ec10ee12391239121739304b5358071005ed1739071005ed173207100ec9071008c9071008c907100ec95922014bb00f544bb010545b58bd00290040000100290029ffc0381137385940366621012f2a371f36223f2a4f2a6f046f056f066f076f086f166f176f186f196f1a7f047f057f067f077f087f167f177f187f197f1a195d005d01262623220615141633323635342613161215100021200011340021321617270527252721172517050398376c34757f8272757c0da3756afebbfedffedefeb9012d01082e4e24befe8b250133bc01606f017823fec502e71b1b857994a8aba12d5c019488feff94feecfec801380114e701090d0edb778161ca7472816000ffff00ac0000051206391226004f0000100700cc00f20000ffff0058ffe3052706661226005000001007004100d70000ffff0058ffe3052706661226005000001007007400d70000ffff0058ffe305270666122600500000110700c900bf00000006b11c0c103c31ffff0058ffe305270639122600500000110700cc00be00000008b409312203072b31ffff0058ffe3052706311226005000001107006800be00000008b4091e1b03072b31000300d9005605db04ae00030007000b0030bc000401170006000201174011000aa70608a60c097a05017b087a04000c10d43cecfc3cec310010f4c4fcd4ec10ee3001211121112111210521152102c10133fecd0133fecdfe180502fafe018bfecb0458fecb81ec0003004effa2052904c100090013002b00b8403e1f1d1a130a0900040314292b0d201a032a261e1a0da12603a11aca26982b2b2c171e2023102a1417130a090004061d23102917061f1042234c0642173b2c10fcecfcecc01112391112391217391139391112393911123931002fe4f4ec10ee10c010c0111239111239391217391139393040403a00350a3b15371d352138293f2d4900460a4b15471d442148295b15561d5421552869006b15661d6521652816351d3a29451d4a29551d5e28690a651d6d28095d015d012626232206151416171716163332363534262701262635100021321617371707161615100021222627072703581d4b2f777d0707481f4f30757c0707fd3b4344014701226ab34b936d8d4645febbfedf6cb64d947003441c1baba129411b8b1e1eaba12b431dfde44ec87b011401382c2c9e659550ca7efeecfec82d2d9b5effff00a0ffe3050606661226005600001107004100f2000000074003401a015d3100ffff00a0ffe3050606661226005600001007007400f20000ffff00a0ffe305060666122600560000110700c900d40000000bb41e201101011049633a3100ffff00a0ffe3050606311226005600001107006800d400000008b410201d02072b31ffff0019fe46051206661226005a000010070074009c0000000200acfe56055e06140010001c003b401d11a105d00817a100d00e9808ca01de03a31d1a420b401404000d02101d10fcec3232f4ec310010ece4e4f4e4ec10e6ee30b44f1e601e02015d25112111211136363332001110002322261322061514163332363534260212fe9a01664ab475cf010afef6cf75b4a4737b7b73737979a2fdb407befda8625dfeb7fefdfefdfeb75d0337a99f9fa9a8a0a0a800ffff0019fe46051206311226005a000010070068009c0000000100ac0000021204600003001eb700df02010d00100410fcec31002fec304009500560057005800504015d13211121ac0166fe9a0460fba00000020066fffe08c105d70008001f0050402217131d090dc00fbe0b00c0098d1107c0130701140904100c16000a0e12042d1a2b2010fcecd4c4c4d4ec32123939393931002fec32f4ec32f4ec10c010c030400b002110213f214f215f2105015d0123200415140421330321112111211121112111212206232000111000213216049c69fedffee2011f0120695a0468fd730266fd9a02a4fb810d2f0cfe46fe2601da01ba0b3004b2e2e4e5e404b2feddfeeafeddfeaafedd0201850169016801830200030058ffe3085e047b00060027003300744032221f0316100c0700d80810cc0fd40c9f2ea11328a108d7039f251fca19139834060016223109000d0f07310d092b421c3b3410fcecd4fcd4c4ec111239391239310010e432f43cece4ec10eefef4ee10ee391112391112393040142f353f354f354f355f356f356f357f35084622015d015d0134262322060705152116163332363711060423222627060623200011100021321617363633200025220615141633323635342606ee77606882100341fcbb0d9c8c71ed7d7eff007ea5d64852d582fedefeb90147012286ce5152c78701160142fa63777d7d77757c7c02aa667d756e77667e7e4344feec303151575454013801140114013852565751fec63aaba1a1ababa1a1ab00ffff0093ffe3052d076b122600340000100700eb04c90175ffff006affe304620666102700cd045c0000120600540000ffffffec000005df076b1226003a0000110700e604e501750008b4050f0c08072b31ffff005c00000571076b1226003b0000100700eb04cf0175ffff005c0000044606661226005b0000100600ca54000001ff8bfe56038d0614001b00694011100d130e021b07000709050d154517131c10dc4bb00d544bb00e545b58b90013004038593cecfc3cc4c4123939c4123939310040170a13140f9f0dda1c1805011408a106019f00a31606b31c10e432fcec10ee3212393910f4ec1139393001400580078008025d01152322061515211121111406232135333236351123113335343633038dc64c3c0132feced4cefeeec64c3cb2b2d4ce0614eb38434eff00fc5cbcaaeb384303a401004ebcaa000001008704ee0379066600060036400b040502c600c5070402060710d4cc39310010f4ec323930004bb009544bb00e545b58bd0007ffc000010007000700403811373859013301232707230187f20100b2c7c7b20666fe88e1e10001008704ee0379066600060036400b0300c60401c5070305010710d4cc39310010f43cec3930004bb009544bb00e545b58bd0007ffc000010007000700403811373859010133173733010187ff00b2c7c7b2ff0004ee0178e3e3fe8800000200e304e1031d071b000b00170043bd000301180015011d00090118400a0f180683123a00830c1810d4ecfcec310010d4ecfcec30004bb009544bb00e545b58bd0018ffc000010018001800403811373859011416333236353426232206073436333216151406232226017d4d36374c4d36374c9aa77676a7a77676a705fe374c4d36364d4d3676a7a77676a7a700000100a4051b035c0639001e00c9401417111003140d080100031c051918140d0a090514bc011c001c011b0005011c400f0dc51f110110000817801908800a1f10d4ecd4ec1139393939310010f4ecfcec12393911123939111217391112173930004bb009544bb00e545b58bd001fffc00001001f001f00403811373859405409000901090209030c0c0c0d0c0e0c0f0c100c110c120c130c140c150f160f170f180f190f1a091e1a001a011a021a031a0c1a0d1a0e1b0f1b101b111b121b131b141b151f161f171f181f191f1a1a1e28150b015d015d0127262726232206151523343633321617171616333236353533140623222602023704062f1924268b675d2449293d16250f24288b675d244305542502041f3e3b0888941b1e2b0f10403908889418fffffc8504eeff770666100700cafbfe00000001006e01b0039202b200030013b900020115b400aa0401002fc6310010f4ec30132111216e0324fcdc02b2fefe0001006e01b0079202b200030013b900020115b400aa0401002fcc310010f4ec30132111216e0724f8dc02b2fefe000100d30358028b05d50005001bb9000001164009038d0603040011010610dcfcd4cc310010f4ec300121111333030227feace3d5640358011d0160fea0000100810358023905d50005001bb9000301164009008d0603040111000610dcecd4cc310010f4ec30132111032313e50154e3d56405d5fee3fea001600000010093ff06024c01830005001bb900030116400900a80603040111000610dcecd4cc310010fcec30132111032313f80154e6d3650183fee3fea0016000000200d30358048505d50005000b002bba000600000116401009038d0c0304001101090a010611070c10dcfcccd4cc10fed4ce310010f43cec32300121111333030121111333030421feace3d564fe06feace3d5640358011b0162fe9efee5011d0160fea000000200bc0358046f05d50005000b002bba000900030116401006008d0c090a0711060103040111000c10dcecd4cc10dceed4ce310010f43cec323001211103231301211103231301210154e4d56501fa0154e4d56505d5fee3fea00160011dfee1fea2015e0000020093ff06044601830005000b002bba00090003011640100600a80c090a0711060103040111000c10dcecd4cc10dceed4ce310010fc3cec3230132111032313012111032313f80154e6d36501fa0154e4d5650183fee3fea00160011dfee1fea2015e00010035ff3b03c305d5000b002a40160804e50206e3008d0a02e40c0357050156095707000c10d43ce4fc3ce4310010e432f4ec10ee32300121112115211121112135210156014a0123feddfeb6fedf012105d5fe83eefbd1042fee00010033ff3b03c305d50013003f40211004e5020c08e50e060ae3008d1202e4140d14110703570905015611570f0b001410d43c3ce4fc3c3ce432111239310010e432f4fcd43cec3210ee323001211121152111211521112111213521112135210156014a0123fedd0123feddfeb6fedd0123fedf012105d5fe83eefe3ceefe83017dee01c4ee0000010127019103f6046000170012b712e906180c5d001810d4ec310010d4ec30013436373636333216171616151406070606232226272626012735333582494983323435363333834a498233323602fa4a8232333536323481494a833333363633338300000300a20000075e018300030007000b00234011080400a80a06020102000902080502040c10dcfcd4fcd4ec31002f3c3cec32323001211121012111210121112105f60168fe98faac0168fe9802aa0168fe980183fe7d0183fe7d0183fe7d0000070042ffe30b5605f0000b00170023002f0033003f004b007c4043330b323231310b3030332540009d0c1e9d2a99189d2446069d340c993a30129832249c4c33494331211b09080f0903081543083d2108273d09490815371b0827092d4c10dce4ecd4ccece410ee10ee10eef6ee111239111239310010e432f43c3ce432ec3210eef6ee10ee32304b5358071005ed071005ed59220122061514163332363534262732161514062322263534360122061514163332363534262732161514062322263534360123013303321615140623222635343617220615141633323635342609c7484e4e48474c4c47bad5d6b9bad8d7f8c5484e4e48484d4e47bad5d5babad5d50187dd03a5de11bad6d6babad7d7ba474e4d48484c4d02687b72737b7b73727ba8d8bdbddbdbbdbcd902387c72737d7d73727ca8d9bdbddadabdbdd9f9f3060dfd20d8bdbddbdbbdbcd9a87b72737b7b73727b000001009e0089028b04270006001fbc00020004011300000112b60702030079050710d4ec3239310010f4ec393001150505150135028bfedb0125fe130427f2ddddf20171ba00000100c1008902ae04270006001fbc00050003011300000112b60705017903000710d43cec39310010f4ec393013011501352525c101edfe130124fedc0427fe8dbafe8ff2dddd000001fe68ffe302ee05f00003002b401300350102010235030003250098029c0403010410d4cc310010e4e4304b5358071005ed071005ed592207230133b8e003a6e01d060d0000020038029c032e05df0003000f00000130033303303311331523152335213501bfefef12f88989e6fe79051cfebd0206fdfa9ba2a2a8000001ffd9ffe3050805f000310072403b181c15002e032a06f728081f11f70f312eae03191cae159c0398210f322a282203252129201108320f090c2b1f2912060c20292516100718000c3210d4c432c432fcc4c4123939123939123939113939111239111739310010c432e4f4fcc410fec410ee32dd3cee3211123911123930250606232000272337332626353436372337333600213216171126262322060721072106061514161721072116163332363705085fcf70fefafe994bd9586201010101ba58814d0165010670cf5f51b8637fb32d021b56fe130201010101ad59fed532af7e63b5545237380105f5c30e1f1c1d200fc3f601023837fecb4e4f7b76c31024240d1f11c37a7a4f4f00000201270393065205d5000c00140076403e020607060100010707060102010809080009090825010709060e0007100a04120eee0d02008d150807020100050905136a1105690309690b0d6a11690f1510d4ece4d4ecd4ec10e411121739310010f43c3cec32d43c3cc4111239391139304b5358071005c9071008c9071008c9071005c9592201173733112311032303112311231523112311233504817777e3aa894c89ac71aeacac05d5e3e3fdbe01b5ff000100fe4b02428ffe4d01b38f00000100270000068d0614002700464013001b090d160e2918147f1c060d21451f23542810fc3cecec32f43cccccccfc3ccc31004011181c20a12110029f0d27a3150721b31a1e2f3ce43232f43cec3210ec32323001152322070615152135343736332115232207061515211121112111211121112311333534373633038dc64c1e1e019a6666d60112c64c1e1e0132fecefe9afe66fe9ab2b26666d60614eb1b1c444e4eb75758eb1b1c444eff00fca00360fca0036001004eb757580002002b00000542061400030019005e4013061909040d000d0b017f0f090d13451511541a10fc3cecec32f43cfc3ccc11393931004013160902120ea102dd0a059f0400a3140ab3100c2f3ce432fc3cec10edee32123939304011f01bc01bb01b801b801b701b601b401b08015d012111210315232206151521112111211121112311333534363303d90169fe974ac64b3a02fefe97fe6bfe97b0b0ccd60614fedc0124eb37444efba00360fca0036001004eb7af00000100270000054206140015004040110500080a030d017f0c080d1045120e541610fc3cecec32f4fccc113939310040101308040f0ba109049f00a31109b30d022f3ce432fcec10ee321239393001211121112122061515211121112111231133353436027b02c7fe97feee4c3c0119fee7fe9ab2b2cc0614f9ec052937444eff00fca0036001004eb7af0000020027000008400614002a002e005640190e192b0d3010162c7f001e090d1a147f1f060d24452226542f10fc3cecec32f43cfc3cccf43cecfc3ccc310040151a1f23a12edd2410029f2b0d2aa3150724b3181d212f3c3ce43232f43c3cec3210ecec3232300115232207061515213534373633211523220706151521112111211123211121112111231133353437363321211121038dc64c1e1e019a6666d60112c64b1d1d02fefe97fe6b03fe9afe66fe9ab2b26666d6045c0169fe970614eb1b1c444e4eb75758eb1b1c444efba00360fca00360fca0036001004eb75758fedc000100270000084206140029004d401718110d2b100e7f001d090d1a167f1e060d23452125542a10fc3cecec32f43cfc3cccf4ecfccc310040121a1e22a12312029f0d29a3170723b3101c202f3c3ce43232f43cec3210ec323230011523220706151521353437363321112111212207061515211121112111211121112311333534373633038dc64c1e1e019a6666d602c7fe97feee4c1e1e0119fee7fe9afe66fe9ab2b26666d60614eb1b1c444e4eb75758f9ec05291b1c444eff00fca00360fca0036001004eb75758000002fcc50500ff3b05f600030007001c400d0400f10602080512040112000810d4fcd4ec310010d43cec32300133152325331523fcc5ebeb018bebeb05f6f6f6f6000001fd6d04eeff4e05f600030038b500020401030410d4c4310010d4c430004bb00c5458bd0004ffc000010004000400403811373859400d0f000f011f001f012f002f01065d01210123fe33011bfee3c405f6fef8000001fca404eeff5c05f8002300c3400b1413171008010003091a10bb011c00050017011c4013210924140113001a0d0a081b1a801e08800a2410d4ecd4ecc01112391239393939310010d43cecd4ec321217391112393930004bb00c5458bd0024ffc000010024002400403811373859405c09000901090209030b0f0b100b110b120b1309140b160c170c180f190f1a0f1b0f1c0f1d0f1e0f1f09231a001a011a021a031b0f1b101b111b121b131b141b151b161b171b181f191f1a1f1b1f1c1f1d1f1e1f1f1a232b060e160e025d015d012726272623220615152334363534363332161717161633323635331406151406232226fe023803072d1c20288b026b57254a273b15271025278b026b572646051f2302041a3c32060514056a821918270e0f3c390614056a81160001fcb204eefe9305f600030038b500010401030410d4c4310010d4c430004bb00c5458bd0004ffc000010004000400403811373859400d0f000f031f001f032f002f03065d01132301fdcdc6c4fee305f6fef801080001fc8704eeff7905f600060045400904000502070402060710d4c439310010d43cc43930004bb00c5458bd0007ffc00001000700070040381137385940130f000f010f041f001f011f042f002f012f04095d01211323270723fd660134dfb2c7c7b205f6fef8a1a1000001fc8704eeff7905f60006004b400903040100070305010710d4c439310010d4c4323930004bb00c5458bd0007ffc00001000700070040381137385940190f010f020f040f051f011f021f041f052f012f022f042f050c5d01033317373303fd66dfb2c7c7b2df04ee0108a2a2fef8000000000007005a00030001040900000130000000030001040900010016013000030001040900020008014600030001040900030020014e00030001040900040020014e00030001040900050018016e0003000104090006001e01860043006f0070007900720069006700680074002000280063002900200032003000300033002000620079002000420069007400730074007200650061006d002c00200049006e0063002e00200041006c006c0020005200690067006800740073002000520065007300650072007600650064002e000a0043006f00700079007200690067006800740020002800630029002000320030003000360020006200790020005400610076006d006a006f006e00670020004200610068002e00200041006c006c0020005200690067006800740073002000520065007300650072007600650064002e000a00440065006a0061005600750020006300680061006e006700650073002000610072006500200069006e0020007000750062006c0069006300200064006f006d00610069006e000a00440065006a006100560075002000530061006e00730042006f006c006400440065006a006100560075002000530061006e007300200042006f006c006400560065007200730069006f006e00200032002e0033003700440065006a00610056007500530061006e0073002d0042006f006c006400000003000000000000ffd8005a00000000000000000000000000000000000000000000000200080002ffff000300010000000c00000000000000020006000100bf000100c100c9000100cc00cc000100ce00dc000100df00e0000100e100e5000200010000000a002e003c000244464c54000e6c61746e0018000400000000ffff0000000400000000ffff0001000000016b65726e000800000001000000010004000200000001000800020a90000400000b100c220020002a0000000000000000000000000000000000000000fed30000ff6bffa4ff59fed3000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000002600000026002600000000000000000000ff61ffc1ff75ffa40000ff3c000000000000000000000000000000000000ffb70000ffb70000000000000000000000000000000000000000ff440072ff440072000000000000000000000000000000000000000000000000ffadff900000ff900000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000002f00000000000000000000000000260000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000004b0000004b0000000000000026000000000000000000000000000000000000000000000000ff6b00000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000ffdc0000ffdc0000feb7ffc1fed3ff90ff150000000000000000000000000000000000000000ff880000ffad00000000ffadff7d0000ff9a00000000ff9000000000ff88ff88ffadffadffadff9a0000ffad0026fead0000fead0000000000000000000000000000000000000000ffdc0000000000000000ffd30000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000ff4e000000000000ffa40000ffa400000000ffdc000000000000000000000000ffdc00000000ffdc00000000ffdc00000000ff7d0000ffc900000000ffdcffdcffdcffdcff9affdc000000260000002600000000000000000000000000000000ffb70000feadffb7fee6ff610000fec100000000000000000000000000000000000000000000ff750000ffb7000000000000000000000000ffb70000fe290000fe1500000000ffd30026ffd30000ffc9000000000000000000000000ffc90000ffb7ffb7000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000fe88ffdcfe880000ff440000000000000000000000000000000000000000ffc9000000000000000000000000ffdc000000000000002600000000ffc9ffc90000000000000000000000000039fe610026fe610000000000260000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000002600000026000000000000000000000000ffa40000000000000000ff9000000000000000000000000000000000000000000000ffa400000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000ffa4000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000fedcfed3fec9ff90ff610000000000000000002f00000000000000000000fef8fef0fef000000000fef0ff1ffef0ff1f0000ff1fff0d00000000ff5cff3cff2cff40ff61ff3d0000ff610000fef80000fef800000000000000000000ffc10000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000fef8ff6bfef8ffa4ff7500000000ffdc0000000000000000000000000000ff900000ff90ffdc0000ff9000000000ffb70000000000000000ffdcff90ff90ff90ff90ff90ffb7ffdcff900000ff1f0000ff440000ff59ffa4ff59ffc1ffa40000000000000000000000000000000000000000ffb70000ffb700000000ffb7ffdc0000000000000000000000000000ffb7ffb7ffb7ffb7ffb700000000ffb7000000000000000000000000ff59000000000000ffb70000ffb7000000000000000000000000000000000000ffc90000000000000000000000000000000000000000ffb700000000ffc9000000000000ffb7000000000026000000260000feadfed3feadff4eff3cffb70000ffb70000000000000000000000000000ff440000ff4400000000ff4400000000ff6b0000000000000000ffdcff44ff44ff44ff44ff44ff6bffa4ff440000fe880000fed300000000ffdc000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000ffc1000000000000000000000000000000000000000000000000000000000000ff90ffdcff900000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000008d000000560000000000000000000000000000000000000000000000000000000000000000000000000000ffc900000000ffc90000000000000000000000000000000000000000ffc9ffc9ffd300000000ffc900000000000000000000fed30000fedc000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000560000002600000000ff590000ff59000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000ff7d0000ff7d000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000ff610000ff44000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000ffd30026ffd30000ffdc000000000000000000000000ffdc0000ffb7ffdc0000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000ff150000ffa40000000000000000002600000000004b000000000000000000000000000000000000000000000000fef800000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000fe610000fee6ff290000fe9a0000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000fef80000ffa400000000000000000000000000000026000000000000000000000000000000000000000000000000fed300000000000000000000000000000000000000000000000000000001003e000e002200230024002500270028002c002d0030003100320033003400350036003700380039003a003b00420047004c005300570058005a008000810082008300840086008700900092009300940095009600980099009a009b009c009d00a000a100a200a300a400a500bd00bf00c300c500c600d000d200d300d50002002d002200220001002300230002002400240003002500250004002700270005002800280006002c002c0007002d002d000800300030000900310031000a00320032000b00330033000c00340034000d00350035000e00360036000f003700370010003800380011003900390012003a003a0013003b003b0014004200420015004700470016004c004c001700530053001800570057001900580058001a005a005a001b00800084000100860086001400870087000300900090000400920096000900980098001c0099009c000f009d009d001300a000a5001500bd00bd001b00bf00bf001b00c300c3000d00c500c5001300c600c6001400d000d0001d00d200d2001e00d300d3001f00d500d5001e0002003c000d000d0001000e000e0002000f000f0003001b001c0004002200220005002400240006002b002b000700300030000800340034000900350035000a00360036000b00370037000c00380038000d00390039000e003a003a000f004200420010004400440011004600460012004a004a0013004d004d001400500050001500530053001600540054001700560056001800570057001900580058001a005a005a001b00800084000500860086001c00870087000600920096000800980098001d0099009c000b009d009d000f00a000a0001e00a100a1001000a200a5001e00a600a6001f00a700a7001100a800a8002000a900a9001200aa00ab002000b200b2002100b300b3001500b400b6002100b800b8002200b900b9002300ba00ba001800bb00bc002300bd00bd001b00bf00bf001b00c100c1002400c200c2002500c300c3000900c400c4001700c500c5000f00d100d1002600d200d2002700d400d4002800d500d50029000000010000000a009e00ac001444464c54007a61726162009061726d6e009062726169009063616e7300906368657200906379726c009067656f7200906772656b009068616e6900906865627200906b616e6100906c616f2000906c61746e00846d61746800906e6b6f2000906f67616d009072756e72009074666e670090746861690090000400000000ffff0000000400000000ffff000100000000000000016c696761000800000001000000010004000400000001000800010036000100080005000c0014001c0022002800e500030047004d00e400030047004a00e30002004d00e20002004a00e100020047000100010047>\nendstream"];
  const widths=[objects[2],objects[3]].map(font=>font.match(/\/Widths \[([^\]]+)\]/)[1].trim().split(/\s+/).map(Number));
  const codesFor=value=>Array.from(printable(value),c=>c.charCodeAt(0)<=255?c.charCodeAt(0):63);
  const textWidth=(value,size,bold=false)=>codesFor(value).reduce((sum,code)=>sum+(widths[bold?1:0][code-32]||0),0)*size/1000;
  function wrap(value,maxWidth,size=8.5){
    const result=[];let current='';
    for(const word of printable(value).replace(/\s+/g,' ').trim().split(' ')){
      if(!word)continue;
      if(current&&textWidth(current+' '+word,size)>maxWidth){result.push(current);current='';}
      if(textWidth(word,size)<=maxWidth){current+=(current?' ':'')+word;continue;}
      for(const character of word){
        if(current&&textWidth(current+character,size)>maxWidth){result.push(current);current='';}
        current+=character;
      }
    }
    if(current)result.push(current);
    return result.length?result:['-'];
  }
  let commands=[];
  function text(value,x,y,size=10,bold=false,color=navy,align='left'){
    const codes=codesFor(value),width=textWidth(value,size,bold);
    if(align==='right')x-=width;
    else if(align==='center')x-=width/2;
    const hex=codes.map(code=>code.toString(16).padStart(2,'0')).join('');
    commands.push(`BT /${bold?'F2':'F1'} ${size} Tf ${rgb(color)} rg 1 0 0 1 ${x.toFixed(2)} ${y.toFixed(2)} Tm <${hex}> Tj ET`);
  }
  const box=(x,y,width,height,color)=>commands.push(`${rgb(color)} rg ${x} ${y} ${width} ${height} re f`);
  const rule=(x1,y1,x2,y2,color=line,width=.5)=>commands.push(`${rgb(color)} RG ${width} w ${x1} ${y1} m ${x2} ${y2} l S`);
  // L'icône du lanceur LCMC est intégrée une seule fois pour toutes les pages du relevé.
  let logoObject=0;
  function drawHoursLogo(x,y,size){
    if(!logoObject){
      const jpeg='ffd8ffe000104a46494600010100000100010000ffdb00430002020202020102020202030202030306040303030307050504060807090808070808090a0d0b090a0c0a08080b0f0b0c0d0e0e0f0e090b1011100e110d0e0e0effdb004301020303030303070404070e0908090e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0effc000110800c000c003011100021101031101ffc4001e0000000603010100000000000000000000020304070809010506000affc400551000010205020305040408060e0b010000010203000405061107120821311341516171091422321542528116233362728291a12534435392b117244563647396a2b2b5c1d1d2d30a192638547583b3b4c2f0e1ffc4001d010000070101010000000000000000000001020304050607000809ffc4004711000103030104060803040707050000000100020304051121061231411351617191a107223281b1c1d1f0144252166282920815233472e1f12435435383b2c2184463a2d2ffda000c03010002110311003f00bfc8e5cb83d47d4db1b4974ba76f1d41b8a56dca14b0c76afab2b7d782434d207c4e38707084827913d01312345415771a8105330b9c7cbb49e43b4a695153052446499d803ef454c5ad9ed40bfee2a94e52344e8ccd89420a296eb55365b9aa93e3b941b56e659cfd921c3d0ee1d2376b56c151c203ebddd23bf48d1a3dfc4f9772cdab769aa243bb4a374759d4fd079aafbbab58f562fba83afde3a91725c65ceadced65e5b491e096f76c48f20008d329ed96ea400410b5bdcd19f1e2a993d655cfac9213de4a6e0ad6e4c296b515ac9e6a51c93127c1303c1189e906491467f2a3d20bcd14a393d20e1245017f9457ac2678a11c1189f95500171e08e4fca2140922863a27d639151e9ea23910a509ebf7c0a6e51c8ea20e92294772604248a50d75541d2452e6bbbd60c136725c3e41eb064d5ded23d95290e25685142874293822040078a4dc48e09cab5b55b532cc9b69eb56feafd08a0f26e52aaea1b3e4a46edaa1e4411119516ab6d60c5442d777b467c78a7705cee348ecc1339bdc4e3c3829c9a45ed12bde875294a66ae5299bc68a484b955a7b2896a8323ed140c34ee3c3083dfb8f48cbeefe8fa8a6697db9dd1bbf49d5a7dfc479f72d26d7b79590b832bdbd237f50d1c3ddc0f977ab63b0b50aced4dd3a94baac8ae4bd768cff002ed19242da58eadb8838536b19194a803cc1e8418f3fd75beb2db5069ea985ae1e7da0f023b42dd286be92e34e27a678734f97611c41ec2bb388d522b83d4ed48b5b493432e1d41bca77dca8348962ebbb705c7d67936cb63eb2d6a294a4789e7819312341435171ab6534032e71f0eb27b07129ad4d4454b03a690e00fbc2f985e20f884bdf889d6f9abaaeb9a5cb5299529ba1509a74aa5a96c13c9091cb72ce015b846544770094a7d6d66b352596904308c93ed3b9b8fd3a872efd561f70af9ee13f49270e43901f7c4a61c1c67be2c0a251a9577c7688842c8580ace63b440414725431d63b2124421ef1b8182e9c51708e0e236f581de0932d282a524a89cf5829210869c2125c4e0c0021016946a5d4e20dbc110b0a187460620778226e94a50e24807303909320a501c4e7af9c0e4240b4a390e0dc20c084939a5280b048106c8489694a9a500a3ce0f909120a58dad214067be0c084ddc0a5a1c1b441d352d3947a56018105245b94b10b1b730a0c26c4216e191c8c7128309e8d10d73bbf42f5825ee5b69e5cc539d525158a3b8e112f51641e6950ee58c9285e32927bc1524d66f765a3be5218271870f65dcda7e9d639f7e0a9fb35deaecb562684e41f69bc9c3ebd4797885f43da7b7edb9a9da3942be2d49bf7ba2d525c38deec071950e4b69c1dcb42814a8788e591831e3eafa1a8b6d5be96718734f8f511d846a17aca86b69ee348ca980e5ae1e1d60f68e0552b7b50b5b66ae1e2028da25489b50a15b0ca27ab4da15f0bf3ef23736950efec995248f37960f411bb6c15ac4146eaf78f5a4d1bd8d1c7c4fc02cfb696b0c938a669d1ba9ef3f41f15550a2477623602551805ecf3eb0912830825781d6132ec210dcaf07083d609be84b51c97323af381de093dd420e1273982ef20dd590e823c20a5c837560bf804673043200b831603c36f5c425d2a36e2c899c0eb05e9820e8d0933595e09e5dd1dd30453125cd4ca71d707d6166ca0a6ae8ca5697811d710b6fe520589421de43273e907de481623d331838cc1c3d2463296b2e82339e5070e4d9edc25897139eb885379372d295a1ef3e5070e4ddcc4ad2e640ee85039372d4a50e90441f2912d4b5a7138e706ded1357b4a3fb56fc3f7406523bae5645ecedd60768badb55d22a94d1347b85a5ce5250b572667594656948fef8d2493e6ca7c4c633e902d4d9e8db7060f5a3d1ddad274f03f12b60d83b9be0ac750487d59356f63871f11f00aab3592ef76fce2cb526f17de2e9abdc93934d9cf24b6a795d9a479251b523c808d1ed94c292dd0c03f2b40f7e35f34b564a67aa9243cc9f8a6cd4463ac4a1c613319ca4ea56091dd0d89012a06503783d4c224847c61637655cba4244eabb0bdda63a182976176ee50d2f61273df042fc202c582f0c6738841d28010ee2ee34fb4c7517562ed5d174ead1a85d33ad91ef0b966c2589507bde794436d0fd250f2cc51b6836b2c3b33486aeed52c859d6e3827b1a38b8f60054c515b2aeb9fb9030b8a9f563fb34aee9f926a7351f51e9f6e276ee7a428124a9f75b1e0a7dc286c1f40a11e36da0fe93b62a5798acd46fa83c9cf22369ee1873cf805a651ec24ef01d53206f671fbf34e22b833e0fad82656ecd669a54e8e4b13b7bd364540fe82519119a3fd3e7a4faff5e86d6d0dec8a67f9e405608f63ec71e92cc73de0230703dc2d5dc8ec6c4d5ca92e70fc829f75d3ea793fa1b327d32219ff00ea0bd255b5dbd70b747bbfbd1cb1f99384a9d8cb24fa4529cf783f24c66a1fb3c353ada95999ed3eba29d7f4bb60a853a6dafa367c8f04ee529a59fd74e6361d9afe933b3b5cf6c579a77d293f981e923f7e00781fc25562bfd1fd646d2ea57090781fa79a82d58a7d72d4bba6edeba68d3b6f576515b66642a32ca65e6cf71295771ee2391ee263da567da0b65e69195741336589dc1cd21c0fbc73eb1c4730b24acb6d4524a6395a5a475a0b5325439459fa76e1423a2395b06c29601c420eac6379a27447825880e24e3071076574679a41f03ba9284ba41c11122c9d8ee6993a2212b6dde83ba1d87029a398b60dbbcc030b0726ae625a9701c0cc281c1342d295b6e0046614053773494a7b5478881ca4370a7034a2eb5d99c4dd817532f764697704a4c387c5b4bc9de93e451b81f2311374a76d65b6680fe66b87bf1a79a95b64cea4b84338fcae07dd9d7c94475be5c754b5e54b5125473d49873bc02d0f75014e03e4200bb4421b8442d7f01c186ce2956b7549b79ef3ca1be52b8460583eb0194421794ac9e50992b822d4eede59e50ce490346a940dca9edc2af0673bab54a97d4ad507dfb674a9b05e94612e761335b423254b0b3f909618397baab076606563c71e957d3552ec83dd69b4013d79d31c5b16786f63da7f5307f16381d2ec3b30fae1f88a8f5631e253bbab7c7de9fe93dbc74af851b3e8f53629b967e9af772dd165563912c36921738bc8e6ead4124f3cb9d63ce5b3fe89b6af6f6b7faeb6c6a1e0bf5ddcff00698eafd3137a9ad19eb00abed55eadf678ba0a368d156edfbabdad7ab93ceccea36a6576bcc3849fa3913865a45b1e0996676b607aa49f38f68ecf7a30d97d9f8c7e0e918d70fcc46f38f7b9d9779accab3692b2a5c41768a4bf031c32e946b9d5f5c59d43a43f3c2dcb344dd23dd66952e589970ba3b62518dea4f643095653cce41896bf136ce8c43a64ea9d5a89ad6bcc84e9daa04536912b374d969c69a4b2f942561c686c5038ce411cc459e1b7c15b4e0b8672157e6ae9e9e62d0ee05495d31e283881d1d9c966e837c4ddc96eb446fa05cce2a7e4d49fb292b3da35eadac63c0f48c536abd0cec96d0b1ce7d388a53c1f1e18ecf681eabbf88156ab76d6d752b865d91d45592db97fe84f1e1a40f5af74d1ff0005353e9d2aa71b9653a933f4ff00198927c81dbb19c6e6d4397d648e4b8f1056dbb6f3d055e856d149d2523dd8275e8dff00bb237f23f1ecb87f093ab56bf0c966dafa4314800931ef1ddd7f7d8ab7b5034a2e8d20d6b9cb26ea6d2ebc81db53e7d9490c546589c25e6f3d3a61493cd2a041ee27e876c97a46b56d8d89972a238e4f61f698fe6d77c41e0e1a8e6079eef3b3b5569ae304c3b41e44758fbd16e68365cfd55d69993937669f58f85a65a2b59f403261a5d76c29e9012f7800732709bd35a2497805d754b4aae7a4c976f52a054241a2392e6645c693fb549022ad4be90adf3c9bb1ccd71ec703f02a424b04cd6e4b537d3f437e55477b6463be358b5ed3c550461caa7576b7479d16817b9b7304631d731afd1d6b2768c154d9a02c28f6dee99313cd728d7312f6979208cc2c0a68f6e02d836b04e310b03a266e6e11d94c0a4b05090e6c752b4129524e41f03004642119072988cfac345a92c13ca08ee08c126528e4e4c35714b808049c4244a36163711089242ec0422e108cf4845eec0401b92a5df067c3c235e78817ea772caa9dd35b616dbd5847348a93eae6cc8823b9582a708e61b18e45623cafe997d248d86b0ee5211f8ca8cb631fa40f6a423a9b9d3adc47205683b3564372aade93d86ea7e8bb7e3838b27efcd429dd0cd3598ec34aa8530994b95da6bdeee8af38ca805c9b6b47c928dedecf09e4a50279a5090701f43fe8c5e631b497905f532faccded4b03b5df39e323b39c9f641eb2717abf5ee3808a58346b7438f823b895b0b855b9b82eb5388ae1cea34bd3f744dcbd1ee0d3972640994beaf8728694a2b4bade32b50cb6eb7f8c0410777adad15957435bf83a8191c8fdf2f82a3dc69e0aaa6fc444705470d02d10bbf88bd7d6f4f2c99aa753aa29a73d509a9caabab4312ec34529528ec4a94a254b424048efee00c68171bb436da7e96404e74002a851dbe4ac94b1a7185beb6754759383ed77d66b0edefa159b9a6659eb66e03352e66da6ca14adaf30a0a4fc40384a4a81042fe24e4622b1594f05fe164ac24635ff0025394f34b6891d1b8672a3952e5c495259673c90809e7e422ed450fe1e10cea555a993a694bbad39da65a5f7d6b36ae48d8fa756ebf70d7a63e25847c2ccab59c29e7dc3f0b4d8ef52bd00248108575c2968a2324c703e3dc95a4a39ea9fbb185dd6bce8b5e7c2371636bd219be6993f7b4b5318aec9d46df71695c8acad68ecdc42fe21928572572710ae9824467d551dab6c2db351d4c3bd1bc16b9aee60fde41e20ea382b486d558ea192b1fa8d7456234a9bb478c3e0ead8ba2af2df475cb469dfe116e4880eca4d3607bccba09ce1b7d1852739c0283cca63e535c1d7ef42fb6b536fa73bd148df577b387b1d9e8de718f5a37641eb21c38397a829a9eddb69668a6934734eb8e208f687711f23c429c1a632b645afa614f66c7a04950e454c279b0d0ed9ce5d5c70e56b5789518c5af375bbde2b1d2dca6748ecf33a0ee1c00ee097162a7a23d1c4dc05debf5c0fcbad97f6bccac616db8372543c083c888afb4163b7987047309716e691c1436d7be1d2dabbecda95c761d319a45d12eda9e769d2880962a09032a0940e48771d3180ae8464831e8bd82f49570b3d747497290be07100389cb99d593cdbd79d471ce34547bdeccb2684c90b7d61cbad541d625532f3ae248da41e84738fac1b3575e998d395e5bb9d1ee13a2d025dc3988dc619039a0aa2bd842d8b2ef3c43b6b9317b56cd85e0e61d0768983da9576be906ca43757bb5f48ecaedd4c76d5f88fd90cd6a39080b0a0339823b8230c1495470619b8a5c04515e0c225c94dd42dd91cf918489c8418c24534f86e596b51384824e3ca232a24dd6a7313379d8571d74d59ce10bd8634ba6d1d429da8f734ab6c07d1f0ba9a9d451da3cef8e58970529f02da23e4c4ae77a57f4d0fe93d6a4a7710072e8e23803fea49a9eb04af46451b2c3b361e347bc67de7e81537d2e45b95a6a1091cf1cf2724c7d51a0a464100680bced5750e9652e251eba74b2a704c1693da8180bdbcf1eb0e1f47097efe3548b6a640cdcce8ac97d952ac7b4dae04e790b027bff932b19b6d66903076fc8ab958bdb71ec516b8b65e3dad3c44a4f417acc72fd46e1fecbbff00d8f0535beb7338c757d5771c31f093a8fc4c5e697a94daad7d38947fb3ac5d938c12ca08e6a6659271dbbd8ee076a3aad439032777bec16f66e8d5fc87d547d05aa4aa76f3b46a979aa7c5be9270a5a5950d01e0a6992557bb02cb571ea0be1336d353091b54b0e1189d9907383f906ba242b0523378696befb51d2cc4e3ef82b8cd51496b87719c7ef8aaae7dcab56ee9aa5cb73d5e72e1b96a6faa62a353a8cc29f989a755d56b5ab9a8ff0050c0180008d8edb6b86862dd68598d7dc25ab9724a989c0ddeabb7f89ab9aca7a67653ae0a3aa6da6d4bc253332a770573e99696e03fa23c23c33fd26f66d95761a6bbc4dcbe09370e06a592698f73c0c779eb5be7a2cba186b24a694e18e6e75e008ff2cab09b7f5874facc76e0a7576f6a54849b15273dd819a0e129385612946e2402ac74ea311e0a66cb6d1dcd91494d4723b79a32777033c38bb035c656d772dabd96a1796cf591823907071f06e4a355c52e93cd4d299a34fd6ee7701c628f6e4d4c67d3e111383d1aed5b5b99d91c5fe39583e6551dfe92b655ae2237b9f8ea63be785bd90d72979b2976474df51de6cfcae7e07b881fe72c43097616e3168faaa6cf574c3e41363e933665fea90f1ded1f5559dad960de751d77bb2b56de9dd7a4edd9fa82e664d13928dcbb880b014b05b2e65202caf1e588f7efa39da8a0b75969a9ae354ce998d0d7104b81c680e4375cb70b05bf5c2d15b5923e99e375c7233a71d71e2a354ec9d6a8f3bd9d5e913b4c5038ccccba909cfaf4fdf1ed3b35fed9708c7e1a66bfb883e5c7c966b3400e4b4e52d957fb403062f71bf794148cdde2b7ac2b000cc3e69518f0946e1e307ca6f85edc3c63b2bb0991dcafb5fbe1a6ab4ed160a94075cfdf0471384200293ad5d4c33714bb424ca7078c3373c04b869402ea40c7330d1d3b073460c256eacea7b75fd71b1e84fa774bd4ae291947411c8a5c996d0afdc4c50f6a6e3f81b15554b0eb1c723bf9584a9bb6c1d255b1879903c559a7b446a34ab8b5eb877b1ab970a2d4b4a72b1393155ab38c975b90694ecbcb97ca07cc1b6d4e1c47ce5fe8d91efcb73b86379ed11b476e779c7c4e16f3b6cddc869e9ce80e73e49b2d65d04e0eac4e1aae9b9b4f38bf90beef4a7b09552ade69c93985d45c2e253d904b1f18241277744e327947bee93696b9f50d8e48b009c7358e5459a9444e735da850352e85b3b81c8c728d4d926fb32a8659baec2b4bf64bd9350a9f181a99a8289869ba4d0ad74529e68e4b8ebd3af05a31e094a655649f12078c647b5b2b7d48f9e72b40b146775cf52b75fb817e1cdae27ee0e26355b5227ad2d3d7a61daa5ed48a84ca52c4f4c9da1b4b2fa4071b42f694a99405b8b380d94e4c5428eed5549018611a9e07a94fcf450cf28924e4aba7896e39eb9ab56aa746f41a92e69170fd24cfb8b32920c8959ead3039042d2dff0017973fcc20ee5672e28e4a04fdb6cd254bff0011547b75f9a86afba474cc31c3cbc028a36ee9e565c9564fba3748965001b5cd8daa5786d6c7c47f6089baadaeb0d9da6389dd2b87266a3deef6478958bd7dfa94bc80e323ba9baf9f0f8a95163f09d7adc6c3134ed0e6589073989eaebbf47cb11e296f9bab1e80c60f7ef4cfd0931c0f6b0f530748ff00793ea8515bf77a8190042dedd4f9fc8290b2bc35e96587425553506f566564db1f8d14e4374e63f47b673738bfb8026304abdbbda2bf546e52c4e91dcb7c979efdd1868446d3c41ffdac8e94f56703e7f25c4d5b5af870b0d65ad3cd2c97bb6a0dfc28a84fb44b39f1ed26372d5faa811214fb35b617419b8d5989a7f2b78f837007bdc548b06ee8c686f99f9a365aff00e2e3532452ab2a812fa796d3830d4db7268916427c52ebff0012bd5b4404966d80b2bffdba533ca3917171fe56e83de53cdc006f4cef13f20914f70fb7c5625dd9ed55e212ad32da525732c53e65e5b4d8efcb8ead0803cf662178b6aed54ee11da6d8dcf22e0d04fb9a1c7cd20eb952d39c44cc9eeff52a3ddd94ce132cf71f61b173eaa55d1c96a62b21a97dde6f25094ff47746a16c77a40b900408a9587ad9977b9b927c70a560a8bc4f8dd0d8c768c9f0ff0045c3bf62d7ab96b4e5c56fe8ed3f4f2d09795726133d53aace2de71b424a89476ce0de703914b58f38d0adb7aa5b5dc2382b2e4e9e62e0ddd63180024e35dd69c0ebcbf384acd5b4f01114d397c8e206001c4e9c869ef2b90a2cc87a59b50390403931eb0a3977daa06b232c710bb067e5113ed3a2ae3d1f81e260da2472bd81e263b45d94c9c33cad39055d20a4e88c125755810c24384bb0291fc2469de94eaf7152fd8baa53755974ccd29c7e82cd367932a99c9968852d971652a5736b7a9213824a0f38f37fa56da7da3d98b08afb3b5a48700f2e6ef6eb4e81c0640f6b00e73c42b1d1b299b13e4946481a0e4ad291c2bf0b96db0194e9553ea2e23f95aa5426e696af5deee3f74783a5f49de916bdd935ee6f635ac68f26fcd404d7c30b888d8d1eecfc4a25bd14e1c242bf4fa9c8e92dbb4fa848cd373527332ad3ad38cbada82d0b0439d42803f7430a8dacdb8ada67d3d457c8f6480b5cd3820b5c3041d398384c5bb4f5713c3d8402386816b757747b48f5aaa1499cbe9bab3b3b4c65d6a9f312358530a612e282963052a4ab2520fc40f4867b2177bd6c3ba4fea76b1a2520b839bbc0ee8207304684f02a4abf6e6eb730d15ae126ef0f540e3dd85112e4e03ec771f71fb2f5327e9cbea962bb4e6e6519f0ed192857dfb4c7a26d7e98ae313c1b85035fdb1b8b4f83838798519fb474ef1bae611dc73e45478bd7862d59b169d313ea9090b9e8aca0ad73b459f4af6a075529a7363807a24c7a12c5e95365af0f6c1bee8643a6ebda46bd8e6ef37cc25e2aaa1aa706c520de3c8e8517c36f109aadc3beb94e5c5a5f20c5c69aacaa656b56fceb2e392d3ed255b90496c8536b4124a5c0796e502082445c368a9e925a7e9a778601cc9c7faa9fa5bac16b697d438359d64e3fd53ffae7aa5af3c665cf6a506f6a5c8dab6c52e60cd53acab4d0e4f4cbf3253b3de1f7159dca092a48e41280a271924c61735fa82d799998706fe677aac1f33e4a0ee3b6ecaa069ed71191c7f31186fd4f904e869c7082d5165989aba66a5ad263037cac994ce54d63c16f1cb6d7eaee23c2312bff00a4ca8ae2628099bab8b221dcd1abbdfe2b3d9a9ea2addbd729b3fbade03e5ff729394ba6696696515f9fa35264292a976f7cc56aa4e87a612075529f73e4fd5da3ca31ea8a8bedf2411caf241e0c68c0eedd1c7df94e193c14fea533003d9a9f1e3e18513f5438cb71c989aa6e9c3026dce695d76a283d90f369a3cd5fa4bc0fcd31a9d8fd1db4012dc4e07e86f1f79e5dc35ed4ec4123f594fb871f794dbda1a21aadad35462efd40ae4cd1688f80b6ea75b0a72626107ff0b2dcb093dca3b11e198b557ed258766a334743187c83f2b3803fbeed75ecd4f7270e6c70370f3bbd838fdf7a97b68e9be946974bb6f50a84dd4ab681ceb358db35344f8a011b1afd4483e66320b85e6ff7c244d26e467f23341efe67de7dca325b83599e8c6efc7c7e8b8ed59e21e876349944cbabab5c0f37ba5a98cb9f8c50ee538a39ecd1e6799ee06256c5b2153727e5a37631c5c787701ccfd9299d3b2a2bdd96e8de64fcbaca82ce54757b891d4ffa12596a98964fe35c9365658a6535ace3b5795cf90fb4adca51e4904f28dfe2a7b06c751fe21fa1e1bc757b8f537e83007356b8a0a4a08cc9c3f78f13ddf40a5dd91a2fa75a4d20ccf169abc2f342415d62a12e0b52eaeff7661590d81dcb56567c53d2327ba6d55e6fce31464c307e969d5c3f79c353dc303bd562bef3248d2c8fd56f99ef29b0e20af6535a0f752d4fa9531392e251b515e4a94ea823fa8a8fdd164d90b5ef5de0007b2edef0d7e2a0ecad3577b819c81de3dcd19fa28756d34a14b6b703d047d12b634884655e2e4e1d29c2ee1be400316a68d1559daa3f23c60e935ec8f18e5c994fbe1a64ad31615f2f8c01d4210913bcfd623e4194e1ba22a9d53abdb778d26e6b7e7dda5d769738dce53e6d9385b2eb6adc950f1e6398e84120f2314abd5aa9ae945252d437799202d703cc1d0fdf2e2a560940383c0f156df61711f4fd5fd2c455da2dd32e79642515da4a55fc5ddfe71bef2cac82527bb9a4f31cfe6ddeb61ea3666e6699f974449dc7758ea3fbc39f8f02b29bf453dba7d7563bd93d7d9de398f7f0464e5f2fa56a1db138eecc162b4b48e0a8125711ae53297671336adbaebb28dcf3b7055507064e98a0b093e0b74fc09fda4f945fadbb0b5f5f876e6e30f377c8713e415a282cf77b834485bd1b0f37699ee6f13e43b53153bc416b1ded545d3ed169bb79a3d448b61d7d09fb4b79cf851ea0263468b627672d31f4b5e77ffc5a03dcd1a9f12ada6d967b5c5d2d6c85ddfa03d81a353e6b46f59ab9e9b156d4bbbea174ce83bccb2ea0e38d03e05c51c9fd4091e71231dd7f0e3a1b353b621fab7403ee03e64f72879368aa1ffd8dae111b7f51033ee1c07bc93d8a5669c68ecc54a812d3b5b40b02cf500b664a5d8089e9d4e321410afc9a4fdb732a3d424f58c86ffb4c229cb5ae35351cc939637b33ccfeeb703ac8500ea5699ba6ae90c8fefcf9f01dc149fa6572d3b0add5d2acea54b51e59430fb8d92a7e63cdd755f1afd09c780118f5453dcaf1374b5af2eea1c1a3b9a341f1ed4e5f726c4cdc8c068ea1f7afbd3637eeb9d2ed4b69ca9d5e715956532d2ac9cbb32bfb281fd64f21df167b4ecacf5f308a16f793c00edfa71290a6755dca6e8a11de7901d67e4389e4a005e9a9979eac5dd2b2d3aa79c96726528a65064772d1da28e13f08e6eb84f2dc7ee0047a16ddb394363a72f6819032e79d34e7af21d9e3957fa7a28a8d87778f371fbd02989a47a296de9f4bca5cb7d332d70dea901c6241cdaec95295d4647caf3c3bd472849f94288dd18bed06d1565cdcea5b792c878170d1cfeee6d6f99e781a2afd55dd9192d83c7e9d49e6aeea2bafb8e2d53056e13cd45592629349650dc68aa535c0bb525467d56d71fc17a4091a6b889ab966d04cbb6bf8932c8e9daac77fe6a7bc8f006358d9ed9275c65df78c44de3da7a87ccf2ef52169a196eaf323b489bc4f59fd23e67977a8896d50ebfa91ab92d49969954ed6aa8f29c9b9e9b5150690065c7dd57d94a79fec48ea046d75eda3b15b5d3c83758c1a01ccf2681d64fd4f35a3caf828e9f7ddeab1bc87901da7fcd592d01ab6b4d34c18b4ed26bb193410e4e4db8076f3efe305e748ea7b929e884f21de4f966b1f5b7cad35557fc23934750f99e24ea56675b7492a5f93c390ea5c4562e62e97097739cf7c4e535006f255a927ca853ad772aabd7fd22d2965768cc9ac4e4fe0f20e2861b41f3092547f4847a23616d05d29a923b07773fa2d4364e8cd3d24b729342ff55bdc3da3ef381ee292d3190cca36809c0023d734cc0c8c049d4bcbde4adf23981e112a318512519f0f81fdb06c8445ef87c0fed8ec85c993cafc7f7436c2d374405938193047704709339c927a43079c258248a5028209e511af7b48c14e1ad2b349aad62dabb65abb6e54574eaab190971be61693d50b4f4520f7a4f2fbf9c51ef166a2bb406199a1c0f91eb1d452b3c34f594eea7a96ef30fde41e447221751756a35ef7b6e959e9e14aa49002e469e5484bbcb995ab3b9409fab9c0f0314db56c550db9dbe46f3b913cbb8701dfc540dbac368b49e918de924fd4fc123b8701df8cf6ad75bf44a6216dbd547cb1269e8cb24071cfbfea8f3ebe1e313b5ed9a16f474cdcbbacf01f53e49d57d6d4905b00cb8f33c07d4f92745cbea4699454c85265d9a7c92398699181ea4f551f3512628636726a89ba6a971738f33f2ea1d8151db639eaa6e96a1c5ee3ccfcb901d83446da1a9751a2ddbf84527621bea6d8e725daa5e5b12abfe736b685052c72da55c93d719c109dd365ff001749f868e73083ed6e81970eac92303af1a9ebc2b3c5b3cf923dc638b3ac8009f3c6175954e2f2f87aa0eb333654933359256876a4f8733e6148cc5222f4634918f52627f847d5317ec5c47daa970fe11f55cc3dc4e5d932e1ed2d09148efc549dff00862563f4791b3fe21f01f54cdfb0f4847f7b77f237ea99ead5d954baaed7eb75d9f6dd9a5fc2cb61c1b25dbcf26d033c80f1ea4f331aadaec1476fa711463bfac9eb3f7a2b9525b20b7528a7a769c0e279b8f327ef4e0176ba73a9a74dee99bb824adb94b8eb0a63b192997e714dfb8e7e7520241f8d43e1dc7984e40ea4c446d1ecbbaf94ada66cc636672e0003bd8e00e4f01c71cce33c133aeb69ae884265318e7819cf5713c3e2bbd9be29af09859cd9b2233dff0049bbff0004674cf46b1c5c253fca3eaab8763295dffbb77f2b7eab44ef11b713af10edad4f4127985551c1ff00d62419b02d6e9d29f01f5491d85a570cfe29dfc83ea9a87aa53b5cb9e7ab3529b4ccd466dd2e39858c24740903b92918007808d96d968a6a3a56c2c1a347d9ef2ae6da7868a9994f0b70c60c0f993da4ea538f61ea74f69ab55a769b6f4bd56a151421a54cbd34a6d4db493b8b6000792958513f9a9f08ab6d3ec98bf746d3296b59938001049d3275e4341de541d7dadb750d6ba62c6b79000e4f5f1e4b7535c45dd330e80bb4a490a57ca3e927327d06de71426fa3e6c5ff0014f80faa871b1548fd7f14efe41f544cc6ac5f6ba72a61db05526ca9276cc3bef1d98f0392d8071eb0e62d8b8f7837a6f21f54bfec3d246379d3b88ff08faa6fa8924e393f31539d983373d34ea9d987d47256b2724fff00ceee91bfd9adb0d142d630705355b335ac6c1137758d1803a804e030ac34063945f9bc1541e354bdb5130e8268e08ec9832497b26397264f27c4fed86dbcb4dd1609e472608e3a21c7524332e14b47d2226a090d4ea300957f7ecfde1db423507d97f63de37c6925ad75dcd373f5244cd4aab486e61f752dceba8402a57d94a4247908f3d5eee35acb8bdac9081a680f62d2a869a134ad2e682545cf6aae96e98e953da0ade9bd8140b1be945d5fe90344a6372bef21b12bd9efd806edbbd58cf4dc7c61decfd7d4bea8b64797038e2729b5ce9e21065a3185554cedecc46d8c00b72b3c7e72b6f6fdbf5fbc75128b695ad4c7eb77256271b93a6c84b0cb8fbcb384a4770f124f20012700188aab960a78cc8fd004ea9e07ccf0d68d4afa18e19fd9cba53a536ad36bfaad4c91d53d4b5212ebe2a0df6d49a6afaf66c4babe174a4f2ed5d04923294a0728c4ee37ca9aa796c47719d9c4f795a1d2db6081b970c9562f4f9095a5d2da92a548b34e92686d6d893964b4da07804a00022aa5c5c727553200030137fa8ba3da5fab36d3f47d48b0a8d76cab88dbbaa12092fb5e6dbc0075b578292a061c43533d3bb7a2710526f8a39461e32be71f8dce176dbe18b88bb7a4ad4bb65eb56adc893354fa2ce4da5756a5a52b00a5e48e6e30a270dbc402ac2924129dc74db55d9d59139928f580e3d7fe6a9d5d40d81e1ec3a13c17d1a4ae8968b7d132a55a436495165049369c9127e11fdea334353539f6cf8956fe861fd23c02a9ff006a3f0dd6f5bfa5d67eb869d5ab4eb7a4290f8a3dd52747a7b72acf60f2f32d34a436909052e92d2958c90ea3ecc5b2c7739229ba291c483d6a0ae744c921df60c10aa12d3b62af7d6a5db9675af25f485c35ca833214e9703e779d504a73e0919c93dc013dd1ac5454c30d3995dc00caa0430492cc231cd7d5569b70c3a2da77a0769d94ad39b5ae27e8f4d6e5e62ab52b7a56626275e032ebcb5ad0544ad654ae6790200e42303a8afa99e7749be464f004e8b568a9618a30cdd071d8a117b4eac1d3eb3bd9b72557b52c3b72d9a9aaf8a6b066e9343969578b6a4bfb91bdb403b4e06467ba25ecd5950dae6e5e483d64a6170a685d4aec34782ae0e117848b938a0bf66e61e9d72d9d37a33894d6eba96829c71c237095960af854e94f32a3f0b692090494a4e9376bd456e8400379e780f99fbd551edd6b92ae4de270c0be80b4b386bd0ed16a14b4ad85a7b4a929e6d2039589d964cdd46608eaa5cc380ab24f3c276a7c008c7eaae35958eccaf3ddc0782d1e0a4a7a76e18dfaa7b9f0eae596879a5ad929214971aca31e608c6222f241ca7ba2855af7c1768e6b3d067a6e428929a7d7f29055297150e512c85b98e426984610fa09ea701c03985771b3dbafb5d40f1871737a8fc8f25035b68a3ad6105b877585f3ef3d20fd0afcae5b7373b21529ca4541e927e6a973899995796d2ca0ada753c9682464287779c7a36d95cdad81b23798583dc68dd4733a33c92f6d0929f0316818c2ad389466cf58144caf6cf58e5d94c66150d16a3a2c28182bb82148a6ff0020a0077444556770a7517b4be977d9a0b09f639e9c8e9fc2757ff583d1e68be7fbce4f77c16a543fdd5aa18fb64d5ba6f86dc7f395bfea9387bb3bad6a6d72feeea9d1be5260f946fccd23599bb25ead77d92da6925707129a91aaf52610f2ed2a6b34da3958cf67333bbcb8e27c14965a29cf83a7c6324dabab761b003c753ee578b340003210ae835af54a97a2bc26ea06aad625ccec9db34576784aa55b4ccba309659cf76f7548467bb7663306b4bdc1a39ab61d02f946d46d7ed7ad70d479dbb2fdd4aaeb8f3ce95cb5329b547a4e9f4f4e72969861b504a529e809ca8e32a512731a7dbf679b2441cf0a9d5576731f8627d744b8ece24b432d4aed0256e556a35166e9ee334b95bbe61d9d348993f24c32e28f68a4a79e5852b62b97cbd4f55eccef11d1e8820bd003fb4195136e2aedd97beaad46f7beee09cba2eeab4ea5fa854e7dddeebcadc303c12903925090129000000112d05a9b454e53092b9d5330ea5f6892eafe0a9519fe411fe808c60f15a10e0b90d43b16dfd4ed0abb74f2e997f79b7ee2a53d4f9e4e3252871380b4f8290adab49ee2910663cb1c1c39202323055407b37f851b82cae30b556f9d4aa7e2774eaaf316b5096e2308999edbf8f9c6f3d5225d6ded57f849ef4c5aee37535148c85a78ea7e8a129281b04ee90fb95d8a9d4c5454e2ac8f6b13bb3d95b2ee6376cbf296ac78e1b9989ab51c5634a615833010a5b70bfa6921a43c03697d93272e8666d9a13139557129c29f9d99407e616a3de77aca467b92074021ad74eea9aa7c8eebf21c12b4f136185ac0a097b49b8b8bf749eab6be89691d5dcb66ecaed30d52bd704b63dea464d4e29a659975107b35ba50e294e637252901382ac87f6bb79ae9b1c82695f58da3877b9aa6da45d7ab949ba9bb9a97aad79495c81ced7e916ee79b2f15f5c925c3bbd0823ca3586ecbc062e1aacd9db49387f1d1497d50e36b88bd54e17e91a5354aacad110595b1745c54949979fb85ace10db9b70965253c9c0d63b53d76a72930b16c9ee54e4fb3d4a51fb4c0d3e83d651a2874b6e9d4f6d969012948000030046bb4148da68c342cb6baa9d512171e6bab41c24458470500e087bcff00f8c1d2785ede7ffc639761319bfca18e56a7bab05591004e8bb184866f25957a444d57b04a7717b4be957d9aebdbec75d36e7fdd3ac7fac5d8f33df3fde727bbe0b51a1feead50d3db1abfc770e07fbe56ff00aa4e1eecf1c56e537b90cd3aa720eff69fdd1bc87ff66b382df5d5dd7b1f6a92abd2bd7ba4256913ccd769936b4e7e22d392eeb60fa6e6d42310da70efc5b5c7a96876a23f0f853378ff00a054aeaf63d6b8d3692cb933392f4962a25a68654b6a56719987790eb86db59fd58a9523836a1a4f5a9795a5cc202f97ba6bed8904e08c623d1f43233a10564952c774872b621ced0385085381082e2f6a49da91d5471d00c8c93c8661ebe689bc4a6ec86477b232933ae256fb1b7961e467fa42232b1cd740709dd334b65195f680daf14e97c77308ff0040479b0f15aea63b46759a5353ee9d67b61e2d3571e9edff003d6f4fb0d9c154b8576926f11f9cd12827bd4d2e048c20053de08dd84246e5ab384803728e064f9f4e7e90542981d0ad6e91d6ead6b5cf50d6d3f6b5a77eb96cd2269b1fc6c4b4a325f7b3de953eb7424fd94a4f7c18b48e2801ca891ed617427d94e8575db7dd2d47d037331276dfef4136a91988ab16b5aa72d56d2fb5ea924a0e49ce51a52618527a290b97429247dc4446bc16b8829c8c10a817da7d419ea5fb53687704db6bfa32b763497b8bca1f0954bbcfb4ea01f14952091f9e3c6349d937b04841548da36bcc20850b987d01848c8e91bd31eddd58abd8ede4621d64acf4ce79f3e9021f192932c780b60d29246472876dc724d5e0a588503d21c8e09b39198f310380935ec7988ec05c98bf87c219616a7858246390829e0870914d7e40fa445d4fb05398bda5f49bece070a7d8f3a6783fdd2ac7fac5d8f33df3fde727bbe0b51a1feead5d57157c21db1c57a2c1fc23bdab1679b59738a9634a9261ff0078f790d056fed4f2dbd88c63ed188ea3ab7d1cbd230271344d99bbae51407b23b4d76e06b55db8ff00c964bfdf16dfda9abc637079a88fea9a7ce532145fc16f66a7b5fad6b71ebbaa572e995e967369baea151946db72452e4d3a9666021ac85065c64295dfb1c73ae0086b3cd25e69dcf2dc39bf784bc6c6513c341d1df157a8d4d53ead6fb3312ef4ad5e8f3f2a1c65d6d497e5e6d8713c9493cd2e36b49ebcc106299a82a5f8855a77bfb2cb402e3d409aad5a9725d1a6f2334f171da2d2ccbcd493393929603c92b6939e89dca09e8303005aa92ff594b1ee60103ad44cf6e8277ef1527f437852d14e1fad0ab53ecdb74d5ea5569432959addc4513b393ec2be66159486d0cabbda424255f5b760446d65ceb2b9e1d2bb870034013a82960a7690c1c5527fb40b47f4234678a6a252b492b0ba7dc7533ef770d90c7e3a5284952816d68709dccf6a4922595b8a5237029494a4dc2d171aaa889d1cba80342a0aba9618ded7b3424afa4a2f04c934338fc423bff30466e78ab5725411a67ae7fd853fe936eb831579df74b1ef9be272dfada96bc36cb8b75264e60f70d8f90927b92eae2c0290cb41d2378851fd306d4f4679ff009ab31e39f5fd7a01ecfdbaeb34b9cf75beabe5540b5d215f1b734f24875f1fe219ed1ccfdad83be2229e174f28604ee4788d85c7928dfec8b064fd9c97ea09393a86f7351c93fda32dd61fdca2e8660dec4de924e922de5d1fb541d0ff00b2ed86fa837e52b20f43f04c475ac66b1a116b0e29dc56cfd9c1c4752f533843a5692572a286f522c391128896797872a34a41c4bccb60fcdd9a4865cc734ed428f25c39bbd13e96a0bc0f55c91a1a96d4458e614aed75d04d35e21f4be56d7d46a5bd31ee2faa629155907fb09ea63aa4ed52d97304614000a428290ac0c8c80445d2d54d47289233aa793c11d446637f02a19d0bd983a494eb91a98acea4ddf5fa4b6bddf47a58959353833f2a9e4051c7894a41f0c45d4ed7dc3a3dd6b403d7a95531b354264de7138ea4fd6b0f085a2ba89c33d3ac992a2c969c1b6e49cfc1caf535a4a574a48cad7db9511dbb2a395ba1c567aac292ae7101497bafa6aa3397976f71079fd3b30a66a6d547514e22ddc01c0f52f9f14a25e56e2a9d3a5ab1255f97939c725daa9d356a54acea50b290f3454028b6bc6e492012088f495b2aff00154ed938642c12e54bf869dcc1c8adb231b7945987055c394383222f472e4c567d3f6c31c2d5305054ac62008d1080923d95b64639445ce32dc270cd0a9fba01ed14b9b87be13eded2790d1ea65df2949989b79ba94cdc4f4aaddf78985bc416d0ca80c15e3a9ce3318bdd6c13d455ba661e2aed49718a38431dc93ca3daff007a01cb878a27f95f33ff0022207f66eafad3efeb4a758ffae06f4cff00dde289fe57ccff00c882fece5575aefeb4a7503b89ee222abc52f10b47bfeb1674a590ed3e80dd2112329515cda56943ce3bda15ad092092e918c77758b4da6d3252e44878a87aeae64c006725d26837197afdc39d25aa15a35c96b9ec46d6548b5ae56153326c64e55eeeb4a92ecbe4924842b664e76e79c12e1608a576fb3428d4d747306ebf5536e5bdb07566e9294d4b87b915d480c154adeab432a3e3b572c5407964c554ecfd56743e4a605ca2232014c96a57b4e7891d45a2ccd1ac2a5d174964661250b9aa136e4fd4c24f221132f64367f390d850ee221dc3610d3999d8f2483ee44e91b49503dba05d13b5799ab4e532b55aaacd4c1999a9c9894987de9974ab7296b594952944f5512498b8c3fd574b09609583f89bf555d90d6cd2871692ad9a63daa9abec3412ef0c922129484f68e55ea29e8319fe2fe519c3ed90efe1b3b0ff0010faab736b1d8f5a37782ab5d4fbbe77537892bfb526b54945b93f74569eaa3b208756a44aa9c20ec4ad612a5018ea4031a15aa8e3652f465c1ddcaa75d512be7de6b4843bdf523523559eb786a3ea2d66fc6a852c65a8e8abd40be251b56376dfce3b53959ca8ed192710ea9acf4f04c5ed1848545c6a248f75c14ade1a78ddb8f85fd0aae58946d31a6deb2b52aeaeaca9b9dad3d28a694a65b6bb309436a0461a0739efe910776b2baae7e923772c290a0b9c7045b8f08ee2378e7ba7896e1e19d38aa69552ecd944d7256a86a1275d7e6964b01c011b16da460f6879e796219db6c551055091c74097acbb412405ade2544aa0d4ebf695eb49baad0ae4edb374531e0fd3ea74e7cb4fcbac72ca543c46410720824104122346aab745550ee382a553d74b4f2ef34ab31d39f6a9ea2d02892f4dd5bd3190bf9d692126b76fcf0a5cdbd8face30a42d92a3de51d983e02330abd999a371311d15ea9ef904831268539b56f6b65a4dd296aa1684dc7313a47c02a971cab0c83e6a6db5ab1e82229961ad73b09fbaed48068725427d77e2ef882e212df55b75f531a71a753e80e2edca0b6eb69a8b59e5ef130e7e3261191f28dad923e5388b6da767229242e73838b4e0e08383d471c0f61d5556e1b43bad2d88613034c904c94aa1a40c240e588da69299b03035ab28aa9cccf2e2ba26c9c44db7828770476e30649617b718e5d84c3fc3e10c56a9aace478414f05daac100e7a43770c846194594a00391ce1948d681928c094f3d81c396b4ea7525aaada761cdfe0eb8377d3b535a2469e123a90f3a4050fd00a8c6f683d22ec7ececa60acaa6f4a3f2372f7e7ab75b9c1efc296651c9b9d248775bdbf4e29fda5f053214f6d0f6a0eb04acaac0cb921665ab3f5c781fb3da25b4a33e601118ad77a687ca716bb739ddb3491c23bf0493e61017524632379e7b1a47990bad96d12e18ed86bf846c2d77d457d3d569b71e90615f725a4287ed8ab49b7be902e07fb19e8a981ffe40f3f170f245153afa94e4f793f25ba96bcb846b31403dc20dd0037d5eafc82df57a9f78788fdd109233d27dd338bf47af28c81ff63014575556347ab1868ff0e7e29cfb638b9e13e9ab43121a40dda2472dccd9d4f74a7d4b64aa2a15bb0de91e604c97132f7cd20f88013175c6e43d9763dc07c948cb578a8d11af16e5edcbce8d4f9a57244a4d33f473be812e25033e84c65971d88daca6cbaae091c3ac1df1e44a8e9ae974032e2e23b0fd13a6eea439d8a5c44dad4da8650b4ba4a543c410707ee8a636d0738235506fbd547379f12b54e6a73db88334e11fe34ffbe1c8b203c93437c9ff0059f12b533ba83273ad944e312f3892305330c21d07fa40c3f86d95301cc4f737b891f02b86d05537d990f894db56a4f4b6bbb9358d3ab52a59f994fdbd2a547f58201fdf16da5afda7a3c182ba66f748ff00aa23b68ab3fe61f2fa26b6a9a39c3a5516a2f696d1a4d4afad20f4c4a7fedba07ee8b9d3edb7a40a6c6ed7bddfe20c77c5a507ed254e30774f7b47cb0b889ee1bb8777924b345ab5355fe0d733b81e81c0a8b6d3fa4edbf8bda9637f7c43ff0012126768de06ac6f81faae55fe1bb42e5dd27e90b8509fb26bad72fbfb28b0c7e9536e9c31bb11ff00a6efff00699bb689dfa1be7f55ab7f483876a50dd312756aa94fd572baeaf77dcda53fd70b3b6fbd20560c35f1b3ba36ff00e44fc1309369a66fb21a3b86535776ea5e9669bcdae97a6ba69437aec230dcc542584eb9279fe5165d2bda7bc27393e5162b4dab6b76a5e3faceba5309e2187701ec1ba1be3c14adb9d78bb37a691e6383af81776347cf80ed29935d4ebf5fadcc56ee5a9bf58abcc9dcfcd4caca96ae5803c801c824600030008f6258ed74f69a1652d346238d834006076f793c493a93a94faa5f103bb1e8025ada738cf28b8b4614438a583a6310e8704dcacc722af472e4c5430c15aa2f41485cbdb8038844a1c2014ef411e30cded2e0841c14b28b71de968d5d350b42f0ae5ad3895021da4d55e96391d3210a00fde233bbc6cb5aeeec2dab819203fa9ad3f10a660ae747a052af4fbda05c45d8d32c4bdd55095d53a1a480e335a6fb09cdbf9b32c8073e6b4ae3cd3b41e83f672b017d1b4d3bff007756fbdaecf9109cbff0d540ef12d279e4fc0fd5588e9671b9a5bab6997a74a54a62cfbbdc18341adbc1b71c577861e07b37bd010bfcd8f2b5f7d1a5f767897cb189221f9d83207f88716f98ed54db8d2d65234c83d660e639778e23e09de9fd41710e2d0e4cbc074292e2bf78262a30da73ab42a43ee6f69c871f14dc57ff00002ec656cdcb67dbf5f42860aa7e90c38bfb97b4287dc62cd48fbddb8e696a6467738e3c3247923b6f952de1213dfafc72a3e5dbc30e875cecbae515352b0e79432955326bde6573e6c3e4e07925698d26ddb7db5142e02a43676f68dd77f3374f10548c57f67fc5603da343f31f051f67748f881d2179c9ad33bbbf0be8a839f73a5cc10e287e7c83f907ff004caa34b8b68763f68c06dce1e8a43cde31e1237e78523f89b25c006c8e00fef0c1fe61a79a4f49e2caa72551551b51ada98a3d55a3b5d7a5195b6b07f3e5dcc293faa4fa4054ec041233a6b64c1cd3c03883e0e1a1f78f7a8aacd9899cddfa37e4751f93869e29dea36b0502e597ed68b5f959f3d54d25ddaea7d50ac287ec8a6d4eced5519c4f116f6f2f11a2cdeb29ee140ec54c4e6f691a788d3cd6d5ebd540905ec1f02710d1b6b1d4a27f124eab5afdecada7f1d9fbe1d36d433c117a779e0b9d9bbbdc5a89df9fbe2463b6b4725dbd23972559bda569749767ea93ed4849a7abaf2f009f01de4f90e712f4f6d74b20646dde3d413aa7a3aaac9445034b9c790fbd0769d1474ba3572b770b8ec85ac1da45355f0b951786d987077f663f931e67e2f48d92c9b19bce12550cfeef2f7f5fc3bd6a76ed96a4a2c4d702247f260f64779fcdddc3bd69e9f694e50e914ea9d42953b2b2f524a9d939c9b9671089d19f896db8a18739f52098dded2db5b64741048c73e3d1cd0e04b7a8380396f71014e574f3c835181c9746da93d98c748beb40c68aace0729421581ca1709121294a86443819c2488466e4f97ec81c2260af6e4f97ec8ec2ec14c56223d6a680ae420a7823040cf386e5190d279f284f08a50c1e7cc661321130bca612e0c14c377c2d771421e5ab51374869cce13f17507c0f718af55db2394705230d5bda78a7cec5e23f51acc9362915f79dbd2dd68043699c7cfbecb247721e392a03ecb99f2223cff7ef46f4153219e95bd13cf50f54f7b79778f055eb9d8286e60be13d149d83d53de39778f02a4ddb7af76a5d2db69a6d6932b3ea1f1484ff00e21f07c0051c2bd524c6295bb295d6f27a68f4eb1a8ff2f7ac7ae366bc5b0932c64b7f537d66f96a3de02ef117c3c9f996a49f33888036969e0ab42a5e940be1471b9ccfa9844da075238a972415babdbf7453c4add147a7dc92c0603754954bfb47e6a95f127f548877494d5b6f7efd248e8cfee9c788e07de13ea7bb56523b30485a7b0fcb82632b7a23a4b549954c53e5aa96c3f9ca554da915a13e88782c8f40a117ca6da5bfc23765dd907ef3707c5b8f82b741b6b748dbbb2b5b20ed18f869e4b409d30ac52b08a1eb15744ba7e562769adcc01fb5cff6087a6f34f3eb3d1333d61c47c92736d15a2a759edaccf5b5dbbf0016aea734bb693ff68757e5f70e8ca2de60bcafd50e157f9b0e618ff1a714d467f9ce3c71f346a78a1b89ff0063b63bbccae0df12dc79a6eaa5a9952794b97b6d53b3bdc27aa4c34c0f54b2da73fd257dd177b7ec8d4d490e9c068ea6e4f99f9056ca7d9ba667af581adfdd6173bc5ce38f06fbd726b90a9d6aa69a85c13ef54e680f854fab211e494f448f411b35af66e9a8d986b40fbe6a7c545351c7d0d23031bd9cfbcf13ef530385bd33baa6350d9d53a4db544b86dbb6a6d72f3129579e432a98796c1c76095a549538d85a560b984e71cf3cc631e97368ed36bb51b119df0d454341696349c343bf310410d760b4eee4e33a638a1d316c6652ec1e5cd4b79fb86d8d56d51b7a85a8b4969cb7284e39332745aa2bb044c4d94f6486ca428650da14a514a4ed51537d408f1e5ba6bb6cbc1356da25226940697b7d621b9de27247b4e200048c8f5b815070d64b16f3ddeb72eb03b7e43dea0a6b3dbd46b438aebaa876e2a55141538dcdc8caca3aa71324dba9cf60a2ac90a490ae449f84a63e887a2dda1afda2d9486a2bcb8ccdcb5ce200df2d3ed0c698231af582866dc9626cad1c7e3d9d89bf4ab90ff646ec1451094255cc4386a4084667cbf7c1d130bd9f2fdf1cbb09915ef6de5b6bca569242811d08887e2b52c045a8923ac721c2003d611c214318c4148d115188c1566037514a3028e3ac14844c23138508216e510e8b0a610be444377c0d771421ee6ad7bf45977c63603ea221a7b5432f24ed9592316da9d54bc686808a45cb3d2cc8e8cadded5bfe8af2229359b1f435272e8c67bb07cb0a3ea29ad15a73510349ebc60f88c15d5b1a9da84c2521efa3a7f1dee499413ebb1422a72ec0d367d42e1eff00a8504fd9ab049ab77dbdcecfc414b3fb2edf1d3e87a503e3b5dff8a197ec0b33edbbcbe89b7eca597fe6bfff00afd1267f5275166d243531234e07a761221447deb2624a1d81a41edef1ef3f4c25d9b3bb3f17b41cfef763e002d0cdbf785709157b9aa132d1ead25f2db7fd146045b29363682020b631e19f8a9489968a2feef4ed07af193e272517276c4acb927b3055dea23998bac166823e48f35ce57e995d0b122c3091b50063ca2c11d2c71f00a1df3bde75295009c118f487619d490c94f168b6aadd5a6b71d7e916cdaaabcdfb8db69a629c99953650fb7bb6ad3c8a4029510b51030948390018f37fa53d88a2da3a78abaa2a0538a7c92e20105a7191c41ce47aa35c938c64a7a236d4c618e76ee39e33a734f75adc45698d03442b74dbb29a9bd6e69aaecd9ab49b74d0eb353dea003cd15fc01a4a52109248504a011ccc79a2a7d19ed656dd6175bc18a2dc69638bb0598e4e035dfc9c918c127b10c9492c73030faad006a4f0ec3dbcf8285d24cb487a65e6658ca36f3eb710c970b85b4a944a525479a8818193cce23e8859685d45411c4fc1700012063271a9c72c9d5215931964e2b6c9273d62d0144108e0e63a185b9226ee567b5f38041ba10d0a538ea5b4654b51012077930074195db8b4fad9673fa7dc606a7d9530d164d1ae79d946863929a4beaecd43c948daa1e444562dd38aaa08a61f99a0f96be6b51a88cc53b99d44a6b940e397389239c26e11793bb9c208c5189c67af38e444307101c10119460e68c663b194446a7ac06110e11e9ea39c0e354894a920620dba120728f4818e7ce3834248e51e9d84f3103b8124728f096f1f28f581e89a9325c8f6d2807ba0e230917129620a522140c09b904a337f8723070d44c2c85748361061633cf11d85cbc0ac2d450e2da2a49428b6b29252a182323b88e4474221b4f4b0d4b77656870d0e080751a83af51d47514a35e59c165b976d180948091e50b3606378049ba471e252c4900e3a621d06e1363aa381e44830a8093582be50aaec20ef8043ba9c9d1cb59fbeb8b0d37b3d868bc6ad7249cb3831c92da9e4f68a3e4946e51f20622ae752292dd34e7f2b49f7e34f34fe8a9ccf591c439b80f3533fdab7a13356df11144d76a349a8d02ea65ba7d71c423e162a2c37b5b528f776ac212079b0b27a88c9f626e4d9a91d42f3eb3351dad3c7c0fc42d6af34e59289870771efff004551aa240e4731aa9558e28b249193099465e07c09822e460393d63911092ae7e70080847a0fc5ccc1bbd2451c92738ee81c24ca3d2af3830c248847a49260c0049108d0b39eb07c24c84a12be59cf38384896a382ce060c1f093dd4725c578c724cb4237b5c7585024f71181d07bf9fac1b4452c43dde703844c2185e0c1b011484a90b27ce14012040466ee5cb9408088b21640ce441d063281bf2ae506e48d85edca822ec056a1ecc3d159bb835eab3ad75794526856cb2b90a2b8e2393f3ef236b8a49efec995107cde463a18c7f6f2e8d868db40c3eb49abbb1a38789f815a06cbd0992a0d53868dd0779fa0f8ab91d53d32b4f58b40ee4d39bda47dfedfacca965edb80e30b07736f364fcae21612b49f148c82320e1545593d054b6a2138737ec83d856a5344c9e331bf815f29fc4870e17ef0d7af13768ddd28b9aa43eb5b940afb4c94cad5a5c1e4b41e612b4e405b64e524f7a4a54af4e5aaed4d76a512c4751ed37983f4ea3cd66f554b252c9baee1c8f5a8f1137cd325e1d07a414f042849ea608515647ce60dcd714a07e5041ca411ff547ac71e08878a311dd02110a528850241c87df06444a13f2418248f1477d44c2a110a351d151c933c5095f38830440869f9e0c8a5293ddeb070921c50beb7df028a9535f38f485826ce470e860dcd1163ea2a39073406fa883250f04ff0070fdc3f5efc436b74b5ab6acb2a5a96ca92e572b8eb44cb5318279ad47eb2ce084360e5447700a526b779bcd2d9694cd31c93ecb79b8fd3acf2f00a4edf6f9ee3388e31a733c80fbe017d3769a69cdafa4da1f6f69fd9f25ee542a44b069add82e3cb3cd6f38401b96b5152947c49c60604793abab6a2e356fa99ce5ce3e1d40760e016ef4b4d15240d8621803ef3ef5ddc472769bed4dd2cb0758b49e7ec9d46b6e56e6b7e6867b1984e16c2f04075a70614d383270b4907991d0910fe8eb6a68271353b8b5c3ef07ac7624258639d9b920c85477aedeca1d44b6ea73b59d09ae337fd00a94b6e87557db94aa309ee425c56d65fc7da25a3d06d3d6364b6eda52ca032b5bb8eeb1ab7c388f3ef550a8b3cad3984e47573fa2addbc344758b4fa79d97bdb4bee8b654df5767a88fa19579a5cdbb143cd2488bfc370a1aa6e6195aeee23e1c541494f3c67d7691ee4d9942db7548710a6d63aa5430443ee29b1411f3983f3405281f9410729047fd51eb1c78221e28c47740844294a214090721f7c1911284fc9060923c51df5130a84428d47454724cf14257ce20c11021a7e7832294a4f77ac1c2487142fadf7c0a2a54d7ce3d21609b39284216e2c21092b59e8948c9303903528bc4a71ed3d1bd59bee6d12f67e9bdc97129ce8e4951de5b49f3539b762479920445d45cedd48333ccd6f7b867c38a7b0d155cee0228c9ee05582688fb306ffafd4e4eafad95966c6a10216e51696fa26aa4f8ef4a9c4ee659fd205c3d46d1d6336ba6de51c2d2ca06f48efd47468f7713e5deae745b3151210eaa3ba3a86a7e83cd5cde9ce99d8fa4da5f256769fdbd2d6ed065be2ec9804ade591cdc75672a7167032a5127901d00118556d755dc6a0cf52f2e71fbc01c87605a65352c149108a16e00fbd7ad77711c9dafffd9>';
      logoObject=objects.length+1;
      objects.push(`<< /Type /XObject /Subtype /Image /Width 192 /Height 192 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter [/ASCIIHexDecode /DCTDecode] /Length ${jpeg.length} >>\nstream\n${jpeg}\nendstream`);
    }
    commands.push(`q ${size} 0 0 ${size} ${x} ${y} cm /HoursLogo Do Q`);
  }
  const pageIds=[];
  function endPage(width=595,height=842){
    const stream=commands.join('\n'),pageId=objects.length+1;
    pageIds.push(pageId);
    const imageResources=logoObject?` /XObject << /HoursLogo ${logoObject} 0 R >>`: '';
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${width} ${height}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >>${imageResources} >> /Contents ${pageId+1} 0 R >>`);
    objects.push(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
    commands=[];
  }
  function finish(){
    objects[1]=`<< /Type /Pages /Kids [${pageIds.map(id=>id+' 0 R').join(' ')}] /Count ${pageIds.length} >>`;
    let pdf='%PDF-1.4\n';const offsets=[0];
    objects.forEach((object,index)=>{offsets.push(pdf.length);pdf+=`${index+1} 0 obj\n${object}\nendobj\n`;});
    const xref=pdf.length;
    pdf+=`xref\n0 ${objects.length+1}\n0000000000 65535 f \n`;
    pdf+=offsets.slice(1).map(offset=>`${String(offset).padStart(10,'0')} 00000 n \n`).join('');
    return pdf+`trailer\n<< /Size ${objects.length+1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  }
  function drawReplacementMark(x,y,width,height){
    // Emblème isolé du recto fourni. Le PDF ne contient aucune donnée du document photographié.
    const pixels='78daed99f95b54f719c5ff969ac4569398dac6246d9aa6311597a8b8ef111091457605641101110101050401d14164915dd941046411144410944576440111907d35fdccdc748ac00c334329f9a1f37c9f79eec09df99efb2ee79cf7de5f7ef9ffeb7ffd2a6fa87e58f3746272e2b700a6ed4d47787672506a744be7abdf029eecf2876681aefabe8e290fefff16f05c4b8fdbe668b4d95edf334eb4e460068687ec6e786fb0d5d964a76be0ebd4d5f77669f1bc7adb651a70fe5bf3837f3ff9b3f645bbda974d4b8be74943f5e10ba7bed0dfb64a4f7dbb93515a49fea26e373c3a3238323c343a3236313efbbfddef7a130ab3769d3501cce77aea6ad647af24dfeaec5dac94bd1b1a78d1de92569277fb4116fb663e2ecca978942b5919a50577cb1e44e4247bc48ab6391a2ed3545ba9b3f92be33d46fee7d24bf387c74617034f73673b5bfbdc0eb3bae66971f5021d6d1ee8466b5330bcebf93818fa396b79da50c99fe9aa2f3fb2f12be3bdea0e86a76ff844e6a4dc7f5a92555654525755d15853d954d7d2d9ded1dbbd40c2044f4c5ec6a9eb5e3f5a69ad31def399eed6d5063b56e96d23351cfcd160c7ca635bbe36d9fb67c35dbfd358c702d57a1b9d3de7ccf6ba981ff33e035adb106fe0b94507fb2745deca4dcda97838363ea6329eead686f0eca47d2e27c020ec387b01f20f477f9af6519dc4713eeb2fa6fbd75a6952543f9dd63be265677dfda22833e16577a7ca786adb9a2e27461c70b590054658644afe099febaa13c61d4ec6e76f05d5b435aa8ce7457b3371a63ce46fa7e02256306759fdf3f7efdfab86e7cdbb9ea8fb69f3c6e763adf58ae021440bc403bdc415641e749b07cf2747362888e7f8e5b388afcaf9a2f6227252342e58cbdf8892160ea617f6ec458742117995a5fd43832ae2111b9ba4436e96f3d6f3320d350e3e3db6454eeebe34da6d70d929262f1d22520d4f7b77275fd7f576f864be0e526441539012ceadbca1462918b0e8c0f060496d654c7e867bcc35c80d2150bc743fd6faa09c48225fffc6743fa40a99dfcc4aa4a4a94c05c14c4d4d35bc6e8b2fbc6b19ecb1dbd96c85cee619f42290f38a0f4b8592fed3f19d302107e081baa95e0040861bed74bfb738fcadd901a81b43e218e61f9a75a7b4ae0a99561052fdabd69bf712f92e7a24b3388d76b3e9f4bf7032a1003cc0d6596babd91cfdf1d41150413b58234aebaf6607be3f79f8a09ba553f895e0b458aeba7f58a1c2a6fe8bab2b6c4497f84d392dc3be2ce94782c64750fd602906b0c668cf72ed4d44ec6b937de48b38f3dfbf991fdce56c8a168b32e2a9a29efe3ec595223a2f9d74afb7d5c14bc8611e6969a15c1c13b7df6b6f6277f1225c12485cd4af79d4dfbee9b4aea1df5986115256dfdea22037f60d0ea497e47bc68ab6d8ebf32372aa974dd14d0e88891cd995e227e67a3e8e5c6cd69322b40cbfa7608898ef2273539d2303a8c379e4524f9df258a9b34511a2a6ebe914ea13ef81d91e9f98509c7c30c337eeded6b964af08bd28ac1afbce84fad26285cfca941a4688e4f3967a4c291444b7fe5724fe4bc3dd3fbb5b510641a931c4bf67e09d52c408b173158c7beed1d7f69f3fb9faf84e6a556530543ba65794191f907c2b2433e1f18b67234ada6c5894928bcc4dc173da87fa6014e91a95f1e012993e28638c6b6c7e464d5bd3c4e4a4b2f30578b01c0c9e3bcf9ae016203415902cd7def88dc93e2d4f5bca26a93897e62aa82a7bab30f9ccb640240b9a65e8c3736217577fc8ccf2d7479aebc914d3bd63981fa5c8af2516e7a886072da384e0d2ad678e4b591192816ad65a6911ab79d3f791a61a677239fabe4ecc1ae0215905558f1b5fb731f8ab101f86cde0f458c6f3fff4b5169c2cd64a7587e3581a7954a9b3192e45204e5ebd804630c479c587305aa214ad5daadc2982acfa06fbafa6c61090e9fe81c8509ca8f6bcd4c7e87aec923d0ca6e961632dbac86859545d0e18d5822366a1b1d1c4a26ce9d66810b2081ee4524e1509e7809985caf38e75310b70655a81768614761a73be18dbf9412ca20066baa6cb51907f586800f80bfded9f4a66d80db63abb9d4d3de344246b81d37d7ed5636a003cab244e4cc1b642178493190669018ed141782cf7e923c53574c66b6c629c1242f8b4bdec1071ae5a29da11e45eb0afe2aab338ccefa43eca63ac9bb76e27a7a6d89d06c78c098babc02876f4bc492bc98309d75a6a1276a5f04c9f8384bb1f902a25f4a2bd45baf50c092395ec0b35c17b5d7d3d086e73477b73673b48aa5b1b21e727f5cf130ab3685598504e7c56e96f9b53f1974baa8ec6e7bbe0d97ac6000aaa6caa13cc3311c0f8cd6950c1d9d2f9aaa9e3e593fa6a0a86a9ade8797956d903f49d7e3f75dd6b3a05cda995b2c5426c17c53788b437e1131cc2fc982fdaba5e1307fc4f52718e3c27dfde42b5c4e465c417dc05556ec5a33b45d97e8911a601e7e557b2ac5462d2c4d3a2a69a90324e3b11e4c635d265cf9aebb3cb8b0353a2e4e0e91dec07524543cdd3c6daead6065c3d5ae31e1d4cdea5c53027efad91111f60e09f85e995f810467d5f47080d5614dfeecb4ebe961e3b5f6dff7adf12a7fdbae7cda3da4a328e1aca8a8f3056c812b21592894c4a4a82aa520c55cd2fb031ae5157f9a894b8f35debeb5ed3f562b63f273eb2cc2a6227fd17d8c0e39d104ad8c1437c9cc2fd4f04b92bc53fe031f23f27cbaf32e2613f84e0c89ad4e6c4d3f6a68377ec1022a29c7815e7e87a3b0813cdec85c4c372942bd427abc566e021fb30c9dbfe5e9c0344743d234e29ff03f9e0ebf0e1d2e6c54263ccf07bd857748d9659294c7f3a9b91aa390b4c7af0cf5347dca283c512f66fc9504acb20a59b5989ec2bb43348b0f43f586a601ecc035d8dfdcf71bd5835d01222e23067554bf17015e0f7bd13a6f2330e589ac116f72298431a6497c445738d94017575d0cd92a5ee6048b284d69e930d2464b8f1bb13e2072e8129d11d3daadc8f423b2073ccaa7344c02137cb1d678df93584838f6e51c136a28b8835160bef774802699db5f677270ecd1e9981011302894e3c7af1747876b2e2f7eb9095672df5c2423b2076fa2b2227459499e0112ba23d5da382610ce9b20bf186ba2d823d78072de98039674409ff0c5472cd44c0e48e4050cc0ae2e91b143f4029adab62bdecee243eb044f4fdb4eb19f17e49918e61fe40b20ff515d6c9207790185c7632bee2c285ebf93850572c00cc18bbc8296d8851641ecc282d98f35191ac17b44c9458a3e363083dfa8e63f18c0bb10cf638e67d46d7c781598ca5e161cd3ae46e4540907eb12fb5d2222328f80c2dc316123d4ea30e09294aa1fac3afb151880b7b10939f81f051c6b62197a81961995c7121474446ba0eb85ae024f7ba984b9fb02cd35867e8e76c1ee8c63bc164be40a6176256a1a09efe3e18033a2da9ad64dac584f08e0d482dc963b8932e30339ba38f97124299296828a1c75d6e0505a444613338a09817f2fc420a09034953904422d6d9dbcd1004481607d02c0b63d02bf9235e146d828485c99adcf9de098754c3ee25253fcce5a25436cf0b1c49f47d1c9994a9edab69b1b71fdc8bcdcf20530daf5a1738eca8f6a2e4988b214cca863c421ae49a9e1d1a1d1e599c4799f31883f1713c79e1b327913929e50dd5752f9b31a8a80f167da99e830b374e41d2f8baad4172f760eafd7bc5ef162ec66b6272726874a4abf72d9342ef40ffc8d8d8d2e21120d17434e0d052b495ac1901c11a57462316353ee39313ef860696a4ad645535c5acecadcb457d51c912487317f3bf00f9536694';
    commands.push(`q ${width} 0 0 ${height} ${x} ${y} cm BI /W 48 /H 70 /BPC 8 /CS /RGB /F [/AHx /Fl] ID\n${pixels}>\nEI Q`);
  }
  return {text,box,rule,wrap,textWidth,drawHoursLogo,drawReplacementMark,endPage,finish};
}

// Un seul tableau détaillé sur une feuille A4, même avec plusieurs clients par jour.
function buildHoursPdf(entries, monthDate=activeMonth, clientId=null) {
  const year=monthDate.getFullYear(),month=monthDate.getMonth();
  const dayCount=new Date(year,month+1,0).getDate();
  const days=Array.from({length:dayCount},(_,index)=>({date:isoDate(new Date(year,month,index+1)),number:index+1,entries:[]}));
  const byDate=new Map(days.map(day=>[day.date,day]));
  for(const entry of entries)if(!clientId||entry.farmId===clientId)byDate.get(entry.date)?.entries.push(entry);
  const included=days.flatMap(day=>day.entries);
  const totalDuration=reportDuration(reportMinutes(included));
  const totalKmTenths=included.reduce((sum,entry)=>sum+Math.round(kilometresFor(entry)*10),0);
  const weekdayNames=['Dimanche','Lundi','Mardi','Mercredi','Jeudi','Vendredi','Samedi'];
  const distance=tenths=>(tenths/10).toLocaleString('fr-FR',{maximumFractionDigits:1});
  const navy='#203E53',green='#55782D',muted='#64716B',line='#CBD4CE',red='#AF3946';
  const pdf=createReportCanvas();
  const {text,box,rule,wrap,textWidth}=pdf;
  const headerHeight=32,totalsHeight=30,bodyBottom=64;
  const scope=clientId?getFarm(clientId).name:`Tous les ${contactNoun()}s`;
  const scopeLines=wrap(scope,219,10.5);
  const authorLines=state.profile.name?wrap('Établi par '+state.profile.name,219,8.5):[];
  const metaHeight=scopeLines.length*13+authorLines.length*10+(clientId?11:0);
  const mastheadHeight=Math.max(79,35+metaHeight);

  const records=[];
  for(const day of days){
    if(clientId&&!day.entries.length)continue;
    day.entries.sort(compareEntryStarts);
    const off=!day.entries.length&&isNonWorkingDay(day.date);
    for(const entry of day.entries.length?day.entries:[null]){
      const rateLine=entry&&clientId?`${appliedRate(entry).toLocaleString('fr-FR')} EUR/h · ${(amountCents(entry)/100).toLocaleString('fr-FR',{minimumFractionDigits:2})} EUR`:null;
      const detail=entry?(rateLine||getFarm(entry.farmId).name)+(entry.notes?' - '+entry.notes:''):off?absenceLabel(day.date):'-';
      records.push({day,entry,off,detail});
    }
  }
  const clientIds=[...new Set(included.map(entry=>entry.farmId))];
  const clientCodes=new Map(clientIds.map((id,index)=>[id,'C'+(index+1)]));
  const legendText=clientIds.map(id=>clientCodes.get(id)+' = '+getFarm(id).name).join(' ; ');
  const portraitBounds=[24,100,255,293,331,369,407,436,535,571];
  const layouts=[
    {width:595,height:842,bounds:portraitBounds,legend:[]},
    {width:595,height:842,bounds:portraitBounds,legend:wrap(legendText,547,8.5)}
  ];
  let fontScale=1,rows=[],layout,top,bodyTop,bounds,fitted=false;
  for(const candidate of (clientId?[layouts[0]]:layouts)){
    layout=candidate;bounds=layout.bounds;
    top=layout.height-mastheadHeight-layout.legend.length*12;
    bodyTop=top-headerHeight;
    const available=bodyTop-bodyBottom;
    const rowsAt=scale=>records.map(row=>{
        const detail=layout.legend.length&&row.entry?clientCodes.get(row.entry.farmId)+(row.entry.notes?' - Note : '+row.entry.notes:''):row.detail;
        const clientLines=wrap(detail,bounds[2]-bounds[1]-12,8.5*scale);
        return {...row,clientLines,height:Math.max(12.8*scale,(clientLines.length*9.7+3.1)*scale)};
      });
    const height=list=>list.reduce((sum,row)=>sum+row.height,0);
    let low=7/8.5,high=11/8.5;
    if(height(rowsAt(low))>available+.001)continue;
    if(height(rowsAt(high))<=available+.001)low=high;
    else for(let attempt=0;attempt<22;attempt++){
      const middle=(low+high)/2;
      if(height(rowsAt(middle))<=available)low=middle;else high=middle;
    }
    fontScale=low;rows=rowsAt(fontScale);fitted=true;break;
  }
  let pages;
  if(!fitted&&clientId){
    fontScale=1;rows=[];pages=[];let used=0;
    const available=bodyTop-bodyBottom;
    for(const row of records){
      const lines=wrap(row.detail,bounds[2]-bounds[1]-12,8.5);
      const maxLines=Math.max(1,Math.floor((available-4)/9.7));
      for(let start=0;start<lines.length;start+=maxLines){
        const clientLines=lines.slice(start,start+maxLines),height=Math.max(14,clientLines.length*9.7+4);
        if(rows.length&&used+height>available){pages.push(rows);rows=[];used=0}
        rows.push({...row,entry:start?null:row.entry,clientLines,height,contentHeight:height});used+=height;
      }
    }
    if(rows.length)pages.push(rows);fitted=!!pages.length;
  }
  if(!fitted)throw Error('Ce mois contient trop de texte pour une seule feuille A4 lisible. Les horaires restent conservés dans l’application.');
  // Le corps du tableau remplit la hauteur imprimable : le blanc devient de l'espace entre les lignes.
  if(!pages){
    const remaining=Math.max(0,bodyTop-bodyBottom-rows.reduce((sum,row)=>sum+row.height,0));
    const extra=Math.min(clientId?6:Infinity,remaining/Math.max(1,rows.length));
    pages=[rows.map(row=>({...row,contentHeight:row.height,height:row.height+extra}))];
  }
  const left=bounds[0],right=bounds[9],tableWidth=right-left;
  const center=column=>(bounds[column]+bounds[column+1])/2;
  function columnSize(value,column,size,bold=false){
    const fittedSize=Math.min(size,(bounds[column+1]-bounds[column]-6)/Math.max(.001,textWidth(value,1,bold)));
    if(fittedSize<7)throw Error('Une valeur est trop longue pour une colonne A4 lisible. Les données restent conservées dans l’application.');
    return fittedSize;
  }
  pages.forEach((pageRows,pageIndex)=>{
    const headerTop=layout.height-16,divider=layout.height-mastheadHeight+9;
    pdf.drawHoursLogo(left,headerTop-44,44);
    text('Relevé d’heures',left+56,headerTop-22,22,true,navy);
    text(`${capitalize(monthNames[month])} ${year}`,left+57,headerTop-38,11,true,'#28634E');
    const metaLeft=right-219;
    let metaY=headerTop-(44-metaHeight)/2-9;
    // Les noms longs agrandissent l'en-tête vers le bas sans empiéter sur le tableau.
    if(metaHeight>44)metaY=headerTop-9;
    if(clientId){text(capitalize(contactNoun()),metaLeft,metaY,8,false,muted);metaY-=11;}
    scopeLines.forEach(value=>{text(value,metaLeft,metaY,10.5,false,navy);metaY-=13;});
    authorLines.forEach(value=>{text(value,metaLeft,metaY,8.5,false,muted);metaY-=10;});
    rule(left,divider,right,divider,'#CDDAD2',0.8);
    rule(left,divider,left+44,divider,'#28634E',2);
    layout.legend.forEach((value,index)=>text(value,left,divider-13-index*12,8.5,false,muted));
    box(left,bodyTop,tableWidth,headerHeight,'#EAF0E4');
    text('Jour',center(0),top-21,10,true,navy,'center');
    const detailLabel=clientId?'Taux horaire / montant / notes':`${capitalize(contactNoun())} / notes`;
    text(detailLabel,center(1),top-21,columnSize(detailLabel,1,10,true),true,navy,'center');
    text('Matin',(bounds[2]+bounds[4])/2,top-11,10,true,navy,'center');
    text('Après-midi',(bounds[4]+bounds[6])/2,top-11,10,true,navy,'center');
    for(const [column,label] of [[2,'Début'],[3,'Fin'],[4,'Début'],[5,'Fin']])text(label,center(column),top-27,9,true,navy,'center');
    text('Pause',center(6),top-12,8.5,true,navy,'center');
    text('(min)',center(6),top-27,8,false,navy,'center');
    text('Heures',center(7),top-12,10,true,navy,'center');
    text('h / min (centièmes)',center(7),top-27,8,false,navy,'center');
    text('Km',center(8),top-21,10,true,navy,'center');
    rule(bounds[2],top-16,bounds[6],top-16);
    rule(left,top,right,top);rule(left,bodyTop,right,bodyTop);
    let rowTop=bodyTop;
    for(const row of pageRows){
      const color=row.entry?navy:row.off?red:muted;
      if(row.day.number%2===0)box(left,rowTop-row.height,tableWidth,row.height,'#F6F8F5');
      const y=rowTop-(row.height-row.contentHeight)/2-9.7*fontScale,weekday=weekdayNames[localDate(row.day.date).getDay()];
      const cellY=rowTop-(row.height-12.8*fontScale)/2-9.7*fontScale;
      const dateLabel=`${weekday} ${String(row.day.number).padStart(2,'0')}`;
      text(dateLabel,left+4,cellY,columnSize(dateLabel,0,8.5*fontScale),false,color);
      row.clientLines.forEach((detail,index)=>text(detail,bounds[1]+6,y-index*9.7*fontScale,8.5*fontScale,false,color));
      const entry=row.entry;
      const values=entry?[entry.morningStart||'-',entry.morningEnd||'-',entry.afternoonStart||'-',entry.afternoonEnd||'-',String(Number(entry.breakMinutes)||0),reportDuration(Math.round(hoursFor(entry)*60)),distance(Math.round(kilometresFor(entry)*10))]:Array(7).fill('-');
      values.forEach((value,index)=>text(value,center(index+2),cellY,columnSize(value,index+2,(index===5?9.5:9)*fontScale,index===5&&!!entry),index===5&&!!entry,color,'center'));
      rowTop-=row.height;rule(left,rowTop,right,rowTop);
    }
    bounds.forEach((x,index)=>rule(x,[3,5].includes(index)?top-16:top,x,rowTop));
    if(pageIndex===pages.length-1){
      box(left,rowTop-totalsHeight,tableWidth,totalsHeight,'#EAF0E4');
      text('TOTAL DU MOIS',left+10,rowTop-20,12,true,green);
      if(clientId)text(totalRevenue(included).toLocaleString('fr-FR',{minimumFractionDigits:2,maximumFractionDigits:2})+' EUR',bounds[6]-8,rowTop-20,12,true,navy,'right');
      text(totalDuration,center(7),rowTop-20,columnSize(totalDuration,7,12,true),true,navy,'center');
      text(distance(totalKmTenths),center(8),rowTop-20,columnSize(distance(totalKmTenths),8,12,true),true,navy,'center');
      [left,bounds[7],bounds[8],right].forEach(x=>rule(x,rowTop,x,rowTop-totalsHeight));
      rule(left,rowTop-totalsHeight,right,rowTop-totalsHeight);
    }
    const business=[state.profile.company,state.profile.town].filter(Boolean).join(' - ');
    if(business)wrap(business,tableWidth-45,8).forEach((value,index)=>text(value,left,23-index*9,8,false,muted));
    text(`${pageIndex+1} / ${pages.length}`,right,18,8,false,muted,'right');
    pdf.endPage(layout.width,layout.height);
  });
  return pdf.finish();
}

function monthlyFarmTable(entries, month) {
  const year=month.getFullYear(), index=month.getMonth();
  const length=new Date(year,index+1,0).getDate();
  const days=[], byDate=new Map(), weeks=[];
  for(let n=1;n<=length;n++){
    const date=new Date(year,index,n), key=isoDate(date);
    if(n===1||date.getDay()===1)weeks.push({first:n-1,count:0,minutes:0,worked:false});
    const week=weeks.at(-1);
    week.count++;
    const day={date,byFarm:new Map(),minutes:0,week,absence:''};
    days.push(day);
    byDate.set(key,day);
  }
  const farms=new Map();
  for(const farm of activeFarms()){
    if(farm.id!=='lcdc'||farm.name!=='Client principal')farms.set(farm.id,{name:farm.name,minutes:0});
  }
  for(const entry of entries){
    const day=byDate.get(entry.date);
    if(!day)continue;
    if(!farms.has(entry.farmId))farms.set(entry.farmId,{name:getFarm(entry.farmId).name,minutes:0});
    const mins=Math.round(hoursFor(entry)*60);
    day.byFarm.set(entry.farmId,(day.byFarm.get(entry.farmId)||0)+mins);
    day.minutes+=mins;
    day.week.minutes+=mins;
    day.week.worked=true;
    farms.get(entry.farmId).minutes+=mins;
  }
  for(const key of state.nonWorkingDays){
    const day=byDate.get(key);
    if(day&&!day.byFarm.size)day.absence=absenceLabel(key);
  }
  return {days,weeks,farms,total:weeks.reduce((sum,week)=>sum+week.minutes,0)};
}

function buildMonthlyFarmPdf(entries,month){
  const table=monthlyFarmTable(entries,month);
  const pdf=createReportCanvas(), {text,box,rule,wrap,textWidth}=pdf;
  const green='#1B6048',ink='#213C44',muted='#526B70',line='#AABDB5',white='#FFFFFF';
  const all=[...table.farms.entries()];
  const recorded=new Set(table.days.flatMap(day=>[...day.byFarm.keys()]));
  const used=all.filter(([id])=>recorded.has(id));
  const idle=all.filter(([id])=>!recorded.has(id));
  const portraitCapacity=6, landscapeCapacity=10;
  // Une fiche sans saisie peut compléter la grille, sans imposer une deuxième feuille.
  const columns=used.length&&all.length>landscapeCapacity?used:[...used,...idle];
  const pages=Math.max(1,Math.ceil(columns.length/landscapeCapacity));
  const landscape=Math.ceil(columns.length/pages)>portraitCapacity;
  const pageWidth=landscape?842:595, pageHeight=landscape?595:842;
  const monthLabel=pdfMonthLabel(isoDate(month).slice(0,7));
  const weekDays=['Dim.','Lun.','Mar.','Mer.','Jeu.','Ven.','Sam.'];
  function duration(minutes){
    const hours=Math.floor(minutes/60), remainder=minutes%60;
    return remainder?hours+' h '+String(remainder).padStart(2,'0'):hours+' h';
  }
  for(let page=0;page<pages;page++){
    const group=columns.slice(Math.ceil(page*columns.length/pages),Math.ceil((page+1)*columns.length/pages));
    const pageDays=table.days.map(day=>{
      if(!day.byFarm.size)return null;
      if(pages===1)return day.minutes;
      const shown=group.filter(([id])=>day.byFarm.has(id));
      return shown.length?shown.reduce((sum,[id])=>sum+day.byFarm.get(id),0):null;
    });
    const left=23,right=pageWidth-23,start=73,weekTotal=right-58,dayTotal=weekTotal-56;
    const top=pageHeight-(landscape?69:90);
    const count=Math.max(1,group.length), width=(dayTotal-start)/count;
    const headerSize=width<70?8.5:9;
    const headers=group.map(([,farm])=>wrap(farm.name,width-5,headerSize));
    const maxLines=Math.min(8,Math.max(1,...headers.map(lines=>lines.length)));
    const headerH=Math.max(32,maxLines*10+12);
    const body=top-headerH, bottom=landscape?62:87, rowH=(body-bottom)/table.days.length;
    const cell=(value,x,y,size=9,bold=false,color=ink)=>text(value,x,y,size,bold,color,'center');
    pdf.drawHoursLogo(left,top+22,36);
    text('Tableau mensuel par exploitation',69,top+48,11,false,muted);
    text(monthLabel,69,top+24,22,true,green);
    if(state.profile.name){
      const nameWidth=textWidth(state.profile.name,9);
      if(nameWidth<230)text(state.profile.name,right,top+29,9,false,ink,'right');
    }
    box(left,body,right-left,headerH,green);
    const headerMid=body+headerH/2-3;
    cell('Date',(left+start)/2,headerMid,9,true,white);
    cell('Jour',(dayTotal+weekTotal)/2,headerMid,9,true,white);
    cell('Semaine',(weekTotal+right)/2,headerMid,9,true,white);
    if(!group.length)cell('Exploitations',(start+dayTotal)/2,headerMid,9,false,white);
    headers.forEach((lines,i)=>{
      const visible=lines.slice(0,maxLines);
      if(visible.length<lines.length)visible[maxLines-1]=visible[maxLines-1].slice(0,-3)+'...';
      const center=start+(i+.5)*width;
      visible.forEach((s,j)=>cell(s,center,headerMid+(visible.length-1)*5-10*j,headerSize,false,white));
    });
    table.days.forEach((day,i)=>{
      const y=body-i*rowH, base=y-rowH/2-3;
      if(day.absence)box(left,y-rowH,weekTotal-left,rowH,'#EAF1EE');
      else if(i%2)box(left,y-rowH,weekTotal-left,rowH,'#F5F8F6');
      text(weekDays[day.date.getDay()]+' '+String(i+1).padStart(2,'0'),left+5,base,8.4,false,ink);
      if(day.absence){
        const reason=wrap(day.absence,dayTotal-start-12,8.5).slice(0,2);
        reason.forEach((s,j)=>cell(s,(start+dayTotal)/2,base+(reason.length-1)*4-j*8,8.5,false,muted));
      }else{
        group.forEach(([id],j)=>{
          if(day.byFarm.has(id))cell(duration(day.byFarm.get(id)),start+(j+.5)*width,base);
          if(j)rule(start+j*width,y,start+j*width,y-rowH,line,.35);
        });
      }
      if(pageDays[i]!==null)cell(duration(pageDays[i]),(dayTotal+weekTotal)/2,base,9,true);
      rule(left,y-rowH,weekTotal,y-rowH,line,.35);
    });
    table.weeks.forEach(week=>{
      const y=body-week.first*rowH, h=week.count*rowH;
      box(weekTotal,y-h,right-weekTotal,h,'#E7F1EC');
      rule(left,y,right,y,green,.72);
      const days=pageDays.slice(week.first,week.first+week.count).filter(minutes=>minutes!==null);
      if(days.length)cell(duration(days.reduce((sum,m)=>sum+m,0)),(weekTotal+right)/2,y-h/2-3,9,true,green);
    });
    box(left,bottom-26,right-left,26,green);
    for(const x of [left,start,dayTotal,weekTotal,right])rule(x,body,x,bottom,line,.55);
    text('Mois',left+5,bottom-16,9,true,white);
    group.forEach(([,farm],i)=>cell(duration(farm.minutes),start+(i+.5)*width,bottom-16,9,true,white));
    const pageTotal=group.reduce((sum,[,farm])=>sum+farm.minutes,0);
    cell(duration(pageTotal),(dayTotal+right)/2,bottom-16,11,true,white);
    if(pages===1){
      text('Les semaines commencent le lundi. Seules les heures du mois sont comptées.',left,bottom-42,8,false,muted);
    }else{
      text('Sous-totaux des exploitations de cette page.',left,bottom-40,8,false,muted);
      if(page===pages-1)text('Total du mois (toutes exploitations)   '+duration(table.total),left,bottom-53,9,true,green);
      text('Page '+(page+1)+' / '+pages,right,bottom-40,8,false,muted,'right');
    }
    pdf.endPage(pageWidth,pageHeight);
  }
  return pdf.finish();
}

function pdfMonthLabel(monthKey){
  const [year,month]=monthKey.split('-');
  return `${capitalize(monthNames[Number(month)-1])} ${year}`;
}
function entriesForPdfMonth(monthKey){
  return state.entries.filter(entry=>entry.date.slice(0,7)===monthKey);
}
function renderPdfMonthPicker(){
  const select=$('#pdfMonthSelect');
  if(!select)return;
  const calendarMonth=isoDate(activeMonth).slice(0,7);
  const months=new Set([isoDate(new Date()).slice(0,7),calendarMonth]);
  for(const entry of state.entries){
    if(/^\d{4}-(0[1-9]|1[0-2])-\d{2}$/.test(entry.date))months.add(entry.date.slice(0,7));
  }
  for(const date of state.nonWorkingDays)months.add(date.slice(0,7));
  // Un choix manuel reste sélectionné pendant les mises à jour des données.
  const selected=select.dataset.calendarMonth===calendarMonth&&months.has(select.value)?select.value:calendarMonth;
  const values=[...months].sort().reverse();
  if(select.dataset.months!==values.join(',')){
    select.replaceChildren(...values.map(value=>{
      const option=document.createElement('option');option.value=value;option.textContent=pdfMonthLabel(value);return option;
    }));
    select.dataset.months=values.join(',');
  }
  select.value=selected;select.dataset.calendarMonth=calendarMonth;
  const entries=entriesForPdfMonth(selected),days=new Set(entries.map(entry=>entry.date)).size;
  const minutes=entries.reduce((sum,entry)=>sum+Math.round(hoursFor(entry)*60),0);
  const hours=`${Math.floor(minutes/60)} h ${String(minutes%60).padStart(2,'0')}`;
  const offCount=state.nonWorkingDays.filter(d=>d.startsWith(selected+'-')).length;
  $('#pdfMonthSummary').textContent=entries.length?`${days} ${days>1?'journées':'journée'} · ${hours} · ${displayKm(totalKm(entries))}`:offCount?`${offCount} jour${offCount>1?'s':''} non travaillé${offCount>1?'s':''}`:'Aucune heure enregistrée pour ce mois.';
}
const previewDialog=$('#pdfPreview');
let currentPdf=null;

function updatePreviewButtons(doc){
  const busy=doc.busy;
  for(const id of ['pdfLayout','pdfScopeClient','pdfConfigureReplacement'])$('#'+id).disabled=busy;
  for(const id of ['pdfPrint','pdfSave','pdfShare'])$('#'+id).disabled=busy||!doc.ready;
  $('#pdfPrevPage').disabled=busy||doc.page<=0;
  $('#pdfNextPage').disabled=busy||doc.page+1>=doc.count;
  $('#pdfZoom').disabled=busy||!doc.ready;
}
function resetPdfPreview(){
  const doc=currentPdf;
  currentPdf=null;
  $('#pdfPaper').replaceChildren();
  $('#pdfPaper').classList.remove('zoomed');
  if(doc?.url)URL.revokeObjectURL(doc.url);
}
previewDialog.addEventListener('close',()=>{if(!previewDialog.open)resetPdfPreview()});

async function renderPreviewPage(doc,index){
  if(doc.busy)return;
  doc.busy=true;updatePreviewButtons(doc);
  $('#pdfPreviewStatus').textContent='Chargement de la page…';
  try{
    const result=await doc.plugin.previewPage({data:doc.data,page:index});
    if(currentPdf!==doc||!previewDialog.open)return;
    const image=new Image();
    image.alt='Page '+(index+1)+' du relevé de '+doc.label;
    image.src='data:image/png;base64,'+result.image;
    await image.decode();
    if(currentPdf!==doc||!previewDialog.open)return;
    const paper=$('#pdfPaper');paper.replaceChildren(image);paper.scrollTo(0,0);
    doc.page=index;doc.count=result.pageCount;doc.ready=true;
    $('#pdfPageNumber').textContent='Page '+(index+1)+' sur '+doc.count;
    $('#pdfPageTools').hidden=false;
    $('#pdfPreviewStatus').textContent='';
    $('#pdfRetry').hidden=true;
  }catch(error){
    if(currentPdf===doc){
      $('#pdfPreviewStatus').textContent='Aperçu indisponible. '+error.message;
      doc.retryPage=index;$('#pdfRetry').hidden=false;
    }
  }finally{doc.busy=false;if(currentPdf===doc)updatePreviewButtons(doc)}
}
function monthPdfChoice(month){
  try{
    const choice=JSON.parse(localStorage.getItem('lcmc-pdf-choice-'+month));
    if(choice&&['detail','farms','client','replacement'].includes(choice.layout))return choice;
  }catch{/* Une ancienne préférence illisible ne bloque pas l’export. */}
  return {layout:'detail'};
}
function changeMonthPdf(month,changes){
  const choice={...monthPdfChoice(month),...changes};
  const result=openMonthlyPdf(month,choice);
  if(result===false)return false;
  if(choice.layout==='client'&&!choice.clientId)choice.clientId=$('#pdfScopeClient').value;
  try{localStorage.setItem('lcmc-pdf-choice-'+month,JSON.stringify(choice))}
  catch{toast('Le choix du modèle ne pourra pas être mémorisé sur cet appareil.')}
  return result;
}
function openMonthlyPdf(month,choice=monthPdfChoice(month)){
  if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)){toast('Choisis un mois');return false}
  const {layout}=choice;
  previewDialog.dataset.month=month;
  $('#pdfLayoutField').hidden=false;
  $('#pdfLayout').value=layout;
  $('#pdfClientField').hidden=layout!=='client';
  $('#pdfConfigureReplacement').hidden=layout!=='replacement';
  let clientId=null,sheet=null;
  if(layout==='client'){
    const ids=[...new Set(entriesForPdfMonth(month).map(entry=>entry.farmId).filter(Boolean))];
    const picker=$('#pdfScopeClient');
    picker.replaceChildren(new Option('Choisir un '+contactNoun(),''),
      ...ids.map(id=>new Option(getFarm(id).name,id)));
    clientId=ids.includes(choice.clientId)?choice.clientId:!choice.clientId&&ids.length===1?ids[0]:'';
    picker.value=clientId;
    if(!clientId){
      resetPdfPreview();
      $('#pdfPreviewScope').textContent=pdfMonthLabel(month);
      $('#pdfPageTools').hidden=true;$('#pdfRetry').hidden=true;
      $('#pdfPreviewStatus').textContent=ids.length?'Choisis un '+contactNoun()+' pour afficher son relevé.':'Aucune heure enregistrée pour ce mois.';
      updatePreviewButtons({busy:false,ready:false,page:0,count:0});
      if(!previewDialog.open)previewDialog.showModal();
      return;
    }
  }else if(layout==='replacement'){
    sheet=monthlyReplacement(month,choice.sheet);
    clientId=sheet.farmId;
  }
  return renderPdfDocument(month,clientId,sheet?.options,layout,sheet?.shifts);
}
function openPdfPreview(monthKey,clientId=null,replacement=null){
  if(previewDialog.open)return;
  if(!clientId&&!replacement)return openMonthlyPdf(monthKey);
  delete previewDialog.dataset.month;
  $('#pdfLayoutField').hidden=true;
  return renderPdfDocument(monthKey,clientId,replacement,'detail');
}
$('#pdfLayout').onchange=event=>changeMonthPdf(previewDialog.dataset.month,{layout:event.target.value});
$('#pdfScopeClient').onchange=event=>changeMonthPdf(previewDialog.dataset.month,{clientId:event.target.value});
$('#pdfConfigureReplacement').onclick=()=>{
  const month=previewDialog.dataset.month;
  const sheet=monthlyReplacement(month,monthPdfChoice(month).sheet);
  openReplacement(month,sheet.farmId,sheet);
};
function renderPdfDocument(monthKey,clientId,replacement,layout,shifts=replacementDraft){
  if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(monthKey)){toast('Choisis un mois');return}
  const entries=entriesForPdfMonth(monthKey).filter(e=>!clientId||e.farmId===clientId);
  if(!replacement&&!entries.length&&clientId){toast('Aucune saisie pour ce relevé');return}
  try{
    const month=localDate(monthKey+'-01');
    const matrix=layout==='farms'&&!clientId&&!replacement;
    let pdf;
    if(matrix)pdf=buildMonthlyFarmPdf(entries,month);
    else if(replacement)pdf=buildReplacementPdf(month,shifts,replacement);
    else pdf=buildHoursPdf(entries,month,clientId);
    const farm=clientId?getFarm(clientId).name:'';
    const slug=farm.normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]+/gi,'-').replace(/^-|-$/g,'').slice(0,60);
    const prefix=matrix?'tableau-exploitations-':replacement?'remplacement-':'heures-lcmc-';
    const name=prefix+(slug?slug+'-':'')+monthKey+'-'+Date.now()+'.pdf';
    const label=(matrix?'Tableau par exploitation':replacement?['Feuille de remplacement',farm].filter(Boolean).join(' · '):(farm||'Tous les '+contactNoun()+'s'))+' · '+pdfMonthLabel(monthKey);
    const cap=window.Capacitor,native=!!cap?.isNativePlatform?.();
    const doc={label,name,native,page:0,count:0,ready:false,busy:false};
    if(native){
      doc.plugin=cap.Plugins?.LcmcPrint||cap.registerPlugin('LcmcPrint');
      doc.data=btoa(pdf);
    }else{
      doc.file=new File([pdf],name,{type:'application/pdf'});
      doc.url=URL.createObjectURL(doc.file);
    }
    if(currentPdf)resetPdfPreview();
    currentPdf=doc;
    $('#pdfPreviewScope').textContent=label;
    $('#pdfPageTools').hidden=true;$('#pdfRetry').hidden=true;
    $('#pdfPreviewStatus').textContent='';
    $('#pdfShare').hidden=!native&&!navigator.canShare?.({files:[doc.file]});
    $('#pdfZoom').textContent='Agrandir';$('#pdfZoom').setAttribute('aria-pressed','false');
    if(!previewDialog.open)previewDialog.showModal();
    if(native)return renderPreviewPage(doc,0);
    const frame=document.createElement('iframe');frame.title='Relevé PDF de '+label;
    frame.src=doc.url+'#view=FitH';$('#pdfPaper').replaceChildren(frame);
    doc.frame=frame;doc.ready=true;updatePreviewButtons(doc);
    if(navigator.pdfViewerEnabled===false){
      const link=document.createElement('a');link.href=doc.url;link.target='_blank';link.rel='noopener';
      link.textContent='Ouvrir le PDF dans un lecteur';$('#pdfPaper').replaceChildren(link);
    }
  }catch(error){
    if(replacement&&$('#replacementDialog').open){$('#replacementStatus').textContent=error.message;return false}
    if(previewDialog.open)previewDialog.close();
    resetPdfPreview();
    (clientId&&!previewDialog.dataset.month?reportNotice:toast)('Aperçu impossible. '+error.message);
    return false;
  }
}
$('#pdfPrevPage').onclick=()=>renderPreviewPage(currentPdf,currentPdf.page-1);
$('#pdfNextPage').onclick=()=>renderPreviewPage(currentPdf,currentPdf.page+1);
$('#pdfRetry').onclick=()=>renderPreviewPage(currentPdf,currentPdf.retryPage);
$('#pdfZoom').onclick=()=>{
  const enlarged=$('#pdfPaper').classList.toggle('zoomed');
  $('#pdfZoom').setAttribute('aria-pressed',String(enlarged));
  $('#pdfZoom').textContent=enlarged?'Ajuster':'Agrandir';
};

async function savePreviewPdf(doc){
  if(!doc.native){
    const link=document.createElement('a');link.href=doc.url;link.download=doc.name;
    document.body.appendChild(link);link.click();link.remove();return 'Téléchargement du PDF demandé.';
  }
  const fs=window.Capacitor.Plugins.Filesystem;
  let permission=await fs.checkPermissions();
  if(permission.publicStorage!=='granted')permission=await fs.requestPermissions();
  if(permission.publicStorage!=='granted')throw Error('Accès aux documents refusé.');
  const options={path:'LCMC/'+doc.name,directory:'DOCUMENTS'};
  await fs.writeFile({...options,data:doc.data,recursive:true});
  if((await fs.readFile(options)).data!==doc.data)throw Error('Vérification du PDF impossible.');
  return 'Enregistré dans Documents → LCMC sous '+doc.name;
}
async function previewAction(action){
  const doc=currentPdf;
  if(!doc?.ready||doc.busy)return;
  doc.busy=true;updatePreviewButtons(doc);
  let notice='';
  try{
    if(action==='save')notice=await savePreviewPdf(doc);
    if(action==='share'){
      if(doc.native)await doc.plugin.sharePdf({data:doc.data,name:doc.name});
      else await navigator.share({files:[doc.file],title:doc.label});
    }
    if(action==='print'){
      if(doc.native)await doc.plugin.printPdf({data:doc.data,title:doc.label});
      else{
        try{
          if(!doc.frame?.isConnected)throw Error();
          doc.frame.contentWindow.focus();doc.frame.contentWindow.print();
        }catch{
          const tab=window.open(doc.url,'_blank');
          if(!tab)throw Error('Autorise l’ouverture du PDF dans ton navigateur.');
          tab.opener=null;notice='Utilise la commande Imprimer du lecteur PDF.';
        }
      }
    }
  }catch(error){if(error.name!=='AbortError')notice=error.message||'Cette action a échoué.';}
  finally{
    doc.busy=false;
    if(currentPdf===doc){$('#pdfPreviewStatus').textContent=notice;updatePreviewButtons(doc)}
  }
}
$('#pdfSave').onclick=()=>previewAction('save');
$('#pdfPrint').onclick=()=>previewAction('print');
$('#pdfShare').onclick=()=>previewAction('share');

function openClientReport(id){
  const select=$('#reportClient');const archived=new Set(state.deletedFarmIds);
  const farms=state.farms.filter(f=>!archived.has(f.id)||state.entries.some(e=>e.farmId===f.id));
  select.replaceChildren(...farms.map(f=>new Option(f.name+(archived.has(f.id)?' (archivé)':''),f.id)));
  select.value=id;const current=isoDate(activeMonth).slice(0,7);
  const months=state.entries.filter(e=>e.farmId===id).map(e=>e.date.slice(0,7)).sort();
  $('#reportMonth').value=months.includes(current)?current:months.at(-1)||current;refreshClientReport();$('#clientReportDialog').showModal();
}
function clientReportData(){
  const id=$('#reportClient').value,month=$('#reportMonth').value;
  const entries=/^\d{4}-(0[1-9]|1[0-2])$/.test(month)?entriesForPdfMonth(month).filter(e=>e.farmId===id).sort((a,b)=>a.date.localeCompare(b.date)||(a.morningStart||a.afternoonStart||'').localeCompare(b.morningStart||b.afternoonStart||'')):[];
  return {id,month,entries};
}
function refreshClientReport(){
  const {entries}=clientReportData();
  $('#clientReportSummary').textContent=entries.length?`${displayHours(entries.reduce((h,e)=>h+hoursFor(e),0))} · ${displayKm(totalKm(entries))} · ${euro(totalRevenue(entries))}`:'Aucune heure enregistrée pour cette fiche ce mois-ci.';
  $('#clientPreviewPdf').disabled=!entries.length;
  $('#clientReportResult').hidden=true;
}
function reportNotice(message){const el=$('#clientReportResult');el.textContent=message;el.hidden=false}
$('#reportMonth').oninput=$('#reportClient').onchange=refreshClientReport;
$('#clientReportForm').onsubmit=e=>{e.preventDefault();const {id,month}=clientReportData();openPdfPreview(month,id)};

// Crée les demi-journées à partir des intervalles réels, y compris les interventions multiples.
function replacementShifts(entries){
  return entries.map(entry=>{
    const slots=['morning','afternoon'].map(period=>{
      const start=entry[period+'Start']||'',end=entry[period+'End']||'';
      return {period,start,end,minutes:Math.round(decimalHours(start,end)*60)};
    });
    const pauses=Math.min(slots[0].minutes+slots[1].minutes,Math.max(0,Number(entry.breakMinutes)||0));
    return {entry,slots,pauses,morningPause:Math.max(0,pauses-slots[1].minutes),extra:[0,0]};
  });
}
function replacementPages(month,shifts,options){
  const days=new Date(month.getFullYear(),month.getMonth()+1,0).getDate();
  const daily=Array.from({length:days},()=>[[],[]]);
  const monthKey=isoDate(month).slice(0,7);
  for(const shift of shifts){
    const {entry,slots,pauses,morningPause,extra}=shift;
    if(!entry.date.startsWith(monthKey+'-'))continue;
    const day=daily[Number(entry.date.slice(-2))-1];
    if(!day)continue;
    const first=slots[0].start||slots[0].end?0:1;
    slots.forEach((slot,i)=>{
      if(!slot.start&&!slot.end)return;
      const net=slot.minutes-(i===0?morningPause:pauses-morningPause);
      const premium=options.mode==='split'?extra[i]:0;
      const classify=options.mode!=='paper'&&slot.start&&slot.end;
      if(classify&&(net<0||premium<0||premium>net))throw Error('Vérifie les pauses et les heures majorées.');
      day[i].push({start:slot.start,end:slot.end,normal:classify?net-premium:null,premium:classify?premium:null,km:options.km&&i===first?kilometresFor(entry):0});
    });
  }
  const pages=[];let rows=[];
  for(const [index,periods] of daily.entries()){
    const day=index+1;
    if(day===22&&rows.length){pages.push(rows);rows=[];}
    const group=periods.flatMap((list,p)=>(list.length?list.sort((a,b)=>a.start.localeCompare(b.start)):[{}]).map(row=>({...row,day,period:p?'a-midi':'matin'})));
    if(rows.length&&rows.length+group.length>42){pages.push(rows);rows=[];}
    for(const row of group){if(rows.length===42){pages.push(rows);rows=[];}rows.push(row);}
  }
  if(rows.length>38){
    let cut=36;while(cut>1&&rows[cut-1].day===rows[cut].day)cut--;
    if(cut===1)cut=36;pages.push(rows.splice(0,cut));
  }
  if(rows.length)pages.push(rows);
  return pages;
}
function buildReplacementPdf(month,shifts,options){
  const pdf=createReportCanvas();
  const {text,rule,box,wrap}=pdf;
  const ink='#202520',grid='#454B45',green='#215F45';
  const edges=[28,49,94,152,211,269,327,420,567];
  const cells=[['DATE'],['Heure de','début'],['Heure de','fin'],['Heures','normales'],['Heures','majorées'],['Déplacement'],['KM domicile / exploitation']];
  const pages=replacementPages(month,shifts,options);
  const label=capitalize(monthNames[month.getMonth()])+' '+month.getFullYear();
  const formatH=minutes=>(minutes/60).toFixed(2).replace('.',',');
  function headerField(x,y,w,h,caption,value){
    text(caption,x+5,y-10,7,false,ink);
    if(!value)return;
    let size=10,lines=wrap(value,w-12,size);
    while(size>7&&lines.length*(size+1)>h-15){size-=0.5;lines=wrap(value,w-12,size);}
    if(lines.length*(size+1)>h-15)throw Error('Raccourcis le nom ou l’adresse pour que le texte tienne dans l’en-tête.');
    lines.forEach((s,i)=>text(s,x+5,y-21-i*(size+1),size,false,ink));
  }
  for(const [p,rows] of pages.entries()){
    pdf.drawReplacementMark(30,754,27,40);
    text('Service de',62,780,11,true,green);text('Remplacement',62,765,11,true,green);
    text('Loire-Atlantique',62,751,8,false,green);
    const left=177,mid=359,right=567,top=815,split=775,bottom=721;
    for(const x of [left,mid,right])rule(x,top,x,bottom,grid);
    for(const y of [top,split,bottom])rule(left,y,right,y,grid);
    headerField(left,top,mid-left,top-split,'Agent · nom et prénom',options.agent);
    headerField(mid,top,right-mid,top-split,'Adhérent · nom et prénom',options.member);
    headerField(left,split,mid-left,split-bottom,'Mois et année',label);
    headerField(mid,split,right-mid,split-bottom,'Nom et adresse de l’exploitation',options.address);
    const tableTop=710,body=683,rh=15,bottomY=body-rows.length*rh;
    box(edges[0],body,edges.at(-1)-edges[0],tableTop-body,'#F1F4F0');
    cells.forEach((lines,i)=>{
      const center=i===0?(edges[0]+edges[2])/2:(edges[i+1]+edges[i+2])/2;
      lines.forEach((s,j)=>text(s,center,tableTop-(lines.length===1?17:11)-j*10,8.5,true,ink,'center'));
    });
    edges.forEach((x,i)=>rule(x,i===1?body:tableTop,x,bottomY,grid));
    rule(edges[0],tableTop,edges.at(-1),tableTop,grid);rule(edges[0],body,edges.at(-1),body,grid);
    rows.forEach((row,i)=>{
      const y=body-i*rh,dayStart=!i||rows[i-1].day!==row.day;
      const values=[dayStart?row.day:'',row.period,row.start,row.end,row.normal==null?'':formatH(row.normal),row.premium?formatH(row.premium):'','',row.km?String(row.km).replace('.',','):''];
      values.forEach((v,j)=>{if(v!==''&&v!=null)text(v,(edges[j]+edges[j+1])/2,y-10.5,8.7,false,ink,'center');});
      rule(edges[0],y-rh,edges.at(-1),y-rh,grid,rows[i+1]?.day===row.day ? 0.35 : 0.7);
    });
    if(p===pages.length-1){
      const y=bottomY-22;
      text('Date et signature de l’exploitant',edges[0],y,10,true,ink);
      rule(edges[0],y-52,265,y-52,grid);
    }
    text(label+'   /   '+(p+1)+' sur '+pages.length,edges.at(-1),18,8,false,ink,'right');
    pdf.endPage();
  }
  return pdf.finish();
}
// Ne retenir une répartition manuelle que tant que les horaires et la pause correspondent.
function replacementShiftKey(shift){
  const e=shift.entry;
  return JSON.stringify([e.id,e.date,e.morningStart,e.morningEnd,e.afternoonStart,e.afternoonEnd,shift.pauses]);
}
function monthlyReplacement(month,saved){
  const farmId=saved?.farmId||'';
  const farm=farmId&&state.farms.find(f=>f.id===farmId);
  const entries=farmId?entriesForPdfMonth(month).filter(e=>e.farmId===farmId):[];
  if(farmId&&!farm&&!entries.length)return monthlyReplacement(month,null);
  const shifts=replacementShifts(entries.sort((a,b)=>a.date.localeCompare(b.date)));
  const adjustments=new Map(Array.isArray(saved?.adjustments)?saved.adjustments:[]);
  for(const shift of shifts){
    const adjustment=adjustments.get(replacementShiftKey(shift));
    if(adjustment){shift.morningPause=adjustment.morningPause;shift.extra=adjustment.extra.slice()}
  }
  const options={agent:state.profile.name,member:farm?.name||'',address:[farm?.name,farm?.town].filter(Boolean).join(', '),mode:'paper',km:false,...saved?.options};
  return {farmId,options,shifts};
}
let replacementDraft=[];
function replacementRefresh(){
  const id=$('#replacementFarm').value,month=$('#replacementMonth').value;
  const entries=id&&/^\d{4}-(0[1-9]|1[0-2])$/.test(month)?entriesForPdfMonth(month).filter(e=>e.farmId===id).sort((a,b)=>a.date.localeCompare(b.date)):[];
  replacementDraft=replacementShifts(entries);
  $('#replacementOptions').hidden=!entries.length;
  $('#replacementStatus').textContent=entries.length?`${displayHours(reportMinutes(entries)/60)} enregistrées pour cette exploitation.`:'Feuille vierge à compléter pour le mois choisi.';
  $('#replacementMode').value='paper';$('#replacementKm').checked=false;replacementDetailFields();
}
function replacementContact(){
  const farm=state.farms.find(f=>f.id===$('#replacementFarm').value);
  $('#replacementMember').value=farm?.name||'';
  $('#replacementAddress').value=[farm?.name,farm?.town].filter(Boolean).join(', ');
  replacementRefresh();
}
function openReplacement(month,id='',sheet=null){
  const picker=$('#replacementFarm');
  const farms=state.farms.filter(f=>!state.deletedFarmIds.includes(f.id)||state.entries.some(e=>e.farmId===f.id));
  if(id&&!farms.some(f=>f.id===id)&&state.entries.some(e=>e.farmId===id))farms.push({id,name:getFarm(id).name});
  picker.replaceChildren(new Option('Feuille vierge',''),...farms.map(f=>new Option(f.name,f.id)));
  picker.value=id;$('#replacementMonth').value=month||isoDate(activeMonth).slice(0,7);
  $('#replacementMonth').disabled=!!sheet;
  $('#replacementAgent').value=state.profile.name;replacementContact();
  if(sheet){
    replacementDraft=sheet.shifts;
    const o=sheet.options;
    $('#replacementAgent').value=o.agent;$('#replacementMember').value=o.member;$('#replacementAddress').value=o.address;
    $('#replacementMode').value=o.mode;$('#replacementKm').checked=o.km;replacementDetailFields();
  }
  $('#replacementDialog').showModal();
}
function replacementDetailFields(){
  const container=$('#replacementDetails'),mode=$('#replacementMode').value;container.replaceChildren();
  if(mode==='paper')return;
  function input(parent,title,min,max,value,change){
    const label=document.createElement('label'),field=document.createElement('input');
    label.textContent=title;Object.assign(field,{type:'number',inputMode:'numeric',min:String(min),max:String(max),step:'1',value:String(value),required:true});
    field.oninput=()=>change(field.valueAsNumber);label.append(field);parent.append(label);return field;
  }
  for(const shift of replacementDraft){
    const {entry,slots,pauses}=shift,sharedPause=pauses>0&&slots.every(s=>s.minutes>0);
    if(!sharedPause&&mode!=='split')continue;
    const group=document.createElement('fieldset'),title=document.createElement('legend');
    title.textContent=formatDate(entry.date,{day:'numeric',month:'short'})+' · '+slots.filter(s=>s.start).map(s=>s.start+'–'+s.end).join(' / ');group.append(title);
    const extraFields=[];
    if(sharedPause) input(group,`Pause du matin (sur ${pauses} min au total)`,Math.max(0,pauses-slots[1].minutes),Math.min(pauses,slots[0].minutes),shift.morningPause,value=>{
      shift.morningPause=value;extraFields.forEach(({field,i})=>field.max=String(slots[i].minutes-(i===0?value:pauses-value)));
    });
    if(mode==='split') slots.forEach((s,i)=>{if(s.minutes){
      const max=s.minutes-(i===0?shift.morningPause:pauses-shift.morningPause);
      const field=input(group,`Minutes majorées · ${i?'après-midi':'matin'}`,0,max,shift.extra[i],v=>shift.extra[i]=v);extraFields.push({field,i});
    }});
    container.append(group);
  }
}
$('#replacementMonth').oninput=replacementRefresh;
$('#replacementFarm').onchange=replacementContact;
$('#replacementMode').onchange=replacementDetailFields;
$('#replacementForm').onsubmit=e=>{
  e.preventDefault();const get=id=>$('#replacement'+id).value.trim();
  const options={agent:get('Agent'),member:get('Member'),address:get('Address'),mode:get('Mode'),km:$('#replacementKm').checked};
  if($('#replacementMonth').disabled){
    const adjustments=replacementDraft.filter(s=>s.extra.some(Boolean)||s.morningPause!==Math.max(0,s.pauses-s.slots[1].minutes))
      .map(s=>[replacementShiftKey(s),{morningPause:s.morningPause,extra:s.extra}]);
    const sheet={farmId:get('Farm'),options,adjustments};
    const month=get('Month');
    if(changeMonthPdf(month,{layout:'replacement',sheet})!==false)$('#replacementDialog').close();
  }else openPdfPreview(get('Month'),get('Farm'),options);
};
$('#clientReplacement').onclick=()=>openReplacement($('#reportMonth').value,$('#reportClient').value);

const pdfExportPanel=document.createElement('section');
pdfExportPanel.className='pdf-export-settings';pdfExportPanel.setAttribute('aria-labelledby','pdfExportTitle');
pdfExportPanel.innerHTML=`<h2 id="pdfExportTitle">Exporter mes heures en PDF</h2>
  <label for="pdfMonthSelect">Mois à exporter</label>
  <select id="pdfMonthSelect" aria-describedby="pdfMonthSummary pdfExportHint"></select>
  <p id="pdfMonthSummary" role="status" aria-live="polite"></p>
  <button id="pdfExportButton" type="button" class="primary-button full" data-export-pdf>Aperçu du PDF</button>
  <p id="pdfExportHint">Le modèle choisi est mémorisé pour ce mois.</p>`;
$('#backupButton').insertAdjacentElement('beforebegin',pdfExportPanel);
$('#pdfMonthSelect').addEventListener('change',renderPdfMonthPicker);
$('#pdfExportButton').onclick=()=>openPdfPreview($('#pdfMonthSelect').value);
const calendarPdf=document.createElement('button');calendarPdf.className='outline-button compact';
calendarPdf.textContent='PDF';calendarPdf.dataset.exportPdf='';calendarPdf.onclick=()=>openPdfPreview(isoDate(activeMonth).slice(0,7));
$('#exportButton').insertAdjacentElement('beforebegin',calendarPdf);
let versionLabel=$('#appVersion');
if(!versionLabel){versionLabel=document.createElement('p');versionLabel.className='privacy-note';$('#profileView').appendChild(versionLabel);}
versionLabel.textContent='Version 07.12.2026 · Plusieurs exploitations par jour';

// Fusion a trois versions : base synchronisee, appareil, serveur.
const LcmcSyncCore = (() => {
  const copy = v => v === undefined ? undefined : JSON.parse(JSON.stringify(v));
  const stable = v => JSON.stringify(v && typeof v === 'object' ? (Array.isArray(v) ? v.map(x=>JSON.parse(stable(x))) : Object.fromEntries(Object.keys(v).sort().map(k=>[k,JSON.parse(stable(v[k]))]))) : v ?? null);
  const equal = (a,b) => stable(a) === stable(b);
  function clean(s) {
    if (!s || !Array.isArray(s.entries) || !Array.isArray(s.farms)) throw Error('Format de données invalide.');
    const farms=s.farms.map(f=>({id:String(f.id),...(optionalRate(f.hourlyRate)===undefined?{}:{hourlyRate:optionalRate(f.hourlyRate)}),name:String(f.name||''),town:String(f.town||''),color:/^#[0-9a-f]{6}$/i.test(f.color)?f.color:'#719438'}));
    const entries=s.entries.map(e=>({id:String(e.id),...(optionalRate(e.hourlyRate)===undefined?{}:{hourlyRate:optionalRate(e.hourlyRate)}),date:String(e.date),farmId:String(e.farmId),morningStart:String(e.morningStart||''),morningEnd:String(e.morningEnd||''),afternoonStart:String(e.afternoonStart||''),afternoonEnd:String(e.afternoonEnd||''),breakMinutes:Math.max(0,Number(e.breakMinutes)||0),notes:String(e.notes||''),kilometres:Math.max(0,Number(e.kilometres)||0)}));
    for (const rows of [farms,entries]) {
      if(rows.some(x=>!x.id || x.id==='undefined' || !/^[\w-]+$/.test(x.id))) throw Error('Un identifiant de sauvegarde est invalide.');
      if(new Set(rows.map(x=>x.id)).size!==rows.length) throw Error('La sauvegarde contient des identifiants en double.');
    }
    if(entries.some(e=>!/^\d{4}-\d{2}-\d{2}$/.test(e.date))) throw Error('Une date de sauvegarde est invalide.');
    const days=normaliseNonWorkingDays(s.nonWorkingDays,entries,true);
    return migrateDefaultRate({defaultRateVersion:s.defaultRateVersion,detailsVersion:1,profile:normaliseProfile(s.profile),contactType:normaliseContactType(s.contactType),...absenceDetails(s,days),rate:optionalRate(s.rate)??0,farms:farms.sort((a,b)=>a.id.localeCompare(b.id)),entries:entries.sort((a,b)=>a.id.localeCompare(b.id)),nonWorkingDays:days,deletedFarmIds:normaliseDeletedFarmIds(s.deletedFarmIds,true)});
  }
  function alignInitial(local,remote) {
    const l=copy(local),norm=s=>s.trim().toLocaleLowerCase('fr');
    const mapping=new Map();
    for(const f of l.farms) {
      const matches=remote.farms.filter(r=>norm(r.name)===norm(f.name)&&norm(r.town)===norm(f.town));
      if(matches.length===1) mapping.set(f.id,matches[0].id);
    }
    for(const f of l.farms) f.id=mapping.get(f.id)||f.id;
    for(const e of l.entries) e.farmId=mapping.get(e.farmId)||e.farmId;
    l.deletedFarmIds=normaliseDeletedFarmIds((l.deletedFarmIds||[]).map(id=>mapping.get(id)||id));
    l.farms=l.farms.filter((f,i,a)=>a.findIndex(x=>x.id===f.id)===i);
    l.farms=l.farms.filter(f=>!(f.id==='lcdc'&&f.name==='Client principal'&&!l.entries.some(e=>e.farmId===f.id)&&!remote.farms.some(r=>r.id===f.id)));
    for(const e of l.entries) {
      if(remote.entries.some(r=>r.id===e.id))continue;
      const matches=remote.entries.filter(r=>r.date===e.date&&r.farmId===e.farmId);
      if(matches.length===1&&l.entries.filter(r=>r.date===e.date&&r.farmId===e.farmId).length===1)e.id=matches[0].id;
    }
    return l;
  }
  function merge(base,local,remote,preference=null) {
    const conflicts=[];
    function value(b,l,r,path) {
      if(equal(l,r))return copy(l);
      if(equal(l,b))return copy(r);
      if(equal(r,b))return copy(l);
      // Une suppression face a une modification requiert un choix explicite.
      if(l&&r&&typeof l==='object'&&typeof r==='object'&&!Array.isArray(l)&&!Array.isArray(r)) {
        const out={};
        for(const k of new Set([...Object.keys(b||{}),...Object.keys(l),...Object.keys(r)])) {
          const v=value(b?.[k],l[k],r[k],path+'.'+k);if(v!==undefined)out[k]=v;
        }
        return out;
      }
      conflicts.push({path,local:copy(l),remote:copy(r)});
      return copy(preference==='remote'?r:l);
    }
    const data={
      defaultRateVersion:1,
      rate:value(base.rate,local.rate,remote.rate,'Taux horaire'),
      contactType:value(...[base,local,remote].map(s=>normaliseContactType(s.contactType)),'Vocabulaire de l’appli'),
      profile:value(normaliseProfile(base.profile),normaliseProfile(local.profile),normaliseProfile(remote.profile),'Profil')
    };
    for(const key of ['farms','entries']) {
      const maps=[base,local,remote].map(s=>new Map(s[key].map(v=>[v.id,v])));
      data[key]=[];
      for(const id of new Set(maps.flatMap(m=>[...m.keys()]))) {
        const row=maps[1].get(id)||maps[2].get(id)||maps[0].get(id);
        const label=key==='entries'?'Journée '+row.date:'Fiche '+row.name;
        const v=value(...maps.map(m=>m.get(id)),label);
        if(v!==undefined)data[key].push(v);
      }
    }
    // Fusion par date : cocher deux jours hors ligne ne remplace pas toute la liste.
    const days=[base,local,remote].map(s=>new Set(s.nonWorkingDays||[]));
    data.nonWorkingDays=[...new Set(days.flatMap(set=>[...set]))].filter(date=>
      value(...days.map(set=>set.has(date)),'Journée non travaillée '+date));
    data.absenceReasons={};
    for(const date of data.nonWorkingDays){
      const reason=value(base.absenceReasons?.[date],local.absenceReasons?.[date],remote.absenceReasons?.[date],'Motif du '+date);
      if(reason)data.absenceReasons[date]=reason;
    }
    data.absenceOptions=[...new Set([...(local.absenceOptions||[]),...(remote.absenceOptions||[])])];
    // Fusion par identifiant : une suppression ne masque jamais les autres clients.
    const deleted=[base,local,remote].map(s=>new Set(s.deletedFarmIds||[]));
    data.deletedFarmIds=[...new Set(deleted.flatMap(set=>[...set]))].filter(id=>
      value(...deleted.map(set=>set.has(id)),'Fiche supprimée '+id));
    return {data:clean(data),conflicts};
  }
  return {copy,equal,clean,merge,alignInitial};
})();
if(typeof module!=='undefined'&&module.exports)module.exports=LcmcSyncCore;

// Synchronisation LCMC par Firebase Auth et Firestore REST, sans changer la signature APK.
(() => {
  const C=LcmcSyncCore;
  const config={apiKey:'AIzaSyAyD31ozYIv25O9oCj5UQBJRExTf2h7g5E',projectId:'lcmc-mes-heures'};
  const AUTH='lcmc-sync-auth-v1',META='lcmc-sync-meta-v1',RECOVERY='lcmc-before-sync-v1';
  const read=k=>{try{return JSON.parse(localStorage.getItem(k)||'null')}catch{return null}};
  let session=read(AUTH),meta=read(META)||{uid:null,base:null};
  let busy=false,authBusy=false,paused=false,timer=null,conflict=null,resolution=null;
  const editing=()=>appInteractionInProgress() || !!document.querySelector('dialog[open]') || (!!document.activeElement?.matches('input:not([type=checkbox]),textarea,select') && !document.activeElement.closest('#lcmcSyncPanel'));
  const panel=document.createElement('section');panel.id='lcmcSyncPanel';
  panel.innerHTML=`<h2>Mes appareils</h2><p>Retrouve tes heures, kilomètres et journées non travaillées sur ton téléphone et ta tablette avec le même compte.</p>
  <p id="lcmcSyncStatus" role="status" aria-live="polite"></p>
  <form id="lcmcSyncForm"><label>Adresse e-mail<input id="lcmcSyncEmail" type="email" autocomplete="username" placeholder="Ton adresse e-mail" required></label>
  <label>Mot de passe<input id="lcmcSyncPassword" type="password" autocomplete="current-password" minlength="6" required></label>
  <div class="lcmc-sync-actions"><button type="submit">Se connecter</button><button type="button" id="lcmcSyncCreate">Créer mon compte</button></div>
  <p>Crée ton compte une seule fois, puis connecte-toi avec les mêmes identifiants sur l’autre appareil.</p></form>
  <div id="lcmcSyncConnected" hidden><p id="lcmcSyncAccount"></p><div class="lcmc-sync-actions"><button id="lcmcSyncNow" type="button">Synchroniser maintenant</button><button id="lcmcSyncLogout" type="button">Se déconnecter</button></div></div>
  <div id="lcmcSyncConflict" hidden><h3>Modifications à départager</h3><p>Les deux appareils ont modifié les mêmes informations. Les autres modifications seront conservées.</p><div id="lcmcSyncConflictList"></div><div class="lcmc-sync-actions"><button id="lcmcSyncKeepLocal" type="button">Garder ces informations de cet appareil</button><button id="lcmcSyncKeepRemote" type="button">Garder ces informations synchronisées</button></div></div>
  <p id="lcmcSyncLast"></p><small>Sans réseau, continue de saisir tes heures. Ouvre l’application avec Internet sur chaque appareil pour échanger les dernières modifications.</small>`;
  const css=document.createElement('style');css.textContent=`#lcmcSyncPanel{background:#fff;border:1px solid #dde4e1;border-radius:12px;padding:20px;margin:20px 0;overflow-wrap:anywhere}#lcmcSyncPanel h2{margin:0 0 12px}#lcmcSyncPanel p{line-height:1.45;margin:10px 0}#lcmcSyncPanel label{display:grid;gap:7px;margin:14px 0;font-weight:600}#lcmcSyncPanel input{width:100%;min-width:0;box-sizing:border-box;padding:12px;border:1px solid #ccd6d3;border-radius:8px;font:inherit}#lcmcSyncPanel button{font:inherit;padding:12px;border:1px solid #ccd6d3;border-radius:8px;background:#f2f6ef;color:#355521;cursor:pointer;white-space:normal}#lcmcSyncPanel button:disabled{opacity:.5}#lcmcSyncPanel [hidden]{display:none!important}.lcmc-sync-actions{display:flex;gap:10px;flex-wrap:wrap}.lcmc-sync-actions button{flex:1;min-width:140px}#lcmcSyncStatus{font-weight:700;color:#355521}#lcmcSyncConflict{border-top:2px solid #cc9d36;margin-top:20px;padding-top:12px}#lcmcSyncConflictList p{font-size:14px;background:#fbf6ea;padding:10px}`;
  document.head.appendChild(css);document.querySelector('#profileView').appendChild(panel);
  const el=id=>document.getElementById(id);
  let syncMessage='',syncError=false;
  function renderHeaderSync(){
    const chip=el('headerSyncStatus'),online=navigator.onLine;
    const synced=!!session&&!!meta.last&&!syncError&&online&&syncMessage.startsWith('À jour');
    let label=session?'Synchronisation en attente':'Sur cet appareil';
    if(!online)label='Hors ligne · saisie conservée';
    else if(syncError)label=session?'Synchronisation interrompue':'Connexion à vérifier';
    if(online&&session&&!syncError&&/Échange|Connexion|Synchronisation/.test(syncMessage))label='Synchronisation…';
    if(synced){
      const date=new Date(meta.last),age=Math.max(0,Date.now()-meta.last);
      label=age<60000?'Synchronisé à l’instant':isoDate(date)===isoDate(new Date())?'Synchronisé à '+date.toLocaleTimeString('fr-FR',{hour:'2-digit',minute:'2-digit'}):'Synchronisé le '+date.toLocaleDateString('fr-FR',{day:'2-digit',month:'2-digit'});
    }
    // Les conflits restent consultables depuis l’icône du nuage et le profil.
    chip.hidden=!!conflict;
    chip.classList.toggle('is-synced',synced);chip.classList.toggle('has-error',online&&syncError);
    chip.querySelector('i').textContent=synced?'✓':'•';el('headerSyncLabel').textContent=label;
    chip.title=syncMessage+(meta.last?' Dernier échange réussi : '+new Date(meta.last).toLocaleString('fr-FR'):'');
    el('networkBadge').setAttribute('aria-label',chip.title||label);
  }
  function status(text,error=false){syncMessage=text;syncError=error;el('lcmcSyncStatus').textContent=text;el('lcmcSyncStatus').style.color=error?'#a63f3f':'#355521';const badge=el('networkBadge');badge.title=text;badge.classList.toggle('is-synced',!error&&navigator.onLine&&text.startsWith('À jour'));badge.classList.toggle('has-error',error);renderHeaderSync()}
  function ui(){
    el('lcmcSyncForm').hidden=!!session;el('lcmcSyncConnected').hidden=!session;
    el('lcmcSyncAccount').textContent=session?'Connecté : '+session.email:'';
    el('lcmcSyncLast').textContent=meta.last?'Dernier échange réussi : '+new Date(meta.last).toLocaleString('fr-FR'):'';
    el('lcmcSyncNow').disabled=busy;
    renderHeaderSync();
  }
  function persistMeta(next){localStorage.setItem(META,JSON.stringify(next));meta=next}
  function schedule(delay=1200){clearTimeout(timer);timer=setTimeout(()=>sync(),delay)}
  function explain(err){
    const code=err.code||'';
    if(/INVALID_LOGIN_CREDENTIALS|INVALID_PASSWORD|EMAIL_NOT_FOUND/.test(code))return 'Adresse e-mail ou mot de passe incorrect.';
    if(/EMAIL_EXISTS/.test(code))return 'Ce compte existe déjà. Utilise « Se connecter ».';
    if(/OPERATION_NOT_ALLOWED|CONFIGURATION_NOT_FOUND/.test(code))return 'Active Adresse e-mail / Mot de passe dans Firebase Authentication.';
    if(/WEAK_PASSWORD/.test(code))return 'Choisis un mot de passe d’au moins 6 caractères.';
    if(/INVALID_EMAIL/.test(code))return 'Vérifie ton adresse e-mail.';
    if(/PERMISSION_DENIED/.test(code))return 'Accès refusé : les règles Firestore doivent autoriser ton compte. Les données restent sur cet appareil.';
    if(/RESOURCE_EXHAUSTED|TOO_MANY_ATTEMPTS/.test(code))return 'Service temporairement limité. Réessaie plus tard ; tes données sont conservées.';
    if(err.name==='AbortError'||err instanceof TypeError)return 'Connexion indisponible. Tes saisies restent sur cet appareil ; nouvel essai au retour du réseau.';
    return err.message||'Synchronisation interrompue. Tes saisies restent sur cet appareil.';
  }
  async function request(url,options={}){
    const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),20000);
    try{
      const res=await fetch(url,{...options,signal:controller.signal});
      const data=await res.json();
      if(!res.ok){const error=new Error(data.error?.message||'Erreur du service');error.code=data.error?.status||data.error?.message||'';error.http=res.status;throw error}
      return data;
    }finally{clearTimeout(timeout)}
  }
  async function authenticate(create=false){
    if(authBusy||busy)return;
    const form=el('lcmcSyncForm');if(!form.reportValidity())return;
    authBusy=true;form.querySelectorAll('button').forEach(b=>b.disabled=true);status('Connexion…');
    try{
      const email=el('lcmcSyncEmail').value.trim(),password=el('lcmcSyncPassword').value;
      const data=await request('https://identitytoolkit.googleapis.com/v1/accounts:'+(create?'signUp':'signInWithPassword')+'?key='+config.apiKey,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email,password,returnSecureToken:true})});
      if(meta.uid&&meta.uid!==data.localId)throw Error('Cet appareil est lié à un autre compte. Reconnecte-toi au compte utilisé pour tes heures.');
      if(!meta.uid){localStorage.setItem(RECOVERY,JSON.stringify(state));persistMeta({...meta,uid:data.localId,base:null})}
      const next={uid:data.localId,email:data.email,idToken:data.idToken,refreshToken:data.refreshToken,expires:Date.now()+Number(data.expiresIn)*1000};
      localStorage.setItem(AUTH,JSON.stringify(next));session=next;paused=false;
      el('lcmcSyncPassword').value='';ui();schedule(0);
    }catch(err){status(explain(err),true)}
    finally{authBusy=false;form.querySelectorAll('button').forEach(b=>b.disabled=false)}
  }
  async function token(){
    if(!session)throw Error('Connecte-toi pour synchroniser.');
    if(session.expires>Date.now()+60000)return session.idToken;
    try{
      const data=await request('https://securetoken.googleapis.com/v1/token?key='+config.apiKey,{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({grant_type:'refresh_token',refresh_token:session.refreshToken}).toString()});
      if(data.user_id!==session.uid)throw Error('Compte inattendu. Reconnecte-toi.');
      const next={...session,idToken:data.id_token,refreshToken:data.refresh_token,expires:Date.now()+Number(data.expires_in)*1000};
      localStorage.setItem(AUTH,JSON.stringify(next));session=next;return session.idToken;
    }catch(err){
      if(/INVALID_REFRESH_TOKEN|TOKEN_EXPIRED|USER_DISABLED|USER_NOT_FOUND/.test(err.code||'')){localStorage.removeItem(AUTH);session=null;ui();throw Error('Ta session a expiré. Reconnecte-toi ; tes heures sont conservées.')}
      throw err;
    }
  }
  function remoteData(doc){
    if(doc.fields?.schema?.integerValue!=='1')throw Error('Version des données synchronisées non reconnue.');
    const raw=JSON.parse(doc.fields.payload.stringValue);
    let legacy=false;
    if(raw.defaultRateVersion!==1){
      // Un ancien appareil peut omettre la version tout en renvoyant le taux déjà choisi après migration.
      if(meta.base?.defaultRateVersion===1&&meta.base.rate===25&&optionalRate(raw.rate)===25)raw.defaultRateVersion=1;
      legacy=true;
    }
    // L'absence d'un champ dans un ancien APK ne réactive pas les clients supprimés.
    for(const key of ['nonWorkingDays','deletedFarmIds']){
      if(!Object.prototype.hasOwnProperty.call(raw,key)){
        raw[key]=meta.base?.[key]||state[key]||[];legacy=true;
      }
    }
    if(!raw.detailsVersion){
      const previous=meta.base||state;
      raw.absenceReasons=previous.absenceReasons||{};raw.absenceOptions=previous.absenceOptions||[];
      for(const key of ['farms','entries']){
        const rates=new Map((previous[key]||[]).map(row=>[row.id,row.hourlyRate]));
        for(const row of raw[key]||[])if(rates.get(row.id)!==undefined&&row.hourlyRate===undefined)row.hourlyRate=rates.get(row.id);
      }
      legacy=true;
    }
    if(!Object.hasOwn(raw,'contactType')){
      raw.contactType=meta.base?.contactType??state.contactType;
      legacy=legacy||raw.contactType==='employer';
    }
    if(!Object.hasOwn(raw,'profile')){
      raw.profile=meta.base?.profile||state.profile;
      legacy=legacy||Object.values(normaliseProfile(raw.profile)).some(Boolean);
    }
    return {data:C.clean(raw),legacy};
  }
  function showConflicts(result,remoteVersion){
    conflict={remoteVersion};resolution=null;
    const names={morningStart:'début du matin',morningEnd:'fin du matin',afternoonStart:'début de l’après-midi',afternoonEnd:'fin de l’après-midi',breakMinutes:'pause',notes:'notes',kilometres:'kilomètres',name:'nom',company:'entreprise',town:'commune',color:'couleur'};
    el('lcmcSyncConflictList').replaceChildren();
    for(const c of result.conflicts){
      const p=document.createElement('p');const value=v=>v===undefined?'supprimé':typeof v==='object'?JSON.stringify(v):String(v);
      const label=c.path.replace(/\.([^.]+)$/,(_,k)=>' — '+(names[k]||k));
      p.textContent=label+'\nCet appareil : '+value(c.local)+'\nVersion synchronisée : '+value(c.remote);p.style.whiteSpace='pre-line';el('lcmcSyncConflictList').appendChild(p);
    }
    el('lcmcSyncConflict').hidden=false;status('Un choix est nécessaire dans Profil → Mes appareils.',true);
  }
  async function sync(){
    if(busy||paused||!session||conflict||document.hidden)return;
    if(appInteractionInProgress()){schedule(180);return}
    if(editing())return;
    if(!navigator.onLine){status('Hors connexion — saisies conservées sur cet appareil.');return}
    busy=true;ui();status('Synchronisation…');
    try{
      const uid=session.uid;
      if(meta.uid!==uid)throw Error('Ce compte ne correspond pas aux données de cet appareil.');
      const bearer=await token();
      const url='https://firestore.googleapis.com/v1/projects/'+config.projectId+'/databases/(default)/documents/users/'+encodeURIComponent(uid)+'/lcmc/state';
      const headers={Authorization:'Bearer '+bearer,'Content-Type':'application/json'};
      for(let attempt=0;attempt<4;attempt++){
        let doc=null;
        try{doc=await request(url,{headers})}catch(err){
          // Seule l'absence du document est normale, pas l'absence de base Firestore.
          if(err.http!==404||!/Document .* not found|No document to update|document.*does not exist/i.test(err.message))throw err;
        }
        if(!session||session.uid!==uid||paused)return;
        if(editing()){schedule(appInteractionInProgress()?180:3000);return}
        const current=C.clean(state),before=C.copy(current);
        const received=doc?remoteData(doc):null;
        let local=current,base=meta.base?C.clean(meta.base):null,remote=received?.data||null;
        if(!base){base={rate:0,farms:[],entries:[]};if(remote)local=C.alignInitial(local,remote)}
        // Une disparition inattendue du cloud doit être examinée, pas propagée en suppression.
        if(!doc&&meta.base)throw Error('Les données en ligne sont introuvables. Tes données locales sont conservées. Vérifie la base Firebase.');
        const result=remote?C.merge(base,local,remote,resolution?.version===doc.updateTime?resolution.choice:null):{data:local,conflicts:[]};
        if(result.conflicts.length&&resolution?.version!==doc?.updateTime){showConflicts(result,doc.updateTime);return}
        const data=result.data;
        if(!remote||!C.equal(data,remote)||received.legacy){
          const payload=JSON.stringify(data);
          if(new TextEncoder().encode(payload).length>750000)throw Error('Ton historique dépasse la taille de cette version de synchronisation. Tes données restent locales ; une mise à niveau est nécessaire.');
          const query=doc?'currentDocument.updateTime='+encodeURIComponent(doc.updateTime):'currentDocument.exists=false';
          try{await request(url+'?'+query,{method:'PATCH',headers,body:JSON.stringify({fields:{schema:{integerValue:'1'},payload:{stringValue:payload}}})})}
          catch(err){if(['FAILED_PRECONDITION','ABORTED','ALREADY_EXISTS'].includes(err.code))continue;throw err}
        }
        // Ne jamais remplacer une saisie effectuée pendant la requête réseau.
        if(editing()||!C.equal(C.clean(state),before)){schedule(500);return}
        const changed=!C.equal(data,current);
        if(changed){
          localStorage.setItem(STORE_KEY,JSON.stringify({...state,...data}));
          state={...state,...data};
        }
        persistMeta({...meta,base:C.copy(data),last:Date.now()});
        resolution=null;el('lcmcSyncConflict').hidden=true;
        if(changed)renderAll();status('À jour — fiches, heures et kilomètres synchronisés.');ui();return;
      }
      status('L’autre appareil enregistre des changements. Nouvel essai dans un instant.');schedule(3000);
    }catch(err){status(explain(err),true)}finally{busy=false;ui()}
  }
  el('lcmcSyncForm').onsubmit=e=>{e.preventDefault();authenticate(false)};
  el('lcmcSyncCreate').onclick=()=>authenticate(true);
  el('lcmcSyncNow').onclick=()=>{conflict=null;resolution=null;el('lcmcSyncConflict').hidden=true;sync()};
  el('lcmcSyncLogout').onclick=()=>{
    if(busy||authBusy){status('Attends la fin de l’échange avant de te déconnecter.');return}
    paused=true;localStorage.removeItem(AUTH);session=null;conflict=null;resolution=null;el('lcmcSyncConflict').hidden=true;status('Déconnecté. Tes données restent sur cet appareil.');ui();
  };
  for(const [id,choice] of [['lcmcSyncKeepLocal','local'],['lcmcSyncKeepRemote','remote']])el(id).onclick=()=>{
    if(!conflict)return;
    localStorage.setItem(RECOVERY,JSON.stringify(state));
    resolution={version:conflict.remoteVersion,choice};conflict=null;el('lcmcSyncConflict').hidden=true;sync();
  };
  const originalSave=saveState;
  saveState=function(){originalSave();conflict=null;resolution=null;el('lcmcSyncConflict').hidden=true;status(session?'Enregistré sur cet appareil — échange en attente.':'Enregistré sur cet appareil. Connecte-toi pour synchroniser.');schedule()};
  window.addEventListener('online',()=>schedule(0));
  window.addEventListener('offline',()=>status('Hors connexion — saisies conservées sur cet appareil.'));
  window.addEventListener('focus',()=>schedule(0));
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)schedule(0)});
  setInterval(()=>sync(),60000);
  setInterval(renderHeaderSync,30000);
  ui();status(session?'Connexion à tes données…':'Connecte-toi sur tes deux appareils pour partager tes saisies.');
  if(session)schedule(0);
})();



// Le widget ne reçoit que des totaux ; les heures et la synchronisation restent dans l'application.
function lcmcWidgetSnapshot(entries){
  const months={};
  for(const entry of entries){
    if(!/^\d{4}-(0[1-9]|1[0-2])-\d{2}$/.test(entry.date))continue;
    const key=entry.date.slice(0,7);
    if(!months[key])months[key]={minutes:0,kmTenths:0};
    months[key].minutes+=Math.round(hoursFor(entry)*60);
    months[key].kmTenths+=Math.round(kilometresFor(entry)*10);
  }
  return Object.fromEntries(Object.keys(months).sort().map(key=>[key,months[key]]));
}

(() => {
  const cap=window.Capacitor;
  if(!cap?.isNativePlatform?.()||!cap.isPluginAvailable?.('LcmcWidget'))return;
  const widget=cap.Plugins?.LcmcWidget||cap.registerPlugin('LcmcWidget');
  const panel=document.createElement('section');panel.className='widget-settings';
  panel.setAttribute('aria-labelledby','widgetSettingsTitle');
  panel.innerHTML=`<h2 id="widgetSettingsTitle">Widget sur le bureau</h2>
    <p>Les heures et kilomètres du mois, avec un bouton pour ajouter ta journée.</p>
    <button id="addHomeWidget" class="primary-button full" type="button">Ajouter le widget</button>
    <p id="homeWidgetStatus" role="status" aria-live="polite">Les totaux s’actualisent quand tu utilises l’application. Ouvre-la sur cette tablette pour récupérer les saisies du téléphone.</p>`;
  const settings=$('#profileView .settings-card');
  const before=settings.querySelector('.pdf-export-settings')||$('#backupButton');
  settings.insertBefore(panel,before);
  const button=$('#addHomeWidget'),status=$('#homeWidgetStatus');
  let sending=false,pending=false,forceNext=false,lastSent=null;

  async function publish(force=false){
    pending=true;forceNext=forceNext||force;
    if(sending)return;
    sending=true;
    try{
      while(pending){
        pending=false;
        const months=lcmcWidgetSnapshot(state.entries),payload=JSON.stringify(months),mustSend=forceNext;
        forceNext=false;
        if(!mustSend&&payload===lastSent)continue;
        try{await widget.updateSnapshot({months});lastSent=payload;}
        catch{status.textContent='Les heures sont conservées dans l’application. Rouvre-la pour réessayer la mise à jour du widget.';}
      }
    }finally{sending=false;}
  }

  let consuming=false,consumeAgain=false;
  async function consumeAction(){
    consumeAgain=true;if(consuming)return;
    consuming=true;
    try{
      while(consumeAgain){
        consumeAgain=false;
        const result=await widget.consumeAction();
        if(!['addEntry','openHome'].includes(result?.action))continue;
        if(document.querySelector('dialog[open]')){
          toast('Une fenêtre est déjà ouverte : tu peux terminer ta saisie.');continue;
        }
        if(result.action==='addEntry')openEntry(isoDate(new Date()));
        else{activeMonth=new Date();activeMonth.setDate(1);selectedDate=isoDate(new Date());navigate('home');renderAll();}
      }
    }catch{toast('Ouvre la saisie avec le bouton + de l’application.');}
    finally{consuming=false;}
  }

  button.onclick=async()=>{
    button.disabled=true;
    try{
      await publish(true);
      const result=await widget.requestPin();
      status.textContent=result.supported&&result.requested
        ?'Confirme l’ajout dans la fenêtre Android. Tu pourras ensuite déplacer ou agrandir le widget.'
        :'Maintiens un espace vide du bureau → Widgets → LCMC Mes heures, puis fais glisser le widget sur le bureau.';
    }catch{status.textContent='Pour l’ajouter : maintiens un espace vide du bureau → Widgets → LCMC Mes heures.';}
    finally{button.disabled=false;}
  };
  document.addEventListener('lcmc:state-rendered',()=>publish());
  document.addEventListener('visibilitychange',()=>{if(!document.hidden){publish(true);consumeAction();}});
  publish(true);
  widget.addListener('widgetAction',consumeAction).then(consumeAction).catch(()=>{});
})();

