import { auth, db } from './firebase-dev.js';
import { onAuthStateChanged } from 'https://www.gstatic.com/firebasejs/12.16.0/firebase-auth.js';
import { addDoc, collection, doc, getDoc, onSnapshot, query, serverTimestamp, setDoc, updateDoc, where } from 'https://www.gstatic.com/firebasejs/12.16.0/firebase-firestore.js';
import { isAdminAccount } from './admin-access.js';
import { inboxItemUnread } from './message-unread.js';
import { evaluateNewConversation, evaluateOutboundPitch } from './dm-pitch-guard.js?v=1';
import { notifySiteAdmins } from './admin-notify.js?v=2';
import { deliverAdminEmail } from './admin-notify-email-client.js?v=1';

const list=document.getElementById('conversation-list');
const messagesEl=document.getElementById('messages');
const head=document.getElementById('thread-head');
const composer=document.getElementById('composer');
const input=document.getElementById('message-input');
const searchInput=document.getElementById('profile-search');
const searchResults=document.getElementById('search-results');
let currentUser=null,currentConversationId='',currentOtherUid='',currentOtherProfile=null,unsubscribeMessages=null,unsubscribeProfiles=null,unsubscribeUsers=null,unsubscribeInbox=null;
let accountCreatedAt=null,dmStartedIds=[],dmFingerprints={},conversationStartedBy='';
let profileDirectory=[];
let profileDocs=[];
let userDocs=[];
const params=new URLSearchParams(location.search);
const targetProfileId=params.get('to')||'';

function safe(v=''){return String(v||'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#039;'}[c]));}
function when(stamp){return stamp?.toDate?stamp.toDate().toLocaleString():'';}
function initials(name=''){return name.trim().split(/\s+/).filter(Boolean).slice(0,2).map(x=>x[0]).join('').toUpperCase()||'BT';}
function displayName(data,uid){return data?.displayName||data?.name||data?.bandName||data?.venueName||data?.email||uid?.slice(0,8)||'Member';}
function profileType(data){return data?.profileType||data?.accountType||data?.type||data?.role||'Member';}
function profileImage(data){return data?.avatarUrl||data?.photoURL||data?.imageUrl||data?.profileImageUrl||data?.profileImage||data?.avatar||'';}
function targetUserId(profileDoc){return profileDoc?.ownerId||profileDoc?.userId||profileDoc?.uid||profileDoc?.id||'';}
function conversationId(a,b){return [a,b].sort().join('__');}
function inboxDoc(uid,id){return doc(db,'messageInboxes',uid,'items',id);}
function ownProfile(){return profileDirectory.find(p=>targetUserId(p)===currentUser?.uid)||null;}

function rebuildDirectory(){
  const byUser=new Map();
  profileDocs.forEach(p=>{const uid=targetUserId(p);if(uid)byUser.set(uid,p)});
  if(isAdminAccount(currentUser)){
    userDocs.forEach(u=>{
      const uid=u.id;
      if(!uid)return;
      if(!byUser.has(uid))byUser.set(uid,{...u,id:uid,userId:uid,accountOnly:true});
      else byUser.set(uid,{...u,...byUser.get(uid),id:byUser.get(uid).id||uid});
    });
  }
  profileDirectory=[...byUser.values()];
  if(searchInput?.value.trim())renderSearch(searchInput.value);
}

async function profile(uid){
  if(!uid)return null;
  const direct=profileDirectory.find(p=>p.id===uid||targetUserId(p)===uid);
  if(direct)return direct;
  try{
    const snap=await getDoc(doc(db,'profiles',uid));
    if(snap.exists())return{id:snap.id,...snap.data()};
    const userSnap=await getDoc(doc(db,'users',uid));
    return userSnap.exists()?{id:userSnap.id,userId:userSnap.id,accountOnly:true,...userSnap.data()}:null;
  }catch{return null;}
}

