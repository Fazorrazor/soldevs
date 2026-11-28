import { useState } from "react";

type Mode = "Flexible Savings" | "Target Savings";
type Toast = { id: number; title: string; message: string; tone: "success" | "error" | "info" };
type Props = { onComplete: () => void };

const steps = ["Welcome","Account","Connect wallet","Verify wallet","Savings rate","Preferences","Savings mode","Set target","Review","Create vault","Vault ready","Monitoring","Complete"];
const routes = ["welcome","create-account","connect-wallet","verify-wallet","savings-rate","contribution-preferences","savings-mode","savings-target","review","create-vault","vault-created","activate-monitoring","complete"];
const stageMap = ["Account","Account","Wallet","Wallet","Savings Setup","Savings Setup","Savings Setup","Savings Setup","Vault","Vault","Vault","Activation","Activation"];
const icons: Record<string,string> = {
  check:"m5 12 4 4L19 6", arrow:"M5 12h14m-5-5 5 5-5 5", back:"M19 12H5m5-5-5 5 5 5",
  eye:"M2 12s4-6 10-6 10 6 10 6-4 6-10 6S2 12 2 12m10 3a3 3 0 1 0 0-6 3 3 0 0 0 0 6",
  copy:"M8 8h11v11H8zM5 16H4V5h11v1", shield:"M12 3l8 3v5c0 5-3.4 8.3-8 10-4.6-1.7-8-5-8-10V6z",
  wallet:"M3 7h18v13H3zM3 7l3-3h12v3m-1 6h4", info:"M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20m0-11v6m0-10v.1",
  external:"M14 5h5v5M19 5l-9 9M18 13v6H5V6h6", target:"M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18m0-5a4 4 0 1 0 0-8 4 4 0 0 0 0 8m0-4h.01",
  spark:"M12 3l1.7 5.3L19 10l-5.3 1.7L12 17l-1.7-5.3L5 10l5.3-1.7z", close:"M6 6l12 12M18 6 6 18",
};
function I({n,s=18}:{n:string;s?:number}) { return <svg width={s} height={s} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={icons[n]}/></svg>; }
function Logo() { return <div className="ob-brand"><span className="brandmark"><i/><i/><i/><i/></span><b>ULYSSES</b></div>; }
function Btn({children,onClick,kind="",disabled=false}:{children:React.ReactNode;onClick?:()=>void;kind?:string;disabled?:boolean}) { return <button className={`ob-btn ${kind}`} onClick={onClick} disabled={disabled}>{children}</button>; }
function Check({checked,onChange,label}:{checked:boolean;onChange:(v:boolean)=>void;label:React.ReactNode}) { return <label className="ob-check"><input type="checkbox" checked={checked} onChange={e=>onChange(e.target.checked)}/><span><I n="check" s={13}/></span><p>{label}</p></label>; }
function Notice({children,tone=""}:{children:React.ReactNode;tone?:string}) { return <div className={`ob-notice ${tone}`}><I n={tone==="success"?"check":"info"}/><div>{children}</div></div>; }
function Field({label,value,setValue,type="text",placeholder,error,addon}:{label:string;value:string;setValue:(x:string)=>void;type?:string;placeholder?:string;error?:string;addon?:React.ReactNode}) {
  const [show,setShow]=useState(false);
  return <label className={`ob-field ${error?"has-error":""}`}><span>{label}</span><div><input type={type==="password"&&!show?"password":"text"} value={value} onChange={e=>setValue(e.target.value)} placeholder={placeholder}/>{type==="password"&&<button type="button" onClick={()=>setShow(!show)}><I n="eye" s={16}/></button>}{addon}</div>{error&&<em>{error}</em>}</label>;
}
function SummaryRow({label,value}:{label:string;value:React.ReactNode}) { return <div className="ob-summary-row"><span>{label}</span><b>{value}</b></div>; }

