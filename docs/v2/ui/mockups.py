# Builds static mock-ups of the new v2 screens in v1's own design language.
import os
FONT = "file:///home/user/zinny/node_modules/@fontsource-variable/lexend/files/lexend-latin-wght-normal.woff2"
CSS = """
@font-face{font-family:"Lexend";src:url("FONTURL") format("woff2");font-weight:100 900}
:root{--ink:#14261f;--muted:#5d6b64;--faint:#66716a;--line:#e8e0cc;--canvas:#faf6ea;--surface:#fffdf7;--brand:#0b5e4c;--strong:#084a3c;--deep:#063a2f;--soft:#e3eee8;--gold:#d4a72a;--goldstrong:#86650a;--goldsoft:#f7eccb;--danger:#a8402c;--dangersoft:#f8e4dc}
*{box-sizing:border-box;margin:0;padding:0}
body{font-family:"Lexend",sans-serif;font-size:14px;color:var(--ink);background:var(--canvas);-webkit-font-smoothing:antialiased;line-height:1.45}
.shell{display:grid;grid-template-columns:232px 1fr;min-height:100vh}
.side{background:var(--deep);color:#dfe9e4;padding:26px 14px;display:flex;flex-direction:column;gap:2px}
.logo{display:flex;align-items:center;gap:9px;font-size:22px;font-weight:600;color:#fff;padding:0 10px;letter-spacing:-.02em}
.logo i{width:22px;height:22px;border-radius:6px;background:var(--brand);display:grid;place-items:center;font-style:normal;font-size:13px;color:var(--gold)}
.inst{font-size:12.5px;color:#9db5ab;padding:6px 10px 22px}
.nav{display:flex;align-items:center;justify-content:space-between;padding:8px 10px;border-radius:10px;font-size:13.5px;color:#c9d8d1}
.nav.on{background:#0f4f41;color:#fff}
.nav b{font-weight:500;background:var(--gold);color:var(--deep);border-radius:99px;font-size:11.5px;padding:0 7px}
.main{padding:28px 36px 44px;max-width:1048px}
.crumb{font-size:13px;color:var(--muted);margin-bottom:14px}
h1{font-size:30px;font-weight:600;letter-spacing:-.02em;line-height:1.15}
h2{font-size:16px;font-weight:600;margin-bottom:12px}
.sub{color:var(--muted);font-size:13.5px}
.board{background:var(--deep);background-image:linear-gradient(rgba(255,255,255,.045) 1px,transparent 1px),linear-gradient(90deg,rgba(255,255,255,.045) 1px,transparent 1px);background-size:28px 28px;border-radius:20px;color:var(--canvas);padding:30px 34px}
.board .date{font-size:13px;color:#a9c1b7;margin-bottom:6px}
.board ul{list-style:none;font-size:13.5px;color:#dbe7e1}
.board li{padding:3px 0 3px 16px;position:relative}
.board li::before{content:"";position:absolute;left:0;top:10px;width:6px;height:6px;border-radius:50%;background:var(--gold)}
.card{background:var(--surface);border:1px solid var(--line);border-radius:16px;padding:20px}
.btn{display:inline-flex;align-items:center;gap:6px;height:36px;padding:0 16px;border-radius:99px;font:500 13.5px "Lexend";border:0;white-space:nowrap}
.btn.p{background:var(--brand);color:var(--canvas)}
.btn.g{background:var(--gold);color:var(--deep)}
.btn.s{background:var(--surface);border:1px solid var(--line);color:var(--ink)}
.btn.q{color:var(--brand);padding:0 10px}
.btn.d{color:var(--danger);padding:0 10px}
.btn.od{border:1px solid rgba(250,246,234,.28);color:var(--canvas);background:transparent}
.btn svg{width:15px;height:15px;stroke:currentColor;fill:none;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}
.chip{display:inline-flex;align-items:center;border-radius:99px;padding:2px 10px;font-size:12px;font-weight:500;white-space:nowrap}
.chip.n{background:var(--canvas);color:var(--muted);box-shadow:inset 0 0 0 1px var(--line)}
.chip.b{background:var(--soft);color:var(--strong)}
.chip.g{background:var(--goldsoft);color:var(--goldstrong)}
.chip.od{background:rgba(250,246,234,.12);color:#e6efe9}
.av{width:40px;height:40px;border-radius:50%;background:var(--soft);color:var(--strong);display:grid;place-items:center;font-weight:600;font-size:13.5px;flex:none}
.seats{display:flex;flex-wrap:wrap;gap:5px}
.seats span{width:11px;height:11px;border-radius:4px;border:1px solid #d9cfb6}
.seats span.t{background:var(--brand);border-color:var(--brand)}
.seats span.me{background:var(--gold);border-color:var(--gold);box-shadow:0 0 0 3px rgba(212,167,42,.28)}
.row{display:flex;align-items:center;gap:14px}
.sp{flex:1}
.gold{background:var(--goldsoft);border-color:#ecd9a0}
.muted{color:var(--muted)}
.num{font-variant-numeric:tabular-nums}
.id{font-size:13px;letter-spacing:.04em;color:var(--muted);font-variant-numeric:tabular-nums}
""".replace("FONTURL", FONT)
ICON = {
 "seat": '<svg viewBox="0 0 24 24"><path d="M5 12V6a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v6M4 12h16v5H4zM7 17v3M17 17v3"/></svg>',
 "edit": '<svg viewBox="0 0 24 24"><path d="M4 20h4L19 9l-4-4L4 16v4zM14 6l4 4"/></svg>',
 "send": '<svg viewBox="0 0 24 24"><path d="M21 3 10 14M21 3l-7 18-4-7-7-4 18-7z"/></svg>',
 "move": '<svg viewBox="0 0 24 24"><path d="M4 8h13l-3-3M20 16H7l3 3"/></svg>',
 "leave": '<svg viewBox="0 0 24 24"><path d="M15 4h4v16h-4M10 8l4 4-4 4M14 12H4"/></svg>',
 "key": '<svg viewBox="0 0 24 24"><circle cx="8" cy="15" r="4"/><path d="M11 12l9-9M16 7l3 3"/></svg>',
 "check": '<svg viewBox="0 0 24 24"><path d="M5 12l5 5 9-10"/></svg>',
 "open": '<svg viewBox="0 0 24 24"><path d="M9 6l6 6-6 6"/></svg>',
 "search": '<svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="6"/><path d="M16 16l4 4"/></svg>',
}
def btn(kind, label, icon=None): return f'<span class="btn {kind}">{ICON[icon] if icon else ""}{label}</span>'
def seats(limit, taken, me=False):
    s = "".join('<span class="t"></span>' for _ in range(taken))
    if me: s += '<span class="me"></span>'
    s += "".join("<span></span>" for _ in range(limit - taken - (1 if me else 0)))
    return f'<div class="seats">{s}</div>'
