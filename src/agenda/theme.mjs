export const plannerCSS = `
.cal-inspector {
  border-top: 1px solid var(--orca-border, #eceef2);
  padding: 10px 12px;
  background: var(--orca-muted, #fafafa);
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.cal-inspector-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 8px;
}
.cal-inspector-title {
  font-size: 13px;
  font-weight: 600;
}
.cal-inspector-meta {
  font-size: 11.5px;
  color: var(--orca-muted-foreground, #64748b);
}
.cal-kv {
  font-size: 11.5px;
  color: var(--orca-foreground, #334155);
  display: flex;
  flex-direction: column;
  gap: 3px;
}
.cal-kv b {
  font-weight: 600;
  color: var(--orca-foreground, #0f172a);
}

/* ==================== DATE SCOPE BAR ==================== */
.scope-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 6px;
}
.scope-pills {
  display: flex;
  gap: 4px;
  flex-wrap: wrap;
}
.pill-btn {
  border: 1px solid var(--orca-border, #e5e7eb);
  background: var(--orca-card, #ffffff);
  color: var(--orca-muted-foreground, #52525b);
  font-size: 11.5px;
  font-weight: 500;
  padding: 4px 9px;
  border-radius: 999px;
  cursor: pointer;
  font-family: inherit;
}
.pill-btn.active {
  background: var(--orca-foreground, #1d1d1f);
  color: var(--orca-background, #ffffff);
  border-color: transparent;
}
.scope-counts {
  font-size: 11px;
  color: var(--orca-muted-foreground, #71717a);
  font-variant-numeric: tabular-nums;
}

/* ==================== 3-STATE ACTION FLOW (UNCOLLAPSED) ==================== */
.stage-card {
  background: var(--orca-card, #ffffff);
  border: 1px solid var(--orca-border, #e5e7eb);
  border-radius: 12px;
  padding: 12px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.stage-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.stage-title {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 13px;
  font-weight: 700;
}
.stage-tag {
  font-size: 10.5px;
  font-weight: 600;
  padding: 2px 8px;
  border-radius: 999px;
}
.tag-open { background: #ffedd5; color: #c2410c; }
.tag-prog { background: #dbeafe; color: #1d4ed8; }
.tag-obs { background: #e0f2fe; color: #0369a1; }
html.dark .tag-open { background: rgba(234, 88, 12, 0.22); color: #fdba74; }
html.dark .tag-prog { background: rgba(37, 99, 235, 0.24); color: #93c5fd; }
html.dark .tag-obs { background: rgba(2, 132, 199, 0.24); color: #7dd3fc; }

.stage-sub {
  font-size: 11px;
  color: var(--orca-muted-foreground, #71717a);
}

.cat-header {
  font-size: 11px;
  font-weight: 600;
  color: var(--orca-muted-foreground, #64748b);
  padding-top: 6px;
  border-top: 1px dashed var(--orca-border, #eceef2);
  display: flex;
  justify-content: space-between;
}
.cat-header:first-of-type {
  border-top: none;
  padding-top: 0;
}

/* Task row */
.task-row {
  border: 1px solid var(--orca-border, #e5e7eb);
  border-radius: 9px;
  padding: 9px 10px;
  background: var(--orca-background, #ffffff);
  display: flex;
  flex-direction: column;
  gap: 6px;
  transition: border-color 0.14s;
}
.task-row.expanded {
  border-color: #93c5fd;
}
.task-row.has-urgent-ddl {
  border-left: 3px solid #ef4444;
}
.task-top {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 8px;
}
.task-action {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--orca-foreground, #18181b);
  cursor: pointer;
  flex: 1;
  min-width: 0;
}
.task-action:hover {
  text-decoration: underline;
  text-underline-offset: 2px;
}
.ddl-chip {
  flex-shrink: 0;
  font-size: 10.5px;
  font-weight: 600;
  padding: 1px 7px;
  border-radius: 5px;
  white-space: nowrap;
}
.ddl-urgent { background: #fef2f2; color: #dc2626; border: 1px solid #fecaca; }
.ddl-normal { background: #fffbeb; color: #b45309; border: 1px solid #fde68a; }
.ddl-none { background: var(--orca-muted, #f4f4f5); color: var(--orca-muted-foreground, #71717a); font-weight: 500; }
html.dark .ddl-urgent { background: rgba(239, 68, 68, 0.18); color: #fca5a5; border-color: rgba(239, 68, 68, 0.35); }
html.dark .ddl-normal { background: rgba(245, 158, 11, 0.18); color: #fcd34d; border-color: rgba(245, 158, 11, 0.35); }

.task-meta {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 6px;
  font-size: 11px;
  color: var(--orca-muted-foreground, #64748b);
}
.owner-pill {
  background: var(--orca-muted, #f1f5f9);
  color: var(--orca-foreground, #334155);
  padding: 1px 6px;
  border-radius: 4px;
  font-size: 10.5px;
}
.quick-links {
  display: flex;
  align-items: center;
  gap: 4px;
}
.mini-btn {
  border: none;
  background: transparent;
  color: var(--orca-muted-foreground, #64748b);
  font-size: 11px;
  padding: 2px 6px;
  border-radius: 5px;
  cursor: pointer;
  font-family: inherit;
}
.mini-btn:hover {
  background: var(--orca-muted, #f1f5f9);
  color: var(--orca-foreground, #0f172a);
}
.mini-btn.del:hover {
  background: #fef2f2;
  color: #dc2626;
}
.mini-btn.primary-text {
  color: #2563eb;
  font-weight: 600;
}

/* Choices strip */
.choices-row {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
}
.choice-chip {
  border: 1px solid var(--orca-border, #d4d4d8);
  background: var(--orca-card, #ffffff);
  color: var(--orca-foreground, #18181b);
  font-size: 11.5px;
  font-weight: 500;
  padding: 4px 9px;
  border-radius: 7px;
  cursor: pointer;
  font-family: inherit;
  transition: all 0.12s;
}
.choice-chip:hover {
  border-color: #60a5fa;
}
.choice-chip.selected {
  background: #1d4ed8;
  color: #ffffff;
  border-color: #1d4ed8;
}
.choice-chip.recommended:not(.selected) {
  border-color: #93c5fd;
  background: rgba(59, 130, 246, 0.06);
}

/* Live Progress block inside in_progress cards */
.progress-box {
  background: var(--orca-muted, #f8fafc);
  border: 1px solid var(--orca-border, #e2e8f0);
  border-radius: 7px;
  padding: 7px 9px;
  font-size: 11.5px;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.prog-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}
.prog-dot {
  display: inline-block;
  width: 7px;
  height: 7px;
  border-radius: 50%;
  margin-right: 5px;
}
.prog-dot.running { background: #3b82f6; }
.prog-dot.settled { background: #16a34a; }
.prog-dot.unknown { background: #94a3b8; }
.prog-reply {
  color: var(--orca-foreground, #334155);
  white-space: pre-wrap;
  word-break: break-word;
}

/* Unified Single Enter Box */
.enter-box {
  border-top: 1px dashed var(--orca-border, #e2e8f0);
  padding-top: 8px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.detail-text {
  font-size: 11.5px;
  color: var(--orca-muted-foreground, #52525b);
  background: var(--orca-muted, #f8fafc);
  padding: 6px 8px;
  border-radius: 6px;
  line-height: 1.5;
}
.enter-input {
  width: 100%;
  border: 1px solid var(--orca-border, #cbd5e1);
  background: var(--orca-card, #ffffff);
  color: var(--orca-foreground, #18181b);
  border-radius: 7px;
  padding: 6px 9px;
  font-size: 12px;
  font-family: inherit;
  outline: none;
}
.enter-input:focus {
  border-color: #2563eb;
  box-shadow: 0 0 0 2px rgba(37, 99, 235, 0.14);
}
.enter-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}
.target-sel {
  flex: 1;
  min-width: 140px;
  border: 1px solid var(--orca-border, #cbd5e1);
  background: var(--orca-card, #ffffff);
  color: var(--orca-foreground, #18181b);
  border-radius: 7px;
  padding: 5px 7px;
  font-size: 11.5px;
  font-family: inherit;
}
.btn-primary {
  border: none;
  background: #1d4ed8;
  color: #ffffff;
  font-size: 11.5px;
  font-weight: 500;
  padding: 5px 11px;
  border-radius: 7px;
  cursor: pointer;
  font-family: inherit;
}
.btn-primary:hover { background: #1e40af; }
.btn-primary:disabled { opacity: 0.55; cursor: default; }

.btn-outline {
  border: 1px solid var(--orca-border, #d4d4d8);
  background: var(--orca-card, #ffffff);
  color: var(--orca-foreground, #18181b);
  font-size: 11.5px;
  font-weight: 500;
  padding: 4px 9px;
  border-radius: 7px;
  cursor: pointer;
  font-family: inherit;
}
.btn-outline:hover { background: var(--orca-muted, #f4f4f5); }

.watch-picker {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 5px;
  padding-top: 4px;
}
.watch-picker-lbl {
  font-size: 11px;
  color: var(--orca-muted-foreground, #64748b);
  width: 100%;
}

/* Archive & Policy drawer */
.drawer-panel {
  background: var(--orca-card, #ffffff);
  border: 1px solid var(--orca-border, #e5e7eb);
  border-radius: 12px;
  padding: 12px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.policy-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
  font-size: 12px;
}
.policy-item {
  padding: 7px 9px;
  border-radius: 8px;
  background: var(--orca-muted, #f8fafc);
  border: 1px solid var(--orca-border, #eceef2);
}
.empty-note {
  font-size: 12px;
  color: var(--orca-muted-foreground, #94a3b8);
  padding: 6px 2px;
}
body{height:100dvh;display:grid;grid-template-rows:auto minmax(0,1fr);grid-template-columns:minmax(0,1fr);overflow:hidden}
#app{height:auto;min-height:0}
#switch,#today-head,#datebar,.subline,.actions,.arrows{display:flex;align-items:center;gap:4px}
#switch{background:var(--paper);padding:5px 10px;border-bottom:1px solid var(--border)}
#switch button{font-weight:600;min-width:55px}
#switch .active,#datebar .active{background:color-mix(in srgb,var(--blue) 12%,var(--paper));color:var(--blue)}
#today,#flow,#schedule,.planning #app{display:none}
.side{grid-template-rows:auto auto minmax(0,1fr)}
.side #today,.planning #today{display:flex;flex-direction:column;background:var(--paper);min-height:0;max-height:31dvh;border-bottom:1px solid var(--border)}
#ratio{color:var(--green);font-size:11px;margin-left:4px;font-variant-numeric:tabular-nums}
.actions button,.subline button,.plan-add{font-size:11px;color:var(--blue);padding:3px 4px}
#flow{min-height:0;overflow:auto;scrollbar-width:thin;overscroll-behavior:contain}
.delivery{display:flex;align-items:flex-start;gap:7px;border-bottom:1px solid color-mix(in srgb,var(--border) 65%,transparent);padding:6px 0}
.delivery:last-child{border:0}
.deliver-title{min-width:0;flex:1;overflow-wrap:anywhere;font-weight:550;line-height:1.38;font-size:12.5px}
.subline{flex-wrap:wrap;font-weight:400}
.subline small{color:var(--amber);font-size:11px;overflow-wrap:anywhere}
.delivered .deliver-title{text-decoration:line-through;color:var(--muted)}
input[data-plan]{width:15px;height:15px;flex:none;accent-color:var(--green);cursor:pointer;margin:2px 0 0 1px}
.arrows{gap:0}
.arrows button{width:21px;height:22px;display:grid;place-items:center;padding:0;color:var(--muted);font-size:15px}
.arrows button:disabled{opacity:.32;cursor:default}
#form,.shade{z-index:30}#toast,#undo{z-index:40}
#undo{position:fixed;bottom:20px;right:15px;background:var(--paper);border-radius:8px;box-shadow:0 4px 18px #0002}
#form select{width:100%}
#form p,.task-row,.cal-inspector,.drawer-panel{overflow-wrap:anywhere}
.card .ask-line .clip{overflow:visible;white-space:normal;overflow-wrap:anywhere}
#app .top .wide{display:none}
.planning{grid-template-columns:minmax(300px,28vw) minmax(0,1fr);grid-template-rows:auto auto minmax(0,1fr)}
.planning #switch{grid-row:1;grid-column:1/-1}
.planning #today{grid-row:2;grid-column:1}
.planning #flow{display:block;grid-column:1;grid-row:3;padding:9px;background:var(--bg)}
#flow-root,#quiet[open]{display:grid;gap:9px}
.planning #schedule{display:grid;grid-template-rows:auto minmax(0,1fr);grid-column:2;grid-row:2/-1;min-height:0;min-width:0;background:var(--paper);border-left:1px solid var(--border);position:relative}
#datebar{padding:6px 9px;border-bottom:1px solid var(--border);gap:2px}
#datebar button{padding:3px 6px;white-space:nowrap}
#date-title{font-weight:600;font-size:12px}
#grid{min-height:0;min-width:0;overflow:hidden;--fc-border-color:var(--border);--fc-page-bg-color:var(--paper);--fc-today-bg-color:color-mix(in srgb,var(--blue) 4%,transparent);--fc-neutral-bg-color:var(--fill);--fc-event-bg-color:light-dark(#2866bc,#285ca1);--fc-event-border-color:transparent;--fc-highlight-color:color-mix(in srgb,var(--blue) 14%,transparent);font-size:12px}
.fc .fc-timegrid-slot{height:27px}
.fc .fc-timegrid-axis,.fc .fc-timegrid-slot-label{font-size:10.5px;color:var(--muted)}
.fc .fc-timegrid-event{box-shadow:none;border-radius:5px;padding:1px 3px;overflow:hidden}
.fc .fc-event-main{overflow:hidden}.fc-timegrid-event .fc-event-time{font-size:10px}
.fc .ag-ev-past,.fc .ag-ev-window-past{background:#63768b}
.fc .ag-ev-conflict{background:#af424b}.fc .ag-ev-edited,.fc .ag-ev-allday{background:#23775d}
.fc .ag-ev-tentative,.fc .ag-ev-draft{background:#995a16}
.fc .fc-event-mirror{background:#367bda;opacity:.82}
.fc .fc-timegrid-now-indicator-line{border-top-width:2px}
#cal-inspector-wrap:not(:empty){position:absolute;z-index:8;inset:5px;background:var(--paper);overflow:auto;box-shadow:0 5px 18px #0002;border-radius:9px}
#warning:not(:empty){padding:6px;color:var(--amber);font-size:11px}
#policy-root:not(:empty){margin-bottom:8px}
.task-top,.quick-links,.enter-bar,.stage-head,.cal-inspector-head{flex-wrap:wrap}
.task-top .ddl-chip{white-space:normal;max-width:100%;overflow-wrap:anywhere}
.task-top .task-action{flex:1 1 165px}
.stage-card{padding:10px}.quick-links{gap:0}.mini-btn{padding-inline:4px}
[data-drag]{cursor:grab}.grip{font-size:11px;color:var(--blue);padding:3px 4px;background:var(--accent);border-radius:4px}
.fc-event-dragging:not(.fc-event){max-width:230px;background:var(--paper);padding:6px;color:var(--blue)}
.actions{gap:7px;flex-wrap:wrap}
.actions small{font-size:11px}
.side.planning #switch{grid-row:2}
.side.planning #schedule{grid-column:1;grid-row:3;border:0;border-bottom:1px solid var(--border)}
.side.planning #flow{grid-column:1;grid-row:4}
.side #grid .fc-timegrid-slot{height:22px}
.side #grid .fc-timegrid-event{padding:0 1px}
.side #grid .fc-timeGridWeek-view .fc-timegrid-event{font-size:10px}
.side #grid .fc-timeGridWeek-view .fc-event-time{display:none}
.side #grid .fc-timeGridWeek-view .fc-col-header-cell-cushion{font-size:10px;padding:2px 0}
.side #grid .fc-timeGridWeek-view .fc-event-title{word-break:break-all}
.side #switch button{font-size:12px;padding:4px 8px}
.side #switch{padding:4px 10px}
.side #datebar{padding:4px 6px}
.side #datebar button{padding:3px 5px}
.side .stage-sub{font-size:10px}
.side .stage-title{font-size:12px}
.side #cal-inspector-wrap:not(:empty){position:fixed;inset:10px;z-index:15}

#evening{font-size:11px;background:color-mix(in srgb,var(--amber) 10%,var(--paper));color:var(--amber);border-radius:10px;padding:2px 6px}
#grid .fc-event-main{min-width:0;width:100%;display:flex;flex-direction:column;justify-content:flex-start}
.block-label,.block-time{font-size:11px;line-height:15px;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;flex:none}
.block-time{font-size:10px;opacity:.86}
#grid .fc-timegrid-event{container-type:size}
@container (max-height: 30px){.block-time{display:none}}
@container (min-height: 41px){.block-label{white-space:normal;overflow-wrap:anywhere;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical}}
@container (max-width: 78px){.block-time{display:none}}
#grid .fc-daygrid-event{overflow:hidden}
#grid .fc-daygrid-event .block-label{padding-inline:3px}
@media(max-width:315px){#today-head{padding-inline:5px}#today-head b{font-size:12px}#ratio,#evening,#expand{font-size:10px}}

#grid-wrap{overflow-x:auto;overflow-y:hidden;scrollbar-width:thin;min-width:0;min-height:0;overscroll-behavior:contain}
#grid-wrap.week-rail #grid{width:calc(350vw - 100px)}
@container (max-height: 45px){.block-time{display:none}}
#switch small{font-size:11px}
.side #grid-wrap.week-rail .fc-timegrid-event{padding-inline:3px}

#week-axis{position:absolute;left:0;width:40px;z-index:7;background:var(--paper);border-right:1px solid var(--border);font-size:10px;color:var(--muted);overflow:hidden;pointer-events:none}
#week-axis>div{position:relative;overflow:hidden;border-bottom:1px solid var(--border);display:flex;align-items:center;justify-content:center}
#week-axis span{position:absolute;left:0;width:100%;text-align:center;line-height:22px;border-top:1px solid var(--border)}

#today{container-type:inline-size}
#today-head{gap:6px;padding:7px 10px;flex-wrap:wrap}
#today-head button{flex:none;white-space:nowrap}
#expand{font-size:13px;font-weight:650;padding:2px 0}
#ratio{margin:0}
#inbox,#new{font-size:12px;font-weight:600;padding:3px 7px;color:var(--blue)}
#inbox{border-radius:16px;background:color-mix(in srgb,var(--blue) 11%,var(--paper))}
#inbox[aria-expanded=true],#today .primary,#incoming [data-plan=add]{color:white;background:#2563bc}
#new{border-color:var(--border)}
#today.collapsed #evening{display:none}
#today-body{overflow:auto;min-height:0;scrollbar-width:thin}
#deliveries{overflow:visible;padding:0 10px}
#new-delivery:not([hidden]){display:flex;gap:5px;align-items:center;flex-wrap:wrap}
#today form{margin:0;width:100%;padding:7px 10px}
#today form input{margin:0;font-size:12px;min-width:0}
#new-delivery input{flex:1 1 90px}
#incoming{padding:6px 10px;background:var(--bg);font-size:12px;overflow-wrap:anywhere}
.incoming-task{border:1px solid var(--border);padding:10px;margin:7px 0;border-radius:9px;background:var(--paper)}
.origin,.progress-notes time{display:inline-block;border-radius:4px;color:var(--blue);font-size:11px;font-weight:550;padding:1px 5px;background:color-mix(in srgb,var(--blue) 9%,var(--paper))}
.due{color:var(--amber);font-size:11px;margin-top:3px}
#today [data-plan=delete]{color:var(--red)}
.delivery-wrap{border-bottom:1px solid color-mix(in srgb,var(--border) 70%,transparent)}
.delivery-wrap:last-child{border:none}
.delivery{gap:5px;align-items:flex-start;border:none;cursor:pointer}
.delivery:hover,.delivery-wrap:has(.inline-details)>.delivery{background:color-mix(in srgb,var(--blue) 5%,var(--paper))}
.deliver-title>button{font:inherit;padding:0;border:none;text-align:left;overflow-wrap:anywhere;cursor:pointer}
.arrows{flex:none}
.arrows button{width:24px;height:23px;flex:none}
.sort-grip,#splitter{touch-action:none;user-select:none;-webkit-user-select:none}
.sort-grip{color:var(--muted);font-size:16px;line-height:22px;letter-spacing:-4px;padding-right:5px;cursor:grab;flex:none}
.reordering,.reordering *{user-select:none!important;-webkit-user-select:none!important}
.moving{opacity:.48;background:var(--accent)}
.insert-before{box-shadow:inset 0 2px var(--blue)}
.insert-after{box-shadow:inset 0 -2px var(--blue)}
.inline-details{padding:8px 10px 10px;margin-bottom:6px;background:var(--bg);border-radius:8px;overflow-wrap:anywhere}
.attribution{font-size:11.5px;color:var(--muted)}
.attribution button{color:var(--blue);padding:2px 4px;overflow-wrap:anywhere}
#today .edit-delivery{margin:6px 0;display:grid;gap:6px}
.edit-delivery label{display:grid;grid-template-columns:52px minmax(0,1fr);align-items:baseline;color:var(--muted);font-size:11.5px}
.edit-delivery input,.edit-delivery textarea{color:var(--ink);width:100%}
.edit-delivery textarea{resize:vertical;min-height:48px;background:var(--paper);border:1px solid var(--border);border-radius:6px;padding:5px 8px;font:inherit}
.progress-notes{font-size:12px;line-height:1.55;overflow-wrap:anywhere;color:var(--ink);margin:4px 0}
.goal{color:var(--muted);display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden}
.goal b,.latest b{font-size:11px;margin-right:4px}
.latest{border-left:3px solid var(--blue);padding:6px 9px;background:color-mix(in srgb,var(--blue) 6%,var(--paper));border-radius:0 6px 6px 0;margin:6px 0}
.latest b{color:var(--blue)}
.latest>div{margin-top:3px;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:4;overflow:hidden}
.records{display:flex;gap:2px 12px;flex-wrap:wrap}
.records details[open]{width:100%}
.records summary{font-size:11px;padding:3px 0;color:var(--blue)}
.records ol{margin:4px 0 4px 6px;padding-left:12px;border-left:1px solid var(--border);list-style:none}
.records li{position:relative;margin-bottom:8px}
.records li:before{content:"";width:6px;height:6px;background:var(--blue);border-radius:50%;position:absolute;left:-15.5px;top:7px}
.original{white-space:pre-wrap;padding:8px;color:var(--muted)}
#splitter{display:none}
.side.planning{display:block;height:auto;min-height:100dvh;overflow:visible}
.side.planning #today,.side.planning #today-body,.side.planning #flow{overflow:visible;max-height:none}
.side.planning #schedule{display:block;min-width:0}
.side.planning #grid-wrap{height:300px;overscroll-behavior:auto}
.side.planning #grid{height:100%}
.side.planning #splitter{display:grid;place-items:center;height:16px;cursor:ns-resize;background:var(--paper);border-top:1px solid var(--border)}
#splitter:before{content:"";height:4px;width:48px;border-radius:5px;background:var(--muted);opacity:.55}
#splitter:hover:before,#splitter:focus-visible:before{opacity:1;background:var(--blue)}
#schedule.collapsed #grid-wrap,#schedule.collapsed #week-axis,#schedule.collapsed #splitter{display:none}
#flow-root,#quiet[open]{grid-template-columns:minmax(0,1fr)}
#flow-root>*{min-width:0}
#datebar{flex-wrap:wrap}
#datebar #cal-fold{color:var(--blue);font-size:12px}
#undo button{font-weight:600;color:var(--blue);border-color:var(--border)}
@container (min-width:520px){
  .deliver-title{display:flex;align-items:baseline;justify-content:space-between;gap:12px}
  .deliver-title>.subline{max-width:44%;justify-content:flex-end;text-align:right}
  .deliver-title>button{flex:1}
}
@container (max-width:410px){
  #today-head{gap:3px;padding-inline:6px}
  #inbox,#new{padding:3px 4px;font-size:11px}
  #today-head #expand{font-size:12px}
  #evening{padding:2px 4px;font-size:10.5px}
  .arrows button{width:21px}
  .delivery{gap:4px}
}
@media(max-width:410px){.side #datebar button{font-size:12px;padding:3px 4px}}
`
