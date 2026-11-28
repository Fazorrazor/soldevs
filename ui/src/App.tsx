import { useState } from "react";
import Onboarding from "./Onboarding";

type Page = "Overview" | "My Savings" | "Transactions" | "Savings Rules" | "Withdrawals" | "Notifications" | "Settings";

const nav: { name: Page; icon: string }[] = [
  { name: "Overview", icon: "grid" }, { name: "My Savings", icon: "vault" },
  { name: "Transactions", icon: "swap" }, { name: "Savings Rules", icon: "sliders" },
  { name: "Withdrawals", icon: "arrow" }, { name: "Notifications", icon: "bell" },
  { name: "Settings", icon: "settings" },
];

const path: Record<string, string> = {
  grid: "M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z",
  vault: "M4 7h16v13H4zM7 7V4h10v3M8 13h8M12 10v6",
  swap: "M7 7h12m0 0-3-3m3 3-3 3M17 17H5m0 0 3 3m-3-3 3-3",
  sliders: "M4 7h5m4 0h7M9 4v6M4 17h9m4 0h3M17 14v6",
  arrow: "M12 4v13m0 0 5-5m-5 5-5-5M5 20h14",
  bell: "M18 8a6 6 0 0 0-12 0c0 7-3 7-3 7h18s-3 0-3-7M10 19h4",
  settings: "M12 15.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7M19 13.5l2-1.5-2-1.5-.5-2.2.8-2.4-2.4-1.2-1.8 1.6L13 5.5 12 3l-1 2.5-2.1.8-1.8-1.6-2.4 1.2.8 2.4L5 10.5 3 12l2 1.5.5 2.2-.8 2.4 2.4 1.2 1.8-1.6 2.1.8 1 2.5 1-2.5 2.1-.8 1.8 1.6 2.4-1.2-.8-2.4z",
  search: "M11 18a7 7 0 1 1 0-14 7 7 0 0 1 0 14m5-2 4 4",
  chevron: "m8 10 4 4 4-4", close: "M6 6l12 12M18 6 6 18",
  menu: "M4 6h16M4 12h16M4 18h16", check: "m5 12 4 4L19 6",
  copy: "M8 8h11v11H8zM5 16H4V5h11v1", external: "M14 5h5v5M19 5l-9 9M18 13v6H5V6h6",
  calendar: "M5 5h14v15H5zM8 3v4m8-4v4M5 10h14",
  filter: "M4 6h16l-6 7v5l-4 2v-7z", user: "M12 13a4 4 0 1 0 0-8 4 4 0 0 0 0 8M4 21a8 8 0 0 1 16 0",
  eye: "M2 12s4-6 10-6 10 6 10 6-4 6-10 6S2 12 2 12m10 3a3 3 0 1 0 0-6 3 3 0 0 0 0 6",
  info: "M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20m0-11v6m0-10v.1",
};