def side(active, arrivals=3):
    items = [("Dashboard", None), ("Arrivals", arrivals), ("Products", None), ("Marketplace", None), ("Users", None), ("Leaderboard", None), ("Finance", None), ("Website", None), ("Insights", None), ("Settings", None)]
    nav = "".join(f'<div class="nav{" on" if n == active else ""}"><span>{n}</span>{f"<b>{c}</b>" if c else ""}</div>' for n, c in items)
    return f'<aside class="side"><div class="logo"><i>z</i>zinny</div><div class="inst">Sahyog Coaching Classes</div>{nav}</aside>'
def page(name, active, body, extra_css="", arrivals=3):
    html = f'<!doctype html><html><head><meta charset="utf-8"><style>{CSS}{extra_css}</style></head><body><div class="shell">{side(active, arrivals)}<main class="main">{body}</main></div></body></html>'
    open(f"{name}.html", "w").write(html)

# ───────────── 1. Arrivals ─────────────
def arrival(init, name, paid, when, product, batch_html, cls=""):
    return f'''<div class="card arr {cls}"><div class="who"><div class="row"><div class="av">{init}</div><div><div style="font-weight:600;font-size:15px">{name}</div><div class="sub">{paid}</div></div></div><div class="sub" style="margin-top:12px">Bought <span style="color:var(--ink)">{product}</span> · {when}</div></div><div class="to">{batch_html}</div></div>'''
