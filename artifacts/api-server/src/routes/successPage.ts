export function renderCheckoutSuccess(licenseKey: string, cspNonce: string): string {
  const webUnlockHref = `/#key=${encodeURIComponent(licenseKey)}`;
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <meta name="robots" content="noindex,nofollow" />
  <title>Payment Confirmed — Satoshi Watch</title>
  <style>
    :root {
      --navy: #11232F;
      --paper: #EDE9E8;
      --surface: #FAF8F7;
      --white: #FFFFFF;
      --orange: #FF5432;
      --muted: #526470;
      --border: rgba(17, 35, 47, 0.14);
      --up: #1A7F5A;
      --serif: Georgia, "Times New Roman", serif;
      --sans: -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif;
      --mono: ui-monospace, SFMono-Regular, Menlo, monospace;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      background: var(--paper);
      color: var(--navy);
      font-family: var(--sans);
      -webkit-font-smoothing: antialiased;
      line-height: 1.6;
    }
    .nav { background: var(--navy); color: var(--white); padding: 0 24px; height: 58px; display: flex; align-items: center; justify-content: space-between; }
    .brand { font-size: 13px; font-weight: 700; letter-spacing: 0.12em; text-transform: uppercase; color: var(--white); text-decoration: none; }
    .nav-right { font-size: 13px; color: rgba(237,233,232,0.75); }
    .nav-right a { color: inherit; text-decoration: none; margin-left: 18px; }
    main { max-width: 680px; margin: 0 auto; padding: 48px 24px 80px; }
    .confirmed {
      display: inline-block;
      padding: 4px 10px;
      border-radius: 4px;
      background: rgba(26, 127, 90, 0.12);
      color: var(--up);
      font-size: 12px;
      font-weight: 600;
      letter-spacing: 0.04em;
    }
    h1 { font-family: var(--serif); font-size: 36px; font-weight: 400; letter-spacing: -0.02em; line-height: 1.15; margin: 14px 0 8px; }
    .lead { color: var(--muted); font-size: 15.5px; margin: 0 0 32px; }
    .step {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 10px;
      padding: 22px 24px;
      margin-bottom: 18px;
    }
    .step-k { font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.1em; color: var(--muted); }
    .step h2 { font-family: var(--serif); font-size: 20px; font-weight: 400; margin: 4px 0 10px; }
    .key-box {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      flex-wrap: wrap;
      background: var(--white);
      border: 1px solid var(--border);
      border-radius: 8px;
      padding: 14px 16px;
      margin: 12px 0 10px;
    }
    .key-value { font-family: var(--mono); font-size: 19px; font-weight: 700; color: var(--navy); overflow-wrap: anywhere; }
    .warn { font-size: 12.5px; color: var(--muted); margin: 0; }
    .row { display: grid; grid-template-columns: 1fr auto; gap: 10px; margin-top: 12px; }
    select {
      height: 44px;
      border: 1px solid rgba(17, 35, 47, 0.24);
      border-radius: 8px;
      background: var(--white);
      color: var(--navy);
      padding: 0 12px;
      font: inherit;
      font-size: 14px;
    }
    .btn-primary {
      height: 44px;
      border: 0;
      border-radius: 8px;
      background: var(--orange);
      color: var(--white);
      padding: 0 22px;
      font: inherit;
      font-size: 14px;
      font-weight: 600;
      cursor: pointer;
    }
    .btn-primary:hover:not(:disabled) { background: #E64525; }
    .btn-primary:disabled { opacity: 0.45; cursor: not-allowed; }
    .btn-navy {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      height: 44px;
      padding: 0 20px;
      border-radius: 8px;
      border: 0;
      background: var(--navy);
      color: var(--white);
      text-decoration: none;
      font: inherit;
      font-size: 14px;
      font-weight: 600;
      cursor: pointer;
    }
    .btn-navy:hover { background: #1B3445; }
    .status { min-height: 20px; margin-top: 10px; font-size: 13px; color: var(--muted); }
    .fine { margin-top: 24px; font-size: 13px; color: var(--muted); }
    .fine a { color: var(--navy); }
    :where(a, button, select):focus-visible { outline: 2px solid var(--orange); outline-offset: 2px; }
    @media (max-width: 520px) { .row { grid-template-columns: 1fr; } }
  </style>
</head>
<body>
  <header class="nav">
    <a class="brand" href="/">Satoshi Watch</a>
    <div class="nav-right">
      <a href="/api/legal/support">Support</a>
      <a href="/api/legal/terms">Terms</a>
    </div>
  </header>

  <main>
    <div class="confirmed">Step 1 of 3 — Payment Confirmed</div>
    <h1>Your Satoshi Watch license is active.</h1>
    <p class="lead">Store your key somewhere private, then download the offline desktop package or open the unlocked web application.</p>

    <section class="step">
      <div class="step-k">Step 2 — Save Your License Key</div>
      <h2>Copy and store this key securely</h2>
      <div class="key-box">
        <span class="key-value" id="keyVal">${licenseKey}</span>
        <button class="btn-navy" id="copyBtn" type="button">Copy key</button>
      </div>
      <p class="warn">Shown once after checkout and stored only as a keyed hash on our server. Do not share or resell this key.</p>
    </section>

    <section class="step">
      <div class="step-k">Step 3 — Launch or Download</div>
      <h2>Download for your platform or open the web app</h2>
      <div class="row">
        <select id="platformSelect" aria-label="Select platform"><option>Loading releases…</option></select>
        <button class="btn-primary" id="downloadBtn" disabled>Download</button>
      </div>
      <div class="status" id="status" role="status"></div>
      <div style="margin-top:16px;">
        <a class="btn-navy" href="${webUnlockHref}" style="width:100%;">Open Unlocked Web App →</a>
      </div>
    </section>

    <p class="fine">
      Need to recover or rotate your key later? Keep your Stripe checkout email and receipt ID, or visit <a href="/api/legal/support">Support</a>.
    </p>
  </main>

  <script nonce="${cspNonce}">(function(){var key=document.getElementById('keyVal').textContent.trim();var platform='source';var releases={};var sessionId;try{sessionId=sessionStorage.getItem('sw.funnelSession');if(!sessionId){sessionId=crypto.randomUUID();sessionStorage.setItem('sw.funnelSession',sessionId);}}catch(_){sessionId=crypto.randomUUID();}function track(name,p){fetch('/api/funnel/event',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({eventName:name,surface:'success',sessionId:sessionId,platform:p}),keepalive:true}).catch(function(){});}
document.getElementById('copyBtn').addEventListener('click',function(){var button=this;navigator.clipboard.writeText(key).then(function(){button.textContent='Copied';setTimeout(function(){button.textContent='Copy key';},1800);}).catch(function(){document.getElementById('status').textContent='Clipboard unavailable. Select and copy the key manually.';});});
fetch('/api/desktop/releases').then(function(r){if(!r.ok)throw new Error('releases');return r.json();}).then(function(catalog){releases=catalog&&catalog.releases?catalog.releases:{};var names={'mac-arm64':'macOS Apple Silicon','mac-x64':'macOS Intel','win-x64':'Windows x64','linux-x64':'Linux x64','source':'DRM-free Desktop Package (.zip for macOS/Windows/Linux)'};var select=document.getElementById('platformSelect');select.textContent='';var available=Object.keys(names).filter(function(name){return releases[name]&&releases[name].available;});Object.keys(names).forEach(function(name){var option=document.createElement('option');option.value=name;option.textContent=names[name]+(releases[name]&&releases[name].available?'':' (not yet published)');option.disabled=!(releases[name]&&releases[name].available);select.appendChild(option);});var preferred=/Mac/.test(navigator.platform)?'mac-arm64':/Win/.test(navigator.platform)?'win-x64':/Linux/.test(navigator.platform)?'linux-x64':'source';select.value=releases[preferred]&&releases[preferred].available?preferred:available[0];document.getElementById('downloadBtn').disabled=!available.length;if(!available.length)document.getElementById('status').textContent='Desktop package unavailable right now. Your web app is ready below.';}).catch(function(){document.getElementById('status').textContent='Release list unavailable. You can still open the web app below.';});
document.getElementById('downloadBtn').addEventListener('click',async function(){var button=this;platform=document.getElementById('platformSelect').value;button.disabled=true;document.getElementById('status').textContent='Preparing download…';track('download_started',platform);try{var response=await fetch('/api/download/desktop?platform='+encodeURIComponent(platform),{headers:{'X-License-Key':key}});if(!response.ok){var error=await response.json().catch(function(){return null;});throw new Error(error&&error.error||'Download failed.');}if((response.headers.get('content-type')||'').includes('application/json')){var remoteJson=await response.json();if(!remoteJson.downloadUrl||!remoteJson.downloadUrl.startsWith('https://'))throw new Error('Invalid download URL.');var remote=document.createElement('a');remote.href=remoteJson.downloadUrl;remote.rel='noreferrer';remote.click();}else{var blob=await response.blob();var url=URL.createObjectURL(blob);var a=document.createElement('a');a.href=url;a.download=releases[platform].filename;a.click();setTimeout(function(){URL.revokeObjectURL(url);},1500);}track('download_succeeded',platform);document.getElementById('status').textContent='Download started.';}catch(error){document.getElementById('status').textContent=error.message||'Download failed.';}finally{button.disabled=!(releases[platform]&&releases[platform].available);}});})();</script>
</body>
</html>`;
}
