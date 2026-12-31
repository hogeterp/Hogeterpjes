const DEFAULT_DATA = {
  family: [
    {name:"Rinze", birth:"1966-12-18", email:""},
    {name:"Christa", birth:"1971-03-08", email:""},
    {name:"Tessa", birth:"2000-06-20", email:""},
    {name:"Maaike", birth:"2002-02-28", email:""},
    {name:"Jasmijn", birth:"2005-10-25", email:""},
    {name:"Lisa", birth:"2011-08-05", email:""},
    {name:"Rivaldo", birth:"1999-04-21", email:""}
  ],
  households: [
    {id:crypto.randomUUID(), name:"Rinze & Christa", members:["Rinze","Christa","Lisa","Jasmijn","Maaike"]},
    {id:crypto.randomUUID(), name:"Tessa & Rivaldo", members:["Tessa","Rivaldo"]},
    {id:crypto.randomUUID(), name:"Maaike", members:["Maaike"]},
    {id:crypto.randomUUID(), name:"Jasmijn", members:["Jasmijn"]}
  ],
  recipes: [],
  groceries: [],
  wishes: [],
  giftEvents: [],
  events: [],
  weekMenus: [],
  notifications: [],
  products: [],
  outings: [],
  stores: ["Jumbo","Albert Heijn","Lidl","Aldi","Plus","Dirk","Vomar","Hoogvliet","Action","Kruidvat","Etos","HEMA"]
};

const KEY="hogeterpjes-data-v1";
const PROFILE_KEY="hogeterpjes-demo-profile";
const PROFILE_PHOTO_KEY="hogeterpjes-profile-photo-v1";
const PRIVATE_AGENDA_KEY="hogeterpjes-private-agenda-v1";
const CALENDAR_PREF_KEY="hogeterpjes-calendar-preference-v1";
let showPastAgenda=false;
let signupVerificationInProgress=false;
let data=loadData();
data.products=Array.isArray(data.products)?data.products:[];
data.outings=Array.isArray(data.outings)?data.outings:[];
data.stores=Array.isArray(data.stores)&&data.stores.length?data.stores:["Jumbo","Albert Heijn","Lidl","Aldi","Plus","Dirk","Vomar","Hoogvliet","Action","Kruidvat","Etos","HEMA"];
let currentHousehold=data.households[0]?.id || "";
let currentWeekmenuHousehold="";
let currentWeekStart=calendarDay(new Date());
let simpleMode="";
let currentUser=null;
let auth=null;
let db=null;
let storage=null;
let cloudUnsubscribe=null;
let vaultFilesUnsubscribe=null;
let diaryUnsubscribe=null;
let diaryEntries=[];
let selectedDiaryPhotos=[];
let diaryExistingPhotoPaths=[];
let diaryPreviewObjectUrls=[];
let wishPurchases=null;
let wishPurchasesUid="";
const pendingWishPurchases=new Set();
let privateGiftIdeas=[];
let privateGiftIdeasUnsubscribe=null;
let managedFamily=null;
let managedFamilyUnsubscribe=null;
let privateTodos=[];
let privateTodosUnsubscribe=null;
let coupleIdeasUnsubscribe=null;
let coupleIdeas={campings:[],books:[]};
const COUPLE_IDEAS_DOC="privateCoupleIdeas/rinze-christa";
let weekMenusUnsubscribe=null;
let sharedAgendaUnsubscribe=null;
let sharedCollectionsReady=false;
let cloudReady=false;
let applyingRemote=false;
let saveTimer=null;
let sharedPhotoMigrationRunning=false;
let agendaSaveInProgress=false;
const agendaDeleteInProgress=new Set();
const SHARED_DATA_DOC="appData/hogeterpjes";
const ADMIN_DOC="appAdmin/settings";
const WEEK_MENUS_COLLECTION="sharedWeekMenus";
const SHARED_AGENDA_COLLECTION="sharedAgendaEvents";
const CHANGE_LOG_COLLECTION="appChangeLog";
const ADMIN_EMAIL="rohogeterp@gmail.com";
const DIARY_OWNER_EMAIL=ADMIN_EMAIL;
const STORAGE_LIMIT_BYTES=5*1024*1024*1024;
const STORAGE_USAGE_CACHE_KEY="hogeterpjes-storage-usage-v1";
const DATA_BACKUP_KEY="hogeterpjes-data-backup-v1";
const WISH_MIGRATION_KEY="hogeterpjes-wishes-cloud-migration-v1.3.39";
let storageUsageLoading=false;
let adminSettings={allowedEmails:[ADMIN_EMAIL],accounts:[{name:"Rinze",email:ADMIN_EMAIL,active:true}]};
const KNOWN_USERS = {
  "rohogeterp@gmail.com": "Rinze"
};

function withTimeout(promise, ms, message="Actie duurde te lang"){
  return Promise.race([
    promise,
    new Promise((_, reject)=>setTimeout(()=>reject(new Error(message)), ms))
  ]);
}

function provisionalProfile(user){
  const email=(user?.email || "").toLowerCase();
  const invited=adminSettings.accounts?.find(a=>(a.email||"").toLowerCase()===email);
  const displayName=
    invited?.name ||
    KNOWN_USERS[email] ||
    user?.displayName ||
    user?.email?.split("@")[0] ||
    "Familielid";

  return {
    uid:user.uid,
    email:user.email || "",
    displayName
  };
}


function cloneDefaults(){ return JSON.parse(JSON.stringify(DEFAULT_DATA)); }
function loadData(){
  try{
    const saved=localStorage.getItem(KEY);
    return saved ? JSON.parse(saved) : cloneDefaults();
  }catch(e){ return cloneDefaults(); }
}
function isInlineImage(value){
  return typeof value==="string" && value.startsWith("data:image/");
}

async function uploadSharedImage(value,kind,id){
  if(!isInlineImage(value)) return value||"";
  if(!storage || !currentUser) throw new Error("Firebase Storage is niet beschikbaar");
  const response=await fetch(value);
  const blob=await response.blob();
  const path=`shared-media/${kind}/${id}/${Date.now()}-${crypto.randomUUID()}.jpg`;
  const ref=storage.ref(path);
  await ref.put(blob,{contentType:blob.type||"image/jpeg",customMetadata:{ownerUid:currentUser.uid,kind}});
  return await ref.getDownloadURL();
}

async function migrateInlineSharedPhotos(){
  if(sharedPhotoMigrationRunning || !storage || !currentUser || !cloudReady) return;
  const groups=[["wishes","wishes"],["recipes","recipes"],["products","products"],["groceries","groceries"]];
  const pending=[];
  for(const [field,kind] of groups){
    for(const item of (Array.isArray(data[field])?data[field]:[])){
      if(isInlineImage(item?.photo)) pending.push([item,kind]);
    }
  }
  if(!pending.length) return;
  sharedPhotoMigrationRunning=true;
  try{
    setSyncStatus(`Foto's naar Firebase Storage verplaatsen…`);
    for(const [item,kind] of pending){
      item.photo=await uploadSharedImage(item.photo,kind,item.id||crypto.randomUUID());
    }
    localStorage.setItem(KEY,JSON.stringify(data));
    renderAll();
    sharedPhotoMigrationRunning=false;
    await pushDataToCloud();
    setSyncStatus("✓ Foto's verplaatst en gegevens opgeslagen");
  }catch(error){
    console.error("Fotomigratie mislukt",error);
    setSyncStatus("Foto's konden niet naar Storage worden verplaatst",true);
    showSaveWarning("Foto's konden niet naar Firebase Storage worden verplaatst. Publiceer eerst de storage.rules van v1.3.45.");
  }finally{
    sharedPhotoMigrationRunning=false;
  }
}

function saveData(){
  localStorage.setItem(KEY,JSON.stringify(data));
  renderAll();
  if(db && currentUser && cloudReady && !applyingRemote){
    clearTimeout(saveTimer);
    saveTimer=setTimeout(pushDataToCloud,350);
  }
}

async function pushDataToCloud(){
  if(!db || !currentUser || !cloudReady || sharedPhotoMigrationRunning) return;
  try{
    setSyncStatus("Wijzigingen opslaan…");
    const {events,weekMenus,family,...sharedData}=data;
    if(!managedFamily && isAdmin())sharedData.family=family;
    await db.doc(SHARED_DATA_DOC).set({
      ...sharedData,
      updatedAt: firebase.firestore.FieldValue.serverTimestamp(),
      updatedBy: currentUser.uid
    },{merge:true});
    setSyncStatus("✓ Opgeslagen in Firebase");
  }catch(error){
    console.error(error);
    setSyncStatus("Opslaan mislukt — controleer je verbinding",true);
    showSaveWarning("De wijziging kon niet in Firebase worden opgeslagen. Laat deze pagina open en probeer opnieuw.");
  }
}

function showSaveWarning(message){
  let box=document.getElementById("saveWarningToast");
  if(!box){
    box=document.createElement("div");
    box.id="saveWarningToast";
    box.className="save-warning-toast";
    document.body.appendChild(box);
  }
  box.textContent=message;
  box.classList.add("show");
  clearTimeout(showSaveWarning.timer);
  showSaveWarning.timer=setTimeout(()=>box.classList.remove("show"),6500);
}

async function writeChangeLog(kind,action,beforeValue,afterValue){
  if(!db || !currentUser) return;
  try{
    await db.collection(CHANGE_LOG_COLLECTION).add({
      kind,action,before:beforeValue||null,after:afterValue||null,
      userUid:currentUser.uid,userName:currentPersonName(),
      createdAt:firebase.firestore.FieldValue.serverTimestamp()
    });
  }catch(error){ console.warn("Back-upregistratie mislukt",error); }
}

async function saveWeekMenuRecord(record,beforeValue=null){
  if(!db || !currentUser) throw new Error("Firebase is niet beschikbaar");
  setSyncStatus("Weekmenu opslaan…");
  await db.collection(WEEK_MENUS_COLLECTION).doc(record.id).set({...record,serverUpdatedAt:firebase.firestore.FieldValue.serverTimestamp()},{merge:true});
  await writeChangeLog("weekmenu",beforeValue?"update":"create",beforeValue,record);
  setSyncStatus("✓ Weekmenu opgeslagen in Firebase");
}
async function deleteWeekMenuRecord(record){
  if(!db || !currentUser) throw new Error("Firebase is niet beschikbaar");
  setSyncStatus("Weekmenu verwijderen…");
  await withTimeout(
    db.collection(WEEK_MENUS_COLLECTION).doc(record.id).delete(),
    20000,
    "Weekmenu verwijderen duurde te lang"
  );
  void writeChangeLog("weekmenu","delete",record,null);
  setSyncStatus("✓ Weekmenu bijgewerkt");
}
async function saveSharedAgendaRecord(record,beforeValue=null){
  if(!db || !currentUser) throw new Error("Firebase is niet beschikbaar");
  setSyncStatus("Afspraak opslaan…");
  await db.collection(SHARED_AGENDA_COLLECTION).doc(record.id).set({...record,serverUpdatedAt:firebase.firestore.FieldValue.serverTimestamp()},{merge:true});
  await writeChangeLog("agenda",beforeValue?"update":"create",beforeValue,record);
  setSyncStatus("✓ Afspraak opgeslagen in Firebase");
}
async function deleteSharedAgendaRecord(record){
  if(!db || !currentUser) throw new Error("Firebase is niet beschikbaar");
  setSyncStatus("Afspraak verwijderen…");
  await withTimeout(
    db.collection(SHARED_AGENDA_COLLECTION).doc(record.id).delete(),
    20000,
    "Afspraak verwijderen duurde te lang"
  );
  void writeChangeLog("agenda","delete",record,null);
  setSyncStatus("✓ Agenda bijgewerkt");
}

function subscribeSharedCollections(){
  if(!db || !currentUser) return;
  if(weekMenusUnsubscribe) weekMenusUnsubscribe();
  if(sharedAgendaUnsubscribe) sharedAgendaUnsubscribe();
  let weekLoaded=false, agendaLoaded=false;
  const markReady=()=>{ if(weekLoaded&&agendaLoaded){ sharedCollectionsReady=true; setSyncStatus("✓ Alles is gesynchroniseerd"); } };
  weekMenusUnsubscribe=db.collection(WEEK_MENUS_COLLECTION).onSnapshot(async snap=>{
    const rows=snap.docs.map(doc=>({id:doc.id,...doc.data()}));
    if(snap.empty && !weekLoaded && Array.isArray(data.weekMenus) && data.weekMenus.length){
      const batch=db.batch(); data.weekMenus.forEach(row=>batch.set(db.collection(WEEK_MENUS_COLLECTION).doc(row.id),row));
      await batch.commit();
    }else{
      data.weekMenus=rows; localStorage.setItem(KEY,JSON.stringify(data)); renderWeekmenu(); renderHome();
    }
    weekLoaded=true; markReady();
  },error=>{ console.error(error); setSyncStatus("Weekmenu kon niet worden geladen",true); });
  sharedAgendaUnsubscribe=db.collection(SHARED_AGENDA_COLLECTION).onSnapshot(async snap=>{
    const rows=snap.docs.map(doc=>({id:doc.id,...doc.data()}));
    if(snap.empty && Array.isArray(data.events) && data.events.length){
      const batch=db.batch(); data.events.forEach(row=>batch.set(db.collection(SHARED_AGENDA_COLLECTION).doc(row.id),row));
      await batch.commit();
    }else{
      data.events=rows; localStorage.setItem(KEY,JSON.stringify(data)); renderAgenda(); renderHome();
    }
    agendaLoaded=true; markReady();
  },error=>{ console.error(error); setSyncStatus("Agenda kon niet worden geladen",true); });
}

function setSyncStatus(text,isError=false){
  const el=document.getElementById("syncStatus");
  if(el) el.textContent=text;
  if(firebaseStatus){
    firebaseStatus.textContent=isError ? "Firebase-fout" : (currentUser ? "Firebase online" : "Firebase gekoppeld");
    firebaseStatus.classList.toggle("online",!isError && !!currentUser);
    firebaseStatus.classList.toggle("error",isError);
  }
}


function cloudList(value){
  if(Array.isArray(value)) return value;
  if(value && typeof value==="object"){
    const keys=Object.keys(value);
    if(keys.length && keys.every(k=>/^\d+$/.test(k))){
      return keys.sort((a,b)=>Number(a)-Number(b)).map(k=>value[k]);
    }
  }
  return null;
}

async function restoreWishesDirectlyFromFirestore(){
  if(!db || !currentUser) return false;
  try{
    const snap=await db.doc(SHARED_DATA_DOC).get({source:"server"});
    if(!snap.exists) return false;
    const wishes=cloudList(snap.get("wishes"));
    if(Array.isArray(wishes) && wishes.length){
      data.wishes=wishes;
      try{ localStorage.setItem(KEY,JSON.stringify(data)); }catch(e){}
      syncWishPurchases();
      renderWishes();
      renderHome();
      return true;
    }
  }catch(err){
    console.error("Wensen rechtstreeks uit Firestore herstellen mislukt",err);
  }
  return false;
}

function subscribeToCloudData(){
  if(!db || !currentUser) return;
  if(cloudUnsubscribe) cloudUnsubscribe();

  setSyncStatus("Gegevens laden…");
  cloudUnsubscribe=db.doc(SHARED_DATA_DOC).onSnapshot(async snap=>{
    try{
      if(snap.exists){
        const remote=snap.data() || {};
        try{ localStorage.setItem(DATA_BACKUP_KEY,JSON.stringify(data)); }catch(e){ console.warn("Lokale back-up mislukt",e); }

        const remoteWishes=cloudList(remote.wishes);
        const remoteRecipes=cloudList(remote.recipes);
        const remoteProducts=cloudList(remote.products);

        applyingRemote=true;
        data={
          family:managedFamily ? managedFamily.map(p=>({...p})) : (cloudList(remote.family) || cloneDefaults().family),
          households:cloudList(remote.households) || cloneDefaults().households,
          recipes:remoteRecipes || [],
          groceries:cloudList(remote.groceries) || [],
          wishes:remoteWishes || [],
          giftEvents:cloudList(remote.giftEvents) || [],
          events:Array.isArray(data.events)?data.events:(cloudList(remote.events) || []),
          weekMenus:Array.isArray(data.weekMenus)?data.weekMenus:(cloudList(remote.weekMenus) || []),
          notifications:cloudList(remote.notifications) || [],
          products:remoteProducts || [],
          outings:cloudList(remote.outings) || [],
          stores:(cloudList(remote.stores) || []).length ? cloudList(remote.stores) : data.stores
        };

        localStorage.setItem(KEY,JSON.stringify(data));
        syncWishPurchases();
        renderAll();
        applyingRemote=false;
        cloudReady=true;
        setSyncStatus("Alles is gesynchroniseerd");

        if(!data.wishes.length){
          const restored=await restoreWishesDirectlyFromFirestore();
          if(restored) setSyncStatus("✓ Wensen rechtstreeks uit Firebase hersteld");
        }

        if(data.wishes.length || data.recipes.length || data.products.length){
          setTimeout(()=>migrateInlineSharedPhotos(),250);
        }
      }else{
        cloudReady=true;
        setSyncStatus("Firebase-document ontbreekt",true);
      }
    }catch(error){
      applyingRemote=false;
      console.error("Gedeelde Firebase-data verwerken mislukt",error);
      setSyncStatus("Gedeelde gegevens konden niet worden geladen",true);
    }
  },error=>{
    console.error("Firebase-data laden mislukt",error);
    setSyncStatus("Firebase-data kon niet worden geladen",true);
  });
}

function fmtDate(iso){ return new Intl.DateTimeFormat("nl-NL",{day:"numeric",month:"long",year:"numeric"}).format(new Date(iso+"T12:00:00")); }
function ageFor(iso){
  const b=new Date(iso+"T12:00:00"), n=new Date(); let a=n.getFullYear()-b.getFullYear();
  if(n < new Date(n.getFullYear(),b.getMonth(),b.getDate())) a--; return a;
}
function getNextBirthday(){
  const now=new Date(); now.setHours(0,0,0,0);
  return data.family.map(p=>{
    const b=new Date(p.birth+"T12:00:00");
    let next=new Date(now.getFullYear(),b.getMonth(),b.getDate());
    if(next<now) next.setFullYear(next.getFullYear()+1);
    return {...p,next,days:Math.round((next-now)/86400000)};
  }).sort((a,b)=>a.days-b.days)[0];
}
function initials(name=""){ return name.split(/\s+/).map(x=>x[0]).join("").slice(0,2).toUpperCase() || "?"; }

function currentPersonName(){
  const name=currentUser?.displayName || currentUser?.name || "";
  const exact=data.family.find(p=>p.name.toLowerCase()===name.toLowerCase());
  if(exact) return exact.name;

  const email=(currentUser?.email || "").toLowerCase();
  const byEmail=data.family.find(p=>(p.email || "").toLowerCase()===email);
  return byEmail?.name || name;
}

function isDiaryOwner(){
  return (currentUser?.email || "").toLowerCase()===DIARY_OWNER_EMAIL;
}

function updateDiaryAccess(){
  const allowed=isDiaryOwner();
  const menu=document.getElementById("diaryMenuBtn");
  const page=document.querySelector('[data-page="dagboek"]');
  const homeCard=document.getElementById("dashboardDiaryCard");
  if(menu) menu.classList.toggle("hidden",!allowed);
  if(homeCard) homeCard.classList.toggle("hidden",!allowed);
  if(page) page.classList.toggle("diary-denied",!allowed);
  if(!allowed && page?.classList.contains("active")) navigate("home");
}

function wishEditorPeople(){
  if(!currentUser)return [];
  const person=purchasePersonName();
  return person==="Tessa" ? ["Tessa","Rivaldo"] : (person ? [person] : []);
}
function canManageWish(wish){
  return !!wish && wishEditorPeople().includes(wish.person);
}
function fillWishPeople(selected=wishPerson.value){
  const editing=data.wishes.find(w=>w.id===wishEditId.value);
  const people=editing&&canManageWish(editing)?[editing.person]:wishEditorPeople();
  wishPerson.innerHTML=people.map(person=>`<option value="${escapeHtml(person)}">${escapeHtml(person)}</option>`).join("");
  wishPerson.value=people.includes(selected)?selected:(people[0]||"");
  wishPerson.disabled=!!editing || people.length<=1;
  const note=document.getElementById("wishDelegateNote");
  if(note)note.classList.toggle("hidden",purchasePersonName()!=="Tessa");
}

function householdById(id){ return data.households.find(h=>h.id===id); }
function mealAttendees(meal){
  const household=householdById(meal?.householdId || currentWeekmenuHousehold);
  if(Array.isArray(meal?.attendees)) return meal.attendees;
  return (household?.members || []).map(name=>({type:"family",name}));
}
function attendeeCount(meal){ return Math.max(1,mealAttendees(meal).length); }
function addNotification({householdId="",text="",type="info"}){
  data.notifications=data.notifications || [];
  data.notifications.unshift({id:crypto.randomUUID(),householdId,text,type,createdBy:currentPersonName(),createdAt:new Date().toISOString(),readBy:[]});
  data.notifications=data.notifications.slice(0,150);
}
function visibleNotifications(){
  const ids=userHouseholdIds();
  return (data.notifications || []).filter(n=>!n.householdId || ids.includes(n.householdId));
}
function renderNotifications(){
  if(!window.notificationList) return;
  const email=(currentUser?.email || "").toLowerCase();
  const rows=visibleNotifications();
  notificationList.innerHTML=rows.length?rows.map(n=>`<article class="item-card notification-item ${n.readBy?.includes(email)?"is-read":""}">
    <div><strong>${escapeHtml(n.text)}</strong><div class="meta">${new Intl.DateTimeFormat("nl-NL",{day:"numeric",month:"short",hour:"2-digit",minute:"2-digit"}).format(new Date(n.createdAt))}${n.createdBy?` · door ${escapeHtml(n.createdBy)}`:""}</div></div>
    <button class="mini-btn" onclick="markNotificationRead('${n.id}')">${n.readBy?.includes(email)?"Gelezen":"Markeer gelezen"}</button>
  </article>`).join(""):`<div class="card muted">Nog geen meldingen.</div>`;
  const unread=rows.filter(n=>!n.readBy?.includes(email)).length;
  if(window.notificationBadge){ notificationBadge.textContent=unread; notificationBadge.classList.toggle("hidden",!unread); }
}
window.markNotificationRead=id=>{
  const n=(data.notifications || []).find(x=>x.id===id); if(!n)return;
  const email=(currentUser?.email || "").toLowerCase(); n.readBy=Array.from(new Set([...(n.readBy||[]),email])); saveData();
};



const WEEK_DAYS=["Vrijdag","Zaterdag","Zondag","Maandag","Dinsdag","Woensdag","Donderdag"];

function getMonday(value){
  const date=new Date(value);
  date.setHours(12,0,0,0);
  const day=date.getDay();
  const diff=day===0 ? -6 : 1-day;
  date.setDate(date.getDate()+diff);
  return date;
}

function getFriday(value){
  const date=new Date(value);
  date.setHours(12,0,0,0);
  const day=date.getDay();
  const diff=(day-5+7)%7;
  date.setDate(date.getDate()-diff);
  return date;
}

function isoDate(date){
  const d=new Date(date);
  const y=d.getFullYear();
  const m=String(d.getMonth()+1).padStart(2,"0");
  const day=String(d.getDate()).padStart(2,"0");
  return `${y}-${m}-${day}`;
}

function calendarDay(value){
  const d=new Date(value);
  d.setHours(12,0,0,0);
  return d;
}

function addDays(date,days){
  const d=new Date(date);
  d.setDate(d.getDate()+days);
  return d;
}

function getIsoWeek(date){
  const d=new Date(Date.UTC(date.getFullYear(),date.getMonth(),date.getDate()));
  const dayNum=d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate()+4-dayNum);
  const yearStart=new Date(Date.UTC(d.getUTCFullYear(),0,1));
  return Math.ceil((((d-yearStart)/86400000)+1)/7);
}

function accessibleHouseholds(){
  const ids=userHouseholdIds();
  return data.households.filter(h=>ids.includes(h.id));
}

// Display seven consecutive calendar dates; Firestore retains the original Friday/weekStart schema.
function weekMenuKey(){ return isoDate(getFriday(currentWeekStart)); }
function mealSlotForDate(date){
  const d=calendarDay(date);
  return {weekStart:isoDate(getFriday(d)),dayIndex:(d.getDay()-5+7)%7};
}
function displayedMealDate(index){ return addDays(currentWeekStart,index); }
function getWeekMeals(householdId=currentWeekmenuHousehold){
  const slots=Array.from({length:7},(_,i)=>mealSlotForDate(displayedMealDate(i)));
  return (data.weekMenus||[]).filter(m=>m.householdId===householdId &&
    slots.some(slot=>slot.weekStart===m.weekStart && slot.dayIndex===Number(m.dayIndex)));
}
function getMealForDay(index){
  const slot=mealSlotForDate(displayedMealDate(index));
  return (data.weekMenus||[]).find(m=>m.householdId===currentWeekmenuHousehold &&
    m.weekStart===slot.weekStart && Number(m.dayIndex)===slot.dayIndex);
}
function weekDayName(date){
  return new Intl.DateTimeFormat('nl-NL',{weekday:'long'}).format(date);
}
function fillWeekMealDays(){
  weekMealDay.innerHTML=Array.from({length:7},(_,i)=>{
    const date=displayedMealDate(i);
    const label=new Intl.DateTimeFormat('nl-NL',{weekday:'long',day:'numeric',month:'short'}).format(date);
    return `<option value="${i}">${label}</option>`;
  }).join('');
}

function recipeMealName(meal){
  if(meal.recipeId){
    return data.recipes.find(r=>r.id===meal.recipeId)?.name || meal.name || "Onbekend recept";
  }
  return meal.name || "Gerecht";
}

function formatWeekRange(){
  const end=addDays(currentWeekStart,6);
  const formatter=new Intl.DateTimeFormat("nl-NL",{day:"numeric",month:"short"});
  return `${formatter.format(currentWeekStart)} t/m ${formatter.format(end)}`;
}

function fillWeekmenuHouseholds(){
  if(!window.weekmenuHousehold) return;
  const allowed=accessibleHouseholds();

  if(!allowed.some(h=>h.id===currentWeekmenuHousehold)){
    currentWeekmenuHousehold=allowed[0]?.id || "";
  }

  weekmenuHousehold.innerHTML=allowed.length
    ? allowed.map(h=>`<option value="${h.id}">${h.name}</option>`).join("")
    : `<option value="">Geen huishouden gekoppeld</option>`;
  weekmenuHousehold.value=currentWeekmenuHousehold;

  addWeekMealBtn.disabled=!currentWeekmenuHousehold;
  copyWeekmenuBtn.disabled=!currentWeekmenuHousehold;
  weekmenuGroceriesBtn.disabled=!currentWeekmenuHousehold;
}

let lastWeekmenuRenderDay=isoDate(new Date());
function renderWeekmenu(){
  if(!window.weekmenuList) return;
  const today=isoDate(new Date());
  if(today!==lastWeekmenuRenderDay){
    if(isoDate(currentWeekStart)===lastWeekmenuRenderDay) currentWeekStart=calendarDay(new Date());
    lastWeekmenuRenderDay=today;
  }
  fillWeekmenuHouseholds();

  weekmenuWeekLabel.textContent=isoDate(currentWeekStart)===isoDate(new Date())
    ? 'Vandaag en komende 6 dagen' : '7 dagen';
  if(window.todayWeekBtn) todayWeekBtn.disabled=isoDate(currentWeekStart)===isoDate(new Date());
  weekmenuDateRange.textContent=formatWeekRange();

  if(!currentWeekmenuHousehold){
    weekmenuList.innerHTML=`<div class="card muted">Je account is nog niet gekoppeld aan een huishouden.</div>`;
    return;
  }

  weekmenuList.innerHTML=Array.from({length:7},(_,index)=>{
    const day=weekDayName(displayedMealDate(index));
    const meal=getMealForDay(index);
    const actualDate=addDays(currentWeekStart,index);
    const dateLabel=new Intl.DateTimeFormat("nl-NL",{day:"numeric",month:"short"}).format(actualDate);

    return `<article class="card weekmenu-day ${meal?"has-meal":""}">
      <div class="weekmenu-day-head">
        <div><span>${dateLabel}</span><h3>${day}</h3></div>
        ${meal?`<button class="mini-btn danger-mini" type="button" onclick="deleteWeekMeal('${meal.id}')">Verwijder</button>`:""}
      </div>
      ${meal?`
        <button class="weekmenu-meal" type="button" onclick="editWeekMeal('${meal.id}')">
          <strong>${meal.recipeId?"📖":"🍽️"} ${recipeMealName(meal)}</strong>
          ${meal.note?`<span>${escapeHtml(meal.note)}</span>`:""}
          <small>Tik om te wijzigen</small>
        </button>
        <div class="eaters-block">
          <div class="eaters-title"><strong>👥 Wie eet mee? (${attendeeCount(meal)})</strong><button class="mini-btn" type="button" onclick="openAttendees('${meal.id}')">Aanpassen</button></div>
          <div class="chips">${mealAttendees(meal).map(a=>`<span class="chip">${a.type==="guest"?"Gast: ":""}${escapeHtml(a.name)}</span>`).join("") || `<span class="muted">Niemand geselecteerd</span>`}</div>
        </div>
      `:`
        <button class="weekmenu-empty" type="button" onclick="openWeekMealForDay(${index})">+ Gerecht toevoegen</button>
      `}
    </article>`;
  }).join("");
}

function showWeekMealFields(){
  const manual=weekMealType.value==="manual";
  weekMealManualLabel.classList.toggle("hidden",!manual);
  weekMealRecipeLabel.classList.toggle("hidden",manual);
  weekMealManual.required=manual;
  weekMealRecipe.required=!manual;
}

// Recheck local dates when the app is reopened or remains open across midnight.
let lastTodoRenderDay="";
function refreshDatedTodos(){
  if(isoDate(new Date())===lastTodoRenderDay)return;
  renderPrivateTodos();
  renderHome();
}
document.addEventListener('visibilitychange',()=>{
  if(!document.hidden){renderWeekmenu();refreshDatedTodos();}
});
setInterval(()=>{
  if(document.hidden)return;
  if(isoDate(new Date())!==lastWeekmenuRenderDay)renderWeekmenu();
  refreshDatedTodos();
},60000);

function fillWeekMealRecipes(){
  weekMealRecipe.innerHTML=data.recipes.length
    ? data.recipes.map(r=>`<option value="${r.id}">${r.name}</option>`).join("")
    : `<option value="">Nog geen recepten beschikbaar</option>`;
}

function openWeekMealDialog(dayIndex=0,meal=null){
  if(!currentWeekmenuHousehold) return;
  weekMealForm.reset();
  fillWeekMealDays();
  fillWeekMealRecipes();
  weekMealDay.value=String(dayIndex);
  weekMealEditId.value=meal?.id || "";

  if(meal){
    weekMealType.value=meal.recipeId ? "recipe" : "manual";
    weekMealRecipe.value=meal.recipeId || "";
    weekMealManual.value=meal.name || "";
    weekMealForm.elements.note.value=meal.note || "";
  }else{
    weekMealType.value=data.recipes.length ? "recipe" : "manual";
  }

  showWeekMealFields();
  weekMealDialog.showModal();
}

function scaledIngredientText(ingredient,recipeServings,householdSize){
  const i=normalizeIngredient(ingredient);
  const factor=householdSize/Math.max(1,Number(recipeServings)||1);
  const amount=formatScaledAmount(i.amount,factor);
  return [amount,i.unit,i.name].filter(Boolean).join(" ");
}

function loadPrivateEvents(){
  try{
    const all=JSON.parse(localStorage.getItem(PRIVATE_AGENDA_KEY) || "{}");
    return Array.isArray(all[currentUser?.uid]) ? all[currentUser.uid] : [];
  }catch(e){
    return [];
  }
}

function savePrivateEvents(events){
  try{
    const all=JSON.parse(localStorage.getItem(PRIVATE_AGENDA_KEY) || "{}");
    if(currentUser?.uid) all[currentUser.uid]=events;
    localStorage.setItem(PRIVATE_AGENDA_KEY,JSON.stringify(all));
  }catch(e){
    console.warn("Privé-agenda opslaan mislukt",e);
    throw new Error("De privé-agenda kon niet op dit apparaat worden opgeslagen. Maak opslagruimte vrij en probeer opnieuw.");
  }
}

function userHouseholdIds(){
  const person=currentPersonName();
  return data.households.filter(h=>h.members.includes(person)).map(h=>h.id);
}

