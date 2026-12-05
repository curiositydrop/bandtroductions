(async function loadBandtroductionsGlobalHeader(){
  const target=document.getElementById('global-header');
  const footerTarget=document.getElementById('global-footer');
  if(!target&&!footerTarget)return;

  const currentPath=(location.pathname.split('/').pop()||'index.html').toLowerCase();
  const params=new URLSearchParams(location.search);
  const embeddedMerch=currentPath==='merch.html'&&params.get('manage')==='1'&&!!params.get('band');

  // The Website + Merch editor embeds merch.html as its store-management surface.
  // In that context, never render the BANDtroductions platform header or footer inside the artist editor.
  if(embeddedMerch){
    if(target){
      target.hidden=true;
      target.style.display='none';
      target.style.minHeight='0';
    }
    if(footerTarget){
      footerTarget.hidden=true;
      footerTarget.style.display='none';
    }
    const style=document.createElement('style');
    style.id='bt-embedded-merch-chrome';
    style.textContent='#global-header,#global-footer,#band-marketplace,#selected-store,.seller-intro,.market-disclaimer,footer{display:none!important}.merch-shell{width:100%!important;max-width:none!important;margin:0!important;padding:0!important}main{padding:0!important}#sell-merch{margin:0!important;padding:10px 8px 24px!important;border:0!important;background:transparent!important;box-shadow:none!important}#owner-panel{margin:0!important;padding:0!important;border-top:0!important}';
    document.head.appendChild(style);
  }else if(target){
    // Reserve the final header footprint before injection so the dashboard is not shoved down.
    // Pages that already reserve the header in their own first-paint CSS (the homepage does, per breakpoint)
    // keep that value; other pages fall back to these defaults.
    if(parseFloat(getComputedStyle(target).minHeight)>0){}
    else if(window.matchMedia('(max-width:374px)').matches) target.style.minHeight='208px';
    else if(window.matchMedia('(max-width:440px)').matches) target.style.minHeight='208px';
    else if(window.matchMedia('(max-width:540px)').matches) target.style.minHeight='208px';
    else if(window.matchMedia('(max-width:650px)').matches) target.style.minHeight='197px';
    else if(window.matchMedia('(max-width:1000px)').matches) target.style.minHeight='295px';
    else target.style.minHeight='258px';

    // Older index markup may still carry the previous boot class; release it immediately.
    document.documentElement.classList.remove('bt-home-booting');

    try{
      const response=await fetch('global-header-v2.html?v=20261205-messages');
      if(!response.ok)throw new Error(`Header request failed: ${response.status}`);
      target.innerHTML=await response.text();
      const aliases={
        '':'index.html',
        'submit-audition.html':'auditions.html',
        'gear-detail.html':'gear-exchange.html',
        'submit-gear.html':'gear-exchange.html',
        'radio-submit.html':'radio.html'
      };
      const active=aliases[currentPath]||currentPath;
      target.querySelectorAll('.bt-nav a').forEach(link=>{
        const page=(link.dataset.page||'').toLowerCase();
        const isActive=page===active;
        link.classList.toggle('bt-active',isActive);
        if(isActive)link.setAttribute('aria-current','page');
        else link.removeAttribute('aria-current');
      });
      window.btPaintUnread?.();
    }catch(error){
      console.error('Could not load BANDtroductions global header.',error);
    }
  }

  // Same footer source as global.js: #site-footer from global.html, copyright line only.
  // Pages that already load global.js inject this themselves and do not load this file.
  if(footerTarget&&!embeddedMerch){
    try{
      const response=await fetch('global.html?v=20261129-footer-teal',{cache:'no-cache'});
      if(!response.ok)throw new Error(`Footer request failed: ${response.status}`);
      const temp=document.createElement('div');
      temp.innerHTML=await response.text();
      const footer=temp.querySelector('#site-footer');
      if(footer)footerTarget.innerHTML=footer.innerHTML;
    }catch(error){
      console.error('Could not load BANDtroductions global footer.',error);
    }
  }

  // Website + Merch uses the BANDtroductions artist site as the canonical website.
  // When the shared merch manager is opened for a specific artist, keep that URL visible
  // but locked so it cannot be replaced with an unrelated external page.
  if(currentPath==='merch.html'){
    const profileId=params.get('band')||'';
    if(profileId){
      const canonical=new URL('website.html',location.href);
      canonical.searchParams.set('id',profileId);
      const canonicalUrl=canonical.href;
      const lockWebsiteField=()=>{
        const input=document.getElementById('store-website');
        if(!input)return false;
        input.value=canonicalUrl;
        input.readOnly=true;
        input.setAttribute('aria-readonly','true');
        input.title='This Website + Merch plan uses your BANDtroductions artist website automatically.';
        input.style.cursor='not-allowed';
        input.style.opacity='.78';
        const label=input.closest('label');
        if(label){
          const textNode=[...label.childNodes].find(node=>node.nodeType===Node.TEXT_NODE&&node.textContent.trim());
          if(textNode)textNode.textContent='BANDtroductions website (automatic)';
        }
        const form=document.getElementById('store-form');
        if(form&&!form.dataset.websiteLockReady){
          form.dataset.websiteLockReady='true';
          form.addEventListener('submit',()=>{input.value=canonicalUrl;},{capture:true});
        }
        return true;
      };
      lockWebsiteField();
      let checks=0;
      const timer=setInterval(()=>{
        lockWebsiteField();
        if(++checks>=24)clearInterval(timer);
      },250);
      window.addEventListener('pagehide',()=>clearInterval(timer),{once:true});
    }
  }
})();
import('./botw-spotlight.js?v=3').catch(()=>{});
import('./message-alerts.js').catch(error=>console.error('Error loading message alerts:',error));
