// Run the mobile interface in a real browser with an isolated, temporary profile.
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const root = path.resolve(__dirname, '..');

async function checkUi() {
  const expect = (condition, message) => { if (!condition) throw Error(message); };
  const select = id => document.getElementById(id);
  try {
    expect(state.farms.length===0&&state.entries.length===0&&!state.profile.name&&!state.profile.company&&!state.profile.town,'Une installation neuve doit être vide.');
    expect(select('calendarGrid').childElementCount===0&&select('farmList').childElementCount===0&&select('pdfMonthSelect').options.length===0,'Les onglets masqués ne doivent pas être construits au démarrage.');
    const activeTab=()=>document.querySelector('.nav-button[aria-current="page"]').dataset.view;
    const touch=(target,type,x,y,extra={})=>target.dispatchEvent(new PointerEvent(type,{
      bubbles:true,pointerType:'touch',pointerId:8,isPrimary:true,button:0,clientX:x,clientY:y,...extra
    }));
    const sweep=(target,dx,dy=0)=>{
      touch(target,'pointerdown',180,190);
      touch(target,'pointermove',180+dx,190+dy);
      touch(target,'pointerup',180+dx,190+dy);
    };
    const summary=select('homeView').querySelector('.monthly-summary');
    sweep(summary,90);
    sweep(summary,-20);
    sweep(summary,-90,105);
    touch(summary,'pointerdown',180,190);
    touch(summary,'pointercancel',100,190);
    touch(summary,'pointerup',100,190);
    touch(summary,'pointerdown',180,190);
    touch(summary,'pointerdown',170,195,{pointerId:9,isPrimary:false});
    touch(summary,'pointerup',170,195,{pointerId:9,isPrimary:false});
    touch(summary,'pointerup',90,190);
    expect(activeTab()==='home','Un appui court, le bord de la liste, un défilement, un zoom ou un geste annulé ne doit pas changer de page.');
    const addHours=select('homeView').querySelector('[data-open-entry]');
    sweep(addHours,-90,7);
    addHours.dispatchEvent(new MouseEvent('click',{bubbles:true,cancelable:true,detail:1}));
    expect(activeTab()==='farms'&&!select('entryDialog').open&&!select('farmDialog').open,'Le glissement sur un bouton doit changer de page sans ouvrir de formulaire.');
    sweep(select('farmsView'),-90);
    expect(activeTab()==='calendar'&&select('calendarGrid').childElementCount===42,'Le glissement doit ouvrir le calendrier.');
    sweep(select('calendarGrid').firstElementChild,-90);
    expect(activeTab()==='profile'&&select('pdfMonthSelect').value,'Le glissement depuis une date doit ouvrir le profil.');
    sweep(select('profileView'),-90);
    sweep(select('rateInput'),90);
    select('editProfile').click();
    sweep(select('profileDialog'),90);
    expect(activeTab()==='profile'&&select('profileDialog').open,'Le dernier onglet, les champs ou les fenêtres ne doivent pas déclencher un changement involontaire.');
    select('profileDialog').close();
    for(const tab of ['calendar','farms','home']){
      sweep(document.querySelector('.view.active'),90,5);
      expect(activeTab()===tab&&document.querySelector('.view.active').id===tab+'View','Le retour par glissement doit suivre la barre de navigation.');
    }
    expect(select('farmList').childElementCount>0,'Le premier accès aux fiches doit charger leur contenu.');
    const idBefore=localStorage.getItem(STORE_KEY);
    expect(state.rate===0&&select('rateInput').value==='0','Une installation neuve doit démarrer à 0 €/h.');
    const switchTo = value => {select('contactType').value=value;select('contactType').dispatchEvent(new Event('change'));};
    switchTo('employer');
    expect(loadState().contactType==='employer'&&document.querySelector('[data-view="farms"]').textContent.includes('Employeurs'),'Le choix Employeurs doit persister et renommer l’onglet.');
    expect(select('homeClientTitle').textContent==='Bilan par employeur'&&select('entryFarm').options[0].textContent==='Choisir un employeur','L’accueil ou la saisie ne suit pas le choix du vocabulaire.');
    select('addFarmButton').click();
    expect(select('farmDialog').querySelector('h2').textContent==='Ajouter un employeur'&&select('farmRate').placeholder.includes('0 €/h'),'Titre de fiche ou tarif initial incorrect.');
    select('farmDialog').close();
    switchTo('client');
    expect(select('homeClientTitle').textContent==='Bilan par client'&&select('entryFarm').options[0].textContent==='Choisir un client','Le retour à Clients doit être immédiat.');

    expect(!select('profileView').textContent.includes('Romain Rincé'),'Le profil présente encore un nom prérempli.');
    select('editProfile').click();
    select('profileName').value='  Camille  Martin  ';
    select('profileCompany').value='Travaux Martin';
    select('profileTown').value='Nort-sur-Erdre';
    select('profileForm').requestSubmit();
    const editedProfile=loadState().profile;
    expect(select('profileDisplayName').textContent==='Camille Martin'&&select('profileInitials').textContent==='CM','Le profil affiché ne suit pas le formulaire.');
    expect(editedProfile.company==='Travaux Martin'&&editedProfile.town==='Nort-sur-Erdre','Le profil doit être conservé hors connexion.');
    if(idBefore===null)localStorage.removeItem(STORE_KEY);else localStorage.setItem(STORE_KEY,idBefore);
    const entry = (id, farmId, date) => ({id,farmId,date,morningStart:'08:00',morningEnd:'10:00',kilometres:12,notes:'',breakMinutes:0});
    const day = '2026-12-01';
    state = {...structuredClone(defaultState), rate:25, farms:[{id:'a',name:'Ferme A',town:'',color:'#28755b'},{id:'b',name:'Confidentiel B',town:'',color:'#28755b'}],entries:[entry('ea','a',day),{...entry('eb','b',day),morningStart:'10:00',morningEnd:'12:00'}],absenceReasons:{},absenceOptions:[]};
    state.profile=editedProfile;
    activeMonth = localDate(day);saveState();
    document.querySelector('.nav-button[data-view="farms"]').click();
    document.querySelector('[data-client-edit="a"]').click();select('farmRate').value='31.75';select('farmForm').requestSubmit();
    expect(state.farms[0].hourlyRate===31.75 && appliedRate(state.entries[0])===25,'Le nouveau tarif a modifié la saisie historique.');
    document.querySelector('[data-client-edit="a"]').click();select('applyRateHistory').checked=true;select('farmForm').requestSubmit();
    expect(totalRevenue(state.entries)===113.5&&appliedRate(state.entries[1])===25,'Montants client et mois incorrects.');
    document.querySelector('[data-client-entry="a"]').click();expect(select('entryFarm').value==='a','Saisie non présélectionnée.');select('entryDialog').close();
    document.querySelector('.nav-button[data-view="calendar"]').click();
    const tapDate=date=>select('calendarGrid').querySelector('[data-date="'+date+'"]').click();
    tapDate(day);
    expect(select('dayDialog').open&&!select('calendarAbsence')&&select('selectedDay').querySelectorAll('[data-day-edit]').length===2,'La date doit ouvrir les deux interventions.');
    select('dayDialog').querySelector('[data-close-dialog]').click();tapDate(day);
    expect(select('dayDialog').open,'Toucher la même date doit rouvrir le détail.');
    select('dayDialog').querySelector('[data-day-edit="eb"]').click();
    expect(select('entryDialog').open&&select('entryFarm').value==='b'&&select('entryDate').value===day,'Le bouton doit ouvrir la saisie choisie.');
    select('morningEnd').value='13:00';select('entryForm').requestSubmit();
    await new Promise(resolve=>setTimeout(resolve,240));
    expect(!select('entryDialog').open&&select('dayDialog').open&&select('dayDialog').querySelector('.day-total strong').textContent==='5 h','Le détail doit afficher le nouveau total après correction.');
    expect(loadState().entries.length===2&&loadState().entries.find(e=>e.id==='ea').morningEnd==='10:00','La correction doit conserver l’autre intervention.');
    select('dayDialog').querySelector('[data-day-edit="eb"]').click();
    select('morningEnd').value='12:00';select('entryForm').requestSubmit();
    await new Promise(resolve=>setTimeout(resolve,240));
    select('dayDialog').querySelector('[data-close-dialog]').click();tapDate('2026-12-02');
    expect(select('dayDialog').open&&select('addSelectedDayHours')&&!select('dayDialog').querySelector('[data-day-edit]'),'Une journée vide propose une nouvelle saisie.');
    select('nonWorkingDay').click();
    select('absenceScope').value='week';select('absenceReason').value='';select('absenceReason').dispatchEvent(new Event('change'));select('customReason').value='Formation privée';select('absenceForm').requestSubmit();
    expect(state.nonWorkingDays.length===6 && !state.nonWorkingDays.includes(day) && state.absenceReasons['2026-11-30']==='Formation privée','Absence hebdomadaire incorrecte.');
    expect(select('dayDialog').open&&select('nonWorkingDay').checked,'La journée doit afficher son nouveau statut.');
    select('dayDialog').close();
    openAbsence('2026-12-02');expect([...select('absenceReason').options].some(o=>o.value==='Formation privée'),'Motif personnalisé manquant.');select('absenceDialog').close();
    // Deux journées multi-exploitations, dont un retour à la première ferme.
    const beforeMulti=structuredClone(state);
    state.farms.push({id:'c',name:'Damien',town:'',color:'#28755b'});
    async function checkMultiDay(date,visits,expectedTotal,expectedByFarm){
      tapDate(date);select('addSelectedDayHours').click();
      visits.forEach(([farm,period,start,end],i)=>{
        select('farmPickButtons').querySelector('[data-pick-farm="'+farm+'"]').click();
        expect(!editingEntryId&&select('entryDate').value===date&&!select('morningStart').value&&!select('afternoonStart').value,'Le créneau suivant doit être vide et garder la date.');
        select(period+'Start').value=start;select(period+'End').value=end;
        select('entryForm').requestSubmit(select(i===visits.length-1?'entrySubmit':'entrySaveNext'));
        if(i<visits.length-1)expect(select('entryDialog').open&&select('entryFarm').value===''&&!select('entrySavedNotice').hidden,'La saisie doit être enregistrée avant de choisir la prochaine ferme.');
      });
      await new Promise(resolve=>setTimeout(resolve,240));
      const saved=loadState().entries.filter(e=>e.date===date);
      expect(saved.length===visits.length&&new Set(saved.map(e=>e.id)).size===visits.length,'Chaque passage doit avoir son propre identifiant.');
      expect(saved.every((e,i)=>e.farmId===visits[i][0]&&e[visits[i][1]+'Start']===visits[i][2]&&e[visits[i][1]+'End']===visits[i][3]),'Les horaires doivent rester attribués à la bonne ferme.');
      expect(select('dayDialog').querySelector('.day-total strong').textContent===expectedTotal,'Total incorrect pour une journée multi-exploitations.');
      select('addSelectedDayHours').click();
      select('entryFarm').value=visits[0][0];select('entryFarm').dispatchEvent(new Event('change'));
      select('morningStart').value='09:00';select('morningEnd').value='10:00';select('entryForm').requestSubmit(select('entrySaveNext'));
      expect(!select('entryError').hidden&&select('morningStart').value==='09:00'&&loadState().entries.length===state.entries.length&&state.entries.filter(e=>e.date===date).length===visits.length,'Un chevauchement doit conserver le brouillon et les passages enregistrés.');
      select('entryDialog').close();select('dayDialog').close();
      const navigateTo=tab=>document.querySelector('.nav-button[data-view="'+tab+'"]').click();
      const hoursForCard=id=>select('farmList').querySelector('[data-farm-id="'+id+'"] .farm-totals').textContent;
      navigateTo('farms');
      expect(select('farmDay').value===date,'Clients doit ouvrir la journée qui vient d’être saisie.');
      expectedByFarm.forEach(([farm,hours])=>expect(hoursForCard(farm)===hours,'Mauvaise attribution des heures sur la fiche '+farm));
      if(visits.length===4){
        const times=select('farmList').querySelector('[data-farm-id="a"] .farm-visits').textContent;
        expect(times.includes('08:00–10:00')&&times.includes('14:00–16:00'),'Les deux passages chez la même ferme doivent apparaître.');
        document.querySelector('[data-farm-period="month"]').click();
        expect(hoursForCard('a')==='10 h 30'&&hoursForCard('b')==='7 h'&&hoursForCard('c')==='1 h','Les totaux du mois doivent inclure chaque passage une seule fois.');
        document.querySelector('[data-farm-period="day"]').click();
        navigateTo('calendar');tapDate(date);
        select('dayDialog').querySelector('[data-day-edit="'+saved[3].id+'"]').click();
        select('farmPickButtons').querySelector('[data-pick-farm="b"]').click();
        select('entryForm').requestSubmit();
        await new Promise(resolve=>setTimeout(resolve,240));
        select('dayDialog').close();navigateTo('farms');
        expect(hoursForCard('a')==='4 h'&&hoursForCard('b')==='3 h'&&hoursForCard('c')==='0 h','Réaffecter un passage doit le retirer de la première fiche et le compter sur la bonne.');
      }
      navigateTo('calendar');
    }
    await checkMultiDay('2026-12-08',[['a','morning','08:00','12:30'],['b','afternoon','14:00','17:00']],'7 h 30',[['a','4 h 30'],['b','3 h'],['c','0 h']]);
    await checkMultiDay('2026-12-09',[['a','morning','08:00','10:00'],['b','morning','10:00','12:00'],['a','afternoon','14:00','16:00'],['c','afternoon','16:00','17:00']],'7 h',[['a','4 h'],['b','2 h'],['c','1 h']]);
    state=beforeMulti;saveState();
    const restored=loadState();expect(restored.entries.length===2 && restored.absenceOptions.includes('Formation privée'),'Sauvegarde locale incomplète.');
    const clean=LcmcSyncCore.clean(restored);expect(clean.farms[0].hourlyRate===31.75&&clean.entries[0].hourlyRate===31.75&&clean.absenceReasons['2026-11-30']==='Formation privée','Données omises de la synchronisation.');
    const local=structuredClone(clean),remote=structuredClone(clean);local.absenceReasons['2026-12-02']='RTT';remote.absenceReasons['2026-12-03']='Vacances';
    local.profile.company='Ferme Martin';remote.profile.town='Les Touches';
    const merged=LcmcSyncCore.merge(clean,local,remote);expect(merged.data.profile.company==='Ferme Martin'&&merged.data.profile.town==='Les Touches','Le profil modifié sur deux appareils se fusionne par champ.');expect(!merged.conflicts.length&&merged.data.absenceReasons['2026-12-02']==='RTT'&&merged.data.absenceReasons['2026-12-03']==='Vacances','Fusion des absences incorrecte.');
    document.querySelector('.nav-button[data-view="farms"]').click();document.querySelector('[data-client-report="a"]').click();
    expect(select('reportMonth').value==='2026-12' && select('clientReportSummary').textContent.includes('63,5'),'Résumé du relevé incorrect.');
    let saved='',printed='',shared='',previewed='';
    const pagesSeen=[];
    const canvas=document.createElement('canvas');canvas.width=1;canvas.height=1;
    const image=canvas.toDataURL('image/png').split(',')[1];
    window.Capacitor={isNativePlatform:()=>true,Plugins:{
      Filesystem:{checkPermissions:async()=>({publicStorage:'granted'}),writeFile:async({data})=>{saved=data},readFile:async()=>({data:saved})},
      LcmcPrint:{
        previewPage:async({data,page})=>{previewed=data;pagesSeen.push(page);return {pageCount:2,image}},
        printPdf:async({data})=>{printed=data},sharePdf:async({data})=>{shared=data}
      }
    }};
    const imageAdded=new Promise(resolve=>{
      const observer=new MutationObserver(()=>{if(select('pdfPaper').querySelector('img')){observer.disconnect();resolve()}});
      observer.observe(select('pdfPaper'),{childList:true});
    });
    select('clientReportForm').requestSubmit();await imageAdded;
    expect(select('pdfLayoutField').hidden,'Un relevé individuel ne doit pas proposer les autres exploitations.');
    expect(select('pdfPreview').open&&select('pdfPreviewScope').textContent.includes('Ferme A')&&!saved&&!printed&&!shared,'L’aperçu doit précéder les actions sur le relevé.');
    select('pdfZoom').click();expect(select('pdfPaper').classList.contains('zoomed'),'Agrandissement indisponible.');
    await select('pdfNextPage').onclick();await select('pdfPrevPage').onclick();
    expect(pagesSeen.join(',')==='0,1,0'&&select('pdfPageNumber').textContent==='Page 1 sur 2','Défilement des pages incorrect.');
    await select('pdfSave').onclick();await select('pdfPrint').onclick();await select('pdfShare').onclick();
    expect(saved&&printed===previewed&&shared===previewed&&saved===previewed,'Le fichier doit être identique pour l’aperçu, le partage, la sauvegarde et l’impression.');
    select('pdfPreview').close();
    const pdf=atob(saved),hex=t=>Array.from(t,c=>c.charCodeAt(0).toString(16).padStart(2,'0')).join('');
    expect(pdf.startsWith('%PDF-1.4')&&pdf.includes(hex('Ferme A'))&&pdf.includes(hex('63,50 EUR'))&&!pdf.includes(hex('Confidentiel B'))&&!pdf.includes(hex('Formation privée')),'Le relevé client est incomplet ou contient des données privées.');
    expect(pdf.includes(hex('Camille Martin'))&&pdf.includes(hex('Travaux Martin - Nort-sur-Erdre'))&&!pdf.includes(hex('Romain Rincé')),'Le relevé client doit utiliser le profil saisi.');
    switchTo('employer');
    const generalPdf=buildHoursPdf(state.entries,localDate(day));
    expect(generalPdf.includes(hex('Employeur / notes'))&&select('clientReportTitle').textContent==='Relevé employeur','La préférence doit être appliquée aux relevés et au PDF général.');
    for(const document of [generalPdf,pdf])expect(document.includes('/Subtype /Image')&&document.includes('/HoursLogo Do'),'Le relevé standard doit intégrer et dessiner le logo LCMC.');
    switchTo('client');
    expect(generalPdf.includes(hex('Camille Martin'))&&!generalPdf.includes(hex('Romain Rincé')),'Le PDF général doit utiliser le profil saisi.');
    const shifts=['16:15','08:01','08:02'].map((end,i)=>({...entry('decimal'+i,'a',day),morningEnd:end,breakMinutes:i===2?1:0,hourlyRate:25}));
    const totalLabel='8 h 17 (8,28 h)';
    for(const id of [null,'a']){
      const report=buildHoursPdf(shifts,localDate(day),id);
      for(const label of ['8 h 15 (8,25 h)','0 h 01 (0,02 h)',totalLabel]){
        expect(report.includes(hex(label)),'Durée absente du relevé : '+label);
      }
      if(id)expect(report.includes(hex('207,09 EUR')),'Le montant utilise toujours les minutes travaillées.');
    }
    window.Capacitor=undefined;
    select('clientReplacement').click();
    expect(select('replacementDialog').open&&select('replacementFarm').value==='a'&&select('replacementAgent').value==='Camille Martin','La feuille de remplacement doit reprendre la fiche et le profil.');
    select('replacementMember').value='Adhérent témoin';
    select('replacementMode').value='split';select('replacementMode').dispatchEvent(new Event('change'));
    select('replacementDetails').querySelector('input').value='30';select('replacementDetails').querySelector('input').dispatchEvent(new Event('input'));
    select('replacementKm').checked=true;
    select('replacementForm').requestSubmit();
    const specimen=await currentPdf.file.text();
    expect(!specimen.includes('/HoursLogo'),'La feuille de remplacement conserve sa propre présentation.');
    expect(currentPdf.name.startsWith('remplacement-')&&specimen.includes(hex('Camille Martin'))&&specimen.includes(hex('Service de'))&&specimen.includes(hex('Loire-Atlantique'))&&specimen.includes('BI /W 48 /H 70')&&specimen.includes(hex('Adhérent témoin'))&&specimen.includes(hex('1,50'))&&specimen.includes(hex('0,50'))&&!specimen.includes(hex('Confidentiel B')),'La feuille doit isoler le client et respecter la répartition des heures.');
    select('pdfPreview').close();select('replacementDialog').close();
    openReplacement('2028-02');
    expect(!select('replacementMember').value&&!select('replacementAddress').value&&select('replacementOptions').hidden,'La feuille vierge contient des coordonnées d’une autre fiche.');
    select('replacementForm').requestSubmit();
    const blank=await currentPdf.file.text();
    expect(blank.includes(hex('Février 2028'))&&blank.includes('<'+hex('29')+'> Tj')&&!blank.includes('<'+hex('30')+'> Tj')&&blank.includes('/Count 2')&&blank.includes(hex("Date et signature de l'exploitant")),'La feuille vierge doit suivre le calendrier et prévoir la signature.');
    select('pdfPreview').close();select('replacementDialog').close();
    const weight=el=>Number(getComputedStyle(el).fontWeight);
    expect(weight(document.body)===600&&weight(select('replacementAgent'))===525&&weight(document.querySelector('.stat-primary strong'))===750,'La graisse intermédiaire doit distinguer les textes, les champs et les totaux.');

    select('clientReportDialog').close();
    select('homePdfButton').click();
    expect(select('pdfPreview').open&&select('pdfPaper').querySelector('iframe').src.startsWith('blob:'),'L’accueil doit ouvrir l’aperçu du mois.');
    const webPdf=await currentPdf.file.text();
    expect(webPdf.includes(hex('Confidentiel B'))&&webPdf.includes(hex('4 h 00 (4,00 h)')),'L’aperçu mensuel du navigateur doit contenir tous les clients et les heures en centièmes.');
    expect(!select('pdfLayoutField').hidden&&select('pdfLayout').value==='detail','Le relevé détaillé est le premier modèle du mois.');
    select('pdfLayout').value='farms';
    select('pdfLayout').dispatchEvent(new Event('change'));
    const matrixPdf=await currentPdf.file.text();
    expect(currentPdf.name.startsWith('tableau-exploitations-2026-12-')&&matrixPdf.includes(hex('Tableau mensuel par exploitation'))&&matrixPdf.includes(hex('Ferme A'))&&matrixPdf.includes(hex('Confidentiel B')),'Le choix du modèle doit changer le document imprimable.');
    const originalFarms=state.farms;
    state.farms=Array.from({length:6},(_,i)=>({id:'matrix'+i,name:'Ferme '+i}));
    const singleFarm=buildMonthlyFarmPdf([entry('test-matrix','matrix5',day)],localDate(day));
    expect(singleFarm.includes('/Count 1 ')&&singleFarm.includes('/MediaBox [0 0 595 842]')&&singleFarm.indexOf(hex('Ferme 5'))<singleFarm.indexOf(hex('Ferme 0')),'Les six exploitations doivent tenir sur une feuille portrait avec la ferme travaillée en premier.');
    for(let i=6;i<11;i++)state.farms.push({id:'matrix'+i,name:'Ferme '+i});
    const visits=state.farms.map((farm,i)=>entry('matrix'+i,farm.id,'2026-12-'+String(i+1).padStart(2,'0')));
    const widePdf=buildMonthlyFarmPdf(visits.slice(0,10),localDate(day));
    expect(widePdf.includes('/Count 1 ')&&widePdf.includes('/MediaBox [0 0 842 595]'),'Dix exploitations travaillées doivent tenir sur une feuille paysage.');
    const splitPdf=buildMonthlyFarmPdf(visits,localDate(day));
    expect(splitPdf.includes('/Count 2 ')&&splitPdf.includes(hex('12 h'))&&splitPdf.includes(hex('10 h'))&&splitPdf.includes(hex('Total du mois (toutes exploitations)   22 h')),'Les sous-totaux des deux feuilles doivent se réconcilier avec le mois.');
    state.farms=originalFarms;
    const switchPdf=layout=>{select('pdfLayout').value=layout;select('pdfLayout').dispatchEvent(new Event('change'));};
    select('pdfPreview').close();openPdfPreview('2027-01');
    expect(select('pdfLayout').value==='detail','Un nouveau mois doit avoir son propre modèle.');
    switchPdf('replacement');
    expect(currentPdf.name.startsWith('remplacement-2027-01-'),'La feuille vierge doit être disponible sur un mois sans heures.');
    select('pdfPreview').close();select('homePdfButton').click();
    expect(select('pdfLayout').value==='farms','Le tableau de décembre doit se rouvrir directement.');
    switchPdf('client');select('pdfScopeClient').value='a';select('pdfScopeClient').dispatchEvent(new Event('change'));
    select('pdfPreview').close();renderPdfMonthPicker();select('pdfMonthSelect').value='2026-12';select('pdfExportButton').click();
    expect(select('pdfLayout').value==='client'&&select('pdfScopeClient').value==='a','Les accès Accueil et Profil doivent reprendre le même client et le même modèle pour le mois.');
    expect(!(await currentPdf.file.text()).includes(hex('Confidentiel B')),'Le relevé mémorisé doit rester individuel.');
    select('pdfPreview').close();openPdfPreview('2027-01');
    expect(select('pdfLayout').value==='replacement','Le choix de décembre ne doit pas écraser celui de janvier.');
    select('pdfPreview').close();select('homePdfButton').click();
    switchPdf('detail');
    expect((await currentPdf.file.text())===webPdf,'Revenir au relevé détaillé doit restituer le document initial.');
    select('pdfPreview').close();
    const busyMonth=Array.from({length:95},(_,i)=>({...entry('many'+i,'a',day),notes:'Intervention '+i}));
    expect(!/\/Count 1\b/.test(buildHoursPdf(busyMonth,localDate(day),'a')),'Un long relevé client doit être paginé.');
    select('clientReportDialog').close();
    const today=isoDate(new Date());
    const week=absenceDates(today,'week');
    const otherDay=week.find(date=>date!==today);
    activeMonth=localDate(today.slice(0,7)+'-01');
    state.farms.push({id:'c',name:'Ferme C',town:'',color:'#28755b',hourlyRate:40});
    state.entries=[{...entry('todayA','a',today),hourlyRate:25},{...entry('weekA','a',otherDay),hourlyRate:31.75},entry('weekB','b',otherDay),entry('weekC','c',otherDay)];
    state.lastEntryId='todayA';
    saveState();
    document.querySelector('.nav-button[data-view="home"]').click();
    expect(select('homeView').firstElementChild.contains(select('homeVisits'))&&select('homeDayHours').textContent==='2 h','La journée et son total doivent apparaître en tête de l’accueil.');
    const homeVisit=select('homeVisits').querySelector('[data-home-edit="todayA"]');
    expect(homeVisit.textContent.includes('Ferme A')&&homeVisit.textContent.includes('08:00–10:00'),'Le passage affiche ses horaires et son client.');
    homeVisit.click();
    expect(select('entryDialog').open&&editingEntryId==='todayA','Toucher le passage depuis l’accueil doit modifier la bonne saisie.');
    select('entryDialog').close();
    const card=select('homeClientSummary');
    const named=()=>select('homeClientName').textContent;
    const swipe=(x,y)=>{
      const opts={bubbles:true,pointerType:'touch',pointerId:11,isPrimary:true,button:0};
      card.dispatchEvent(new PointerEvent('pointerdown',{...opts,clientX:150,clientY:100}));
      card.dispatchEvent(new PointerEvent('pointerup',{...opts,clientX:150+x,clientY:100+y}));
    };
    expect(named()==='Ferme A'&&select('homeClientDayLabel').textContent==='Aujourd’hui','Le dernier client du jour doit apparaître par défaut.');
    expect(select('homeClientDayHours').textContent==='2 h'&&select('homeClientDayRevenue').textContent===euro(50),'Le bilan du jour doit utiliser le tarif de la saisie.');
    expect(select('homeClientWeekHours').textContent==='4 h'&&select('homeClientWeekRevenue').textContent===euro(113.5),'Le total hebdomadaire doit cumuler les saisies de ce seul client.');
    const monthTotal=select('statRevenue').textContent;
    swipe(-100,9);expect(activeTab()==='home'&&named()==='Confidentiel B'&&select('homeClientDayHours').textContent==='0 h','Glissement vers le deuxième client ou remise à zéro du jour incorrect.');
    swipe(-45,90);expect(named()==='Confidentiel B','Un défilement vertical ne doit pas changer de client.');
    renderAll();expect(named()==='Confidentiel B','Le rafraîchissement doit conserver le client choisi.');
    swipe(-100,3);expect(named()==='Ferme C'&&select('homeClientWeekRevenue').textContent===euro(80),'Glissement vers le troisième client incorrect.');
    swipe(100,-5);expect(named()==='Confidentiel B','Le glissement dans l’autre sens doit revenir au client précédent.');
    select('homeClientPrev').click();expect(named()==='Ferme A'&&select('statRevenue').textContent===monthTotal,'Les flèches doivent agir uniquement sur le bilan par client.');
    state.entries=state.entries.filter(row=>row.farmId==='a');renderAll();
    const previous=select('homeClientPrev'),next=select('homeClientNext');
    const nameBox=select('homeClientName').getBoundingClientRect();
    expect(previous.getBoundingClientRect().right<=nameBox.left&&next.getBoundingClientRect().left>=nameBox.right&&next.getBoundingClientRect().height>=44,'Les deux flèches doivent encadrer le nom affiché.');
    previous.click();
    expect(named()==='Ferme C'&&select('homeClientWeekHours').textContent==='0 h'&&select('homeClientWeekRevenue').textContent===euro(0),'La flèche gauche doit atteindre le dernier client, même sans heures.');
    next.click();expect(named()==='Ferme A'&&select('homeClientPosition').textContent==='1 / 3','La flèche droite doit revenir au premier client.');
    activeMonth=localDate('2025-12-01');state.entries=[entry('old','c','2025-12-31'),entry('year','b','2026-01-01')];renderAll();
    expect(select('homeClientPosition').textContent==='1 / 3'&&select('homeClientDayLabel').textContent!=='Aujourd’hui','La semaine d’un mois passé doit pouvoir traverser le Nouvel An.');
    state.entries=[];renderAll();expect(!select('homeClientEmpty').hidden&&select('homeClientDetails').hidden&&select('homeClientNav').hidden,'État vide du bilan manquant.');
    activeMonth=localDate(today);state.farms=state.farms.slice(0,1);renderAll();
    expect(named()==='Ferme A'&&!select('homeClientDetails').hidden&&previous.disabled&&next.disabled,'Avec un seul client sans heures, la fiche reste visible et les flèches sont désactivées.');
    state.farms=[];renderAll();expect(!select('homeClientEmpty').hidden&&select('homeClientDetails').hidden,'Accueil vide après retrait du dernier client.');
    // Données d'une ancienne installation : fiche fournie, fiche archivée et saisie sans fiche.
    state.farms=[{id:'lcdc',name:'Client principal'},{id:'archived',name:'Ancienne ferme'}];
    state.deletedFarmIds=['archived'];
    state.entries=['lcdc','archived','missing'].map(id=>entry(id,id,today));
    const savedEntries=JSON.stringify(state.entries);
    renderAll();
    expect(select('homeClientDetails').hidden&&select('homeClientPosition').hidden&&select('homeClientEmpty').textContent==='Aucun client enregistré.','Une ancienne fiche ou saisie ne doit pas créer de carte.');
    expect(select('statHours').textContent==='6 h','Les heures historiques doivent rester dans le bilan mensuel.');
    state.farms.push({id:'custom',name:'Client principal'},{id:'other',name:'Ferme des Prés'});
    renderAll();
    expect(named()==='Client principal'&&select('homeClientPosition').textContent==='1 / 2'&&select('homeClientWeekHours').textContent==='0 h','Une fiche homonyme enregistrée par l’utilisateur reste consultable.');
    next.click();expect(named()==='Ferme des Prés','La deuxième fiche enregistrée doit être accessible sans heures.');
    next.click();expect(named()==='Client principal'&&select('homeClientPosition').textContent==='1 / 2','Les flèches doivent boucler uniquement sur les fiches enregistrées.');
    state.farms[0].name='Ferme des Landes';renderAll();
    expect(named()==='Ferme des Landes'&&select('homeClientWeekHours').textContent==='2 h'&&select('homeClientPosition').textContent==='1 / 3','Une ancienne fiche personnalisée doit retrouver ses heures.');
    expect(JSON.stringify(state.entries)===savedEntries&&select('statHours').textContent==='6 h','Le filtrage du bilan ne doit pas modifier les anciennes saisies.');
    const oldData={rate:25,farms:[{id:'one',name:'Ferme A'},{id:'two',name:'Ferme B',hourlyRate:31}],
      entries:[entry('default','one',today),entry('specific','two',today),
        {...entry('free','one',today),hourlyRate:0},{...entry('fixed','one',today),hourlyRate:16}]};
    localStorage.setItem(STORE_KEY,JSON.stringify(oldData));state=loadState();renderAll();
    expect(state.rate===0&&select('rateInput').value==='0'&&loadState().defaultRateVersion===1,'La mise à jour doit remplacer une seule fois les anciens 25 €/h.');
    expect(totalRevenue(state.entries)===144&&farmRate('two')===31&&farmRate('one')===0,'Les montants des saisies et les taux spécifiques doivent être conservés.');
    openFarmForm('one');expect(select('farmRate').placeholder.includes('0 €/h')&&select('farmRate').closest('label').textContent.includes('Taux horaire'),'La fiche doit annoncer le nouveau taux horaire par défaut.');select('farmDialog').close();
    select('rateInput').value='25';select('rateInput').dispatchEvent(new Event('change'));
    expect(loadState().rate===25&&LcmcSyncCore.clean(loadState()).rate===25,'Un taux choisi après la mise à jour doit rester enregistré, même à 25.');
    const migrated=LcmcSyncCore.clean(oldData);
    expect(migrated.rate===0&&migrated.entries.find(row=>row.id==='default').hourlyRate===25,'Une ancienne sauvegarde synchronisée doit conserver son historique.');
    expect(LcmcSyncCore.clean({...oldData,rate:32}).rate===32,'Un ancien taux personnalisé différent de 25 doit être conservé.');
    const restoreField=select('restoreInput'), transfer=new DataTransfer();
    transfer.items.add(new File([JSON.stringify(oldData)],'heures.json',{type:'application/json'}));restoreField.files=transfer.files;
    await restoreField.onchange({target:restoreField});
    expect(loadState().rate===0&&totalRevenue(state.entries)===144,'Restaurer un ancien fichier doit appliquer la même migration.');
    document.documentElement.dataset.clientTests='passed';
  } catch (error) { document.documentElement.dataset.clientTests=error.stack||error.message; }
}