function canSeeSharedEvent(event){
  if(event.visibility==="family") return true;
  if(event.visibility==="household") return userHouseholdIds().includes(event.householdId);
  if(event.visibility==="selected") return Array.isArray(event.visibleTo) && event.visibleTo.includes(currentPersonName());
  return false;
}

function formatAgendaDate(event){
  const date=new Date(event.date+"T12:00:00");
  const dateText=new Intl.DateTimeFormat("nl-NL",{
    weekday:"short",day:"numeric",month:"short",year:"numeric"
  }).format(date);
  const times=[event.startTime,event.endTime].filter(Boolean).join(" – ");
  const range=event.endDate&&event.endDate!==event.date?`${dateText} t/m ${fmtDate(event.endDate)}`:dateText;
  const result=times ? `${range} · ${times}` : range;
  return event.repeat?`${result} · 🔁 ${AgendaRepeat.labels[event.repeat.frequency]||'Herhaling'}`:result;
}

function agendaScopeLabel(event){
  if(event.visibility==="private") return "🔒 Privé";
  if(event.visibility==="family") return "👨‍👩‍👧‍👦 Familie";
  if(event.visibility==="selected") return `👥 ${Array.isArray(event.visibleTo)?event.visibleTo.join(", "):"Gekozen personen"}`;
  const household=data.households.find(h=>h.id===event.householdId);
  return `🏡 ${household?.name || "Huishouden"}`;
}

function getVisibleAgendaSources(){
  const privateEvents=loadPrivateEvents().map(e=>({...e,visibility:"private"}));
  const sharedEvents=(data.events || []).filter(canSeeSharedEvent);
  return [...privateEvents,...sharedEvents];
}
function getVisibleAgendaEvents(){
  return AgendaRepeat.expand(getVisibleAgendaSources());
}
function agendaSource(event){
  return getVisibleAgendaSources().find(source=>source.id===(event.seriesId||event.id)&&source.visibility===event.visibility);
}
async function saveAgendaException(source,date,patch){
  if(source.visibility==='private'){
    const events=loadPrivateEvents();const latest=events.find(e=>e.id===source.id);
    if(!latest)throw new Error('Deze afspraak bestaat niet meer.');
    const updated=AgendaRepeat.exception(latest,date,patch);
    savePrivateEvents(events.map(e=>e.id===source.id?updated:e));
  }else{
    if(!db||!currentUser)throw new Error('Log opnieuw in om de afspraak te wijzigen.');
    const ref=db.collection(SHARED_AGENDA_COLLECTION).doc(source.id);
    const updated=await db.runTransaction(async transaction=>{
      const snap=await transaction.get(ref);if(!snap.exists)throw new Error('Deze reeks bestaat niet meer.');
      const latest={...snap.data(),id:source.id};
      const value=AgendaRepeat.exception(latest,date,patch);
      transaction.set(ref,{...value,updatedAt:new Date().toISOString(),serverUpdatedAt:firebase.firestore.FieldValue.serverTimestamp()},{merge:true});
      return value;
    });
    data.events=data.events.map(e=>e.id===source.id?updated:e);
  }
  renderAgenda();renderHome();
}
function chooseAgendaSeriesAction(event,verb){
  if(!event.seriesId)return Promise.resolve('single');
  agendaSeriesTitle.textContent=verb;
  agendaSeriesChoice.returnValue='';
  return new Promise(resolve=>{
    agendaSeriesChoice.addEventListener('close',()=>resolve(agendaSeriesChoice.returnValue||null),{once:true});
    agendaSeriesChoice.showModal();
  });
}
function updateAgendaRepeatFields(){
  const single=!!agendaOccurrenceDate.value;
  agendaRepeatFrequency.disabled=single;agendaRepeatUntil.disabled=single;
  const frequency=single?'':agendaRepeatFrequency.value;
  agendaRepeatUntilLabel.classList.toggle('hidden',!frequency);
  agendaRepeatUntil.required=!!frequency;
  if(frequency&&!agendaRepeatUntil.value&&agendaForm.elements.date.value)agendaRepeatUntil.value=AgendaRepeat.defaultUntil(agendaForm.elements.date.value);
  agendaRepeatUntil.min=agendaForm.elements.date.value;
  if(!frequency){agendaRepeatSummary.textContent='';return;}
  try{const dates=AgendaRepeat.dates({date:agendaForm.elements.date.value,repeat:{frequency,until:agendaRepeatUntil.value}});agendaRepeatSummary.textContent=`${dates.length} afspraken (inclusief de eerste), tot en met ${fmtDate(agendaRepeatUntil.value)}.`;}
  catch(error){agendaRepeatSummary.textContent=error.message;}
}
agendaRepeatFrequency.onchange=updateAgendaRepeatFields;
agendaRepeatUntil.onchange=updateAgendaRepeatFields;
agendaForm.elements.date.addEventListener('change',()=>{agendaEndDate.min=agendaForm.elements.date.value;updateAgendaRepeatFields();});


function agendaEventHasPassed(event){
  const now=new Date();
  const endTime=event.endTime || event.startTime || "23:59";
  return new Date(`${event.endDate||event.date}T${endTime}:00`) < now;
}
function agendaDayLabel(dateIso){
  const today=new Date(); today.setHours(0,0,0,0);
  const date=new Date(dateIso+"T12:00:00"); date.setHours(0,0,0,0);
  const diff=Math.round((date-today)/86400000);
  if(diff===0) return "Vandaag";
  if(diff===1) return "Morgen";
  if(diff===-1) return "Gisteren";
  return new Intl.DateTimeFormat("nl-NL",{weekday:"long",day:"numeric",month:"long",year:"numeric"}).format(date);
}
let agendaView='month';
let agendaMonth=new Date(new Date().getFullYear(),new Date().getMonth(),1,12);
let agendaSelectedDay=isoDate(new Date());
function agendaOwner(event){return event?.agendaPerson||event?.createdByName||'Onbekend';}
function agendaColor(name){
  let hash=0;for(const letter of name)hash=(Math.imul(hash,31)+letter.charCodeAt(0))|0;
  return `hsl(${((hash%360)+360)%360} 58% 34%)`;
}
function fillAgendaPersons(value=currentPersonName()){
  const names=[...new Set([...data.family.map(p=>p.name),value].filter(Boolean))].sort((a,b)=>a.localeCompare(b,'nl'));
  agendaPerson.innerHTML=names.map(name=>`<option value="${escapeHtml(name)}">${escapeHtml(name)}</option>`).join('');agendaPerson.value=value;
}
function renderAgendaMonth(rows){
  const year=agendaMonth.getFullYear(),month=agendaMonth.getMonth();
  agendaMonthTitle.textContent=new Intl.DateTimeFormat('nl-NL',{month:'long',year:'numeric'}).format(agendaMonth);
  const start=new Date(year,month,1,12);start.setDate(1-(start.getDay()+6)%7);
  const today=isoDate(new Date());let html='';const owners=new Set();
  for(let i=0;i<42;i++){
    const day=new Date(start);day.setDate(start.getDate()+i);const date=isoDate(day);
    const events=rows.filter(e=>e.date<=date&&(e.endDate||e.date)>=date).sort((a,b)=>(a.startTime||'').localeCompare(b.startTime||''));
    if(day.getMonth()===month)events.forEach(e=>owners.add(agendaOwner(e)));
    const names=[...new Set(events.map(agendaOwner))];
    const label=`${agendaDayLabel(date)}: ${events.length} ${events.length===1?'afspraak':'afspraken'}${names.length?', '+names.join(', '):''}`;
    html+=`<button type="button" class="agenda-month-day ${day.getMonth()!==month?'outside-month':''} ${date===today?'is-today':''} ${date===agendaSelectedDay?'is-selected':''}" data-agenda-day="${date}" aria-label="${escapeHtml(label)}" aria-pressed="${date===agendaSelectedDay}" ${date===today?'aria-current="date"':''}><span class="agenda-day-number">${day.getDate()}</span><span class="agenda-day-colors">${names.slice(0,3).map(name=>`<i style="background:${agendaColor(name)}" aria-hidden="true"></i>`).join('')}</span>${events.length?`<small>${events.length}</small>`:'<small aria-hidden="true">&nbsp;</small>'}</button>`;
  }
  agendaMonthGrid.innerHTML=html;
  agendaColorLegend.innerHTML=[...owners].sort((a,b)=>a.localeCompare(b,'nl')).map(name=>`<span><i style="background:${agendaColor(name)}" aria-hidden="true"></i>${escapeHtml(name)}</span>`).join('')||'<span class="muted">Geen afspraken deze maand.</span>';
}
agendaMonthGrid.addEventListener('click',event=>{
  const day=event.target.closest('[data-agenda-day]');if(!day)return;
  agendaSelectedDay=day.dataset.agendaDay;
  agendaMonth=new Date(agendaSelectedDay.slice(0,7)+'-01T12:00:00');
  renderAgenda();
  agendaSelectedDayTitle.focus({preventScroll:true});
  const headerHeight=document.querySelector('.topbar')?.getBoundingClientRect().height||0;
  const top=window.scrollY+agendaSelectedDayTitle.getBoundingClientRect().top-headerHeight-16;
  window.scrollTo({top:Math.max(0,top),behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});
});
agendaPrevMonth.onclick=()=>{agendaMonth.setMonth(agendaMonth.getMonth()-1);agendaSelectedDay=isoDate(agendaMonth);renderAgenda();};
agendaNextMonth.onclick=()=>{agendaMonth.setMonth(agendaMonth.getMonth()+1);agendaSelectedDay=isoDate(agendaMonth);renderAgenda();};
agendaTodayBtn.onclick=()=>{agendaMonth=new Date(new Date().getFullYear(),new Date().getMonth(),1,12);agendaSelectedDay=isoDate(new Date());renderAgenda();};
agendaMonthViewBtn.onclick=()=>{agendaView='month';renderAgenda();};
agendaListViewBtn.onclick=()=>{agendaView='list';renderAgenda();};
function renderAgenda(){
  if(!window.agendaList) return;
  const type=agendaTypeFilter.value || "";
  const householdId=agendaHouseholdFilter.value || "";
  agendaHouseholdFilter.innerHTML=`<option value="">Alle huishoudens</option>`+data.households.filter(h=>userHouseholdIds().includes(h.id)).map(h=>`<option value="${h.id}">${h.name}</option>`).join("");
  agendaHouseholdFilter.value=householdId;
  let rows=getVisibleAgendaEvents().filter(e=>(!type||e.visibility===type)&&(!householdId||e.householdId===householdId));
  const monthView=agendaView==='month';
  agendaMonthPanel.classList.toggle('hidden',!monthView);togglePastAgendaBtn.classList.toggle('hidden',monthView);
  agendaSelectedDayTitle.classList.toggle('hidden',!monthView);agendaSelectedDayTitle.textContent=agendaDayLabel(agendaSelectedDay);
  agendaMonthViewBtn.setAttribute('aria-pressed',String(monthView));agendaListViewBtn.setAttribute('aria-pressed',String(!monthView));
  if(monthView){renderAgendaMonth(rows);rows=rows.filter(e=>e.date<=agendaSelectedDay&&(e.endDate||e.date)>=agendaSelectedDay);}
  else rows=rows.filter(e=>showPastAgenda ? agendaEventHasPassed(e) : !agendaEventHasPassed(e));
  rows.sort((a,b)=>(a.date+" "+(a.startTime||"")).localeCompare(b.date+" "+(b.startTime||"")));
  if(!monthView&&showPastAgenda) rows.reverse();
  if(window.togglePastAgendaBtn) togglePastAgendaBtn.textContent=showPastAgenda?"Toekomstige afspraken":"Eerdere afspraken";
  const groups={}; rows.forEach(e=>(groups[e.date]||=[]).push(e));
  agendaList.innerHTML=rows.length?Object.entries(groups).map(([date,events])=>`<section class="agenda-day-group">${monthView?'':`<h3 class="agenda-day-title">${agendaDayLabel(date)}</h3>`}${events.map(e=>`<article class="item-card agenda-card agenda-card-clickable" role="button" tabindex="0" onclick="openAgendaDetails('${e.id}','${e.visibility}')" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();openAgendaDetails('${e.id}','${e.visibility}')}" aria-label="Open afspraak ${escapeHtml(e.title)}" style="border-left:5px solid ${agendaColor(agendaOwner(e))}">
    <div class="agenda-card-head"><div><span class="agenda-scope">${agendaScopeLabel(e)}</span><small class="agenda-person-label">${escapeHtml(agendaOwner(e))}</small><h3>${escapeHtml(e.title)}</h3><div class="meta">${formatAgendaDate(e)}</div></div><div class="agenda-card-actions"><button class="mini-btn" type="button" onclick="event.stopPropagation();addToCalendar('${e.id}','${e.visibility}')">📅 Toevoegen</button><button class="mini-btn danger-mini" type="button" onclick="event.stopPropagation();deleteAgendaEvent('${e.id}','${e.visibility}')">Verwijderen</button></div></div>
    ${e.location?`<p>📍 ${escapeHtml(e.location)}</p>`:""}${e.photo?`<img class="agenda-card-photo" src="${e.photo}" alt="Foto bij ${escapeHtml(e.title)}">`:""}${e.note?`<p>${escapeHtml(e.note).replaceAll("\\n","<br>")}</p>`:""}<small class="agenda-tap-hint">Tik om te bekijken of wijzigen</small></article>`).join("")}</section>`).join(""):`<div class="card muted">${monthView?"Geen afspraken op deze dag.":showPastAgenda?"Geen eerdere afspraken.":"Geen komende afspraken."}</div>`;
}
function fillAgendaHouseholds(){
  const allowed=data.households.filter(h=>userHouseholdIds().includes(h.id));
  agendaHousehold.innerHTML=allowed.map(h=>`<option value="${h.id}">${h.name}</option>`).join("");
  agendaHouseholdLabel.classList.toggle("hidden",agendaVisibility.value!=="household");
  if(window.agendaSelectedPeopleField){
    agendaSelectedPeopleField.classList.toggle("hidden",agendaVisibility.value!=="selected");
    if(agendaVisibility.value==="selected" && !agendaSelectedPeopleChecks.children.length){
      agendaSelectedPeopleChecks.innerHTML=data.family.map(p=>`<label class="member-check"><input type="checkbox" name="visibleTo" value="${escapeHtml(p.name)}"><span>${escapeHtml(p.name)}</span></label>`).join("");
    }
  }
}

function navigate(page){
  if(page==="dagboek" && !isDiaryOwner()){ alert("Het dagboek is alleen beschikbaar voor Rinze."); return; }
  if((page==="samen-ideeen"||page==="boeken") && !isVaultPerson()){ alert("Deze ideeën zijn alleen beschikbaar voor Rinze en Christa."); return; }
  if(page==="meer"){ document.querySelector("#moreDialog").showModal(); return; }
  document.querySelectorAll(".page").forEach(x=>x.classList.toggle("active",x.dataset.page===page));
  document.querySelectorAll(".bottom-nav button").forEach(x=>x.classList.toggle("active",x.dataset.nav===page));
  window.scrollTo({top:0,behavior:"smooth"});
}
function bindNav(){
  document.addEventListener("click",e=>{
    const nav=e.target.closest("[data-nav]"); if(nav) navigate(nav.dataset.nav);
    const go=e.target.closest("[data-go]"); if(go){ closeDialogs(); navigate(go.dataset.go); }
    const close=e.target.closest("[data-close]"); if(close) close.closest("dialog").close();
  });
}
function closeDialogs(){ document.querySelectorAll("dialog[open]").forEach(d=>d.close()); }

function renderFamily(){
  const admin=isAdmin();
  if(window.addFamilyBtn){addFamilyBtn.classList.toggle("hidden",!admin);addFamilyBtn.disabled=!admin;}
  familyList.innerHTML=data.family.map(p=>`<article class="item-card">
    <div class="family-card-head">
      <div><h3>${escapeHtml(p.name)}</h3><div class="meta">${fmtDate(p.birth)} · ${ageFor(p.birth)} jaar${p.email?`<br>${escapeHtml(p.email)}`:""}</div></div>
      ${admin?`<button class="mini-btn" type="button" data-family-edit="${escapeHtml(p.name)}">Bewerken</button>`:""}
    </div>
  </article>`).join("");
}
function renderHouseholds(){
  const admin=isAdmin();
  const visibleHouseholds=admin ? data.households : accessibleHouseholds();

  householdList.innerHTML=visibleHouseholds.length ? visibleHouseholds.map(h=>`<article class="item-card">
    <div class="family-card-head">
      <div>
        <h3>🏡 ${h.name}</h3>
        <div class="chips">${h.members.map(m=>`<span class="chip">${m}</span>`).join("")}</div>
      </div>
      ${admin?`<button class="mini-btn" type="button" onclick="openHouseholdEditor('${h.id}')">Bewerken</button>`:""}
    </div>
  </article>`).join("") : `<div class="card muted">Je bent nog niet aan een huishouden gekoppeld.</div>`;

  addHouseholdBtn.classList.toggle("hidden",!admin);
  groceryHousehold.innerHTML=accessibleHouseholds().map(h=>`<option value="${h.id}">${h.name}</option>`).join("");

  if(!accessibleHouseholds().some(h=>h.id===currentHousehold)){
    currentHousehold=accessibleHouseholds()[0]?.id||"";
  }
  groceryHousehold.value=currentHousehold;
  fillWeekmenuHouseholds();
}

function resetRecipePhoto(){
  recipePhotoData.value="";
  recipeCameraInput.value="";
  recipeGalleryInput.value="";
  recipePhotoPreview.removeAttribute("src");
  recipePhotoPreviewWrap.classList.add("hidden");
}

function setRecipePhoto(dataUrl){
  recipePhotoData.value=dataUrl;
  recipePhotoPreview.src=dataUrl;
  recipePhotoPreviewWrap.classList.remove("hidden");
}

function processRecipePhoto(file){
  if(!file) return;
  if(!file.type.startsWith("image/")){
    alert("Kies een geldige afbeelding.");
    return;
  }
  if(file.size>10*1024*1024){
    alert("Kies een foto kleiner dan 10 MB.");
    return;
  }

  const reader=new FileReader();
  reader.onload=()=>{
    const img=new Image();
    img.onload=()=>{
      const max=1200;
      const scale=Math.min(1,max/Math.max(img.width,img.height));
      const canvas=document.createElement("canvas");
      canvas.width=Math.max(1,Math.round(img.width*scale));
      canvas.height=Math.max(1,Math.round(img.height*scale));
      const ctx=canvas.getContext("2d");
      ctx.drawImage(img,0,0,canvas.width,canvas.height);
      setRecipePhoto(canvas.toDataURL("image/jpeg",0.82));
    };
    img.onerror=()=>alert("Deze foto kon niet worden geopend.");
    img.src=reader.result;
  };
  reader.readAsDataURL(file);
}

recipeCameraInput.onchange=()=>processRecipePhoto(recipeCameraInput.files?.[0]);
recipeGalleryInput.onchange=()=>processRecipePhoto(recipeGalleryInput.files?.[0]);
removeRecipePhotoBtn.onclick=resetRecipePhoto;

function renderRecipes(){
  const q=recipeSearch.value?.toLowerCase()||"";
  const rows=data.recipes
    .filter(r=>(r.name+" "+r.ingredients.map(i=>normalizeIngredient(i).name).join(" ")).toLowerCase().includes(q))
    .sort((a,b)=>String(a.name||"").localeCompare(String(b.name||""),"nl",{sensitivity:"base"}));
  recipeList.innerHTML=rows.length?rows.map(r=>`<article class="item-card">
    ${r.photo?`<img class="recipe-photo" src="${r.photo}" alt="">`:""}
    <h3>${escapeHtml(r.name)}</h3><div class="meta">Voor ${r.servings} personen · door ${escapeHtml(r.author||"Onbekend")}${r.updatedAt?`<br>Laatst gewijzigd ${new Intl.DateTimeFormat("nl-NL",{day:"numeric",month:"short",year:"numeric",hour:"2-digit",minute:"2-digit"}).format(new Date(r.updatedAt))}${r.updatedBy?` door ${escapeHtml(r.updatedBy)}`:""}`:""}</div>
    <div class="recipe-actions"><button class="secondary-btn" onclick="openRecipe('${r.id}')">Bekijken</button><button class="secondary-btn" onclick="editRecipe('${r.id}')">Bewerken</button><button class="secondary-btn" onclick="addRecipeToGroceries('${r.id}')">Naar lijst</button></div>
  </article>`).join(""):`<div class="card muted">Nog geen recepten. Voeg je eerste recept toe.</div>`;
}
function productLabel(p){
  return [p.brand,p.name,p.amount,p.unit].filter(Boolean).join(" ");
}
function productStores(p){
  return [p.store,...String(p.otherStores||"").split(",").map(x=>x.trim())].filter(Boolean);
}
function groceryPhoto(item){
  return Object.hasOwn(item,"photo")?item.photo:((data.products||[]).find(product=>product.id===item.productId)?.photo||"");
}
function groceryPhotoFields(photo=""){
  return `<div data-grocery-photo><span class="field-label">Foto (optioneel)</span><div class="photo-action-row"><label class="secondary-btn photo-action">📷 Foto maken<input type="file" accept="image/*" capture="environment" data-grocery-image></label><label class="secondary-btn photo-action">🖼️ Kies uit galerij<input type="file" accept="image/*" data-grocery-image></label></div><input type="hidden" name="photo" value="${escapeHtml(photo)}"><div class="agenda-photo-preview ${photo?'':'hidden'}"><img src="${escapeHtml(photo)}" alt="Voorbeeld boodschappenfoto"><button type="button" class="text-btn" data-grocery-remove>Foto verwijderen</button></div><p class="login-message" data-grocery-photo-error></p></div>`;
}
function setGroceryPhoto(block,value){
  block.querySelector('[name="photo"]').value=value;
  const preview=block.querySelector('.agenda-photo-preview');preview.classList.toggle('hidden',!value);
  if(value)preview.querySelector('img').src=value;else preview.querySelector('img').removeAttribute('src');
}
simpleFields.addEventListener('change',event=>{
  const block=simpleFields.querySelector('[data-grocery-photo]');if(!block)return;
  if(event.target.name==='productId'&&!block.dataset.manual){setGroceryPhoto(block,(data.products||[]).find(p=>p.id===event.target.value)?.photo||'');return;}
  if(!event.target.matches('[data-grocery-image]'))return;
  const file=event.target.files?.[0];if(!file)return;
  const error=block.querySelector('[data-grocery-photo-error]');error.textContent='';
  if(!file.type.startsWith('image/')||file.size>12*1024*1024){error.textContent='Kies een afbeelding van maximaal 12 MB.';return;}
  const generation=String(Number(block.dataset.generation||0)+1);block.dataset.generation=generation;block.dataset.processing='true';
  const reader=new FileReader();reader.onload=()=>{
    const image=new Image();image.onload=()=>{
      if(!block.isConnected||block.dataset.generation!==generation)return;
      const scale=Math.min(1,1000/Math.max(image.width,image.height));const canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(image.width*scale));canvas.height=Math.max(1,Math.round(image.height*scale));canvas.getContext('2d').drawImage(image,0,0,canvas.width,canvas.height);
      block.dataset.processing='';block.dataset.manual='true';setGroceryPhoto(block,canvas.toDataURL('image/jpeg',0.78));
    };image.onerror=()=>{if(block.isConnected&&block.dataset.generation===generation){block.dataset.processing='';error.textContent='Deze foto kon niet worden geopend.';}};image.src=reader.result;
  };reader.onerror=()=>{if(block.dataset.generation===generation){block.dataset.processing='';error.textContent='Foto lezen mislukt. Kies de foto opnieuw.';}};reader.readAsDataURL(file);
});
simpleFields.addEventListener('click',event=>{
  if(!event.target.closest('[data-grocery-remove]'))return;
  const block=event.target.closest('[data-grocery-photo]');block.dataset.processing='';block.dataset.manual='true';block.dataset.generation=String(Number(block.dataset.generation||0)+1);setGroceryPhoto(block,'');
});
document.addEventListener('click',event=>{
  const button=event.target.closest('[data-grocery-view]');if(!button)return;
  const item=data.groceries.find(g=>g.id===button.dataset.groceryView);if(!item)return;
  groceryPhotoFull.src=groceryPhoto(item);groceryPhotoFull.alt=item.text;groceryPhotoDialog.showModal();
});

function renderGroceries(){
  const rows=data.groceries.filter(g=>g.householdId===currentHousehold);
  const checked=rows.filter(g=>g.done).length;
  clearCheckedGroceriesBtn.disabled=!checked;
  clearCheckedGroceriesBtn.textContent=`Aangevinkte producten verwijderen (${checked})`;
  const grouped={};
  rows.forEach(g=>{
    const store=(g.store||"Geen winkel opgegeven").trim();
    (grouped[store] ||= []).push(g);
  });
  const stores=Object.keys(grouped).sort((a,b)=>a.localeCompare(b,"nl"));
  groceryList.innerHTML=rows.length?stores.map(store=>`<section class="grocery-store-group">
    <h3 class="grocery-store-title">🏪 ${escapeHtml(store)} <small>${grouped[store].filter(g=>!g.done).length} open</small></h3>
    ${grouped[store].sort((a,b)=>Number(a.done)-Number(b.done)).map(g=>`<div class="check-row ${g.done?"done":""}">
      <input type="checkbox" ${g.done?"checked":""} aria-label="${escapeHtml(g.text)} gekocht" onchange="toggleGrocery('${g.id}')">
      <span><strong>${escapeHtml(g.text)}</strong>${g.addedBy||g.source||g.note?`<small class="grocery-meta">${[g.source,g.note,g.addedBy?`door ${g.addedBy}`:""].filter(Boolean).map(escapeHtml).join(" · ")}</small>`:""}</span>
      ${groceryPhoto(g)?`<button type="button" class="grocery-photo-button" data-grocery-view="${escapeHtml(g.id)}" aria-label="Foto van ${escapeHtml(g.text)} vergroten"><img src="${escapeHtml(groceryPhoto(g))}" alt="${escapeHtml(g.text)}" loading="lazy"></button>`:''}
      <div class="row-actions"><button onclick="editGrocery('${g.id}')" aria-label="Bewerken">✏️</button><button onclick="deleteGrocery('${g.id}')" aria-label="Verwijderen">🗑️</button></div>
    </div>`).join("")}
  </section>`).join(""):`<div class="muted" style="padding:18px 2px">Nog niets op deze boodschappenlijst.</div>`;
}
function renderProducts(){
  if(!window.productList) return;
  data.products=Array.isArray(data.products)?data.products:[];
data.outings=Array.isArray(data.outings)?data.outings:[];
  const q=(productSearch.value||"").toLowerCase();
  const store=productStoreFilter.value||"";
  const category=productCategoryFilter.value||"";
  const stores=[...new Set([...data.stores,...data.products.flatMap(productStores)])].filter(Boolean).sort((a,b)=>a.localeCompare(b,"nl"));
  const categories=[...new Set(data.products.map(p=>p.category).filter(Boolean))].sort((a,b)=>a.localeCompare(b,"nl"));
  const oldStore=productStoreFilter.value, oldCat=productCategoryFilter.value;
  productStoreFilter.innerHTML='<option value="">Alle winkels</option>'+stores.map(x=>`<option>${escapeHtml(x)}</option>`).join("");
  productCategoryFilter.innerHTML='<option value="">Alle categorieën</option>'+categories.map(x=>`<option>${escapeHtml(x)}</option>`).join("");
  productStoreFilter.value=stores.includes(oldStore)?oldStore:"";
  productCategoryFilter.value=categories.includes(oldCat)?oldCat:"";
  refreshStoreOptions();
  const rows=data.products.filter(p=>{
    const hay=[p.name,p.brand,p.category,p.store,p.otherStores,p.note].join(" ").toLowerCase();
    return (!q||hay.includes(q)) && (!store||productStores(p).includes(store)) && (!category||p.category===category);
  }).sort((a,b)=>(Number(b.favorite)-Number(a.favorite)) || (Number(b.timesUsed||0)-Number(a.timesUsed||0)) || String(a.name).localeCompare(String(b.name),"nl"));
  const fav=data.products.filter(p=>p.favorite).slice().sort((a,b)=>Number(b.timesUsed||0)-Number(a.timesUsed||0)).slice(0,6);
  const frequent=data.products.filter(p=>Number(p.timesUsed||0)>0).slice().sort((a,b)=>Number(b.timesUsed||0)-Number(a.timesUsed||0)).slice(0,6);
  const recent=data.products.filter(p=>p.lastUsedAt).slice().sort((a,b)=>String(b.lastUsedAt).localeCompare(String(a.lastUsedAt))).slice(0,6);
  const quick=(title,items)=>items.length?`<section class="quick-products"><h3>${title}</h3><div class="quick-product-row">${items.map(p=>`<button onclick="addProductToGroceries('${p.id}')">${escapeHtml(p.name)}</button>`).join("")}</div></section>`:"";
  productQuickSections.innerHTML=!q&&!store&&!category?quick("⭐ Favorieten",fav)+quick("🕘 Recent gebruikt",recent)+quick("📈 Vaak gekocht",frequent):"";
  productList.innerHTML=rows.length?rows.map(p=>`<article class="item-card product-card">
    ${p.photo?`<img class="product-card-photo" src="${p.photo}" alt="">`:""}
    <div class="product-card-head"><div><h3>${p.favorite?"⭐ ":""}${escapeHtml(p.name)}</h3><div class="meta">${[p.brand,p.amount&&p.unit?`${p.amount} ${p.unit}`:p.amount||p.unit,p.category].filter(Boolean).map(escapeHtml).join(" · ")}</div></div><button class="mini-btn" onclick="editProduct('${p.id}')">Bewerk</button></div>
    ${p.store?`<p class="product-store">🏪 Meestal bij <strong>${escapeHtml(p.store)}</strong>${p.otherStores?`<br><small>Ook: ${escapeHtml(p.otherStores)}</small>`:""}</p>`:""}
    <p class="product-stock ${Number(p.stock||0)<=Number(p.minStock||0)?"stock-low":""}">📦 Voorraad: <strong>${Number(p.stock||0)}</strong>${Number(p.minStock||0)>0?` · minimum ${Number(p.minStock)}`:""}${Number(p.stock||0)<=Number(p.minStock||0)?" · bijna op":""}</p>
    ${p.price?`<p>€ ${Number(p.price).toLocaleString("nl-NL",{minimumFractionDigits:2,maximumFractionDigits:2})}</p>`:""}
    ${p.note?`<p class="muted">${escapeHtml(p.note)}</p>`:""}
    <button class="primary-btn wide" onclick="addProductToGroceries('${p.id}')">+ Naar boodschappenlijst</button>
  </article>`).join(""):`<div class="card muted">Nog geen producten gevonden. Voeg een product toe.</div>`;
}

function resetWishPhoto(){
  wishPhotoData.value="";
  wishCameraInput.value="";
  wishGalleryInput.value="";
  wishPhotoPreview.removeAttribute("src");
  wishPhotoPreviewWrap.classList.add("hidden");
}

function setWishPhoto(dataUrl){
  wishPhotoData.value=dataUrl;
  wishPhotoPreview.src=dataUrl;
  wishPhotoPreviewWrap.classList.remove("hidden");
}

function processWishPhoto(file){
  if(!file) return;
  if(!file.type.startsWith("image/")){
    alert("Kies een geldige foto of screenshot.");
    return;
  }
  if(file.size>10*1024*1024){
    alert("Kies een afbeelding kleiner dan 10 MB.");
    return;
  }

  const reader=new FileReader();
  reader.onload=()=>{
    const img=new Image();
    img.onload=()=>{
      const max=1200;
      const scale=Math.min(1,max/Math.max(img.width,img.height));
      const canvas=document.createElement("canvas");
      canvas.width=Math.max(1,Math.round(img.width*scale));
      canvas.height=Math.max(1,Math.round(img.height*scale));
      const ctx=canvas.getContext("2d");
      ctx.drawImage(img,0,0,canvas.width,canvas.height);
      setWishPhoto(canvas.toDataURL("image/jpeg",0.82));
    };
    img.onerror=()=>alert("Deze afbeelding kon niet worden geopend.");
    img.src=reader.result;
  };
  reader.readAsDataURL(file);
}

wishCameraInput.onchange=()=>processWishPhoto(wishCameraInput.files?.[0]);
wishGalleryInput.onchange=()=>processWishPhoto(wishGalleryInput.files?.[0]);
removeWishPhotoBtn.onclick=resetWishPhoto;