export default function Onboarding({onComplete}:Props) {
  const initialRoute=window.location.hash.replace("#/onboarding/","");
  const [step,setStep]=useState(initialRoute==="login"?-1:Math.max(0,routes.indexOf(initialRoute)));
  const [name,setName]=useState("");
  const [email,setEmail]=useState("");
  const [password,setPassword]=useState("");
  const [confirm,setConfirm]=useState("");
  const [terms,setTerms]=useState(false);
  const [errors,setErrors]=useState<Record<string,string>>({});
  const [busy,setBusy]=useState(false);
  const [walletState,setWalletState]=useState<"idle"|"connecting"|"connected"|"rejected"|"failed">("idle");
  const [provider,setProvider]=useState("Phantom");
  const [rate,setRate]=useState(10);
  const [minimum,setMinimum]=useState("1.00");
  const [maximum,setMaximum]=useState("250.00");
  const [categories,setCategories]=useState(["Card purchases","Token swaps","Subscriptions"]);
  const [mode,setMode]=useState<Mode>("Target Savings");
  const [goal,setGoal]=useState("Emergency fund");
  const [target,setTarget]=useState("5000");
  const [ack,setAck]=useState(false);
  const [reviewAck,setReviewAck]=useState(false);
  const [vaultStage,setVaultStage]=useState(0);
  const [monitor,setMonitor]=useState<"inactive"|"pending"|"active"|"failed">("inactive");
  const [toasts,setToasts]=useState<Toast[]>([]);

  const toast=(title:string,message:string,tone:Toast["tone"]="success")=>{
    const id=Date.now(); setToasts(t=>[...t,{id,title,message,tone}]);
    window.setTimeout(()=>setToasts(t=>t.filter(x=>x.id!==id)),4200);
  };
  const go=(n:number)=>{const destination=Math.max(0,Math.min(12,n));setStep(destination);window.location.hash=`/onboarding/${routes[destination]}`;window.scrollTo({top:0,behavior:"smooth"});};
  const openLogin=()=>{setStep(-1);window.location.hash="/onboarding/login";window.scrollTo({top:0,behavior:"smooth"});};
  const next=()=>go(step+1);
  const back=()=>go(step-1);
  const validateAccount=()=>{
    const e:Record<string,string>={};
    if(name.trim().length<2)e.name="Enter your full name.";
    if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))e.email="Enter a valid email address.";
    if(password.length<8)e.password="Use at least 8 characters.";
    if(password!==confirm)e.confirm="Passwords do not match.";
    if(!terms)e.terms="Accept the Terms and Privacy Policy to continue.";
    setErrors(e); if(Object.keys(e).length)return;
    setBusy(true);setTimeout(()=>{setBusy(false);toast("Account created","Your prototype account is ready.");next();},750);
  };
  const connectWallet=(p:string)=>{
    setProvider(p);setWalletState("connecting");
    setTimeout(()=>{setWalletState("connected");toast("Wallet connected",`${p} connected on Solana Mainnet.`);setTimeout(()=>go(3),500);},1000);
  };
  const startVault=()=>{ setVaultStage(1); setTimeout(()=>setVaultStage(2),1000); setTimeout(()=>setVaultStage(3),2200); setTimeout(()=>setVaultStage(4),3400); };
  const activate=()=>{setMonitor("pending");setTimeout(()=>{setMonitor("active");toast("Monitoring active","Eligible activity can now be identified.");},1200);};
  const toggleCat=(c:string)=>setCategories(v=>v.includes(c)?v.filter(x=>x!==c):[...v,c]);
  const progress=Math.max(2,Math.round(step/12*100));
  const isWelcome=step===0;

  return <div className="onboarding">
    <header className="ob-top"><Logo/><div className="ob-top-actions"><span>Need help?</span><button onClick={()=>toast("Support","A support conversation would open here.","info")}>Contact support</button></div></header>
    {step>0&&<div className="ob-progress"><div className="ob-progress-meta"><span>Step {step} of 12</span><b>{stageMap[step]}</b><span>{progress}% complete</span></div><div><i style={{width:`${progress}%`}}/></div><nav>{["Account","Wallet","Savings Setup","Vault","Activation"].map(x=><span className={stageMap[step]===x?"active":""} key={x}>{x}</span>)}</nav></div>}
    <main className={isWelcome?"ob-welcome-main":"ob-main"}>
      {step===0&&<section className="ob-welcome">
        <div className="ob-welcome-copy"><span className="ob-kicker"><i/>Behavioural savings on Solana</span><h1>Build a better<br/>savings habit.</h1><p>Ulysses helps you turn everyday wallet activity into consistent savings, while you remain in control of every authorized contribution.</p><div className="ob-welcome-actions"><Btn onClick={()=>go(1)}>Get started <I n="arrow" s={16}/></Btn><button onClick={openLogin}>Already have an account? <b>Sign in</b></button></div><small>By continuing, you agree to our <a>Terms of Service</a> and <a>Privacy Policy</a>.</small></div>
        <div className="ob-welcome-visual"><div className="ob-orbit"><span><I n="spark" s={26}/></span><i/><i/><i/></div><div className="ob-float-card balance"><small>Example vault balance</small><strong>$3,420.80 <em>USDC</em></strong><span><i/> On-chain & confirmed</span></div><div className="ob-float-card rate"><small>Your savings rate</small><strong>10%</strong><div><i style={{width:"40%"}}/></div></div><div className="ob-float-card approval"><span><I n="shield"/></span><div><b>You stay in control</b><small>Transfers require wallet approval</small></div></div></div>
      </section>}
      {step===-1&&<Login back={()=>go(0)} createAccount={()=>go(1)} testLogin={()=>{toast("Test account loaded","Authentication skipped for this simulation.","info");go(2)}} submit={(email,password)=>{if(!email||!password){toast("Sign in failed","Enter both an email address and password.","error");return}toast("Signed in","Welcome back. Continue connecting your wallet.");go(2)}}/>}
      {step===1&&<Shell title="Create your account" desc="Set up your Ulysses account to manage your savings activity.">
        <div className="ob-form-grid"><Field label="Full name" value={name} setValue={setName} placeholder="Alex Morgan" error={errors.name}/><Field label="Email address" value={email} setValue={setEmail} placeholder="alex@example.com" error={errors.email}/><Field label="Password" type="password" value={password} setValue={setPassword} placeholder="Create a password" error={errors.password}/><Field label="Confirm password" type="password" value={confirm} setValue={setConfirm} placeholder="Repeat your password" error={errors.confirm}/></div>
        <div className="password-rules"><span className={password.length>=8?"met":""}><I n="check" s={12}/>8+ characters</span><span className={/[A-Z]/.test(password)?"met":""}><I n="check" s={12}/>One uppercase letter</span><span className={/[0-9]/.test(password)?"met":""}><I n="check" s={12}/>One number</span></div>
        <Check checked={terms} onChange={setTerms} label={<>I agree to the <a>Terms of Service</a> and <a>Privacy Policy</a>.</>}/>{errors.terms&&<p className="ob-error">{errors.terms}</p>}
        <Actions back={back} next={validateAccount} label={busy?"Creating account…":"Create account"} disabled={busy}/><p className="ob-signin">Already have an account? <button onClick={openLogin}>Sign in</button></p>
      </Shell>}
      {step===2&&<Shell title="Connect your Solana wallet" desc="Connect your existing wallet to link your savings activity to your Solana address." wide>
        <div className="wallet-options">{[["Phantom","P","The most popular wallet for Solana.","purple"],["Solflare","S","Secure Solana wallet and portfolio.","orange"],["Other wallet","···","View other supported wallet providers.","dark"]].map(w=><article key={w[0]} className={walletState==="connecting"&&provider===w[0]?"connecting":""}><span className={`wallet-logo ${w[3]}`}>{w[1]}</span><div><h3>{w[0]}</h3><p>{w[2]}</p></div><Btn kind="secondary" onClick={()=>connectWallet(w[0])} disabled={walletState==="connecting"}>{walletState==="connecting"&&provider===w[0]?"Connecting…":"Connect"}</Btn></article>)}</div>
        {walletState==="rejected"&&<Notice tone="error"><b>Connection rejected</b><p>Approve the request in your wallet to continue.</p></Notice>}
        <Notice><b>Your wallet stays yours</b><p>Your private keys and recovery phrase remain with your wallet. Ulysses never asks you to share them.</p></Notice><Actions back={back}/>
      </Shell>}
      {step===3&&<Shell title="Your wallet is connected" desc="Review your public wallet details before continuing.">
        <div className="connected-hero"><span className="wallet-logo purple">P</span><div><small>Connected with {provider}</small><b>7vKx...2Qm9</b></div><span className="ob-pill success"><i/>Connected</span></div>
        <div className="ob-summary"><SummaryRow label="Public wallet address" value={<>7vKx9A...2Qm9 <button onClick={()=>toast("Copied","Wallet address copied.")}><I n="copy" s={14}/></button></>}/><SummaryRow label="Network" value={<span className="ob-pill success"><i/>Solana Mainnet</span>}/><SummaryRow label="SOL balance" value="2.48 SOL"/><SummaryRow label="USDC balance" value="$1,840.26 USDC"/></div>
        <div className="ob-inline-actions"><button onClick={()=>{setWalletState("idle");go(2)}}>Disconnect</button><button onClick={()=>go(2)}>Connect another wallet</button></div><Actions back={back} next={next}/>
      </Shell>}
      {step===4&&<Shell title="How much would you like to save?" desc="Choose the percentage of eligible transactions you want to set aside." wide>
        <div className="rate-layout"><div><div className="rate-options">{[5,10,15,20].map(x=><button className={rate===x?"active":""} onClick={()=>setRate(x)} key={x}>{x}%</button>)}<button className={[5,10,15,20].includes(rate)?"":"active"} onClick={()=>setRate(12)}>Custom</button></div><div className="rate-slider"><div><span>Selected rate</span><strong>{rate}%</strong></div><input type="range" min="1" max="25" value={rate} onChange={e=>setRate(+e.target.value)}/><div><small>1%</small><small>25%</small></div></div></div><div className="example-card"><span>Illustrative example</span><p>If an eligible transaction is worth</p><strong>$100.00</strong><hr/><div><span>Proposed contribution</span><b>${rate}.00 USDC</b></div><small>Based on your {rate}% savings rate</small></div></div>
        <Notice><p>Ulysses identifies eligible transactions and calculates proposed savings contributions. Moving funds requires the supported authorization process.</p></Notice><Actions back={back} next={next}/>
      </Shell>}
      {step===5&&<Shell title="Customize your savings" desc="Set contribution limits and choose the wallet activity Ulysses should evaluate." wide>
        <div className="preference-layout"><div><h3>Contribution limits <em>Optional</em></h3><div className="ob-form-grid"><Field label="Minimum contribution" value={minimum} setValue={setMinimum} addon={<b className="field-addon">USDC</b>}/><Field label="Maximum contribution" value={maximum} setValue={setMaximum} addon={<b className="field-addon">USDC</b>}/></div><h3>Eligible transaction categories</h3><div className="category-grid">{[["Card purchases","Qualifying merchant and payment activity"],["Token swaps","Supported swaps with a clear USD value"],["Subscriptions","Recognized recurring payments"],["Incoming payments","Eligible received payments"],["NFT activity","Supported marketplace transactions"],["Wallet transfers","Classified transfers between wallets"]].map(c=><button className={categories.includes(c[0])?"selected":""} onClick={()=>toggleCat(c[0])} key={c[0]}><span>{categories.includes(c[0])&&<I n="check" s={13}/>}</span><div><b>{c[0]}</b><small>{c[1]}</small></div></button>)}</div></div><aside className="asset-card"><span>Savings asset</span><div><i>$</i><p><b>USD Coin</b><small>USDC · Solana</small></p><em>Supported</em></div><p>USDC is currently the only supported asset for Ulysses savings vaults.</p></aside></div>
        <Notice><p>Only supported and successfully classified activity is considered. Not every Solana transaction is eligible.</p></Notice><Actions back={back} next={next}/>
      </Shell>}
      {step===6&&<Shell title="Choose how you want to save" desc="Select the savings approach that works for your goal." wide>
        <div className="mode-grid"><ModeCard title="Flexible Savings" icon="wallet" selected={mode==="Flexible Savings"} onClick={()=>setMode("Flexible Savings")} desc="Save consistently while keeping access to your available funds." items={["No withdrawal target","Withdraw available funds whenever you choose","Track contributions","Monitor savings activity"]}/><ModeCard title="Target Savings" icon="target" selected={mode==="Target Savings"} onClick={()=>setMode("Target Savings")} desc="Set a savings target and work towards reaching it before withdrawing." items={["Set a target amount","Track progress towards your goal","Funds follow on-chain withdrawal rules","Withdraw after your target is reached"]}/></div>
        <Actions back={back} next={()=>go(mode==="Target Savings"?7:8)}/>
      </Shell>}
      {step===7&&<Shell title="Set your savings target" desc="Define the goal your Target Savings vault will work towards." wide>
        <div className="target-layout"><div><Field label="Goal name" value={goal} setValue={setGoal} placeholder="Emergency fund"/><Field label="Target amount" value={target} setValue={setTarget} addon={<b className="field-addon">USDC</b>}/><div className="target-facts"><SummaryRow label="Savings asset" value="USDC"/><SummaryRow label="Savings percentage" value={`${rate}%`}/><SummaryRow label="Connected wallet" value="7vKx...2Qm9"/></div></div><div className="target-preview"><span>Live target preview</span><h3>{goal||"Your savings goal"}</h3><div className="target-zero"><strong>$0.00</strong><small>of ${Number(target||0).toLocaleString(undefined,{minimumFractionDigits:2})}</small></div><div className="ob-bar"><i style={{width:"0%"}}/></div><div><small>0% funded</small><small>${Number(target||0).toLocaleString()} remaining</small></div></div></div>
        <Notice><p>Your savings remain subject to the target withdrawal rules. Withdrawal becomes available once your vault balance reaches the target, according to the program rules.</p></Notice><Check checked={ack} onChange={setAck} label="I understand that withdrawals are restricted until the target is reached."/><Actions back={back} next={next} disabled={!ack||!goal||!target}/>
      </Shell>}
      {step===8&&<Shell title="Review your savings setup" desc="Confirm your configuration before creating your on-chain vault." wide>
        <div className="review-grid"><Review title="Wallet" onEdit={()=>go(3)} rows={[["Provider",provider],["Wallet address","7vKx...2Qm9"],["Network","Solana Mainnet"]]}/><Review title="Savings preferences" onEdit={()=>go(4)} rows={[["Savings rate",`${rate}%`],["Contribution range",`$${minimum} – $${maximum} USDC`],["Categories",`${categories.length} selected`],["Savings asset","USDC"]]}/><Review title="Savings mode" onEdit={()=>go(6)} rows={[["Mode",mode],...(mode==="Target Savings"?[["Goal",goal],["Target",`$${Number(target).toLocaleString()} USDC`]]:[]),["Withdrawals",mode==="Target Savings"?"Available after target is reached":"Available at any time"]]}/></div>
        <Notice><b>Wallet approval required</b><p>Creating your savings vault submits an on-chain transaction. You will review and approve it in your connected wallet.</p></Notice><Check checked={reviewAck} onChange={setReviewAck} label="I confirm these settings and understand the applicable withdrawal conditions."/><Actions back={back} next={()=>{next();setTimeout(startVault,350)}} label="Create savings vault" disabled={!reviewAck}/>
      </Shell>}
      {step===9&&<Shell title="Create your savings vault" desc="Your personal savings vault is being prepared on Solana.">
        <div className="vault-process"><div className={`process-mark ${vaultStage===4?"done":""}`}>{vaultStage===4?<I n="check" s={26}/>:<span/>}</div><h3>{["Preparing transaction…","Waiting for wallet approval","Creating on-chain accounts","Confirming transaction","Vault created successfully"][vaultStage]}</h3><p>{vaultStage===1?"Open Phantom and approve the vault creation transaction.":vaultStage===2?"Your approved transaction has been submitted to Solana.":vaultStage===3?"Waiting for final blockchain confirmation. This can take a moment.":vaultStage===4?"The transaction is confirmed on-chain.":"Checking network and preparing vault instructions."}</p><span className="ob-pill success"><i/>Solana Mainnet operational</span></div>
        <div className="process-steps">{["Preparing vault","Wallet approval","Creating accounts","Confirming transaction","Vault created"].map((x,i)=><div className={i<vaultStage?"complete":i===vaultStage?"active":""} key={x}><span>{i<vaultStage?<I n="check" s={12}/>:i+1}</span><p><b>{x}</b><small>{i<vaultStage?"Complete":i===vaultStage?"In progress":"Waiting"}</small></p></div>)}</div>
        {vaultStage===1&&<Notice><b>Approval pending</b><p>This prototype simulates wallet approval automatically. Never approve a transaction you do not recognize.</p></Notice>}
        {vaultStage===4&&<Actions next={next} label="View vault details"/>}
      </Shell>}
      {step===10&&<Shell title="Your savings vault is ready" desc="Vault creation is confirmed. Monitoring is not active yet.">
        <div className="success-hero"><span><I n="check" s={26}/></span><h3>Confirmed on Solana</h3><p>Your personal savings vault was created successfully.</p></div>
        <div className="ob-summary"><SummaryRow label="Vault address" value={<>7gKd8V...9zP4 <button onClick={()=>toast("Copied","Vault address copied.")}><I n="copy" s={14}/></button></>}/><SummaryRow label="Connected wallet" value="7vKx...2Qm9"/><SummaryRow label="Savings asset" value="USDC"/><SummaryRow label="Savings mode" value={mode}/>{mode==="Target Savings"&&<SummaryRow label="Target amount" value={`$${Number(target).toLocaleString()} USDC`}/>}<SummaryRow label="Transaction signature" value={<>5kLx...r9T2 <I n="external" s={14}/></>}/></div>
        <Notice><p>Your vault is ready, but wallet monitoring is currently inactive. Continue to finish setup.</p></Notice><Actions next={next} label="Continue to monitoring setup"/>
      </Shell>}
      {step===11&&<Shell title="Activate wallet monitoring" desc="Allow Ulysses to monitor activity and calculate potential savings contributions." wide>
        <div className="monitor-layout"><div className="monitor-summary"><h3>Configuration summary</h3><SummaryRow label="Connected wallet" value={`${provider} · 7vKx...2Qm9`}/><SummaryRow label="Savings percentage" value={`${rate}%`}/><SummaryRow label="Eligible categories" value={`${categories.length} categories`}/><SummaryRow label="Savings asset" value="USDC"/><SummaryRow label="Savings mode" value={mode}/><SummaryRow label="Vault address" value="7gKd...9zP4"/></div><div className={`monitor-card ${monitor}`}><span><I n={monitor==="active"?"check":"spark"} s={25}/></span><p>Monitoring status</p><h3>{monitor==="inactive"?"Currently inactive":monitor==="pending"?"Activating monitoring…":monitor==="active"?"Monitoring active":"Activation failed"}</h3><small>{monitor==="active"?"Ulysses can now identify supported activity.":"No wallet activity is being monitored yet."}</small>{monitor!=="active"&&<Btn onClick={activate} disabled={monitor==="pending"}>{monitor==="pending"?"Activating…":"Activate monitoring"}</Btn>}</div></div>
        <Notice><p>Monitoring identifies relevant transactions and calculates proposed savings contributions. It does not independently authorize transfers from your wallet.</p></Notice>{monitor==="active"&&<Actions next={next} label="Finish setup"/>}
      </Shell>}
      {step===12&&<Shell title="You're ready to start saving" desc="Your Ulysses account and savings vault are ready.">
        <div className="completion-mark"><span><I n="check" s={30}/></span></div><div className="completion-list">{["Account created","Wallet connected","Savings preferences configured","Vault created","Monitoring activated"].map(x=><div key={x}><span><I n="check" s={13}/></span><b>{x}</b><small>Complete</small></div>)}</div><Btn onClick={onComplete}>Open dashboard <I n="arrow" s={16}/></Btn><p className="completion-note">You can update your savings rules and notification preferences at any time.</p>
      </Shell>}
    </main>
    {!isWelcome&&<footer className="ob-footer"><span>© 2025 Ulysses</span><div><button>Privacy</button><button>Terms</button><span><i/>Solana Mainnet</span></div></footer>}
    <div className="toast-stack">{toasts.map(t=><div className={`toast ${t.tone}`} key={t.id}><span><I n={t.tone==="error"?"info":"check"} s={15}/></span><div><b>{t.title}</b><p>{t.message}</p></div><button onClick={()=>setToasts(v=>v.filter(x=>x.id!==t.id))}><I n="close" s={14}/></button></div>)}</div>
  </div>;
}