b1 = f'<div class="bt">JEE Main 2027, Morning</div><div class="sub">Mon, Wed, Fri · 7 to 9 am · 22 of 30 seats taken</div><div style="margin:12px 0 14px">{seats(30,22,True)}</div><div class="row">{btn("p","Place in Morning batch","seat")}{btn("q","Choose another batch")}</div>'
b2 = f'<div class="note">Paid ₹20,000. The fee is ₹18,000.</div><div class="bt">JEE Main 2027, Morning</div><div class="sub">Mon, Wed, Fri · 7 to 9 am · 22 of 30 seats taken</div><div style="margin:12px 0 14px">{seats(30,22,True)}</div><div class="row">{btn("p","Place in Morning batch","seat")}{btn("q","Choose another batch")}</div>'
b3 = f'<div class="note">NEET Crash, Weekend is full. Evening has 9 seats free.</div><div class="bt">NEET Crash Course, Evening</div><div class="sub">Tue, Thu · 6 to 8 pm · 16 of 25 seats taken</div><div style="margin:12px 0 14px">{seats(25,16,True)}</div><div class="row">{btn("p","Place in Evening batch","seat")}{btn("q","Choose another batch")}</div>'
page("1-arrivals", "Arrivals", f'''
<div class="board"><div class="row" style="align-items:flex-end"><div><div class="date">Wednesday, 2 December</div><h1>3 students are waiting for a seat</h1>
<div class="row" style="margin-top:20px;gap:10px">{btn("g","Place all 3 where suggested","seat")}{btn("od","Go one by one")}</div></div><div class="sp"></div>
<ul><li>All 3 paid on your website</li><li>1 paid more than the fee</li><li>1 batch is full</li></ul></div></div>
<div style="display:grid;gap:14px;margin-top:22px">
{arrival("RS","Riya Shah","Paid ₹18,000 on sahyogcoachingclasses.com","20 minutes ago","JEE Main 2027 (Morning)",b1)}
{arrival("AM","Arjun Mehta","Paid ₹20,000 on sahyogcoachingclasses.com","1 hour ago","JEE Main 2027 (Morning)",b2,"gold")}
{arrival("FK","Fatima Khan","Paid ₹9,500 on sahyogcoachingclasses.com","yesterday, 6:40 pm","NEET Crash Course (Weekend)",b3,"gold")}
</div>
<p class="sub" style="margin-top:18px">The gold seat is the one this student would take. Placing a student sends them their timetable and a link to their classes.</p>
''', """
.arr{display:grid;grid-template-columns:1fr 1.25fr;gap:28px;padding:22px 24px}
.arr .to{border-left:1px solid var(--line);padding-left:28px}
.arr.gold .to{border-color:#ecd9a0}
.bt{font-weight:600;font-size:15px}
.arr .seats{max-width:236px}
.note{background:rgba(212,167,42,.2);color:var(--goldstrong);border-radius:10px;padding:7px 12px;font-size:13px;margin-bottom:12px;display:inline-block}
""")