function purchasePersonName(){
  if(isAdmin()) return "Rinze";
  const email=normalizeEmail(currentUser?.email);
  return adminSettings.accounts?.find(a=>a.active!==false && normalizeEmail(a.email)===email)?.name || currentPersonName();
}
function stopWishPurchases(){
  if(wishPurchases) wishPurchases.stop();
  wishPurchases=null;wishPurchasesUid="";pendingWishPurchases.clear();
}
function syncWishPurchases(){
  if(!db || !currentUser || !window.WishPurchases)return;
  const identity=currentUser.uid+"|"+purchasePersonName();
  if(wishPurchasesUid!==identity){
    stopWishPurchases();
    wishPurchasesUid=identity;
    wishPurchases=WishPurchases.create(db,{uid:currentUser.uid,person:purchasePersonName()},()=>{renderWishes();renderGiftEvents();renderPrivateGiftIdeasPage();});
  }
  wishPurchases.watch([...new Set(data.wishes.map(w=>w.person))]);
}
function wishVisibleToCurrentUser(wish){
  if(!currentUser || !window.WishPurchases)return false;
  return WishPurchases.visible(wish.person,purchasePersonName(),wishPurchases?.state(wish.person,wish.id));
}
function wishPurchaseControls(wish,{showStatus=true}={}){
  if(!currentUser || wish.person===purchasePersonName())return "";
  const state=wishPurchases?.state(wish.person,wish.id);
  if(!wishVisibleToCurrentUser(wish))return "";
  if(!state?.ready)return `<p class="muted wish-purchase-message">${state?.error?'Aankoopstatus niet beschikbaar. Probeer opnieuw na vernieuwen.':'Aankoopstatus laden…'}</p>`;
  const busy=pendingWishPurchases.has(WishPurchases.key(wish.person,wish.id));
  const button=(label,status,kind="secondary-btn")=>`<button type="button" class="${kind}" data-wish-purchase="${status}" data-wish-id="${escapeHtml(wish.id)}" data-wish-person="${escapeHtml(wish.person)}" ${busy?'disabled':''}>${label}</button>`;
  let actions="";
  if(!state.status)actions=button('Reserveren','reserved')+button('Gekocht','bought');
  else if(state.mine)actions=(state.status==='reserved'?button('Ik heb het gekocht','bought'):button('Terug naar gereserveerd','reserved'))+button('Vrijgeven','release','text-btn');
  const label=state.status==='bought'?'✅ Gekocht':state.status==='reserved'?'🛒 Gereserveerd':'';
  return `<div class="wish-purchase">${showStatus?`<p class="gift-claim-status" role="status">${label}${state.mine?' · door jou':''}</p>`:''}${actions?`<div class="gift-actions">${actions}</div>`:''}</div>`;
}
async function changeWishPurchase(wishId,status,person=""){
  const wish=data.wishes.find(w=>w.id===wishId&&(!person||w.person===person)) ||
    wishPurchases?.claims?.().find(claim=>claim.wishId===wishId&&claim.person===person);
  if(!wish || wish.person===purchasePersonName() || !wishPurchases)return;
  wishId=wish.id||wish.wishId;
  const key=WishPurchases.key(wish.person,wishId);
  if(pendingWishPurchases.has(key))return;
  if(status==='release'&&!confirm('Deze wens vrijgeven? Andere familieleden kunnen hem daarna reserveren of kopen.'))return;
  const controller=wishPurchases;
  pendingWishPurchases.add(key);renderWishes();renderGiftEvents();renderPrivateGiftIdeasPage();
  try{
    await controller.change(wish.person,wishId,status==='release'?null:status);
    if(wishPurchases===controller)showSaveWarning(status==='release'?'Wens vrijgegeven en uit jouw privé-cadeautjes verwijderd.':'Bijgewerkt bij jouw privé-cadeautjes voor anderen.');
  }catch(error){
    showSaveWarning(error.code==='permission-denied'?'De aankoopstatus is niet beschikbaar of deze wens is al bezet. Vernieuw de pagina en probeer opnieuw.':error.message||'De aankoopstatus kon niet worden opgeslagen.');
  }finally{
    pendingWishPurchases.delete(key);renderWishes();renderGiftEvents();renderPrivateGiftIdeasPage();
  }
}
document.addEventListener('click',event=>{
  const button=event.target.closest('[data-wish-purchase]');
  if(button&&!button.disabled)void changeWishPurchase(button.dataset.wishId,button.dataset.wishPurchase,button.dataset.wishPerson||"");
});

function renderWishes(){
  const selected=wishPersonFilter.value||"";
  const candidates=data.wishes.filter(w=>!selected||w.person===selected);
  const rows=candidates.filter(wishVisibleToCurrentUser);
  const pending=candidates.filter(w=>w.person!==purchasePersonName()&&!wishPurchases?.state(w.person,w.id)?.ready);
  const unavailable=pending.some(w=>wishPurchases?.state(w.person,w.id)?.error);
  const emptyMessage=pending.length?(unavailable?'Wensen konden niet worden geladen. Vernieuw de pagina om het opnieuw te proberen.':'Wensen laden…'):'Geen wensen om te tonen.';
  wishPageTitle.textContent=selected?`Wensen van ${selected}`:"Alle wensen";
  wishPrivacyNote.textContent=(purchasePersonName()==="Tessa"?"Je kunt ook wensen voor Rivaldo toevoegen en bewerken. ":"")+"Je eigen wensen blijven voor jou zichtbaar, zonder aankoopinformatie. Een gereserveerde of gekochte wens is verder alleen zichtbaar voor degene die hem reserveert of koopt. Na vrijgeven verschijnt hij weer voor anderen.";
  wishPersonFilter.classList.remove("hidden");
  wishList.innerHTML=rows.length?rows.map(w=>{const own=w.person===currentPersonName();return `<article class="item-card"><div class="wish-card-head"><div><h3>${escapeHtml(w.person)} · ${escapeHtml(w.title)}</h3><div class="meta">${w.price?`€ ${Number(w.price).toLocaleString("nl-NL",{minimumFractionDigits:2})}`:""}</div></div>${canManageWish(w)?`<div class="wish-owner-actions"><button class="mini-btn" type="button" onclick="openWishDialog('${w.id}')">Bewerken</button>${own?`<button class="mini-btn danger-mini" type="button" onclick="deleteWish('${w.id}')">Verwijderen</button>`:""}</div>`:""}</div>${w.photo?`<img class="wish-photo" src="${w.photo}" alt="${escapeHtml(w.title)}">`:""}${w.note?`<p>${escapeHtml(w.note)}</p>`:""}${w.link?`<a href="${w.link}" target="_blank" rel="noopener">Bekijk winkel</a>`:""}${wishPurchaseControls(w)}</article>`}).join(""):`<div class="card muted">${emptyMessage}</div>`;
}

function privateGiftIdeasCollection(){
  return db && currentUser ? db.collection("privateGiftIdeas").doc(currentUser.uid).collection("ideas") : null;
}
function subscribePrivateGiftIdeas(){
  if(privateGiftIdeasUnsubscribe){ privateGiftIdeasUnsubscribe(); privateGiftIdeasUnsubscribe=null; }
  privateGiftIdeas=[];
  const collection=privateGiftIdeasCollection();
  renderPrivateGiftIdeasPage();
  if(!collection) return;
  const uid=currentUser.uid;
  let active=true;
  const unsubscribe=collection.orderBy("createdAt","desc").onSnapshot(snap=>{
    if(!active||currentUser?.uid!==uid)return;
    privateGiftIdeas=snap.docs.map(doc=>({id:doc.id,...doc.data()}));
    renderGiftEvents();
    renderPrivateGiftIdeasPage();
  },err=>{if(active&&currentUser?.uid===uid)console.error("Cadeautjes voor anderen laden mislukt",err);});
  privateGiftIdeasUnsubscribe=()=>{active=false;unsubscribe();};
}

function privateIdeaRecipients(idea){
  if(Array.isArray(idea?.recipients)) return idea.recipients;
  return idea?.person ? [idea.person] : [];
}
function privateIdeaStatusLabel(status){
  return ({idea:"💡 Idee",reserved:"🛒 Gereserveerd",bought:"✅ Gekocht",wrapped:"🎁 Ingepakt"})[status] || "💡 Idee";
}
function renderPrivateGiftIdeasPage(){
  if(!window.privateGiftIdeaList) return;
  if(!currentUser){privateGiftIdeaList.innerHTML='<div class="card muted">Log in om je privé-cadeautjes te bekijken.</div>';return;}
  const q=(privateGiftIdeaSearch?.value||"").trim().toLowerCase();
  const automatic=wishPurchases?.giftIdeas?.(data.wishes)||[];
  const filtered=[...(privateGiftIdeas||[]),...automatic].filter(i=>[i.title,i.note,i.link,...privateIdeaRecipients(i)].join(" ").toLowerCase().includes(q));
  const people=[...new Set([...data.family.map(p=>p.name),...filtered.flatMap(privateIdeaRecipients)])];
  const groups=people.map(person=>({person,ideas:filtered.filter(i=>privateIdeaRecipients(i).includes(person))})).filter(g=>g.ideas.length);
  privateGiftIdeaList.innerHTML=groups.length?groups.map(g=>`<section class="card private-person-group">
    <button class="private-person-summary" type="button" onclick="this.nextElementSibling.classList.toggle('hidden')"><strong>🎁 Cadeaus ${escapeHtml(g.person)}</strong><span>${g.ideas.length} cadeau${g.ideas.length===1?'':'s'} ▾</span></button>
    <div class="private-person-ideas">${g.ideas.sort((a,b)=>Number(b.favorite)-Number(a.favorite)).map(i=>`<article class="private-idea-card" ${i.fromWish?'data-reserved-wish="true"':''}>
      <div class="private-idea-head"><div><h3>${i.favorite?'⭐ ':''}${escapeHtml(i.title)}</h3><div class="private-idea-people">${privateIdeaRecipients(i).map(x=>`<span class="chip">${escapeHtml(x)}</span>`).join('')}</div></div><span class="private-idea-status">${privateIdeaStatusLabel(i.status)}</span></div>
      ${i.fromWish?'<div class="meta">Van de wensenlijst · automatisch gekoppeld</div>':''}
      ${i.missingWish?'<p class="muted">De oorspronkelijke wens is verwijderd. Je kunt de reservering nog vrijgeven.</p>':''}
      ${i.price?`<div class="meta">€ ${Number(i.price).toLocaleString('nl-NL',{minimumFractionDigits:2,maximumFractionDigits:2})}</div>`:''}
      ${i.photo?`<img class="private-idea-photo" src="${escapeHtml(i.photo)}" alt="${escapeHtml(i.title)}">`:''}
      ${i.note?`<p>${escapeHtml(i.note)}</p>`:''}${i.link?`<a href="${escapeHtml(i.link)}" target="_blank" rel="noopener">Bekijk winkel</a>`:''}
      ${i.fromWish?wishPurchaseControls(i,{showStatus:false}):`<div class="private-idea-actions"><button class="secondary-btn" type="button" onclick="openGiftIdeaDialog('', '${i.id}')">Bewerken</button><button class="secondary-btn" type="button" onclick="deletePrivateGiftIdea('${i.id}')">Verwijderen</button></div>`}
    </article>`).join('')}</div>
  </section>`).join(''):`<div class="card muted private-idea-empty">${q?'Geen cadeautjes gevonden.':'Je hebt nog geen cadeautjes voor anderen.'}</div>`;
}
function privateTodosCollection(){
  return db && currentUser ? db.collection("privateTodos").doc(currentUser.uid).collection("items") : null;
}
function subscribePrivateTodos(){
  if(privateTodosUnsubscribe){ privateTodosUnsubscribe(); privateTodosUnsubscribe=null; }
  // To-do's en de privé ideeën hebben elk hun eigen listener.
  // Stop hier alleen de to-do-listener; anders kan het laden van to-do's
  // onbedoeld de camping- en boekenlijst uitschakelen.
  privateTodos=[];
  const collection=privateTodosCollection();
  if(!collection){ renderPrivateTodos(); return; }

  const applySnapshot=(snap)=>{
    privateTodos=snap.docs.map(doc=>({id:doc.id,...doc.data()}));
    renderPrivateTodos();
    renderHome();
  };

  privateTodosUnsubscribe=collection.orderBy("createdAt","desc").onSnapshot(
    applySnapshot,
    err=>{
      console.warn("Geordende to-do-query mislukt; opnieuw zonder sortering.",err);
      try{
        privateTodosUnsubscribe=collection.onSnapshot(
          applySnapshot,
          err2=>{
            console.error("Privé to-do's laden mislukt",err2);
            showSaveWarning("Je to-do's konden niet worden geladen.");
          }
        );
      }catch(err2){
        console.error("To-do fallback kon niet starten",err2);
        showSaveWarning("Je to-do's konden niet worden geladen.");
      }
    }
  );
}
function normalizeTodoPriority(priority){
  const value=String(priority||"normal").trim().toLowerCase();
  const aliases={
    urgent:"urgent",dringend:"urgent","🚨 dringend":"urgent",
    high:"high",hoog:"high","🔴 hoog":"high",
    normal:"normal",normaal:"normal","🟡 normaal":"normal",
    low:"low",laag:"low","🟢 laag":"low"
  };
  return aliases[value] || "normal";
}
function todoPriorityLabel(priority){ return ({urgent:"🚨 Dringend",high:"🔴 Hoog",normal:"🟡 Normaal",low:"🟢 Laag"})[normalizeTodoPriority(priority)]; }
function todoPriorityRank(priority){ return ({urgent:0,high:1,normal:2,low:3})[normalizeTodoPriority(priority)]; }
function todoDateReached(todo,today=isoDate(new Date())){
  return !todo.completed && typeof todo.date==="string" && /^\d{4}-\d{2}-\d{2}$/.test(todo.date) && todo.date<=today;
}
function compareTodosByPriorityThenDate(a,b,today=isoDate(new Date())){
  if(Boolean(a.completed)!==Boolean(b.completed)) return Number(Boolean(a.completed))-Number(Boolean(b.completed));
  const dueOrder=Number(todoDateReached(b,today))-Number(todoDateReached(a,today));
  if(dueOrder!==0)return dueOrder;
  // Keep due tasks chronological; their stored priority and label do not change.
  if(todoDateReached(a,today)&&todoDateReached(b,today)){
    const dateOrder=(a.date+" "+(a.time||"")).localeCompare(b.date+" "+(b.time||""));
    if(dateOrder!==0)return dateOrder;
  }
  const priorityOrder=todoPriorityRank(a.priority)-todoPriorityRank(b.priority);
  if(priorityOrder!==0) return priorityOrder;
  const ad=(a.date||"9999-12-31")+" "+(a.time||"");
  const bd=(b.date||"9999-12-31")+" "+(b.time||"");
  return ad.localeCompare(bd);
}
function renderPrivateTodos(){
  if(!window.todoList) return;
  const showCompleted=window.todoShowCompleted?.checked ?? true;
  const today=isoDate(new Date());
  lastTodoRenderDay=today;
  const rows=(privateTodos||[]).filter(t=>showCompleted || !t.completed).sort((a,b)=>compareTodosByPriorityThenDate(a,b,today));
  todoList.innerHTML=rows.length?rows.map(t=>`<article class="item-card todo-card ${t.completed?"todo-done":""}">
    <label class="todo-check"><input type="checkbox" ${t.completed?"checked":""} onchange="togglePrivateTodo('${t.id}',this.checked)"><span><strong>${escapeHtml(t.title)}</strong><small>${todoPriorityLabel(t.priority)}${t.date?` · ${fmtDate(t.date)}`:""}${t.time?` · ${escapeHtml(t.time)}`:""}</small></span></label>
    ${t.note?`<p>${escapeHtml(t.note).replaceAll("\n","<br>")}</p>`:""}
    ${t.photo?`<img class="todo-photo" src="${escapeHtml(t.photo)}" alt="Foto bij ${escapeHtml(t.title||"taak")}">`:""}
    <div class="todo-actions"><button class="secondary-btn" type="button" onclick="openTodoDialog('${t.id}')">Bewerken</button><button class="secondary-btn" type="button" onclick="deletePrivateTodo('${t.id}')">Verwijderen</button></div>
  </article>`).join(""):`<div class="card muted">Je hebt nog geen persoonlijke taken.</div>`;
}
let todoPhotoObjectUrl="";
function resetTodoPhoto(){
  todoPhotoData.value=""; todoCameraInput.value=""; todoGalleryInput.value="";
  todoPhotoPreview.removeAttribute("src"); todoPhotoPreviewWrap.classList.add("hidden");
  if(todoPhotoObjectUrl){URL.revokeObjectURL(todoPhotoObjectUrl);todoPhotoObjectUrl="";}
}
function setTodoPhoto(dataUrl){
  todoPhotoData.value=dataUrl||"";
  if(dataUrl){todoPhotoPreview.src=dataUrl;todoPhotoPreviewWrap.classList.remove("hidden");}
  else resetTodoPhoto();
}
function processTodoPhoto(file){
  if(!file)return;
  if(!file.type.startsWith("image/")){alert("Kies een geldige foto of afbeelding.");return;}
  if(file.size>12*1024*1024){alert("Kies een afbeelding kleiner dan 12 MB.");return;}
  const reader=new FileReader();
  reader.onload=()=>{
    const img=new Image();
    img.onload=()=>{
      const max=900,scale=Math.min(1,max/Math.max(img.width,img.height));
      const canvas=document.createElement("canvas");
      canvas.width=Math.max(1,Math.round(img.width*scale));
      canvas.height=Math.max(1,Math.round(img.height*scale));
      canvas.getContext("2d").drawImage(img,0,0,canvas.width,canvas.height);
      setTodoPhoto(canvas.toDataURL("image/jpeg",0.68));
    };
    img.onerror=()=>alert("Deze afbeelding kon niet worden geopend.");
    img.src=reader.result;
  };
  reader.readAsDataURL(file);
}
if(window.todoCameraInput) todoCameraInput.onchange=()=>processTodoPhoto(todoCameraInput.files?.[0]);
if(window.todoGalleryInput) todoGalleryInput.onchange=()=>processTodoPhoto(todoGalleryInput.files?.[0]);
if(window.removeTodoPhotoBtn) removeTodoPhotoBtn.onclick=resetTodoPhoto;

window.openTodoDialog=(id="")=>{
  todoForm.reset(); resetTodoPhoto(); todoEditId.value=id; todoDialogTitle.textContent=id?"Taak wijzigen":"Taak toevoegen";
  const item=(privateTodos||[]).find(t=>t.id===id);
  if(item){
    todoTitle.value=item.title||""; todoNote.value=item.note||""; todoDate.value=item.date||""; todoTime.value=item.time||""; todoPriority.value=item.priority||"normal";
    setTodoPhoto(item.photo||"");
  } else todoPriority.value="normal";
  todoDialog.showModal();
};
window.togglePrivateTodo=async(id,completed)=>{
  const item=(privateTodos||[]).find(t=>t.id===id); if(!item)return;
  try{ await privateTodosCollection().doc(id).set({...item,completed,updatedAt:firebase.firestore.FieldValue.serverTimestamp()},{merge:true}); }
  catch(error){ console.error(error); showSaveWarning(`Taak aanpassen mislukt${error?.message?`: ${error.message}`:""}.`); }
};
window.deletePrivateTodo=async id=>{
  if(!confirm("Deze taak verwijderen?"))return;
  try{ await privateTodosCollection().doc(id).delete(); showSaveWarning("✓ Taak verwijderd"); }
  catch(error){ console.error(error); showSaveWarning(`Taak verwijderen mislukt${error?.message?`: ${error.message}`:""}.`); }
};

function giftEventCanManage(event){
  return isAdmin() || event.createdByUid===currentUser?.uid;
}
function giftEventVisible(event){
  const person=currentPersonName();
  return giftEventCanManage(event) || (event.recipients||[]).includes(person) || (event.buyers||[]).includes(person);
}
function renderGiftEvents(){
  if(!window.giftEventList) return;
  const person=currentPersonName();
  const events=(data.giftEvents||[]).filter(giftEventVisible).slice().sort((a,b)=>String(a.date||"").localeCompare(String(b.date||"")));
  giftEventList.innerHTML=events.length?events.map(event=>{
    const canBuy=(event.buyers||[]).includes(person);
    const recipients=event.recipients||[];
    const personalWishes=(data.wishes||[]).filter(w=>recipients.includes(w.person)&&wishVisibleToCurrentUser(w));
    const myPrivateIdeas=(privateGiftIdeas||[]).filter(i=>privateIdeaRecipients(i).some(x=>recipients.includes(x)) && (!i.eventId || i.eventId===event.id));
    const publicCard=w=>{
      return `<article class="gift-wish-card"><div><strong>${escapeHtml(w.person)} · ${escapeHtml(w.title)}</strong><div class="meta">${w.price?`€ ${Number(w.price).toLocaleString('nl-NL',{minimumFractionDigits:2})}`:''}</div></div>${w.note?`<p>${escapeHtml(w.note)}</p>`:''}${w.link?`<a href="${escapeHtml(w.link)}" target="_blank" rel="noopener">Bekijk winkel</a>`:''}${wishPurchaseControls(w)}</article>`;
    };
    const privateCard=i=>`<article class="gift-wish-card private-gift-idea"><div><strong>${i.favorite?'⭐ ':''}${escapeHtml(privateIdeaRecipients(i).join(', '))} · ${escapeHtml(i.title)}</strong><div class="meta">Alleen voor jou zichtbaar${i.price?` · € ${Number(i.price).toLocaleString('nl-NL',{minimumFractionDigits:2})}`:''}</div></div><div class="gift-secret-note">🔒 ${privateIdeaStatusLabel(i.status)}</div>${i.photo?`<img class="private-idea-photo" src="${i.photo}" alt="${escapeHtml(i.title)}">`:''}${i.note?`<p>${escapeHtml(i.note)}</p>`:''}${i.link?`<a href="${escapeHtml(i.link)}" target="_blank" rel="noopener">Bekijk winkel</a>`:''}<div class="gift-private-toolbar"><button class="secondary-btn" type="button" onclick="openGiftIdeaDialog('${event.id}','${i.id}')">Bewerken</button><button class="text-btn" type="button" onclick="deletePrivateGiftIdea('${i.id}')">Verwijderen</button></div></article>`;
    const publicCards=personalWishes.length?personalWishes.map(publicCard).join(''):(event.occasion==='Verjaardag'?`<p class="muted">Nog geen openbare wensen gevonden voor de verjaardag van ${escapeHtml(recipients[0]||'de jarige')}.</p>`:`<p class="muted">Er zijn nog geen openbare wensen toegevoegd voor de gekozen personen.</p>`);
    const privateCards=myPrivateIdeas.length?myPrivateIdeas.map(privateCard).join(''):`<p class="muted">Je hebt nog geen cadeautjes voor anderen voor dit evenement.</p>`;
    const peopleLabel=event.occasion==='Verjaardag'?`<span class="chip">🎂 Jarige: ${escapeHtml(recipients[0]||'')}</span>`:`<span class="chip">🎁 Voor: ${recipients.map(escapeHtml).join(', ')}</span>`;
    return `<section class="item-card gift-event-card"><div class="gift-event-head"><div><h3>${escapeHtml(event.name)}</h3><div class="meta">${fmtDate(event.date)} · ${escapeHtml(event.occasion||'Overig')}${event.budget?` · budget € ${Number(event.budget).toLocaleString('nl-NL',{minimumFractionDigits:2})}`:''}</div></div>${giftEventCanManage(event)?`<button class="mini-btn" onclick="openGiftEventDialog('${event.id}')">Bewerken</button>`:''}</div><div class="chips">${peopleLabel}</div><section class="gift-section"><h4>🎁 Openbare wensen</h4><div class="gift-wishes">${publicCards}</div></section>${canBuy?`<section class="gift-section private-gift-section"><h4>🎁 Mijn cadeautjes voor anderen</h4><p class="muted private-gift-help">Alleen jij kunt deze ideeën zien.</p><div class="gift-wishes">${privateCards}</div><button class="secondary-btn wide" type="button" onclick="openGiftIdeaDialog('${event.id}')">+ Cadeautje toevoegen</button></section>`:''}</section>`;
  }).join(''):`<div class="card muted">Nog geen cadeau-evenementen. Iedere gebruiker kan er één aanmaken.</div>`;
}
function fillGiftMemberChecks(container,selected=[]){
  container.innerHTML=data.family.map(p=>`<label class="member-check"><input type="checkbox" value="${escapeHtml(p.name)}" ${selected.includes(p.name)?"checked":""}><span>${escapeHtml(p.name)}</span></label>`).join("");
}
function updateGiftRecipientMode(){
  const birthday=giftEventOccasion.value==="Verjaardag";
  giftBirthdayRecipientLabel.classList.toggle("hidden",!birthday);
  giftMultipleRecipients.classList.toggle("hidden",birthday);
  if(birthday){
    giftBirthdayRecipient.innerHTML=data.family.map(p=>`<option value="${p.name}">${p.name}</option>`).join("");
  }
}
window.openGiftEventDialog=id=>{
  const event=(data.giftEvents||[]).find(x=>x.id===id);
  if(event && !giftEventCanManage(event)) return;
  giftEventForm.reset(); giftEventEditId.value=event?.id||""; giftEventDialogTitle.textContent=event?"Cadeau-evenement bewerken":"Cadeau-evenement maken";
  giftEventName.value=event?.name||""; giftEventOccasion.value=event?.occasion||"Verjaardag"; giftEventDate.value=event?.date||new Date().toISOString().slice(0,10); giftEventBudget.value=event?.budget||""; updateGiftRecipientMode(); giftBirthdayRecipient.value=event?.recipients?.[0]||data.family[0]?.name||"";
  fillGiftMemberChecks(giftRecipientChecks,event?.recipients||[]); fillGiftMemberChecks(giftBuyerChecks,event?.buyers||data.family.map(p=>p.name));
  giftEventMessage.textContent=""; deleteGiftEventBtn.classList.toggle("hidden",!event); giftEventDialog.showModal();
};



function outingStatusLabel(status){
  return status==="done"?"✅ Geweest":status==="want"?"❤️ Willen we heen":"💡 Idee";
}
function renderOutings(){
  if(!window.outingList) return;
  const q=(outingSearch?.value||"").trim().toLowerCase();
  const category=outingCategoryFilter?.value||"";
  const status=outingStatusFilter?.value||"";
  const rows=(data.outings||[]).filter(o=>
    (!category||o.category===category)&&(!status||o.status===status)&&
    (!q||[o.title,o.place,o.note,o.category].join(" ").toLowerCase().includes(q))
  ).sort((a,b)=>{
    const rank={want:0,idea:1,done:2};
    return (rank[a.status]??1)-(rank[b.status]??1) || String(a.title||"").localeCompare(String(b.title||""),"nl");
  });
  outingList.innerHTML=rows.length?rows.map(o=>`<article class="item-card outing-card"><div class="outing-card-head"><div><h3>${escapeHtml(o.title)}</h3><div class="meta">${escapeHtml(o.category||"Overig")}${o.place?` · 📍 ${escapeHtml(o.place)}`:""}</div></div><span class="outing-status">${outingStatusLabel(o.status)}</span></div>${o.note?`<p>${escapeHtml(o.note).replaceAll("\n","<br>")}</p>`:""}${o.link?`<a href="${escapeHtml(o.link)}" target="_blank" rel="noopener">Website bekijken</a>`:""}<div class="outing-actions"><button class="secondary-btn" type="button" onclick="openOutingDialog('${o.id}')">Bewerken</button><button class="secondary-btn" type="button" onclick="deleteOuting('${o.id}')">Verwijderen</button></div></article>`).join(""):`<div class="card muted">Nog geen dagjes-uit-ideeën.</div>`;
}
window.openOutingDialog=(id="")=>{
  const o=(data.outings||[]).find(x=>x.id===id);
  outingForm.reset(); outingEditId.value=o?.id||""; outingDialogTitle.textContent=o?"Dagje uit bewerken":"Dagje uit toevoegen";
  outingTitle.value=o?.title||""; outingCategory.value=o?.category||"Pretpark"; outingPlace.value=o?.place||""; outingStatus.value=o?.status||"idea"; outingLink.value=o?.link||""; outingNote.value=o?.note||"";
  deleteOutingBtn.classList.toggle("hidden",!o); outingDialog.showModal();
};
window.deleteOuting=id=>{
  const o=(data.outings||[]).find(x=>x.id===id); if(!o)return;
  if(!confirm(`Dagje uit “${o.title}” verwijderen?`)) return;
  data.outings=data.outings.filter(x=>x.id!==id); saveData();
};

function readStorageUsageCache(){
  try{return JSON.parse(localStorage.getItem(STORAGE_USAGE_CACHE_KEY)||"null");}catch(_){return null;}
}
function writeStorageUsageCache(bytes,count){
  const value={bytes,count,updatedAt:new Date().toISOString()};
  localStorage.setItem(STORAGE_USAGE_CACHE_KEY,JSON.stringify(value)); return value;
}
function updateStorageUsageCard(value,error=""){
  const card=document.getElementById("dashboardStorageCard"); if(!card)return;
  const allowed=isAdmin(); card.classList.toggle("hidden",!allowed); if(!allowed)return;
  if(error){ storageUsageText.textContent="Opslag kon niet worden berekend"; storageUsagePercent.textContent="—"; storageUsageRemaining.textContent="—"; storageUsageWarning.textContent=error; storageUsageWarning.classList.remove("hidden"); return; }
  if(!value){ storageUsageText.textContent="Opslag berekenen…"; return; }
  const bytes=Number(value.bytes||0), pct=bytes/STORAGE_LIMIT_BYTES*100;
  storageUsageText.textContent=`${formatBytes(bytes)} van 5,00 GB`;
  storageUsagePercent.textContent=`${pct.toLocaleString("nl-NL",{maximumFractionDigits:1})}% gebruikt`;
  storageUsageRemaining.textContent=`${formatBytes(Math.max(0,STORAGE_LIMIT_BYTES-bytes))} beschikbaar`;
  storageUsageBar.style.width=`${Math.min(100,pct)}%`; storageUsageBar.className=pct>100?"danger":"";
  storageUsageWarning.classList.toggle("hidden",bytes<=STORAGE_LIMIT_BYTES);
  storageUsageWarning.textContent=bytes>STORAGE_LIMIT_BYTES?"⚠️ Meer dan 5,00 GB gebruikt. Controleer Firebase Storage en je kosten.":"";
  const updated=value.updatedAt?new Date(value.updatedAt):null;
  storageUsageUpdated.textContent=updated?`Laatst berekend: ${updated.toLocaleString("nl-NL")} · ${Number(value.count||0)} bestanden`:"";
}
async function calculateStorageUsageRef(ref){
  const result=await ref.listAll(); let bytes=0,count=0;
  const metas=await Promise.all(result.items.map(item=>item.getMetadata()));
  metas.forEach(m=>{bytes+=Number(m.size||0);count++;});
  for(const prefix of result.prefixes){const sub=await calculateStorageUsageRef(prefix);bytes+=sub.bytes;count+=sub.count;}
  return {bytes,count};
}
async function refreshStorageUsage(force=false){
  if(!isAdmin()||!storage||storageUsageLoading)return;
  const cached=readStorageUsageCache();
  if(cached) updateStorageUsageCard(cached);
  if(!force&&cached&&Date.now()-new Date(cached.updatedAt).getTime()<6*60*60*1000)return;
  storageUsageLoading=true; if(window.refreshStorageUsageBtn) refreshStorageUsageBtn.disabled=true;
  try{ const usage=await calculateStorageUsageRef(storage.ref()); updateStorageUsageCard(writeStorageUsageCache(usage.bytes,usage.count)); }
  catch(e){ console.error("Opslaggebruik berekenen mislukt",e); updateStorageUsageCard(cached,e?.message||"Controleer of de nieuwe Storage-regels zijn gepubliceerd."); }
  finally{storageUsageLoading=false;if(window.refreshStorageUsageBtn) refreshStorageUsageBtn.disabled=false;}
}