function Login({back,createAccount,testLogin,submit}:{back:()=>void;createAccount:()=>void;testLogin:()=>void;submit:(email:string,password:string)=>void}) {
  const [email,setEmail]=useState("");
  const [password,setPassword]=useState("");
  const [remember,setRemember]=useState(false);
  return <section className="ob-shell login-shell"><div className="ob-heading"><h1>Welcome back</h1><p>Sign in to continue managing your Ulysses savings.</p></div><div className="ob-card"><Field label="Email address" value={email} setValue={setEmail} placeholder="alex@example.com"/><Field label="Password" type="password" value={password} setValue={setPassword} placeholder="Enter your password"/><div className="login-meta"><Check checked={remember} onChange={setRemember} label="Remember me"/><button>Forgot password?</button></div><Btn onClick={()=>submit(email,password)}>Sign in <I n="arrow" s={15}/></Btn><div className="login-divider"><span>or use the prototype</span></div><button className="test-login" onClick={testLogin}><span><I n="spark"/></span><div><b>Continue with test account</b><small>Skip authentication and continue onboarding</small></div><I n="arrow" s={15}/></button><p className="ob-signin">New to Ulysses? <button onClick={createAccount}>Create an account</button></p><div className="ob-actions"><Btn kind="secondary" onClick={back}><I n="back" s={15}/>Back to welcome</Btn></div></div></section>;
}

