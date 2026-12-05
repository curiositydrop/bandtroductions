import { auth, db } from './firebase-dev.js';
import { onAuthStateChanged } from 'https://www.gstatic.com/firebasejs/12.16.0/firebase-auth.js';
import { doc, getDoc, serverTimestamp, setDoc } from 'https://www.gstatic.com/firebasejs/12.16.0/firebase-firestore.js';
import { normalizeAccountType } from './profile-setup-account-type.js';

// Homepage visual polish. Loaded here because presence.js is already imported by the dashboard.
import('./dashboard-logo-polish.js').catch(()=>{});

// Public cards are refreshed on load and at most once every 2.5 minutes.
const PUBLIC_PRESENCE_MS = 150000;
const UID_RE = /^[A-Za-z0-9]{1,128}$/;

let timer=null;
let currentUser=null;
let lastPublicPresenceAt=0;
let publicPresenceBusy=false;
let publicPresenceWarned=false;

function publicName(value){
  const name=String(value||'').replace(/\s+/g,' ').trim().slice(0,80);
  return name || 'Member';
}

function publicAvatar(value){
  const url=String(value||'').trim();
  return url.length<=2000 && /^https:\/\/\S+$/.test(url) ? url : '';
}

async function publicPresencePayload(user){
  let displayName=user.displayName||'';
  let avatarUrl=user.photoURL||'';
  let accountType='';
  try{
    const snap=await getDoc(doc(db,'profiles',user.uid));
    if(snap.exists()){
      const profile=snap.data()||{};
      displayName=profile.displayName||profile.name||profile.bandName||profile.venueName||displayName;
      avatarUrl=profile.imageUrl||profile.avatarUrl||profile.photoURL||profile.profileImage||avatarUrl;
      accountType=normalizeAccountType(profile.accountType);
    }
  }catch{
    // A profile the member cannot read yet still gets a name-only card.
  }
  return {
    displayName:publicName(displayName),
    avatarUrl:publicAvatar(avatarUrl),
    accountType,
    profileHref:`profile.html?id=${user.uid}`,
    lastActiveAt:serverTimestamp()
  };
}

async function touchPublicPresence(){
  if(!currentUser||document.visibilityState==='hidden'||publicPresenceBusy) return;
  if(!UID_RE.test(currentUser.uid)) return;
  const now=Date.now();
  if(lastPublicPresenceAt && now-lastPublicPresenceAt<PUBLIC_PRESENCE_MS) return;
  publicPresenceBusy=true;
  lastPublicPresenceAt=now;
  try{
    await setDoc(doc(db,'presence',currentUser.uid), await publicPresencePayload(currentUser));
  }catch(error){
    lastPublicPresenceAt=0;
    if(!publicPresenceWarned){
      publicPresenceWarned=true;
      console.warn('Public presence update skipped.',error);
    }
  }finally{
    publicPresenceBusy=false;
  }
}

async function touchPresence(){
  if(!currentUser||document.visibilityState==='hidden') return;
  try{
    await setDoc(doc(db,'users',currentUser.uid),{
      lastActiveAt:serverTimestamp(),
      isOnline:true
    },{merge:true});
  }catch(error){
    console.warn('Presence update skipped.',error);
  }
  await touchPublicPresence();
}

function startHeartbeat(user){
  currentUser=user;
  if(timer) clearInterval(timer);
  touchPresence();
  timer=setInterval(touchPresence,60000);
}

onAuthStateChanged(auth,user=>{
  if(!user){
    currentUser=null;
    lastPublicPresenceAt=0;
    if(timer){clearInterval(timer);timer=null;}
    return;
  }
  startHeartbeat(user);
});

document.addEventListener('visibilitychange',()=>{
  if(document.visibilityState==='visible') touchPresence();
});
