import './profile-media-editor.js?v=2';
import { isUpgradeReturn, safeSameOriginReturn } from './safe-return.js';
import { createWelcomePost } from './welcome-profile-post.js?v=3';
import { sendAdminApprovalEmail } from './admin-approval-email.js?v=4';
import { auth, db, storage } from './firebase-dev.js';
import { onAuthStateChanged, updateProfile } from 'https://www.gstatic.com/firebasejs/12.16.0/firebase-auth.js';
import { doc, getDoc, serverTimestamp, setDoc } from 'https://www.gstatic.com/firebasejs/12.16.0/firebase-firestore.js';
import { getDownloadURL, ref, uploadBytes } from 'https://www.gstatic.com/firebasejs/12.16.0/firebase-storage.js';
import { resolveSetupAccountType } from './profile-setup-account-type.js?v=1';

const params=new URLSearchParams(location.search);
if(!params.has('adminProfile')){
  const form=document.getElementById('profile-form'),status=document.getElementById('setup-status'),saveButton=document.getElementById('save-button'),bannerFile=document.getElementById('banner-image-file'),avatarFile=document.getElementById('image-file');
  let currentUser=null,accountType='',existingProfile=null,targetProfileId='';
  let typeResolution=resolveSetupAccountType('','');
  let typeLoad=Promise.resolve();
  const typeUnknownMessage="We couldn't confirm your profile type yet. Please wait a moment and try again, or reload the page.";
  function applyTypeResolution(profileType,userType){
    typeResolution=resolveSetupAccountType(profileType,userType);
    accountType=typeResolution.ok?typeResolution.accountType:'';
    if(saveButton)saveButton.disabled=!typeResolution.ok;
    if(status&&!typeResolution.ok)status.textContent=typeResolution.message||typeUnknownMessage;
    return typeResolution;
  }
  applyTypeResolution('','');
  const value=id=>document.getElementById(id)?.value.trim()||'';
  const combinedLocation=()=>[value('city'),value('region'),value('country')].filter(Boolean).join(', ');
  const normalizeUrl=raw=>{const url=(raw||'').trim();if(!url)return '';return /^https?:\/\//i.test(url)?url:`https://${url}`};
  const safeName=name=>String(name||'image').replace(/[^a-z0-9._-]+/gi,'-').replace(/-+/g,'-');
  async function upload(file,kind){if(!file)return '';if(!file.type.startsWith('image/'))throw new Error(`${kind} must be an image file.`);if(file.size>12*1024*1024)throw new Error(`${kind} must be smaller than 12 MB.`);const path=`profile-media/${currentUser.uid}/${kind}-${Date.now()}-${safeName(file.name)}`;const uploadPromise=uploadBytes(ref(storage,path),file,{contentType:file.type,customMetadata:{ownerId:currentUser.uid,profileImageType:kind}});const timeoutPromise=new Promise((_,reject)=>setTimeout(()=>reject(new Error(`${kind} upload timed out. Please try again.`)),30000));const snapshot=await Promise.race([uploadPromise,timeoutPromise]);return getDownloadURL(snapshot.ref)}

  onAuthStateChanged(auth,async user=>{currentUser=user;if(!user)return;typeLoad=(async()=>{try{if(saveButton)saveButton.disabled=true;targetProfileId=params.get('id')||user.uid;const [userSnap,profileSnap]=await Promise.all([getDoc(doc(db,'users',user.uid)),getDoc(doc(db,'profiles',targetProfileId))]);existingProfile=profileSnap.exists()?profileSnap.data():null;if(existingProfile?.ownerId&&existingProfile.ownerId!==user.uid){status.textContent='You do not have permission to edit this profile.';if(form)form.hidden=true;typeResolution={ok:false,accountType:'',reason:'forbidden',message:'You do not have permission to edit this profile.'};accountType='';return typeResolution;}return applyTypeResolution(existingProfile?.accountType,userSnap.exists()?userSnap.data().accountType:'');}catch(error){console.error('Could not load profile status:',error);return applyTypeResolution('','');}})();await typeLoad;});

  form?.addEventListener('submit',async event=>{event.preventDefault();event.stopImmediatePropagation();if(typeLoad)await typeLoad;if(!typeResolution.ok||!accountType){if(status)status.textContent=typeResolution.message||typeUnknownMessage;if(saveButton)saveButton.disabled=true;return;}if(!currentUser||!targetProfileId)return;saveButton.disabled=true;status.textContent='Saving your profile…';try{let bannerImageUrl=value('banner-image-url')||existingProfile?.bannerImageUrl||existingProfile?.coverImageUrl||'';let imageUrl=value('image-url')||existingProfile?.imageUrl||existingProfile?.avatarUrl||currentUser.photoURL||'';if(bannerFile.files?.[0]){status.textContent='Uploading optimized banner…';bannerImageUrl=await upload(bannerFile.files[0],'banner')}if(avatarFile.files?.[0]){status.textContent='Uploading optimized avatar…';imageUrl=await upload(avatarFile.files[0],'avatar')}
    const city=value('city'),region=value('region'),country=value('country');
    if(!city||!region||!country)throw new Error('Please complete your City / Town, State / Province / Region, and Country.');
    const needsApproval=accountType!=='fan'&&!!existingProfile; // brand-new profiles go live; existing pending/rejected profiles keep their status
    const wasApproved=existingProfile?.approvalStatus==='approved'&&existingProfile?.published===true;
    const approvalStatus=needsApproval&&!wasApproved?'pending':'approved';
    const published=needsApproval&&!wasApproved?false:true;
    const profileData={ownerId:existingProfile?.ownerId||currentUser.uid,accountType,displayName:value('display-name'),location:combinedLocation(),city,region,country,bannerImageUrl,imageUrl,bio:value('bio'),musicType:value('music-type'),featuredMusicType:value('featured-music-type'),genre:value('genre'),yearFormed:value('year-formed'),members:value('members'),bookingEmail:value('booking-email'),instruments:value('instruments'),experience:value('experience'),lookingForBand:value('looking-for-band'),capacity:value('capacity'),venueType:value('venue-type'),venueBooking:value('venue-booking'),profileEmoji:value('profile-emoji'),favoriteGenres:value('favorite-genres'),fanInterests:value('fan-interests'),website:normalizeUrl(value('website')),mediaLink:normalizeUrl(value('media-link')),approvalStatus,published,submittedAt:existingProfile?.submittedAt||serverTimestamp(),updatedAt:serverTimestamp()};
    await setDoc(doc(db,'profiles',targetProfileId),profileData,{merge:true});
    status.textContent='Verifying your profile…';
    const savedProfile=await getDoc(doc(db,'profiles',targetProfileId));
    const saved=savedProfile.exists()?savedProfile.data():{};
    if(saved.city!==city||saved.region!==region||saved.country!==country)throw new Error('Your location did not save correctly. Please try again.');
    if(profileData.ownerId===currentUser.uid){await setDoc(doc(db,'users',currentUser.uid),{displayName:profileData.displayName,accountType:profileData.accountType,profileComplete:true,location:profileData.location,city,region,country,updatedAt:serverTimestamp()},{merge:true});}
    await updateProfile(currentUser,{displayName:profileData.displayName,photoURL:imageUrl||currentUser.photoURL||null});
    if(!existingProfile){await sendAdminApprovalEmail({kind:'signup',name:profileData.displayName||'New profile',accountType,submittedBy:currentUser.email||'',details:'New profile saved and is now live (auto-approved).'}).catch(()=>{});}
    if(needsApproval&&!wasApproved){
      await sendAdminApprovalEmail({kind:'profile',name:profileData.displayName||'New profile',accountType,submittedBy:currentUser.email||'',details:'Profile saved and waiting in the Control Room approval queue.'});
      location.href='profile-pending.html';
      return;
    }
    if(!existingProfile?.welcomePostCreated){await createWelcomePost({profileId:targetProfileId,displayName:profileData.displayName,accountType,bio:profileData.bio,website:profileData.website,mediaLink:profileData.mediaLink})}
    const upgradeReturn=safeSameOriginReturn(params.get('returnTo')||'','');
    location.href=(published&&isUpgradeReturn(upgradeReturn))?upgradeReturn:`profile.html?id=${encodeURIComponent(targetProfileId)}&fresh=${Date.now()}`
  }catch(error){console.error(error);status.textContent=error.message||'Your profile could not be saved.';saveButton.disabled=false}},{capture:true});
}