function Shell({title,desc,children,wide=false}:{title:string;desc:string;children:React.ReactNode;wide?:boolean}) {
  return <section className={`ob-shell ${wide?"wide":""}`}><div className="ob-heading"><h1>{title}</h1><p>{desc}</p></div><div className="ob-card">{children}</div></section>;
}
function Actions({back,next,label="Continue",disabled=false}:{back?:()=>void;next?:()=>void;label?:string;disabled?:boolean}) {
  return <div className="ob-actions">{back&&<Btn kind="secondary" onClick={back}><I n="back" s={15}/>Back</Btn>}{next&&<Btn onClick={next} disabled={disabled}>{label}<I n="arrow" s={15}/></Btn>}</div>;
}
function ModeCard({title,desc,items,selected,onClick,icon}:{title:string;desc:string;items:string[];selected:boolean;onClick:()=>void;icon:string}) {
  return <button className={`mode-card ${selected?"selected":""}`} onClick={onClick}><span className="mode-radio"><i/></span><span className="mode-icon"><I n={icon}/></span><h3>{title}</h3><p>{desc}</p><hr/>{items.map(x=><span className="mode-feature" key={x}><I n="check" s={13}/>{x}</span>)}</button>;
}
function Review({title,rows,onEdit}:{title:string;rows:string[][];onEdit:()=>void}) {
  return <article className="review-card"><div><h3>{title}</h3><button onClick={onEdit}>Edit</button></div>{rows.map(x=><SummaryRow label={x[0]} value={x[1]} key={x[0]}/>)}</article>;
}
