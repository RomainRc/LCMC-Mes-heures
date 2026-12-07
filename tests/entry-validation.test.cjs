const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const source=fs.readFileSync(path.join(__dirname,'../app.js'),'utf8');
const rules=source.slice(source.indexOf('function entryTimeIssue('),source.indexOf('function displayHours('));
const handler=source.slice(source.indexOf("$('#entryForm').addEventListener('submit',event=>"),source.indexOf("$('#farmForm').addEventListener"));
const valid={date:'2026-12-06',farmId:'a',morningStart:'08:00',morningEnd:'12:00',afternoonStart:'13:00',afternoonEnd:'17:00',breakMinutes:0,kilometres:60,notes:''};
const empty={...valid,morningStart:'',morningEnd:'',afternoonStart:'',afternoonEnd:'',kilometres:0};
const old={...valid,id:'old',hourlyRate:31.25,morningStart:'08:06',morningEnd:'15:06',afternoonStart:'12:06',afternoonEnd:'17:06'};

function form(draft,{editing=true,storageFails=false}={}){
  let submit;
  const saved=[],errors=[],messages=[];
  const other={...empty,id:'other',farmId:'b',afternoonStart:'18:00',afternoonEnd:'20:00'};
  const original={entries:[old,other],lastEntryId:'old',lastFarmId:'a',nonWorkingDays:[]};
  const context={
    state:structuredClone(original),editingEntryId:editing?'old':null,entryTemplateSourceId:null,entryDialogMotion:{closing:false},
    selectedDate:'2026-12-06',activeMonth:new Date(2026,11,1),crypto:{randomUUID:()=> 'new'},
    $:()=>({addEventListener(name,fn){submit=fn;}}),readEntryDraft:()=>({...draft,kilometres:String(draft.kilometres??'')}),
    clearEntryError(){errors.length=0;},showEntryError(issue){errors.push(issue);},
    activeFarms:()=>[{id:'a'},{id:'b'}],validDayDate:date=>/^\d{4}-\d{2}-\d{2}$/.test(date),
    getFarm:id=>({name:id==='b'?'Wilfried':'3horizons'}),contactNoun:()=> 'client',appliedRate:entry=>entry.hourlyRate,farmRate:()=>25,
    localDate:value=>new Date(value+'T00:00:00'),
    saveState(){if(storageFails)throw Error('QuotaExceeded');saved.push(structuredClone(context.state));},
    closeEntryDialog(){messages.push('closed');},toast(message){messages.push(message);}
  };
  vm.createContext(context);vm.runInContext(rules+handler,context);
  return {context,saved,errors,messages,submit:()=>submit({preventDefault(){}})};
}

test('Capture utilisateur : les plages 08:06–15:06 et 12:06–17:06 sont refusées sans toucher à la saisie enregistrée',()=>{
  const a=form(old);a.submit();
  assert.equal(a.saved.length,0);assert.match(a.errors[0].message,/chevauchent/);
  assert.equal(a.context.state.entries[0].morningEnd,'15:06');
  assert.deepEqual(a.messages,[]);
});

test('Correction valide : même identifiant et même tarif, kilomètres et autres saisies conservés',()=>{
  const a=form(valid);a.submit();
  assert.equal(a.saved.length,1);const record=a.saved[0].entries.find(e=>e.id==='old');
  assert.equal(record.morningEnd,'12:00');assert.equal(record.afternoonStart,'13:00');
  assert.equal(record.hourlyRate,31.25);assert.equal(record.kilometres,60);
  assert.equal(a.saved[0].entries.length,2);assert.equal(a.messages.at(-1),'Journée mise à jour');
});

test('Remettre une saisie existante entièrement à zéro retire seulement cette intervention',()=>{
  const a=form(empty);a.submit();
  assert.equal(a.saved.length,1);assert.deepEqual(a.saved[0].entries.map(e=>e.id),['other']);
  assert.equal(a.saved[0].lastEntryId,'');assert.equal(a.messages.at(-1),'Saisie remise à zéro');
  assert.deepEqual(a.saved[0].nonWorkingDays,[]);
});

test('Une nouvelle saisie vide reste refusée',()=>{
  const a=form(empty,{editing:false});a.submit();
  assert.equal(a.saved.length,0);assert.match(a.errors[0].message,/plage horaire complète/);
  assert.equal(a.context.state.entries.length,2);
});

test('Ne pas supprimer discrètement des kilomètres ou des notes quand seuls les horaires sont effacés',()=>{
  for(const remaining of [{kilometres:60},{notes:'À conserver'}]){
    const a=form({...empty,...remaining});a.submit();
    assert.equal(a.saved.length,0);assert.match(a.errors[0].message,/vide aussi ces champs/);
    assert.equal(a.context.state.entries.length,2);
  }
});

test('Matinée seule, après-midi seul et plages contiguës sont acceptés ; une fin après midi reste autorisée',()=>{
  const a=form(valid);
  for(const entry of [
    {...valid,afternoonStart:'',afternoonEnd:''},
    {...valid,morningStart:'',morningEnd:''},
    {...valid,afternoonStart:'12:00'},
    {...valid,morningEnd:'15:00',afternoonStart:'15:00'}
  ])assert.equal(a.context.entryTimeIssue(entry),null);
});

test('Paires incomplètes, heures inversées ou égales, et pauses excessives sont expliquées',()=>{
  const a=form(valid);
  for(const entry of [
    {...valid,morningEnd:''},{...valid,afternoonStart:''},
    {...valid,morningEnd:'07:59'},{...valid,morningEnd:'08:00'},
    {...valid,afternoonEnd:'12:00'},{...valid,breakMinutes:480},
    {...valid,breakMinutes:-5},{...valid,breakMinutes:NaN}
  ])assert.ok(a.context.entryTimeIssue(entry));
});

test('Échec de stockage : la saisie précédente reste en mémoire et la fenêtre reste ouverte',()=>{
  const a=form(valid,{storageFails:true});const previous=JSON.stringify(a.context.state);a.submit();
  assert.equal(JSON.stringify(a.context.state),previous);assert.equal(a.saved.length,0);
  assert.deepEqual(a.messages,[]);assert.match(a.errors[0].message,/Enregistrement impossible/);
});

test('Un passage peut toucher la fin du précédent, mais ne peut pas recouvrir une autre intervention',()=>{
  const existing={...empty,id:'saved',farmId:'b',morningStart:'10:00',morningEnd:'12:00'};
  const a=form(valid);
  const issue=(draft,id=null)=>a.context.entryOverlapIssue({...empty,...draft},[existing],id);
  assert.equal(issue({morningStart:'08:00',morningEnd:'10:00'}),null);
  assert.equal(issue({afternoonStart:'12:00',afternoonEnd:'13:00'}),null);
  assert.match(issue({afternoonStart:'11:59',afternoonEnd:'13:00'}).message,/Wilfried.*10:00–12:00/);
  assert.equal(issue(existing,'saved'),null);
  assert.equal(issue({...existing,date:'2026-12-07'}),null);
});
