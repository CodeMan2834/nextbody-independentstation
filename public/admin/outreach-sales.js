const workViews=['销售待办','待我方回复','已跟进等客户','会议与碰面','待安排跟进','待认领邮件'];
const waiting=r=>!r.blocked&&r.conversation==='待我方回复';
const needsPlan=r=>!r.blocked&&!['已关闭','已合作','暂缓'].includes(r.stage)&&(r.lastInbound||r.lastOutbound)&&(!r.owner||!r.action||!r.due);
const openMeeting=r=>['邀约中','已确认'].includes(r.meeting?.status)||((!r.meeting||r.meeting.status==='未安排')&&!!r.meetingHint&&!r.blocked);
function workFilter(v,r){
 switch(v){
 case '销售待办':return waiting(r)||pending(r)||openMeeting(r)||needsPlan(r);
 case '待我方回复':return waiting(r);
 case '已跟进等客户':return r.conversation==='已跟进 · 等客户';
 case '会议与碰面':return openMeeting(r)||(r.meeting?.status&&r.meeting.status!=='未安排');
 case '待安排跟进':return needsPlan(r);
 case '待认领邮件':return false;
 default:return null;
 }
}
function workRank(r){return waiting(r)?0:pending(r)?1:openMeeting(r)?2:3}
function recent(r){return [r.lastInbound,r.lastOutbound].filter(Boolean).sort().at(-1)||''}
function meetingText(m){
 if(!m||m.status==='未安排')return '';
 const date=m.when?new Intl.DateTimeFormat('zh-CN',{timeZone:m.zone,month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false}).format(new Date(m.when))+' '+m.zone:'时间待定';
 return [m.status,m.mode,date,m.place].filter(Boolean).join(' · ');
}
function mailboxReview(){
 const work=state.unmatched;
 const entries=work.map((m,i)=>'<details class="mailrow"><summary><span class="chip">'+esc(m.kind)+'</span> '+esc(m.subject)+'</summary><small>'+esc(dateText(m.at))+' · '+esc(m.peer)+'</small><p>'+esc(m.reason||'请核对发件人与企业')+'</p><pre>'+esc(m.excerpt)+'</pre><select class="field" aria-label="关联客户" id="match-'+i+'"><option value="">选择公司</option>'+state.items.map(x=>'<option value="'+esc(x.domain)+'" '+(x.domain===m.suggested?'selected':'')+'>'+esc(x.company)+'</option>').join('')+'</select> <button class="btn" data-match="'+i+'">确认关联</button></details>').join('');
 if(view==='待认领邮件')return entries||'<p>所有相关邮件均已归档。</p>';
 if(view!=='销售待办')return '';
 const system=state.systemMail||[];
 return (work.length?'<button class="review-link" data-view="待认领邮件">'+work.length+' 封邮件需要确认归属 →</button>':'')+
 (system.length?'<details class="system"><summary>系统邮件 · '+system.length+'</summary>'+system.map(m=>'<p><span class="chip">'+esc(m.kind)+'</span> '+esc(m.domain||'待核对')+' · '+esc(m.subject)+'<small>'+esc(dateText(m.at))+'</small></p>').join('')+'</details>':'');
}
function attachMeeting(form,r){
 const m=r.meeting||{status:'未安排',mode:'线上',zone:'Asia/Shanghai',place:'',outcome:'',when:''};
 const panel=document.createElement('details');panel.className='meeting-edit';panel.open=m.status!=='未安排'||!!r.meetingHint;
 panel.innerHTML='<summary>会议与碰面 · '+esc(m.status)+'</summary><div class="grid"><label>会议进度<select name="mStatus" class="field">'+state.meetingStates.map(option).join('')+'</select></label><label>方式<select name="mMode" class="field">'+['线上','现场'].map(option).join('')+'</select></label><label>会议时间（输入北京时间）<input type="datetime-local" class="field" name="mWhen"></label><label>客户所在时区<input class="field" name="mZone" list="zones" required><datalist id="zones">'+['Asia/Shanghai','Asia/Bangkok','Asia/Ho_Chi_Minh','Asia/Singapore','Asia/Dubai','Asia/Riyadh','Europe/Moscow','Europe/London','Europe/Lisbon','Europe/Rome','Europe/Berlin','America/New_York'].map(option).join('')+'</datalist></label><label class="wide">会议链接或见面地点<input class="field" name="mPlace" maxlength="350"></label><label class="wide">会谈结果<textarea class="field" name="mOutcome" maxlength="800"></textarea></label></div>';
 if(r.meetingHint){const hint=document.createElement('p');hint.className='mailnote';hint.textContent='邮件提及约谈 · '+r.meetingHint.excerpt;panel.querySelector('summary').after(hint)}
 form.querySelector('.savebar').before(panel);
 for(const [k,v] of Object.entries({mStatus:m.status,mMode:m.mode,mZone:m.zone,mPlace:m.place,mOutcome:m.outcome,mWhen:m.when?new Date(Date.parse(m.when)+8*3600000).toISOString().slice(0,16):''}))form.elements[k].value=v;
 const contact=document.createElement('label');contact.innerHTML='本次跟进方式<select class="field" name="contactMethod"><option value="">维护档案或内部交接</option>'+['电话','即时通讯','现场沟通'].map(option).join('')+'</select>';
 form.querySelector('.grid').append(contact);
}
function collectMeeting(data){
 const {mStatus:status,mMode:mode,mZone:zone,mPlace:place,mOutcome:outcome,mWhen,...rest}=data;
 try{new Intl.DateTimeFormat('en',{timeZone:zone})}catch{throw Error('请选择或输入有效的客户时区，例如 Asia/Dubai')}
 if(status==='已确认'&&!mWhen)throw Error('已确认的会议需要填写时间（北京时间）');
 if(status==='已完成'&&!outcome.trim())throw Error('请记录本次会谈结果');
 if(rest.contactMethod&&!rest.note.trim())throw Error('请在沟通摘要中记录本次联系结果');
 if(rest.due&&!rest.action.trim())throw Error('请为跟进日期填写下一步行动');
 return {...rest,meeting:{status,mode,zone,place,outcome,when:mWhen?new Date(mWhen+':00+08:00').toISOString():''}};
}