async function writeInboxPair(id,otherUid,preferredProfile=null,extras={}){
  if(!currentUser||!id||!otherUid)return;
  const me=ownProfile();
  const participants=[currentUser.uid,otherUid];
  const otherName=preferredProfile?displayName(preferredProfile,otherUid):'';
  const myName=me?displayName(me,currentUser.uid):(currentUser.displayName||'BANDtroductions Member');
  const now=serverTimestamp();
  const shared={conversationId:id,participants,updatedAt:extras.updatedAt||now};
  const senderId=extras.lastSenderId||'';
  const hasMessage=extras.lastMessage!==undefined;
  await Promise.all([
    setDoc(inboxDoc(currentUser.uid,id),{...shared,ownerId:currentUser.uid,otherUid,profileId:preferredProfile?.id||otherUid,profileName:otherName||displayName(preferredProfile,otherUid),...(hasMessage?{lastMessage:extras.lastMessage,lastSenderId:senderId}:{}),...(extras.markCurrentRead?{readAt:now,unread:false}:{})},{merge:true}),
    setDoc(inboxDoc(otherUid,id),{...shared,ownerId:otherUid,otherUid:currentUser.uid,profileId:me?.id||currentUser.uid,profileName:myName,...(hasMessage?{lastMessage:extras.lastMessage,lastSenderId:senderId,unread:Boolean(senderId)&&senderId!==otherUid}:{})},{merge:true})
  ]);
}

async function markRead(id){
  if(!currentUser||!id)return;
  const now=serverTimestamp();
  try{await updateDoc(doc(db,'conversations',id),{[`readAt.${currentUser.uid}`]:now});}catch(error){console.warn('Could not mark conversation read on conversation record.',error);}
  try{await setDoc(inboxDoc(currentUser.uid,id),{ownerId:currentUser.uid,conversationId:id,readAt:serverTimestamp(),unread:false},{merge:true});}catch(error){console.warn('Could not mark inbox item read.',error);}
}

async function openConversation(id,otherUid,preferredProfile=null){
  currentConversationId=id;window.__btOpenConversationId=id;currentOtherUid=otherUid;currentOtherProfile=preferredProfile||await profile(otherUid).catch(()=>null);head.textContent=displayName(currentOtherProfile,otherUid);composer.hidden=false;markRead(id);
  try{const snap=await getDoc(doc(db,'conversations',id));conversationStartedBy=snap.exists()?String(snap.data()?.startedBy||''):'';}catch{conversationStartedBy='';}
  if(unsubscribeMessages)unsubscribeMessages();
  unsubscribeMessages=onSnapshot(collection(db,'conversations',id,'messages'),snap=>{
    const rows=snap.docs.map(d=>({id:d.id,...d.data()})).sort((a,b)=>(a.createdAt?.seconds||0)-(b.createdAt?.seconds||0));
    messagesEl.innerHTML=rows.length?'':'<div class="empty">No messages yet. Say hello.</div>';
    rows.forEach(m=>{const div=document.createElement('div');div.className='bubble'+(m.senderId===currentUser.uid?' mine':'');div.innerHTML=`${safe(m.text||'')}<small>${safe(when(m.createdAt))}</small>`;messagesEl.appendChild(div);});
    messagesEl.scrollTop=messagesEl.scrollHeight;markRead(id);
  },error=>{console.warn(error);messagesEl.innerHTML='<div class="empty">Messages could not be loaded.</div>';});
}

function showPitchNote(note){
  messagesEl.innerHTML=`<div class="empty">${safe(note)}</div>`;
}

async function flagPitch(reason,note){
  const name=currentUser?.displayName||'New member';
  const details=reason==='cap'
    ? `${name} tried to start more than 2 private conversations in the first 24 hours.`
    : `${name} tried to send the same or near-identical private message to more than one member.`;
  await notifySiteAdmins({type:'dm-pitch',subjectId:currentUser.uid,profileId:currentUser.uid,actorId:currentUser.uid,actorName:name,message:details}).catch(()=>{});
  await deliverAdminEmail({kind:'dm-pitch',name,submittedBy:currentUser.email||currentUser.uid,details}).catch(()=>{});
  showPitchNote(note);
}