# ───────────── 2. Student page ─────────────
def stop(label, when, state): return f'<div class="stop {state}"><i></i><b>{label}</b><span>{when}</span></div>'
att = "".join(f'<span class="{c}"></span>' for c in "pppplpppappp")
page("2-student", "Users", f'''
<div class="crumb">Users / Students / Riya Shah</div>
<div class="board idc">
 <div class="row" style="gap:20px;align-items:flex-start">
  <div class="photo">RS</div>
  <div><div class="idno">SCC / 26 / 0042</div><h1>Riya Shah</h1>
   <div class="row" style="gap:8px;margin-top:10px"><span class="chip od">From your website</span><span class="chip od">JEE Main 2027, Morning</span><span class="chip od">Science</span></div></div>
 </div>
 <div class="journey">{stop("Signed up","28 Nov","done")}{stop("Paid ₹18,000","28 Nov","done")}{stop("Placed","28 Nov, by rule","done")}{stop("First class","Mon, 7 am","now")}{stop("Certificate","","todo")}</div>
</div>
<div class="row" style="margin:14px 0 22px;gap:4px">{btn("q","Edit details","edit")}{btn("q","Send sign-in link","send")}{btn("q","Move batch","move")}<div class="sp"></div>{btn("d","Mark as left","leave")}</div>
<div style="display:grid;grid-template-columns:1fr 1fr;gap:16px">
 <div class="card"><h2>Details</h2><dl>
  <dt>Mobile</dt><dd class="num">98200 41 127</dd><dt>Email</dt><dd>riya.shah@example.com</dd>
  <dt>Guardian</dt><dd>Meena Shah · <span class="num">98200 41 100</span></dd><dt>School</dt><dd>Class 11, St Xavier's</dd><dt>City</dt><dd>Ahmedabad</dd></dl>
  <p class="sub" style="margin-top:14px;padding-top:12px;border-top:1px solid var(--line)">Your website also sent: heard about us from Instagram.</p></div>
 <div style="display:grid;gap:16px">
  <div class="card"><div class="row"><h2 style="margin:0">Attendance</h2><div class="sp"></div><span class="num" style="font-weight:600">10 of 12</span></div>
   <div class="att">{att}</div><p class="sub">One late on 14 Nov. One absent on 24 Nov.</p></div>
  <div class="card"><div class="row"><h2 style="margin:0">Fees</h2><div class="sp"></div><span class="chip b">Paid in full</span></div>
   <p style="margin-top:10px"><span class="num" style="font-weight:600">₹18,000</span> on your website, 28 Nov</p><p class="sub">Invoice SCC/26-27/00042</p></div>
 </div>
</div>
<div class="card" style="margin-top:16px"><h2>What has happened</h2>
 <div class="say"><span>Today</span>Asha Admin sent Riya a sign-in link.</div>
 <div class="say"><span>28 Nov</span>Placed in JEE Main 2027, Morning by your website rule.</div>
 <div class="say"><span>28 Nov</span>Signed up and paid ₹18,000 on your website. Student ID SCC/26/0042 given.</div>
</div>
''', """
.idc{padding:28px 34px 26px}
.photo{width:76px;height:76px;border-radius:50%;background:#0f4f41;display:grid;place-items:center;font-size:24px;font-weight:600;color:var(--canvas);box-shadow:0 0 0 2px var(--deep),0 0 0 4px var(--gold)}
.idno{font-size:13px;letter-spacing:.14em;color:#a9c1b7;margin-bottom:4px;font-variant-numeric:tabular-nums}
.journey{display:grid;grid-template-columns:repeat(5,1fr);margin-top:30px;position:relative}
.journey::before{content:"";position:absolute;left:6px;right:20%;top:6px;height:2px;background:rgba(250,246,234,.22)}
.stop{position:relative;font-size:13px}
.stop i{display:block;width:14px;height:14px;border-radius:50%;background:var(--canvas);margin-bottom:10px;position:relative}
.stop.now i{background:var(--gold);box-shadow:0 0 0 5px rgba(212,167,42,.28)}
.stop.todo i{background:var(--deep);box-shadow:inset 0 0 0 2px rgba(250,246,234,.35)}
.stop b{display:block;font-weight:500;color:var(--canvas)}
.stop span{color:#a9c1b7;font-size:12.5px}
.stop.todo b{color:#8fa99f}
dl{display:grid;grid-template-columns:96px 1fr;row-gap:9px;font-size:14px}
dt{color:var(--muted)}
.att{display:flex;gap:6px;margin:14px 0 10px}
.att span{width:16px;height:16px;border-radius:5px;background:var(--brand)}
.att span.l{background:var(--gold)}
.att span.a{background:transparent;border:1.5px solid var(--danger)}
.say{display:grid;grid-template-columns:70px 1fr;padding:9px 0;border-top:1px solid var(--line);font-size:14px}
.say:first-of-type{border-top:0}
.say span{color:var(--muted);font-size:13px}
""")