function renderHome(){
  statFamily.textContent=data.family.length;
  statHouseholds.textContent=data.households.length;
  statRecipes.textContent=data.recipes.length;
  statWishes.textContent=data.wishes.filter(w=>w.person===currentPersonName()).length;

  const now=new Date();
  const todayIso=isoDate(now);
  const person=currentPersonName() || "familielid";
  dashboardWelcome.textContent=`Hallo ${person}`;
  dashboardDate.textContent=new Intl.DateTimeFormat("nl-NL",{
    weekday:"long",day:"numeric",month:"long",year:"numeric"
  }).format(now);

  const b=getNextBirthday();
  document.getElementById("nextBirthday").innerHTML=b
    ? `<div class="birthday-icon">🎂</div><div><strong>${b.name}</strong><div class="muted">${b.days===0?"Vandaag jarig!":`over ${b.days} dagen`} · wordt ${ageFor(b.birth)+1}</div></div>`
    : `<div class="muted">Geen verjaardag gevonden.</div>`;

  const houses=accessibleHouseholds();
  const friday=isoDate(getFriday(now));
  const dayIndex=(now.getDay()-5+7)%7;
  const meals=(data.weekMenus || []).filter(m=>
    houses.some(h=>h.id===m.householdId) &&
    m.weekStart===friday &&
    Number(m.dayIndex)===dayIndex
  );

  dashboardMeals.innerHTML=meals.length ? meals.map(meal=>{
    const house=data.households.find(h=>h.id===meal.householdId);
    return `<div class="dashboard-row"><div><strong>${recipeMealName(meal)}</strong><span>${house?.name || ""}</span></div></div>`;
  }).join("") : `<p class="muted">Voor vandaag staat nog niets gepland.</p>`;

  const visibleAgenda=getVisibleAgendaEvents()
    .filter(e=>(e.endDate||e.date)>=todayIso)
    .sort((a,b)=>(a.date+" "+(a.startTime||"")).localeCompare(b.date+" "+(b.startTime||"")))
    .slice(0,4);

  dashboardAgenda.innerHTML=visibleAgenda.length ? visibleAgenda.map(e=>`
    <div class="dashboard-row">
      <div><strong>${e.title}</strong><span>${formatAgendaDate(e)} · ${agendaScopeLabel(e)}</span></div>
    </div>
  `).join("") : `<p class="muted">Geen komende afspraken.</p>`;

  const groceryRows=(data.groceries || []).filter(g=>
    houses.some(h=>h.id===g.householdId) && !g.done
  );
  const groceryByHouse=houses.map(h=>({
    house:h,
    count:groceryRows.filter(g=>g.householdId===h.id).length
  })).filter(x=>x.count>0);

  dashboardGroceries.innerHTML=groceryByHouse.length ? groceryByHouse.map(x=>`
    <div class="dashboard-row">
      <div><strong>${x.count} ${x.count===1?"product":"producten"}</strong><span>${x.house.name}</span></div>
    </div>
  `).join("") : `<p class="muted">Alle boodschappen zijn afgevinkt.</p>`;

  if(window.dashboardTodos){
    const today=isoDate(new Date());
    const upcoming=(privateTodos||[]).filter(t=>!t.completed).sort((a,b)=>compareTodosByPriorityThenDate(a,b,today)).slice(0,5);
    dashboardTodos.innerHTML=upcoming.length ? upcoming.map(t=>`<div class="dashboard-row"><div><strong>${escapeHtml(t.title)}</strong><span>${todoPriorityLabel(t.priority)}${t.date?` · ${fmtDate(t.date)}`:""}${t.time?` · ${escapeHtml(t.time)}`:""}</span></div></div>`).join("") : `<p class="muted">Geen openstaande taken.</p>`;
  }

  if(window.dashboardDiarySummary && isDiaryOwner()){
    const latest=diaryEntries.slice().sort((a,b)=>String(b.date||b.createdAt||"").localeCompare(String(a.date||a.createdAt||"")))[0];
    dashboardDiarySummary.textContent=latest ? `Laatste notitie: ${diaryDateLabel(latest.date)}` : "Open je dagboek om een notitie toe te voegen.";
  }
  if(isAdmin()){updateStorageUsageCard(readStorageUsageCache()); setTimeout(()=>refreshStorageUsage(false),0);} else updateStorageUsageCard(null);
}
function fillSelects(){
  const opts=data.family.map(p=>`<option>${p.name}</option>`).join("");
  recipeAuthor.innerHTML=opts;

  const safeName=currentPersonName() || "Familielid";
  fillWishPeople();
  const selectedWishPerson=wishPersonFilter.value;
  wishPersonFilter.innerHTML=`<option value="">Alle familieleden</option>`+data.family.map(p=>`<option value="${p.name}">${p.name}</option>`).join("");
  wishPersonFilter.value=data.family.some(p=>p.name===selectedWishPerson)?selectedWishPerson:safeName;
}
function renderProfile(){
  const name=currentUser?.displayName || currentUser?.name || "Niet ingelogd";
  const email=currentUser?.email || "";
  profileName.textContent=name;
  profileEmail.textContent=email;

  const savedPhoto=localStorage.getItem(PROFILE_PHOTO_KEY);
  if(savedPhoto && currentUser){
    profileAvatar.textContent="";
    profileAvatar.style.backgroundImage=`url("${savedPhoto}")`;
    profileAvatar.classList.add("has-photo");
  }else{
    profileAvatar.style.backgroundImage="";
    profileAvatar.classList.remove("has-photo");
    profileAvatar.textContent=initials(name);
  }

  profileBtn.textContent=initials(name);
  topGreeting.textContent=currentUser ? `Hallo ${name}` : "Familie-app";
  const houses=data.households.filter(h=>h.members.includes(currentPersonName()));
  profileHouseholds.innerHTML=houses.map(h=>`<span class="chip">${h.name}</span>`).join("") || `<span class="muted">Nog niet aan een huishouden gekoppeld</span>`;
}
function renderAll(){
  renderNotifications(); renderHome(); renderFamily(); renderHouseholds(); renderRecipes(); renderGroceries(); renderProducts(); renderOutings(); renderCoupleIdeas(); renderWishes(); renderGiftEvents(); renderPrivateGiftIdeasPage(); renderPrivateTodos(); renderAgenda(); renderWeekmenu(); fillSelects(); renderProfile(); renderAccountManagement(); renderVault(); renderDiary(); }

function parseNumberValue(value){
  const raw=String(value||"").trim().replace(",",".");
  if(!raw) return null;

  // Ondersteunt gehele getallen, decimalen en eenvoudige breuken zoals 1/2.
  if(/^\d+\s*\/\s*\d+$/.test(raw)){
    const [a,b]=raw.split("/").map(Number);
    return b ? a/b : null;
  }
  if(/^\d+(?:\.\d+)?$/.test(raw)) return Number(raw);
  return null;
}


function escapeHtml(value){
  return String(value ?? "")
    .replaceAll("&","&amp;")
    .replaceAll("<","&lt;")
    .replaceAll(">","&gt;")
    .replaceAll('"',"&quot;")
    .replaceAll("'","&#039;");
}

const INGREDIENT_UNITS=[
  ["","Geen eenheid"],
  ["g","g"],
  ["kg","kg"],
  ["ml","ml"],
  ["l","liter"],
  ["tl","tl"],
  ["el","el"],
  ["stuk","stuk"],
  ["stuks","stuks"],
  ["blik","blik"],
  ["pak","pak"],
  ["zakje","zakje"],
  ["snufje","snufje"],
  ["teen","teen"],
  ["tenen","tenen"],
  ["bosje","bosje"],
  ["kopje","kopje"]
];

function ingredientUnitOptions(selected=""){
  return INGREDIENT_UNITS.map(([value,label])=>
    `<option value="${value}" ${value===selected?"selected":""}>${label}</option>`
  ).join("");
}

function addIngredientRow(ingredient={amount:"",unit:"",name:""}){
  const row=document.createElement("div");
  row.className="ingredient-entry";
  row.innerHTML=`
    <div class="ingredient-entry-top">
      <span>Ingrediënt</span>
      <button class="ingredient-remove" type="button" aria-label="Ingrediënt verwijderen">🗑️</button>
    </div>
    <input class="ingredient-name" type="text" placeholder="Bijvoorbeeld: slagroom" value="${escapeHtml(ingredient.name||"")}">
    <div class="ingredient-amount-row">
      <label>
        <span>Hoeveelheid</span>
        <input class="ingredient-amount" type="text" inputmode="decimal" placeholder="Bijv. 0,5" value="${escapeHtml(String(ingredient.amount||""))}">
      </label>
      <label>
        <span>Eenheid</span>
        <select class="ingredient-unit">${ingredientUnitOptions(ingredient.unit||"")}</select>
      </label>
    </div>
  `;

  row.querySelector(".ingredient-remove").onclick=()=>{
    row.remove();
    if(!ingredientRows.children.length) addIngredientRow();
    updateIngredientRemoveButtons();
  };

  ingredientRows.appendChild(row);
  updateIngredientRemoveButtons();
}

function updateIngredientRemoveButtons(){
  const buttons=[...ingredientRows.querySelectorAll(".ingredient-remove")];
  buttons.forEach(button=>{
    button.disabled=buttons.length===1;
    button.title=buttons.length===1 ? "Minimaal één ingrediënt nodig" : "Ingrediënt verwijderen";
  });
}

function resetIngredientEditor(ingredients=[]){
  ingredientRows.innerHTML="";
  const rows=ingredients.length ? ingredients : [{amount:"",unit:"",name:""}];
  rows.forEach(addIngredientRow);
  ingredientError.textContent="";
}

function collectIngredientRows(){
  const rows=[...ingredientRows.querySelectorAll(".ingredient-entry")].map(row=>({
    name:row.querySelector(".ingredient-name").value.trim(),
    amount:row.querySelector(".ingredient-amount").value.trim().replace(".",","),
    unit:row.querySelector(".ingredient-unit").value
  }));

  return rows.filter(item=>item.name || item.amount || item.unit);
}

function validateIngredientRows(ingredients){
  if(!ingredients.length){
    ingredientError.textContent="Voeg minimaal één ingrediënt toe.";
    return false;
  }

  if(ingredients.some(item=>!item.name)){
    ingredientError.textContent="Vul bij ieder ingrediënt een naam in.";
    return false;
  }

  const invalidAmount=ingredients.find(item=>
    item.amount && parseNumberValue(item.amount)===null
  );
  if(invalidAmount){
    ingredientError.textContent=`"${invalidAmount.amount}" is geen geldige hoeveelheid. Gebruik bijvoorbeeld 0,5 of 1/2.`;
    return false;
  }

  ingredientError.textContent="";
  return true;
}

function parseIngredientLine(line){
  const clean=String(line||"").trim();
  if(!clean) return null;

  // Oude/instructie-indeling: 250 | gram | bloem
  if(clean.includes("|")){
    const parts=clean.split("|").map(x=>x.trim());
    return {
      amount:parts[0]||"",
      unit:parts[1]||"",
      name:parts.slice(2).join(" | ")||parts[1]||parts[0]
    };
  }

  // Eenvoudige invoer werkt nu ook: 250 gram bloem
  // of: 1/2 theelepel zout
  const match=clean.match(/^(\d+(?:[.,]\d+)?|\d+\s*\/\s*\d+)\s+(\S+)\s+(.+)$/);
  if(match){
    return {amount:match[1],unit:match[2],name:match[3]};
  }

  // Zonder hoeveelheid blijft de tekst gewoon staan.
  return {amount:"",unit:"",name:clean};
}

function normalizeIngredient(ingredient){
  if(!ingredient) return {amount:"",unit:"",name:""};

  // Herstel recepten die in een oudere versie als één hele regel zijn opgeslagen.
  if(ingredient.amount && !ingredient.unit && ingredient.name===ingredient.amount){
    return parseIngredientLine(ingredient.amount) || ingredient;
  }
  return ingredient;
}

function formatScaledAmount(value, factor){
  const number=parseNumberValue(value);
  if(number===null) return value || "";

  const scaled=number*factor;
  return scaled.toLocaleString("nl-NL",{
    maximumFractionDigits:2
  });
}

function parseIngredients(text){
  return text.split("\\n")
    .map(parseIngredientLine)
    .filter(Boolean);
}



addWeekMealBtn.onclick=()=>openWeekMealDialog(0);
weekMealType.onchange=showWeekMealFields;
weekmenuHousehold.onchange=()=>{
  currentWeekmenuHousehold=weekmenuHousehold.value;
  renderWeekmenu();
};

previousWeekBtn.onclick=()=>{
  currentWeekStart=addDays(currentWeekStart,-7);
  renderWeekmenu();
};

nextWeekBtn.onclick=()=>{
  currentWeekStart=addDays(currentWeekStart,7);
  renderWeekmenu();
};
if(window.todayWeekBtn) todayWeekBtn.onclick=()=>{
  currentWeekStart=calendarDay(new Date());
  renderWeekmenu();
};

weekMealForm.onsubmit=async e=>{
  e.preventDefault();
  if(!currentWeekmenuHousehold) return;

  const f=new FormData(weekMealForm);
  const displayIndex=Number(f.get("day"));
  const selectedDate=displayedMealDate(displayIndex);
  const {dayIndex,weekStart:targetWeekStart}=mealSlotForDate(selectedDate);
  const targetDayName=weekDayName(selectedDate);
  const mealType=f.get("mealType");
  const recipeId=mealType==="recipe" ? String(f.get("recipeId")||"") : "";
  const manualName=mealType==="manual" ? String(f.get("manualName")||"").trim() : "";

  if(mealType==="recipe" && !recipeId){
    alert("Voeg eerst een recept toe of kies 'Zelf gerecht typen'.");
    return;
  }
  if(mealType==="manual" && !manualName){
    alert("Vul een gerecht in.");
    return;
  }

  data.weekMenus=data.weekMenus || [];
  const editId=String(f.get("editId")||"");
  const existing=data.weekMenus.find(m=>m.id===editId);
  const sameDay=data.weekMenus.find(m=>
    m.householdId===currentWeekmenuHousehold &&
    m.weekStart===targetWeekStart &&
    Number(m.dayIndex)===dayIndex &&
    m.id!==editId
  );

  // v1.3.49: nooit eerst een document wissen en daarna pas verplaatsen.
  // Verplaatsen en eventueel omwisselen/vervangen zijn één atomaire transactie.
  if(existing && existing.householdId!==currentWeekmenuHousehold){
    showSaveWarning("De oorspronkelijke maaltijd hoort niet bij dit weekmenu. Vernieuw de pagina.");
    return;
  }
  const moving=!!existing && (Number(existing.dayIndex)!==dayIndex || existing.weekStart!==targetWeekStart);
  let conflictAction="none";
  if(sameDay){
    if(moving){
      if(confirm(`Op ${targetDayName} staat al "${recipeMealName(sameDay)}".\n\nOK = gerechten omwisselen.\nAnnuleren = andere keuze bekijken.`)){
        conflictAction="swap";
      }else if(confirm(`Wil je "${recipeMealName(sameDay)}" op ${targetDayName} vervangen?\n\nOK = vervangen; Annuleren = niets wijzigen.`)){
        conflictAction="replace";
      }else return;
    }else if(confirm(`Op ${targetDayName} staat al "${recipeMealName(sameDay)}". Wil je dit gerecht vervangen?`)){
      conflictAction="replace";
    }else return;
  }
  const stableWeekMenuId=`${currentWeekmenuHousehold}__${targetWeekStart}__${dayIndex}`.replaceAll("/","-");
  const record={
    id:existing?.id || stableWeekMenuId,
    householdId:currentWeekmenuHousehold,
    weekStart:targetWeekStart,
    dayIndex,
    recipeId,
    name:manualName,
    note:String(f.get("note")||"").trim(),
    updatedBy:currentPersonName(),
    updatedAt:new Date().toISOString(),
    attendees:existing?.attendees || (householdById(currentWeekmenuHousehold)?.members || []).map(name=>({type:"family",name}))
  };
  const beforeValue=existing?{...existing}:null;
  const saveButton=weekMealForm.querySelector('[type="submit"]');
  if(saveButton) saveButton.disabled=true;
  try{
    if(!db || !currentUser) throw new Error("Firebase is niet beschikbaar");
    const collection=db.collection(WEEK_MENUS_COLLECTION);
    const sourceRef=collection.doc(record.id);
    const targetRef=sameDay ? collection.doc(sameDay.id) : null;
    setSyncStatus("Weekmenu veilig opslaan…");
    await withTimeout(db.runTransaction(async transaction=>{
      // Eerst ALLE benodigde reads, daarna pas writes (Firestore-vereiste).
      const sourceSnap=await transaction.get(sourceRef);
      const targetSnap=targetRef && targetRef.path!==sourceRef.path ? await transaction.get(targetRef) : null;
      if(existing && !sourceSnap.exists) throw new Error("De oorspronkelijke maaltijd is ondertussen verwijderd. Vernieuw het weekmenu.");
      if(!existing && sourceSnap.exists) throw new Error("Deze dag is ondertussen gewijzigd. Vernieuw het weekmenu.");
      if(existing){
        const live=sourceSnap.data();
        if(live.householdId!==existing.householdId || live.weekStart!==existing.weekStart || Number(live.dayIndex)!==Number(existing.dayIndex)){
          throw new Error("De maaltijd is ondertussen door iemand anders verplaatst. Vernieuw het weekmenu.");
        }
      }
      if(targetRef && targetRef.path!==sourceRef.path){
        if(!targetSnap.exists || Number(targetSnap.data().dayIndex)!==dayIndex || targetSnap.data().weekStart!==record.weekStart || targetSnap.data().householdId!==record.householdId){
          throw new Error("De maaltijd op de doeldag is ondertussen veranderd. Vernieuw het weekmenu.");
        }
      }
      transaction.set(sourceRef,{...record,serverUpdatedAt:firebase.firestore.FieldValue.serverTimestamp()},{merge:true});
      if(targetSnap?.exists){
        if(conflictAction==="swap"){
          transaction.update(targetRef,{
            dayIndex:Number(existing.dayIndex),
            weekStart:existing.weekStart,
            updatedAt:new Date().toISOString(),
            updatedBy:currentPersonName(),
            serverUpdatedAt:firebase.firestore.FieldValue.serverTimestamp()
          });
        }else if(conflictAction==="replace"){
          transaction.delete(targetRef);
        }
      }
    }),20000,"Opslaan duurde te lang. Controleer het weekmenu voordat je opnieuw probeert.");
    // Geen lokale verwijdering: de Firestore-listener toont de definitieve situatie.
    void writeChangeLog("weekmenu",moving?"move":beforeValue?"update":"create",beforeValue,record);
    setSyncStatus("✓ Weekmenu opgeslagen in Firebase");
    addNotification({householdId:currentWeekmenuHousehold,text:`${currentPersonName()} heeft het weekmenu voor ${targetDayName} aangepast.`});
    saveData();
    weekMealDialog.close();
  }catch(error){
    console.error("Weekmenu opslaan mislukt",error);
    showSaveWarning(`Niets gewijzigd: ${error.message||"Opslaan mislukt"}`);
    setSyncStatus("Weekmenu opslaan mislukt",true);
  }finally{
    if(saveButton) saveButton.disabled=false;
  }
};


window.openAttendees=id=>{
  const meal=(data.weekMenus||[]).find(m=>m.id===id);
  if(!meal || !userHouseholdIds().includes(meal.householdId)) return;
  attendeesMealId.value=id;
  const selected=mealAttendees(meal);
  attendeeFamilyChecks.innerHTML=data.family.map(p=>`<label class="member-check"><input type="checkbox" value="${escapeHtml(p.name)}" ${selected.some(a=>a.type==="family"&&a.name===p.name)?"checked":""}><span>${escapeHtml(p.name)}</span></label>`).join("");
  attendeeGuests.value=selected.filter(a=>a.type==="guest").map(a=>a.name).join("\n");
  attendeesDialog.showModal();
};
attendeesForm.onsubmit=async e=>{
  e.preventDefault();
  const meal=(data.weekMenus||[]).find(m=>m.id===attendeesMealId.value); if(!meal)return;
  const family=[...attendeeFamilyChecks.querySelectorAll('input:checked')].map(x=>({type:"family",name:x.value}));
  const guests=attendeeGuests.value.split("\n").map(x=>x.trim()).filter(Boolean).map(name=>({type:"guest",name}));
  const beforeValue={...meal,attendees:[...(meal.attendees||[])]};
  meal.attendees=[...family,...guests]; meal.updatedBy=currentPersonName(); meal.updatedAt=new Date().toISOString();
  try{
    await saveWeekMenuRecord(meal,beforeValue);
    addNotification({householdId:meal.householdId,text:`${currentPersonName()} heeft de mee-eters voor ${WEEK_DAYS[meal.dayIndex].toLowerCase()} aangepast (${meal.attendees.length} eters).`});
    attendeesDialog.close(); saveData();
  }catch(error){ Object.assign(meal,beforeValue); renderWeekmenu(); showSaveWarning("De mee-eters zijn niet opgeslagen."); }
};

window.openWeekMealForDay=dayIndex=>openWeekMealDialog(dayIndex);

window.editWeekMeal=id=>{
  const meal=(data.weekMenus || []).find(m=>m.id===id);
  if(!meal || !userHouseholdIds().includes(meal.householdId)) return;
  const index=Array.from({length:7},(_,i)=>mealSlotForDate(displayedMealDate(i)))
    .findIndex(slot=>slot.weekStart===meal.weekStart && slot.dayIndex===Number(meal.dayIndex));
  if(index<0) return;
  openWeekMealDialog(index,meal);
};

window.deleteWeekMeal=async id=>{
  const meal=(data.weekMenus || []).find(m=>m.id===id);
  if(!meal || !userHouseholdIds().includes(meal.householdId)) return;
  if(!confirm(`"${recipeMealName(meal)}" uit het weekmenu verwijderen?`)) return;
  data.weekMenus=data.weekMenus.filter(m=>m.id!==id); renderWeekmenu();
  try{ await deleteWeekMenuRecord(meal); }
  catch(error){ data.weekMenus.push(meal); renderWeekmenu(); showSaveWarning("Verwijderen mislukt. Het gerecht is teruggezet."); }
};

copyWeekmenuBtn.onclick=async ()=>{
  const source=getWeekMeals();
  if(!source.length){ alert('Deze 7 dagen bevatten nog geen gerechten.'); return; }
  const targetSlots=source.map(meal=>{
    const sourceDate=Array.from({length:7},(_,i)=>displayedMealDate(i))
      .find(d=>{const slot=mealSlotForDate(d);return slot.weekStart===meal.weekStart && slot.dayIndex===Number(meal.dayIndex);});
    return {meal,slot:mealSlotForDate(addDays(sourceDate,7))};
  });
  const targetKeys=new Set(targetSlots.map(({slot})=>`${slot.weekStart}:${slot.dayIndex}`));
  const previous=(data.weekMenus||[]).filter(m=>m.householdId===currentWeekmenuHousehold && targetKeys.has(`${m.weekStart}:${Number(m.dayIndex)}`));
  if(previous.length && !confirm('De volgende 7 dagen bevatten al gerechten. Deze vervangen?')) return;
  const copies=targetSlots.map(({meal,slot})=>({
    ...meal,id:`${currentWeekmenuHousehold}__${slot.weekStart}__${slot.dayIndex}`.replaceAll('/','-'),
    weekStart:slot.weekStart,dayIndex:slot.dayIndex,updatedBy:currentPersonName(),updatedAt:new Date().toISOString()
  }));
  try{
    setSyncStatus('Weekmenu kopiëren…');
    const batch=db.batch();
    previous.forEach(row=>batch.delete(db.collection(WEEK_MENUS_COLLECTION).doc(row.id)));
    copies.forEach(row=>batch.set(db.collection(WEEK_MENUS_COLLECTION).doc(row.id),row));
    await batch.commit();
    setSyncStatus('✓ Weekmenu gekopieerd en opgeslagen');
    alert('De gerechten zijn naar de volgende 7 dagen gekopieerd en opgeslagen.');
  }catch(error){console.error(error);showSaveWarning('Kopiëren is niet opgeslagen. Probeer opnieuw.');}
};

weekmenuGroceriesBtn.onclick=()=>{
  const household=data.households.find(h=>h.id===currentWeekmenuHousehold);
  const meals=getWeekMeals();
  const recipeMeals=meals.filter(m=>m.recipeId);

  if(!meals.length){
    alert("Deze week bevat nog geen gerechten.");
    return;
  }
  if(!recipeMeals.length){
    alert("Er zijn alleen handmatig ingevulde gerechten. Daarvan zijn geen ingrediënten bekend.");
    return;
  }

  let added=0;
  const householdSize=Math.max(1,household?.members?.length || 1);

  recipeMeals.forEach(meal=>{
    const recipe=data.recipes.find(r=>r.id===meal.recipeId);
    if(!recipe) return;

    recipe.ingredients.forEach(ingredient=>{
      data.groceries.push({
        id:crypto.randomUUID(),
        householdId:currentWeekmenuHousehold,
        text:scaledIngredientText(ingredient,recipe.servings,attendeeCount(meal)),
        done:false,
        source:`Weekmenu ${weekMenuKey()}`,
        addedBy:currentPersonName(),
        addedAt:new Date().toISOString()
      });
      added++;
    });
  });

  addNotification({householdId:currentWeekmenuHousehold,text:`${currentPersonName()} heeft ${added} ingrediënten uit het weekmenu toegevoegd aan de boodschappenlijst.`});
  currentHousehold=currentWeekmenuHousehold;
  saveData();
  navigate("boodschappen");
  alert(`${added} ingrediënten zijn toegevoegd aan de boodschappenlijst van ${household?.name || "het huishouden"}.`);
};

function icsEscape(value=""){
  return String(value).replaceAll("\\","\\\\").replaceAll(";","\\;").replaceAll(",","\\,").replaceAll("\n","\\n");
}
function icsDatePart(date,time=""){
  const day=String(date||"").replaceAll("-","");
  return time ? `${day}T${String(time).replace(":","")}00` : day;
}
function agendaEventById(id,visibility){
  return getVisibleAgendaEvents().find(x=>x.id===id && x.visibility===visibility);
}
function calendarEnd(event){
  if(event.endTime && event.startTime) return icsDatePart(event.endDate||event.date,event.endTime);
  if(event.endDate && event.startTime)return icsDatePart(event.endDate,event.startTime);
  if(event.startTime){
    const d=new Date(`${event.date}T${event.startTime}:00`); d.setHours(d.getHours()+1);
    return `${String(d.getFullYear())}${String(d.getMonth()+1).padStart(2,"0")}${String(d.getDate()).padStart(2,"0")}T${String(d.getHours()).padStart(2,"0")}${String(d.getMinutes()).padStart(2,"0")}00`;
  }
  const d=new Date(`${event.endDate||event.date}T12:00:00`); d.setDate(d.getDate()+1);
  return `${String(d.getFullYear())}${String(d.getMonth()+1).padStart(2,"0")}${String(d.getDate()).padStart(2,"0")}`;
}
function getCalendarPreference(){
  try{return localStorage.getItem(CALENDAR_PREF_KEY)||"";}catch(_){return "";}
}
function setCalendarPreference(value){
  try{localStorage.setItem(CALENDAR_PREF_KEY,value||"");}catch(_){}
  updateCalendarPreferenceUi();
}
function calendarPreferenceLabel(value){
  return value==="apple"?"Apple Agenda":value==="google"?"Google Agenda":value==="ics"?"ICS-bestand":"Nog niet gekozen";
}
function updateCalendarPreferenceUi(){
  if(window.defaultCalendarSelect) defaultCalendarSelect.value=getCalendarPreference();
  if(window.defaultCalendarHelp){
    const pref=getCalendarPreference();
    defaultCalendarHelp.textContent=pref==="google"
      ? "Google Agenda gebruikt zijn eigen standaardherinnering; Hogeterpjes toont daarvoor geen herinneringskeuze."
      : pref ? `Gekozen: ${calendarPreferenceLabel(pref)}. Bij Apple en ICS kun je per afspraak maximaal twee herinneringen kiezen.` : "Bij de eerste afspraak vraagt Hogeterpjes welke agenda je gebruikt.";
  }
}
function selectedReminderMinutes(){
  return [Number(calendarReminder1.value),Number(calendarReminder2.value)].filter((x,i,a)=>x>=0&&a.indexOf(x)===i);
}
function createIcs(event,reminders=[]){
  const start=icsDatePart(event.date,event.startTime);
  const end=calendarEnd(event);
  const allDay=!event.startTime;
  const lines=["BEGIN:VCALENDAR","VERSION:2.0","PRODID:-//Hogeterpjes//NL","CALSCALE:GREGORIAN","METHOD:PUBLISH","BEGIN:VEVENT",`UID:${event.id}@hogeterpjes`,`DTSTAMP:${new Date().toISOString().replace(/[-:]/g,"").replace(/\.\d{3}Z$/,"Z")}`,`${allDay?"DTSTART;VALUE=DATE":"DTSTART"}:${start}`,`${allDay?"DTEND;VALUE=DATE":"DTEND"}:${end}`,`SUMMARY:${icsEscape(event.title||"Afspraak")}`,`DESCRIPTION:${icsEscape(event.note||"")}`,`LOCATION:${icsEscape(event.location||"")}`];
  reminders.forEach(reminder=>lines.push("BEGIN:VALARM",`TRIGGER:${reminder===0?"PT0M":`-PT${reminder}M`}`,"ACTION:DISPLAY",`DESCRIPTION:${icsEscape(event.title||"Afspraak")}`,"END:VALARM"));
  lines.push("END:VEVENT","END:VCALENDAR");
  return lines.join("\r\n");
}
function downloadIcs(event,openInstead=false,reminders=[]){
  const blob=new Blob([createIcs(event,reminders)],{type:"text/calendar;charset=utf-8"});
  const url=URL.createObjectURL(blob);
  if(openInstead){ window.location.href=url; }
  else{
    const a=document.createElement("a"); a.href=url; a.download=`${safeFileName(event.title||"afspraak")}.ics`; document.body.appendChild(a); a.click(); a.remove();
  }
  setTimeout(()=>URL.revokeObjectURL(url),5000);
}
function openGoogleCalendar(event){
  const allDay=!event.startTime;
  const dates=allDay ? `${icsDatePart(event.date)}/${calendarEnd(event)}` : `${icsDatePart(event.date,event.startTime)}/${calendarEnd(event)}`;
  const params=new URLSearchParams({action:"TEMPLATE",text:event.title||"Afspraak",dates,details:event.note||"",location:event.location||""});
  window.open(`https://calendar.google.com/calendar/render?${params.toString()}`,"_blank","noopener");
}
let calendarEventId="",calendarEventVisibility="",calendarReminderMode="";
function continueAddToCalendar(preference){
  const event=agendaEventById(calendarEventId,calendarEventVisibility); if(!event)return;
  if(preference==="google"){ openGoogleCalendar(event); return; }
  calendarReminderMode=preference;
  calendarEventTitle.textContent=(event.title||"Afspraak")+(event.seriesId?" (alleen deze datum)":"");
  calendarReminder1.value="30"; calendarReminder2.value="-1";
  calendarReminderConfirmBtn.textContent=preference==="apple"?"Toevoegen aan Apple Agenda":"ICS-bestand maken";
  calendarReminderDialog.showModal();
}
window.addToCalendar=(id,visibility)=>{
  const event=agendaEventById(id,visibility); if(!event) return;
  calendarEventId=id; calendarEventVisibility=visibility;
  const pref=getCalendarPreference();
  if(!pref){ calendarChoiceDialog.showModal(); return; }
  continueAddToCalendar(pref);
};
window.chooseCalendarPreference=preference=>{
  setCalendarPreference(preference);
  calendarChoiceDialog.close();
  continueAddToCalendar(preference);
};
calendarReminderConfirmBtn.onclick=()=>{
  const event=agendaEventById(calendarEventId,calendarEventVisibility); if(!event)return;
  downloadIcs(event,calendarReminderMode==="apple",selectedReminderMinutes());
  calendarReminderDialog.close();
};
let agendaPhotoObjectUrl="";
function resetAgendaPhoto(){
  agendaPhotoData.value=""; agendaCameraInput.value=""; agendaGalleryInput.value="";
  agendaPhotoPreview.removeAttribute("src"); agendaPhotoPreviewWrap.classList.add("hidden");
  if(agendaPhotoObjectUrl){URL.revokeObjectURL(agendaPhotoObjectUrl);agendaPhotoObjectUrl="";}
}
function setAgendaPhoto(dataUrl){
  agendaPhotoData.value=dataUrl||"";
  if(dataUrl){agendaPhotoPreview.src=dataUrl;agendaPhotoPreviewWrap.classList.remove("hidden");}
  else resetAgendaPhoto();
}
function processAgendaPhoto(file){
  if(!file)return;
  if(!file.type.startsWith("image/")){alert("Kies een geldige foto of screenshot.");return;}
  if(file.size>12*1024*1024){alert("Kies een afbeelding kleiner dan 12 MB.");return;}
  const reader=new FileReader();
  reader.onload=()=>{
    const img=new Image();
    img.onload=()=>{
      const max=900,scale=Math.min(1,max/Math.max(img.width,img.height));
      const canvas=document.createElement("canvas");canvas.width=Math.max(1,Math.round(img.width*scale));canvas.height=Math.max(1,Math.round(img.height*scale));
      canvas.getContext("2d").drawImage(img,0,0,canvas.width,canvas.height);
      setAgendaPhoto(canvas.toDataURL("image/jpeg",0.68));
    };
    img.onerror=()=>alert("Deze afbeelding kon niet worden geopend.");img.src=reader.result;
  };
  reader.readAsDataURL(file);
}
agendaCameraInput.onchange=()=>processAgendaPhoto(agendaCameraInput.files?.[0]);
agendaGalleryInput.onchange=()=>processAgendaPhoto(agendaGalleryInput.files?.[0]);
removeAgendaPhotoBtn.onclick=resetAgendaPhoto;