const temp=fs.mkdtempSync(path.join(os.tmpdir(),'lcmc-client-tests-'));
const server=http.createServer((req,res)=>{
  const name=new URL(req.url,'http://localhost').pathname;
  if(name==='/'){
    const page=fs.readFileSync(path.join(root,'index.html'),'utf8').replace('</body>',`<script>(${checkUi.toString()})()</script></body>`);
    res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});res.end(page);return;
  }
  const file=path.resolve(root,'.'+name);
  if(!file.startsWith(root+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile()){res.writeHead(404);res.end();return;}
  const type={'.js':'text/javascript','.css':'text/css','.png':'image/png','.jpg':'image/jpeg','.woff2':'font/woff2'}[path.extname(file)]||'application/octet-stream';
  res.writeHead(200,{'Content-Type':type});fs.createReadStream(file).pipe(res);
});
server.listen(0,'127.0.0.1',()=>{
  const chrome=spawn(process.env.CHROME_BIN||'google-chrome',['--headless','--disable-gpu','--no-sandbox','--disable-dev-shm-usage','--disable-background-networking',`--user-data-dir=${temp}`,'--dump-dom','--virtual-time-budget=7000',`http://127.0.0.1:${server.address().port}/`]);
  let output='';chrome.stdout.on('data',data=>{output+=data});chrome.stderr.resume();
  const timeout=setTimeout(()=>chrome.kill('SIGKILL'),45000);
  chrome.on('error',error=>console.error(error.message));
  chrome.on('close',code=>{
    clearTimeout(timeout);server.close();fs.rmSync(temp,{recursive:true,force:true,maxRetries:3});
    const result=output.match(/<html[^>]*data-client-tests="([^"]*)"/s)?.[1];
    if(code!==0||result!=='passed'){console.error(result||'Le navigateur ne termine pas le parcours client.');process.exitCode=1;}
    else console.log('Tarifs, absences, synchronisation, confidentialité, impression, profil modifiable, tarif initial, choix clients/employeurs, PDF et bilan glissant par client validés.');
  });
});