# ───────────── 3. Website connection ─────────────
def step(n, title, text, state, action):
    mark = f'<span class="tick">{ICON["check"]}</span>' if state == "done" else f'<span class="n">{n}</span>'
    return f'<div class="card st {"gold" if state=="now" else ""}"><div class="row" style="gap:10px">{mark}<b>{title}</b></div><p class="sub" style="margin:8px 0 14px">{text}</p>{action}</div>'
def match(name, seen, choice, state=""):
    return f'<div class="match {state}"><div><b>{name}</b><div class="sub">{seen}</div></div><span class="arrow"></span><div class="pick {state}">{choice}<svg viewBox="0 0 24 24"><path d="M7 10l5 5 5-5"/></svg></div></div>'
page("3-website", "Settings", f'''
<div class="crumb">Settings / Website connection</div>
<div class="board">
 <h1>Your website is talking to Zinny</h1>
 <div class="wire"><span class="end">sahyogcoachingclasses.com</span><span class="line"><i></i></span><span class="end z">zinny</span></div>
 <div class="row" style="gap:28px;font-size:13.5px;color:#dbe7e1"><span>Last heard 2 minutes ago</span><span>41 sign-ups and 38 orders this month</span><span>Nothing failed</span></div>
</div>
<div style="display:grid;grid-template-columns:repeat(3,1fr);gap:14px;margin-top:22px">
{step(1,"Key","Your website's password for Zinny. Live key ending 7f3a, made 28 Nov.","done",btn("s","Make a new key","key"))}
{step(2,"Courses","Tell Zinny which batch each course on your website fills. 1 is new.","now",btn("p","Match 1 course"))}
{step(3,"Button","Go to my classes is on your website and was last used 6 minutes ago.","done",btn("s","Copy the button code"))}
</div>
<div class="card" style="margin-top:16px"><div class="row"><h2 style="margin:0">Courses on your website</h2><div class="sp"></div><span class="sub">They appear here by themselves the first time someone buys one.</span></div>
 <div style="margin-top:8px">
 {match("JEE Main 2027 (Morning)","31 orders","Put in JEE Main 2027, Morning")}
 {match("NEET Crash Course (Weekend)","7 orders","Ask me each time")}
 {match("Foundation, Class 10","New. First order yesterday.","Choose a batch","new")}
 </div></div>
<div class="card" style="margin-top:16px"><h2>Heard from your website</h2>
 <div class="say"><span>2 min ago</span>Riya Shah signed up and paid ₹18,000. Placed in JEE Main 2027, Morning.</div>
 <div class="say"><span>1 hour ago</span>Arjun Mehta paid ₹20,000 for JEE Main 2027 (Morning). The fee is ₹18,000, so he is waiting in Arrivals.</div>
 <div class="say"><span>Yesterday</span>An order arrived for Foundation, Class 10. No batch is matched yet, so it is waiting in Arrivals.</div>
 <div class="say"><span>Yesterday</span>Kabir Jain signed up. No order yet.</div>
</div>
''', """
.wire{display:flex;align-items:center;gap:0;margin:26px 0 22px}
.end{border:1px solid rgba(250,246,234,.3);border-radius:99px;padding:8px 16px;font-size:14px;white-space:nowrap}
.end.z{background:var(--brand);border-color:var(--brand);font-weight:600;letter-spacing:-.01em}
.line{flex:1;height:2px;background:repeating-linear-gradient(90deg,rgba(250,246,234,.4) 0 6px,transparent 6px 12px);position:relative}
.line i{position:absolute;left:62%;top:-5px;width:12px;height:12px;border-radius:50%;background:var(--gold);box-shadow:0 0 0 5px rgba(212,167,42,.28)}
.st b{font-size:15px}
.tick,.n{width:24px;height:24px;border-radius:50%;display:grid;place-items:center;flex:none;font-size:12.5px;font-weight:600}
.tick{background:var(--brand);color:var(--canvas)}.tick svg{width:14px;height:14px;stroke:currentColor;fill:none;stroke-width:2.4;stroke-linecap:round;stroke-linejoin:round}
.n{background:var(--gold);color:var(--deep)}
.match{display:grid;grid-template-columns:1fr 60px 1fr;align-items:center;padding:13px 0;border-top:1px solid var(--line)}
.match:first-child{border-top:0}
.match b{font-weight:500;font-size:14.5px}
.arrow{height:2px;background:var(--line);margin:0 14px;position:relative}
.arrow::after{content:"";position:absolute;right:-1px;top:-3px;width:8px;height:8px;border-top:2px solid var(--line);border-right:2px solid var(--line);transform:rotate(45deg)}
.pick{border:1px solid var(--line);border-radius:12px;padding:9px 14px;display:flex;justify-content:space-between;align-items:center;background:var(--canvas);font-size:14px}
.pick svg{width:16px;height:16px;stroke:var(--muted);fill:none;stroke-width:1.8;stroke-linecap:round}
.pick.new{background:var(--goldsoft);border-color:#ecd9a0;color:var(--goldstrong);font-weight:500}
.match.new .sub{color:var(--goldstrong)}
.say{display:grid;grid-template-columns:92px 1fr;padding:10px 0;border-top:1px solid var(--line);font-size:14px}
.say:first-of-type{border-top:0}
.say span{color:var(--muted);font-size:13px}
""")