let agendaDetailId="",agendaDetailVisibility="";
window.openAgendaDetails=(id,visibility)=>{
  const event=agendaEventById(id,visibility); if(!event)return;
  agendaDetailId=id; agendaDetailVisibility=visibility;
  agendaDetailScope.textContent=agendaScopeLabel(event);
  agendaDetailTitle.textContent=event.title||"Afspraak";
  agendaDetailDate.textContent=formatAgendaDate(event);
  agendaDetailLocation.textContent=event.location?`📍 ${event.location}`:"";
  agendaDetailLocation.classList.toggle("hidden",!event.location);
  if(event.photo){agendaDetailPhoto.src=event.photo;agendaDetailPhoto.classList.remove("hidden");}else{agendaDetailPhoto.removeAttribute("src");agendaDetailPhoto.classList.add("hidden");}
  agendaDetailNote.textContent=event.note||"";
  agendaDetailNote.classList.toggle("hidden",!event.note);
  agendaDetailDialog.showModal();
};
window.editAgendaFromDetails=async()=>{
  const occurrence=agendaEventById(agendaDetailId,agendaDetailVisibility);if(!occurrence)return;
  agendaDetailDialog.close();
  const scope=await chooseAgendaSeriesAction(occurrence,'Wat wil je wijzigen?');if(!scope)return;
  const source=agendaSource(occurrence);if(!source)return;
  const single=scope==='occurrence';
  const event=single?occurrence:source;
  agendaForm.reset();
  agendaOccurrenceDate.value=single?occurrence.occurrenceDate:'';
  agendaRepeatFields.classList.toggle('hidden',single);
  agendaVisibility.disabled=single;
  agendaHousehold.disabled=single;
  agendaSelectedPeopleField.disabled=single;
  agendaRepeatFrequency.value=source.repeat?.frequency||'';
  agendaRepeatUntil.value=source.repeat?.until||'';
  agendaEditId.value=source.id;
  agendaEditVisibility.value=event.visibility;
  agendaDialogTitle.textContent=single?"Alleen deze afspraak wijzigen":(source.repeat?"Hele reeks wijzigen":"Afspraak wijzigen");
  agendaForm.elements.title.value=event.title||"";
  agendaForm.elements.date.value=event.date||"";
  agendaEndDate.value=event.endDate||'';agendaEndDate.min=event.date||'';
  fillAgendaPersons(agendaOwner(event));agendaPerson.disabled=single;
  agendaForm.elements.startTime.value=event.startTime||"";
  agendaForm.elements.endTime.value=event.endTime||"";
  agendaForm.elements.visibility.value=event.visibility||"private";
  fillAgendaHouseholds();
  agendaForm.elements.householdId.value=event.householdId||"";
  if(window.agendaSelectedPeopleChecks){
    const selected=new Set(Array.isArray(event.visibleTo)?event.visibleTo:[]);
    agendaSelectedPeopleChecks.querySelectorAll('input[name="visibleTo"]').forEach(input=>input.checked=selected.has(input.value));
  }
  agendaForm.elements.location.value=event.location||"";
  setAgendaPhoto(event.photo||"");
  agendaForm.elements.note.value=event.note||"";
  updateAgendaRepeatFields();
  agendaDialog.showModal();
};

addAgendaBtn.onclick=()=>{
  agendaForm.reset();
  agendaOccurrenceDate.value='';agendaVisibility.disabled=false;agendaHousehold.disabled=false;agendaSelectedPeopleField.disabled=false;agendaRepeatFields.classList.remove('hidden');
  agendaEditId.value="";
  agendaEditVisibility.value="";
  agendaDialogTitle.textContent="Afspraak toevoegen";
  resetAgendaPhoto();
  agendaForm.elements.date.value=isoDate(new Date());
  agendaEndDate.min=agendaForm.elements.date.value;
  fillAgendaPersons();agendaPerson.disabled=false;
  updateAgendaRepeatFields();
  fillAgendaHouseholds();
  agendaDialog.showModal();
};

agendaVisibility.onchange=()=>{
  fillAgendaHouseholds();
  if(agendaVisibility.value==="selected"){
    const checks=[...agendaSelectedPeopleChecks.querySelectorAll('input[name="visibleTo"]')];
    if(!checks.some(x=>x.checked)){
      const own=checks.find(x=>x.value===currentPersonName()); if(own) own.checked=true;
    }
  }
};
if(window.defaultCalendarSelect){defaultCalendarSelect.onchange=()=>setCalendarPreference(defaultCalendarSelect.value);}
agendaTypeFilter.onchange=renderAgenda;
agendaHouseholdFilter.onchange=renderAgenda;
if(window.togglePastAgendaBtn) togglePastAgendaBtn.onclick=()=>{showPastAgenda=!showPastAgenda;renderAgenda();};

agendaForm.onsubmit=async e=>{
  e.preventDefault();
  if(agendaSaveInProgress) return;
  agendaSaveInProgress=true;
  const submitBtn=agendaForm.querySelector('button[type="submit"]');
  const originalSubmitText=submitBtn?.textContent || "Opslaan";
  if(submitBtn){ submitBtn.disabled=true; submitBtn.textContent="Bezig met opslaan…"; }
  const f=new FormData(agendaForm);
  const occurrenceDate=agendaOccurrenceDate.value;
  const editId=agendaEditId.value;
  const originalVisibility=agendaEditVisibility.value;
  const original=editId?getVisibleAgendaSources().find(source=>source.id===editId&&source.visibility===originalVisibility):null;
  const visibility=occurrenceDate?original?.visibility:f.get("visibility");
  const visibleTo=occurrenceDate?(original?.visibleTo||[]):(visibility==="selected" ? f.getAll("visibleTo").map(String) : []);
  if(visibility==="selected" && !visibleTo.length){
    agendaSaveInProgress=false;
    if(submitBtn){ submitBtn.disabled=false; submitBtn.textContent=originalSubmitText; }
    showSaveWarning("Kies minimaal één persoon die deze afspraak mag zien.");
    return;
  }

  const event={
    id:editId || crypto.randomUUID(),
    title:String(f.get("title")||"").trim(),
    date:f.get("date"),
    endDate:String(f.get("endDate")||''),
    agendaPerson:occurrenceDate?agendaOwner(original):String(f.get('agendaPerson')||currentPersonName()),
    startTime:f.get("startTime"),
    endTime:f.get("endTime"),
    visibility,
    householdId:occurrenceDate?(original?.householdId||''):(visibility==="household" ? f.get("householdId") : ""),
    visibleTo,
    repeat:!occurrenceDate&&agendaRepeatFrequency.value?{frequency:agendaRepeatFrequency.value,until:agendaRepeatUntil.value}:null,
    exceptions:original?.exceptions||{},
    location:String(f.get("location")||"").trim(),
    photo:agendaPhotoData.value||"",
    note:String(f.get("note")||"").trim(),
    createdBy:original?.createdBy || currentUser?.uid || "",
    createdByName:original?.createdByName || currentPersonName(),
    createdAt:original?.createdAt || new Date().toISOString(),
    updatedAt:new Date().toISOString(),
    updatedByName:currentPersonName()
  };

  try{
    if(editId&&!original)throw new Error('Deze afspraak bestaat niet meer. Vernieuw de agenda.');
    AgendaRepeat.dates(event);
    if(event.startTime&&event.endTime&&(event.endDate||event.date)===event.date&&event.endTime<event.startTime)throw new Error('De eindtijd moet na de begintijd liggen, of kies een latere einddatum.');
    if(occurrenceDate){
      await saveAgendaException(original,occurrenceDate,event);
      agendaDialog.close();resetAgendaPhoto();showSaveWarning('✓ Alleen deze afspraak aangepast');return;
    }
    if(visibility==="private"){
      const privateEvents=loadPrivateEvents().filter(x=>x.id!==editId); privateEvents.push(event); savePrivateEvents(privateEvents);
      if(editId && originalVisibility!=="private" && original) await deleteSharedAgendaRecord(original);
      renderAgenda();renderHome();
      setSyncStatus("✓ Privé-afspraak opgeslagen op dit toestel");
    }else{
      await saveSharedAgendaRecord(event,originalVisibility!=="private"?original:null);
      if(editId && originalVisibility==="private") savePrivateEvents(loadPrivateEvents().filter(x=>x.id!==editId));
      data.events=(data.events||[]).filter(x=>x.id!==event.id); data.events.push(event); renderAgenda(); renderHome();
    }
    if(agendaView==='month'){agendaSelectedDay=event.date;agendaMonth=new Date(event.date.slice(0,7)+'-01T12:00:00');renderAgenda();}
    agendaDialog.close(); resetAgendaPhoto();
    showSaveWarning("✓ Afspraak opgeslagen");
  }catch(error){
    console.error(error);
    showSaveWarning(`De afspraak is niet opgeslagen${error?.message?`: ${error.message}`:""}. Probeer opnieuw.`);
  }finally{
    agendaSaveInProgress=false;
    if(submitBtn){ submitBtn.disabled=false; submitBtn.textContent=originalSubmitText; }
  }
};

window.deleteAgendaEvent=async(id,visibility)=>{
  if(agendaDeleteInProgress.has(id))return;
  const event=agendaEventById(id,visibility);if(!event)return;
  const scope=await chooseAgendaSeriesAction(event,'Wat wil je verwijderen?');if(!scope)return;
  const source=agendaSource(event);if(!source)return;
  if(scope!=='occurrence'&&!confirm(source.repeat?'De hele reeks verwijderen?':'Deze afspraak verwijderen?'))return;
  agendaDeleteInProgress.add(id);
  try{
    if(scope==='occurrence')await saveAgendaException(source,event.occurrenceDate,{deleted:true});
    else if(visibility==='private')savePrivateEvents(loadPrivateEvents().filter(e=>e.id!==source.id));
    else{await deleteSharedAgendaRecord(source);data.events=data.events.filter(e=>e.id!==source.id);}
    renderAgenda();renderHome();showSaveWarning('✓ Afspraak verwijderd');
  }catch(error){showSaveWarning(error.message||'Verwijderen mislukt. De afspraak is niet verwijderd.');}
  finally{agendaDeleteInProgress.delete(id);}
};

if(window.addTodoBtn) addTodoBtn.onclick=()=>openTodoDialog();
if(window.todoShowCompleted) todoShowCompleted.onchange=renderPrivateTodos;
if(window.todoForm) todoForm.onsubmit=async e=>{
  e.preventDefault();
  const id=todoEditId.value || crypto.randomUUID();
  const original=(privateTodos||[]).find(t=>t.id===id);
  const record={
    id,title:todoTitle.value.trim(),note:todoNote.value.trim(),date:todoDate.value,time:todoTime.value,
    photo:todoPhotoData.value||"",priority:normalizeTodoPriority(todoPriority.value),completed:original?.completed||false,
    createdAt:original?.createdAt||firebase.firestore.FieldValue.serverTimestamp(),
    updatedAt:firebase.firestore.FieldValue.serverTimestamp()
  };
  const button=todoForm.querySelector('button[type="submit"]'); const label=button.textContent;
  button.disabled=true; button.textContent="Bezig met opslaan…";
  try{ await privateTodosCollection().doc(id).set(record,{merge:true}); todoDialog.close(); showSaveWarning("✓ Taak opgeslagen"); }
  catch(error){ console.error(error); showSaveWarning(`Taak opslaan mislukt${error?.message?`: ${error.message}`:""}.`); }
  finally{ button.disabled=false; button.textContent=label; }
};

function openNewRecipeDialog(){
  recipeForm.reset();
  recipeEditId.value="";
  recipeDialogTitle.textContent="Recept toevoegen";
  recipeSaveBtn.textContent="Recept opslaan";
  deleteRecipeBtn.classList.add("hidden");
  resetRecipePhoto();
  resetIngredientEditor();
  fillSelects();
  recipeAuthor.value=currentPersonName() || recipeAuthor.value;
  recipeDialog.showModal();
}

addRecipeBtn.onclick=openNewRecipeDialog;
function openWishDialog(id=""){
  const wish=id ? data.wishes.find(w=>w.id===id) : null;
  if((id&&!wish) || (wish&&!canManageWish(wish)))return;
  const selected=wishPersonFilter.value;
  wishForm.reset(); resetWishPhoto();
  wishEditId.value=wish?.id||"";
  fillSelects();
  fillWishPeople(wish?.person||selected);
  wishDialogTitle.textContent=wish ? "Wens bewerken" : "Wens toevoegen";
  if(wish){ wishForm.elements.title.value=wish.title||""; wishForm.elements.price.value=wish.price||""; wishForm.elements.link.value=wish.link||""; wishForm.elements.note.value=wish.note||""; if(wish.photo) setWishPhoto(wish.photo); }
  wishDialog.showModal();
}
window.openWishDialog=openWishDialog;
addWishBtn.onclick=()=>openWishDialog();
document.querySelector('[data-action="add-recipe"]').onclick=()=>setTimeout(openNewRecipeDialog,150);
document.querySelector('[data-action="add-wish"]').onclick=()=>setTimeout(openWishDialog,150);
if(window.addOutingBtn) addOutingBtn.onclick=()=>openOutingDialog();
const quickOuting=document.querySelector('[data-action="add-outing"]'); if(quickOuting) quickOuting.onclick=()=>setTimeout(()=>openOutingDialog(),150);
if(window.outingSearch) outingSearch.oninput=renderOutings;
if(window.outingCategoryFilter) outingCategoryFilter.onchange=renderOutings;
if(window.outingStatusFilter) outingStatusFilter.onchange=renderOutings;
if(window.refreshStorageUsageBtn) refreshStorageUsageBtn.onclick=()=>refreshStorageUsage(true);
if(window.outingForm) outingForm.onsubmit=e=>{
  e.preventDefault(); data.outings=Array.isArray(data.outings)?data.outings:[]; const id=outingEditId.value; const existing=data.outings.find(x=>x.id===id);
  const record={id:existing?.id||crypto.randomUUID(),title:outingTitle.value.trim(),category:outingCategory.value,place:outingPlace.value.trim(),status:outingStatus.value,link:outingLink.value.trim(),note:outingNote.value.trim(),createdAt:existing?.createdAt||new Date().toISOString(),createdBy:existing?.createdBy||currentPersonName(),updatedAt:new Date().toISOString(),updatedBy:currentPersonName()};
  if(existing)Object.assign(existing,record);else data.outings.unshift(record); outingDialog.close(); saveData();
};
if(window.deleteOutingBtn) deleteOutingBtn.onclick=()=>{const id=outingEditId.value;if(id)deleteOuting(id);outingDialog.close();};

addIngredientRowBtn.onclick=()=>{
  addIngredientRow();
  const newest=ingredientRows.lastElementChild;
  newest?.scrollIntoView({behavior:"smooth",block:"center"});
  newest?.querySelector(".ingredient-name")?.focus();
};

recipeForm.onsubmit=async e=>{
  e.preventDefault();
  const f=new FormData(recipeForm);
  const ingredients=collectIngredientRows();

  if(!validateIngredientRows(ingredients)) return;

  const editId=recipeEditId.value;
  const existing=editId ? data.recipes.find(r=>r.id===editId) : null;
  const id=existing?.id || crypto.randomUUID();
  const now=new Date().toISOString();
  let photo=recipePhotoData.value;
  try{
    if(isInlineImage(photo)){
      setSyncStatus("Receptfoto uploaden…");
      photo=await uploadSharedImage(photo,"recipes",id);
    }
  }catch(error){
    console.error(error);
    showSaveWarning("De receptfoto kon niet naar Firebase Storage worden geüpload. Probeer opnieuw.");
    return;
  }
  const recipe={
    id,
    name:String(f.get("name")||"").trim(),
    servings:Number(f.get("servings")),
    photo,
    ingredients,
    steps:String(f.get("steps")||"").split("\n").map(x=>x.trim()).filter(Boolean),
    author:f.get("author"),
    createdAt:existing?.createdAt || now,
    createdBy:existing?.createdBy || currentPersonName(),
    updatedAt:now,
    updatedBy:currentPersonName()
  };

  if(existing) Object.assign(existing,recipe); else data.recipes.unshift(recipe);

  recipeForm.reset();
  recipeEditId.value="";
  resetRecipePhoto();
  resetIngredientEditor();
  recipeDialog.close();
  saveData();
};

window.editRecipe=id=>{
  const r=data.recipes.find(x=>x.id===id); if(!r)return;
  recipeForm.reset();
  fillSelects();
  recipeEditId.value=r.id;
  recipeDialogTitle.textContent="Recept bewerken";
  recipeSaveBtn.textContent="Wijzigingen opslaan";
  deleteRecipeBtn.classList.remove("hidden");
  recipeForm.elements.name.value=r.name || "";
  recipeForm.elements.servings.value=Number(r.servings)||4;
  recipeForm.elements.steps.value=(r.steps||[]).join("\n");
  recipeForm.elements.author.value=r.author || currentPersonName();
  if(r.photo) setRecipePhoto(r.photo); else resetRecipePhoto();
  resetIngredientEditor((r.ingredients||[]).map(normalizeIngredient));
  if(recipeViewDialog.open) recipeViewDialog.close();
  recipeDialog.showModal();
};

deleteRecipeBtn.onclick=()=>{
  const id=recipeEditId.value;
  const r=data.recipes.find(x=>x.id===id); if(!r)return;
  if(!confirm(`Recept “${r.name}” definitief verwijderen?`)) return;
  data.recipes=data.recipes.filter(x=>x.id!==id);
  recipeDialog.close();
  recipeForm.reset();
  recipeEditId.value="";
  resetRecipePhoto();
  resetIngredientEditor();
  saveData();
};
wishForm.onsubmit=async e=>{
  e.preventDefault();
  const f=new FormData(wishForm);
  const person=wishPerson.value || purchasePersonName();
  if(!person){ alert("Je account is nog niet aan een familielid gekoppeld."); return; }
  const editId=wishEditId.value;
  const existing=editId ? data.wishes.find(w=>w.id===editId) : null;
  if(!wishEditorPeople().includes(person) || (editId&&!existing) || (existing&&(!canManageWish(existing)||person!==existing.person))){
    showSaveWarning("Je kunt deze wens niet voor dit familielid opslaan.");
    return;
  }
  const id=existing?.id||crypto.randomUUID();
  let photo=wishPhotoData.value;
  try{
    if(isInlineImage(photo)){
      setSyncStatus("Wensfoto uploaden…");
      photo=await uploadSharedImage(photo,"wishes",id);
    }
  }catch(error){
    console.error(error);
    showSaveWarning("De wensfoto kon niet naar Firebase Storage worden geüpload. Publiceer zo nodig de storage.rules van v1.3.45.");
    return;
  }
  const record={id,person,occasion:existing?.occasion||"",title:f.get("title"),price:f.get("price"),link:f.get("link"),note:f.get("note"),photo,createdBy:existing?.createdBy||currentUser?.uid||"",addedByName:existing?.addedByName||currentPersonName(),createdAt:existing?.createdAt||new Date().toISOString(),updatedAt:new Date().toISOString()};
  if(existing) Object.assign(existing,record); else data.wishes.unshift(record);
  wishForm.reset(); wishEditId.value=""; resetWishPhoto(); wishDialog.close(); saveData();
  wishPersonFilter.value=person; renderWishes();
};



if(window.addGiftEventBtn) addGiftEventBtn.onclick=()=>openGiftEventDialog();
if(window.giftEventOccasion) giftEventOccasion.onchange=updateGiftRecipientMode;
if(window.giftEventForm) giftEventForm.onsubmit=e=>{
  e.preventDefault();
  const recipients=giftEventOccasion.value==='Verjaardag'?[giftBirthdayRecipient.value]:[...giftRecipientChecks.querySelectorAll('input:checked')].map(x=>x.value);
  const buyers=[...giftBuyerChecks.querySelectorAll('input:checked')].map(x=>x.value);
  if(!recipients.length){giftEventMessage.textContent="Kies minimaal één persoon voor wie de cadeaus zijn.";return;}
  const filteredBuyers=buyers.filter(x=>!recipients.includes(x)); if(!filteredBuyers.length){giftEventMessage.textContent="Kies minimaal één koper die zelf geen cadeau krijgt.";return;}
  data.giftEvents=data.giftEvents||[]; const id=giftEventEditId.value; const existing=data.giftEvents.find(x=>x.id===id);
  const record={id:existing?.id||crypto.randomUUID(),name:giftEventName.value.trim(),occasion:giftEventOccasion.value,date:giftEventDate.value,budget:giftEventBudget.value,recipients,buyers:filteredBuyers,ideas:existing?.ideas||[],createdByUid:existing?.createdByUid||currentUser?.uid||"",createdByName:existing?.createdByName||currentPersonName(),createdAt:existing?.createdAt||new Date().toISOString(),updatedAt:new Date().toISOString()};
  if(existing) Object.assign(existing,record); else data.giftEvents.push(record);
  giftEventDialog.close(); saveData();
};
if(window.deleteGiftEventBtn) deleteGiftEventBtn.onclick=()=>{
  const event=(data.giftEvents||[]).find(x=>x.id===giftEventEditId.value); if(!event||!giftEventCanManage(event))return;
  if(!confirm(`Cadeau-evenement “${event.name}” verwijderen?`))return; data.giftEvents=data.giftEvents.filter(x=>x.id!==event.id); giftEventDialog.close(); saveData();
};


function setGiftIdeaPhoto(value=""){
  giftIdeaPhotoData.value=value;
  if(value){ giftIdeaPhotoPreview.src=value; giftIdeaPhotoPreviewWrap.classList.remove("hidden"); }
  else{ giftIdeaPhotoPreview.removeAttribute("src"); giftIdeaPhotoPreviewWrap.classList.add("hidden"); }
}
function processGiftIdeaPhoto(file){
  if(!file) return;
  if(!file.type.startsWith("image/")){ giftIdeaMessage.textContent="Kies een geldige foto of screenshot."; return; }
  if(file.size>10*1024*1024){ giftIdeaMessage.textContent="Kies een afbeelding kleiner dan 10 MB."; return; }
  const reader=new FileReader();
  reader.onload=()=>{ const img=new Image(); img.onload=()=>{ const max=700,scale=Math.min(1,max/Math.max(img.width,img.height)); const canvas=document.createElement("canvas"); canvas.width=Math.max(1,Math.round(img.width*scale)); canvas.height=Math.max(1,Math.round(img.height*scale)); canvas.getContext("2d").drawImage(img,0,0,canvas.width,canvas.height); setGiftIdeaPhoto(canvas.toDataURL("image/jpeg",0.76)); }; img.src=reader.result; };
  reader.readAsDataURL(file);
}

let giftIdeaEventId="";
window.openGiftIdeaDialog=(eventId="",ideaId="",presetPerson="")=>{
  const event=eventId?(data.giftEvents||[]).find(x=>x.id===eventId):null;
  const idea=ideaId?(privateGiftIdeas||[]).find(x=>x.id===ideaId):null;
  giftIdeaEventId=eventId||idea?.eventId||""; giftIdeaForm.reset(); giftIdeaEditId.value=idea?.id||"";
  const allowedPeople=event?.recipients?.length?event.recipients:data.family.map(p=>p.name);
  const selected=idea?privateIdeaRecipients(idea):(presetPerson?[presetPerson]:[]);
  giftIdeaRecipientChecks.innerHTML=allowedPeople.map(name=>`<label class="member-check"><input type="checkbox" value="${escapeHtml(name)}" ${selected.includes(name)?'checked':''}><span>${escapeHtml(name)}</span></label>`).join('');
  giftIdeaTitle.value=idea?.title||""; giftIdeaPrice.value=idea?.price||""; giftIdeaLink.value=idea?.link||""; giftIdeaNote.value=idea?.note||""; giftIdeaStatus.value=idea?.status||"idea"; giftIdeaFavorite.checked=!!idea?.favorite; setGiftIdeaPhoto(idea?.photo||"");
  giftIdeaMessage.textContent=""; giftIdeaDialog.querySelector('h3').textContent=idea?'Cadeautje voor iemand bewerken':'Cadeautje voor iemand toevoegen'; giftIdeaDialog.showModal();
};
window.deletePrivateGiftIdea=async id=>{ const collection=privateGiftIdeasCollection(); if(!collection)return; if(!confirm("Dit cadeautje verwijderen?"))return; try{await collection.doc(id).delete();}catch(err){alert(err.message||"Verwijderen mislukt.");} };
window.setPrivateGiftIdeaStatus=async(id,status)=>{const c=privateGiftIdeasCollection();if(!c)return;try{await c.doc(id).update({status,updatedAt:firebase.firestore.FieldValue.serverTimestamp()});}catch(err){alert(err.message||'Status aanpassen mislukt.');}};
if(window.giftIdeaForm) giftIdeaForm.onsubmit=async e=>{
  e.preventDefault(); const collection=privateGiftIdeasCollection(); if(!collection){giftIdeaMessage.textContent="Log opnieuw in om een privé-idee op te slaan.";return;}
  const recipients=[...giftIdeaRecipientChecks.querySelectorAll('input:checked')].map(x=>x.value); if(!recipients.length){giftIdeaMessage.textContent='Kies minimaal één familielid.';return;}
  const payload={eventId:giftIdeaEventId||"",recipients,person:recipients[0],title:giftIdeaTitle.value.trim(),price:giftIdeaPrice.value,link:giftIdeaLink.value.trim(),photo:giftIdeaPhotoData.value||"",note:giftIdeaNote.value.trim(),status:giftIdeaStatus.value,favorite:giftIdeaFavorite.checked,ownerUid:currentUser.uid,ownerName:currentPersonName(),updatedAt:firebase.firestore.FieldValue.serverTimestamp()};
  try{ if(giftIdeaEditId.value) await collection.doc(giftIdeaEditId.value).update(payload); else await collection.add({...payload,createdAt:firebase.firestore.FieldValue.serverTimestamp()}); giftIdeaDialog.close(); }catch(err){console.error(err);giftIdeaMessage.textContent=err.message||"Opslaan mislukt.";}
};
if(window.giftIdeaCameraInput) giftIdeaCameraInput.onchange=()=>processGiftIdeaPhoto(giftIdeaCameraInput.files?.[0]);
if(window.giftIdeaGalleryInput) giftIdeaGalleryInput.onchange=()=>processGiftIdeaPhoto(giftIdeaGalleryInput.files?.[0]);
if(window.removeGiftIdeaPhotoBtn) removeGiftIdeaPhotoBtn.onclick=()=>setGiftIdeaPhoto("");
if(window.addPrivateGiftIdeaBtn) addPrivateGiftIdeaBtn.onclick=()=>openGiftIdeaDialog();
if(window.privateGiftIdeaSearch) privateGiftIdeaSearch.oninput=renderPrivateGiftIdeasPage;

function normalizeProductKey(p){
  return [p.name,p.brand,p.amount,p.unit].map(x=>String(x||"").trim().toLowerCase()).join("|");
}
function refreshStoreOptions(){
  if(!window.storeOptions) return;
  storeOptions.innerHTML=(data.stores||[]).map(s=>`<option value="${escapeHtml(s)}"></option>`).join("");
}
function setProductPhoto(value=""){
  productPhotoData.value=value;
  if(value){ productPhotoPreview.src=value; productPhotoPreviewWrap.classList.remove("hidden"); }
  else { productPhotoPreview.removeAttribute("src"); productPhotoPreviewWrap.classList.add("hidden"); }
}
function compressProductPhoto(file){
  if(!file||!file.type.startsWith("image/")) return;
  const reader=new FileReader();
  reader.onload=()=>{
    const img=new Image();
    img.onload=()=>{
      const max=500, scale=Math.min(1,max/Math.max(img.width,img.height));
      const canvas=document.createElement("canvas");
      canvas.width=Math.round(img.width*scale); canvas.height=Math.round(img.height*scale);
      canvas.getContext("2d").drawImage(img,0,0,canvas.width,canvas.height);
      setProductPhoto(canvas.toDataURL("image/jpeg",0.72));
    };
    img.src=reader.result;
  };
  reader.readAsDataURL(file);
}
function renderStores(){
  storesList.innerHTML=(data.stores||[]).map((s,i)=>`<div class="store-row"><span>${escapeHtml(s)}</span><button type="button" onclick="removeStore(${i})">🗑️</button></div>`).join("");
}
window.removeStore=i=>{
  const s=data.stores[i];
  if(!confirm(`Winkel "${s}" uit de keuzelijst verwijderen?`)) return;
  data.stores.splice(i,1); renderStores(); saveData();
};
manageStoresBtn.onclick=()=>{renderStores();newStoreName.value="";storesDialog.showModal();};
addStoreBtn.onclick=()=>{
  const s=newStoreName.value.trim();
  if(!s) return;
  if(data.stores.some(x=>x.toLowerCase()===s.toLowerCase())){alert("Deze winkel bestaat al.");return;}
  data.stores.push(s);data.stores.sort((a,b)=>a.localeCompare(b,"nl"));newStoreName.value="";renderStores();saveData();
};
productPhotoInput.onchange=()=>compressProductPhoto(productPhotoInput.files[0]);
removeProductPhotoBtn.onclick=()=>setProductPhoto("");

function openProductDialog(id=""){
  const p=(data.products||[]).find(x=>x.id===id);
  productEditId.value=p?.id||"";
  productDialogTitle.textContent=p?"Product bewerken":"Product toevoegen";
  productName.value=p?.name||"";
  productBrand.value=p?.brand||"";
  productAmount.value=p?.amount||"";
  productUnit.value=p?.unit||"";
  productCategory.value=p?.category||"Overig";
  productStore.value=p?.store||"";
  productOtherStores.value=p?.otherStores||"";
  productPrice.value=p?.price||"";
  productNote.value=p?.note||"";
  productFavorite.checked=!!p?.favorite;
  productStock.value=Number(p?.stock||0);
  productMinStock.value=Number(p?.minStock||0);
  productPhotoInput.value="";
  setProductPhoto(p?.photo||"");
  deleteProductBtn.classList.toggle("hidden",!p);
  productDialog.showModal();
}
addProductBtn.onclick=()=>openProductDialog("");
window.editProduct=id=>openProductDialog(id);
productForm.onsubmit=async e=>{
  e.preventDefault();
  const id=productEditId.value;
  const existing=(data.products||[]).find(p=>p.id===id);
  const productId=id||crypto.randomUUID();
  let productPhoto=productPhotoData.value||"";
  try{
    if(isInlineImage(productPhoto)){
      setSyncStatus("Productfoto uploaden…");
      productPhoto=await uploadSharedImage(productPhoto,"products",productId);
    }
  }catch(error){
    console.error(error);
    showSaveWarning("De productfoto kon niet naar Firebase Storage worden geüpload. Probeer opnieuw.");
    return;
  }
  const record={
    id:productId,
    name:productName.value.trim(),
    brand:productBrand.value.trim(),
    amount:productAmount.value.trim(),
    unit:productUnit.value,
    category:productCategory.value,
    store:productStore.value.trim(),
    otherStores:productOtherStores.value.trim(),
    price:productPrice.value,
    note:productNote.value.trim(),
    favorite:productFavorite.checked,
    stock:Number(productStock.value||0),
    minStock:Number(productMinStock.value||0),
    photo:productPhoto,
    timesUsed:existing?.timesUsed||0,
    lastUsedAt:existing?.lastUsedAt||"",
    updatedBy:currentPersonName(),
    updatedAt:new Date().toISOString()
  };
  if(!record.name) return;
  data.products=data.products||[];
  const duplicate=data.products.find(p=>p.id!==id && normalizeProductKey(p)===normalizeProductKey(record));
  if(duplicate){
    const useExisting=confirm(`Dit product bestaat mogelijk al als "${productLabel(duplicate)}".\n\nDruk op OK om het bestaande product te openen, of Annuleren om toch apart op te slaan.`);
    if(useExisting){ openProductDialog(duplicate.id); return; }
  }
  const pos=data.products.findIndex(p=>p.id===id);
  if(pos>=0) data.products[pos]=record; else data.products.unshift(record);
  if(record.store && !data.stores.some(s=>s.toLowerCase()===record.store.toLowerCase())) data.stores.push(record.store);
  productDialog.close();
  addNotification({text:`${currentPersonName()} heeft product “${record.name}” ${pos>=0?"aangepast":"toegevoegd"}.`});
  saveData();
};
deleteProductBtn.onclick=()=>{
  const id=productEditId.value;
  const p=(data.products||[]).find(x=>x.id===id);
  if(!p||!confirm(`Product "${p.name}" verwijderen?`)) return;
  data.products=data.products.filter(x=>x.id!==id);
  productDialog.close();
  saveData();
};
window.addProductToGroceries=id=>{
  const p=(data.products||[]).find(x=>x.id===id);
  if(!p||!currentHousehold) return;
  p.timesUsed=Number(p.timesUsed||0)+1;
  p.lastUsedAt=new Date().toISOString();
  data.groceries.push({id:crypto.randomUUID(),householdId:currentHousehold,text:productLabel(p),store:p.store||"",productId:p.id,photo:p.photo||"",done:false,addedBy:currentPersonName(),addedAt:new Date().toISOString()});
  addNotification({householdId:currentHousehold,text:`${currentPersonName()} heeft “${productLabel(p)}” toegevoegd aan de boodschappenlijst${p.store?` voor ${p.store}`:""}.`});
  saveData();
};
productSearch.oninput=renderProducts;
productStoreFilter.onchange=renderProducts;
productCategoryFilter.onchange=renderProducts;