async function ensureTargetConversation(target,preferredProfile=null){
  if(!currentUser||!target||target===currentUser.uid)return;
  const id=conversationId(currentUser.uid,target);const profileId=preferredProfile?.id||'';const profileName=preferredProfile?displayName(preferredProfile,target):'';
  const existing=await getDoc(doc(db,'conversations',id)).catch(()=>null);
  const conversationExists=Boolean(existing?.exists());
  const decision=evaluateNewConversation({createdAt:accountCreatedAt,startedIds:dmStartedIds,recipientId:target,conversationExists});
  if(!decision.ok){await flagPitch(decision.reason,decision.note);return;}
  await setDoc(doc(db,'conversations',id),{participants:[currentUser.uid,target],participantProfiles:{[currentUser.uid]:ownProfile()?.id||currentUser.uid,[target]:profileId||target},participantNames:{[currentUser.uid]:ownProfile()?displayName(ownProfile(),currentUser.uid):(currentUser.displayName||'BANDtroductions Member'),...(profileName?{[target]:profileName}:{})},...(conversationExists?{}:{startedBy:currentUser.uid}),updatedAt:serverTimestamp()},{merge:true});
  if(!conversationExists&&!dmStartedIds.includes(target)){
    dmStartedIds=[...dmStartedIds,target];
    await setDoc(doc(db,'users',currentUser.uid),{dmStartedIds,dmStartedCount:dmStartedIds.length,updatedAt:serverTimestamp()},{merge:true}).catch(()=>{});
  }
  conversationStartedBy=conversationExists?(existing.data()?.startedBy||''):currentUser.uid;
  await writeInboxPair(id,target,preferredProfile,{markCurrentRead:true});await openConversation(id,target,preferredProfile);
}

function closeSearch(){searchResults?.classList.remove('show');}
function renderSearch(term=''){
  if(!searchResults)return;const q=term.trim().toLowerCase();if(!q){searchResults.innerHTML='';closeSearch();return;}
  const matches=profileDirectory.filter(p=>{const target=targetUserId(p);if(!target||target===currentUser?.uid)return false;const hay=[displayName(p,p.id),profileType(p),p.email,p.city,p.state,p.location,p.genre].filter(Boolean).join(' ').toLowerCase();return hay.includes(q);}).slice(0,20);
  searchResults.replaceChildren();
  if(!matches.length){searchResults.innerHTML='<div class="search-empty">No matching profiles found.</div>';searchResults.classList.add('show');return;}
  matches.forEach(p=>{
    const target=targetUserId(p),name=displayName(p,p.id),image=profileImage(p);const button=document.createElement('button');button.type='button';button.className='search-result';
    const meta=[profileType(p),p.accountOnly?'Account — profile setup incomplete':''].filter(Boolean).join(' • ');
    button.innerHTML=`<span class="search-avatar">${image?`<img src="${safe(image)}" alt="${safe(name)}">`:safe(initials(name))}</span><span><span class="search-name">${safe(name)}</span><span class="search-meta">${safe(meta)}</span></span>`;
    button.addEventListener('click',async()=>{searchInput.value=name;closeSearch();messagesEl.innerHTML='<div class="empty">Opening private conversation…</div>';try{await ensureTargetConversation(target,p);}catch(error){console.warn('Could not start private conversation',error);messagesEl.innerHTML='<div class="empty">Private inbox permissions are not enabled yet.</div>';}});searchResults.appendChild(button);
  });searchResults.classList.add('show');
}

searchInput?.addEventListener('input',()=>renderSearch(searchInput.value));searchInput?.addEventListener('focus',()=>{if(searchInput.value.trim())renderSearch(searchInput.value);});document.addEventListener('click',event=>{if(!event.target.closest('.search-box'))closeSearch();});