function Icon({ name, size = 18 }: { name: string; size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={path[name] || path.info} /></svg>;
}

function Button({ children, variant = "primary", onClick, icon }: { children: React.ReactNode; variant?: string; onClick?: () => void; icon?: string }) {
  return <button className={`btn ${variant}`} onClick={onClick}>{icon && <Icon name={icon} size={16} />}{children}</button>;
}

function Status({ children, tone = "green" }: { children: React.ReactNode; tone?: string }) {
  return <span className={`status ${tone}`}><i />{children}</span>;
}

function Card({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return <section className={`card ${className}`}>{children}</section>;
}

const sampleTx = [
  { title: "Jupiter swap", type: "Outgoing", date: "May 24, 2025", amount: "−$148.00", rate: "10%", contribution: "$14.80", status: "Confirmed", tone: "green" },
  { title: "Freelance payment", type: "Incoming", date: "May 22, 2025", amount: "+$850.00", rate: "10%", contribution: "$85.00", status: "Awaiting Approval", tone: "orange" },
  { title: "Solana Mobile", type: "Outgoing", date: "May 21, 2025", amount: "−$76.20", rate: "10%", contribution: "$7.62", status: "Calculated", tone: "blue" },
  { title: "Transfer received", type: "Incoming", date: "May 19, 2025", amount: "+$320.00", rate: "—", contribution: "—", status: "Excluded", tone: "gray" },
  { title: "Helius subscription", type: "Outgoing", date: "May 18, 2025", amount: "−$49.00", rate: "10%", contribution: "$4.90", status: "Failed", tone: "red" },
];

function Metric({ label, value, meta, icon }: { label: string; value: string; meta: string; icon: string }) {
  return <Card className="metric"><div className="metric-top"><span>{label}</span><b className="iconbox"><Icon name={icon} /></b></div><strong>{value}</strong><small>{meta}</small></Card>;
}

function Progress({ value = 68 }: { value?: number }) {
  return <div className="progress"><span style={{ width: `${value}%` }} /></div>;
}

function Overview({ go, mode }: { go: (p: Page) => void; mode: "Target"|"Flexible" }) {
  return <>
    <div className="welcome"><div><p className="eyebrow">Saturday, May 24</p><h1>Welcome back, Alex</h1><p>Your savings activity, all in one place.</p></div><Status>Monitoring active</Status></div>
    <div className="metrics">
      <Metric label="Total savings" value="$3,420.80" meta="USDC · +8.2% this month" icon="vault" />
      <Metric label="Total contributions" value="$4,185.20" meta="127 confirmed deposits" icon="swap" />
      <Metric label="Savings rate" value="10%" meta="Applied to eligible activity" icon="sliders" />
      <Metric label={mode==="Target"?"Savings goal":"Available balance"} value={mode==="Target"?"68%":"$3,420.80"} meta={mode==="Target"?"$1,579.20 remaining":"Available to withdraw"} icon="arrow" />
    </div>
    <div className="overview-grid">
      <Card className="chart-card">
        <div className="card-head"><div><h2>Savings activity</h2><p>Confirmed on-chain vault balance</p></div><div className="tabs"><button>Daily</button><button className="active">Weekly</button><button>Monthly</button></div></div>
        <div className="chart-value"><strong>$3,420.80</strong><span>+$286.40 this month</span></div>
        <div className="chart">
          <div className="ylabels"><span>$4k</span><span>$3k</span><span>$2k</span><span>$1k</span><span>$0</span></div>
          <svg viewBox="0 0 700 220" preserveAspectRatio="none"><defs><linearGradient id="fill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#f29a7e" stopOpacity=".32"/><stop offset="1" stopColor="#f29a7e" stopOpacity="0"/></linearGradient></defs><path className="area" d="M0 192 C70 184 92 164 145 170 S230 126 285 137 S375 104 420 110 S510 68 565 78 S650 34 700 38 V220H0Z" /><path className="line" d="M0 192 C70 184 92 164 145 170 S230 126 285 137 S375 104 420 110 S510 68 565 78 S650 34 700 38" /></svg>
          <div className="xlabels"><span>Apr 21</span><span>Apr 28</span><span>May 5</span><span>May 12</span><span>May 19</span><span>May 24</span></div>
        </div>
      </Card>
      {mode==="Target"?<Card className="goal-card"><div className="card-head"><div><h2>Emergency fund</h2><p>Target savings</p></div><Status tone="purple">In progress</Status></div><div className="goal-ring"><svg viewBox="0 0 120 120"><circle cx="60" cy="60" r="50"/><circle className="ring" cx="60" cy="60" r="50"/></svg><div><b>68%</b><span>complete</span></div></div><dl><div><dt>Current</dt><dd>$3,420.80</dd></div><div><dt>Target</dt><dd>$5,000.00</dd></div><div><dt>Remaining</dt><dd>$1,579.20</dd></div></dl><p className="locknote"><Icon name="info" size={16}/> Withdrawals unlock when your goal is reached.</p></Card>:<Card className="goal-card flexible-card"><div className="card-head"><div><h2>Flexible Savings</h2><p>Funds available when you need them</p></div><Status>Available</Status></div><div className="flexible-balance"><span>Available vault balance</span><strong>$3,420.80</strong><small>USDC</small></div><dl><div><dt>Contributions</dt><dd>$4,185.20</dd></div><div><dt>Withdrawals</dt><dd>$764.40</dd></div><div><dt>Availability</dt><dd>Any time</dd></div></dl><Button onClick={()=>go("Withdrawals")}>Withdraw funds</Button></Card>}
    </div>
    <div className="lower-grid">
      <Card><div className="card-head"><div><h2>Recent activity</h2><p>Latest wallet and contribution events</p></div><button className="text-btn" onClick={() => go("Transactions")}>View all →</button></div><ActivityRows short /></Card>
      <Card className="quick"><div className="card-head"><div><h2>Quick actions</h2><p>Manage your savings</p></div></div>{[["View savings","vault","My Savings"],["View transactions","swap","Transactions"],["Manage savings rules","sliders","Savings Rules"],["Withdraw funds","arrow","Withdrawals"]].map(a=><button key={a[0]} onClick={()=>go(a[2] as Page)}><span><Icon name={a[1]}/>{a[0]}</span><b>→</b></button>)}</Card>
    </div>
  </>;
}

function ActivityRows({ short = false }: { short?: boolean }) {
  return <div className="activity">{sampleTx.slice(0, short ? 4 : 5).map((t,i)=><div className="activity-row" key={t.title}><span className={`txicon t${i}`}><Icon name={i%2 ? "arrow":"swap"} size={17}/></span><div><b>{t.title}</b><small>{t.date}</small></div><div className="activity-amount"><b>{t.amount}</b><small>Contribution {t.contribution}</small></div><Status tone={t.tone}>{t.status}</Status></div>)}</div>;
}

function Savings({ mode }: { mode: "Target"|"Flexible" }) {
  return <>
    <div className="page-intro"><div><p className="eyebrow">Savings vault</p><h1>My Savings</h1><p>Track your confirmed deposits and on-chain vault balance.</p></div><Button icon="external">View on Explorer</Button></div>
    <Card className="balance-hero"><div><span className="hero-label">Total vault balance <Status>Active</Status></span><strong>$3,420.80 <em>USDC</em></strong><p>{mode} Savings{mode==="Target"?" · Emergency fund":""}</p></div><div className="vault-address"><span>Vault address</span><b>7gKd...9zP4</b><button><Icon name="copy"/></button></div></Card>
    <div className="two-col">
      {mode==="Target"?<Card><div className="card-head"><div><h2>Goal progress</h2><p>Emergency fund</p></div><Status tone="purple">Locked</Status></div><div className="progress-title"><strong>$3,420.80</strong><span>of $5,000.00</span></div><Progress/><div className="progress-meta"><span>68% funded</span><span>$1,579.20 remaining</span></div><div className="notice"><Icon name="info"/><div><b>Withdrawal lock is active</b><p>Funds become available when the $5,000 target is reached, according to the vault program rules.</p></div></div></Card>:<Card><div className="card-head"><div><h2>Available balance</h2><p>Flexible Savings</p></div><Status>Withdrawable</Status></div><div className="progress-title"><strong>$3,420.80</strong><span>USDC</span></div><div className="notice success-notice"><Icon name="check"/><div><b>Funds are available</b><p>You can request a withdrawal to your connected wallet at any time.</p></div></div><Button icon="arrow">Withdraw funds</Button></Card>}
      <Card><div className="card-head"><div><h2>Vault information</h2><p>Verified on-chain details</p></div></div><dl className="info-list"><div><dt>Vault created</dt><dd>Jan 08, 2025</dd></div><div><dt>Connected wallet</dt><dd>7vKx...2Qm9</dd></div><div><dt>Total deposits</dt><dd>$4,185.20</dd></div><div><dt>Total withdrawals</dt><dd>$764.40</dd></div><div><dt>Network</dt><dd><Status>Solana Mainnet</Status></dd></div></dl></Card>
    </div>
    <Card><div className="card-head"><div><h2>Vault activity</h2><p>Confirmed deposits and withdrawals only</p></div><div className="tabs"><button className="active">All</button><button>Deposits</button><button>Withdrawals</button></div></div><ActivityRows/></Card>
  </>;
}

function Transactions({ openDrawer }: { openDrawer: () => void }) {
  return <>
    <div className="page-intro"><div><p className="eyebrow">Wallet activity</p><h1>Transactions</h1><p>Review monitored transactions and each contribution stage.</p></div><Button variant="secondary" icon="external">Export</Button></div>
    <div className="metrics compact"><Metric label="Total incoming" value="$6,840" meta="This month" icon="arrow"/><Metric label="Total outgoing" value="$2,964" meta="This month" icon="swap"/><Metric label="Eligible transactions" value="28" meta="74% of activity" icon="check"/><Metric label="Total contributions" value="$429.60" meta="Confirmed on-chain" icon="vault"/></div>
    <Card className="table-card"><div className="table-tools"><div className="search"><Icon name="search"/><input placeholder="Search transactions..." /></div><button className="filter"><Icon name="calendar"/>May 1 – May 24</button><button className="filter"><Icon name="filter"/>All statuses</button></div><div className="filter-tabs">{["All","Incoming","Outgoing","Eligible","Excluded","Contributions","Failed"].map((x,i)=><button className={i===0?"active":""} key={x}>{x}</button>)}</div><TransactionTable open={openDrawer}/><div className="pagination"><span>Showing 1–5 of 38</span><div><button>←</button><button className="active">1</button><button>2</button><button>3</button><button>→</button></div></div></Card>
  </>;
}

function TransactionTable({ open }: { open: () => void }) {
  return <div className="table-wrap"><table><thead><tr><th>Transaction</th><th>Type</th><th>Date</th><th>Amount</th><th>Rate</th><th>Contribution</th><th>Status</th><th></th></tr></thead><tbody>{sampleTx.map(t=><tr key={t.title} onClick={open}><td><b>{t.title}</b><small>5kLx...r9T2</small></td><td>{t.type}</td><td>{t.date}</td><td><b>{t.amount}</b></td><td>{t.rate}</td><td>{t.contribution}</td><td><Status tone={t.tone}>{t.status}</Status></td><td><button><Icon name="chevron"/></button></td></tr>)}</tbody></table></div>;
}

function Rules({ edit, mode }: { edit: () => void; mode: "Target"|"Flexible" }) {
  return <>
    <div className="page-intro"><div><p className="eyebrow">Automation</p><h1>Savings Rules</h1><p>Choose how eligible wallet activity contributes to your vault.</p></div><Status>Rules active</Status></div>
    <Card className="rule-summary"><div><span>Current savings rule</span><h2>Save 10% of eligible transactions</h2><p>Contributions require your wallet authorization before any funds move.</p></div><Button onClick={edit}>Edit savings rate</Button></Card>
    <div className="two-col rules-grid">
      <Card><div className="card-head"><div><h2>Savings percentage</h2><p>Applied when a contribution is calculated</p></div><button className="text-btn" onClick={edit}>Edit</button></div><div className="rate-display"><strong>10%</strong><div><Progress value={40}/><span>Range: 1%–25%</span></div></div></Card>
      <Card><div className="card-head"><div><h2>Savings mode</h2><p>On-chain withdrawal conditions</p></div><Status tone={mode==="Target"?"purple":"green"}>{mode}</Status></div><div className="mode-row"><span className="iconbox"><Icon name="vault"/></span><div><b>{mode} Savings</b><p>{mode==="Target"?"Emergency fund · $5,000 target":"Available funds can be withdrawn"}</p></div></div><p className="locknote"><Icon name="info"/>{mode==="Target"?"Withdrawals remain locked until the target is reached.":"No withdrawal target applies to this vault."}</p></Card>
      <Card><div className="card-head"><div><h2>Eligible activity</h2><p>Transaction categories currently monitored</p></div><button className="text-btn">Manage</button></div><div className="chips">{["Card purchases","Token swaps","Subscriptions","Incoming payments"].map(x=><span key={x}><Icon name="check" size={14}/>{x}</span>)}</div></Card>
      <Card><div className="card-head"><div><h2>Contribution limits</h2><p>Per authorized contribution</p></div><button className="text-btn">Edit</button></div><dl className="info-list"><div><dt>Minimum contribution</dt><dd>$1.00 USDC</dd></div><div><dt>Maximum contribution</dt><dd>$250.00 USDC</dd></div></dl></Card>
      <Card><div className="card-head"><div><h2>Savings asset</h2><p>Asset deposited into your vault</p></div></div><div className="asset-row"><span className="usdc">$</span><div><b>USD Coin</b><p>USDC · Solana</p></div><Status>Verified</Status></div></Card>
      <Card><div className="card-head"><div><h2>Rule history</h2><p>Recent configuration changes</p></div></div><div className="history"><div><i/><span><b>Rate changed to 10%</b><small>May 02, 2025 · Approved by wallet</small></span></div><div><i/><span><b>Target updated to $5,000</b><small>Apr 16, 2025 · Program confirmed</small></span></div></div></Card>
    </div>
  </>;
}

function Withdrawals({ confirm, mode }: { confirm: () => void; mode: "Target"|"Flexible" }) {
  return <>
    <div className="page-intro"><div><p className="eyebrow">Vault transfers</p><h1>Withdrawals</h1><p>Manage available funds and review previous withdrawals.</p></div></div>
    <div className="two-col withdraw-grid">
      {mode==="Target"?<Card className="locked-card"><span className="big-icon"><Icon name="vault" size={24}/></span><Status tone="purple">Target savings · Locked</Status><h2>Your goal is 68% funded</h2><p>Withdrawals become available once your Emergency fund reaches $5,000.00.</p><div className="progress-title"><strong>$3,420.80</strong><span>of $5,000.00</span></div><Progress/><div className="progress-meta"><span>$1,579.20 remaining</span><span>68%</span></div><Button variant="disabled">Withdrawal unavailable</Button></Card>:<Card className="locked-card flexible-withdraw"><span className="big-icon"><Icon name="vault" size={24}/></span><Status>Flexible savings · Available</Status><h2>$3,420.80 USDC available</h2><p>Your confirmed vault balance can be withdrawn to your connected wallet.</p><dl className="info-list"><div><dt>Connected wallet</dt><dd>7vKx...2Qm9</dd></div><div><dt>Network</dt><dd>Solana Mainnet</dd></div></dl><Button onClick={confirm}>Start withdrawal</Button></Card>}
      <Card><div className="card-head"><div><h2>Withdrawal preview</h2><p>Flexible Savings form preview</p></div><Status tone="gray">Preview</Status></div><label>Destination wallet<input value="7vKx...2Qm9" readOnly /></label><label>Amount<div className="amount-input"><span>$</span><input placeholder="0.00"/><b>USDC</b></div></label><div className="form-summary"><span>Estimated network fee <b>&lt; $0.01</b></span><span>Amount to receive <b>$0.00</b></span></div><Button onClick={confirm}>Review withdrawal</Button><small className="wallet-note">Final approval always happens in your connected wallet.</small></Card>
    </div>
    <Card><div className="card-head"><div><h2>Withdrawal history</h2><p>Confirmed vault withdrawals</p></div></div><div className="empty-inline"><span className="iconbox"><Icon name="arrow"/></span><div><b>No withdrawals yet</b><p>Your confirmed withdrawals will appear here.</p></div></div></Card>
  </>;
}

const notices = [
  ["Contribution confirmed","Your $14.80 USDC contribution was confirmed on-chain.","8 min ago","green","vault"],
  ["Approval required","A contribution of $85.00 USDC is ready for wallet approval.","2 hrs ago","orange","check"],
  ["Transaction detected","We detected an outgoing transaction of $76.20.","Yesterday","blue","swap"],
  ["Savings target update","You’re now 68% of the way to your Emergency fund goal.","2 days ago","purple","arrow"],
  ["Contribution failed","A $4.90 contribution could not be submitted. No funds moved.","May 18","red","info"],
];

function Notifications() {
  const [read, setRead] = useState(false);
  return <>
    <div className="page-intro"><div><p className="eyebrow">Updates</p><h1>Notifications</h1><p>Stay informed about wallet monitoring and vault activity.</p></div><Button variant="secondary" onClick={()=>setRead(true)}>Mark all as read</Button></div>
    <div className="notification-layout"><Card className="notice-list"><div className="filter-tabs"><button className="active">All</button><button>Contributions</button><button>Wallet</button><button>Security</button></div>{notices.map((n,i)=><div className={`notice-row ${!read&&i<2?"unread":""}`} key={n[0]}><span className={`notice-icon ${n[3]}`}><Icon name={n[4]}/></span><div><b>{n[0]}</b><p>{n[1]}</p><small>{n[2]}</small></div>{!read&&i<2&&<i className="unread-dot"/>}<button>•••</button></div>)}</Card><Card className="preference-card"><span className="big-icon"><Icon name="bell"/></span><h2>Notification preferences</h2><p>Choose which savings, transaction and security updates you receive.</p><Button variant="secondary">Manage preferences</Button><div className="pref-stats"><span><b>In-app</b><Status>On</Status></span><span><b>Email</b><Status tone="gray">Off</Status></span></div></Card></div>
  </>;
}

function Toggle({ on = true }: { on?: boolean }) {
  const [enabled,setEnabled]=useState(on);
  return <button className={`toggle ${enabled?"on":""}`} role="switch" aria-checked={enabled} onClick={()=>setEnabled(!enabled)}><span/></button>;
}

const settingSections = [
  ["Profile","profile","user"],["Wallet","wallet","vault"],["Security & permissions","security","settings"],
  ["Notifications","notifications","bell"],["Preferences","preferences","sliders"],["Prototype lab","testing","eye"],["About","about","info"],
];

function Settings({ onLogout, onPreview, previewMode, setPreviewMode }: { onLogout: () => void; onPreview:()=>void; previewMode:"Target"|"Flexible"; setPreviewMode:(mode:"Target"|"Flexible")=>void }) {
  const route = window.location.hash.split("/")[3];
  const [active,setActive]=useState(settingSections.some(x=>x[1]===route)?route:"profile");
  const select=(slug:string)=>{setActive(slug);window.location.hash=`/dashboard/settings/${slug}`;};
  return <>
    <div className="page-intro"><div><p className="eyebrow">Account</p><h1>Settings</h1><p>Manage your profile, wallet permissions, and preferences.</p></div><span className="settings-context">{settingSections.find(x=>x[1]===active)?.[0]}</span></div>
    <div className="settings-layout">
      <aside className="settings-nav" aria-label="Settings sections">{settingSections.map(x=><button className={active===x[1]?"active":""} aria-current={active===x[1]?"page":undefined} onClick={()=>select(x[1])} key={x[1]}><Icon name={x[2]} size={16}/><span>{x[0]}</span><b>›</b></button>)}</aside>
      <div className="settings-content" key={active}>
        {active==="profile"&&<Card><div className="card-head"><div><h2>Profile</h2><p>Your personal account details</p></div><Button variant="secondary">Edit profile</Button></div><div className="profile-block"><span>AM</span><div><b>Alex Morgan</b><p>alex.morgan@example.com</p></div></div><div className="field-grid"><label>Full name<input value="Alex Morgan" readOnly/></label><label>Email address<input value="alex.morgan@example.com" readOnly/></label></div><div className="settings-note"><Icon name="info"/><p>Your profile identifies your Ulysses account. It does not change the identity attached to your wallet.</p></div></Card>}
        {active==="wallet"&&<Card><div className="card-head"><div><h2>Connected wallet</h2><p>Your wallet remains under your control</p></div><Status>Connected</Status></div><div className="wallet-setting"><span className="phantom">P</span><div><b>Phantom</b><p>7vKx...2Qm9 · Solana Mainnet</p></div><Button variant="secondary" icon="external">Explorer</Button></div><dl className="info-list"><div><dt>Public address</dt><dd>7vKx9A...2Qm9</dd></div><div><dt>Network</dt><dd>Solana Mainnet</dd></div><div><dt>Connection permission</dt><dd>Read public activity</dd></div></dl><div className="danger-zone"><div><b>Disconnect wallet</b><p>Monitoring pauses until a wallet is connected again.</p></div><Button variant="danger">Disconnect</Button></div></Card>}
        {active==="security"&&<Card><div className="card-head"><div><h2>Security & permissions</h2><p>Review access granted to Ulysses</p></div><Status>Protected</Status></div><div className="permission"><div><b>Wallet activity monitoring</b><p>Read-only access to public transaction activity</p></div><Status>Active</Status></div><div className="permission"><div><b>Contribution authorization</b><p>Each transfer requires explicit wallet approval</p></div><Status tone="blue">Per transaction</Status></div><div className="permission"><div><b>Connected application</b><p>Ulysses web application · Last used today</p></div><Button variant="danger">Revoke</Button></div><div className="settings-note"><Icon name="info"/><p>Ulysses never receives your private key or recovery phrase and cannot sign transactions for you.</p></div></Card>}
        {active==="notifications"&&<Card><div className="card-head"><div><h2>Notification preferences</h2><p>Control how you receive account updates</p></div></div>{[["In-app notifications","Important activity appears in your notification center",true],["Savings updates","Progress and contribution summaries",false],["Transaction updates","Detection, authorization, and confirmation status",true],["Security notifications","Wallet, permissions, and network alerts",true]].map(x=><div className="setting-row" key={String(x[0])}><div><b>{x[0]}</b><p>{x[1]}</p></div><Toggle on={Boolean(x[2])}/></div>)}</Card>}
        {active==="preferences"&&<Card><div className="card-head"><div><h2>Preferences</h2><p>Customize your dashboard experience</p></div></div><div className="field-grid custom-selects"><label>Display currency<select defaultValue="usd"><option value="usd">USD — US Dollar</option><option value="eur">EUR — Euro</option></select></label><label>Timezone<select defaultValue="est"><option value="est">UTC−05:00 — Eastern Time</option><option value="utc">UTC — Coordinated Universal Time</option></select></label><label>Theme<select defaultValue="system"><option value="system">System preference</option><option value="light">Light</option><option value="dark">Dark</option></select></label><label>Number format<select defaultValue="us"><option value="us">1,234.56</option><option value="eu">1.234,56</option></select></label></div><div className="settings-save"><span>Changes are saved to this prototype automatically.</span><Button>Save preferences</Button></div></Card>}
        {active==="testing"&&<Card><div className="card-head"><div><h2>Prototype lab</h2><p>Preview conditional product experiences without changing real data</p></div><Status tone="orange">Testing only</Status></div><div className="lab-warning"><Icon name="info"/><div><b>Local simulation controls</b><p>These controls only change what this prototype displays. They do not update a vault or submit transactions.</p></div></div><div className="lab-section"><span className="eyebrow">Savings mode preview</span><h3>Choose a vault experience</h3><p>Switch modes to inspect Overview, My Savings, Savings Rules, and Withdrawals.</p><div className="lab-mode-grid"><button className={previewMode==="Flexible"?"active":""} onClick={()=>setPreviewMode("Flexible")}><span className="mode-icon"><Icon name="vault"/></span><div><b>Flexible Savings</b><small>Available balance and open withdrawals</small></div><i>{previewMode==="Flexible"&&<Icon name="check" size={13}/>}</i></button><button className={previewMode==="Target"?"active":""} onClick={()=>setPreviewMode("Target")}><span className="mode-icon"><Icon name="arrow"/></span><div><b>Target Savings</b><small>Goal progress and locked withdrawals</small></div><i>{previewMode==="Target"&&<Icon name="check" size={13}/>}</i></button></div></div><div className="lab-preview"><div><span>Current preview</span><b>{previewMode} Savings</b></div><Status tone={previewMode==="Target"?"purple":"green"}>{previewMode==="Target"?"Target rules active":"Funds available"}</Status></div><div className="settings-save"><span>Navigate to another dashboard page to inspect this mode.</span><Button onClick={onPreview}>Preview overview</Button></div></Card>}
        {active==="about"&&<Card><div className="card-head"><div><h2>About Ulysses</h2><p>Product, program, and support information</p></div><span className="version-tag">Version 1.0</span></div><div className="about-product"><span className="brandmark"><i/><i/><i/><i/></span><div><b>Ulysses</b><p>Behavioural savings, built on Solana.</p></div></div><div className="about-links">{["Smart contract information","Terms of service","Privacy policy","System status","Help & support"].map(x=><button key={x}>{x}<Icon name="external" size={15}/></button>)}</div><div className="danger-zone"><div><b>Sign out of Ulysses</b><p>Return to the onboarding and sign-in experience.</p></div><Button variant="danger" onClick={onLogout}>Log out</Button></div></Card>}
      </div>
    </div>
  </>;
}

function Modal({ type, close }: { type: string | null; close: () => void }) {
  if (!type) return null;
  const withdrawal = type === "withdraw";
  return <div className="modal-backdrop" onMouseDown={close}><div className="modal" onMouseDown={e=>e.stopPropagation()}><button className="modal-close" onClick={close}><Icon name="close"/></button><span className="big-icon"><Icon name={withdrawal?"arrow":"sliders"} size={23}/></span><h2>{withdrawal?"Review withdrawal":"Edit savings percentage"}</h2><p>{withdrawal?"Confirm these details before requesting wallet approval.":"Choose the percentage calculated from each eligible transaction."}</p>{withdrawal?<><dl className="modal-summary"><div><dt>Withdrawal amount</dt><dd>$0.00 USDC</dd></div><div><dt>Destination</dt><dd>7vKx...2Qm9</dd></div><div><dt>Estimated fee</dt><dd>&lt; $0.01</dd></div><div><dt>Total amount</dt><dd>$0.00 USDC</dd></div></dl><div className="notice"><Icon name="info"/><p>Your Phantom wallet will ask for final approval. Ulysses cannot sign on your behalf.</p></div></>:<><div className="modal-rate"><strong>10%</strong><input type="range" min="1" max="25" defaultValue="10"/></div><div className="field-grid"><label>Custom percentage<input value="10%" readOnly/></label></div></>}<div className="modal-actions"><Button variant="secondary" onClick={close}>Cancel</Button><Button onClick={close}>{withdrawal?"Continue to wallet":"Save changes"}</Button></div></div></div>;
}

function Drawer({ close }: { close: () => void }) {
  return <div className="drawer-backdrop" onMouseDown={close}><aside className="drawer" onMouseDown={e=>e.stopPropagation()}><div className="drawer-head"><div><p className="eyebrow">Transaction details</p><h2>Jupiter swap</h2></div><button onClick={close}><Icon name="close"/></button></div><Status tone="green">Contribution confirmed</Status><div className="stage-list">{[["Transaction detected","May 24, 10:42 AM"],["Contribution calculated","10% · $14.80 USDC"],["Wallet authorized","May 24, 10:43 AM"],["Confirmed on-chain","May 24, 10:43 AM"]].map(x=><div key={x[0]}><span><Icon name="check" size={13}/></span><p><b>{x[0]}</b><small>{x[1]}</small></p></div>)}</div><dl className="detail-list"><div><dt>Signature</dt><dd>5kLx...r9T2 <Icon name="copy" size={14}/></dd></div><div><dt>Type</dt><dd>Outgoing · Swap</dd></div><div><dt>From</dt><dd>7vKx...2Qm9</dd></div><div><dt>To</dt><dd>JUP6...TaV4</dd></div><div><dt>Transaction amount</dt><dd>$148.00 USDC</dd></div><div><dt>Savings percentage</dt><dd>10%</dd></div><div><dt>Calculated contribution</dt><dd>$14.80 USDC</dd></div><div><dt>Deposit status</dt><dd><Status>Confirmed</Status></dd></div></dl><Button variant="secondary" icon="external">View on Solana Explorer</Button></aside></div>;
}

function Dashboard({ onLogout }: { onLogout: () => void }) {
  const dashboardRoutes: Record<string, Page> = {"overview":"Overview","savings":"My Savings","transactions":"Transactions","rules":"Savings Rules","withdrawals":"Withdrawals","notifications":"Notifications","settings":"Settings"};
  const pageRoutes: Record<Page, string> = {"Overview":"overview","My Savings":"savings","Transactions":"transactions","Savings Rules":"rules","Withdrawals":"withdrawals","Notifications":"notifications","Settings":"settings"};
  const routePage = dashboardRoutes[window.location.hash.replace("#/dashboard/","").split("/")[0]];
  const [page, setPage] = useState<Page>(routePage || "Overview");
  const [collapsed, setCollapsed] = useState(false);
  const [mobile, setMobile] = useState(false);
  const [modal, setModal] = useState<string|null>(null);
  const [drawer, setDrawer] = useState(false);
  const [headerMenu,setHeaderMenu]=useState<"wallet"|"notifications"|"profile"|null>(null);
  const [previewMode,setPreviewMode]=useState<"Target"|"Flexible">("Target");
  const choose = (p: Page) => {
    setPage(p);
    setHeaderMenu(null);
    window.location.hash=`/dashboard/${pageRoutes[p]}`;
    setMobile(false);
    document.getElementById("dashboard-workspace")?.scrollTo({top:0,behavior:"smooth"});
  };
  const openSettings=(section:string)=>{setPage("Settings");setHeaderMenu(null);window.location.hash=`/dashboard/settings/${section}`;document.getElementById("dashboard-workspace")?.scrollTo({top:0});};
  return <div className="app-shell">
    {mobile && <div className="mobile-overlay" onClick={()=>setMobile(false)}/>}
    <aside className={`sidebar ${collapsed?"collapsed":""} ${mobile?"mobile-open":""}`}>
      <div className="brand"><span className="brandmark"><i/><i/><i/><i/></span><b>ULYSSES</b></div>
      <nav aria-label="Dashboard navigation">{nav.map(n=><button key={n.name} className={page===n.name?"active":""} aria-current={page===n.name?"page":undefined} onClick={()=>choose(n.name)} title={n.name}><Icon name={n.icon}/><span>{n.name}</span>{n.name==="Notifications"&&<em>2</em>}</button>)}</nav>
      <div className="sidebar-bottom"><div className="monitor"><span><i/></span><div><b>Monitoring active</b><small>Solana Mainnet</small></div></div><button className="profile" onClick={()=>openSettings("profile")} title="Open profile settings"><span>AM</span><div><b>Alex Morgan</b><small>7vKx...2Qm9</small></div><Icon name="chevron"/></button><button className="collapse-btn" aria-label={collapsed?"Expand sidebar":"Collapse sidebar"} onClick={()=>setCollapsed(!collapsed)}><span>{collapsed?"Expand":"Collapse sidebar"}</span><b>‹</b></button></div>
    </aside>
    <div className="main">
      <header><div className="header-left"><button className="menu-btn" aria-label="Open navigation" onClick={()=>setMobile(true)}><Icon name="menu"/></button><div><span>Ulysses /</span><b>{page}</b></div></div><div className="header-actions"><Status>Solana Mainnet</Status><button className={`wallet ${headerMenu==="wallet"?"open":""}`} aria-label="Connected wallet menu" aria-expanded={headerMenu==="wallet"} onClick={()=>setHeaderMenu(headerMenu==="wallet"?null:"wallet")}><span className="phantom">P</span><b>7vKx...2Qm9</b><Icon name="chevron"/></button><button className={`header-icon ${headerMenu==="notifications"?"open":""}`} aria-label="Open notifications" aria-expanded={headerMenu==="notifications"} onClick={()=>setHeaderMenu(headerMenu==="notifications"?null:"notifications")}><Icon name="bell"/><i/></button><button className={`avatar ${headerMenu==="profile"?"open":""}`} aria-label="Open profile menu" aria-expanded={headerMenu==="profile"} onClick={()=>setHeaderMenu(headerMenu==="profile"?null:"profile")}>AM</button>
        {headerMenu&&<><button className="menu-scrim" aria-label="Close menu" onClick={()=>setHeaderMenu(null)}/><div className={`header-dropdown ${headerMenu}`}>
          {headerMenu==="wallet"&&<><div className="dropdown-title"><span className="phantom">P</span><div><b>Phantom</b><small>Connected · Mainnet</small></div><Status>Active</Status></div><div className="dropdown-address"><span>Wallet address</span><b>7vKx9A...2Qm9</b></div><button onClick={()=>openSettings("wallet")}><Icon name="vault"/><span><b>Wallet settings</b><small>Connection and permissions</small></span><em>›</em></button><button><Icon name="external"/><span><b>View on Explorer</b><small>Open public wallet activity</small></span></button></>}
          {headerMenu==="notifications"&&<><div className="dropdown-heading"><div><b>Notifications</b><small>2 unread updates</small></div><button onClick={()=>choose("Notifications")}>View all</button></div>{notices.slice(0,3).map((n,i)=><button className="dropdown-notice" onClick={()=>choose("Notifications")} key={n[0]}><span className={`notice-icon ${n[3]}`}><Icon name={n[4]} size={15}/></span><span><b>{n[0]}</b><small>{n[2]}</small></span>{i<2&&<i/>}</button>)}</>}
          {headerMenu==="profile"&&<><div className="dropdown-profile"><span>AM</span><div><b>Alex Morgan</b><small>alex.morgan@example.com</small></div></div><button onClick={()=>openSettings("profile")}><Icon name="user"/><span><b>Profile settings</b><small>Account and personal details</small></span><em>›</em></button><button onClick={()=>openSettings("security")}><Icon name="settings"/><span><b>Security</b><small>Permissions and connections</small></span><em>›</em></button><div className="dropdown-separator"/><button className="logout-action" onClick={onLogout}><Icon name="arrow"/><span><b>Log out</b><small>Return to sign in</small></span></button></>}
        </div></>}</div></header>
      <main id="dashboard-workspace" tabIndex={-1}><div className="page-stage" key={`${page}-${window.location.hash}`}>{page==="Overview"&&<Overview go={choose} mode={previewMode}/>} {page==="My Savings"&&<Savings mode={previewMode}/>} {page==="Transactions"&&<Transactions openDrawer={()=>setDrawer(true)}/>} {page==="Savings Rules"&&<Rules edit={()=>setModal("rate")} mode={previewMode}/>} {page==="Withdrawals"&&<Withdrawals confirm={()=>setModal("withdraw")} mode={previewMode}/>} {page==="Notifications"&&<Notifications/>} {page==="Settings"&&<Settings onLogout={onLogout} onPreview={()=>choose("Overview")} previewMode={previewMode} setPreviewMode={setPreviewMode}/>}</div></main>
    </div>
    <Modal type={modal} close={()=>setModal(null)}/>{drawer&&<Drawer close={()=>setDrawer(false)}/>}
  </div>;
}

export default function App() {
  const [onboarded, setOnboarded] = useState(window.location.hash.startsWith("#/dashboard"));
  const openDashboard = () => { window.location.hash="/dashboard/overview"; setOnboarded(true); };
  const logout = () => { window.location.hash="/onboarding/login"; setOnboarded(false); };
  return onboarded ? <Dashboard onLogout={logout} /> : <Onboarding onComplete={openDashboard} />;
}
