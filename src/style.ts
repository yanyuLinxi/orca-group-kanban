export const css = `
*{box-sizing:border-box}
:root{--bg:var(--orca-background,#f6f7fa);--ink:var(--orca-foreground,#202735);--paper:var(--orca-card,#fff);--border:var(--orca-border,#dfe3ea);--muted:var(--orca-muted-foreground,#606978);--fill:var(--orca-muted,#eef1f5);--accent:var(--orca-accent,#e7edfa);--blue:light-dark(#2363bd,#83baff);--red:light-dark(#c53042,#ff8a90);--green:light-dark(#20825c,#62ce9b);--amber:light-dark(#bd6609,#edaa58);--radius:var(--orca-radius,8px);font:13px/1.45 var(--orca-font-sans,system-ui,sans-serif);background:var(--bg);color:var(--ink)}
body{margin:0}#app{height:100dvh;display:flex;flex-direction:column;min-width:0}
button,input,select{font:inherit;border:1px solid transparent;color:inherit;background:none;border-radius:6px;padding:5px 8px;max-width:100%;min-width:0}
button,summary,select,.card{cursor:pointer}button:hover,summary:hover,button.active{background:var(--accent);color:var(--orca-accent-foreground,inherit)}
select,input{background:var(--paper);border-color:var(--border)}
:focus-visible{outline:2px solid var(--orca-ring,var(--blue));outline-offset:-2px}
nav,.line,header,footer,.pins,.urgent-title,.archive-row,.meta,.tabs,h3,.tools{display:flex;align-items:center;gap:6px}
nav,.pins{flex:none;overflow:auto;border-bottom:1px solid var(--border);padding:10px 14px;white-space:nowrap}
nav>*{flex-shrink:0}nav{gap:3px;background:var(--paper)}.pill{border-radius:18px;padding:5px 11px;display:flex;align-items:center;gap:7px}
.active{font-weight:600}.space{flex:1}.warning{background:var(--fill);padding:5px 16px;color:var(--amber)}
.dot{display:inline-block;width:7px;height:7px;flex:none;background:var(--muted);border-radius:50%}.decision{background:var(--amber)}.running{background:var(--blue)}.confirmed{background:var(--green)}.red{background:var(--red)}.danger{color:var(--red)}
main{display:flex;align-items:stretch;gap:12px;overflow:auto;padding:12px;min-height:0;flex:1}
.column,.rail{border:1px solid var(--border);border-radius:calc(var(--radius) + 3px);background:color-mix(in srgb,var(--fill) 60%,var(--bg));display:flex;flex-direction:column;min-height:0;overflow:hidden;flex:none}
.column{width:clamp(290px,23.5vw,390px)}.rail{width:43px}.rail button{height:100%;display:flex;flex-direction:column;align-items:center;gap:14px;padding:12px 3px}.rail b{color:var(--red)}.rail strong{writing-mode:vertical-rl;letter-spacing:3px;overflow:hidden}
header,footer{padding:11px 12px;border-bottom:1px solid var(--border);flex:none}header strong{font-size:14px}
.count,.tag,.wait{padding:1px 7px;border-radius:12px;font-size:11px;background:var(--accent);color:var(--muted)}.wait,.star{color:var(--blue)}
.stack,.body{overflow:auto;min-height:0;flex:1;padding:0 9px 10px;scrollbar-width:thin}
h3{font-size:12px;font-weight:550;color:var(--muted);margin:16px 4px 9px;gap:8px}
small,.summary,.meta,summary{font-size:12px;color:var(--muted)}h3 small{font-weight:400}
.card{background:var(--paper);color:var(--orca-card-foreground,var(--ink));border-radius:var(--radius);padding:9px 10px;border:1px solid var(--border);margin-bottom:7px;box-shadow:0 1px 2px #10162408}
.card:hover{border-color:color-mix(in srgb,var(--blue) 55%,var(--border))}
.clip{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0}
.line{min-height:24px}.line strong{flex:1}.icon{flex:none;display:grid;place-items:center;padding:0;width:22px;height:23px;font-size:15px;color:var(--muted)}
.tick{font-size:18px;margin-left:-4px}.quiet .tick{color:var(--green)}.quiet{padding-block:6px}.quiet strong{color:var(--muted);font-weight:500}
.tools{gap:1px}.tools .icon{font-size:13px}.tools button:not(:first-child):not(.kept){display:none}
.card:is(:hover,:focus-within) .tools button{display:grid}.kept{color:var(--amber)}
.summary{margin:4px 0 0 2px}.meta{font-size:11px;margin:8px 0 0 2px;gap:8px;white-space:nowrap}.meta time{margin-left:auto}
summary,.new{padding:9px;color:var(--muted)}.new{border-top:1px solid var(--border);border-radius:0}
.pins{gap:10px;padding-block:10px}.urgent{flex:1 0 240px;min-width:0;max-width:350px;margin:0;border-left:3px solid var(--amber)}
.urgent-title{font-size:11px;color:var(--muted);margin-bottom:2px}.urgent-title b{color:var(--amber)}.urgent-title .icon{margin-left:auto}
#layer:empty,#form:empty,#toast:empty{display:none}.shade,#form{position:fixed;inset:0;background:#08112533;z-index:2}
aside{position:absolute;inset:0 0 0 auto;width:min(500px,100%);background:var(--paper);box-shadow:-10px 0 30px #0002;display:flex;flex-direction:column;overflow-wrap:anywhere;animation:enter .16s ease-out}
@keyframes enter{from{transform:translateX(40px);opacity:.4}}
.drawer-heading{min-width:0;flex:1}.drawer-heading b{font-size:15px}.drawer-heading small{font-size:11px}.drawer-heading+.tag{white-space:nowrap}.body{padding:16px 20px}.body .line{flex-wrap:wrap}.body .tabs{flex-wrap:wrap}.tabs:not(:empty){margin-bottom:10px}
.body h2{font-size:19px;line-height:1.4;margin:12px 0}
.event{padding:5px 0 8px 16px;border-left:1px solid var(--border);position:relative}
.event:before{content:"";position:absolute;left:-4px;top:11px;width:7px;height:7px;border-radius:50%;background:var(--muted)}
p{white-space:pre-wrap;line-height:1.65;margin:6px 0 10px}.past{color:var(--muted)}.past .tag{width:fit-content}
.ask{margin:12px 0;background:color-mix(in srgb,var(--blue) 6%,var(--paper));border:1px solid color-mix(in srgb,var(--blue) 30%,var(--border));padding:15px;border-radius:10px}
.ask>b{color:var(--blue)}h4{margin:10px 0}.choice{padding:9px 0;border-top:1px solid var(--border);white-space:pre-wrap}
footer{border-top:1px solid var(--border);border-bottom:none;justify-content:flex-end;flex-wrap:wrap}
button.primary{background:var(--orca-primary,#245fb9);color:var(--orca-primary-foreground,white);padding:8px 12px}
.archive-row{padding:8px 0;border-bottom:1px solid var(--border)}.archive-row button:first-child{flex:1;text-align:left}
#form{display:grid;place-items:center;z-index:3}form{background:var(--paper);padding:20px;width:min(360px,95vw);border-radius:12px}form input,#search{width:100%;margin:12px 0}form footer{padding:10px 0 0;border:none}
#toast{position:fixed;bottom:64px;pointer-events:none;left:50%;transform:translateX(-50%);background:var(--ink);color:var(--bg);border-radius:7px;padding:5px 10px;font-size:12px;z-index:4;width:max-content;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:calc(100% - 24px)}
@media(max-width:650px){main{padding:8px;gap:8px;scroll-snap-type:x proximity}.column{width:min(350px,90vw);scroll-snap-align:center}.pins{padding:6px 8px}.urgent{flex-basis:75vw}.tools button:not(:first-child):not(.kept){display:grid}nav{padding:7px}.body{padding:12px}}
@media(prefers-reduced-motion:reduce){aside{animation:none}}
`
export const extras = `
.tools{flex-direction:row-reverse}.decision{background:var(--red)}.reply{background:var(--amber)}
.column{width:clamp(252px,calc((100vw - 72px)/5),435px)}.column header{gap:3px;padding:10px 8px}
.watch{background:color-mix(in srgb,var(--blue) 10%,var(--paper));font-size:10px;color:var(--blue);padding:2px 6px;border-radius:5px;white-space:nowrap}
.side .top,.side footer{background:var(--paper);padding:7px 12px;gap:8px}.top strong{font-size:15px}
.side .wide{background:var(--accent);color:var(--blue);font-weight:550;padding:4px 9px}
.side nav{padding:7px 8px;gap:1px;justify-content:space-between}
.side .pill{font-size:11.5px;padding:5px 6px;gap:4px}
.side main{display:block;overflow:auto;padding:3px 10px 10px;scrollbar-width:thin}
.side .pinned{padding:7px 12px 9px;background:color-mix(in srgb,var(--amber) 5%,var(--paper));border-bottom:1px solid var(--border);max-height:28dvh;overflow:auto}
.side .pinned h3{margin:0 0 4px;color:var(--amber)}.side .quick{padding:3px 2px;cursor:pointer}
.quick small{max-width:30%;font-size:11px}.quick:hover{background:var(--accent)}
.side .fold{display:flex;align-items:center;gap:7px;width:100%;padding:9px 3px;text-align:left}
.fold b{font-size:11px;white-space:nowrap}.fold>span:first-child{color:var(--muted);font-size:16px;line-height:18px}
.side .group+.group{border-top:1px solid var(--border)}.side .deck{padding-bottom:3px}
.side .card{padding:6px 9px;margin-bottom:6px}.side .summary{margin:2px 0 0 3px}.side .meta{margin-top:5px}
.side .empty{display:block;margin:0 0 8px 20px}.side footer{padding-block:5px}
.side .tools button:not(:first-child):not(.kept){display:none}
.side .card:is(:hover,:focus-within) .tools button{display:grid}
.body .line button{background:var(--fill);font-size:12px}.body .line{gap:5px}
aside footer>.clip{max-width:45%}.history{margin:6px 0}.history summary{padding-inline:0}
body:not(.side) nav{flex-wrap:wrap}
@media(max-width:650px){.column{width:min(350px,90vw)}}
@media(min-width:900px) and (max-width:1059px){.column{width:calc((100vw - 48px)/3)}}
@media(min-width:1060px) and (max-width:1331px){.column{width:calc((100vw - 60px)/4)}}
@media(max-width:315px){
.side .card .tools button{width:19px}
.side .card:is(:hover,:focus-within) .line{gap:2px}
.side .drawer-heading small{display:none}.side .drawer-heading b{font-size:13px}
.side .ask>p{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.side nav{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:2px;padding:4px 8px}
.side .pill{justify-content:center;padding:4px}
.side .top,.side footer{padding-inline:7px;gap:3px}.side .top strong{font-size:13px;white-space:nowrap}
.side .wide,.side footer button{padding-inline:4px;white-space:nowrap}.side main{padding-inline:6px}
.side .fold{gap:4px}.side .meta{gap:4px;overflow:hidden}.side .meta time{flex:none}
.side .card{padding-inline:6px}.side .line{gap:4px}.side .tools{gap:0}
.side aside header{padding:8px 5px;gap:3px}.side aside footer .primary{white-space:nowrap;flex:none}
.side .body .line select{max-width:100%}.side .tag{padding-inline:4px}
}

.brief{display:grid;gap:2px;min-width:0;margin:4px 0 0 2px;font-size:12px;line-height:17px}
.brief-row{display:grid;grid-template-columns:auto minmax(0,1fr);gap:6px;align-items:baseline;min-width:0}
.brief-row>span,.pending{font-size:10px;line-height:15px;padding:0 4px;white-space:nowrap;border-radius:4px;color:var(--muted);background:var(--fill)}
.bg{color:var(--muted)}.progress>span{color:var(--green);background:color-mix(in srgb,var(--green) 12%,var(--paper))}
.ask-line>span,.pending{color:var(--red);background:color-mix(in srgb,var(--red) 11%,var(--paper))}.pending,.ask-line>div{font-weight:600}
.brief.full{gap:6px;line-height:1.55;font-size:13px;margin:0 0 12px;border-bottom:1px solid var(--border);padding-bottom:12px}
.brief.full h3{margin:0}.full .brief-row{grid-template-columns:54px minmax(0,1fr);overflow-wrap:anywhere}
.full .brief-row>span{text-align:center;font-size:11px;line-height:18px}
.card .meta{overflow:hidden;gap:5px}.meta time{min-width:0;text-overflow:ellipsis;overflow:hidden}
.meta>span:not(.clip),.tools{flex:none}
@media(max-width:260px){.side .card .meta>.clip{display:none}.side .watch{padding-inline:2px}.side .quick small{display:none}}
`
