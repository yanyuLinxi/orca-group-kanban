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
#today-head{padding:7px 12px 4px;flex:none}
#today-head b{font-size:14px}
#ratio{color:var(--green);font-size:11px;margin-left:4px;font-variant-numeric:tabular-nums}
#expand,.actions button,.subline button,.plan-add{font-size:11px;color:var(--blue);padding:3px 4px}
#deliveries,#flow{min-height:0;overflow:auto;scrollbar-width:thin;overscroll-behavior:contain}
#deliveries{padding:0 10px 4px}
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
#today.large{position:fixed;inset:0;z-index:12;max-height:100dvh}
#today.large #deliveries{padding-bottom:24px}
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
.side.planning{grid-template-columns:minmax(0,1fr);grid-template-rows:auto auto minmax(0,1.6fr) minmax(0,1fr)}
.side.planning #today{grid-row:1;max-height:25dvh}
.side.planning #today.large{max-height:100dvh}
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
@media(max-height:550px){.side.planning #today{max-height:20dvh}.side.planning{grid-template-rows:auto auto minmax(0,2fr) minmax(0,1fr)}}

#evening{font-size:11px;background:color-mix(in srgb,var(--amber) 10%,var(--paper));color:var(--amber);border-radius:10px;padding:2px 6px}
#today-head{gap:3px}
#today-head b,#ratio,#evening,#expand{white-space:nowrap}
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
#today.large{grid-area:auto!important}
#today.large #today-head{padding:10px 12px}
#today.large #deliveries{padding-bottom:44px}
#switch small{font-size:11px}
.side #grid-wrap.week-rail .fc-timegrid-event{padding-inline:3px}

#week-axis{position:absolute;left:0;width:40px;z-index:7;background:var(--paper);border-right:1px solid var(--border);font-size:10px;color:var(--muted);overflow:hidden;pointer-events:none}
#week-axis>div{position:relative;overflow:hidden;border-bottom:1px solid var(--border);display:flex;align-items:center;justify-content:center}
#week-axis span{position:absolute;left:0;width:100%;text-align:center;line-height:22px;border-top:1px solid var(--border)}

#ratio{font-size:11px;padding:2px 0}
#deliveries{padding-bottom:0}
#today.large #deliveries{padding-bottom:44px}
#today.large #today-head{flex-wrap:wrap}
`