recipeSearch.oninput=renderRecipes; wishPersonFilter.onchange=renderWishes;
groceryHousehold.onchange=()=>{currentHousehold=groceryHousehold.value;renderGroceries();};

function openSimple(title, fields, mode){
  simpleTitle.textContent=title; simpleMode=mode;
  simpleFields.innerHTML=fields; simpleDialog.showModal();
}
addGroceryBtn.onclick=()=>{
  const options=(data.products||[]).sort((a,b)=>(Number(b.favorite)-Number(a.favorite))||(Number(b.timesUsed||0)-Number(a.timesUsed||0))).map(p=>`<option value="${p.id}">${escapeHtml(productLabel(p))}${p.store?` — ${escapeHtml(p.store)}`:""}</option>`).join("");
  openSimple("Product toevoegen",`<label>Zoek of kies product<select name="productId"><option value="">Zelf invoeren</option>${options}</select></label><label>Of typ product<input name="text" list="productNameSuggestions" placeholder="Begin met typen..."></label><datalist id="productNameSuggestions">${(data.products||[]).map(p=>`<option value="${escapeHtml(productLabel(p))}"></option>`).join("")}</datalist><label>Winkel<input name="store" list="storeOptions" placeholder="Bijv. Jumbo"></label>${groceryPhotoFields()}`,"grocery");
};
addHouseholdBtn.onclick=()=>openHouseholdEditor("");
simpleForm.onsubmit=async e=>{
  e.preventDefault();
  if(simpleFields.querySelector('[data-grocery-photo]')?.dataset.processing){showSaveWarning('Even wachten: de foto wordt nog verwerkt.');return;}
  const button=simpleForm.querySelector('button[type="submit"]');if(button.disabled)return;
  const f=new FormData(simpleForm), mode=simpleMode, uid=currentUser?.uid;
  const existing=mode==='editGrocery'?data.groceries.find(g=>g.id===String(f.get('id')||'')):null;
  if(mode==='editGrocery'&&!existing)return;
  const product=mode==='grocery'?(data.products||[]).find(p=>p.id===String(f.get('productId')||'')):null;
  const text=product?productLabel(product):String(f.get('text')||'').trim();
  if(!text){showSaveWarning('Kies of typ eerst een product.');return;}
  const id=existing?.id||crypto.randomUUID();const householdId=existing?.householdId||currentHousehold;
  let photo=String(f.get('photo')||'');button.disabled=true;
  try{
    if(isInlineImage(photo))photo=await uploadSharedImage(photo,'groceries',id);
    if(!currentUser||currentUser.uid!==uid)return;
    if(existing&&!data.groceries.some(g=>g.id===existing.id))throw new Error('Deze boodschap is inmiddels verwijderd.');
    const record={...(existing||{}),id,householdId,text,store:String(f.get('store')||product?.store||'').trim(),note:String(f.get('note')||''),photo};
    if(existing)Object.assign(existing,record);
    else{data.groceries.push({...record,productId:product?.id||'',done:false,addedBy:currentPersonName(),addedAt:new Date().toISOString()});if(product){product.timesUsed=Number(product.timesUsed||0)+1;product.lastUsedAt=new Date().toISOString();}}
    addNotification({householdId,text:`${currentPersonName()} heeft “${text}” ${existing?'aangepast op':'toegevoegd aan'} de boodschappenlijst.`});
    simpleForm.reset();simpleDialog.close();saveData();
  }catch(error){showSaveWarning(error.message||'De foto of boodschap kon niet worden opgeslagen. Probeer opnieuw.');}
  finally{button.disabled=false;}
};

window.deleteWish=id=>{
  const wish=data.wishes.find(w=>w.id===id);
  if(!wish || wish.person!==purchasePersonName()) return;
  if(!confirm(`Wens "${wish.title}" verwijderen?`)) return;
  data.wishes=data.wishes.filter(w=>w.id!==id);
  saveData();
};

window.toggleGrocery=id=>{
  const g=data.groceries.find(x=>x.id===id);
  if(!g) return;
  g.done=!g.done;
  const p=(data.products||[]).find(x=>x.id===g.productId);
  if(p && g.done && !g.stockProcessed){p.stock=Number(p.stock||0)+1;g.stockProcessed=true;}
  else if(p && !g.done && g.stockProcessed){p.stock=Math.max(0,Number(p.stock||0)-1);g.stockProcessed=false;}
  addNotification({householdId:g.householdId,text:`${currentPersonName()} heeft “${g.text}” ${g.done?'afgevinkt':'weer op de boodschappenlijst gezet'}.`});
  saveData();
};
clearCheckedGroceriesBtn.onclick=()=>{
  const householdId=currentHousehold;
  const checked=data.groceries.filter(g=>g.householdId===householdId && g.done);
  if(!checked.length)return;
  if(!confirm(`${checked.length} aangevinkte producten uit deze boodschappenlijst verwijderen?`))return;
  data.groceries=data.groceries.filter(g=>g.householdId!==householdId || !g.done);
  addNotification({householdId,text:`${currentPersonName()} heeft ${checked.length} aangevinkte producten van de boodschappenlijst verwijderd.`});
  saveData();
};
window.deleteGrocery=id=>{const g=data.groceries.find(x=>x.id===id); if(g)addNotification({householdId:g.householdId,text:`${currentPersonName()} heeft “${g.text}” verwijderd van de boodschappenlijst.`}); data.groceries=data.groceries.filter(x=>x.id!==id);saveData();};
window.editGrocery=id=>{
  const g=data.groceries.find(x=>x.id===id); if(!g)return;
  const stores=(data.stores||[]).map(s=>`<option value="${escapeHtml(s)}"></option>`).join("");
  openSimple("Boodschap bewerken",`<input type="hidden" name="id" value="${g.id}"><label>Product<input name="text" required value="${escapeHtml(g.text)}"></label><label>Winkel<input name="store" list="groceryStoreOptions" value="${escapeHtml(g.store||"")}"></label><datalist id="groceryStoreOptions">${stores}</datalist><label>Notitie<input name="note" value="${escapeHtml(g.note||"")}" placeholder="Bijv. 2 pakken"></label>${groceryPhotoFields(groceryPhoto(g))}`,"editGrocery");
};

let pendingRecipeGroceriesId="";
window.addRecipeToGroceries=id=>{
  const r=data.recipes.find(x=>x.id===id);
  if(!r) return;
  const households=accessibleHouseholds();
  if(!households.length){ alert("Je account is nog niet aan een huishouden gekoppeld."); return; }
  pendingRecipeGroceriesId=id;
  recipeGroceriesTitle.textContent=`Producten kiezen voor ${r.name}`;
  recipeGroceriesHousehold.innerHTML=households.map(h=>`<option value="${h.id}">${escapeHtml(h.name)}</option>`).join("");
  recipeGroceriesHousehold.value=households.some(h=>h.id===currentHousehold)?currentHousehold:households[0].id;
  recipeGroceriesIngredients.innerHTML=r.ingredients.map((raw,index)=>{
    const i=normalizeIngredient(raw);
    const text=[i.amount,i.unit,i.name].filter(Boolean).join(" ");
    return `<label class="recipe-grocery-choice"><input type="checkbox" name="ingredient" value="${index}" checked><span>${escapeHtml(text)}</span></label>`;
  }).join("");
  recipeGroceriesError.textContent="";
  recipeGroceriesDialog.showModal();
};
selectAllRecipeIngredients.onclick=()=>recipeGroceriesIngredients.querySelectorAll('input[type="checkbox"]').forEach(x=>x.checked=true);
selectNoRecipeIngredients.onclick=()=>recipeGroceriesIngredients.querySelectorAll('input[type="checkbox"]').forEach(x=>x.checked=false);
recipeGroceriesForm.onsubmit=e=>{
  e.preventDefault();
  const r=data.recipes.find(x=>x.id===pendingRecipeGroceriesId);
  const householdId=recipeGroceriesHousehold.value;
  const selected=[...recipeGroceriesIngredients.querySelectorAll('input[type="checkbox"]:checked')].map(x=>Number(x.value));
  if(!r || !householdId) return;
  if(!selected.length){ recipeGroceriesError.textContent="Kies minimaal één product."; return; }
  selected.forEach(index=>{
    const i=normalizeIngredient(r.ingredients[index]);
    const text=[i.amount,i.unit,i.name].filter(Boolean).join(" ");
    const match=(data.products||[]).find(p=>String(p.name).toLowerCase()===String(i.name).toLowerCase());
    data.groceries.push({id:crypto.randomUUID(),householdId,text,store:match?.store||"",productId:match?.id||"",done:false,source:`Recept ${r.name}`,addedBy:currentPersonName(),addedAt:new Date().toISOString()});
  });
  currentHousehold=householdId;
  addNotification({householdId,text:`${currentPersonName()} heeft ${selected.length} product${selected.length===1?"":"en"} van ${r.name} toegevoegd aan de boodschappenlijst.`});
  recipeGroceriesDialog.close();
  pendingRecipeGroceriesId="";
  saveData();
  navigate("boodschappen");
};
window.openRecipe=id=>{
  const r=data.recipes.find(x=>x.id===id); if(!r)return;
  let portions=r.servings;
  const render=()=>{
    viewRecipeTitle.textContent=r.name;
    viewRecipeBody.innerHTML=`${r.photo?`<img class="recipe-photo" src="${r.photo}" alt="">`:""}
      <div class="portion-control"><button id="minusPortion">−</button><strong>Voor ${portions} personen</strong><button id="plusPortion">+</button></div>
      <div class="recipe-view-actions"><button class="secondary-btn wide" type="button" onclick="editRecipe('${r.id}')">✏️ Recept bewerken</button></div>
      ${r.updatedAt?`<p class="meta">Laatst gewijzigd ${new Intl.DateTimeFormat("nl-NL",{day:"numeric",month:"long",year:"numeric",hour:"2-digit",minute:"2-digit"}).format(new Date(r.updatedAt))}${r.updatedBy?` door ${escapeHtml(r.updatedBy)}`:""}</p>`:""}
      <h3>Ingrediënten</h3><ul class="ingredient-list">${r.ingredients.map(rawIngredient=>{
        const i=normalizeIngredient(rawIngredient);
        const factor=portions/Math.max(1,Number(r.servings)||1);
        const amount=formatScaledAmount(i.amount,factor);
        const quantity=[amount,i.unit].filter(Boolean).join(" ");
        return `<li><input type="checkbox"><span>${quantity?`<strong>${quantity}</strong> `:""}${i.name}</span></li>`;
      }).join("")}</ul><h3>Bereiding</h3><ol class="steps">${r.steps.map(s=>`<li>${s}</li>`).join("")}</ol>`;
    minusPortion.onclick=()=>{if(portions>1){portions--;render();}}; plusPortion.onclick=()=>{portions++;render();};
  }; render(); recipeViewDialog.showModal();
};


function isAdmin(){ return (currentUser?.email || "").toLowerCase()===ADMIN_EMAIL; }

async function loadAdminSettings(){
  if(!db || !firebase.auth().currentUser) return;
  const uid=firebase.auth().currentUser.uid;
  try{
    const ref=db.doc(ADMIN_DOC);
    const snap=await ref.get();
    if(firebase.auth().currentUser?.uid!==uid)return;
    if(snap.exists){
      const remote=snap.data();
      const roster=cloudList(remote.familyMembers);
      if(roster){managedFamily=roster.map(p=>({...p}));data.family=managedFamily.map(p=>({...p}));}
      const accounts=Array.isArray(remote.accounts)?remote.accounts:[];
      const emailsFromAccounts=accounts
        .filter(a=>a && a.active!==false && a.email)
        .map(a=>String(a.email).trim().toLowerCase());
      const allowedEmails=Array.isArray(remote.allowedEmails)
        ? remote.allowedEmails.map(x=>String(x).trim().toLowerCase())
        : emailsFromAccounts;
      if(!allowedEmails.includes(ADMIN_EMAIL)) allowedEmails.push(ADMIN_EMAIL);
      adminSettings={allowedEmails:Array.from(new Set(allowedEmails)),accounts};
      // v1.3.14: oudere settings-documenten automatisch aanvullen vanuit accounts.
      // Daardoor blijven Firebase-regels en accountbeheer dezelfde bron gebruiken.
      const needsMigration=!Array.isArray(remote.allowedEmails)
        || adminSettings.allowedEmails.length!==remote.allowedEmails.length;
      if(isAdmin() && needsMigration){
        await ref.set(adminSettings,{merge:true});
      }
    }else if((firebase.auth().currentUser.email||"").toLowerCase()===ADMIN_EMAIL){
      await ref.set(adminSettings);
    }
    const mapped=adminSettings.accounts?.find(a=>(a.email||"").toLowerCase()===(firebase.auth().currentUser.email||"").toLowerCase());
    if(mapped && currentUser){ currentUser.displayName=mapped.name; }
    renderProfile();
    renderAccountManagement();
  }catch(err){ console.warn("Accountinstellingen laden mislukt",err); }
}

function stopManagedFamily(){
  if(managedFamilyUnsubscribe)managedFamilyUnsubscribe();
  managedFamilyUnsubscribe=null;managedFamily=null;
}
function subscribeManagedFamily(){
  if(managedFamilyUnsubscribe)managedFamilyUnsubscribe();
  if(!db||!currentUser)return;
  const uid=currentUser.uid;
  let active=true;
  const unsubscribe=db.doc(ADMIN_DOC).onSnapshot(snapshot=>{
    if(!active||currentUser?.uid!==uid)return;
    const remote=snapshot.data()||{};
    const roster=cloudList(remote.familyMembers);
    if(!roster)return;
    managedFamily=roster.map(p=>({...p}));
    data.family=managedFamily.map(p=>({...p}));
    if(Array.isArray(remote.accounts))adminSettings.accounts=remote.accounts;
    const mapped=adminSettings.accounts?.find(a=>normalizeEmail(a.email)===normalizeEmail(currentUser.email));
    if(mapped)currentUser.displayName=mapped.name;
    try{localStorage.setItem(KEY,JSON.stringify(data));}catch(_){}
    syncWishPurchases();renderAll();
  },()=>{if(active&&currentUser?.uid===uid)showSaveWarning("De familielijst kon niet worden bijgewerkt. Vernieuw de pagina.");});
  managedFamilyUnsubscribe=()=>{active=false;unsubscribe();};
}
async function saveAdminSettings(memberEmail=null){
  if(!db || !isAdmin()) throw new Error("Alleen de beheerder kan dit wijzigen.");
  adminSettings.allowedEmails=adminSettings.accounts.filter(a=>a.active!==false && a.email).map(a=>a.email.toLowerCase());
  if(!adminSettings.allowedEmails.includes(ADMIN_EMAIL)) adminSettings.allowedEmails.push(ADMIN_EMAIL);
  const payload={allowedEmails:adminSettings.allowedEmails,accounts:adminSettings.accounts};
  const ref=db.doc(ADMIN_DOC);
  if(memberEmail){
    await db.runTransaction(async transaction=>{
      const remote=(await transaction.get(ref)).data()||{};
      const roster=cloudList(remote.familyMembers);
      const fields={...payload};
      if(roster)fields.familyMembers=roster.map(p=>p.name===memberEmail.name?{...p,email:memberEmail.email}:p);
      transaction.set(ref,fields,{merge:true});
    });
  }else await ref.set(payload,{merge:true});
  renderAccountManagement();
}

function renderAccountManagement(){
  const adminVisible=isAdmin();
  document.querySelectorAll('.admin-only').forEach(el=>el.classList.toggle('visible',adminVisible));
  if(!window.inviteName || !window.accountList) return;
  if(window.addFamilyFromAdminBtn){addFamilyFromAdminBtn.classList.toggle("hidden",!adminVisible);addFamilyFromAdminBtn.disabled=!adminVisible;}
  const selected=inviteName.value;
  inviteName.innerHTML=data.family.map(p=>`<option value="${escapeHtml(p.name)}">${escapeHtml(p.name)}</option>`).join('');
  if(data.family.some(p=>p.name===selected))inviteName.value=selected;
  accountList.innerHTML=adminVisible ? (adminSettings.accounts||[]).map(a=>`<div class="account-row"><div><strong>${a.name}</strong><span>${a.email}</span><span class="status-invite">${a.active===false?'Toegang geblokkeerd':'Mag zelf een account maken'}</span></div><div class="account-actions">${a.email.toLowerCase()===ADMIN_EMAIL?'👑':`<button class="mini-btn" onclick="toggleAccountAccess('${a.email.replaceAll("'","\\'")}')">${a.active===false?'Activeren':'Blokkeren'}</button><button class="mini-btn" onclick="removeInvite('${a.email.replaceAll("'","\\'")}')">Verwijder</button>`}</div></div>`).join('') : '<p class="muted">Alleen Rinze kan accounts beheren.</p>';
}



window.openHouseholdEditor=id=>{
  if(!isAdmin()) return;

  const household=id ? data.households.find(h=>h.id===id) : null;
  householdEditId.value=household?.id || "";
  householdEditTitle.textContent=household ? "Huishouden bewerken" : "Huishouden toevoegen";
  householdEditName.value=household?.name || "";
  householdEditMessage.textContent="";

  householdMemberChecks.innerHTML=data.family.map(person=>`
    <label class="member-check">
      <input type="checkbox" value="${person.name}" ${household?.members?.includes(person.name)?"checked":""}>
      <span>${person.name}</span>
    </label>
  `).join("");

  deleteHouseholdBtn.classList.toggle("hidden",!household);
  householdEditDialog.showModal();
};

householdEditForm.onsubmit=e=>{
  e.preventDefault();
  if(!isAdmin()) return;

  const id=householdEditId.value;
  const name=householdEditName.value.trim();
  const members=[...householdMemberChecks.querySelectorAll('input[type="checkbox"]:checked')].map(x=>x.value);

  if(!name){
    householdEditMessage.textContent="Vul een naam in.";
    return;
  }
  if(!members.length){
    householdEditMessage.textContent="Kies minimaal één lid.";
    return;
  }
  if(data.households.some(h=>h.id!==id && h.name.toLowerCase()===name.toLowerCase())){
    householdEditMessage.textContent="Er bestaat al een huishouden met deze naam.";
    return;
  }

  if(id){
    const household=data.households.find(h=>h.id===id);
    if(!household) return;
    household.name=name;
    household.members=members;
  }else{
    data.households.push({
      id:crypto.randomUUID(),
      name,
      members
    });
  }

  householdEditDialog.close();
  saveData();
};

deleteHouseholdBtn.onclick=()=>{
  if(!isAdmin()) return;
  const id=householdEditId.value;
  const household=data.households.find(h=>h.id===id);
  if(!household) return;

  if(!confirm(`Huishouden "${household.name}" verwijderen? Weekmenu's, afspraken en boodschappen van dit huishouden worden ook verwijderd.`)){
    return;
  }

  data.households=data.households.filter(h=>h.id!==id);
  data.weekMenus=(data.weekMenus || []).filter(m=>m.householdId!==id);
  data.events=(data.events || []).filter(e=>e.householdId!==id);
  data.groceries=(data.groceries || []).filter(g=>g.householdId!==id);

  householdEditDialog.close();
  saveData();
};

window.openFamilyEditor=(name="")=>{
  if(!isAdmin())return;
  const member=name?data.family.find(p=>p.name===name):null;
  if(name&&!member)return;
  familyEditForm.reset();
  familyEditOriginalName.value=member?.name||"";
  familyEditName.value=member?.name||"";
  familyEditBirth.value=member?.birth||"";
  familyEditEmail.value=member?.email||"";
  familyEditTitle.textContent=member?"Familielid bewerken":"Familielid toevoegen";
  familyEditSaveBtn.textContent=member?"Wijzigingen opslaan":"Familielid toevoegen";
  familyEditMessage.textContent="";
  familyEditDialog.showModal();
};
if(window.addFamilyBtn)addFamilyBtn.onclick=()=>openFamilyEditor();
if(window.addFamilyFromAdminBtn)addFamilyFromAdminBtn.onclick=()=>openFamilyEditor();
familyList.addEventListener('click',event=>{const button=event.target.closest('[data-family-edit]');if(button)openFamilyEditor(button.dataset.familyEdit);});
familyEditForm.onsubmit=async e=>{
  e.preventDefault();
  if(!isAdmin()){familyEditMessage.textContent="Alleen Rinze kan familiegegevens aanpassen.";return;}
  if(familyEditSaveBtn.disabled)return;
  if(!db){familyEditMessage.textContent="Geen verbinding met Firebase. Probeer het opnieuw.";return;}
  const uid=currentUser.uid;
  const original=familyEditOriginalName.value;
  const input={name:familyEditName.value,birth:familyEditBirth.value,email:familyEditEmail.value};
  familyEditSaveBtn.disabled=true;familyEditMessage.textContent="Opslaan…";
  try{
    const saved=await FamilyRoster.save(db,input,original,data.family);
    if(currentUser?.uid!==uid)return;
    managedFamily=saved.family.map(p=>({...p}));data.family=managedFamily.map(p=>({...p}));
    if(saved.accounts)adminSettings.accounts=saved.accounts;
    const name=String(input.name).trim();
    if(original&&original!==name)data.households.forEach(h=>{h.members=h.members.map(m=>m===original?name:m);});
    saveData();
    if(!original){
      inviteName.value=name;inviteEmail.value=input.email.trim().toLowerCase();
      showSaveWarning(`${name} is toegevoegd. Je kunt nu bij Accountbeheer een uitnodiging klaarzetten.`);
    }
    familyEditDialog.close();
  }catch(error){
    familyEditMessage.textContent=error.code==='permission-denied'?"Alleen Rinze kan familiegegevens opslaan.":(error.message||"Opslaan mislukt. Probeer het opnieuw.");
  }finally{familyEditSaveBtn.disabled=false;}
};

window.toggleAccountAccess=async email=>{
  const a=adminSettings.accounts.find(x=>x.email===email); if(!a)return;
  a.active=a.active===false?true:false;
  try{await saveAdminSettings();}catch(e){alert(e.message);}
};
window.removeInvite=async email=>{
  if(!confirm('Uitnodiging verwijderen?'))return;
  adminSettings.accounts=adminSettings.accounts.filter(x=>x.email!==email);
  try{await saveAdminSettings();}catch(e){alert(e.message);}
};

inviteForm.onsubmit=async e=>{
  e.preventDefault();
  if(!isAdmin()){inviteMessage.textContent="Alleen Rinze kan familieleden uitnodigen.";return;}
  const name=inviteName.value, email=inviteEmail.value.trim().toLowerCase();
  inviteMessage.textContent='Uitnodiging opslaan…';
  const existing=adminSettings.accounts.find(a=>a.email.toLowerCase()===email);
  if(existing){ existing.name=name; existing.active=true; }
  else adminSettings.accounts.push({name,email,active:true});
  const member=data.family.find(p=>p.name===name); if(member) member.email=email;
  try{
    await saveAdminSettings({name,email});
    saveData();
    inviteMessage.textContent=`Klaar. Stuur ${name} nu de link van Hogeterpjes. ${name} kiest zelf een wachtwoord.`;
    inviteForm.reset();
  }catch(err){ inviteMessage.textContent=err.message; }
};

showSignupBtn.onclick=()=>{ signupMessage.textContent=''; signupDialog.showModal(); };
forgotPasswordBtn.onclick=async()=>{
  const email=loginEmail.value.trim();
  if(!email){ loginMessage.textContent='Vul eerst je e-mailadres in.'; return; }
  try{ await auth.sendPasswordResetEmail(email); loginMessage.textContent='Er is een e-mail verstuurd waarmee je zelf een nieuw wachtwoord kiest.'; }
  catch(err){ loginMessage.textContent='De resetmail kon niet worden verstuurd. Controleer het e-mailadres.'; }
};
signupForm.onsubmit=async e=>{
  e.preventDefault();
  const email=signupEmail.value.trim().toLowerCase(), p1=signupPassword.value, p2=signupPassword2.value;
  if(p1!==p2){ signupMessage.textContent='De wachtwoorden zijn niet hetzelfde.'; return; }
  signupMessage.textContent='Uitnodiging controleren…'; let result=null; signupVerificationInProgress=true;
  try{
    result=await auth.createUserWithEmailAndPassword(email,p1);
    const allowed=await verifyInvitedUser(result.user);
    if(!allowed){
      try{await result.user.delete();}catch(_){await auth.signOut();}
      signupVerificationInProgress=false;
      signupMessage.textContent='Je bent nog niet uitgenodigd voor deze familie. Vraag Rinze om jouw e-mailadres eerst bij Beheer toe te voegen.';
      return;
    }
    signupVerificationInProgress=false;
    signupDialog.close(); loginMessage.textContent='Account gemaakt. Je bent nu ingelogd.';
    showLoggedIn(provisionalProfile(result.user));
    loadAdminSettings().then(()=>loadUserProfile(result.user)).then(profile=>{if(auth.currentUser?.uid!==profile.uid)return;currentUser=profile;stopWishPurchases();syncWishPurchases();renderAll();});
  }catch(err){
    signupVerificationInProgress=false;
    if(result?.user){try{await result.user.delete();}catch(_){try{await auth.signOut();}catch(__){}}}
    const msgs={"auth/email-already-in-use":"Voor dit e-mailadres bestaat al een account. Log hiermee in.","auth/weak-password":"Kies een wachtwoord van minimaal 6 tekens.","auth/invalid-email":"Dit e-mailadres is niet geldig."};
    signupMessage.textContent=msgs[err.code]||'Account aanmaken lukt niet. Controleer of Rinze dit e-mailadres heeft uitgenodigd.';
  }
};

profilePhotoInput.onchange=()=>{
  const file=profilePhotoInput.files?.[0];
  if(!file) return;
  if(file.size>3*1024*1024){
    alert("Kies een foto kleiner dan 3 MB.");
    profilePhotoInput.value="";
    return;
  }
  const reader=new FileReader();
  reader.onload=()=>{
    const img=new Image();
    img.onload=()=>{
      const canvas=document.createElement("canvas");
      const size=320;
      canvas.width=size;
      canvas.height=size;
      const ctx=canvas.getContext("2d");
      const scale=Math.max(size/img.width,size/img.height);
      const w=img.width*scale,h=img.height*scale;
      ctx.drawImage(img,(size-w)/2,(size-h)/2,w,h);
      localStorage.setItem(PROFILE_PHOTO_KEY,canvas.toDataURL("image/jpeg",0.82));
      renderProfile();
    };
    img.src=reader.result;
  };
  reader.readAsDataURL(file);
};

removeProfilePhotoBtn.onclick=()=>{
  localStorage.removeItem(PROFILE_PHOTO_KEY);
  profilePhotoInput.value="";
  renderProfile();
};

themeBtn.onclick=()=>{document.body.classList.toggle("dark");localStorage.setItem("hogeterpjes-theme",document.body.classList.contains("dark")?"dark":"light");themeBtn.textContent=document.body.classList.contains("dark")?"☀️":"🌙";};
if(localStorage.getItem("hogeterpjes-theme")==="dark"){document.body.classList.add("dark");themeBtn.textContent="☀️";}
resetDataBtn.onclick=()=>{if(confirm("Standaardgegevens herstellen? Eigen recepten en wensen worden verwijderd.")){data=cloneDefaults();saveData();}};

profileBtn.onclick=()=>navigate("profiel");
logoutBtn.onclick=async()=>{
  stopManagedFamily();
  stopWishPurchases();
  if(auth){ await auth.signOut(); }
  if(cloudUnsubscribe){ cloudUnsubscribe(); cloudUnsubscribe=null; }
  if(vaultFilesUnsubscribe){ vaultFilesUnsubscribe(); vaultFilesUnsubscribe=null; }
  if(diaryUnsubscribe){ diaryUnsubscribe(); diaryUnsubscribe=null; }
  if(privateGiftIdeasUnsubscribe){ privateGiftIdeasUnsubscribe(); privateGiftIdeasUnsubscribe=null; }
  if(privateTodosUnsubscribe){ privateTodosUnsubscribe(); privateTodosUnsubscribe=null; }
  if(coupleIdeasUnsubscribe){ coupleIdeasUnsubscribe(); coupleIdeasUnsubscribe=null; }
  coupleIdeas={campings:[],books:[]};
  pendingBooksImport=null; if(window.booksImportDialog?.open)booksImportDialog.close(); if(window.bookDialog?.open)bookDialog.close();
  diaryEntries=[];
  privateGiftIdeas=[];
  privateTodos=[];
  cloudReady=false;
  currentUser=null;
  renderPrivateGiftIdeasPage();
  loginScreen.classList.remove("hidden");
  setSyncStatus("Nog niet ingelogd");
  renderProfile();
};

async function verifyInvitedUser(user){
  const email=(user?.email||"").trim().toLowerCase();
  if(email===ADMIN_EMAIL) return true;
  try{
    const snap=await db.doc(ADMIN_DOC).get();
    if(!snap.exists) return false;
    const settings=snap.data()||{};
    return (settings.accounts||[]).some(a=>a&&a.active!==false&&String(a.email||"").trim().toLowerCase()===email)
      || (settings.allowedEmails||[]).some(x=>String(x).trim().toLowerCase()===email);
  }catch(err){
    return false;
  }
}
function showLoggedIn(user){
  const firstOpen=!currentUser || currentUser.uid!==user.uid;
  if(currentUser?.uid!==user.uid){stopWishPurchases();stopManagedFamily();privateGiftIdeas=[];}
  currentUser=user;
  renderPrivateGiftIdeasPage();
  loginScreen.classList.add("hidden");
  loginMessage.textContent="";
  fillSelects();
  renderProfile();
  if(!accessibleHouseholds().some(h=>h.id===currentHousehold)) currentHousehold=accessibleHouseholds()[0]?.id || "";
  renderWishes();
  renderAgenda();
  renderWeekmenu();
  updateDiaryAccess();
  updateCalendarPreferenceUi();

  if(firstOpen){
    loadAdminSettings().finally(()=>{ if(auth.currentUser?.uid!==user.uid)return; subscribeManagedFamily(); subscribeToCloudData(); subscribeSharedCollections(); subscribePrivateGiftIdeas(); syncWishPurchases(); subscribePrivateTodos(); subscribeCoupleIdeas(); initVaultForCurrentUser(); initDiaryForCurrentUser(); });
  }
}

loginForm.onsubmit=async e=>{
  e.preventDefault();
  loginMessage.textContent="Bezig met inloggen…";

  if(!auth){
    loginMessage.textContent="Firebase kon niet worden gestart.";
    return;
  }

  try{
    const result=await withTimeout(
      auth.signInWithEmailAndPassword(
        loginEmail.value.trim(),
        loginPassword.value
      ),
      12000,
      "Firebase reageert niet op tijd"
    );

    loginMessage.textContent="Toegang controleren…";
  }catch(err){
    console.error("Firebase login error:", err.code, err.message);

    const messages={
      "auth/invalid-credential":"E-mailadres of wachtwoord is niet juist.",
      "auth/wrong-password":"Het wachtwoord is niet juist.",
      "auth/user-not-found":"Er bestaat geen account met dit e-mailadres.",
      "auth/invalid-email":"Dit is geen geldig e-mailadres.",
      "auth/user-disabled":"Dit account is uitgeschakeld.",
      "auth/too-many-requests":"Te vaak geprobeerd. Wacht even en probeer later opnieuw.",
      "auth/network-request-failed":"Geen goede internetverbinding. Probeer opnieuw.",
      "auth/unauthorized-domain":"Dit webadres is nog niet toegestaan in Firebase.",
    };

    loginMessage.textContent=
      messages[err.code] ||
      (err.message==="Firebase reageert niet op tijd"
        ? "Firebase reageert niet. Controleer internet en probeer opnieuw."
        : `Inloggen lukt niet (${err.code || "onbekende fout"}).`);
  }
};