onAuthStateChanged(auth,async user=>{
  currentUser=user;profileDocs=[];userDocs=[];profileDirectory=[];
  if(unsubscribeProfiles){unsubscribeProfiles();unsubscribeProfiles=null;}if(unsubscribeUsers){unsubscribeUsers();unsubscribeUsers=null;}if(unsubscribeInbox){unsubscribeInbox();unsubscribeInbox=null;}
  if(!user){list.innerHTML='<a class="conversation" href="login.html"><b>Log in</b><small>Sign in to use private messages.</small></a>';searchInput.disabled=true;return;}
  searchInput.disabled=false;
  try{
    const userSnap=await getDoc(doc(db,'users',user.uid));
    const userData=userSnap.exists()?userSnap.data():{};
    accountCreatedAt=userData.createdAt||null;
    dmStartedIds=Array.isArray(userData.dmStartedIds)?userData.dmStartedIds:[];
    dmFingerprints=userData.dmFingerprints&&typeof userData.dmFingerprints==='object'?userData.dmFingerprints:{};
  }catch(error){console.warn('Could not load message limits.',error);}
  const admin=isAdminAccount(user);
  const profilesQuery=admin?collection(db,'profiles'):query(collection(db,'profiles'),where('published','==',true));
  unsubscribeProfiles=onSnapshot(profilesQuery,snap=>{profileDocs=snap.docs.map(d=>({id:d.id,...d.data()}));rebuildDirectory();},error=>console.warn('Profile search unavailable.',error));
  if(admin)unsubscribeUsers=onSnapshot(collection(db,'users'),snap=>{userDocs=snap.docs.map(d=>({id:d.id,...d.data()}));rebuildDirectory();},error=>console.warn('Member account search unavailable.',error));

  if(targetProfileId){try{let targetProfile=profileDirectory.find(p=>p.id===targetProfileId)||null;if(!targetProfile){const snap=await getDoc(doc(db,'profiles',targetProfileId));if(snap.exists())targetProfile={id:snap.id,...snap.data()};else if(admin){const userSnap=await getDoc(doc(db,'users',targetProfileId));if(userSnap.exists())targetProfile={id:userSnap.id,userId:userSnap.id,accountOnly:true,...userSnap.data()};}}const target=targetProfile?targetUserId(targetProfile):targetProfileId;if(target&&target!==user.uid)ensureTargetConversation(target,targetProfile).catch(error=>console.warn('Could not start conversation',error));}catch(error){console.warn('Could not resolve target profile',error);}}

  unsubscribeInbox=onSnapshot(collection(db,'messageInboxes',user.uid,'items'),async snap=>{
    const rows=snap.docs.map(d=>({id:d.id,...d.data()})).sort((a,b)=>(b.updatedAt?.seconds||0)-(a.updatedAt?.seconds||0));list.innerHTML='';if(!rows.length){list.innerHTML='<div class="status">No conversations yet. Search a profile above to start a private message.</div>';return;}
    for(const row of rows){const otherUid=row.otherUid||'';const conversationKey=row.conversationId||row.id;let other=row.profileId?profileDirectory.find(p=>p.id===row.profileId):null;if(!other)other=await profile(otherUid).catch(()=>null);const name=row.profileName||displayName(other,otherUid);const a=document.createElement('a');a.href='#';a.className='conversation';if(conversationKey===currentConversationId)a.classList.add('active');if(row.unread===true||inboxItemUnread(row,user.uid))a.classList.add('is-unread');a.innerHTML=`<b>${safe(name)}</b><small>${safe(row.lastMessage||'Open private conversation')}</small>`;a.addEventListener('click',event=>{event.preventDefault();document.querySelectorAll('.conversation').forEach(x=>x.classList.remove('active'));a.classList.add('active');a.classList.remove('is-unread');openConversation(conversationKey,otherUid,other);});if(conversationKey===currentConversationId&&(row.unread===true||inboxItemUnread(row,user.uid)))markRead(conversationKey);list.appendChild(a);}
  },error=>{console.warn(error);list.innerHTML='<div class="status">Private inbox could not be loaded. Message inbox permissions still need to be enabled.</div>';});
});

composer.addEventListener('submit',async event=>{event.preventDefault();const text=input.value.trim();if(!text||!currentUser||!currentConversationId||!currentOtherUid)return;const pitch=evaluateOutboundPitch({createdAt:accountCreatedAt,fingerprints:dmFingerprints,recipientId:currentOtherUid,text,startedBySelf:!conversationStartedBy||conversationStartedBy===currentUser.uid});if(!pitch.ok){await flagPitch(pitch.reason,pitch.note);input.value=text;return;}input.value='';try{await addDoc(collection(db,'conversations',currentConversationId,'messages'),{senderId:currentUser.uid,text,createdAt:serverTimestamp()});if(pitch.fingerprint){dmFingerprints={...dmFingerprints,[pitch.fingerprint]:currentOtherUid};await setDoc(doc(db,'users',currentUser.uid),{dmFingerprints,updatedAt:serverTimestamp()},{merge:true}).catch(()=>{});}await setDoc(doc(db,'conversations',currentConversationId),{lastMessage:text,lastSenderId:currentUser.uid,updatedAt:serverTimestamp()},{merge:true});try{await writeInboxPair(currentConversationId,currentOtherUid,currentOtherProfile,{lastMessage:text,lastSenderId:currentUser.uid,markCurrentRead:true});}catch(inboxError){console.warn('Message sent, but inbox index could not be updated yet.',inboxError);}await markRead(currentConversationId);}catch(error){console.error(error);alert('Message could not be sent.');input.value=text;}});
