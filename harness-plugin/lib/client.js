// DSH Antigravity Mode (dsh-antigravity-mode-local) browser client entry.
// 故障诊断请运行 ../scripts/doctor.mjs，完整恢复与升级适配见 ../RECOVERY_AND_MAINTENANCE.md
window.__ModuleLoader__.load({id:'dsh-antigravity-mode-local',factory:(require)=>{
  const {createElement:h,useEffect,useState,useRef,useCallback}=require('react');
  const namespace='dsh-antigravity-mode-local';

  const FALLBACK_TOKENS=[
    '--dsw-alias-bg-base','--dsw-alias-bg-layer-1','--dsw-alias-bg-layer-2','--dsw-alias-bg-layer-3',
    '--dsw-alias-bg-mask-1','--dsw-alias-bg-mask-2','--dsw-alias-bg-mask-drop','--dsw-alias-bg-overlay',
    '--dsw-alias-border-l1','--dsw-alias-border-l2','--dsw-alias-border-l3','--dsw-alias-border-l4',
    '--dsw-alias-brand-primary','--dsw-alias-button-info-fill','--dsw-alias-button-info-hover',
    '--dsw-alias-button-primary-fill','--dsw-alias-button-primary-hover','--dsw-alias-card-fill',
    '--dsw-alias-chart-messages','--dsw-alias-chart-system','--dsw-alias-chart-tools',
    '--dsw-alias-interactive-bg-active','--dsw-alias-interactive-bg-hover','--dsw-alias-interactive-bg-hover-solid',
    '--dsw-alias-interactive-bg-hover-danger','--dsw-alias-label-caption','--dsw-alias-label-dimmed',
    '--dsw-alias-label-on-color','--dsw-alias-label-primary','--dsw-alias-label-primary-bluish',
    '--dsw-alias-label-secondary','--dsw-alias-label-tertiary','--dsw-alias-link',
    '--dsw-alias-markdown-code-block','--dsw-alias-markdown-code-block-banner','--dsw-alias-markdown-inline-code',
    '--dsw-alias-scrollbar-bg-l1','--dsw-alias-scrollbar-bg-l2','--dsw-alias-scrollbar-hover-l1','--dsw-alias-scrollbar-hover-l2',
    '--dsw-alias-state-business-primary','--dsw-alias-state-business-tertiary','--dsw-alias-state-done-primary',
    '--dsw-alias-state-error-primary','--dsw-alias-state-success-primary','--dsw-alias-state-success-tertiary',
    '--dsw-alias-state-warn-label','--dsw-alias-state-warn-primary','--dsw-alias-state-warn-secondary','--dsw-alias-state-warn-tertiary',
    '--dsw-alias-toast-bg','--dsw-alias-toast-label','--dsw-alias-tooltip-bg','--dsw-alias-tooltip-label',
    '--dsw-alias-turn-trigger-bg','--dsw-alias-turn-trigger-bg-hover',
    '--dsw-alias-file-diff-added-bg','--dsw-alias-file-diff-added-gutter','--dsw-alias-file-diff-added-marker',
    '--dsw-alias-file-diff-deleted-bg','--dsw-alias-file-diff-deleted-gutter','--dsw-alias-file-diff-deleted-marker',
    '--dsw-specific-bubble','--dsw-specific-bubble-highlight','--dsw-specific-input-major',
    '--dsw-specific-menu','--dsw-specific-selector','--dsw-specific-sidebar-fill',
    '--dsw-specific-sidebar-nav-item-active','--dsw-specific-sidebar-nav-item-active-accent',
    '--dsw-elevation-soft','--dsw-elevation-panel','--dsw-elevation-prominent',
    '--dsw-shadow-lv1','--dsw-shadow-lv2','--dsw-shadow-lv3',
    '--dsw-radius-xs','--dsw-radius-sm','--dsw-radius-md','--dsw-radius-lg','--dsw-radius-xl','--dsw-radius-panel',
    '--dsw-font-family','--ds-font-family-code','--dsh-content-font-size','--dsh-content-font-size-secondary',
    '--dsh-content-font-delta','--dsh-content-font-delta-secondary','--dsw-menu-backdrop-filter'
  ];

  let cachedTokenNames=null;
  function discoverTokenNames(){
    if(cachedTokenNames)return cachedTokenNames;
    const names=new Set(FALLBACK_TOKENS);
    const visitRules=(rules)=>{
      if(!rules)return;
      for(const rule of rules){
        if(rule.style){
          for(let i=0;i<rule.style.length;i++){
            const prop=rule.style[i];
            if(prop&&(prop.startsWith('--dsw-')||prop.startsWith('--dsh-')||prop.startsWith('--ds-')))names.add(prop);
          }
        }
        if(rule.cssRules){try{visitRules(rule.cssRules);}catch{}}
      }
    };
    for(const sheet of document.styleSheets){
      try{visitRules(sheet.cssRules);}catch{}
    }
    cachedTokenNames=[...names];
    return cachedTokenNames;
  }

  function collectTokens(){
    const bodyCss=getComputedStyle(document.body);
    const rootCss=getComputedStyle(document.documentElement);
    const theme={};
    for(const name of discoverTokenNames()){
      const val=bodyCss.getPropertyValue(name).trim()||rootCss.getPropertyValue(name).trim();
      if(val)theme[name]=val;
    }
    return theme;
  }

  function SparkIcon(){
    // Official Google Gemini Spark silhouette & 4-color blend (synced with web/icons.js)
    const starD='M11.521 1.574C11.352 2.247 11.131 2.901 10.856 3.54C10.139 5.205 9.158 6.661 7.909 7.909C6.661 9.156 5.205 10.139 3.54 10.856C2.902 11.131 2.247 11.352 1.574 11.521C1.355 11.577 1.2 11.773 1.2 12.0C1.2 12.227 1.355 12.423 1.574 12.479C2.247 12.648 2.901 12.869 3.54 13.144C5.205 13.861 6.66 14.842 7.909 16.09C9.158 17.339 10.141 18.795 10.856 20.46C11.131 21.098 11.352 21.753 11.521 22.426C11.577 22.645 11.774 22.8 12.0 22.8C12.227 22.8 12.423 22.645 12.479 22.426C12.648 21.753 12.869 21.099 13.144 20.46C13.861 18.795 14.842 17.34 16.09 16.09C17.339 14.842 18.795 13.859 20.46 13.144C21.098 12.869 21.753 12.648 22.426 12.479C22.645 12.423 22.8 12.226 22.8 12.0C22.8 11.773 22.645 11.577 22.426 11.521C21.753 11.352 21.099 11.131 20.46 10.856C18.795 10.139 17.34 9.158 16.09 7.909C14.842 6.661 13.859 5.205 13.144 3.54C12.869 2.902 12.648 2.247 12.479 1.574C12.423 1.355 12.227 1.2 12.0 1.2C11.773 1.2 11.577 1.355 11.521 1.574Z';
    return h('svg',{
      width:15,height:15,viewBox:'0 0 24 24',fill:'none','aria-hidden':'true',
      style:{flex:'none',marginRight:6,display:'block'}
    },
    h('defs',null,
      h('clipPath',{id:'ag-host-spark-clip'},h('path',{d:starD})),
      h('radialGradient',{id:'ag-host-spark-red',cx:'9.4',cy:'2.6',r:'11.6',gradientUnits:'userSpaceOnUse'},
        h('stop',{offset:'0%',stopColor:'#FF4C48',stopOpacity:'1'}),
        h('stop',{offset:'32%',stopColor:'#FF4C48',stopOpacity:'0.92'}),
        h('stop',{offset:'68%',stopColor:'#FC413D',stopOpacity:'0.35'}),
        h('stop',{offset:'100%',stopColor:'#FC413D',stopOpacity:'0'})
      ),
      h('radialGradient',{id:'ag-host-spark-green',cx:'9.2',cy:'21.0',r:'12.6',gradientUnits:'userSpaceOnUse'},
        h('stop',{offset:'0%',stopColor:'#1FC86E',stopOpacity:'1'}),
        h('stop',{offset:'32%',stopColor:'#22C86E',stopOpacity:'0.92'}),
        h('stop',{offset:'68%',stopColor:'#00B95C',stopOpacity:'0.35'}),
        h('stop',{offset:'100%',stopColor:'#00B95C',stopOpacity:'0'})
      ),
      h('radialGradient',{id:'ag-host-spark-yellow',cx:'1.8',cy:'12.0',r:'10.8',gradientUnits:'userSpaceOnUse'},
        h('stop',{offset:'0%',stopColor:'#FFE01B',stopOpacity:'1'}),
        h('stop',{offset:'28%',stopColor:'#FFD111',stopOpacity:'0.92'}),
        h('stop',{offset:'62%',stopColor:'#FBBC04',stopOpacity:'0.36'}),
        h('stop',{offset:'100%',stopColor:'#FBBC04',stopOpacity:'0'})
      ),
      h('radialGradient',{id:'ag-host-spark-blue',cx:'16.4',cy:'12.0',r:'8.6',gradientUnits:'userSpaceOnUse'},
        h('stop',{offset:'0%',stopColor:'#3186FF',stopOpacity:'1'}),
        h('stop',{offset:'44%',stopColor:'#3186FF',stopOpacity:'0.88'}),
        h('stop',{offset:'76%',stopColor:'#3186FF',stopOpacity:'0.35'}),
        h('stop',{offset:'100%',stopColor:'#3186FF',stopOpacity:'0'})
      )
    ),
    h('g',{clipPath:'url(#ag-host-spark-clip)'},
      h('rect',{x:0,y:0,width:24,height:24,fill:'#3186FF'}),
      h('rect',{x:0,y:0,width:24,height:24,fill:'url(#ag-host-spark-red)'}),
      h('rect',{x:0,y:0,width:24,height:24,fill:'url(#ag-host-spark-green)'}),
      h('rect',{x:0,y:0,width:24,height:24,fill:'url(#ag-host-spark-yellow)'}),
      h('rect',{x:0,y:0,width:24,height:24,fill:'url(#ag-host-spark-blue)'})
    ));
  }

  function encodeWav16k(samples){
    const bytes=new Uint8Array(44+samples.length*2);
    const view=new DataView(bytes.buffer);
    const txt=(at,val)=>{for(let i=0;i<val.length;i++)bytes[at+i]=val.charCodeAt(i);};
    txt(0,'RIFF');view.setUint32(4,bytes.length-8,true);txt(8,'WAVE');txt(12,'fmt ');
    view.setUint32(16,16,true);view.setUint16(20,1,true);view.setUint16(22,1,true);
    view.setUint32(24,16000,true);view.setUint32(28,32000,true);
    view.setUint16(32,2,true);view.setUint16(34,16,true);txt(36,'data');
    view.setUint32(40,samples.length*2,true);
    for(let i=0;i<samples.length;i++){
      const v=Math.max(-1,Math.min(1,samples[i]));
      view.setInt16(44+i*2,Math.round(v*(v<0?32768:32767)),true);
    }
    return bytes;
  }

  function mapMicError(err){
    const name=err?.name||'';
    if(name==='NotAllowedError'||name==='PermissionDeniedError'){
      return {kind:'permission',message:'麦克风权限被拒绝，请在「系统设置 → 隐私与安全性 → 麦克风」允许 DeepSeek Harness。'};
    }
    if(name==='NotFoundError'||name==='DevicesNotFoundError'||name==='OverconstrainedError'){
      return {kind:'deviceMissing',message:'未检测到可用的麦克风输入设备。'};
    }
    return {kind:'unavailable',message:err?.message||'无法开启麦克风录音。'};
  }

  function ErrorCard({state,onRetry}){
    const d=state.detail||{};
    const [copied,setCopied]=useState(false);
    const lines=[
      '# Antigravity 模式启动失败（宿主层）',
      '- 错误码: '+(d.code||'AG_HOST_SPAWN_FAILED'),
      '- HTTP 状态码: '+(d.httpStatusText||d.httpStatus||'-'),
      d.upstreamCode?'- 底层错误码: '+d.upstreamCode:'',
      d.incidentId?'- 事件 ID: '+d.incidentId:'',
      '- 错误描述: '+state.error,
      d.suggestion?'- 建议: '+d.suggestion:'',
      '- 结构化日志: '+(d.logPath||'~/Library/Application Support/AI Workbench/logs/incidents.jsonl'),
      '- AI 交接文档: '+(d.handoffPath||'~/Library/Application Support/AI Workbench/logs/LATEST_AI_HANDOFF.md'),
      '- 维护手册: ~/Tools/dsh-antigravity-mode/RECOVERY_AND_MAINTENANCE.md',
      Array.isArray(d.stderrTail)&&d.stderrTail.length?'\n```text\n'+d.stderrTail.join('\n')+'\n```':''
    ].filter(Boolean).join('\n');
    const badge=(t,bg,fg)=>h('span',{style:{padding:'1px 6px',borderRadius:999,fontSize:10.5,fontWeight:600,lineHeight:1.3,fontFamily:'ui-monospace,SFMono-Regular,Menlo,monospace',background:bg,color:fg}},t);
    const btn=(t,onClick,primary)=>h('button',{type:'button',onClick,style:{padding:'6px 14px',borderRadius:999,fontSize:12.5,fontWeight:500,cursor:'pointer',border:'0.5px solid var(--dsw-alias-border-l2)',background:primary?'var(--dsw-alias-button-primary-fill,#1d1d1f)':'transparent',color:primary?'var(--dsw-alias-label-on-color,#fff)':'var(--dsw-alias-label-primary)'}},t);
    return h('div',{role:'alert',style:{margin:'60px auto 0',maxWidth:560,padding:20,borderRadius:20,border:'0.5px solid var(--dsw-alias-border-l2)',background:'var(--dsw-alias-bg-layer-1)',boxShadow:'var(--dsw-shadow-lv2)',display:'flex',flexDirection:'column',gap:12}},
      h('strong',{style:{fontSize:15}},d.title||'Antigravity 服务启动失败'),
      h('div',{style:{display:'flex',gap:6,flexWrap:'wrap'}},
        badge('HTTP '+(d.httpStatusText||d.httpStatus||'?'),'color-mix(in srgb, var(--dsw-alias-state-business-primary, #3b82f6) 15%, transparent)','var(--dsw-alias-state-business-primary, #3b82f6)'),
        badge(d.code||'AG_HOST_SPAWN_FAILED','var(--dsw-alias-bg-layer-2)','var(--dsw-alias-label-secondary)'),
        d.upstreamCode?badge('底层 '+d.upstreamCode,'var(--dsw-alias-bg-layer-2)','var(--dsw-alias-label-secondary)'):null),
      h('div',{style:{fontSize:13.5,lineHeight:1.55}},state.error),
      d.suggestion?h('div',{style:{fontSize:12.5,color:'var(--dsw-alias-label-secondary)'}},'建议：'+d.suggestion):null,
      d.incidentId?h('div',{style:{fontSize:11.5,fontFamily:'ui-monospace,Menlo,monospace',color:'var(--dsw-alias-label-tertiary)'}},'事件 ID：'+d.incidentId):null,
      h('div',{style:{display:'flex',gap:8,justifyContent:'flex-end'}},
        btn('重试连接',onRetry,false),
        btn(copied?'已复制':'一键复制给 AI 排查',()=>{navigator.clipboard?.writeText(lines).then(()=>setCopied(true),()=>{});},true))
    );
  }

  const rail={
    position:'relative',zIndex:30,display:'flex',justifyContent:'center',alignItems:'center',
    height:52,borderTop:'0.5px solid var(--dsw-alias-border-l2)',
    background:'var(--dsw-alias-bg-base)',color:'var(--dsw-alias-label-primary)'
  };
  const cluster={
    display:'inline-flex',gap:3,border:'0.5px solid var(--dsw-alias-border-l2)',
    borderRadius:10,padding:3,background:'var(--dsw-specific-selector, var(--dsw-alias-bg-layer-1))'
  };
  const layer={
    position:'fixed',zIndex:25,left:0,right:0,top:0,bottom:52,WebkitAppRegion:'no-drag',
    background:'var(--dsw-alias-bg-base, Canvas)',color:'var(--dsw-alias-label-primary, CanvasText)'
  };

  const detectPlatform=()=>{
    const ds=document.documentElement.dataset.platform||'';
    if(ds)return ds;
    if(/mac/i.test(navigator.platform||navigator.userAgent||''))return 'darwin';
    return '';
  };

  function Switch(){
    const [selected,choose]=useState(false);
    const [mounted,mount]=useState(false);
    const [state,setState]=useState({});
    const [retryTick,setRetryTick]=useState(0);
    const [statusBadge,setStatusBadge]=useState({
      runningCount:0,pendingApprovalCount:0,pendingQuestionCount:0,errorCount:0,completedCount:0
    });
    const [dragRegions,setDragRegions]=useState([]);
    const [workbenchDark,setWorkbenchDark]=useState(null);
    const [hostEnv,setHostEnv]=useState(()=>({
      platform:detectPlatform(),
      fullscreen:document.documentElement.hasAttribute('data-fullscreen')
    }));
    const frame=useRef(null);
    const voiceRef=useRef(null);

    const cleanupVoice=useCallback(()=>{
      const cur=voiceRef.current;
      voiceRef.current=null;
      if(!cur)return;
      cur.aborted=true;
      if(cur.timer)clearInterval(cur.timer);
      try{if(cur.recorder&&cur.recorder.state==='recording')cur.recorder.stop();}catch{}
      try{cur.stream?.getTracks().forEach(t=>t.stop());}catch{}
      try{if(cur.context&&cur.context.state!=='closed')void cur.context.close().catch(()=>{});}catch{}
    },[]);

    useEffect(()=>cleanupVoice,[cleanupVoice]);
    useEffect(()=>{if(!selected)cleanupVoice();},[selected,cleanupVoice]);

    useEffect(()=>{
      if(!mounted||!selected)return;
      const controller=new AbortController();
      fetch('api/antigravity.panel',{signal:controller.signal,cache:'no-store'})
        .then(async response=>{
          const info=await response.json().catch(()=>({}));
          if(!response.ok||info.error){
            if(!controller.signal.aborted)setState({error:info.error||('面板连接失败（HTTP '+response.status+'）。'),detail:{...info,httpStatus:info.httpStatus||response.status}});
            return;
          }
          if(!controller.signal.aborted)setState(info);
        }).catch(error=>{if(!controller.signal.aborted)setState({error:'无法连接 Antigravity 宿主接口：'+error.message,detail:{code:'AG_NET_OFFLINE',httpStatus:0}});});
      return ()=>controller.abort();
    },[mounted,selected,retryTick]);

    const syncTheme=useCallback(()=>{
      const platform=detectPlatform();
      const fullscreen=document.documentElement.hasAttribute('data-fullscreen');
      setHostEnv(prev=>(prev.platform===platform&&prev.fullscreen===fullscreen)?prev:{platform,fullscreen});
      if(!frame.current?.contentWindow||!state.url)return;
      const theme=collectTokens();
      const dark=getComputedStyle(document.body).colorScheme==='dark'||document.body.hasAttribute('data-ds-dark-theme');
      const spriteHtml=document.querySelector('[data-dsh-icon-sprite]')?.outerHTML||'';
      frame.current.contentWindow.postMessage({
        type:'harness-theme',theme,dark,platform,fullscreen,spriteHtml
      },new URL(state.url).origin);
    },[state.url]);

    useEffect(()=>{
      syncTheme();
      const watch=new MutationObserver(()=>{cachedTokenNames=null;syncTheme();});
      for(const element of [document.body,document.documentElement]){
        watch.observe(element,{attributes:true,attributeFilter:['class','style','data-ds-dark-theme','data-fullscreen','data-platform']});
      }
      return ()=>watch.disconnect();
    },[syncTheme,selected]);

    useEffect(()=>{
      if(!state.url)return;
      const expectedOrigin=new URL(state.url).origin;
      const onMessage=(event)=>{
        if(event.source!==frame.current?.contentWindow||event.origin!==expectedOrigin)return;
        const data=event.data;
        if(!data||typeof data!=='object')return;
        if(data.type==='workbench-reconnect'){
          if(selected)setRetryTick(t=>t+1);
          return;
        }
        if(data.type==='workbench-ready'){
          syncTheme();
          return;
        }
        if(data.type==='workbench-theme'){
          setWorkbenchDark(Boolean(data.dark));
          return;
        }
        if(data.type==='workbench-drag-regions'){
          const list=Array.isArray(data.regions)?data.regions:[];
          const clean=[];
          for(const r of list.slice(0,8)){
            const x=Math.round(Number(r?.x));
            const y=Math.round(Number(r?.y));
            const w=Math.round(Number(r?.w));
            const hVal=Math.round(Number(r?.h));
            if(Number.isFinite(x)&&Number.isFinite(y)&&Number.isFinite(w)&&Number.isFinite(hVal)&&w>=16&&hVal>=12&&y>=0&&y+hVal<=64){
              clean.push({x:Math.max(0,x),y,w,h:hVal});
            }
          }
          setDragRegions(clean);
          return;
        }
        if(data.type==='workbench-status'){
          setStatusBadge({
            runningCount:Number(data.runningCount)||0,
            pendingApprovalCount:Number(data.pendingApprovalCount)||0,
            pendingQuestionCount:Number(data.pendingQuestionCount)||0,
            errorCount:Number(data.errorCount)||0,
            completedCount:Number(data.completedCount)||0
          });
          return;
        }
        if(data.type==='dsh-pick-directory'){
          const picker=window.__DSH_DIRECTORY_PICKER__;
          const requestId=data.requestId;
          if(!picker||typeof picker.pick!=='function'){
            event.source.postMessage({type:'dsh-pick-directory-result',requestId,path:null,supported:false},expectedOrigin);
            return;
          }
          Promise.resolve(picker.pick()).then(
            (picked)=>event.source?.postMessage({type:'dsh-pick-directory-result',requestId,path:picked??null,supported:true},expectedOrigin),
            (err)=>event.source?.postMessage({type:'dsh-pick-directory-result',requestId,path:null,supported:true,error:err?.message||String(err)},expectedOrigin)
          );
          return;
        }
        if(data.type==='workbench-voice-devices'){
          const requestId=data.requestId;
          const devicesApi=navigator.mediaDevices;
          if(!devicesApi||typeof devicesApi.getUserMedia!=='function'){
            event.source.postMessage({type:'harness-voice-devices-result',requestId,supported:false,devices:[]},expectedOrigin);
            return;
          }
          Promise.resolve(devicesApi.enumerateDevices?.()||[]).then(
            list=>{
              const devs=(Array.isArray(list)?list:[]).filter(d=>d.kind==='audioinput').map(d=>({
                deviceId:d.deviceId||'',label:d.label||'',groupId:d.groupId||''
              }));
              event.source?.postMessage({type:'harness-voice-devices-result',requestId,supported:true,devices:devs},expectedOrigin);
            },
            ()=>event.source?.postMessage({type:'harness-voice-devices-result',requestId,supported:true,devices:[]},expectedOrigin)
          );
          return;
        }
        if(data.type==='workbench-voice-cancel'){
          cleanupVoice();
          event.source.postMessage({type:'harness-voice-cancelled',requestId:data.requestId},expectedOrigin);
          return;
        }
        if(data.type==='workbench-voice-start'){
          const requestId=data.requestId;
          cleanupVoice();
          const devicesApi=navigator.mediaDevices;
          if(!devicesApi||typeof devicesApi.getUserMedia!=='function'||typeof MediaRecorder==='undefined'){
            event.source.postMessage({type:'harness-voice-error',requestId,kind:'unavailable',message:'当前环境不支持麦克风录音。'},expectedOrigin);
            return;
          }
          const session={aborted:false,stream:null,recorder:null,context:null,analyser:null,samples:new Float32Array(256),chunks:[],timer:null};
          voiceRef.current=session;
          const devId=typeof data.deviceId==='string'?data.deviceId:'';
          devicesApi.getUserMedia({
            audio:{echoCancellation:true,noiseSuppression:true,...(devId?{deviceId:{exact:devId}}:{})},
            video:false
          }).then(stream=>{
            if(session.aborted||voiceRef.current!==session){
              stream.getTracks().forEach(t=>t.stop());
              event.source?.postMessage({type:'harness-voice-error',requestId,kind:'cancelled',message:'录音已取消。'},expectedOrigin);
              return;
            }
            session.stream=stream;
            const ctx=new AudioContext();
            session.context=ctx;
            if(ctx.state==='suspended')ctx.resume().catch(()=>{});
            const analyser=ctx.createAnalyser();
            analyser.fftSize=session.samples.length;
            session.analyser=analyser;
            ctx.createMediaStreamSource(stream).connect(analyser);
            const silentSink=ctx.createGain();
            silentSink.gain.value=0;
            analyser.connect(silentSink);
            silentSink.connect(ctx.destination);
            const bindRecorder=(streamRef)=>{
              const segChunks=[];
              const rec=new MediaRecorder(streamRef);
              rec.ondataavailable=(ev)=>{if(!session.aborted&&ev.data&&ev.data.size>0)segChunks.push(ev.data);};
              rec.onerror=()=>{
                if(session.aborted||session.recorder!==rec)return;
                cleanupVoice();
                frame.current?.contentWindow?.postMessage({type:'harness-voice-error',kind:'interrupted',message:'录音过程意外中断。'},expectedOrigin);
              };
              return {rec,segChunks};
            };
            const first=bindRecorder(stream);
            session.bindRecorder=bindRecorder;
            session.recorder=first.rec;
            session.chunks=first.segChunks;
            for(const track of stream.getTracks()){
              track.addEventListener('ended',()=>{
                if(session.aborted)return;
                cleanupVoice();
                frame.current?.contentWindow?.postMessage({type:'harness-voice-error',kind:'interrupted',message:'麦克风连接已断开。'},expectedOrigin);
              });
            }
            session.timer=setInterval(()=>{
              if(session.aborted||!session.analyser)return;
              session.analyser.getFloatTimeDomainData(session.samples);
              let sum=0;
              for(let i=0;i<session.samples.length;i++)sum+=session.samples[i]*session.samples[i];
              const level=Math.sqrt(sum/session.samples.length);
              frame.current?.contentWindow?.postMessage({type:'harness-voice-level',level},expectedOrigin);
            },50);
            first.rec.start();
            const label=stream.getAudioTracks()[0]?.label||'';
            event.source?.postMessage({type:'harness-voice-started',requestId,deviceLabel:label},expectedOrigin);
          },err=>{
            if(voiceRef.current===session)voiceRef.current=null;
            const mapped=mapMicError(err);
            event.source?.postMessage({type:'harness-voice-error',requestId,...mapped},expectedOrigin);
          });
          return;
        }
        if(data.type==='workbench-voice-rollover'){
          const requestId=data.requestId;
          const maxSec=Math.max(1,Math.min(125,Number(data.maxDurationSeconds)||120));
          const session=voiceRef.current;
          const reply=(payload,transfer)=>event.source?.postMessage({type:'harness-voice-rollover-result',requestId,...payload},expectedOrigin,transfer||[]);
          if(!session||!session.recorder||!session.context||!session.stream||session.recorder.state!=='recording'||typeof session.bindRecorder!=='function'){
            reply({wavBuffer:null,durationSeconds:0,ok:false});
            return;
          }
          const oldRec=session.recorder;
          const oldChunks=session.chunks;
          const ctx=session.context;
          const next=session.bindRecorder(session.stream);
          let startedEarly=false;
          try{
            next.rec.start();
            startedEarly=true;
            session.recorder=next.rec;
            session.chunks=next.segChunks;
          }catch{}
          new Promise((resolve,reject)=>{
            oldRec.onstop=()=>resolve();
            oldRec.onerror=()=>reject(new Error('empty'));
            oldRec.stop();
          }).then(async()=>{
            if(!startedEarly&&!session.aborted&&voiceRef.current===session){
              next.rec.start();
              session.recorder=next.rec;
              session.chunks=next.segChunks;
            }
            if(session.aborted)return reply({wavBuffer:null,durationSeconds:0,ok:false});
            const blob=new Blob(oldChunks,{type:oldRec.mimeType});
            if(blob.size===0)return reply({wavBuffer:null,durationSeconds:0,ok:true});
            const decoded=await ctx.decodeAudioData(await blob.arrayBuffer());
            if(session.aborted)return reply({wavBuffer:null,durationSeconds:0,ok:false});
            const frameCount=Math.max(1,Math.floor(Math.min(decoded.duration,maxSec)*16000));
            const offline=new OfflineAudioContext(1,frameCount,16000);
            const src=offline.createBufferSource();
            src.buffer=decoded;
            src.connect(offline.destination);
            src.start();
            const resampled=await offline.startRendering();
            if(session.aborted)return reply({wavBuffer:null,durationSeconds:0,ok:false});
            const wav=encodeWav16k(resampled.getChannelData(0));
            const durationSeconds=resampled.length/16000;
            reply({wavBuffer:wav.buffer,durationSeconds,ok:true},[wav.buffer]);
          }).catch(()=>{
            if(!startedEarly&&!session.aborted&&voiceRef.current===session&&session.recorder===oldRec){
              try{
                next.rec.start();
                session.recorder=next.rec;
                session.chunks=next.segChunks;
              }catch{}
            }
            reply({wavBuffer:null,durationSeconds:0,ok:false});
          });
          return;
        }
        if(data.type==='workbench-voice-snapshot'){
          const requestId=data.requestId;
          const maxSec=Math.max(1,Math.min(125,Number(data.maxDurationSeconds)||120));
          const session=voiceRef.current;
          const reply=(payload,transfer)=>event.source?.postMessage({type:'harness-voice-snapshot-result',requestId,...payload},expectedOrigin,transfer||[]);
          if(!session||!session.recorder||!session.context||session.recorder.state!=='recording'){reply({wavBuffer:null});return;}
          new Promise(resolve=>{
            const done=()=>{session.recorder?.removeEventListener('dataavailable',done);resolve();};
            try{session.recorder.addEventListener('dataavailable',done);session.recorder.requestData();}catch{resolve();}
            setTimeout(resolve,600);
          }).then(async()=>{
            if(session.aborted||!session.chunks.length){reply({wavBuffer:null});return;}
            const blob=new Blob(session.chunks,{type:session.recorder.mimeType});
            const decoded=await session.context.decodeAudioData(await blob.arrayBuffer());
            const frameCount=Math.max(1,Math.floor(Math.min(decoded.duration,maxSec)*16000));
            const offline=new OfflineAudioContext(1,frameCount,16000);
            const src=offline.createBufferSource();
            src.buffer=decoded;src.connect(offline.destination);src.start();
            const resampled=await offline.startRendering();
            const wav=encodeWav16k(resampled.getChannelData(0));
            reply({wavBuffer:wav.buffer},[wav.buffer]);
          }).catch(()=>reply({wavBuffer:null}));
          return;
        }
        if(data.type==='workbench-voice-stop'){
          const requestId=data.requestId;
          const maxSec=Math.max(1,Math.min(125,Number(data.maxDurationSeconds)||120));
          const session=voiceRef.current;
          if(!session||!session.recorder||!session.context||session.recorder.state!=='recording'){
            cleanupVoice();
            event.source.postMessage({type:'harness-voice-error',requestId,kind:'empty',message:'未录制到有效音频。'},expectedOrigin);
            return;
          }
          if(session.timer){clearInterval(session.timer);session.timer=null;}
          const recorder=session.recorder;
          const ctx=session.context;
          new Promise((resolve,reject)=>{
            recorder.onstop=()=>resolve();
            recorder.onerror=()=>reject(new Error('empty'));
            recorder.stop();
          }).then(async()=>{
            session.stream?.getTracks().forEach(t=>t.stop());
            if(session.aborted)throw Error('cancelled');
            const blob=new Blob(session.chunks,{type:recorder.mimeType});
            if(blob.size===0)throw Error('empty');
            const decoded=await ctx.decodeAudioData(await blob.arrayBuffer());
            if(session.aborted)throw Error('cancelled');
            const frameCount=Math.max(1,Math.floor(Math.min(decoded.duration,maxSec)*16000));
            const offline=new OfflineAudioContext(1,frameCount,16000);
            const src=offline.createBufferSource();
            src.buffer=decoded;
            src.connect(offline.destination);
            src.start();
            const resampled=await offline.startRendering();
            if(session.aborted)throw Error('cancelled');
            const wav=encodeWav16k(resampled.getChannelData(0));
            const durationSeconds=resampled.length/16000;
            cleanupVoice();
            event.source?.postMessage({type:'harness-voice-result',requestId,wavBuffer:wav.buffer,durationSeconds},expectedOrigin,[wav.buffer]);
          }).catch(err=>{
            const msg=err?.message;
            cleanupVoice();
            if(msg==='cancelled')return;
            const kind=msg==='empty'?'empty':'unavailable';
            event.source?.postMessage({type:'harness-voice-error',requestId,kind,message:kind==='empty'?'未录制到有效音频。':'音频编码失败。'},expectedOrigin);
          });
        }
      };
      window.addEventListener('message',onMessage);
      return ()=>window.removeEventListener('message',onMessage);
    },[state.url,syncTheme,selected]);

    useEffect(()=>{
      if(!selected||!mounted||!state.url)return;
      const targetOrigin=new URL(state.url).origin;
      const notifyActivated=()=>frame.current?.contentWindow?.postMessage({type:'workbench-activated'},targetOrigin);
      const notifyHostFocus=()=>frame.current?.contentWindow?.postMessage({type:'workbench-host-focus'},targetOrigin);
      const timer=setTimeout(notifyActivated,20);
      const onVis=()=>{if(document.visibilityState==='visible')notifyHostFocus();};
      window.addEventListener('focus',notifyHostFocus);
      document.addEventListener('visibilitychange',onVis);
      return ()=>{
        clearTimeout(timer);
        window.removeEventListener('focus',notifyHostFocus);
        document.removeEventListener('visibilitychange',onVis);
      };
    },[selected,mounted,state.url]);

    function select(value){choose(value);if(value)mount(true);}

    const showDarwinDrag=hostEnv.platform==='darwin'&&!hostEnv.fullscreen;
    const hostDark=getComputedStyle(document.body).colorScheme==='dark'||document.body.hasAttribute('data-ds-dark-theme');
    const effectiveDark=workbenchDark!==null?workbenchDark:hostDark;
    const opaqueBg=effectiveDark?'#000000':'#ffffff';

    function button(title,value){
      const active=selected===value;
      const hasQuestion=statusBadge.pendingQuestionCount>0;
      const showAmber=value&&(hasQuestion||statusBadge.pendingApprovalCount>0);
      const showRed=value&&!active&&!showAmber&&statusBadge.errorCount>0;
      const showBlue=value&&!showAmber&&!showRed&&statusBadge.runningCount>0;
      const showGreen=value&&!active&&!showAmber&&!showRed&&!showBlue&&statusBadge.completedCount>0;

      // When Antigravity mode is active, match Antigravity's own resolved theme (dark/light)
      // instead of the DSH host's light/dark theme.
      const btnBg=selected
        ?(active?(effectiveDark?'#1f1f23':'#ffffff'):'transparent')
        :(active?'var(--dsw-alias-button-elevated-fill, var(--dsw-alias-interactive-bg-hover-solid))':'transparent');
      const btnBorder=selected
        ?(active?(effectiveDark?'rgba(255,255,255,0.14)':'rgba(0,0,0,0.08)'):'transparent')
        :(active?'var(--dsw-alias-border-l2)':'transparent');
      const btnColor=selected
        ?(active?(effectiveDark?'#f5f5f7':'#1d1d1f'):(effectiveDark?'rgba(245,245,247,0.58)':'rgba(29,29,31,0.58)'))
        :(active?'var(--dsw-alias-label-primary)':'var(--dsw-alias-label-secondary)');
      const btnShadow=selected
        ?(active?(effectiveDark?'0 1px 3px rgba(0,0,0,0.45)':'0 1px 2px rgba(15,17,21,0.08)'):'none')
        :(active?'var(--dsw-shadow-lv1, var(--dsw-elevation-soft))':'none');

      return h('button',{
        type:'button','aria-pressed':active,
        onClick:()=>select(value),
        style:{
          display:'inline-flex',alignItems:'center',gap:2,
          padding:'5px 15px',border:'0.5px solid '+btnBorder,
          borderRadius:8,whiteSpace:'nowrap',fontSize:12,fontWeight:550,lineHeight:'18px',
          background:btnBg,
          color:btnColor,
          boxShadow:btnShadow,
          cursor:'pointer',transition:'background-color 120ms ease, color 120ms ease, border-color 120ms ease'
        }
      },
      value?h(SparkIcon,null):null,
      title,
      (showAmber||showRed||showBlue||showGreen)?h('span',{
        title:showAmber
          ?(hasQuestion?'等待你回答问题':'有待确认的工具授权')
          :showRed
            ?'Antigravity 对话运行失败'
            :showBlue
              ?'Antigravity 正在运行'
              :'Antigravity 对话已完成',
        style:{
          width:6,height:6,borderRadius:'50%',marginLeft:6,flex:'none',
          background:showAmber
            ?'var(--dsw-alias-state-warn-primary, #f59e0b)'
            :showRed
              ?'var(--dsw-alias-state-error-primary, #ef4444)'
              :showBlue
                ?'var(--dsw-alias-state-business-primary, #4176e6)'
                :'var(--dsw-alias-state-success-primary, #22c55e)',
          boxShadow:showAmber
            ?'0 0 0 2px var(--dsw-alias-state-warn-tertiary, rgba(245,158,11,0.22))'
            :showRed
              ?'0 0 0 2px rgba(239,68,68,0.24)'
              :showBlue
                ?'0 0 0 2px var(--dsw-alias-state-business-tertiary, rgba(65,118,230,0.22))'
                :showGreen
                  ?'0 0 0 2px var(--dsw-alias-state-success-tertiary, rgba(34,197,94,0.22))'
                  :'none'
        }
      }):null);
    }

    const railStyle=selected?{
      ...rail,
      zIndex:80,
      background:opaqueBg,
      borderTop:'0.5px solid '+(effectiveDark?'rgba(255,255,255,0.10)':'rgba(15,17,21,0.09)'),
      color:effectiveDark?'#f4f4f6':'#0f1115',
      colorScheme:effectiveDark?'dark':'light'
    }:rail;
    const clusterStyle=selected?{
      ...cluster,
      zIndex:81,
      background:effectiveDark?'#121214':'#f5f5f7',
      border:'0.5px solid '+(effectiveDark?'rgba(255,255,255,0.10)':'rgba(0,0,0,0.08)')
    }:{...cluster,zIndex:81};
    const layerStyle={
      ...layer,
      background:opaqueBg,
      color:effectiveDark?'#f4f4f6':'#0f1115',
      colorScheme:effectiveDark?'dark':'light',
      isolation:'isolate',
      opacity:1,
      filter:'none',
      backdropFilter:'none'
    };

    return h('div',{style:railStyle},
      mounted&&h('section',{hidden:!selected,style:layerStyle,'aria-label':'Antigravity'},
        state.url?h('iframe',{
          src:state.url,ref:frame,onLoad:syncTheme,title:'Antigravity 聊天',
          allow:'clipboard-read; clipboard-write; microphone',
          style:{
            display:'block',border:0,width:'100%',height:'100%',position:'relative',zIndex:1,
            background:opaqueBg,colorScheme:effectiveDark?'dark':'light',
            opacity:1,filter:'none'
          }
        }):(state.error?h(ErrorCard,{state,onRetry:()=>{setState({});setRetryTick(t=>t+1);}}):h('p',{role:'status',style:{padding:'56px 26px 26px',margin:0,color:effectiveDark?'rgba(244,244,246,0.65)':'var(--dsw-alias-label-secondary)',fontSize:14}},'正在连接 Antigravity…')),
        showDarwinDrag&&h('div',{'aria-hidden':'true','data-window-drag':'',style:{position:'absolute',top:0,left:0,width:76,height:40,WebkitAppRegion:'drag',zIndex:2,pointerEvents:'auto'}}),
        showDarwinDrag&&h('div',{'aria-hidden':'true','data-window-drag':'',style:{position:'absolute',top:0,left:76,right:0,height:10,WebkitAppRegion:'drag',zIndex:2,pointerEvents:'auto'}}),
        ...(showDarwinDrag?dragRegions.map((r,idx)=>h('div',{
          key:'drag-'+idx,
          'aria-hidden':'true',
          'data-window-drag':'',
          style:{position:'absolute',left:r.x,top:r.y,width:r.w,height:r.h,WebkitAppRegion:'drag',zIndex:2,pointerEvents:'auto'}
        })):[])
      ),
      h('div',{role:'group','aria-label':'工作模式',style:clusterStyle},
        button('正常模式',false),button('Antigravity',true))
    );
  }

  const inject=['slots'];
  function apply(ctx){
    ctx.slots.inject('shell.bottom',()=>ctx.slots.register({
      name:'shell.bottom',id:namespace
    },Switch));
  }
  return {inject,apply};
}});