# ───────────── 4. Students list ─────────────
def srow(init, name, sid, batch, source, fee, feecls, att):
    dots = "".join(f'<span class="{c}"></span>' for c in att)
    return f'<div class="srow"><div class="row"><div class="av">{init}</div><div><b>{name}</b><div class="id">{sid}</div></div></div><div>{batch}</div><div><span class="chip n">{source}</span></div><div><span class="chip {feecls}">{fee}</span></div><div class="mini">{dots}</div>{ICON["open"]}</div>'
page("4-students", "Users", f'''
<div class="row" style="margin-bottom:18px"><h1>Students</h1><div class="sp"></div>{btn("s","Import a list")}{btn("p","Add a student")}</div>
<div class="find">{ICON["search"]}<span>Search by name, mobile or student ID</span></div>
<div class="row" style="gap:8px;margin:14px 0 18px"><span class="f on">Everyone <i>248</i></span><span class="f">From your website <i>201</i></span><span class="f">Added by staff <i>39</i></span><span class="f">Marketplace <i>8</i></span><div class="sp"></div><span class="f gold">Waiting for a seat <i>3</i></span><span class="f">Fees due <i>12</i></span></div>
<div class="card" style="padding:4px 20px">
<div class="srow head"><div>Student</div><div>Batch</div><div>Came from</div><div>Fees</div><div>Last 8 classes</div><span></span></div>
{srow("RS","Riya Shah","SCC/26/0042","JEE Main 2027, Morning","Website","Paid","b","pppplppp")}
{srow("AM","Arjun Mehta","SCC/26/0043","<span class='chip g'>Waiting for a seat</span>","Website","Paid","b","")}
{srow("DK","Diya Kapoor","SCC/26/0017","JEE Main 2027, Morning","Website","₹6,000 due 10 Dec","g","pppppppp")}
{srow("IG","Ishaan Gupta","SCC/26/0009","NEET Crash Course, Evening","Added by staff","Paid","b","ppappplp")}
{srow("TI","Tara Iyer","SCC/26/0031","Foundation, Class 10","Website","Paid","b","pppppppa")}
{srow("RD","Rohan Das","SCC/25/0188","JEE Main 2027, Morning","Marketplace","Paid","b","plpppppp")}
</div>
''', """
.find{display:flex;align-items:center;gap:10px;height:46px;border:1px solid var(--line);background:var(--surface);border-radius:14px;padding:0 16px;color:var(--muted)}
.find svg{width:18px;height:18px;stroke:currentColor;fill:none;stroke-width:1.8;stroke-linecap:round}
.f{border:1px solid var(--line);background:var(--surface);border-radius:99px;padding:6px 14px;font-size:13.5px}
.f i{font-style:normal;color:var(--muted);margin-left:4px;font-variant-numeric:tabular-nums}
.f.on{background:var(--brand);border-color:var(--brand);color:var(--canvas)}.f.on i{color:#b9d3c9}
.f.gold{background:var(--goldsoft);border-color:#ecd9a0;color:var(--goldstrong)}.f.gold i{color:var(--goldstrong)}
.srow{display:grid;grid-template-columns:1.5fr 1.4fr .9fr 1fr .9fr 20px;align-items:center;gap:12px;padding:13px 0;border-top:1px solid var(--line);font-size:14px}
.srow.head{border-top:0;color:var(--muted);font-size:13px;padding:12px 0 8px}
.srow b{font-weight:500}
.srow svg{width:16px;height:16px;stroke:var(--muted);fill:none;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}
.mini{display:flex;gap:4px}
.mini span{width:11px;height:11px;border-radius:4px;background:var(--brand)}
.mini span.l{background:var(--gold)}.mini span.a{background:transparent;border:1.5px solid var(--danger)}
""")

