(() => {
  'use strict';
  const app = document.getElementById('app');
  const toast = document.getElementById('toast');
  let timerId;
  let saveTimer;
  let saveInterval;
  let finalizationTimer;
  let visibilityHandler;
  let loadSequence=0;
  let draft;
  let currentToken;
  let creatorKey='';
  let issuedLinks=[];
  let keepaliveBytes=0;
  const text = (value) => value == null ? '' : String(value);
  const lines = (value) => Array.isArray(value) ? value.map(text).filter(Boolean) : text(value).split(/\n+/).map(v => v.trim()).filter(Boolean);
  const safeName = (value) => text(value).trim().slice(0, 120);
  const node = (tag, className, value) => { const n = document.createElement(tag); if (className) n.className = className; if (value !== undefined) n.textContent = text(value); return n; };
  const set = (selector, value) => { const n = app.querySelector(selector); if (n) n.textContent = text(value); return n; };
  const showToast = (message) => { toast.textContent = message; toast.hidden = false; clearTimeout(showToast.timer); showToast.timer = setTimeout(() => toast.hidden = true, 4500); };
  const modeLabel = (mode) => mode === 'ai' ? 'AI draft' : 'Template draft';
  const tokenFromHash = () => new URLSearchParams(location.hash.slice(1)).get('token');
  const absoluteLink = (token) => location.origin + location.pathname + '#token=' + encodeURIComponent(token);
  const fmtDate = (iso) => iso ? new Date(iso).toLocaleString([], {dateStyle:'medium',timeStyle:'short'}) : '—';
  const number = (x) => Number.isFinite(Number(x)) ? Number(x) : 0;
  const api = async (body,options={}) => {
    const payload=JSON.stringify(body),bytes=new TextEncoder().encode(payload).length,useKeepalive=Boolean(options.keepalive&&bytes+keepaliveBytes<60000);
    if(useKeepalive)keepaliveBytes+=bytes;
    const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),body.action==='autosave'?7000:15000);
    let response,data;
    try{
      response=await fetch('/api',{method:'POST',headers:{'Content-Type':'application/json'},body:payload,signal:controller.signal,keepalive:useKeepalive});
      try{data=await response.json();}catch(err){if(err.name==='AbortError')throw err;throw new Error('The server returned an unreadable response.');}
    }catch(err){if(err.name==='AbortError')throw new Error('The request timed out. Please retry.');throw err;}
    finally{clearTimeout(timeout);if(useKeepalive)keepaliveBytes-=bytes;}
    if (!response.ok) {const err=new Error(data.error || data.message || 'The request could not be completed.');err.status=response.status;throw err;}
    return data;
  };
  const view = (token) => api({action:'view',token});
  const busy = async (button, task) => {
    const old = button.textContent;
    button.disabled = true; button.textContent = 'Working…';
    try { return await task(); }
    catch (err) { showToast(err.message || 'Something went wrong.'); }
    finally { button.disabled = false; button.textContent = old; }
  };
  const copyButton = (url) => {
    const b = node('button','button button-outline','Copy link');
    b.type = 'button';
    b.addEventListener('click', async () => { try { await navigator.clipboard.writeText(url); showToast('Link copied.'); } catch { showToast('Select and copy the link shown.'); } });
    return b;
  };
  const linkRow = (label,url) => {
    const wrap=node('div','link-row'), title=node('strong','',label), field=node('div','copy-field'), input=node('input');
    input.value=url; input.readOnly=true; input.setAttribute('aria-label',label+' link'); input.addEventListener('focus',()=>input.select());
    field.append(input,copyButton(url)); wrap.append(title,field); return wrap;
  };
  const list = (parent,items,ordered=false) => {
    const ul=node(ordered?'ol':'ul'); for(const item of lines(items)) ul.append(node('li','',item)); parent.append(ul); return ul;
  };
  const panel = (title,body) => {
    const p=node('section','panel'), h=node('h3','',title); p.append(h); if(body) p.append(body); return p;
  };
  function landing() {
    clearInterval(timerId);
    app.innerHTML = `<section class="hero"><div><span class="eyebrow">A better signal for modern hiring</span><h1>Hire for <em>judgment,</em> not memorization.</h1><p>Turn a job description into a fair 45-minute, AI-allowed work sample. See how candidates reason, check their tools, and handle a real-world wrinkle.</p><div class="hero-actions"><a class="button button-primary" href="#create">Create an assessment <span aria-hidden="true">↗</span></a><button class="button button-outline" id="sample-button" type="button">Explore sample</button><a class="text-link" href="#how-it-works">See how it works →</a></div></div><div class="hero-preview" aria-hidden="true"><div class="preview-card"><div class="preview-top"><span class="preview-title">Assessment blueprint</span><span class="mini-badge">45 min · AI allowed</span></div><h3>Product Operations Lead</h3><p>A real task, with the right amount of ambiguity.</p><div class="preview-divider"></div><div class="preview-list"><div class="preview-row"><span>✓</span> One focused work sample</div><div class="preview-row"><span>✓</span> Five anchored scoring criteria</div><div class="preview-row"><span>✓</span> Live follow-up questions</div></div><div class="preview-stat"><span>Signals beyond the final answer</span><strong>01—05</strong></div></div></div></section>
    <div class="benefit-strip"><span><b>↗</b> Same task for every candidate</span><span><b>✳</b> AI use stays in the open</span><span><b>◈</b> Independent team scoring</span></div>
    <section class="workspace" id="create"><div class="section-heading"><div><span class="eyebrow">Build an assessment</span><h2>Start with the role.</h2><p>Paste the job description. We’ll turn it into a draft you can edit before candidates see it.</p></div><span class="step-pill"><b>1</b> Role details</span></div>
    <form class="form-card" id="create-form"><div class="form-grid">
    <div class="field"><label for="role-title">Role title</label><input id="role-title" name="roleTitle" placeholder="e.g. Product Operations Lead" required maxlength="120"></div>
    <div class="field"><label for="role-family">Role family</label><select id="role-family" name="roleFamily"><option value="product">Product & operations</option><option value="engineering">Engineering</option><option value="design">Design</option><option value="operations">Operations</option><option value="general">General / other</option></select></div>
    <div class="field field-full"><label for="creator-key">Manager access code</label><input id="creator-key" name="creatorKey" type="password" autocomplete="off" required placeholder="Enter your private code"><small>Required to create an assessment. Keep it private.</small></div>
    <div class="field field-full"><label for="jd">Job description</label><textarea id="jd" name="jd" placeholder="Paste responsibilities, team context, and what success looks like…" required minlength="80" maxlength="6000"></textarea><small>Include the core responsibilities and the decisions this person will make.</small></div>
    <div class="field field-full"><label for="skills">Skills to observe</label><input id="skills" name="skills" placeholder="e.g. prioritization, analytical thinking, clear communication" maxlength="500"><small>Separate skills with commas. You can refine the rubric in the next step.</small></div></div>
    <div class="form-footer"><p>45 minutes · Open book · AI allowed · Manager-reviewed before publishing</p><button class="button button-dark" type="submit">Generate draft <span aria-hidden="true">→</span></button></div></form></section>
    <section class="how-section" id="how-it-works"><div class="section-heading"><div><span class="eyebrow">The process</span><h2>Designed for useful evidence.</h2></div></div><div class="how-grid"><div class="how-card"><span class="number">01</span><h3>Shape the work sample</h3><p>Review and edit the task, live questions, and scoring rubric before publishing.</p></div><div class="how-card"><span class="number">02</span><h3>Let candidates use AI</h3><p>They complete the same timed task and report the prompts and tools they chose.</p></div><div class="how-card"><span class="number">03</span><h3>Compare team evidence</h3><p>Reviewers score independently. See agreements, gaps, and concrete examples together.</p></div></div></section>`;
    app.querySelector('#sample-button').addEventListener('click',demo);
    app.querySelector('#create-form').addEventListener('submit', async (event) => {
      event.preventDefault();
      const form=event.currentTarget, button=form.querySelector('button[type=submit]');
      const body={action:'draft',creatorKey:form.creatorKey.value.trim(),roleTitle:form.roleTitle.value.trim(),jd:form.jd.value.trim(),roleFamily:form.roleFamily.value,skills:form.skills.value.split(',').map(v=>v.trim()).filter(Boolean)};
      creatorKey=body.creatorKey;
      if(body.jd.length<80){showToast('Add a little more detail to the job description.');return;}
      await busy(button, async()=>{const result=await api(body);draft=result.draft;renderDraft();});
    });
  }
  function demo() {
    clearInterval(timerId);currentToken=null;
    app.innerHTML=`<div class="app-view"><div class="view-header"><div><span class="eyebrow">Read-only sample</span><h1>See the whole signal.</h1><p>A synthetic example shows what managers, candidates, and reviewers see. No access code needed.</p></div><button class="button button-outline" id="sample-back">← Back to builder</button></div><div class="demo-tabs" aria-label="Sample views"><button type="button" class="demo-tab active" data-demo="manager" aria-pressed="true">Manager</button><button type="button" class="demo-tab" data-demo="candidate" aria-pressed="false">Candidate</button><button type="button" class="demo-tab" data-demo="reviewer" aria-pressed="false">Reviewer</button></div><div id="demo-content"></div></div>`;
    const content=app.querySelector('#demo-content');
    const show=(role)=>{
      content.replaceChildren();
      const heading=panel(role==='manager'?'Published assessment':role==='candidate'?'45-minute work sample':'Independent scorecard');
      heading.append(node('span','badge badge-orange',role==='manager'?'Template draft · published':role==='candidate'?'AI allowed · open book':'Synthetic example'));
      heading.append(node('p','','Product Operations Lead — A customer onboarding backlog has grown 35% in four weeks. Review the fictional support notes and propose a two-week plan to reduce time to first value. Name your assumptions and one metric you would monitor.'));
      const del=node('div','surface-soft');del.append(node('strong','','Deliverables'));list(del,['A one-page priority plan','Three experiments with success measures','One risk and a mitigation']);heading.append(del);content.append(heading);
      if(role==='manager'){
        const questions=panel('Fixed live follow-up questions');list(questions,['Which assumption is most likely to change your plan?','What would you do if your first experiment missed its target?'],true);content.append(questions);
        const score=panel('Team rubric · example');const bars=node('div','rubric-bars');[['Problem framing',3.5],['Practical prioritization',3],['AI judgment',3.5],['Error detection',2.5],['Communication',4]].forEach(([name,value])=>{const row=node('div','rubric-row'),track=node('div','bar-track'),fill=node('div','bar-fill');fill.style.width=(value/4*100)+'%';track.append(fill);row.append(node('span','',name),track,node('span','',value.toFixed(1)));bars.append(row);});score.append(bars,node('p','small','Two independent reviewers · one disagreement to discuss'));content.append(score);
      }else if(role==='candidate'){
        const answer=panel('Candidate response · example');answer.append(node('p','','I would start by segmenting the backlog by customer stage and source, then pick one reversible workflow change. I would ask AI to summarize themes, verify each theme against the source notes, and flag missing context before prioritizing.'));content.append(answer);
        const activity=panel('AI activity · candidate reported');activity.append(node('p','','2 prompts logged · 1 issue caught. These counts are self-reported.'));content.append(activity);
      }else{
        const answer=panel('Candidate response and evidence');answer.append(node('p','','The candidate offers a clear segmentation plan, but gives little evidence for their estimate of impact. Their prompt log shows a useful verification step.'));content.append(answer);
        const rubric=panel('Score each criterion from 1 to 4');list(rubric,['Problem framing — 4/4: defines a measurable bottleneck','Practical prioritization — 3/4: plausible sequence, impact estimate needs support','AI judgment — 4/4: checks generated themes against source notes']);content.append(rubric);
      }
      app.querySelectorAll('.demo-tab').forEach(tab=>{const active=tab.dataset.demo===role;tab.classList.toggle('active',active);tab.setAttribute('aria-pressed',String(active));});
    };
    app.querySelectorAll('.demo-tab').forEach(tab=>tab.addEventListener('click',()=>show(tab.dataset.demo)));
    app.querySelector('#sample-back').addEventListener('click',()=>{landing();const h=app.querySelector('h1');h.tabIndex=-1;h.focus({preventScroll:true});window.scrollTo({top:0,behavior:'smooth'});});
    show('manager');const h=app.querySelector('h1');h.tabIndex=-1;h.focus({preventScroll:true});window.scrollTo({top:0,behavior:'instant'});
  }
  function editField(parent,label,key,opts={}) {
    const wrap=node('div','field'+(opts.full?' field-full':'')), id='edit-'+key, lab=node('label','',label), input=node(opts.multi?'textarea':'input');
    lab.htmlFor=id; input.id=id; input.value=Array.isArray(draft[key])?draft[key].join('\n'):text(draft[key]); input.dataset.key=key;
    if(opts.multi) input.classList.toggle('tall',!!opts.tall);
    wrap.append(lab,input); if(opts.help) wrap.append(node('small','',opts.help)); parent.append(wrap); return input;
  }
  function renderDraft() {
    clearInterval(timerId);
    app.innerHTML=`<div class="app-view"><div class="view-header"><div><span class="eyebrow">Assessment draft</span><h1>Make it yours.</h1><p>Every field is editable. Publish only after you’re comfortable using this same task with every candidate.</p></div><span class="badge badge-orange" id="draft-mode"></span></div><div class="two-col"><form id="draft-form" class="stack"><div class="panel"><div class="panel-header"><div><h2>Role and task</h2><p>Candidate-facing details</p></div></div><div class="form-grid" id="draft-main"></div></div><div class="panel"><div class="panel-header"><div><h2>Interview and reviewer notes</h2><p>The notes stay hidden from candidates.</p></div></div><div class="draft-grid" id="draft-private"></div></div><div class="panel"><div class="panel-header"><div><h2>Scoring rubric</h2><p>Five independent criteria, each scored from 1 to 4 with evidence.</p></div></div><div id="rubric-edit"></div></div><div class="toolbar"><button type="button" class="button button-outline" id="back-draft">← Start over</button><button class="button button-primary" type="submit" id="publish-button">Publish assessment →</button></div></form><aside class="stack"><div class="info-callout"><strong>Fair by design.</strong> Publication freezes this version. Candidates get the same instructions and fixed live follow-up questions.</div><div class="warning-callout"><strong>Review the draft carefully.</strong> Template drafts are curated starting points. If AI generation is configured, check its facts and wording too.</div></aside></div></div>`;
    set('#draft-mode',modeLabel(draft.generationMode));
    const main=app.querySelector('#draft-main'), priv=app.querySelector('#draft-private');
    editField(main,'Role title','roleTitle'); editField(main,'Job description','jd',{multi:true,full:true,tall:true});
    editField(main,'Work sample task','task',{multi:true,full:true,tall:true});
    editField(main,'Context and source material','context',{multi:true,full:true,tall:true});
    editField(main,'Deliverables (one per line)','deliverables',{multi:true,full:true});
    editField(priv,'Fixed live follow-up questions (one per line)','followUpQuestions',{multi:true,tall:true});
    editField(priv,'Planted issue / answer key','plantedIssue',{multi:true});
    editField(priv,'Reviewer notes','reviewerNotes',{multi:true});
    const rubric=app.querySelector('#rubric-edit');
    (draft.rubric||[]).forEach((criterion,index)=>{
      const box=node('div','criterion-editor');
      const first=node('div','field'), second=node('div','field'), anchors=node('div','anchors');
      const name=node('input'), description=node('textarea'); name.value=text(criterion.name);description.value=text(criterion.description);name.setAttribute('aria-label','Criterion '+(index+1)+' name');description.setAttribute('aria-label','Criterion '+(index+1)+' description');
      first.append(node('label','','Criterion '+(index+1)),name);second.append(node('label','','What to look for'),description);
      box.append(first,second);
      for(let score=1;score<=4;score++){const f=node('div','field'), label=node('label','','Score '+score), input=node('input');input.value=text(criterion.anchors?.[score]);input.setAttribute('aria-label','Criterion '+(index+1)+' score '+score+' anchor');f.append(label,input);anchors.append(f);}
      box.append(anchors);rubric.append(box);
    });
    app.querySelector('#back-draft').addEventListener('click',()=>{if(confirm('Discard this draft and start over?'))landing();});
    const draftHeading=app.querySelector('h1');draftHeading.tabIndex=-1;draftHeading.focus({preventScroll:true});window.scrollTo({top:0,behavior:'instant'});
    app.querySelector('#draft-form').addEventListener('submit',async(e)=>{
      e.preventDefault(); const form=e.currentTarget, button=form.querySelector('#publish-button');
      form.querySelectorAll('[data-key]').forEach(input=>{draft[input.dataset.key]=['deliverables','followUpQuestions'].includes(input.dataset.key)?lines(input.value):input.value.trim();});
      const rubricBoxes=Array.from(form.querySelectorAll('.criterion-editor'));
      draft.rubric=rubricBoxes.map((box,index)=>{const input=box.querySelectorAll('input');return {...draft.rubric[index],name:input[0].value.trim(),description:box.querySelector('textarea').value.trim(),anchors:{1:input[1].value.trim(),2:input[2].value.trim(),3:input[3].value.trim(),4:input[4].value.trim()}};});
      if(!draft.roleTitle||!draft.task||!draft.deliverables.length||!draft.followUpQuestions.length||draft.rubric.some(x=>!x.name||!x.description||[1,2,3,4].some(n=>!x.anchors[n]))){showToast('Complete the task, questions, and all rubric descriptions and score anchors.');return;}
      await busy(button,async()=>{const result=await api({action:'publish',draft,creatorKey});currentToken=result.managerToken;history.replaceState(null,'',absoluteLink(currentToken));draft=undefined;await loadToken(currentToken);showToast('Assessment published. Keep your manager link safe.');});
    });
  }
  function assessmentDetails(assessment,role) {
    const wrap=node('div','stack');
    const task=panel('The work sample');task.append(node('p','',assessment.task));wrap.append(task);
    if(assessment.context)wrap.append(panel('Context and source material',node('p','',assessment.context)));
    const del=panel('What to submit');list(del,assessment.deliverables);wrap.append(del);
    return wrap;
  }
  function manager(data) {
    const a=data.assessment||{}, candidates=data.candidates||[];
    app.innerHTML=`<div class="app-view"><div class="view-header"><div><span class="eyebrow">Manager workspace</span><h1 id="manager-title"></h1><p>One published task. Shared evidence from every candidate and reviewer.</p></div><div class="view-actions"><span class="badge">Published</span></div></div><div class="two-col"><div class="stack"><section class="panel"><div class="panel-header"><div><h2>Invite a candidate</h2><p>Each candidate gets a private 45-minute link. Add reviewers for independent scoring.</p></div></div><form id="invite-form" class="form-grid"><div class="field"><label for="candidate-name">Candidate name</label><input id="candidate-name" required maxlength="120" placeholder="e.g. Alex Morgan"></div><div class="field"><label for="reviewer-names">Reviewer names</label><input id="reviewer-names" required placeholder="e.g. Priya, Jordan"><small>Separate names with commas.</small></div><div class="field field-full"><button class="button button-dark" type="submit">Create private links →</button></div></form><div id="invite-links"></div></section><section class="panel"><div class="panel-header"><div><h2>Candidates</h2><p>Reported AI activity and independent team scores.</p></div><span class="badge badge-blue" id="candidate-count"></span></div><div id="candidate-list"></div></section><section class="panel"><div class="panel-header"><h2>Published assessment</h2><span class="badge badge-orange" id="manager-mode"></span></div><div id="manager-assessment"></div></section></div><aside class="stack"><div class="panel"><h3>Your manager link</h3><p>Bookmark this link. Anyone holding it can manage this assessment.</p><div id="manager-link"></div></div><div class="info-callout"><strong>Candidate-reported data.</strong> Prompt and error-catch counts come from what candidates choose to log. Review the actual response and evidence before deciding.</div><div class="warning-callout"><strong>Use synthetic data for now.</strong> This is a prototype and is not ready for real employment decisions.</div></aside></div></div>`;
    set('#manager-title',a.roleTitle||'Assessment');set('#candidate-count',candidates.length+' candidates');set('#manager-mode',modeLabel(a.generationMode));
    app.querySelector('#manager-link').append(linkRow('Manager',absoluteLink(currentToken)));
    app.querySelector('#manager-assessment').append(assessmentDetails(a,'manager'));
    if(a.followUpQuestions?.length){const q=panel('Fixed live questions');list(q,a.followUpQuestions,true);app.querySelector('#manager-assessment').append(q);}
    const savedLinks=app.querySelector('#invite-links');if(issuedLinks.length){savedLinks.append(node('h3','','Save these invitation links'),node('p','small muted','These links are available in this tab only. Copy them before reloading.'));for(const link of issuedLinks)savedLinks.append(linkRow(link.label,link.url));}
    const area=app.querySelector('#candidate-list');
    if(!candidates.length){const empty=node('div','empty-state');empty.append(node('div','empty-icon','↗'),node('h3','','No candidates yet'),node('p','','Invite a candidate and their reviewers to begin collecting evidence.'));area.append(empty);}
    else {
      for(const c of candidates) {
        const card=node('article','detail-card');card.style.padding='19px';card.style.marginBottom='12px';
        const head=node('div','panel-header'), title=node('div'), badge=node('span','badge '+(c.submittedAt?'':c.startedAt?'badge-orange':'badge-blue'),c.submittedAt?'Submitted':c.startedAt?'In progress':'Not started');
        title.append(node('h3','',c.name),node('p','small muted','Started '+fmtDate(c.startedAt)+' · Submitted '+fmtDate(c.submittedAt)));head.append(title,badge);card.append(head);
        const stats=node('div','stat-grid');[['Prompts logged',c.promptCount||0],['Issues caught',c.errorCatchCount||0],['Scorecards',(c.scorecards||[]).length]].forEach(([label,value])=>{const s=node('div','stat');s.append(node('b','',value),node('span','',label));stats.append(s);});card.append(stats);
        const cards=c.scorecards||[];
        if(cards.length) {
          const summary=node('div','surface-soft');summary.style.marginTop='14px';summary.append(node('strong','small','Team rubric'));
          const bars=node('div','rubric-bars');bars.style.marginTop='13px';
          (a.rubric||[]).forEach(criterion=>{
            const values=cards.map(sc=>(sc.scores||[]).find(s=>s.criterionId===criterion.id)?.score).filter(v=>Number.isFinite(Number(v)));
            if(!values.length)return;const avg=values.reduce((x,y)=>x+Number(y),0)/values.length;
            const row=node('div','rubric-row'), track=node('div','bar-track'), fill=node('div','bar-fill');fill.style.width=(avg/4*100)+'%';track.append(fill);row.append(node('span','',criterion.name),track,node('span','',avg.toFixed(1)));bars.append(row);
          });summary.append(bars);
          const scores=cards.flatMap(sc=>(sc.scores||[]).map(s=>({reviewer:sc.reviewerName,score:s})));
          const spread=(a.rubric||[]).some(cr=>{const v=scores.filter(x=>x.score.criterionId===cr.id).map(x=>number(x.score.score));return v.length>1&&Math.max(...v)-Math.min(...v)>=2;});
          if(spread)summary.append(node('p','small','Reviewers differ by at least two points on a criterion. Discuss the evidence.'));
          for(const sc of cards){const detail=document.createElement('details');detail.style.marginTop='11px';const sum=node('summary','small',sc.reviewerName+' · submitted '+fmtDate(sc.submittedAt));detail.append(sum);for(const score of sc.scores||[]){const cr=(a.rubric||[]).find(x=>x.id===score.criterionId);detail.append(node('p','small',(cr?.name||score.criterionId)+' — '+score.score+'/4: '+text(score.evidence)));}summary.append(detail);}
          card.append(summary);
        }area.append(card);
      }
    }
    app.querySelector('#invite-form').addEventListener('submit',async(e)=>{
      e.preventDefault();const form=e.currentTarget,button=form.querySelector('button');
      const candidateName=safeName(form.querySelector('#candidate-name').value);
      const reviewerNames=form.querySelector('#reviewer-names').value.split(',').map(safeName).filter(Boolean);
      if(!reviewerNames.length){showToast('Add at least one reviewer.');return;}
      const requestedToken=currentToken;
      await busy(button,async()=>{const result=await api({action:'invite',token:requestedToken,candidateName,reviewerNames});
        if(requestedToken!==currentToken)return;
        issuedLinks.push({label:candidateName+' · candidate',url:result.candidateUrl});
        for(const reviewer of result.reviewerUrls||[])issuedLinks.push({label:reviewer.name+' · reviewer',url:reviewer.url});
        const holder=app.querySelector('#invite-links');holder.replaceChildren(node('h3','','Save these invitation links'),node('p','small muted','Share each link only with its intended person.'));
        for(const link of issuedLinks)holder.append(linkRow(link.label,link.url));
        form.reset();showToast('Private links created.');
        try{const fresh=await view(requestedToken);if(requestedToken===currentToken)manager(fresh);}catch{}
      });
    });
  }
  function candidate(data) {
    const a=data.assessment||{},c=data.candidate||{};
    app.innerHTML=`<div class="app-view"><div class="view-header"><div><span class="eyebrow">Candidate work sample</span><h1 id="candidate-title"></h1><p id="candidate-subtitle"></p></div><div id="timer-holder"></div></div><div class="two-col"><div class="stack"><div id="candidate-details"></div><div id="candidate-work"></div></div><aside class="stack"><div class="panel"><h3>How this works</h3><p>You have 45 minutes after starting. This is open book: use notes, search, or AI. The assessment asks you to show your reasoning and check what your tools produce.</p><div class="info-callout">Your AI prompts, tools, and caught issues are self-reported. Record only what you’re comfortable sharing with the hiring team.</div></div><div class="panel"><h3>What reviewers value</h3><p>Clear reasoning, sound judgment, concrete tradeoffs, and a useful final result. The team will use a shared rubric.</p></div></aside></div></div>`;
    set('#candidate-title',a.roleTitle||'Work sample');set('#candidate-subtitle','Hello, '+(c.name||'candidate')+'. This is an AI-allowed, open-book task.');
    if(c.startedAt) app.querySelector('#candidate-details').append(assessmentDetails(a,'candidate'));
    const work=app.querySelector('#candidate-work'),holder=app.querySelector('#timer-holder');
    if(c.submittedAt) {
      holder.append(node('span','badge','Submitted '+fmtDate(c.submittedAt)));
      const done=panel('Submission received');done.append(node('p','',c.submissionSource==='autosave'?'Your last saved draft was finalized when time ended. The hiring team will use that work and the fixed live questions below.':'Your response is in. The hiring team will use your work and the fixed live questions below.'));
      if(a.followUpQuestions?.length)list(done,a.followUpQuestions,true);
      work.append(done);return;
    }
    if(!c.startedAt){
      const start=panel('Ready to begin?');start.append(node('p','','Start when you have a clear 45-minute window. The timer runs on the server and continues after a refresh.'));
      const button=node('button','button button-primary','Start 45-minute sample →');button.type='button';
      button.addEventListener('click',()=>busy(button,async()=>{await api({action:'start',token:currentToken});await loadToken(currentToken);}));
      start.append(button);work.append(start);return;
    }
    const timer=node('div','timer');timer.setAttribute('role','timer');const announce=node('span','sr-only');announce.setAttribute('aria-live','polite');holder.append(timer,announce);
    let serverNow=new Date(data.serverTime||Date.now()).getTime(),startPerf=performance.now(),deadline=new Date(c.deadline).getTime();
    let expiryHandled=false,warnedFive=false,warnedOne=false,nearSaveTen=false,nearSaveFive=false,saveDraft=()=>Promise.resolve();
    const updateTimer=()=>{const remaining=Math.max(0,deadline-(serverNow+performance.now()-startPerf));const mins=Math.floor(remaining/60000),secs=Math.floor(remaining%60000/1000);timer.textContent='◷  '+String(mins).padStart(2,'0')+':'+String(secs).padStart(2,'0')+' remaining';timer.classList.toggle('urgent',remaining<300000);
      if(remaining<=300000&&!warnedFive){warnedFive=true;announce.textContent=remaining>240000?'Five minutes remain.':'Less than five minutes remain.';}if(remaining<=60000&&!warnedOne){warnedOne=true;announce.textContent=remaining>45000?'One minute remains.':'Less than one minute remains.';}
      if(remaining>0&&remaining<=10000&&!nearSaveTen){nearSaveTen=true;saveDraft(true);}if(remaining>0&&remaining<=5000&&!nearSaveFive){nearSaveFive=true;saveDraft(true);}
      if(!remaining&&!expiryHandled){expiryHandled=true;clearInterval(timerId);clearInterval(saveInterval);clearTimeout(saveTimer);announce.textContent='Time is up. Your last pre-deadline save will be finalized.';if(confirmationBox)confirmationBox.remove();submit.disabled=true;response.disabled=true;issueInput.disabled=true;addPrompt.disabled=true;logArea.querySelectorAll('input,textarea,button').forEach(x=>x.disabled=true);work.append(node('div','warning-callout','Time is up. Any work saved before the deadline will be finalized for the hiring team. This may take about two minutes.'));const activeToken=currentToken;finalizationTimer=setTimeout(()=>{if(activeToken===currentToken)loadToken(activeToken);},125000);}
    };
    const form=panel('Your work');form.append(node('p','','Explain your approach and your final recommendation or deliverable. Your draft saves automatically to our server. If time runs out before you submit, your last saved draft will be sent to the hiring team.'));
    const responseWrap=node('div','field'),lab=node('label','','Your response'),response=node('textarea');response.id='candidate-response';lab.htmlFor=response.id;response.rows=13;response.maxLength=20000;response.required=true;response.placeholder='Write your work here…';responseWrap.append(lab,response);form.append(responseWrap);
    const log=panel('AI prompt and tool log');log.append(node('p','','Optional. List the prompts and tools you used. Counts are candidate-reported, not independently verified.'));
    const logArea=node('div');log.append(logArea);const addPrompt=node('button','button button-outline','+ Add prompt');addPrompt.type='button';const saveStatus=node('p','small muted',c.lastSavedAt?'Last saved '+fmtDate(c.lastSavedAt):'Your work will save automatically.');log.append(addPrompt,saveStatus);
    const issues=panel('Issues you noticed');issues.append(node('p','','Optional. If you found bad data, unclear assumptions, or an AI mistake, describe each issue on a separate line. Up to 10 issues, 500 characters each.'));
    const issueWrap=node('div','field'),issueInput=node('textarea');issueInput.rows=4;issueInput.placeholder='One issue per line…';issueInput.maxLength=5000;issueInput.setAttribute('aria-label','Issues noticed');issueWrap.append(issueInput);issues.append(issueWrap);
    const addRow=(tool='',prompt='')=>{
      if(logArea.querySelectorAll('.prompt-row').length>=20){showToast('You can log up to 20 prompts.');return;}
      const row=node('div','prompt-row'),grid=node('div','form-grid'),toolWrap=node('div','field'),promptWrap=node('div','field field-full');
      const t=node('input'),p=node('textarea');t.placeholder='Tool name (e.g. ChatGPT)';t.maxLength=80;t.value=tool;p.placeholder='What did you ask?';p.maxLength=1000;p.value=prompt;
      const rowId='prompt-'+Math.random().toString(36).slice(2);t.id=rowId+'-tool';p.id=rowId+'-text';const toolLabel=node('label','','Tool'),promptLabel=node('label','','Prompt');toolLabel.htmlFor=t.id;promptLabel.htmlFor=p.id;toolWrap.append(toolLabel,t);promptWrap.append(promptLabel,p);grid.append(toolWrap,promptWrap);
      const remove=node('button','text-link','Remove');remove.type='button';remove.addEventListener('click',()=>{row.remove();persist();});
      row.append(grid,remove);logArea.append(row);t.addEventListener('input',persist);p.addEventListener('input',persist);
    };
    const storageKey='openbook-draft-'+currentToken;
    let localRecord=null;try{localRecord=JSON.parse(sessionStorage.getItem(storageKey)||'null');}catch{}
    let serverRevision=Number(c.draft?.revision||0),lastSavedPayload='',lastSaveAttemptAt=0,saveConflict=Boolean(localRecord?.conflict),showConflictChoice=()=>{};
    let saving=false,queued=false,queuedUrgent=false,queuedLeaving=false,savePromise=Promise.resolve(),retryTimerId,retryDelay=500;
    let pendingSave=localRecord?.pending||null;
    const snapshot=()=>({action:'autosave',token:currentToken,response:response.value,promptLog:Array.from(logArea.querySelectorAll('.prompt-row')).map(row=>({tool:row.querySelector('input').value.trim(),prompt:row.querySelector('textarea').value.trim()})).filter(x=>x.tool||x.prompt),caughtIssues:lines(issueInput.value)});
    const writeLocal=(changes)=>{try{const local=JSON.parse(sessionStorage.getItem(storageKey)||'null')||{response:response.value,issues:issueInput.value,prompts:[]};Object.assign(local,changes);sessionStorage.setItem(storageKey,JSON.stringify(local));}catch{}};
    saveDraft=(urgent=false,leaving=false)=>{
      if(expiryHandled||saveConflict||!document.contains(response))return Promise.resolve();
      if(saving){queued=true;queuedUrgent=queuedUrgent||urgent;queuedLeaving=queuedLeaving||leaving;return savePromise;}
      let request=pendingSave;
      if(!request){
        const payload=snapshot(),serialized=JSON.stringify(payload);
        if(!payload.response.trim()&&!payload.promptLog.length&&!payload.caughtIssues.length&&!lastSavedPayload)return Promise.resolve();
        if(payload.promptLog.length>20||payload.caughtIssues.length>10||payload.caughtIssues.some(x=>x.length>500)){saveStatus.textContent='Use up to 20 prompts and 10 issues of 500 characters each.';return Promise.resolve();}
        if(serialized===lastSavedPayload)return Promise.resolve();
        const elapsed=Date.now()-lastSaveAttemptAt;
        if(!urgent&&elapsed<15000){clearTimeout(saveTimer);saveTimer=setTimeout(()=>saveDraft(),15000-elapsed);return Promise.resolve();}
        if(serverRevision>=300){saveStatus.textContent='Save limit reached. Submit your work before time ends.';return Promise.resolve();}
        payload.revision=serverRevision+1;payload.expectedPreviousRevision=serverRevision;
        request={payload,serialized};pendingSave=request;writeLocal({pending:request});
      }
      saving=true;lastSaveAttemptAt=Date.now();saveStatus.textContent='Saving work…';
      savePromise=api(request.payload,{keepalive:leaving}).then(result=>{
        serverRevision=Number(result.revision||request.payload.revision);lastSavedPayload=request.serialized;pendingSave=null;retryDelay=500;clearTimeout(retryTimerId);
        const dirty=JSON.stringify(snapshot())!==request.serialized;
        writeLocal({pending:null,revision:serverRevision,dirty,conflict:false});
        if(document.contains(saveStatus))saveStatus.textContent='Saved at '+fmtDate(result.savedAt);
        if(dirty){queued=true;queuedUrgent=true;}
      }).catch(err=>{
        if(err.status===409&&!/45-minute window|already submitted/i.test(err.message||'')){
          pendingSave=null;saveConflict=true;writeLocal({pending:null,conflict:true});
          if(document.contains(saveStatus))saveStatus.textContent='Another tab saved a different draft. Choose which work to keep.';
          view(currentToken).then(fresh=>{if(!document.contains(response))return;remote=fresh.candidate?.draft||remote;serverRevision=Math.max(serverRevision,Number(remote?.revision||0));showConflictChoice();}).catch(()=>showConflictChoice());
        }else if(err.status===400){
          pendingSave=null;writeLocal({pending:null});
          if(document.contains(saveStatus))saveStatus.textContent=err.message||'This draft could not be saved. Check its length.';
        }else{
          if(document.contains(saveStatus))saveStatus.textContent='Save outcome uncertain. Retrying the same revision…';
          if(err.status===409&&/45-minute window/i.test(err.message||'')&&!document.hidden)visibilityHandler?.();
          if(!expiryHandled){clearTimeout(retryTimerId);retryTimerId=setTimeout(()=>saveDraft(true),retryDelay);retryDelay=Math.min(8000,retryDelay*2);}
        }
      }).finally(()=>{
        saving=false;if(queued&&!saveConflict&&!expiryHandled){const u=queuedUrgent,l=queuedLeaving;queued=false;queuedUrgent=false;queuedLeaving=false;saveDraft(u,l);}
      });
      return savePromise;
    };
    const persist=()=>{writeLocal({response:response.value,issues:issueInput.value,prompts:Array.from(logArea.querySelectorAll('.prompt-row')).map(row=>({tool:row.querySelector('input').value,prompt:row.querySelector('textarea').value})),revision:serverRevision,dirty:true,conflict:saveConflict,pending:pendingSave});clearTimeout(saveTimer);saveTimer=setTimeout(()=>saveDraft(),2500);};
    let remote=c.draft;const saved=localRecord?.dirty?localRecord:remote&&Number(remote.revision||0)>Number(localRecord?.revision||0)?remote:localRecord||remote;
    if(localRecord?.dirty&&!localRecord.pending&&remote&&Number(remote.revision||0)>Number(localRecord.revision||0))saveConflict=true;
    if(saved){response.value=text(saved.response);issueInput.value=Array.isArray(saved.caughtIssues)?saved.caughtIssues.join('\n'):text(saved.issues);for(const item of saved.prompts||saved.promptLog||[])addRow(item.tool,item.prompt);}
    if(remote)lastSavedPayload=JSON.stringify({action:'autosave',token:currentToken,response:text(remote.response),promptLog:remote.promptLog||[],caughtIssues:remote.caughtIssues||[]});
    showConflictChoice=()=>{
      if(!saveConflict||!document.contains(response)||work.querySelector('.conflict-choice'))return;
      const box=node('div','warning-callout conflict-choice');box.append(node('strong','','Two different drafts need your choice.'),node('p','small','This tab has unsaved work and the server has another version. Choose one before autosave continues. Your timer keeps running.'));
      const keep=node('button','button button-dark','Keep this tab’s work'),useServer=node('button','button button-outline','Load saved draft');keep.type='button';useServer.type='button';useServer.style.marginLeft='8px';
      keep.addEventListener('click',()=>{saveConflict=false;pendingSave=null;serverRevision=Math.max(serverRevision,Number(remote?.revision||0));box.remove();persist();saveDraft(true);saveStatus.textContent='Saving selected local work…';});
      useServer.addEventListener('click',()=>{if(!remote)return;response.value=text(remote.response);issueInput.value=lines(remote.caughtIssues).join('\n');logArea.replaceChildren();for(const item of remote.promptLog||[])addRow(item.tool,item.prompt);saveConflict=false;serverRevision=Math.max(serverRevision,Number(remote.revision||0));lastSavedPayload=JSON.stringify(snapshot());try{sessionStorage.removeItem(storageKey);}catch{}box.remove();saveStatus.textContent='Loaded the latest saved draft.';});
      box.append(keep);if(remote)box.append(useServer);work.prepend(box);
    };
    if(saveConflict)showConflictChoice();
    response.addEventListener('input',persist);issueInput.addEventListener('input',persist);addPrompt.addEventListener('click',()=>{addRow();persist();});
    const submit=node('button','button button-primary','Submit final work →');submit.type='button';submit.style.marginTop='17px';
    let submitting=false,confirmationBox;
    const prepareSubmission=()=>{
      if(response.value.trim().length<20){showToast('Write at least 20 characters before submitting.');response.focus();return null;}
      const promptLog=Array.from(logArea.querySelectorAll('.prompt-row')).map(row=>({tool:row.querySelector('input').value.trim(),prompt:row.querySelector('textarea').value.trim()})).filter(x=>x.tool||x.prompt);
      const caughtIssues=lines(issueInput.value);
      if(promptLog.length>20||promptLog.some(x=>x.tool.length<2||x.prompt.length<2)){showToast('Keep to 20 prompts and fill in both tool and prompt for each.');return null;}
      if(caughtIssues.length>10||caughtIssues.some(x=>x.length>500)){showToast('Keep to 10 issues of 500 characters each.');return null;}
      return {action:'submit',token:currentToken,response:response.value.trim(),promptLog,caughtIssues};
    };
    const submitFinal=()=>{
      if(submitting||expiryHandled)return;
      if(!prepareSubmission())return;
      saveDraft(true);
      if(confirmationBox)return;
      confirmationBox=node('div','info-callout');confirmationBox.style.marginTop='12px';
      confirmationBox.append(node('strong','','Submit final work?'),node('p','small','This is final. The timer keeps running until the server receives your response.'));
      const confirmButton=node('button','button button-dark','Yes, submit now'),cancelButton=node('button','button button-outline','Keep editing');
      confirmButton.type='button';cancelButton.type='button';cancelButton.style.marginLeft='8px';
      cancelButton.addEventListener('click',()=>{confirmationBox.remove();confirmationBox=null;});
      confirmButton.addEventListener('click',async()=>{
        if(submitting||expiryHandled)return;
        const remaining=deadline-(serverNow+performance.now()-startPerf);
        if(remaining<=0){updateTimer();return;}
        const payload=prepareSubmission();if(!payload)return;
        saveDraft(true);submitting=true;confirmButton.disabled=true;
        await busy(submit,async()=>{await api(payload);try{sessionStorage.removeItem(storageKey);}catch{}await loadToken(currentToken);showToast('Your response was submitted.');});
        submitting=false;if(document.contains(confirmButton))confirmButton.disabled=false;
      });
      confirmationBox.append(confirmButton,cancelButton);work.append(confirmationBox);
    };
    submit.addEventListener('click',submitFinal);
    work.append(form,log,issues,submit);
    updateTimer();timerId=setInterval(updateTimer,1000);saveInterval=setInterval(saveDraft,15000);if(pendingSave&&!expiryHandled)saveDraft(true);
    response.addEventListener('blur',()=>saveDraft());issueInput.addEventListener('blur',()=>saveDraft());
    if(visibilityHandler)document.removeEventListener('visibilitychange',visibilityHandler);
    const activeToken=currentToken;visibilityHandler=async()=>{if(activeToken!==currentToken||!document.contains(timer))return;if(document.hidden){saveDraft(true,true);return;}try{const fresh=await view(activeToken);if(activeToken!==currentToken||!document.contains(timer))return;if(fresh.candidate?.submittedAt){loadToken(activeToken);return;}serverNow=new Date(fresh.serverTime||Date.now()).getTime();startPerf=performance.now();deadline=new Date(fresh.candidate?.deadline||c.deadline).getTime();updateTimer();}catch{updateTimer();}};
    document.addEventListener('visibilitychange',visibilityHandler);window.addEventListener('focus',visibilityHandler);window.addEventListener('pageshow',visibilityHandler);
  }
  function reviewer(data) {
    const a=data.assessment||{},c=data.candidate||{},existing=data.scorecard;
    app.innerHTML=`<div class="app-view"><div class="view-header"><div><span class="eyebrow">Reviewer scorecard</span><h1 id="reviewer-title"></h1><p>Score independently, using evidence from the submitted work.</p></div><span class="badge badge-blue" id="reviewer-badge"></span></div><div class="two-col"><div class="stack"><section class="panel"><div class="panel-header"><h2>Candidate response</h2><span class="badge" id="submitted-date"></span></div><div id="reviewer-task"></div><div class="divider"></div><h3>Response</h3><p id="candidate-response-text" style="white-space:pre-wrap"></p><div class="divider"></div><h3>AI activity · candidate reported</h3><div id="reviewer-prompts"></div><h3 style="margin-top:18px">Issues they reported</h3><div id="reviewer-issues"></div></section><section class="panel"><h2>Fixed live questions</h2><div id="reviewer-questions"></div></section></div><aside class="stack"><section class="panel"><h2>Independent rubric</h2><p>Choose a score and cite specific evidence for each criterion.</p><form id="score-form"><div id="score-rows"></div><button class="button button-primary" type="submit" id="score-submit">Submit scorecard →</button></form></section><div class="warning-callout"><strong>Reviewer note.</strong> Candidate prompt and error-catch logs are self-reported. Avoid inferring ability from prompt counts alone.</div></aside></div></div>`;
    set('#reviewer-title',c.name||'Candidate');set('#reviewer-badge',data.reviewerName||'Reviewer');set('#submitted-date',fmtDate(c.submittedAt));
    app.querySelector('#reviewer-task').append(assessmentDetails(a,'reviewer'));
    set('#candidate-response-text',c.response||'No response recorded.');
    const prompts=app.querySelector('#reviewer-prompts');
    if((c.promptLog||[]).length){const l=node('ol');for(const entry of c.promptLog){l.append(node('li','',text(entry.tool||'Tool')+': '+text(typeof entry==='string'?entry:entry.prompt||'')));}prompts.append(l);}else prompts.append(node('p','muted small','No prompts were reported.'));
    const issues=app.querySelector('#reviewer-issues');if((c.caughtIssues||[]).length)list(issues,c.caughtIssues);else issues.append(node('p','muted small','No issues were reported.'));
    const qs=app.querySelector('#reviewer-questions');list(qs,a.followUpQuestions,true);
    if(a.reviewerNotes)qs.append(panel('Reviewer guidance',node('p','',a.reviewerNotes)));
    if(a.plantedIssue)qs.append(panel('Planted issue / answer key',node('p','',a.plantedIssue)));
    const rows=app.querySelector('#score-rows');
    for(const criterion of a.rubric||[]){
      const row=node('div','score-row');row.dataset.criterionId=criterion.id;
      const label=node('div');label.append(node('h4','',criterion.name),node('p','',criterion.description));row.append(label);
      const select=node('select','score-select');select.required=true;select.setAttribute('aria-label',criterion.name+' score');const placeholder=node('option','','Score');placeholder.value='';select.append(placeholder);
      for(let n=1;n<=4;n++){const opt=node('option','',n+'/4');opt.value=n;select.append(opt);}row.append(select);
      const anchors=node('div','anchors');for(let n=1;n<=4;n++){const item=node('div','anchor');item.append(node('b','','Score '+n),node('span','',criterion.anchors?.[n]||''));anchors.append(item);}row.append(anchors);
      const evidenceWrap=node('div','field field-full'),evidence=node('textarea');evidence.required=true;evidence.maxLength=3000;evidence.placeholder='What in the response supports this score?';evidence.setAttribute('aria-label',criterion.name+' evidence');evidenceWrap.append(node('label','','Evidence'),evidence);row.append(evidenceWrap);rows.append(row);
      const previous=(existing?.scores||[]).find(x=>x.criterionId===criterion.id);if(previous){select.value=previous.score;evidence.value=previous.evidence;}
    }
    const form=app.querySelector('#score-form'),button=app.querySelector('#score-submit');
    if(!c.submittedAt){form.replaceChildren(node('div','warning-callout','The candidate has not submitted yet. Return after their response is final.'));}
    else if(existing){form.querySelectorAll('input,textarea,select').forEach(x=>x.disabled=true);button.remove();form.append(node('div','info-callout','Scorecard submitted '+fmtDate(existing.submittedAt)+'. It is final.'));}
    else form.addEventListener('submit',async(e)=>{e.preventDefault();const scores=Array.from(rows.querySelectorAll('.score-row')).map(row=>({criterionId:row.dataset.criterionId,score:Number(row.querySelector('select').value),evidence:row.querySelector('textarea').value.trim()}));if(scores.some(s=>!s.score||!s.evidence)){showToast('Score every criterion and include evidence.');return;}await busy(button,async()=>{await api({action:'score',token:currentToken,scores});await loadToken(currentToken);showToast('Scorecard submitted.');});});
  }
  async function loadToken(token) {
    clearInterval(timerId);clearInterval(saveInterval);clearTimeout(saveTimer);clearTimeout(finalizationTimer);if(visibilityHandler){document.removeEventListener('visibilitychange',visibilityHandler);window.removeEventListener('focus',visibilityHandler);window.removeEventListener('pageshow',visibilityHandler);visibilityHandler=null;}const sequence=++loadSequence;if(token!==currentToken){issuedLinks=[];}currentToken=token;app.innerHTML='<div class="loading-screen"><span class="spinner" aria-hidden="true"></span><p>Opening your workspace…</p></div>';
    try {const data=await view(token);if(sequence!==loadSequence||currentToken!==token)return;if(data.role==='manager')manager(data);else if(data.role==='candidate')candidate(data);else if(data.role==='reviewer')reviewer(data);else throw new Error('This link has an unknown role.');}
    catch(err){if(sequence!==loadSequence||currentToken!==token)return;app.innerHTML='<div class="error-screen"><span class="eyebrow">Link unavailable</span><h1>We couldn’t open this workspace.</h1><p id="error-message"></p><a class="button button-dark" href="/">Return home</a></div>';set('#error-message',err.message||'The link may have expired or been revoked.');}
    window.scrollTo({top:0,behavior:'instant'});
    const heading=app.querySelector('h1');if(heading){heading.tabIndex=-1;heading.focus({preventScroll:true});}
  }
  window.addEventListener('hashchange',()=>{const token=tokenFromHash();if(token){if(token!==currentToken)loadToken(token);}else if(currentToken){currentToken=null;issuedLinks=[];draft=undefined;landing();}});
  const token=tokenFromHash();if(token)loadToken(token);else landing();
})();