async function loadUserProfile(user){
  const fallback=provisionalProfile(user);

  if(!db) return fallback;

  try{
    const ref=db.collection("profielen").doc(user.uid);
    const snap=await withTimeout(ref.get(),8000,"Profiel laden duurde te lang");

    if(snap.exists){
      return {uid:user.uid,email:user.email,...snap.data()};
    }

    const displayName=fallback.displayName;
    await withTimeout(ref.set({
      displayName,
      email:user.email || "",
      createdAt:firebase.firestore.FieldValue.serverTimestamp()
    }),8000,"Profiel opslaan duurde te lang");

    return {...fallback,displayName};
  }catch(err){
    console.warn("Profiel laden overgeslagen:",err);
    return fallback;
  }
}


// ===== Gezinskluis Rinze & Christa (v1.3.14) =====
const VAULT_ID="rinze-christa";
const VAULT_LIMIT_BYTES=5*1024*1024*1024;
const VAULT_MAX_FILE_BYTES=100*1024*1024;
const VAULT_CATEGORIES=[
  {name:"Documenten",icon:"📄",hint:"Algemene documenten"},
  {name:"Huis",icon:"🏠",hint:"Woning, energie en onderhoud"},
  {name:"Auto",icon:"🚗",hint:"APK, verzekering en onderhoud"},
  {name:"Caravan",icon:"🚐",hint:"Papieren en handleidingen"},
  {name:"Verzekeringen",icon:"🛡️",hint:"Polissen en correspondentie"},
  {name:"Garanties & bonnen",icon:"🧾",hint:"Aankoopbonnen en garanties"},
  {name:"Vakantie",icon:"✈️",hint:"Boekingen en reisdocumenten"},
  {name:"Overig",icon:"📂",hint:"Alles wat nergens anders past"}
];
let vaultFiles=[];
let vaultConfig=null;
let currentVaultCategory="";
let currentVaultSpecial="";
let selectedVaultUploadFiles=[];
let vaultReplaceId="";
let vaultAppendGroup="";
const VAULT_SUBFOLDERS={"Verzekeringen":["Verzekeringen/Univé","Verzekeringen/a.s.r."],"Verzekeringen/Univé":["Verzekeringen/Univé/Algemeen","Verzekeringen/Univé/Reisverzekering","Verzekeringen/Univé/Aansprakelijkheidsverzekering","Verzekeringen/Univé/Woonverzekering"],"Verzekeringen/a.s.r.":["Verzekeringen/a.s.r./Algemeen","Verzekeringen/a.s.r./Overlijdensrisicoverzekering","Verzekeringen/a.s.r./Spaarhypotheekverzekering"]};
let vaultFolders={};let vaultFoldersUnsubscribe=null;
const vaultBasePaths=()=>[...VAULT_CATEGORIES.map(c=>c.name),...Object.values(VAULT_SUBFOLDERS).flat()];
function vaultAllPaths(){return [...new Set([...vaultBasePaths(),...Object.keys(vaultFolders).filter(p=>!vaultFolders[p]?.deleted)])].sort((a,b)=>a.localeCompare(b,'nl'));}
function vaultChildren(path){return vaultAllPaths().filter(p=>vaultFolderParent(p)===path&&p!==path);}
function vaultFolderRef(path){return db.collection('vaults').doc(VAULT_ID).collection('folders').doc(encodeURIComponent(path));}
function vaultPathSafe(path){return path&&!path.split('/').some(s=>!s.trim()||s==='.'||s==='..')&&path.length<=350;}
function vaultFolderActions(path){return `<span class="vault-folder-actions"><button class="vault-small-btn" type="button" data-vault-action="note" data-vault-path="${encodeURIComponent(path)}">✎ Opmerking</button><button class="vault-small-btn" type="button" data-vault-action="menu" data-vault-path="${encodeURIComponent(path)}">⋯</button></span>`;}
function vaultFolderCard(path,root=false){const c=categoryInfo(path);const count=vaultActiveFilesInTree(path).length;const bytes=vaultActiveFilesInTree(path).reduce((n,f)=>n+(Number(f.size)||0),0);return `<div class="vault-folder-container"><button class="vault-folder-card" type="button" data-vault-open="${encodeURIComponent(path)}"><span class="vault-folder-icon">${root?c.icon:'📂'}</span><strong>${escapeHtml(vaultFolderLabel(path))}</strong><small>${count} ${count===1?'bestand':'bestanden'}${root?' · '+formatBytes(bytes):''}</small>${root?`<em>${escapeHtml(c.hint)}</em>`:''}</button>${vaultFolderActions(path)}</div>`;}
function vaultAsk(text,initial=''){const result=prompt(text,initial);return result===null?null:result.trim();}
async function vaultAddFolder(parent=''){if(!hasVaultAccess())return;const name=vaultAsk('Naam van de nieuwe map:');if(name===null)return;if(!name||name.includes('/')||name.length>100){alert('Gebruik een naam van 1 tot 100 tekens, zonder /.');return;}const path=parent?parent+'/'+name:name;if(!vaultPathSafe(path)||vaultAllPaths().some(p=>p.toLocaleLowerCase('nl')===path.toLocaleLowerCase('nl'))){alert('Deze map bestaat al of de naam is ongeldig.');return;}if(!confirm(`Map “${path}” toevoegen?`))return;try{await vaultFolderRef(path).set({path,note:'',createdBy:currentPersonName(),createdAt:firebase.firestore.FieldValue.serverTimestamp()});}catch(e){alert('Map toevoegen mislukt: '+e.message);}}
async function vaultNote(path){const existing=vaultFolders[path]?.note||'';const note=vaultAsk(`Opmerking bij “${path}” (maximaal 2000 tekens):`,existing);if(note===null||note===existing)return;if(note.length>2000){alert('Maximaal 2000 tekens.');return;}if(!confirm('Opmerking opslaan?'))return;try{await vaultFolderRef(path).set({path,note,updatedAt:firebase.firestore.FieldValue.serverTimestamp()},{merge:true});}catch(e){alert('Opmerking opslaan mislukt: '+e.message);}}
async function vaultRename(path){if(vaultBasePaths().includes(path)){alert('Deze standaardmap kan niet worden hernoemd. Je eigen mappen kun je wel wijzigen.');return;}const name=vaultAsk('Nieuwe naam voor de map:',vaultFolderLabel(path));if(name===null||name===vaultFolderLabel(path))return;if(!name||name.includes('/')||name.length>100){alert('Ongeldige mapnaam.');return;}const target=(vaultFolderParent(path)?vaultFolderParent(path)+'/':'')+name;const moving=vaultAllPaths().filter(p=>p===path||p.startsWith(path+'/'));if(vaultAllPaths().some(p=>p.toLowerCase()===target.toLowerCase()&&!moving.includes(p))){alert('Deze map bestaat al.');return;}if(!confirm(`Map “${path}” en eventuele inhoud verplaatsen naar “${target}”?`))return;try{const affected=vaultFiles.filter(f=>String(f.category||'')===path||String(f.category||'').startsWith(path+'/'));const batch=db.batch();for(const f of affected)batch.update(db.collection('vaults').doc(VAULT_ID).collection('files').doc(f.id),{category:target+f.category.slice(path.length)});for(const old of moving){const next=target+old.slice(path.length);batch.set(vaultFolderRef(next),{...vaultFolders[old],path:next,updatedAt:firebase.firestore.FieldValue.serverTimestamp()},{merge:true});if(!vaultBasePaths().includes(old))batch.delete(vaultFolderRef(old));else batch.set(vaultFolderRef(old),{path:old,deleted:true},{merge:true});}await batch.commit();if(currentVaultCategory===path||currentVaultCategory.startsWith(path+'/'))currentVaultCategory=target+currentVaultCategory.slice(path.length);renderVault();}catch(e){alert('Hernoemen mislukt: '+e.message);}}
async function vaultDeleteFolder(path){if(vaultBasePaths().includes(path)){alert('Standaardmappen zijn beschermd tegen verwijderen. Eigen mappen kun je wel verwijderen.');return;}if(vaultChildren(path).length||vaultFiles.some(f=>f.category===path||String(f.category||'').startsWith(path+'/'))){alert('Deze map bevat bestanden (ook archief/prullenbak) of submappen. Maak hem eerst helemaal leeg.');return;}if(!confirm(`Weet je zeker dat je map “${path}” wilt verwijderen?`))return;const typed=vaultAsk(`Typ exact de mapnaam “${vaultFolderLabel(path)}” om definitief te verwijderen:`);if(typed!==vaultFolderLabel(path)){if(typed!==null)alert('Mapnaam komt niet overeen.');return;}try{await vaultFolderRef(path).set({path,deleted:true,updatedAt:firebase.firestore.FieldValue.serverTimestamp()},{merge:true});if(currentVaultCategory===path)currentVaultCategory=vaultFolderParent(path);renderVault();}catch(e){alert('Map verwijderen mislukt: '+e.message);}}
async function vaultFolderMenu(path){const option=vaultAsk(`Map: ${path}\n1 = Submap toevoegen\n2 = Hernoemen\n3 = Verwijderen`);if(option==='1')await vaultAddFolder(path);else if(option==='2')await vaultRename(path);else if(option==='3')await vaultDeleteFolder(path);}
document.addEventListener('click',e=>{const btn=e.target.closest('[data-vault-action],[data-vault-open]');if(!btn)return;if(btn.dataset.vaultOpen){openVaultCategory(decodeURIComponent(btn.dataset.vaultOpen));return;}const path=decodeURIComponent(btn.dataset.vaultPath);if(btn.dataset.vaultAction==='note')vaultNote(path);else vaultFolderMenu(path);});

function vaultFolderLabel(path){return path.split("/").at(-1);}
function vaultFolderParent(path){return path.includes("/")?path.slice(0,path.lastIndexOf("/")):"";}
function vaultActiveFilesInTree(path){return vaultFiles.filter(f=>!f.deletedAt&&!f.archivedAt&&((f.category||"Overig")===path||String(f.category||"").startsWith(path+"/")));}


function coupleStatusLabel(status){ return status==="visited"?"✅ Geweest":status==="favorite"?"❤️ Favoriet":"💡 Idee"; }
function subscribeCoupleIdeas(){
  if(coupleIdeasUnsubscribe){ coupleIdeasUnsubscribe(); coupleIdeasUnsubscribe=null; }
  if(!db||!currentUser||!isVaultPerson()){ coupleIdeas={campings:[],books:[]}; renderCoupleIdeas(); return; }
  coupleIdeasUnsubscribe=db.doc(COUPLE_IDEAS_DOC).onSnapshot(snap=>{
    const value=snap.exists?(snap.data()||{}):{};
    coupleIdeas={campings:Array.isArray(value.campings)?value.campings:[],books:Array.isArray(value.books)?value.books:[]};
    renderCoupleIdeas();
  },err=>{ console.error("Privé ideeën laden mislukt",err); showSaveWarning("De privé ideeën konden niet worden geladen. Controleer de Firestore-regels van v1.3.45."); });
}
async function saveCoupleIdeas(){
  if(!db||!currentUser||!isVaultPerson()) throw new Error("Geen toegang");
  await db.doc(COUPLE_IDEAS_DOC).set({campings:coupleIdeas.campings||[],updatedAt:firebase.firestore.FieldValue.serverTimestamp(),updatedBy:currentPersonName()},{merge:true});
}
function renderCoupleIdeas(){
  const visible=isVaultPerson();
  if(window.coupleIdeasMenuBtn) coupleIdeasMenuBtn.classList.toggle("hidden",!visible);
  if(!window.campingList||!window.bookList) return;
  if(!visible){ campingList.innerHTML=""; renderBooks(); return; }
  const q=(window.campingSearch?.value||"").trim().toLowerCase();
  const camps=(coupleIdeas.campings||[]).filter(c=>[c.name,c.country,c.place,c.note].join(" ").toLowerCase().includes(q)).sort((a,b)=>(a.country||"").localeCompare(b.country||"","nl")||(a.name||"").localeCompare(b.name||"","nl"));
  let last=""; campingList.innerHTML=camps.length?camps.map(c=>{const country=c.country||"Overig";const head=country!==last?(last=country,`<h4 class="couple-country">${escapeHtml(country)}</h4>`):"";return `${head}<article class="couple-item"><div class="couple-item-head"><div><h4>${escapeHtml(c.name)}</h4><div class="meta">${c.place?`📍 ${escapeHtml(c.place)}`:""}</div></div><span class="couple-status">${coupleStatusLabel(c.status)}</span></div>${c.note?`<p>${escapeHtml(c.note).replaceAll("\n","<br>")}</p>`:""}${c.link?`<a href="${escapeHtml(c.link)}" target="_blank" rel="noopener">Website bekijken</a>`:""}<div class="couple-actions"><button class="secondary-btn" type="button" onclick="openCampingDialog('${c.id}')">Bewerken</button></div></article>`}).join(""):'<div class="muted">Nog geen campingideeën.</div>';
  renderBooks();
}
function openCampingDialog(id=""){
  if(!isVaultPerson()) return; const c=(coupleIdeas.campings||[]).find(x=>x.id===id);
  campingForm.reset(); campingEditId.value=c?.id||""; campingDialogTitle.textContent=c?"Camping bewerken":"Camping toevoegen"; campingName.value=c?.name||""; campingCountry.value=c?.country||""; campingPlace.value=c?.place||""; campingLink.value=c?.link||""; campingStatus.value=c?.status||"idea"; campingNote.value=c?.note||""; deleteCampingBtn.classList.toggle("hidden",!c); campingDialog.showModal();
}
function openBookDialog(id=""){
  if(!isVaultPerson()) return; const b=(coupleIdeas.books||[]).find(x=>x.id===id);
  bookForm.reset(); bookEditId.value=b?.id||""; bookDialogTitle.textContent=b?"Boek bewerken":"Boek toevoegen"; bookTitle.value=b?.title||""; bookAuthor.value=b?.author||""; bookNote.value=b?.note||""; bookRead.checked=!!b?.read; bookReader.value=b?.reader|| (b?'Samen':(['Christa','Rinze'].includes(currentPersonName())?currentPersonName():'Samen')); deleteBookBtn.classList.toggle("hidden",!b); bookDialog.showModal();
}


function normalizeEmail(value){ return String(value||"").trim().toLowerCase(); }
function isVaultPerson(){
  const name=(currentPersonName()||"").trim().toLowerCase();
  return isAdmin() || name==="rinze" || name==="christa";
}
function formatBytes(bytes){
  const n=Number(bytes)||0;
  if(n<1024) return `${n} B`;
  if(n<1024**2) return `${(n/1024).toLocaleString("nl-NL",{maximumFractionDigits:1})} KB`;
  if(n<1024**3) return `${(n/1024**2).toLocaleString("nl-NL",{maximumFractionDigits:2})} MB`;
  return `${(n/1024**3).toLocaleString("nl-NL",{minimumFractionDigits:2,maximumFractionDigits:2})} GB`;
}
function vaultIcon(file){
  const t=String(file.contentType||"");
  if(t.startsWith("image/")) return "🖼️";
  if(t.includes("pdf")) return "📕";
  if(t.includes("word")||t.includes("document")) return "📘";
  if(t.includes("sheet")||t.includes("excel")) return "📗";
  return "📄";
}
function categoryInfo(name){ return VAULT_CATEGORIES.find(c=>c.name===name)||VAULT_CATEGORIES.at(-1); }
async function ensureVaultConfig(){
  if(!db||!currentUser||!isAdmin()) return;
  const ref=db.collection("vaults").doc(VAULT_ID);
  const snap=await ref.get();
  const payload={name:"Kluis Rinze & Christa",members:["Rinze","Christa"],updatedAt:firebase.firestore.FieldValue.serverTimestamp()};
  if(!snap.exists) await ref.set({...payload,createdAt:firebase.firestore.FieldValue.serverTimestamp()});
  else await ref.set(payload,{merge:true});
}
async function initVaultForCurrentUser(){
  if(!db||!currentUser||!isVaultPerson()){
    vaultConfig=null;
    vaultFiles=[];
    renderVault();
    return;
  }

  // Toon de kluis direct. Een ontbrekende configuratie of nog niet gepubliceerde
  // Firebase-regel mag de tegelweergave en uploadknop niet meer blokkeren.
  vaultConfig={name:"Kluis Rinze & Christa"};
  vaultFiles=[];
  renderVault();

  try{
    await ensureVaultConfig();
    const configRef=db.collection("vaults").doc(VAULT_ID);
    if(vaultFoldersUnsubscribe) vaultFoldersUnsubscribe();
    vaultFoldersUnsubscribe=configRef.collection('folders').onSnapshot(q=>{vaultFolders={};q.docs.forEach(d=>{const f=d.data();if(f.path)vaultFolders[f.path]=f;});renderVault();},err=>console.error('Kluis mappen laden mislukt',err));
    if(vaultFilesUnsubscribe) vaultFilesUnsubscribe();
    vaultFilesUnsubscribe=configRef.collection("files").orderBy("createdAt","desc").onSnapshot(q=>{
      vaultFiles=q.docs.map(d=>({id:d.id,...d.data()}));
      if(window.vaultAccessMessage) vaultAccessMessage.classList.add("hidden");
      renderVault();
    },err=>{
      console.error("Kluisbestanden laden mislukt",err);
      vaultFiles=[];
      renderVault();
      if(window.vaultAccessMessage){
        vaultAccessMessage.innerHTML="⚠️ De mappen zijn klaar, maar Firebase weigert het laden van bestanden. Publiceer de meegeleverde Firestore- en Storage-regels. Je kunt de uploadknop alvast gebruiken; bij een weigering krijg je daar een duidelijke melding.";
        vaultAccessMessage.classList.remove("hidden");
      }
    });
  }catch(err){
    console.error("Kluis initialiseren mislukt",err);
    renderVault();
    if(window.vaultAccessMessage){
      vaultAccessMessage.innerHTML="⚠️ De kluis is geopend, maar de Firebase-verbinding is nog niet volledig. Publiceer de regels uit FIREBASE-STAPPEN.txt. De tegelweergave blijft wel beschikbaar.";
      vaultAccessMessage.classList.remove("hidden");
    }
  }
}
function hasVaultAccess(){ return !!(currentUser&&isVaultPerson()); }
function fillVaultCategories(){
  if(!window.vaultCategory)return;
  const selected=vaultCategory.value;
  const paths=vaultAllPaths();
  vaultCategory.innerHTML=paths.map(path=>`<option value="${escapeHtml(path)}">${'　'.repeat(path.split('/').length-1)}${escapeHtml(path)}</option>`).join('');
  if(paths.includes(selected))vaultCategory.value=selected;
}