# ───────────── 5. First visit, phone ─────────────
open("5-first-visit.html", "w").write(f'''<!doctype html><html><head><meta charset="utf-8"><style>{CSS}
body{{padding:0}}
.top{{display:flex;align-items:center;gap:8px;padding:16px 20px;font-size:13px;color:var(--muted)}}
.top b{{font-size:17px;color:var(--brand);letter-spacing:-.02em;font-weight:600}}
.wrap{{padding:6px 20px 28px}}
.hello{{background:var(--deep);background-image:linear-gradient(rgba(255,255,255,.045) 1px,transparent 1px),linear-gradient(90deg,rgba(255,255,255,.045) 1px,transparent 1px);background-size:24px 24px;border-radius:20px;color:var(--canvas);padding:24px 22px}}
.badge{{width:52px;height:52px;border-radius:14px;background:var(--canvas);color:var(--deep);display:grid;place-items:center;font-weight:700;font-size:22px;margin-bottom:16px}}
.hello h1{{font-size:26px}}
.hello p{{color:#c9dbd3;font-size:14px;margin-top:8px}}
.next{{margin-top:18px;border-top:1px solid rgba(250,246,234,.18);padding-top:14px;font-size:13.5px;color:#dbe7e1}}
.next b{{display:block;color:var(--canvas);font-weight:500;font-size:15px;margin-top:2px}}
.s{{display:grid;grid-template-columns:28px 1fr;gap:12px;padding:16px 0;border-top:1px solid var(--line)}}
.s:first-of-type{{border-top:0}}
.s .d{{width:24px;height:24px;border-radius:50%;border:1.5px solid #d9cfb6;display:grid;place-items:center;font-size:12px;color:var(--muted);font-weight:600}}
.s.now .d{{background:var(--gold);border-color:var(--gold);color:var(--deep)}}
.s b{{font-weight:500;font-size:15px}}
.s.later b{{color:var(--muted)}}
.code{{display:flex;gap:8px;margin:12px 0 10px}}
.code span{{width:42px;height:50px;border:1.5px solid var(--line);border-radius:12px;background:var(--surface);display:grid;place-items:center;font-size:20px;font-weight:500}}
.code span.f{{border-color:var(--brand)}}
</style></head><body>
<div class="top"><b>zinny</b><span>for Sahyog Coaching Classes</span></div>
<div class="wrap">
 <div class="hello"><div class="badge">S</div><h1>Welcome, Riya</h1><p>Sahyog Coaching Classes runs its classes here. Two quick things and you are in.</p>
  <div class="next">Your first class<b>Monday, 7 am · Physics with Mr Iyer</b></div></div>
 <div style="margin-top:10px">
  <div class="s now"><span class="d">1</span><div><b>Confirm your mobile</b><p class="sub">We sent a code to the number ending 127.</p>
   <div class="code"><span class="f">4</span><span class="f">1</span><span class="f">9</span><span></span><span></span><span></span></div><span class="btn q" style="padding:0">Send it again</span></div></div>
  <div class="s later"><span class="d">2</span><div><b>How your details are used</b><p class="sub">A short read, then one tap.</p></div></div>
 </div>
 <span class="btn p" style="width:100%;justify-content:center;height:46px;margin-top:8px;font-size:15px">Continue</span>
</div></body></html>''')
print("built")