function vaultRows(){
  const q=(vaultSearch.value||"").trim().toLowerCase();
  let rows=vaultFiles.slice();
  if(currentVaultSpecial==="trash") rows=rows.filter(f=>f.deletedAt);
  else if(currentVaultSpecial==="archive") rows=rows.filter(f=>!f.deletedAt&&f.archivedAt);
  else rows=rows.filter(f=>!f.deletedAt&&!f.archivedAt);
  if(currentVaultCategory) rows=rows.filter(f=>f.category===currentVaultCategory);
  if(currentVaultSpecial==="favorites") rows=rows.filter(f=>f.favorite);
  if(currentVaultSpecial==="recent") rows=rows.slice().sort((a,b)=>Number(b.createdAt?.seconds||0)-Number(a.createdAt?.seconds||0)).slice(0,20);
  if(q) rows=rows.filter(f=>[f.title,f.description,f.originalName,f.uploadedBy,f.category].join(" ").toLowerCase().includes(q));
  const sort=window.vaultSort?.value||"newest";
  const stamp=f=>Number((f.deletedAt||f.createdAt)?.seconds||0);
  if(sort==="oldest") rows.sort((a,b)=>stamp(a)-stamp(b));
  else if(sort==="name") rows.sort((a,b)=>String(a.title||a.originalName||"").localeCompare(String(b.title||b.originalName||""),"nl"));
  else if(sort==="size") rows.sort((a,b)=>(Number(b.size)||0)-(Number(a.size)||0));
  else rows.sort((a,b)=>stamp(b)-stamp(a));
  return rows;
}
function renderVaultFolders(){
  const folderCards=vaultChildren('').map(path=>vaultFolderCard(path,true)).join('');
  const activeFiles=vaultFiles.filter(f=>!f.deletedAt&&!f.archivedAt);
  const archiveCount=vaultFiles.filter(f=>!f.deletedAt&&f.archivedAt).length;
  const favoriteCount=activeFiles.filter(f=>f.favorite).length;
  const trashCount=vaultFiles.filter(f=>f.deletedAt).length;
  vaultFolderGrid.innerHTML=`
    <button class="vault-folder-card vault-special-card" type="button" onclick="openVaultSpecial('favorites')"><span class="vault-folder-icon">⭐</span><strong>Favorieten</strong><small>${favoriteCount} ${favoriteCount===1?"bestand":"bestanden"}</small><em>Snel terugvinden</em></button>
    <button class="vault-folder-card vault-special-card" type="button" onclick="openVaultSpecial('recent')"><span class="vault-folder-icon">🕒</span><strong>Recent</strong><small>Laatste 20 bestanden</small><em>Nieuw toegevoegd</em></button>
    ${folderCards}
    <button class="vault-folder-card vault-special-card" type="button" onclick="openVaultSpecial('archive')"><span class="vault-folder-icon">🗄️</span><strong>Archief</strong><small>${archiveCount} ${archiveCount===1?"bestand":"bestanden"}</small><em>Oude polissen en andere bewaarde documenten</em></button>
    <button class="vault-folder-card vault-trash-card" type="button" onclick="openVaultSpecial('trash')"><span class="vault-folder-icon">🗑️</span><strong>Prullenbak</strong><small>${trashCount} ${trashCount===1?"bestand":"bestanden"}</small><em>Herstellen of definitief verwijderen</em></button>`;
}
function formatVaultDate(value){
  const date=value?.toDate?value.toDate():value?new Date(value):null;
  if(!date||Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("nl-NL",{day:"numeric",month:"short",year:"numeric",hour:"2-digit",minute:"2-digit"}).format(date);
}
function renderVault(){
  if(!window.vaultMenuBtn) return;
  const visible=isVaultPerson();
  vaultMenuBtn.classList.toggle("hidden",!visible);
  if(window.coupleIdeasMenuBtn) coupleIdeasMenuBtn.classList.toggle("hidden",!visible);
  if(!visible){ if(document.querySelector('.page.active')?.dataset.page==="kluis") navigate("home"); return; }
  fillVaultCategories();
  const access=hasVaultAccess();
  vaultContent.classList.toggle("hidden",!access);
  vaultUploadBtn.classList.toggle("hidden",!access);
  if(!access){
    vaultAccessMessage.innerHTML="Je hebt geen toegang tot deze kluis.";
    vaultAccessMessage.classList.remove("hidden");
    return;
  }
  const total=vaultFiles.reduce((sum,f)=>sum+(Number(f.size)||0),0);
  const pct=Math.min(100,total/VAULT_LIMIT_BYTES*100);
  vaultStorageText.textContent=`${formatBytes(total)} / 5,00 GB`;
  vaultStoragePercent.textContent=`${pct.toLocaleString("nl-NL",{maximumFractionDigits:1})}% gebruikt`;
  vaultStorageRemaining.textContent=`${formatBytes(Math.max(0,VAULT_LIMIT_BYTES-total))} beschikbaar`;
  vaultStorageBar.style.width=`${pct}%`;
  vaultStorageBar.className=pct>=95?"danger":pct>=80?"warning":"";
  vaultStorageWarning.classList.toggle("hidden",pct<90);
  vaultStorageWarning.textContent=pct>=100?"De ingestelde limiet van 5,00 GB is bereikt. Verwijder eerst bestanden.":"Let op: de kluis is bijna vol.";

  const inFolder=!!currentVaultCategory||!!currentVaultSpecial||!!(vaultSearch.value||"").trim();
  const children=vaultChildren(currentVaultCategory);
  vaultFolderGrid.classList.toggle("hidden",inFolder&&!children.length);
  vaultHomeBtn.classList.toggle("hidden",!inFolder);
  vaultViewTitle.classList.toggle("hidden",!inFolder);
  if(!inFolder){
    vaultViewTitle.textContent="";
    renderVaultFolders();
    if(window.vaultAddFolderBtn)vaultAddFolderBtn.classList.remove('hidden');
    if(window.vaultFolderNoteBtn)vaultFolderNoteBtn.classList.add('hidden');
    vaultList.innerHTML="";
    return;
  }
  if(children.length){
    vaultFolderGrid.innerHTML=children.map(path=>vaultFolderCard(path)).join('');
  }
  const title=currentVaultCategory?`📂 ${currentVaultCategory}`:currentVaultSpecial==="favorites"?"⭐ Favorieten":currentVaultSpecial==="recent"?"🕒 Recent toegevoegd":currentVaultSpecial==="trash"?"🗑️ Prullenbak":currentVaultSpecial==="archive"?"🗄️ Archief":"🔎 Zoekresultaten";
  const rows=vaultRows();
  const treeCount=currentVaultCategory?vaultActiveFilesInTree(currentVaultCategory).length:rows.length;
  const countLabel=currentVaultCategory&&children.length?`${treeCount} ${treeCount===1?"bestand":"bestanden"} incl. submappen`:`${rows.length} gevonden`;
  vaultViewTitle.innerHTML=`<strong>${escapeHtml(title)}</strong><span>${countLabel}</span>`;
  if(window.vaultAddFolderBtn){vaultAddFolderBtn.classList.toggle('hidden',!!currentVaultSpecial||!!vaultSearch.value.trim());}
  if(window.vaultFolderNoteBtn){vaultFolderNoteBtn.classList.toggle('hidden',!currentVaultCategory);vaultFolderNoteBtn.textContent=vaultFolders[currentVaultCategory]?.note?'✎ Opmerking ●':'✎ Opmerking';}
  const seenGroups=new Set();
  const displayRows=rows.filter(f=>{const key=f.photoGroupId;if(!key)return true;if(seenGroups.has(key))return false;seenGroups.add(key);return true;});
  vaultList.innerHTML=displayRows.length?displayRows.map(f=>{
    const group=f.photoGroupId?vaultFiles.filter(x=>x.photoGroupId===f.photoGroupId&&!x.deletedAt&&!x.archivedAt):[];
    const gallery=group.length?`<div class="vault-gallery">${group.map(x=>`<div><button type="button" onclick="openVaultFile('${x.id}')"><img data-vault-gallery="${x.id}" alt="Foto"></button><button class="vault-small-btn" type="button" onclick="removeVaultPhoto('${x.id}')">Foto verwijderen</button></div>`).join('')}</div><button class="secondary-btn" type="button" onclick="addVaultPhotos('${f.photoGroupId}')">+ Foto’s toevoegen</button>`:String(f.contentType||'').startsWith('image/')&&!f.deletedAt&&!f.archivedAt?`<button class="secondary-btn" type="button" onclick="addVaultPhotos('${f.id}')">+ Foto’s toevoegen</button>`:'';
    const isTrash=!!f.deletedAt;
    const imagePreview=String(f.contentType||"").startsWith("image/")&&!isTrash
      ? `<div class="vault-thumb-wrap"><div class="vault-thumb-placeholder">🖼️</div><img class="vault-thumb" data-vault-thumb="${f.id}" alt=""></div>`:"";
    const isArchived=!!f.archivedAt;
    const actions=isTrash
      ? `<button class="secondary-btn" onclick="restoreVaultFile('${f.id}')">Herstellen</button><button class="secondary-btn danger-mini" onclick="purgeVaultFile('${f.id}')">Definitief verwijderen</button>`
      : `<button class="secondary-btn" onclick="openVaultFile('${f.id}')">Openen</button><button class="secondary-btn" onclick="downloadVaultFile('${f.id}')">Download</button>${!isArchived?`<button class="secondary-btn" onclick="newVaultVersion('${f.id}')">Nieuwe versie</button>`:""}<button class="secondary-btn" onclick="${isArchived?"restoreArchivedVaultFile":"archiveVaultFile"}('${f.id}')">${isArchived?"Terugzetten":"Archiveren"}</button><button class="secondary-btn danger-mini" onclick="deleteVaultFile('${f.id}')">Naar prullenbak</button>`;
    return `<article class="item-card vault-file-card ${isTrash?"is-trash":""}">
      ${group.length?"":imagePreview}
      ${gallery}
      <div class="vault-file-head"><div><span class="vault-icon">${vaultIcon(f)}</span><h3>${f.favorite&&!isTrash?"⭐ ":""}${escapeHtml(f.title||f.originalName)}</h3><div class="meta">${escapeHtml(f.category||"Overig")}${isArchived?" · 🗄️ Gearchiveerd":""} · ${formatBytes(f.size)}${f.uploadedBy?` · door ${escapeHtml(f.uploadedBy)}`:""}${formatVaultDate(isTrash?f.deletedAt:f.createdAt)?` · ${isTrash?"verwijderd ":""}${formatVaultDate(isTrash?f.deletedAt:f.createdAt)}`:""}</div></div>${isTrash?"":`<button class="mini-btn" onclick="toggleVaultFavorite('${f.id}')">${f.favorite?"★":"☆"}</button>`}</div>
      ${f.description?`<p>${escapeHtml(f.description)}</p>`:""}<div class="meta">Bestand: ${escapeHtml(f.originalName||"")}</div>
      <div class="vault-file-actions">${actions}</div>
    </article>`;
  }).join(""):(children.length?'<div class="card muted">De bestanden staan in de submappen hierboven.</div>':'<div class="card muted">Nog geen bestanden gevonden.</div>');
  hydrateVaultThumbnails(rows);hydrateVaultGallery(rows);
}
window.openVaultCategory=name=>{currentVaultCategory=name;currentVaultSpecial="";vaultSearch.value="";renderVault();};
window.openVaultSpecial=type=>{currentVaultCategory="";currentVaultSpecial=type;vaultSearch.value="";renderVault();};
function resetVaultView(){currentVaultCategory="";currentVaultSpecial="";vaultSearch.value="";renderVault();}
function safeFileName(name){ return String(name||"bestand").replace(/[^a-zA-Z0-9._-]+/g,"_").slice(-120); }
async function getVaultDownloadUrl(file){ if(!storage||!file?.storagePath) throw new Error("Bestandspad ontbreekt."); return storage.ref(file.storagePath).getDownloadURL(); }
window.openVaultFile=async id=>{ try{const f=vaultFiles.find(x=>x.id===id);const url=await getVaultDownloadUrl(f);window.open(url,"_blank","noopener");}catch(e){alert("Bestand openen mislukt: "+e.message);} };
window.downloadVaultFile=async id=>{ try{const f=vaultFiles.find(x=>x.id===id);const url=await getVaultDownloadUrl(f);const a=document.createElement("a");a.href=url;a.target="_blank";a.rel="noopener";a.download=f.originalName||"bestand";a.click();}catch(e){alert("Downloaden mislukt: "+e.message);} };
window.toggleVaultFavorite=async id=>{ try{const f=vaultFiles.find(x=>x.id===id);await db.collection("vaults").doc(VAULT_ID).collection("files").doc(id).update({favorite:!f.favorite,updatedAt:firebase.firestore.FieldValue.serverTimestamp()});}catch(e){alert("Favoriet wijzigen mislukt: "+e.message);} };
window.archiveVaultFile=async id=>{
  const f=vaultFiles.find(x=>x.id===id);
  if(!f||f.deletedAt||f.archivedAt) return;
  if(!confirm(`“${f.title||f.originalName}” naar het archief verplaatsen? Het bestand blijft bewaard.`)) return;
  try{await db.collection("vaults").doc(VAULT_ID).collection("files").doc(id).update({archivedAt:firebase.firestore.FieldValue.serverTimestamp(),updatedAt:firebase.firestore.FieldValue.serverTimestamp()});}
  catch(e){alert("Archiveren mislukt: "+e.message);}
};
window.restoreArchivedVaultFile=async id=>{
  const f=vaultFiles.find(x=>x.id===id);
  if(!f||!f.archivedAt) return;
  try{await db.collection("vaults").doc(VAULT_ID).collection("files").doc(id).update({archivedAt:firebase.firestore.FieldValue.delete(),updatedAt:firebase.firestore.FieldValue.serverTimestamp()});}
  catch(e){alert("Terugzetten mislukt: "+e.message);}
};
window.deleteVaultFile=async id=>{
  const f=vaultFiles.find(x=>x.id===id);
  if(!f||!confirm(`“${f.title||f.originalName}” naar de prullenbak verplaatsen?`)) return;
  try{await db.collection("vaults").doc(VAULT_ID).collection("files").doc(id).update({deletedAt:firebase.firestore.FieldValue.serverTimestamp(),deletedBy:currentPersonName(),updatedAt:firebase.firestore.FieldValue.serverTimestamp()});}
  catch(e){alert("Verplaatsen naar prullenbak mislukt: "+e.message);}
};
window.restoreVaultFile=async id=>{
  try{await db.collection("vaults").doc(VAULT_ID).collection("files").doc(id).update({deletedAt:firebase.firestore.FieldValue.delete(),deletedBy:firebase.firestore.FieldValue.delete(),updatedAt:firebase.firestore.FieldValue.serverTimestamp()});}
  catch(e){alert("Herstellen mislukt: "+e.message);}
};
window.purgeVaultFile=async id=>{
  const f=vaultFiles.find(x=>x.id===id);
  if(!f||!confirm(`“${f.title||f.originalName}” definitief verwijderen? Dit kan niet ongedaan worden gemaakt.`)) return;
  try{await storage.ref(f.storagePath).delete();await db.collection("vaults").doc(VAULT_ID).collection("files").doc(id).delete();}
  catch(e){alert("Definitief verwijderen mislukt: "+e.message);}
};
async function hydrateVaultThumbnails(rows){
  const images=rows.filter(f=>!f.deletedAt&&String(f.contentType||"").startsWith("image/"));
  await Promise.all(images.map(async f=>{
    const img=document.querySelector(`[data-vault-thumb="${CSS.escape(f.id)}"]`);
    if(!img||img.src) return;
    try{img.src=await getVaultDownloadUrl(f);img.onload=()=>img.closest(".vault-thumb-wrap")?.classList.add("loaded");}
    catch(_){ }
  }));
}


window.addVaultPhotos=id=>{const f=vaultFiles.find(x=>(x.photoGroupId||x.id)===id);if(f)openVaultUpload(f.category||'Documenten','',id);};
window.removeVaultPhoto=async id=>{const f=vaultFiles.find(x=>x.id===id);if(!f||!confirm(`Foto “${f.originalName}” naar de prullenbak verplaatsen?`))return;try{await db.collection('vaults').doc(VAULT_ID).collection('files').doc(id).update({deletedAt:firebase.firestore.FieldValue.serverTimestamp(),deletedBy:currentPersonName()});}catch(e){alert('Foto verwijderen mislukt: '+e.message);}};
async function hydrateVaultGallery(rows){const ids=new Set(rows.map(f=>f.photoGroupId).filter(Boolean));const pictures=vaultFiles.filter(f=>ids.has(f.photoGroupId)&&!f.deletedAt&&!f.archivedAt);await Promise.all(pictures.map(async f=>{const img=document.querySelector(`[data-vault-gallery="${CSS.escape(f.id)}"]`);if(img)try{img.src=await getVaultDownloadUrl(f);}catch(_){}}));}
function setSelectedVaultFiles(files){
  selectedVaultUploadFiles=Array.from(files||[]);
  const count=selectedVaultUploadFiles.length;
  vaultChosenFile.textContent=count===0?"Nog geen bestand gekozen.":count===1?`${selectedVaultUploadFiles[0].name} · ${formatBytes(selectedVaultUploadFiles[0].size)}`:`${count} bestanden gekozen · ${formatBytes(selectedVaultUploadFiles.reduce((n,f)=>n+f.size,0))}`;
  vaultTitle.required=count<=1;
  if(count===1&&!vaultTitle.value) vaultTitle.value=selectedVaultUploadFiles[0].name.replace(/\.[^.]+$/," ").trim();
  if(count>1){vaultTitle.placeholder="Leeg laten: bestandsnamen gebruiken";vaultTitle.required=false;}
  else vaultTitle.placeholder="";
}
function openVaultUpload(category="",replaceId="",appendGroup=""){
  vaultAppendGroup=appendGroup;
  vaultUploadForm.reset();vaultReplaceId=replaceId;setSelectedVaultFiles([]);
  vaultFileInput.value="";vaultCameraInput.value="";
  vaultUploadMessage.textContent="";fillVaultCategories();
  if(category) vaultCategory.value=category;
  if(appendGroup){const old=vaultFiles.find(f=>(f.photoGroupId||f.id)===appendGroup);if(old){vaultTitle.value=old.title||"";vaultCategory.value=old.category||"Documenten";}vaultPhotoGroup.checked=true;}
  if(replaceId){
    const old=vaultFiles.find(f=>f.id===replaceId);
    if(old){vaultTitle.value=old.title||old.originalName||"";vaultDescription.value=old.description||"";vaultCategory.value=old.category||"Documenten";}
  }
  document.getElementById("vaultReplaceNotice").textContent=appendGroup?"Extra foto’s toevoegen aan dit document.":replaceId?"Nieuwe versie: de vorige polis wordt na succesvol uploaden automatisch gearchiveerd.":"";
  vaultUploadDialog.showModal();
}
if(window.vaultAddFolderBtn)vaultAddFolderBtn.onclick=()=>vaultAddFolder(currentVaultCategory);
if(window.vaultFolderNoteBtn)vaultFolderNoteBtn.onclick=()=>vaultNote(currentVaultCategory);
if(window.vaultUploadBtn) vaultUploadBtn.onclick=()=>openVaultUpload(currentVaultCategory||"Documenten");
window.newVaultVersion=id=>{const old=vaultFiles.find(f=>f.id===id);if(old&&!old.deletedAt&&!old.archivedAt)openVaultUpload(old.category||"Documenten",id);};
if(window.vaultFileInput) vaultFileInput.onchange=()=>{if(vaultFileInput.files?.length){vaultCameraInput.value="";setSelectedVaultFiles(vaultFileInput.files);}};
if(window.vaultCameraInput) vaultCameraInput.onchange=()=>{if(vaultCameraInput.files?.length){vaultFileInput.value="";setSelectedVaultFiles(vaultCameraInput.files);}};
if(window.vaultSearch) vaultSearch.oninput=()=>{if(vaultSearch.value.trim()){currentVaultCategory="";currentVaultSpecial="";}renderVault();};
if(window.vaultSort) vaultSort.onchange=renderVault;
if(window.vaultHomeBtn) vaultHomeBtn.onclick=()=>{if(currentVaultCategory){currentVaultCategory=vaultFolderParent(currentVaultCategory);renderVault();}else resetVaultView();};
if(window.vaultUploadForm) vaultUploadForm.onsubmit=async e=>{
  e.preventDefault();
  const files=selectedVaultUploadFiles;
  if(!files.length){vaultUploadMessage.textContent="Kies eerst één of meer bestanden of maak een foto.";return;}
  if(vaultAppendGroup&&files.some(f=>!f.type.startsWith("image/"))){vaultUploadMessage.textContent="Kies alleen foto’s.";return;}
  if(vaultReplaceId&&files.length!==1){vaultUploadMessage.textContent="Kies één bestand voor een nieuwe versie.";return;}
  const used=vaultFiles.reduce((sum,f)=>sum+(Number(f.size)||0),0);
  if(files.some(f=>f.size>VAULT_MAX_FILE_BYTES)){vaultUploadMessage.textContent="Elk bestand mag maximaal 100 MB zijn.";return;}
  if(used+files.reduce((n,f)=>n+f.size,0)>VAULT_LIMIT_BYTES){vaultUploadMessage.textContent="De geselecteerde bestanden passen niet binnen de ingestelde limiet van 5 GB.";return;}
  vaultUploadSubmit.disabled=true;
  let completed=0;let failed=0;
  const folder=vaultCategory.value;
  const grouped=!!vaultAppendGroup||(!!vaultPhotoGroup.checked&&files.every(f=>f.type.startsWith('image/')));
  const groupId=vaultAppendGroup||(grouped?db.collection('vaults').doc(VAULT_ID).collection('files').doc().id:'');
  for(const file of files){
    const ref=db.collection("vaults").doc(VAULT_ID).collection("files").doc();
    const storagePath=`vaults/${VAULT_ID}/${ref.id}/${safeFileName(file.name)}`;
    vaultUploadMessage.textContent=`Uploaden ${completed+failed+1} van ${files.length}: ${file.name}`;
    try{
      await storage.ref(storagePath).put(file,{contentType:file.type||"application/octet-stream",customMetadata:{vaultId:VAULT_ID,documentId:ref.id}});
      await ref.set({...(grouped?{photoGroupId:groupId}:{}),title:grouped?(vaultTitle.value.trim()||"Fotoalbum"):files.length===1?(vaultTitle.value.trim()||file.name):file.name.replace(/\.[^.]+$/," ").trim(),description:vaultDescription.value.trim(),category:folder,originalName:file.name,storagePath,size:file.size,contentType:file.type||"application/octet-stream",favorite:vaultFavorite.checked,deletedAt:null,uploadedBy:currentPersonName(),uploadedByEmail:normalizeEmail(currentUser.email),createdAt:firebase.firestore.FieldValue.serverTimestamp(),updatedAt:firebase.firestore.FieldValue.serverTimestamp(),...(vaultReplaceId?{previousVersionId:vaultReplaceId}:{})});
      completed++;
      if(vaultReplaceId){
        try{await db.collection("vaults").doc(VAULT_ID).collection("files").doc(vaultReplaceId).update({archivedAt:firebase.firestore.FieldValue.serverTimestamp(),updatedAt:firebase.firestore.FieldValue.serverTimestamp()});}
        catch(archiveErr){vaultUploadMessage.textContent="Nieuwe polis opgeslagen, maar oude polis niet automatisch gearchiveerd: "+archiveErr.message;vaultUploadSubmit.disabled=false;return;}
      }
    }catch(err){
      failed++;console.error("Kluisupload mislukt",err);
      try{await storage.ref(storagePath).delete();}catch(_){}
      vaultUploadMessage.textContent=`${completed} gelukt, ${failed} mislukt. ${err.message||"Upload geweigerd"}`;
    }
  }
  vaultUploadSubmit.disabled=false;
  if(failed){vaultUploadMessage.textContent=`${completed} bestand(en) opgeslagen, ${failed} mislukt. Probeer de mislukte bestanden opnieuw.`;return;}
  if(vaultAppendGroup){const original=vaultFiles.find(f=>f.id===vaultAppendGroup&&!f.photoGroupId);if(original)try{await db.collection('vaults').doc(VAULT_ID).collection('files').doc(original.id).update({photoGroupId:vaultAppendGroup});}catch(e){alert('Foto’s opgeslagen, maar koppelen van de oorspronkelijke foto is mislukt: '+e.message);}}
  vaultAppendGroup="";vaultUploadDialog.close();currentVaultCategory=folder;currentVaultSpecial="";renderVault();
};


function diaryCollection(){
  return db && currentUser && isDiaryOwner() ? db.collection("diaries").doc(currentUser.uid).collection("entries") : null;
}
function diaryDateLabel(value){
  if(!value) return "";
  return new Intl.DateTimeFormat("nl-NL",{day:"numeric",month:"long",year:"numeric"}).format(new Date(value+"T12:00:00"));
}
function diaryPhotoPaths(entry){
  if(Array.isArray(entry?.photoPaths)) return entry.photoPaths.filter(Boolean);
  return entry?.photoPath ? [entry.photoPath] : [];
}
function cleanupDiaryPreviewUrls(){
  diaryPreviewObjectUrls.forEach(url=>URL.revokeObjectURL(url));
  diaryPreviewObjectUrls=[];
}
function renderDiaryPhotoEditor(){
  if(!window.diaryPhotoPreview) return;
  cleanupDiaryPreviewUrls();
  const existing=diaryExistingPhotoPaths.map((path,index)=>({kind:"existing",path,index}));
  const added=selectedDiaryPhotos.map((file,index)=>({kind:"new",file,index}));
  const items=[...existing,...added];
  diaryPhotoPreview.innerHTML=items.length?items.map(item=>{
    if(item.kind==="existing") return `<div class="diary-edit-photo"><div class="diary-edit-photo-image" data-existing-diary-photo="${escapeHtml(item.path)}">🖼️</div><button type="button" onclick="removeExistingDiaryPhoto(${item.index})" aria-label="Foto verwijderen">✕</button></div>`;
    const url=URL.createObjectURL(item.file); diaryPreviewObjectUrls.push(url);
    return `<div class="diary-edit-photo"><img src="${url}" alt="Voorbeeld"><button type="button" onclick="removeNewDiaryPhoto(${item.index})" aria-label="Foto verwijderen">✕</button><small>${escapeHtml(item.file.name)} · ${formatBytes(item.file.size)}</small></div>`;
  }).join(""):`<p class="muted">Nog geen foto's toegevoegd.</p>`;
  document.querySelectorAll("[data-existing-diary-photo]").forEach(async el=>{try{const url=await storage.ref(el.dataset.existingDiaryPhoto).getDownloadURL();el.innerHTML=`<img src="${url}" alt="Bestaande foto">`;}catch(_){el.textContent="Foto niet beschikbaar";}});
  diaryPhotoInfo.textContent=`${items.length} ${items.length===1?"foto":"foto's"} toegevoegd`;
}
window.removeExistingDiaryPhoto=index=>{diaryExistingPhotoPaths.splice(index,1);renderDiaryPhotoEditor();};
window.removeNewDiaryPhoto=index=>{selectedDiaryPhotos.splice(index,1);renderDiaryPhotoEditor();};
function addDiarySelectedFiles(fileList){
  const files=Array.from(fileList||[]).filter(f=>f.type.startsWith("image/"));
  const tooLarge=files.find(f=>f.size>10*1024*1024);
  if(tooLarge){diaryMessage.textContent=`${tooLarge.name} is groter dan 10 MB.`;return;}
  selectedDiaryPhotos.push(...files); renderDiaryPhotoEditor();
}
function renderDiary(){
  if(!window.diaryList) return;
  if(!currentUser){ diaryList.innerHTML='<div class="card muted">Log in om het dagboek te openen.</div>'; return; }
  if(!isDiaryOwner()){ diaryList.innerHTML='<div class="card muted">Het dagboek is alleen beschikbaar voor Rinze.</div>'; return; }
  const q=(diarySearch?.value||"").trim().toLowerCase();
  const sort=diarySort?.value||"newest";
  let rows=diaryEntries.filter(x=>!q||`${x.title||""} ${x.text||""}`.toLowerCase().includes(q));
  rows=rows.slice().sort((a,b)=>{
    if(sort==="oldest") return String(a.date||a.createdAt||"").localeCompare(String(b.date||b.createdAt||""));
    if(sort==="name") return String(a.title||"").localeCompare(String(b.title||""),"nl",{sensitivity:"base"});
    if(sort==="favorites") return Number(b.favorite)-Number(a.favorite)||String(b.date||"").localeCompare(String(a.date||""));
    return String(b.date||b.createdAt||"").localeCompare(String(a.date||a.createdAt||""));
  });
  diaryList.innerHTML=rows.length?rows.map(x=>{
    const paths=diaryPhotoPaths(x);
    return `<article class="item-card diary-card diary-timeline-card">
      <div class="diary-date-badge"><span>${new Intl.DateTimeFormat("nl-NL",{day:"2-digit"}).format(new Date((x.date||new Date().toISOString().slice(0,10))+"T12:00:00"))}</span><small>${new Intl.DateTimeFormat("nl-NL",{month:"short",year:"numeric"}).format(new Date((x.date||new Date().toISOString().slice(0,10))+"T12:00:00"))}</small></div>
      <div class="diary-card-content">
        <div class="diary-card-head"><div><h3>${x.favorite?"⭐ ":""}${escapeHtml(x.title||"Zonder titel")}</h3><div class="meta">${diaryDateLabel(x.date)}${paths.length?` · 📷 ${paths.length}`:""}</div></div><button class="mini-btn" onclick="editDiaryEntry('${x.id}')">Bewerken</button></div>
        ${paths.length?`<div class="diary-gallery">${paths.map((path,i)=>`<button type="button" class="diary-gallery-item" data-diary-photo="${escapeHtml(path)}" data-diary-title="${escapeHtml(x.title||"Dagboekfoto")}" data-diary-index="${i}"><span>🖼️</span></button>`).join("")}</div>`:""}
        <p class="diary-preview">${escapeHtml(x.text||"").replaceAll("\n","<br>")}</p>
      </div>
    </article>`;
  }).join(""):'<div class="card muted">Nog geen dagboeknotities. Tik op <strong>+ Notitie</strong> om te beginnen.</div>';
  document.querySelectorAll("[data-diary-photo]").forEach(async el=>{try{const url=await storage.ref(el.dataset.diaryPhoto).getDownloadURL();el.innerHTML=`<img src="${url}" alt="${escapeHtml(el.dataset.diaryTitle)}">`;el.onclick=()=>openDiaryLightbox(url,el.dataset.diaryTitle);}catch(_){el.remove();}});
}
function openDiaryLightbox(url,title="Dagboekfoto"){
  diaryLightboxImage.src=url; diaryLightboxImage.alt=title; diaryLightboxTitle.textContent=title; diaryLightbox.showModal();
}
function initDiaryForCurrentUser(){
  if(diaryUnsubscribe){diaryUnsubscribe();diaryUnsubscribe=null;}
  diaryEntries=[]; renderDiary();
  updateDiaryAccess();
  const col=diaryCollection(); if(!col) return;
  diaryUnsubscribe=col.onSnapshot(snap=>{
    diaryEntries=snap.docs.map(d=>({id:d.id,...d.data(),createdAt:d.data().createdAt?.toDate?.()?.toISOString?.()||d.data().createdAt||""}));
    renderDiary();
    renderHome();
  },err=>{console.error(err);diaryList.innerHTML='<div class="card muted">Dagboek kon niet worden geladen. Controleer de Firebase-regels.</div>';});
}
function openDiaryDialog(entry=null){
  if(!isDiaryOwner()){ alert("Het dagboek is alleen beschikbaar voor Rinze."); return; }
  diaryForm.reset(); selectedDiaryPhotos=[]; diaryExistingPhotoPaths=diaryPhotoPaths(entry); diaryPhotoCameraInput.value=""; diaryPhotoGalleryInput.value=""; diaryMessage.textContent="";
  diaryEditId.value=entry?.id||""; diaryDialogTitle.textContent=entry?"Dagboeknotitie bewerken":"Nieuwe dagboeknotitie";
  diaryTitle.value=entry?.title||""; diaryDate.value=entry?.date||new Date().toISOString().slice(0,10); diaryText.value=entry?.text||""; diaryFavorite.checked=!!entry?.favorite;
  renderDiaryPhotoEditor();
  diaryDeleteBtn.classList.toggle("hidden",!entry); diaryDialog.showModal();
}
window.editDiaryEntry=id=>openDiaryDialog(diaryEntries.find(x=>x.id===id));
if(window.addDiaryBtn) addDiaryBtn.onclick=()=>openDiaryDialog();
if(window.diarySearch) diarySearch.oninput=renderDiary;
if(window.diarySort) diarySort.onchange=renderDiary;
if(window.diaryPhotoCameraInput) diaryPhotoCameraInput.onchange=()=>addDiarySelectedFiles(diaryPhotoCameraInput.files);
if(window.diaryPhotoGalleryInput) diaryPhotoGalleryInput.onchange=()=>addDiarySelectedFiles(diaryPhotoGalleryInput.files);
if(window.diaryForm) diaryForm.onsubmit=async e=>{
  e.preventDefault(); if(!currentUser||!db||!isDiaryOwner()){ diaryMessage.textContent="Alleen Rinze kan het dagboek gebruiken."; return; }
  const id=diaryEditId.value||diaryCollection().doc().id; const existing=diaryEntries.find(x=>x.id===id); let photoPaths=[...diaryExistingPhotoPaths];
  diarySaveBtn.disabled=true; diaryMessage.textContent="Opslaan…";
  try{
    for(let i=0;i<selectedDiaryPhotos.length;i++){
      const file=selectedDiaryPhotos[i];
      const path=`diaries/${currentUser.uid}/${id}/${Date.now()}-${i}-${safeFileName(file.name)}`;
      await storage.ref(path).put(file,{contentType:file.type||"image/jpeg"}); photoPaths.push(path);
    }
    const removed=diaryPhotoPaths(existing).filter(path=>!diaryExistingPhotoPaths.includes(path));
    await Promise.all(removed.map(async path=>{try{await storage.ref(path).delete();}catch(_){}}));
    await diaryCollection().doc(id).set({title:diaryTitle.value.trim(),date:diaryDate.value,text:diaryText.value.trim(),favorite:diaryFavorite.checked,photoPaths,photoPath:firebase.firestore.FieldValue.delete(),updatedAt:firebase.firestore.FieldValue.serverTimestamp(),createdAt:existing?.createdAt||firebase.firestore.FieldValue.serverTimestamp()},{merge:true});
    diaryDialog.close(); cleanupDiaryPreviewUrls();
  }catch(err){console.error(err);
    const code=String(err?.code||"");
    diaryMessage.textContent=(code.includes("permission-denied")||String(err?.message||"").toLowerCase().includes("insufficient permissions"))
      ? "Firebase weigert toegang. Publiceer de nieuwe Firestore- en Storage-regels uit v1.3.21."
      : (err.message||"Opslaan mislukt.");
  }
  finally{diarySaveBtn.disabled=false;}
};
if(window.diaryDeleteBtn) diaryDeleteBtn.onclick=async()=>{
  if(!isDiaryOwner()) return;
  const id=diaryEditId.value, entry=diaryEntries.find(x=>x.id===id); if(!id||!confirm("Deze dagboeknotitie verwijderen?"))return;
  await Promise.all(diaryPhotoPaths(entry).map(async path=>{try{await storage.ref(path).delete();}catch(_){}}));
  await diaryCollection().doc(id).delete(); diaryDialog.close(); cleanupDiaryPreviewUrls();
};

function initFirebase(){
  const settings=window.HOGETERPJES_FIREBASE;
  if(!settings?.useFirebase) return false;
  try{
    firebase.initializeApp(settings.config);
    auth=firebase.auth();
    db=firebase.firestore();
    storage=firebase.storage();
    auth.onAuthStateChanged(async user=>{
      if(signupVerificationInProgress) return;
      if(!user){ stopManagedFamily(); stopWishPurchases(); privateGiftIdeas=[]; currentUser=null; renderPrivateGiftIdeasPage(); renderWishes(); renderGiftEvents(); loginScreen.classList.remove("hidden"); return; }
      loginScreen.classList.remove("hidden"); loginMessage.textContent="Toegang controleren…";
      const allowed=await verifyInvitedUser(user);
      if(!allowed){
        await auth.signOut();
        loginMessage.textContent="Dit account is niet uitgenodigd voor Hogeterpjes. Vraag Rinze om toegang.";
        return;
      }
      showLoggedIn(provisionalProfile(user));
      loadAdminSettings().then(()=>loadUserProfile(user)).then(profile=>{if(auth.currentUser?.uid!==profile.uid)return;currentUser=profile;stopWishPurchases();syncWishPurchases();renderProfile();fillSelects();renderAll();}).catch(err=>console.warn("Profiel bijwerken mislukt:",err));
    });
    firebaseStatus.textContent="Firebase gekoppeld";
    loginMessage.textContent="";
    setSyncStatus("Wachten op inloggen");
    return true;
  }catch(e){
    firebaseStatus.textContent="Firebase-configuratie bevat een fout";
    firebaseStatus.classList.add("error");
    return false;
  }
}


if(window.addCampingBtn) addCampingBtn.onclick=()=>openCampingDialog();
if(window.campingSearch) campingSearch.oninput=renderCoupleIdeas;
if(window.campingForm) campingForm.onsubmit=async e=>{e.preventDefault();const id=campingEditId.value,existing=(coupleIdeas.campings||[]).find(x=>x.id===id);const record={id:existing?.id||crypto.randomUUID(),name:campingName.value.trim(),country:campingCountry.value.trim(),place:campingPlace.value.trim(),link:campingLink.value.trim(),status:campingStatus.value,note:campingNote.value.trim()};if(existing)Object.assign(existing,record);else coupleIdeas.campings.push(record);campingDialog.close();renderCoupleIdeas();try{await saveCoupleIdeas();}catch(err){showSaveWarning("Camping kon niet worden opgeslagen. Publiceer de Firestore-regels van v1.3.45.");}};
if(window.deleteCampingBtn) deleteCampingBtn.onclick=async()=>{const id=campingEditId.value;if(!id||!confirm("Deze camping verwijderen?"))return;coupleIdeas.campings=coupleIdeas.campings.filter(x=>x.id!==id);campingDialog.close();renderCoupleIdeas();try{await saveCoupleIdeas();}catch(err){showSaveWarning("Camping verwijderen mislukt.");}};
if(window.addBookBtn) addBookBtn.onclick=()=>openBookDialog();

let booksWriteInProgress=false,pendingBooksImport=null;
function renderBooks(){
 const visible=isVaultPerson();booksMenuBtn.classList.toggle('hidden',!visible);
 if(!visible){bookList.innerHTML='';bookSummary.textContent='';if(document.querySelector('.page.active')?.dataset.page==='boeken')navigate('home');return;}
 const reader=bookReaderFilter.value,status=bookStatusFilter.value,q=bookSearch.value.trim().toLocaleLowerCase('nl');
 const all=(coupleIdeas.books||[]).filter(b=>!reader||(b.reader||'Samen')===reader);
 const read=all.filter(b=>b.read).length;
 const rows=all.filter(b=>(!status||(status==='read'?b.read:!b.read))&&[b.title,b.author,b.note].join(' ').toLocaleLowerCase('nl').includes(q)).sort((a,b)=>(a.author||'').localeCompare(b.author||'','nl')||(a.title||'').localeCompare(b.title||'','nl'));
 bookSummary.textContent=`${all.length} boeken · ${read} gelezen · ${all.length-read} nog lezen${q||status?` · ${rows.length} getoond`:''}`;
 bookList.innerHTML=rows.length?rows.map(b=>`<article class="couple-item book-card ${b.read?'book-read':''}"><div class="couple-item-head"><div><h4>${escapeHtml(b.title)}</h4><div class="meta">${escapeHtml(b.author||'Auteur onbekend')} · ${escapeHtml(b.reader||'Samen')}</div></div><span class="couple-status">${b.read?'✅ Gelezen':'📖 Nog lezen'}</span></div>${b.note?`<p>${escapeHtml(b.note)}</p>`:''}<label class="read-toggle"><input type="checkbox" data-book-read="${escapeHtml(b.id)}" ${b.read?'checked':''} ${booksWriteInProgress?'disabled':''}> Gelezen</label><div class="couple-actions"><button class="secondary-btn" data-book-edit="${escapeHtml(b.id)}" type="button" ${booksWriteInProgress?'disabled':''}>Bewerken</button></div></article>`).join(''):'<div class="card muted">Geen boeken gevonden. Voeg een boek toe of pas je filters aan.</div>';
}
async function writeBooks(change){
 if(booksWriteInProgress)throw Error('Even wachten: er worden boeken opgeslagen.');
 if(!db||!currentUser||!isVaultPerson())throw Error('Log opnieuw in om boeken op te slaan.');
 const uid=currentUser.uid;booksWriteInProgress=true;renderBooks();
 try{
  const ref=db.doc(COUPLE_IDEAS_DOC);
  const result=await db.runTransaction(async tx=>{
   const snap=await tx.get(ref);const value=snap.exists?(snap.data()||{}):{};
   const books=change(Array.isArray(value.books)?value.books:[]);
   if(new TextEncoder().encode(JSON.stringify(books)).length>800000)throw Error('De boekenlijst is te groot om op te slaan.');
   tx.set(ref,{books,updatedAt:firebase.firestore.FieldValue.serverTimestamp(),updatedBy:currentPersonName()},{merge:true});return books;
  });
  if(currentUser?.uid===uid&&isVaultPerson()){coupleIdeas.books=result;renderBooks();}
  return result;
 }finally{booksWriteInProgress=false;renderBooks();}
}
bookSearch.oninput=renderBooks;bookReaderFilter.onchange=renderBooks;bookStatusFilter.onchange=renderBooks;
bookList.addEventListener('click',event=>{const edit=event.target.closest('[data-book-edit]');if(edit)openBookDialog(edit.dataset.bookEdit);});
bookList.addEventListener('change',async event=>{
 const input=event.target.closest('[data-book-read]');if(!input)return;const id=input.dataset.bookRead,read=input.checked;
 try{await writeBooks(books=>{if(!books.some(b=>b.id===id))throw Error('Dit boek is inmiddels verwijderd.');return books.map(b=>b.id===id?{...b,read}:b);});}
 catch(error){renderBooks();showSaveWarning(error.message||'Gelezen-status opslaan mislukt.');}
});
bookForm.onsubmit=async event=>{
 event.preventDefault();if(booksWriteInProgress)return;
 const id=bookEditId.value||crypto.randomUUID(),editing=!!bookEditId.value;
 const record={id,title:bookTitle.value.trim(),author:bookAuthor.value.trim(),reader:bookReader.value,note:bookNote.value.trim(),read:bookRead.checked};
 if(!record.title)return;
 const button=bookForm.querySelector('button[type=submit]');button.disabled=true;
 try{
  await writeBooks(books=>{
   if(editing&&!books.some(b=>b.id===id))throw Error('Dit boek is inmiddels verwijderd.');
   if(books.some(b=>b.id!==id&&BookLibrary.key(b)===BookLibrary.key(record)))throw Error('Dit boek staat al op deze leeslijst.');
   return editing?books.map(b=>b.id===id?{...b,...record}:b):[...books,record];
  });
  bookDialog.close();showSaveWarning('✓ Boek opgeslagen');
 }catch(error){showSaveWarning(error.message||'Boek opslaan mislukt. Probeer opnieuw.');}
 finally{button.disabled=false;}
};
deleteBookBtn.onclick=async()=>{
 const id=bookEditId.value;if(!id||booksWriteInProgress||!confirm('Dit boek verwijderen?'))return;
 try{await writeBooks(books=>books.filter(b=>b.id!==id));bookDialog.close();showSaveWarning('✓ Boek verwijderd');}
 catch(error){showSaveWarning(error.message||'Boek verwijderen mislukt.');}
};
importBooksBtn.onclick=()=>{booksImportFile.value='';booksImportFile.click();};
booksImportFile.onchange=async()=>{
 const file=booksImportFile.files?.[0],uid=currentUser?.uid;if(!file||!isVaultPerson())return;
 try{
  if(file.size>1024*1024)throw Error('Kies het kleine, voorbereide boekenbestand (maximaal 1 MB).');
  const incoming=BookLibrary.parseImport(JSON.parse(await file.text()));
  if(currentUser?.uid!==uid||!isVaultPerson())return;
  const added=BookLibrary.additions(coupleIdeas.books||[],incoming),read=added.filter(b=>b.read).length;
  pendingBooksImport={uid,books:incoming};booksImportError.textContent='';
  booksImportSummary.textContent=`${incoming.length} boeken in het bestand. Er worden ${added.length} boeken toegevoegd: ${read} gelezen en ${added.length-read} nog te lezen. ${incoming.length-added.length} dubbele boeken worden overgeslagen.`;
  booksImportDialog.showModal();
 }catch(error){showSaveWarning(error instanceof SyntaxError?'Kies het voorbereide boekenbestand. Een Excelbestand moet eerst worden omgezet.':error.message);}
};
booksImportDialog.addEventListener('close',()=>{pendingBooksImport=null;});
booksImportForm.onsubmit=async event=>{
 event.preventDefault();if(booksWriteInProgress||!pendingBooksImport)return;
 const pending=pendingBooksImport;if(pending.uid!==currentUser?.uid)return;
 const button=booksImportForm.querySelector('button[type=submit]');button.disabled=true;booksImportError.textContent='';
 try{
  let count=0;
  await writeBooks(books=>{const added=BookLibrary.additions(books,pending.books);count=added.length;return [...books,...added.map(b=>({...b,id:crypto.randomUUID()}))];});
  booksImportDialog.close();bookReaderFilter.value='Christa';bookStatusFilter.value='';bookSearch.value='';renderBooks();showSaveWarning(`✓ ${count} boeken toegevoegd`);
 }catch(error){booksImportError.textContent=error.message||'Importeren mislukt. Probeer opnieuw.';}
 finally{button.disabled=false;}
};

bindNav();

try{
  resetIngredientEditor();
  renderAll();
}catch(error){
  console.error("Scherm initialiseren mislukt:",error);
}

const firebaseActive=initFirebase();
if(!firebaseActive){
  loginMessage.textContent="Firebase kon niet worden gestart.";
}
if("serviceWorker" in navigator){
  window.addEventListener("load", async ()=>{
    try{
      const registration=await navigator.serviceWorker.register("service-worker.js?v=1.3.62");
      await registration.update();
      let refreshing=false;
      navigator.serviceWorker.addEventListener("controllerchange",()=>{
        if(refreshing)return;
        refreshing=true;
        window.location.reload();
      });
      if(registration.waiting) registration.waiting.postMessage({type:"SKIP_WAITING"});
    }catch(e){
      console.warn("Service worker kon niet worden bijgewerkt.",e);
    }
  });
}
