// 用途：词库与规则管理界面。
import { uid, THEMES, compile, inspectRules, parseBatch, setReplacement, createTransfer, pasteTransfer, planPaste, validateSettings } from './engine.js';
import { groupState, syncGroups, categoryDependents, removeCategory, ACTIONS, KINDS, validateRule, ruleSummary, literalConflicts } from './model.js';
import { CONTEXT_RULES, CONTEXT_REVIEWS, CONTEXT_SAFETY,contextKeep,validateContextKeep } from './legacy.js';
import {FILTER_FIELDS,FILTER_EXAMPLES,BOUNDARIES,validateFilters,PROTECTION_FILTERS,filterEnabled} from './filters.js';
import {searchEntries} from './search.js';
import {TRIGGER_PRESETS,triggerPreset,triggerTitle,presetEntries,presetDraft,effectiveAction} from './presets.js';
import {WORD_ORDERS,orderedWordRules,wordPageSize,wordRulePage} from './words-view.js';
import {CONTEXT_GUIDES} from './context-guide.js';
import {createHitInspector} from './hit-inspector.js';

const node=(tag,attrs={},...children)=>{
    const e=document.createElement(tag);
    for(const [k,v]of Object.entries(attrs))if(k.startsWith('on'))e.addEventListener(k.slice(2),v);else if(k==='class')e.className=v;else if(k in e)e[k]=v;else e.setAttribute(k,v);
    e.append(...children.filter(c=>c!==null&&c!==undefined));return e;
};
const stamp=()=>new Date().toISOString().replace(/[:.]/g,'-');
export function download(name,data){
    const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json;charset=utf-8'}));
    const link=node('a',{href:url,download:name});document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);
}
export class Manager{
    constructor(app){
        this.app=app;this.tab='词库';this.view='';this.selected={};this.search='';this.selection=new Set();this.clipboard=null;this.selecting=false;this.page=0;this.draft=null;this.wordDrafts=new Map();this.protectionMode='terms';this.conditionMode='categories';this.conditionPreset='keywords';this.diagnosticMode='test';this.protectionFilter='';this.testOrigin=null;this.places=new Map();this.tabSearch=new Map();
        this.dialog=node('dialog',{id:'wr-manager',class:'wr-dialog','aria-label':'词汇快捷替换'});this.pane=node('div',{class:'wr-shell'});this.dialog.append(this.pane);document.body.append(this.dialog);
        this.dialog.addEventListener('click',e=>{this.pane.querySelectorAll('.wr-item-menu[open]').forEach(menu=>{if(!menu.contains(e.target))menu.open=false;});});
        this.dialog.addEventListener('keydown',e=>{if(e.key!=='Escape')return;const menu=this.pane.querySelector('.wr-item-menu[open]');if(menu){e.preventDefault();e.stopPropagation();menu.open=false;menu.querySelector('summary').focus();}});
        this.dialog.addEventListener('scroll',e=>{this.pane.querySelectorAll('.wr-item-menu[open]').forEach(menu=>{if(!menu.lastChild.contains(e.target))menu.open=false;});},true);
        this.dialog.addEventListener('cancel',e=>{e.preventDefault();const menu=this.pane.querySelector('.wr-item-menu[open]');if(menu)menu.open=false;else this.closeDialog();});
    }
    get s(){return this.app.settings;}
    get scrollPort(){return this.body??this.dialog;}
    safe(fn){return async(...args)=>{try{await fn(...args);}catch(e){this.notice(e.message,true);this.app.report(e);}};}
    btn(text,fn,attrs={}){return node('button',{type:'button',class:'wr-button menu_button',onclick:this.safe(fn),...attrs},text);}
    menu(label,...actions){
        const menu=node('details',{class:'wr-item-menu'},node('summary',{'aria-label':label,title:label},label==='管理'?'管理':node('span',{class:'wr-more-dots','aria-hidden':'true'},node('i'),node('i'),node('i'))),node('div',{class:'wr-menu-items'},...actions));
        const place=()=>{if(!menu.open)return;
            this.pane.querySelectorAll('.wr-item-menu[open]').forEach(other=>{if(other!==menu)other.open=false;});
            const rect=menu.firstChild.getBoundingClientRect(),bounds=this.dialog.getBoundingClientRect(),panel=menu.lastChild;
            const height=panel.getBoundingClientRect().height,width=panel.getBoundingClientRect().width;
            const left=Math.max(bounds.left+8,Math.min(rect.right-width,bounds.right-width-8));
            const below=rect.bottom+4,above=rect.top-height-4;
            panel.style.left=left+'px';panel.style.top=Math.max(bounds.top+8,Math.min(below+height>bounds.bottom-8?above:below,bounds.bottom-height-8))+'px';
        };
        menu.firstChild.addEventListener('click',e=>{e.preventDefault();menu.open=!menu.open;if(menu.open)place();});
        menu.addEventListener('toggle',place);return menu;
    }
    field(value,label,fn,attrs={}){return node('input',{type:'text',class:'text_pole',value,placeholder:label,'aria-label':label,oninput:this.safe(e=>fn?.(e.target.value)),...attrs});}
    area(value,label,fn,rows=5){return node('textarea',{class:'text_pole',value,rows,placeholder:label,'aria-label':label,oninput:this.safe(e=>fn?.(e.target.value))});}
    check(label,value,fn){const selecting=label==='选择';return node('label',{class:selecting?'wr-check wr-selection-check':'wr-check'},node('input',{type:'checkbox',checked:value,...(selecting?{'aria-label':'选择条目'}:{}),onchange:this.safe(e=>fn(e.target.checked))}),selecting?null:label);}
    switchControl(label,value,change,{compact=false,state=false}={}){
        const input=node('input',{type:'checkbox',role:'switch',checked:value,'aria-label':label}),
            text=node('span',{class:'wr-switch-label'},label),track=node('span',{class:'wr-switch-track','aria-hidden':'true'}),status=node('small',{class:'wr-switch-state'}),
            control=node('label',{class:`wr-switch ${compact?'wr-switch-compact':''}`},text,input,track,state?status:null);
        const draw=(enabled,mixed=false)=>{input.checked=enabled;input.indeterminate=false;control.dataset.state=mixed?'mixed':enabled?'on':'off';if(label==='本类')text.textContent=mixed?'部分':'本类';status.textContent=mixed?'部分启用':enabled?'已开启':'已关闭';control.title=mixed?'部分启用；打开开关以全部启用':label+'：'+(enabled?'已开启':'已关闭');};
        input.addEventListener('change',this.safe(()=>{change(input.checked);draw(input.checked);}));
        control.setState=draw;draw(value);return control;
    }
    ruleCheck(label,value,change){return this.switchControl(label,value,change,{compact:label==='启用'});}
    stateToggle(label,value,change){return this.switchControl(label,value,change,{state:true});}

    protectionControls(r,onChange=()=>{this.save('保护状态已更新');this.refreshContextGuides();}){
        const context=r.kind==='context';
        if(context){
            if(!CONTEXT_SAFETY[r.template])return node('small',{},'手动保护词生效；可在补充条件中设置保留词。');
            return node('section',{class:'wr-protection-controls','aria-label':'本条规则的保护开关',title:'关闭后不再判断本规则的正常用法；手动保护词仍生效。'},this.stateToggle('正常用法保护',r.safeContext!==false,value=>{r.safeContext=value;onChange();}));
        }
        const respect=r.respectProtection!==false;
        const seg=node('div',{class:'wr-priority-seg',role:'group','aria-label':'冲突优先级'},
            this.btn('保护词优先',()=>{if(r.respectProtection!==false)return;r.respectProtection=true;onChange();},{'aria-pressed':String(respect),class:`wr-button menu_button ${respect?'wr-active':''}`}),
            this.btn('强制清理优先',()=>{if(r.respectProtection===false)return;r.respectProtection=false;onChange();},{'aria-pressed':String(!respect),class:`wr-button menu_button ${!respect?'wr-active':''}`}));
        return node('section',{class:'wr-protection-controls wr-priority-row','aria-label':'本条规则的冲突优先级',title:respect?'遇到保护词、书名或代码块时自动保留（默认）':'无视保护词与范围保护，强制执行本条清理'},node('span',{class:'wr-priority-label'},'优先级'),seg);
    }
    select(value,label,options,fn){return node('select',{class:'text_pole','aria-label':label,onchange:this.safe(e=>fn(e.target.value))},...Object.entries(options).map(([v,t])=>node('option',{value:v,selected:value===v},t)));}
    label(title,control,help=''){return node('label',{class:'wr-field'},node('span',{},title),control,help?node('small',{},help):null);}
    row(...children){return node('div',{class:'wr-row'},...children);}
    notice(text,error=false){if(this.status){this.status.textContent=error?text:'';this.status.hidden=!error;}}
    flash(text='已保存'){
        this.lastFlash={text,at:Date.now()};if(!this.toast)return;
        this.toast.textContent=text;this.toast.hidden=false;
        clearTimeout(this.flashTimer);this.flashTimer=setTimeout(()=>{if(this.toast)this.toast.hidden=true;},1800);
    }
    trackEdit(element){
        const values=()=>JSON.stringify([...element.querySelectorAll('input:not([type=checkbox]),textarea,select')].map(e=>e.value));
        const initial=values();element.pendingChanges=()=>values()!==initial;return element;
    }
    confirmLeave(){
        const dirty=this.draft||[...this.pane.querySelectorAll('*')].some(e=>e.pendingChanges?.());
        if(!dirty)return true;
        if(!window.confirm('放弃尚未保存的编辑？'))return false;
        this.wordDrafts.clear();return true;
    }
    placeKey(){return [this.tab,this.view,this.protectionMode,this.conditionMode,this.conditionPreset,this.diagnosticMode,this.selected[this.tab]??'',this.search].join('|');}
    rememberPlace(){this.places.set(this.placeKey(),{page:this.page,scroll:this.scrollPort.scrollTop});}
    navigate(change){
        if(!this.confirmLeave())return;
        this.rememberPlace();this.draft=null;this.selection.clear();this.selecting=false;change();
        const place=this.places.get(this.placeKey());this.page=place?.page??0;this.render();this.scrollPort.scrollTop=place?.scroll??0;
    }
    closeDialog(){
        if(!this.confirmLeave())return;
        this.rememberPlace();this.draft=null;this.dialog.close();
    }
    save(text='已保存'){
        syncGroups(this.s);this.app.save();this.notice('');this.flash(text);this.updateStates?.();this.updateTest?.();this.updateSummary?.();
    }
    open(prefill=''){
        if(this.dialog.open&&!this.confirmLeave())return;
        this.tab='词库';this.view='';this.selecting=false;this.selection.clear();this.draft=null;this.search='';this.lastFlash=null;
        this.render();if(!this.dialog.open)this.dialog.showModal();this.scrollPort.scrollTop=0;
        if(prefill){const g=this.current();if(g)this.editWord(g,null,prefill);}
    }
    themePicker(){
        const colors=Object.keys(THEMES),theme=this.btn('☼',()=>{
            const next=colors[(colors.indexOf(this.s.theme)+1)%colors.length];
            this.s.theme=next;this.dialog.dataset.theme=next;this.app.save();describe();
        },{class:'wr-button menu_button wr-theme-picker'});
        const describe=()=>{const title=`配色：${THEMES[this.s.theme]} · 点击切换`;theme.title=title;theme.setAttribute('aria-label',title);};
        describe();theme.append(node('span',{class:'wr-theme-swatch','aria-hidden':'true'}));
        return theme;
    }
    render(){
        this.updateStates=null;this.updateTest=null;this.updateSummary=null;this.dialog.dataset.theme=this.s.theme;this.pane.replaceChildren();
        const chrome=node('div',{class:'wr-chrome'});this.pane.append(chrome);
        const master=this.switchControl('总开关',this.s.enabled,v=>{this.s.enabled=v;this.save(v?'处理已启用':'处理已暂停');if(this.search.trim())this.renderSearch();});
        master.classList.add('wr-master-switch');master.querySelector('input').setAttribute('aria-label','启用处理');
        chrome.append(node('header',{class:'wr-top'},node('div',{class:'wr-title'},node('strong',{},'词汇快捷替换')),
            node('div',{class:'wr-top-actions'},master,this.themePicker(),this.btn('×',()=>this.closeDialog(),{class:'wr-button menu_button wr-close','aria-label':'关闭管理窗口',title:'关闭'}))));
        const conflicts=this.conflictCount();
        chrome.append(node('nav',{class:'wr-tabs','aria-label':'管理页面'},...['词库','条件规则','保护词','测试','设置'].map(name=>{
            const tabBtn=this.btn(name,()=>{
                this.navigate(()=>{this.tabSearch.set(this.tab,this.search);if(name==='测试')this.captureTestOrigin();this.tab=name;if(name==='条件规则'&&this.conditionPreset==='context')this.conditionPreset='keywords';this.view='';this.search=name==='测试'?'':this.tabSearch.get(name)??'';});
            },{'aria-current':this.tab===name?'page':'false',class:`menu_button wr-button ${this.tab===name?'wr-active':''}`});
            if(name==='测试'&&conflicts>0)tabBtn.append(node('span',{class:'wr-tab-badge',title:`发现 ${conflicts} 项冲突`},String(conflicts)));
            return tabBtn;
        })));
        this.renderSearchBar(chrome);
        this.status=node('div',{class:'wr-status wr-error',role:'alert','aria-live':'assertive',hidden:true});
        this.body=node('main',{class:'wr-body'});this.pane.append(this.body,this.status);
        this.toast=node('div',{class:'wr-toast',role:'status','aria-live':'polite',hidden:true});this.pane.append(this.toast);
        if(this.lastFlash&&Date.now()-this.lastFlash.at<1800){
            this.toast.textContent=this.lastFlash.text;this.toast.hidden=false;
            clearTimeout(this.flashTimer);this.flashTimer=setTimeout(()=>{if(this.toast)this.toast.hidden=true;},1800);
        }
        if(this.search.trim()){this.renderSearch();return;}
        if(this.view){this.body.append(node('header',{class:'wr-page-head'},this.btn('← 返回'+this.tab,()=>this.navigate(()=>{this.view='';this.search=this.returnSearch??'';}),{class:'wr-button menu_button'})));if(this.view==='测试效果')this.renderTest(this.body);if(this.view==='导入与导出')this.renderBackup(this.body);return;}
        if(this.tab==='测试'){this.renderDiagnostics(conflicts);return;}
        if(this.tab==='设置'){this.renderSettings();return;}
        this.categoryLayout();
    }
    conflictCount(){
        let total=literalConflicts(this.s).length;
        const byCondition=new Map();
        for(const g of this.s.ruleGroups.filter(g=>g.enabled))for(const r of g.rules.filter(r=>r.enabled)){
            const key=JSON.stringify([r.kind,r.kind==='keywords'?[...r.keywords].sort():[r.template,r.prefix,r.suffix,r.min,r.max,r.start,r.end,r.keyword,r.startChars,r.endChars],r.matchMode,r.respectProtection,r.filters??null,r.safeContext]);
            const rows=byCondition.get(key)??[];rows.push({action:r.inheritAction?g.defaultAction:r.action,to:r.to??''});byCondition.set(key,rows);
        }
        for(const rows of byCondition.values())if(new Set(rows.map(x=>JSON.stringify([x.action,x.to]))).size>1)total++;
        return total;
    }
    renderDiagnostics(conflicts=this.conflictCount()){
        const tabs=node('nav',{class:'wr-subtabs','aria-label':'测试与诊断视图'});
        const testBtn=this.btn('效果测试',()=>this.navigate(()=>{this.diagnosticMode='test';}),{'aria-pressed':String(this.diagnosticMode==='test'),class:`wr-button menu_button ${this.diagnosticMode==='test'?'wr-active':''}`});
        const conflictBtn=this.btn('冲突检查',()=>this.navigate(()=>{this.diagnosticMode='conflicts';}),{'aria-pressed':String(this.diagnosticMode==='conflicts'),class:`wr-button menu_button ${this.diagnosticMode==='conflicts'?'wr-active':''}`});
        if(conflicts>0)conflictBtn.append(node('span',{class:'wr-tab-badge'},String(conflicts)));
        tabs.append(testBtn,conflictBtn);
        this.body.append(tabs);
        if(this.diagnosticMode==='conflicts')this.renderAudit(this.body);
        else this.renderTest(this.body);
    }
    renderProtectionTabs(){
        const tabs=node('nav',{class:'wr-protection-tabs','aria-label':'保护内容类型'});
        for(const [mode,title]of [['terms','手动保护词'],['rules','内置保护规则']])tabs.append(this.btn(title,()=>this.navigate(()=>{this.protectionMode=mode;this.view='';this.search='';}),
            {'aria-pressed':String(this.protectionMode===mode),class:`wr-button menu_button ${this.protectionMode===mode?'wr-active':''}`}));
        this.body.append(tabs);
    }

    captureTestOrigin(){
        if(this.tab==='测试')return;
        this.testOrigin={tab:this.tab,presetView:(this.tab==='条件规则'&&this.conditionMode==='presets')||(this.tab==='保护词'&&this.protectionMode==='rules'),preset:this.conditionPreset,groupId:['词库','条件规则','保护词'].includes(this.tab)?this.current()?.id:null};
    }
    showView(view){if(view==='测试效果'||view==='测试'){this.navigate(()=>{this.captureTestOrigin();this.tab='测试';this.diagnosticMode='test';this.view='';this.search='';});return;}if(this.view===view)return;this.navigate(()=>{this.returnSearch=this.search;this.view=view;this.search='';});}
    renderSearchBar(chrome){
        if(!['词库','条件规则','保护词'].includes(this.tab)||this.view)return;
        const input=this.field(this.search,'全局搜索：原词、替换词、规则、保护词',value=>{
            if(!this.confirmLeave()){input.value=this.search;return;}this.draft=null;this.rememberPlace();this.search=value;this.page=0;this.selection.clear();this.selecting=false;
            clear.hidden=!value;
            if(value.trim()){this.updateStates=null;this.updateTest=null;this.renderSearch();}
            else this.clearSearch();
        },{type:'search','aria-controls':'wr-global-results',autocomplete:'off',placeholder:'搜索词条、规则或保护词…'});
        const icon=document.createElementNS('http://www.w3.org/2000/svg','svg');
        icon.setAttribute('viewBox','0 0 24 24');icon.setAttribute('fill','none');icon.setAttribute('stroke','currentColor');icon.setAttribute('stroke-width','2');icon.setAttribute('aria-hidden','true');icon.setAttribute('class','wr-search-icon');
        const c=document.createElementNS('http://www.w3.org/2000/svg','circle');c.setAttribute('cx','11');c.setAttribute('cy','11');c.setAttribute('r','7');
        const l=document.createElementNS('http://www.w3.org/2000/svg','path');l.setAttribute('d','m20 20-3.5-3.5');l.setAttribute('stroke-linecap','round');
        icon.append(c,l);
        const clear=this.btn('清空',()=>this.clearSearch(),{hidden:!this.search,'aria-label':'清空全局搜索',class:'wr-button menu_button wr-ghost'});
        chrome.append(node('section',{class:'wr-global-search','aria-label':'全局搜索'},node('div',{class:'wr-search-box'},icon,input),clear));
    }
    clearSearch(){
        this.search='';this.page=0;this.render();this.pane.querySelector('.wr-global-search input')?.focus();
    }
    locateResult({type,group,item}){
        if(!this.confirmLeave())return;
        this.tab=type;this.view='';this.search='';this.page=0;this.selected[type]=group.id;this.draft=null;this.selection.clear();this.selecting=false;
        if(item.kind){this.tab='条件规则';this.selected['条件规则']=item.kind==='context'?'__builtin__':group.id;this.startRule(group,item.kind,item);return;}
        if(type==='词库'){this.page=wordRulePage(group,item,this.s);this.render();this.editWord(group,item);return;}
        this.render();
        this.inlinePrompt('编辑保护词','保护词',item.text,value=>{item.text=value;this.save();this.render();},2000);
        this.scrollPort.scrollTop=0;
    }
    renderSearch(){
        const rows=searchEntries(this.s,this.search),max=Math.max(0,Math.ceil(rows.length/60)-1);this.page=Math.min(this.page,max);
        this.body.replaceChildren(node('div',{class:'wr-section-head'},node('div',{},node('h3',{},'全局搜索'),node('small',{},`${rows.length} 条匹配 · 覆盖词库、条件规则和保护词`)),this.btn('返回'+this.tab,()=>this.clearSearch())));
        const list=node('div',{id:'wr-global-results',class:'wr-search-results','aria-label':'全局搜索结果'});
        for(const row of rows.slice(this.page*60,this.page*60+60)){
            const {key,type,group,item,enabled}=row;
            const title=key==='groups'?item.from:key==='protectionGroups'?item.text:triggerTitle(item);
            const card=node('article',{class:`wr-search-card ${enabled?'':'wr-rule-off'}`,'data-rule-id':item.id,'data-group-id':group.id},node('small',{class:'wr-search-source'},`${type} / ${group.name}`));
            const copy=node('div',{class:'wr-search-copy'},node('b',{},title));
            if(type==='词库')copy.append(node('span',{'aria-hidden':'true'},'→'),node('span',{class:'wr-search-replacement'},item.to===''?'〔删除〕':item.to));
            const toggle=this.switchControl('启用',enabled,value=>{item.enabled=value;this.save();this.renderSearch();},{compact:true});
            toggle.querySelector('input').setAttribute('aria-label','启用');if(enabled&&!this.s.enabled)toggle.title='总开关已暂停';
            card.append(node('div',{class:'wr-search-line'},copy,node('div',{class:'wr-search-actions'},toggle,this.btn('编辑',()=>this.locateResult(row),{'aria-label':'定位编辑',title:'定位编辑'}))));
            if(key==='ruleGroups')card.append(node('small',{},ruleSummary(item,group)),node('details',{class:'wr-search-details'},node('summary',{},'触发详情'),this.ruleContent(item,group)));
            if(key==='protectionGroups')card.append(node('small',{},'保护范围：'+group.targets.map(id=>id==='all'?'全部内容':id==='context'?'语境规则':[...this.s.groups,...this.s.ruleGroups].find(g=>g.id===id)?.name??'分类').join('、')));
            list.append(card);
        }
        if(!rows.length)list.append(node('div',{class:'wr-empty'},'全部分类中没有匹配项。'));
        this.body.append(list,this.row(this.btn('上一页',()=>{this.page--;this.renderSearch();this.scrollPort.scrollTop=0;},{hidden:max===0,disabled:this.page===0}),node('small',{},rows.length?`${this.page+1}/${max+1} 页`:''),this.btn('下一页',()=>{this.page++;this.renderSearch();this.scrollPort.scrollTop=0;},{hidden:max===0,disabled:this.page===max})));
    }
    key(){return this.tab==='条件规则'?'ruleGroups':this.tab==='保护词'?'protectionGroups':'groups';}
    visibleGroups(){return this.s[this.key()].filter(g=>this.tab!=='条件规则'||!g.rules.length||g.rules.some(r=>r.kind!=='context'));}
    items(g){return this.key()==='protectionGroups'?g.terms:this.tab==='条件规则'?g.rules.filter(r=>r.kind!=='context'):g.rules;}
    categoryState(g){return groupState({rules:this.items(g)});}
    current(){const groups=this.visibleGroups();return groups.find(g=>g.id===this.selected[this.tab])??groups[0];}
    choosePreset(id){this.navigate(()=>{if(id==='context'){this.tab='保护词';this.protectionMode='rules';}this.conditionMode='presets';this.conditionPreset=id;});}
    presetCheck(id,compact=false){
        const entries=presetEntries(this.s,id),state=groupState({rules:entries.map(e=>e.rule)});
        const label=id==='context'?'启用全部内置规则':`启用全部「${TRIGGER_PRESETS[id].title}」规则`;
        const control=this.switchControl(id==='context'?'全部内置规则':compact?'本类':label,state.checked,value=>{for(const {rule}of entries)rule.enabled=value;this.save();this.render();},{compact:false});
        control.setState(state.checked,state.mixed);const input=control.querySelector('input');input.setAttribute('aria-label',label);input.disabled=!entries.length;return control;
    }

    addPreset(id,group=null){
        const p=TRIGGER_PRESETS[id];if(!p.kind)throw new Error('请从左侧选择触发模板。');
        const g=group??this.s.ruleGroups.find(g=>g.name===p.title&&g.rules.every(r=>triggerPreset(r,g)===id))??{id:uid(),name:p.title,enabled:false,defaultAction:['clause','sentence'].includes(p.action)?p.action:'word',concealed:false,rules:[]};
        this.startRule(g,p.kind,null,id);
    }
    renderTriggerPresets(){
        const protecting=this.tab==='保护词',id=protecting?'context':this.conditionPreset;this.conditionPreset=id;
        const p=TRIGGER_PRESETS[id]??TRIGGER_PRESETS.keywords,entries=presetEntries(this.s,id);
        const max=Math.max(0,Math.ceil(entries.length/60)-1);this.page=Math.min(max,this.page);
        const content=node('section',{class:'wr-content wr-trigger-content'});this.body.append(content);
        const management=this.menu('管理',
            this.btn('按分类整理规则',()=>this.navigate(()=>{this.conditionMode='categories';})),
            this.btn('新建规则分类',()=>{this.navigate(()=>{this.conditionMode='categories';});this.newGroup();}));
        management.classList.add('wr-rule-management');
        const selector=this.select(id,'选择规则类型',Object.fromEntries(Object.entries(TRIGGER_PRESETS).filter(([key])=>key!=='context').map(([key,value])=>[key,value.title])),value=>this.choosePreset(value));
        const add=p.kind&&!protecting?this.btn('新增规则',()=>this.addPreset(id),{class:'wr-button menu_button wr-primary wr-add-trigger'}):null;
        const contextMenu=protecting?this.menu('管理',this.btn('添加内置规则',()=>this.addPreset('context'))):null;
        const toolbar=node('div',{class:'wr-rule-toolbar'},...(protecting?[]:[selector]),this.presetCheck(id,true),...(add?[add]:[]),protecting?contextMenu:management);
        content.append(node('section',{class:'wr-function-group wr-rule-controls','aria-label':'规则类型操作'},toolbar));
        const list=node('div',{class:'wr-template-list wr-function-group','aria-label':'规则列表'});content.append(list);
        for(const {group,rule:r}of entries.slice(this.page*60,this.page*60+60)){
            const title=triggerTitle(r),menu=this.menu(`更多操作 ${title}`,
                this.btn('复制到分类',()=>this.transferItem(group,r,false)),this.btn('移动到分类',()=>this.transferItem(group,r,true)),this.btn('删除规则',()=>{group.rules=group.rules.filter(rule=>rule!==r);this.save();this.render();}),node('small',{},'所属分类：'+group.name));
            const card=node('article',{class:`wr-template-rule ${r.enabled?'':'wr-rule-off'}`,'data-rule-id':r.id},
                this.row(this.ruleCheck(title,r.enabled,value=>{r.enabled=value;this.save();this.render();}),this.btn('编辑',()=>this.startRule(group,r.kind,r),{'aria-label':'编辑规则'}),menu),this.ruleContent(r,group));
            list.append(card);
        }
        if(!entries.length)list.append(node('div',{class:'wr-empty'},'还没有规则，在上方新增。'));
        if(max)content.append(this.row(this.btn('上一页',()=>{this.page--;this.render();this.scrollPort.scrollTop=0;},{disabled:this.page===0}),node('small',{},`${this.page+1}/${max+1} 页`),this.btn('下一页',()=>{this.page++;this.render();this.scrollPort.scrollTop=0;},{disabled:this.page===max})));
        if(this.draft){const g=this.draft.group??this.s.ruleGroups.find(g=>g.id===this.draft.groupId);if(g)this.renderRuleEditor(content,g);}
    }

    choose(id){this.navigate(()=>{this.selected[this.tab]=id;this.search='';this.protectionFilter='';});}
    newGroup(directName=null){
        if(this.s[this.key()].length>=200)throw new Error('分类数量已达到 200 个。');
        const create=value=>{
            const name=value.trim();if(!name||name.length>100)throw new Error('请填写 1～100 字的分类名称。');
            const g={id:uid(),name,enabled:false,...(this.tab==='保护词'?{targets:['all'],terms:[]}:{rules:[]}),...(this.tab==='条件规则'?{defaultAction:'clause',concealed:false}:{})};
            this.s[this.key()].push(g);this.save();this.choose(g.id);
        };
        if(directName!==null)create(directName);else this.inlinePrompt('新建分类','分类名称','',create);
    }
    inlinePrompt(title,label,value,apply,limit=100){
        const input=this.field(value,label,null,{maxLength:limit}),box=node('section',{class:'wr-rule-editor'},node('h4',{},title));
        box.append(node('div',{class:'wr-input-actions'},input,this.btn('保存',()=>{
            const v=input.value.trim();if(!v)throw new Error('请填写'+label+'。');const pending=box.pendingChanges;delete box.pendingChanges;
            try{apply(v);box.remove();}catch(e){box.pendingChanges=pending;throw e;}
        },{class:'wr-button menu_button wr-primary'}),this.btn('取消',()=>box.remove())));
        this.trackEdit(box);this.body.prepend(box);input.focus();
    }
    categoryCheck(g,label,compact=false){
        const state=this.categoryState(g),control=this.switchControl(compact?'': '本类',state.checked,v=>{this.items(g).forEach(r=>r.enabled=v);this.save();this.render();},{compact});
        control.setState(state.checked,state.mixed);const input=control.querySelector('input');input.setAttribute('aria-label',label);input.dataset.categoryId=g.id;return control;
    }

    protectionScopeLabel(g){
        if(!g?.targets?.length||g.targets.includes('all'))return '全局生效';
        const names=g.targets.map(id=>id==='context'?'内置清理':[...this.s.groups,...this.s.ruleGroups].find(x=>x.id===id)?.name).filter(Boolean);
        if(!names.length)return '全局生效';
        return names.length===1?`作用：${names[0]}`:`作用：${names[0]} 等 ${names.length} 组`;
    }
    categoryLayout(){
        const groups=this.visibleGroups();
        const isBuiltin=this.tab==='条件规则'&&this.selected['条件规则']==='__builtin__';
        const g=isBuiltin?null:this.current();
        if(!isBuiltin&&g)this.selected[this.tab]=g.id;
        const headTitle=this.tab==='条件规则'?'我的规则':this.tab==='保护词'?'保护分组':'分类';
        const sidebar=node('aside',{class:'wr-sidebar','aria-label':headTitle},node('div',{class:'wr-sidebar-head'},node('b',{},headTitle),this.btn('＋',()=>this.newGroup(),{'aria-label':'新建分类'}))),categoryList=node('div',{class:'wr-category-list'});
        const content=node('section',{class:'wr-content'});sidebar.append(categoryList);
        const editCategory=item=>{const before=this.body;this.choose(item.id);if(this.body!==before)this.categorySettings(item,this.body.querySelector('.wr-content'));};
        for(const item of groups){const state=this.categoryState(item),index=this.s[this.key()].indexOf(item);
            const btn=this.btn('',()=>this.choose(item.id),{'aria-current':item===g?'true':'false',class:'wr-button menu_button wr-category-name'});
            btn.append(node('span',{},item.name),node('small',{'data-state-for':item.id},`${state.active}/${state.total}`));
            const actions=this.menu(`分类操作 ${item.name}`,this.btn('编辑分类',()=>editCategory(item)),
                this.btn('上移',()=>{if(this.confirmLeave())this.moveGroup(item,-1);},{disabled:index===0}),this.btn('下移',()=>{if(this.confirmLeave())this.moveGroup(item,1);},{disabled:index===this.s[this.key()].length-1}),
                this.btn('导出分类',()=>this.exportCategory(item)),this.btn('删除分类',()=>{if(this.confirmLeave())this.deleteCategory(item);},{class:'wr-button menu_button wr-danger'}));
            categoryList.append(node('div',{class:`wr-group ${item===g?'wr-selected':''}`},this.categoryCheck(item,`切换分类启停 ${item.name}`,true),btn,actions));
        }
        const builtinEntries=this.tab==='条件规则'?presetEntries(this.s,'context'):[];
        if(this.tab==='条件规则'){
            const bState=groupState({rules:builtinEntries.map(e=>e.rule)});
            const bSwitch=this.switchControl('',bState.checked,v=>{for(const {rule}of builtinEntries)rule.enabled=v;this.save();this.render();},{compact:true});
            bSwitch.setState(bState.checked,bState.mixed);bSwitch.querySelector('input').setAttribute('aria-label','切换全部内置智能清理');
            const bBtn=this.btn('',()=>this.choose('__builtin__'),{'aria-current':isBuiltin?'true':'false',class:'wr-button menu_button wr-category-name'});
            bBtn.append(node('span',{},'内置智能清理'),node('small',{},`${bState.active}/${bState.total}`));
            categoryList.append(node('div',{class:`wr-group ${isBuiltin?'wr-selected':''}`},bSwitch,bBtn,this.menu('内置清理操作',this.btn('添加内置规则',()=>this.addPreset('context')))));
        }
        this.body.append(node('div',{class:'wr-layout'},sidebar,content));
        requestAnimationFrame(()=>{if(!categoryList.isConnected||categoryList.scrollWidth<=categoryList.clientWidth)return;const selected=categoryList.querySelector('.wr-selected');if(selected){const rect=selected.getBoundingClientRect(),bounds=categoryList.getBoundingClientRect();if(rect.left<bounds.left||rect.right>bounds.right)categoryList.scrollLeft+=rect.left-bounds.left;}});
        if(isBuiltin){
            this.renderBuiltinRules(content,builtinEntries);
            return;
        }
        if(!g){const input=this.field('','新分类名称',null);content.append(node('form',{class:'wr-empty',onsubmit:this.safe(e=>{e.preventDefault();this.newGroup(input.value);})},node('p',{},'还没有分类。'),node('div',{class:'wr-input-actions'},input,this.btn('新建分类',()=>{},{type:'submit'}))));return;}
        this.updateStates=()=>{
            for(const category of groups){const state=this.categoryState(category);
                this.pane.querySelectorAll('[data-state-for]').forEach(e=>{if(e.dataset.stateFor===category.id)e.textContent=`${state.active}/${state.total}`;});
                this.pane.querySelectorAll('input[data-category-id]').forEach(e=>{if(e.dataset.categoryId===category.id)e.closest('.wr-switch')?.setState(state.checked,state.mixed);});
            }
        };
        if(this.tab==='词库')this.renderWords(content,g);
        if(this.tab==='条件规则')this.renderRules(content,g);
        if(this.tab==='保护词')this.renderProtection(content,g);
        if(this.draft&&this.draft.groupId===g.id)this.renderRuleEditor(content,g);
    }
    renderBuiltinRules(content,entries){
        if(this.draft){const g=this.draft.group??this.s.ruleGroups.find(x=>x.id===this.draft.groupId);if(g)this.renderRuleEditor(content,g);}
        const list=node('div',{class:'wr-template-list wr-function-group','aria-label':'内置智能清理规则列表'});content.append(list);
        for(const {group,rule:r}of entries){
            const title=triggerTitle(r),menu=this.menu(`更多操作 ${title}`,
                this.btn('删除规则',()=>{group.rules=group.rules.filter(rule=>rule!==r);this.save();this.render();},{class:'wr-button menu_button wr-danger'}));
            const card=node('article',{class:`wr-template-rule ${r.enabled?'':'wr-rule-off'}`,'data-rule-id':r.id},
                this.row(this.ruleCheck(title,r.enabled,value=>{r.enabled=value;this.save();this.render();}),this.btn('编辑',()=>this.startRule(group,r.kind,r),{'aria-label':'编辑规则'}),menu),this.ruleContent(r,group));
            list.append(card);
        }
        if(!entries.length)list.append(node('div',{class:'wr-empty'},'暂无内置清理规则，可从分类旁的操作菜单添加。'));
    }
    categorySettings(g,content){
        const existing=content.querySelector('.wr-category-config');if(existing){existing.remove();return;}
        const groups=this.s[this.key()],index=groups.indexOf(g),panel=node('section',{class:'wr-category-config wr-import-card'},node('h4',{},'分类设置'));
        const name=this.field(g.name,'分类名称',null,{maxLength:100});
        panel.append(node('div',{class:'wr-input-actions'},this.label('名称',name),this.btn('保存名称',()=>{if(!name.value.trim())throw new Error('请填写分类名称。');g.name=name.value.trim();this.save();this.render();})),node('div',{class:'wr-maintenance-actions'},
            this.btn('↑ 上移',()=>this.moveGroup(g,-1),{disabled:index===0,'aria-label':'上移当前分类'}),this.btn('↓ 下移',()=>this.moveGroup(g,1),{disabled:index===groups.length-1,'aria-label':'下移当前分类'}),
            this.btn('导出此分类',()=>this.exportCategory(g)),
            this.btn('删除分类',()=>this.deleteCategory(g),{class:'wr-button menu_button wr-danger'})));
        if(this.tab==='条件规则'&&g.rules.some(r=>r.inheritAction))panel.append(this.label('分类默认删除范围',this.select(g.defaultAction,'分类默认删除范围',{word:ACTIONS.word,clause:ACTIONS.clause,sentence:ACTIONS.sentence},v=>{g.defaultAction=v;this.save();this.render();}),`${g.rules.filter(r=>r.inheritAction).length} 条规则沿用此设置`));
        this.trackEdit(panel);panel.append(node('div',{class:'wr-form-actions'},this.btn('收起设置',()=>panel.remove())));content.prepend(panel);panel.scrollIntoView({block:'nearest'});
    }
    exportCategory(g){const s=structuredClone(this.s);s.groups=this.key()==='groups'?[structuredClone(g)]:[];s.ruleGroups=this.key()==='ruleGroups'?[structuredClone(g)]:[];s.protectionGroups=this.key()==='protectionGroups'?[structuredClone(g)]:[];
                // Include selected protection targets so the backup remains self-contained.
                if(this.key()==='protectionGroups'&&!g.targets.includes('all')){s.groups=this.s.groups.filter(x=>g.targets.includes(x.id));s.ruleGroups=this.s.ruleGroups.filter(x=>g.targets.includes(x.id));}
                s.exceptions=[];s.sentenceRules=[];s.contextual=false;download(`${g.name}.json`,s);}
    deleteCategory(g){
                const key=this.key(),dependents=categoryDependents(this.s,key,g.id),names=dependents.map(p=>`「${p.name}」`).join('、');
                const message=`删除「${g.name}」及其中 ${this.items(g).length} 条内容？`+(dependents.length?`\n\n保护词分类 ${names} 将失去唯一关联，删除后改为全局生效，保留其中的保护词。`:'');
                if(!confirm(message))return;
                removeCategory(this.s,key,g.id);this.selected[this.tab]=undefined;this.save(dependents.length?'分类已删除，关联保护词已改为全局':'分类已删除');this.render();
    }
    moveGroup(g,direction){const groups=this.s[this.key()],i=groups.indexOf(g),j=i+direction;if(j<0||j>=groups.length)return;[groups[i],groups[j]]=[groups[j],groups[i]];this.save();this.render();}
    editWord(g,r=null,prefill=''){
        if(!this.confirmLeave())return;
        if(!r){const input=this.body.querySelector('.wr-add-inline input');if(input){input.value=prefill;this.wordDrafts.set(g.id,{...(this.wordDrafts.get(g.id)??{}),from:prefill});input.focus();return;}}
        const old=this.body.querySelector('.wr-word-editor');old?.remove();
        const from=this.field(r?.from??prefill,'原词',null,{maxLength:2000}),to=this.field(r?.to??'','替换文字',null,{maxLength:10000});
        const editor=node('section',{class:'wr-word-editor wr-import-card'},node('h4',{},r?'编辑词条':'添加词条'),this.label('原词',from),this.label('替换为',to));
        to.placeholder='留空删除';
        if(r){
            const excSection=node('div',{class:'wr-word-exceptions'});
            const excChips=node('div',{class:'wr-exc-chips'});
            const excInput=this.field('','输入不想被误改的词（如完整词语）',null,{maxLength:2000});
            const drawExceptions=()=>{
                excChips.replaceChildren();
                const needle=(from.value||r.from).trim();
                const matches=[];
                if(needle)for(const pg of this.s.protectionGroups){
                    if(!pg.targets.includes('all')&&!pg.targets.includes(g.id))continue;
                    for(const t of pg.terms)if(t.text.includes(needle))matches.push({pg,t});
                }
                if(!matches.length){
                    excChips.append(node('small',{class:'wr-exc-empty'},`暂无包含「${needle||r.from}」的例外词`));
                }else{
                    for(const {pg,t}of matches){
                        const chip=node('span',{class:`wr-exc-chip ${t.enabled&&pg.enabled?'':'wr-rule-off'}`},
                            node('span',{},t.text),
                            this.btn('×',()=>{pg.terms=pg.terms.filter(x=>x!==t);this.save('已移除例外词');drawExceptions();},{class:'wr-exc-remove','aria-label':`移除例外 ${t.text}`}));
                        excChips.append(chip);
                    }
                }
            };
            const addException=()=>{
                const val=excInput.value.trim();if(!val)throw new Error('请输入不想被误改的例外词。');
                let targetPg=this.s.protectionGroups.find(pg=>pg.targets.includes('all'))??this.s.protectionGroups[0];
                if(!targetPg){
                    targetPg={id:uid(),name:'全局保护',enabled:true,targets:['all'],terms:[]};
                    this.s.protectionGroups.push(targetPg);
                }
                if(!targetPg.targets.includes('all'))targetPg.targets=['all'];
                if(!targetPg.terms.some(t=>t.text===val)){
                    if(this.s.protectionGroups.reduce((n,x)=>n+x.terms.length,0)>=5000)throw new Error('保护词数量已达到 5000。');
                    targetPg.terms.push({id:uid(),text:val,enabled:true});
                    targetPg.enabled=true;
                    this.save(`已添加例外：${val}`);
                }else{
                    this.flash('该例外词已存在');
                }
                excInput.value='';drawExceptions();excInput.focus();
            };
            excInput.addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();this.safe(addException)();}});
            excSection.append(
                node('div',{class:'wr-exc-head'},node('b',{},'不处理以下例外词'),node('span',{class:'wr-priority-badge'},'优先保留')),
                excChips,
                node('div',{class:'wr-exc-add'},excInput,this.btn('添加',addException,{class:'wr-button menu_button'})));
            drawExceptions();
            editor.append(excSection);
        }
        editor.append(node('div',{class:'wr-form-actions'},this.btn(r?'保存修改':'添加词条',()=>{
            if(!from.value.trim())throw new Error('请填写原词。');const next=to.value;
            const target=r??g.rules.find(x=>x.from===from.value);
            if(target){target.from=from.value;setReplacement(target,next);}else{
                if(this.s.groups.reduce((n,x)=>n+x.rules.length,0)>=20000)throw new Error('词条数量已达到 20000。');
                g.rules.push({id:uid(),from:from.value,to:next,enabled:true});
            }
            this.page=wordRulePage(g,target??g.rules.at(-1),this.s);this.save();this.render();
        },{class:'wr-button menu_button wr-primary'}),this.btn('取消',()=>editor.remove())));
        this.trackEdit(editor);this.body.querySelector('.wr-content').prepend(editor);from.focus();editor.scrollIntoView?.({block:'nearest'});
    }
    renderWords(content,g){
        const list=node('div',{class:'wr-rule-list'}),pager=node('div',{class:'wr-row'});
        const draw=()=>{
            list.replaceChildren();pager.replaceChildren();const rows=orderedWordRules(g.rules,this.s.wordOrder),size=wordPageSize(this.s),max=Math.max(0,Math.ceil(rows.length/size)-1);this.page=Math.min(max,this.page);
            const issues=new Map(inspectRules(this.s).map(i=>[i.from,i]));
            for(const r of rows.slice(this.page*size,this.page*size+size)){
                const issue=issues.get(r.from),selected=this.selecting&&this.selection.has(r.id),check=this.ruleCheck('启用',r.enabled,v=>{r.enabled=v;this.save();draw();});
                const actions=this.menu(`更多操作 ${r.from}`,this.btn('编辑',()=>this.editWord(g,r)),this.btn('删除',()=>{g.rules=g.rules.filter(x=>x!==r);this.selection.delete(r.id);this.save();draw();},{class:'wr-button menu_button wr-danger'}));
                const card=node('article',{class:`wr-word-card ${r.enabled?'':'wr-rule-off'} ${selected?'wr-row-selected':''}`,'data-rule-id':r.id},
                    ...(this.selecting?[this.check('选择',this.selection.has(r.id),v=>{v?this.selection.add(r.id):this.selection.delete(r.id);card.classList.toggle('wr-row-selected',v);batchState();})]:[]),
                    this.btn('',()=>this.editWord(g,r),{class:'wr-button wr-word-copy','aria-label':`编辑词条 ${r.from}`}),check,actions);
                const copy=card.querySelector('.wr-word-copy');
                copy.append(node('span',{class:'wr-original'},r.from),node('span',{class:'wr-word-arrow','aria-hidden':'true'},'→'),r.to===''?node('span',{class:'wr-delete-badge'},'直接删除'):node('span',{class:'wr-replacement'},r.to));
                if(issue?.kind==='conflict'&&r.enabled)copy.append(node('small',{class:'wr-conflict'},'替换冲突'));
                list.append(card);
            }
            if(!rows.length)list.append(node('div',{class:'wr-empty'},'暂无词条，可在上方直接录入或粘贴多行批量添加。'));
            pager.append(this.btn('上一页',()=>{this.page--;draw();},{hidden:max===0,disabled:this.page===0,class:'wr-button menu_button wr-ghost'}),node('small',{},`${rows.length} 条${max?` · ${this.page+1}/${max+1} 页`:''}`),this.btn('下一页',()=>{this.page++;draw();},{hidden:max===0,disabled:this.page===max,class:'wr-button menu_button wr-ghost'}));
            batchState();
        };
        const batch=node('div',{class:'wr-batch-bar',hidden:!this.selecting,'aria-label':'批量操作'}),info=node('span',{class:'wr-batch-info'}),paste=node('div',{class:'wr-paste-panel'});
        const batchState=()=>{info.textContent=`已选 ${this.selection.size} 条${this.clipboard?` · ${this.clipboard.mode==='cut'?'待移动':'已复制'} ${this.clipboard.rules.length} 条`:''}`;};
        const capture=mode=>{this.clipboard=createTransfer(g,this.selection,mode);batchState();this.flash('已放入剪贴板，切换分类后点击粘贴');};
        batch.append(info,node('div',{class:'wr-batch-actions'},
            this.btn('全选',()=>{g.rules.forEach(r=>this.selection.add(r.id));draw();}),
            this.btn('清空',()=>{this.selection.clear();draw();}),
            node('span',{class:'wr-batch-divider','aria-hidden':'true'}),
            this.btn('复制',()=>capture('copy')),
            this.btn('剪切',()=>capture('cut')),
            node('span',{class:'wr-batch-divider','aria-hidden':'true'}),
            this.btn('启用',()=>{g.rules.filter(r=>this.selection.has(r.id)).forEach(r=>r.enabled=true);this.save();draw();}),
            this.btn('停用',()=>{g.rules.filter(r=>this.selection.has(r.id)).forEach(r=>r.enabled=false);this.save();draw();}),
            this.btn('移到条件规则',()=>this.wordsToRules(g))));
        const pasteButton=this.btn('粘贴到此类',()=>{
            if(!this.clipboard)throw new Error('请先复制或剪切词条。');const pending=this.clipboard,plan=planPaste(g,pending.rules),snapshot=JSON.stringify(g.rules);
            const policy=this.select('skip','冲突处理',{skip:'保留现有条目',overwrite:'采用粘贴条目',disabled:'添加为停用条目'},()=>{});
            paste.replaceChildren(node('p',{},`新增 ${plan.additions.length} · 相同 ${plan.duplicates.length} · 冲突 ${plan.conflicts.length}`),policy,this.row(this.btn('确认粘贴',()=>{
                if(pending!==this.clipboard||snapshot!==JSON.stringify(g.rules))throw new Error('词库已变化，请重新打开粘贴预览。');
                const result=pasteTransfer(this.s,g.id,pending,policy.value);if(pending.mode==='cut')this.clipboard=result.remaining.length?{...pending,rules:result.remaining}:null;
                this.save();this.render();
            },{class:'wr-button menu_button wr-primary'}),this.btn('取消',()=>paste.replaceChildren(),{class:'wr-button menu_button wr-ghost'})));
        },{hidden:!this.clipboard||!!this.clipboard.type});

        // 智能输入条：单条回车直录，粘贴多行或点图标自动展开批量确认态
        const draft=this.wordDrafts.get(g.id)??{from:'',to:''};this.wordDrafts.set(g.id,draft);
        const from=this.field(draft.from??'','替换前的词',v=>draft.from=v,{maxLength:2000,placeholder:'输入原词'});
        const to=this.field(draft.to??'','替换后的词（留空删除）',v=>draft.to=v,{maxLength:10000,placeholder:'替换为（留空删除）'});
        const batchCount=node('span',{class:'wr-batch-count'},'');
        const batchText=this.area('','每行一条：\n单车=自行车\n【待删】=',v=>{
            const parsed=parseBatch(v);batchCount.textContent=parsed.length?`已识别 ${parsed.length} 条词条`:'';
        },5);
        const batchBox=node('div',{hidden:true},
            node('div',{class:'wr-batch-mode-head'},node('strong',{},'批量添加词条'),node('small',{},'每行一条，支持 = 或 -> 分隔，留空即删除'),this.btn('返回单条',()=>exitBatch(),{class:'wr-button menu_button wr-ghost'})),
            batchText,
            node('div',{class:'wr-batch-mode-foot'},batchCount,this.btn('确认批量添加',()=>{
                const items=parseBatch(batchText.value);if(!items.length)throw new Error('请填写有效词条。');
                const nextDraft=structuredClone(this.s),target=nextDraft.groups.find(x=>x.id===g.id);
                for(const r of items){const old=target.rules.find(x=>x.from===r.from);if(old)setReplacement(old,r.to);else target.rules.push(r);}
                const index=this.s.groups.indexOf(g);syncGroups(nextDraft);this.app.settings=validateSettings(nextDraft);this.selected[this.tab]=this.app.settings.groups[index]?.id;
                this.save(`已批量添加 ${items.length} 条`);this.render();
            },{class:'wr-button menu_button wr-primary'})));
        const enterBatch=(prefill='')=>{
            addForm.hidden=true;batchBox.hidden=false;
            if(prefill){batchText.value=prefill;const parsed=parseBatch(prefill);batchCount.textContent=parsed.length?`已识别 ${parsed.length} 条词条`:'';}
            batchText.focus();
        };
        const exitBatch=()=>{batchBox.hidden=true;addForm.hidden=false;from.focus();};
        const addForm=node('form',{class:'wr-add-inline','aria-label':'添加词条',onsubmit:this.safe(e=>{
            e.preventDefault();if(!from.value.trim())throw new Error('请填写替换前的词。');
            const old=g.rules.find(r=>r.from===from.value);
            if(old)setReplacement(old,to.value);else{
                if(this.s.groups.reduce((n,x)=>n+x.rules.length,0)>=20000)throw new Error('词条数量已达到 20000。');
                g.rules.push({id:uid(),from:from.value,to:to.value,enabled:true});
            }
            this.wordDrafts.delete(g.id);this.search='';this.page=wordRulePage(g,old??g.rules.at(-1),this.s);this.save(old?`已更新：${from.value}${old.enabled?'':'（该词条仍为停用）'}`:`已添加：${from.value}`);this.render();this.body.querySelector('.wr-add-inline input')?.focus();
        })},from,node('span',{class:'wr-add-arrow','aria-hidden':'true'},'→'),to,this.btn('添加',()=>{},{type:'submit',class:'wr-button menu_button wr-primary'}),this.btn('批量',()=>enterBatch(from.value?`${from.value}=${to.value}`:''),{class:'wr-button menu_button wr-ghost',title:'切换批量添加','aria-label':'切换批量添加'}));
        this.trackEdit(addForm);
        const smartAdd=node('section',{class:'wr-smart-add','aria-label':'新增词条'},addForm,batchBox);

        const viewTools=node('div',{class:'wr-view-tools'},
            node('label',{class:'wr-inline-field'},node('span',{},'每页'),this.select(String(wordPageSize(this.s)),'每页词条数',{'10':'10 条','15':'15 条','20':'20 条'},value=>{this.s.wordPageSize=Number(value);this.page=0;this.save('已更新每页数量');this.render();})),
            node('label',{class:'wr-inline-field'},node('span',{},'排序'),this.select(this.s.wordOrder??'default','词条排序',WORD_ORDERS,value=>{this.s.wordOrder=value;this.page=0;this.save('已更新排列方式');this.render();})));
        const listToolbar=node('div',{class:'wr-list-toolbar'},this.row(this.btn(this.selecting?'完成选择':'批量选择',()=>{this.selecting=!this.selecting;this.selection.clear();this.render();},{class:`wr-button menu_button wr-ghost ${this.selecting?'wr-active-toggle':''}`}),pasteButton),viewTools);
        const collection=node('section',{class:'wr-function-group wr-collection-group','aria-label':'词条列表'},listToolbar,paste,list,pager,batch);
        content.append(smartAdd,collection);
        draw();
    }
    wordsToRules(g){
        const rows=g.rules.filter(r=>this.selection.has(r.id));if(!rows.length)throw new Error('请先选择词条。');if(rows.some(r=>r.to!==''))throw new Error('请选择“删除文字”词条，替换词条可在词库继续编辑。');
        const scope=this.select('clause','迁移后的删除范围',{word:ACTIONS.word,clause:ACTIONS.clause,sentence:ACTIONS.sentence},()=>{}),name=this.field(g.name,'规则分类名称',null);
        const preview=node('section',{class:'wr-import-card'},node('h4',{},`移动 ${rows.length} 条删除词`),name,scope,node('p',{},'移动后会显示规则名称、触发词和删除范围。'));
        const snapshot=JSON.stringify(rows);
        preview.append(this.row(this.btn('确认移动',()=>{
            if(JSON.stringify(g.rules.filter(r=>this.selection.has(r.id)))!==snapshot)throw new Error('选择内容已变化，请重新预览。');
            if(!name.value.trim())throw new Error('请填写分类名称。');if(this.s.ruleGroups.length>=200||this.s.ruleGroups.reduce((n,g)=>n+g.rules.length,0)+rows.length>20000)throw new Error('条件规则数量已达到上限。');
            const next={id:uid(),name:name.value.trim().slice(0,100),enabled:true,defaultAction:scope.value,concealed:false,rules:rows.map((r,i)=>({id:uid(),name:`触发规则 ${i+1}`,kind:'keywords',keywords:[r.from],matchMode:'any',action:scope.value,inheritAction:true,enabled:r.enabled,respectProtection:true}))};
            this.s.ruleGroups.push(next);g.rules=g.rules.filter(r=>!this.selection.has(r.id));this.selection.clear();this.save();this.tab='条件规则';this.selected[this.tab]=next.id;this.search='';this.render();
        },{class:'wr-button menu_button wr-primary'}),this.btn('取消',()=>preview.remove())));this.body.prepend(preview);
    }
    startRule(g,kind='keywords',r=null,presetId=null){
        if(!this.confirmLeave())return;this.rememberPlace();
        if(kind==='context'){this.tab='条件规则';this.selected['条件规则']='__builtin__';}
        const chosen=presetId??(r?triggerPreset(r,g):{keywords:'keywords',pattern:'pattern',markers:'markers',context:'context',correction:'correction'}[kind]??'custom');
        const initial=chosen==='custom'?{id:uid(),name:'',enabled:true,kind,action:'clause',respectProtection:true}:presetDraft(chosen);
        const data=structuredClone(r??initial);if(r&&chosen!=='custom'){data.action=effectiveAction(r,g);data.inheritAction=false;}
        this.conditionPreset=chosen;
        this.draft={groupId:g.id,group:g,presetId:chosen,originalId:r?.id,data,sample:kind==='correction'?`她的${data.keywords[0]??'翅膀'}——不对，她没有${data.keywords[0]??'翅膀'}，她的手臂伸向窗外。`:chosen==='together'?'她点头，声音传来，语调平静。她坐下。':kind==='context'?CONTEXT_REVIEWS[r?.template??'kinship'].sample:kind==='pattern'?'响起极轻的脚步声，随后传来极重的撞击声。':kind==='markers'?'正文。[示例开始]这段是示例内容。[示例结束]继续正文。':'她点头，【待删】这句是示例。她坐下。'};
        this.render();this.pane.querySelector('.wr-rule-editor')?.scrollIntoView?.({block:'nearest'});
    }
    contextGuide(r,g,onExample){
        const guide=CONTEXT_GUIDES[r.template],content=node('section',{class:'wr-context-guide','data-context-guide':r.template});
        const group=g??this.s.ruleGroups.find(group=>group.rules.some(item=>item.id===r.id))??{id:'context-preview',name:'当前规则',enabled:true,rules:[]};
        const engine=compile({...this.s,enabled:true,groups:[],sentenceRules:[],contextual:false,ruleGroups:[{...group,enabled:true,rules:[{...r,enabled:true}]}]});
        const example=input=>{
            const result=engine.run(input,{explain:true}),same=input===result.text;
            const line=this.btn('',()=>onExample?onExample(input):(()=>{this.startRule(group,'context',r);this.draft.sample=input;this.render();this.pane.querySelector('.wr-rule-editor')?.scrollIntoView?.({block:'nearest'});})(),{class:'wr-button wr-context-example','aria-label':`试用示例：${input}`});
            line.append(node('span',{},input),node('span',{class:'wr-context-arrow','aria-hidden':'true'},'→'),node('span',{class:'wr-context-result'},same?'原样保留':result.text||'〔删除匹配文字〕'));
            if(result.preserved?.length)line.title=result.preserved.map(p=>p.reason).join('；');
            return line;
        };
        content.append(node('div',{},node('b',{},'规则作用'),node('p',{},guide.summary??guide.target)),node('small',{},guide.meaning),
            node('b',{},'正常用法保留示例'),example(guide.normal[0]),
            node('details',{class:'wr-context-more'},node('summary',{},`更多正常用法（${guide.normal.length-1} 例）`),...guide.normal.slice(1).map(example)),
            node('details',{class:'wr-context-more'},node('summary',{},'查看具体匹配范围与效果示例（含敏感词）'),
                node('small',{},'单条处理示例：'),example(guide.change),
                node('p',{},guide.details),
                node('p',{},guide.protection),node('small',{},`正常用法保护：${r.safeContext!==false?'已开启':'已关闭'}`)));
        content.refresh=()=>{
            const open=[...content.querySelectorAll('details')].map(e=>e.open),next=this.contextGuide(r,g,onExample);
            next.querySelectorAll('details').forEach((e,i)=>e.open=open[i]??false);content.replaceWith(next);
        };
        return content;
    }
    refreshContextGuides(){this.pane.querySelectorAll('.wr-context-guide').forEach(e=>e.refresh?.());}
    collapsibleChips(values,limit=8){
        const box=node('div',{class:'wr-keyword-chips'});
        if(values.length<=limit){box.append(...values.map(v=>node('span',{},v)));return box;}
        let expanded=false;
        const draw=()=>{
            box.replaceChildren(...(expanded?values:values.slice(0,limit)).map(v=>node('span',{},v)),
                this.btn(expanded?'收起':`展开其余 ${values.length-limit} 项`,()=>{expanded=!expanded;draw();},{class:'wr-chip-toggle'}));
        };
        draw();return box;
    }
    ruleContent(r,g=null){
        const content=node('div',{class:'wr-rule-content'}),chips=values=>this.collapsibleChips(values);
        const action=effectiveAction(r,g??{}),heading=label=>node('div',{class:'wr-rule-content-head'},node('small',{},label),node('span',{class:'wr-badge'},ACTIONS[action]??ACTIONS[r.action]));
        if(r.kind==='correction')content.append(heading('需要避开的词'),chips(r.keywords),node('small',{},'破折号后的纠错提示词'),chips(r.cues));
        if(r.kind==='keywords')content.append(heading(r.matchMode==='all'?'共同触发词':'触发词'),chips(r.keywords));
        if(r.kind==='pattern')content.append(heading('触发结构'),chips([r.prefix,`${r.min===r.max?r.min:`${r.min}～${r.max}`} 个汉字`,r.suffix]));
        if(r.kind==='markers')content.append(heading('开始标记 → 结束标记'),chips([r.start,r.end]));
        if(r.kind==='boundary')content.append(heading('触发词'),chips([r.keyword]),node('small',{},`起始标点：${r.startChars}　结束标点：${r.endChars}`));
        if(r.kind==='context')content.append(this.contextGuide(r,g));
        if(r.action==='replace')content.append(node('small',{},'替换为'),chips([r.to===''?'〔空文本〕':r.to]));
        if(r.kind!=='context'){
            const sample=r.kind==='pattern'?r.prefix+'轻'.repeat(r.min)+r.suffix:r.kind==='markers'?r.start+'示例文字'+r.end:null;
            if(sample){
                const group=g??{id:'rule-example',name:'示例',defaultAction:action};
                const result=compile({...this.s,enabled:true,groups:[],sentenceRules:[],contextual:false,ruleGroups:[{...group,enabled:true,rules:[{...r,enabled:true}]}]}).run(sample);
                content.append(node('div',{class:'wr-rule-example'},node('small',{},'单条试算'),node('span',{},sample),node('span',{'aria-hidden':'true'},'→'),node('span',{},result.text||'〔删除〕')));
            }
        }
        content.append(this.protectionControls(r));
        if(r.filters){
            for(const [key,label]of Object.entries(FILTER_FIELDS))if(r.filters[key]?.length)content.append(this.quickFilter(r,key,label));
            if(r.filters.boundary!=='any')content.append(node('small',{},`文字边界：${BOUNDARIES[r.filters.boundary]}`));
            if(r.filters.maxClauses)content.append(node('small',{},`最多涉及 ${r.filters.maxClauses} 个相邻分句`));
            if(r.filters.ordered)content.append(node('small',{},'按关键词填写顺序匹配'));
            if(r.filters.distance)content.append(node('small',{},`关键词最多相隔 ${r.filters.distance} 字`));
        }
        return content;
    }
    quickFilter(r,key,label){
        const box=node('section',{class:'wr-quick-filter','aria-label':label}),title=label+(['contains','excludes'].includes(key)?`（${r.filters.scope==='clause'?'同分句':'同一句'}）`:'');
        const draw=()=>{
            delete box.dataset.editing;delete box.pendingChanges;
            box.replaceChildren(this.row(PROTECTION_FILTERS.includes(key)?null:node('small',{},title),...(PROTECTION_FILTERS.includes(key)?[this.stateToggle(label,filterEnabled(r.filters,key),value=>{r.filters.disabled=value?(r.filters.disabled??[]).filter(k=>k!==key):[...new Set([...(r.filters.disabled??[]),key])];this.save('保护条件已更新');draw();})]:[]),this.btn('编辑',edit,{'aria-label':`快捷编辑：${label}`,class:'wr-button menu_button wr-filter-edit'})),
                this.collapsibleChips(r.filters[key]));
            box.dataset.state=filterEnabled(r.filters,key)?'on':'off';
        };
        const edit=()=>{
            box.dataset.editing='true';
            const input=this.area(r.filters[key].join('\n'),label+'（快捷编辑）',null,5),error=node('small',{class:'wr-error',role:'alert',hidden:true});
            const save=()=>{
                try{
                    const values=input.value.split(/[\r\n,，]+/).map(v=>v.trim()).filter(Boolean),filters=validateFilters({...r.filters,[key]:values});
                    validateRule({...r,filters});r.filters=filters;this.save();draw();box.querySelector('button')?.focus();
                }catch(e){error.textContent=e.message;error.hidden=false;}
            };
            box.replaceChildren(node('small',{},title),input,node('small',{},'每行一项，也可用逗号分隔。'),error,
                this.row(this.btn('保存',save,{class:'wr-button menu_button wr-primary'}),this.btn('取消',()=>{draw();box.querySelector('button')?.focus();})));
            input.addEventListener('keydown',e=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();draw();box.querySelector('button')?.focus();}else if(e.key==='Enter'&&(e.ctrlKey||e.metaKey)){e.preventDefault();save();}});this.trackEdit(box);input.focus();
        };
        draw();return box;
    }
    renderRules(content,g){
        const list=node('div',{class:'wr-template-list wr-function-group','aria-label':'规则列表'});
        const draw=()=>{
            list.replaceChildren();const rows=this.items(g);
            for(const r of rows){
                const name=triggerTitle(r),menu=this.menu(`更多操作 ${name}`,
                    this.btn('复制到分类',()=>this.transferItem(g,r,false)),this.btn('移动到分类',()=>this.transferItem(g,r,true)),this.btn('删除',()=>{g.rules=g.rules.filter(x=>x!==r);this.save();draw();}));
                list.append(node('article',{class:`wr-template-rule ${r.enabled?'':'wr-rule-off'}`,'data-rule-id':r.id},
                    this.row(...(this.selecting?[this.check('选择',this.selection.has(r.id),v=>{v?this.selection.add(r.id):this.selection.delete(r.id);bulk.update();})]:[]),this.ruleCheck(name,r.enabled,v=>{r.enabled=v;this.save();draw();}),this.btn('编辑',()=>this.startRule(g,r.kind,r),{'aria-label':'编辑规则'}),menu),this.ruleContent(r,g)));
            }
            if(!rows.length)list.append(node('div',{class:'wr-empty'},'选一个模板，填入内容并查看效果。'));bulk.update();
        };
        const bulk=this.genericBatch(g,()=>this.items(g),draw);
        const kind=this.select('keywords','新规则类型',Object.fromEntries(Object.entries(TRIGGER_PRESETS).filter(([id,p])=>p.kind&&id!=='context').map(([id,p])=>[id,p.title])),()=>{});
        content.append(node('div',{class:'wr-rule-toolbar'},kind,bulk.toggle,this.btn('新增规则',()=>this.addPreset(kind.value,g),{class:'wr-button menu_button wr-primary'})),list,bulk.bar);draw();
    }
    renderRuleEditor(content,g){
        const draft=this.draft,r=draft.data,box=node('section',{class:'wr-rule-editor','aria-label':'规则编辑器'}),form=node('div',{class:'wr-template-form'}),sandbox=node('div',{class:'wr-rule-sandbox'});
        const fixed=draft.presetId&&draft.presetId!=='custom',preset=TRIGGER_PRESETS[draft.presetId];
        const active=()=>draft===this.draft;
        const sample=this.area(draft.sample,'测试原文',v=>{draft.sample=v;preview();},5),marked=node('div',{class:'wr-output wr-sentence-highlight'}),output=node('pre',{class:'wr-output wr-result'}),state=node('small',{role:'status'});
        const inspector=createHitInspector(marked,e=>this.locateHit(e));
        const preview=()=>{
            if(!active())return;
            try{
                const valid=validateRule({...r,action:r.inheritAction?g.defaultAction:r.action,enabled:true}),test={...this.s,enabled:true,groups:[],sentenceRules:[],contextual:false,ruleGroups:[{...g,enabled:true,rules:[valid]}]};
                valid.id=draft.originalId??r.id;
                const result=compile(test).run(sample.value,{trace:true,explain:true});output.textContent=result.text;
                state.textContent=`当前规则试用 · ${result.hits.reduce((n,h)=>n+h.count,0)} 次处理 · ${result.preserved?.length??0} 条保留记录`;state.classList.remove('wr-error');
                inspector.update(sample.value,result);
                if(r.kind==='context')this.refreshContextGuides();
            }catch(e){state.textContent=e.message;state.classList.add('wr-error');output.textContent='填写匹配条件后显示结果。';marked.textContent=sample.value;}
        };
        const update=(key,v)=>{r[key]=v;preview();};
        const kinds=r.kind==='boundary'?{boundary:KINDS.boundary,keywords:KINDS.keywords,pattern:KINDS.pattern,markers:KINDS.markers}:{keywords:KINDS.keywords,pattern:KINDS.pattern,markers:KINDS.markers};
        if(fixed)form.append(node('section',{class:'wr-template-intro'},node('b',{},preset.title),node('small',{},preset.description)));
        else form.append(this.label('匹配条件',this.select(r.kind,'匹配条件',kinds,v=>{
                Object.assign(r,{kind:v,keywords:r.keywords??['【待删】'],matchMode:r.matchMode??'any',prefix:r.prefix??'极',suffix:r.suffix??'的',min:r.min??1,max:r.max??1,start:r.start??'[示例开始]',end:r.end??'[示例结束]'});
                if(v!=='keywords'){r.inheritAction=false;r.action=v==='context'?'context':'word';}if(v==='context'){r.template??='kinship';r.safeContext??=true;}this.render();
            })));
        if(r.kind==='keywords'){
            form.append(this.label(r.matchMode==='all'?'共同触发词':'触发词或短语',this.area(r.keywords.join('\n'),'每行一个关键词',v=>update('keywords',v.split(/\r?\n/).map(s=>s.trim()).filter(Boolean))),r.matchMode==='all'?'例如分别填写“声音”和“平”，同一句共同出现时触发。':'每行一项，例如【待删】；完整短语也可以作为一项填写。'));
            if(!fixed)form.append(this.label('触发方式',this.select(r.matchMode,'触发方式',{any:'出现任意一个词',all:'同一句出现全部词，顺序任意'},v=>{r.matchMode=v;if(v==='all'&&r.action==='replace')r.action='clause';this.render();})));
        }
        if(r.kind==='correction')form.append(
            this.label('需要避开的词',this.area(r.keywords.join('\n'),'需要避开的词（每行一个）',v=>update('keywords',v.split(/\r?\n/).map(s=>s.trim()).filter(Boolean))), '每行一词，任意一项出现在误写分句中即可触发。'),
            node('details',{class:'wr-advanced'},node('summary',{},'纠错提示词'),this.area(r.cues.join('\n'),'纠错提示词（每行一个）',v=>update('cues',v.split(/\r?\n/).map(s=>s.trim()).filter(Boolean)),3)),
            node('small',{},'从误写分句开始，清理破折号、纠错提示词及重复解释该词的分句，保留后续正文。'));
        if(r.kind==='pattern')form.append(this.label('固定开头',this.field(r.prefix,'开头',v=>update('prefix',v),{maxLength:100})),
            this.row(this.label('中间最少汉字',node('input',{type:'number',class:'text_pole',min:1,max:30,value:r.min,'aria-label':'中间最少汉字',oninput:e=>update('min',Number(e.target.value))})),this.label('最多汉字',node('input',{type:'number',class:'text_pole',min:1,max:30,value:r.max,'aria-label':'最多汉字',oninput:e=>update('max',Number(e.target.value))}))),
            this.label('固定结尾',this.field(r.suffix,'结尾',v=>update('suffix',v),{maxLength:100})));
        if(r.kind==='markers')form.append(this.label('开始标记',this.field(r.start,'开始标记',v=>update('start',v),{maxLength:200})),this.label('结束标记',this.field(r.end,'结束标记',v=>update('end',v),{maxLength:200})),node('small',{},'包含起止标记及两者之间的内容，支持跨行。'));
        if(r.kind==='boundary')form.append(this.label('关键词',this.field(r.keyword,'关键词',v=>update('keyword',v))),this.label('起始标点',this.field(r.startChars,'起始标点',v=>update('startChars',v))),this.label('结束标点',this.field(r.endChars,'结束标点',v=>update('endChars',v))),node('small',{},'此规则沿用导入配置的起止标点。可通过关键词模板创建新的分句或整句规则。'));
        if(r.kind==='context'){
            const review=CONTEXT_REVIEWS[r.template];
            form.append(this.label('选择语境模板',this.select(r.template,'选择语境模板',Object.fromEntries(CONTEXT_RULES.map(t=>[t.id,t.name])),v=>{r.template=v;draft.sample=CONTEXT_REVIEWS[v].sample;this.render();})),
                this.contextGuide(r,g,input=>{draft.sample=input;sample.value=input;preview();}),
                this.contextKeepEditor(r,preview),
                node('details',{class:'wr-rule-review'},node('summary',{},'匹配方式与执行顺序'),node('p',{},review.finding),node('small',{},review.improvement),node('small',{},`执行位置：词库${CONTEXT_RULES.find(t=>t.id===r.template).stage==='before'?'之前':'之后'}`)),
                this.btn('载入保留示例',()=>{draft.sample=review.sample;sample.value=draft.sample;preview();}));
        }
        const options={word:ACTIONS.word,clause:ACTIONS.clause,sentence:ACTIONS.sentence,replace:ACTIONS.replace};if(r.kind==='pattern')options.trimPrefix=ACTIONS.trimPrefix;if(r.matchMode==='all')delete options.replace;if(r.kind==='boundary'){delete options.word;delete options.replace;}
        if(fixed&&r.kind!=='context')form.append(node('div',{class:'wr-fixed-action'},node('small',{},'模板处理方式'),node('b',{},ACTIONS[r.action])));
        else form.append(this.label('处理方式',this.select(r.inheritAction?'inherit':r.action,'处理范围',r.kind==='context'?{context:'使用模板默认改法',word:ACTIONS.word,replace:ACTIONS.replace}:r.kind==='boundary'?{clause:'按指定边界删除'}:{inherit:`沿用分类：${ACTIONS[g.defaultAction]}`,...options},v=>{r.inheritAction=v==='inherit';if(!r.inheritAction)r.action=v;this.render();})));
        if(!r.inheritAction&&r.action==='replace')form.append(this.label('替换为',this.area(r.to??'','替换文字',v=>update('to',v),3)));
        form.append(this.protectionControls(r,preview),this.renderFilters(r,preview),node('details',{class:'wr-more-options'},node('summary',{},'备注（可选）'),this.label('备注名称',this.field(r.name,'备注名称（可选）',v=>update('name',v),{maxLength:100}))));
        sandbox.append(node('div',{class:'wr-sandbox-head'},node('b',{},'效果预览'),node('span',{class:'wr-live-badge'},'实时'),node('small',{},'修改左侧条件后立即更新')),sample,node('small',{},'高亮部分为匹配范围'),marked,node('b',{},'处理后'),output,state,inspector.element);
        const saveButton=this.btn(draft.originalId?'保存修改':'添加并启用',()=>{
            const valid=validateRule(r),old=g.rules.find(x=>x.id===draft.originalId);if(!this.s.ruleGroups.includes(g)&&this.s.ruleGroups.length>=200)throw new Error('规则分类数量已达到 200。');if(old)g.rules[g.rules.indexOf(old)]={...valid,id:old.id};else{
                if(this.s.ruleGroups.reduce((n,g)=>n+g.rules.length,0)>=20000)throw new Error('条件规则数量已达到 20000。');g.rules.push(valid);
            }
            if(!this.s.ruleGroups.includes(g))this.s.ruleGroups.push(g);
            if(this.conditionMode==='presets')this.page=Math.max(0,Math.floor(presetEntries(this.s,this.conditionPreset).findIndex(entry=>entry.rule.id===(old?.id??valid.id))/60));
            this.draft=null;this.save(old?'修改已保存':'规则已添加');this.render();this.scrollPort.scrollTop=this.places.get(this.placeKey())?.scroll??0;
        },{class:'wr-button menu_button wr-primary'});
        box.append(node('h4',{},draft.originalId?'编辑触发内容':'添加触发内容',node('small',{class:'wr-editor-hint'},'保存后生效 · Ctrl + Enter 保存')),node('div',{class:'wr-editor-grid'},form,sandbox),node('div',{class:'wr-editor-actions'},this.btn('查看效果 ↓',()=>sandbox.scrollIntoView?.({block:'start'})),this.btn('取消',()=>{this.draft=null;this.render();this.scrollPort.scrollTop=this.places.get(this.placeKey())?.scroll??0;}),saveButton));
        box.addEventListener('keydown',e=>{if((e.ctrlKey||e.metaKey)&&e.key==='Enter'){e.preventDefault();saveButton.click();}});
        this.body.classList.add('wr-editing');content.classList.add('wr-content-editing');content.prepend(box);preview();
    }
    renderFilters(r,preview){
        const filters=r.filters??validateFilters({});r.filters=filters;
        const chosen=this.draft.filterFields??new Set(Object.keys(FILTER_FIELDS).filter(k=>filters[k].length||filters.disabled?.includes(k)));this.draft.filterFields=chosen;
        const box=node('details',{class:'wr-advanced wr-filters'},node('summary',{},'补充匹配条件（可选）'));
        const boundary=this.select(filters.boundary,'文字边界',BOUNDARIES,v=>{filters.boundary=v;preview();});
        box.append(this.label('文字边界',boundary,'例：“草稿。”满足独立边界；“草稿纸”与其他汉字相连。'),
            this.label('伴随词与保留词的判断范围',this.select(filters.scope,'条件判断范围',{sentence:'同一句',clause:'同一个逗号分句'},v=>{filters.scope=v;preview();}),'句号、问号等划分整句，逗号划分分句。'));
        if(r.kind==='keywords'&&r.matchMode==='all')box.append(this.label('关键词之间最多相隔多少字',node('input',{type:'number',min:0,max:2000,value:filters.distance,class:'text_pole','aria-label':'关键词最大间隔',oninput:this.safe(e=>{filters.distance=Number(e.target.value);preview();})}),'0 表示不限；例如设为 10 时，靠近的关键词可共同触发。'));
        if(r.kind==='keywords'&&r.matchMode==='all')box.append(
            this.label('最多涉及几个分句',node('input',{type:'number',min:0,max:50,value:filters.maxClauses??0,class:'text_pole','aria-label':'最多涉及几个分句',oninput:this.safe(e=>{filters.maxClauses=Number(e.target.value);preview();})}),'0 表示不限；设为 2 时，关键词最多位于相邻两个逗号分句。'),
            this.switchControl('按关键词填写顺序匹配',filters.ordered??false,v=>{filters.ordered=v;preview();}));
        const picker=this.select('before','添加哪种条件',FILTER_FIELDS,()=>{}),list=node('div',{class:'wr-filter-list'});
        const draw=()=>{
            list.replaceChildren();for(const key of chosen){
                const examples=FILTER_EXAMPLES[key],values=this.area(filters[key].join('\n'),FILTER_FIELDS[key],v=>{filters[key]=v.split(/\r?\n/).map(s=>s.trim()).filter(Boolean);preview();},2);
                list.append(node('section',{class:'wr-filter-item'},this.row(PROTECTION_FILTERS.includes(key)?null:node('b',{},FILTER_FIELDS[key]),...(PROTECTION_FILTERS.includes(key)?[this.stateToggle(FILTER_FIELDS[key],filterEnabled(filters,key),value=>{filters.disabled=value?(filters.disabled??[]).filter(k=>k!==key):[...new Set([...(filters.disabled??[]),key])];preview();})]:[]),this.btn('移除此条件',()=>{chosen.delete(key);filters[key]=[];filters.disabled=(filters.disabled??[]).filter(k=>k!==key);draw();preview();})),values,
                    node('div',{class:'wr-filter-example'},node('small',{},examples[0]),node('small',{},examples[1]))));
            }
        };
        box.append(this.row(picker,this.btn('＋ 添加条件',()=>{chosen.add(picker.value);draw();})),list);draw();return box;
    }
    transferItem(g,item,cut){
        const key=g.terms?'terms':'rules',targets=this.s[g.terms?'protectionGroups':'ruleGroups'].filter(x=>x!==g);if(!targets.length)throw new Error('请先创建另一个分类。');
        const target=this.select(targets[0].id,'目标分类',Object.fromEntries(targets.map(x=>[x.id,x.name])),()=>{}),panel=node('section',{class:'wr-import-card'},node('h4',{},cut?'移动到分类':'复制到分类'),target);
        panel.append(this.row(this.btn('确认',()=>{const next=targets.find(x=>x.id===target.value);if(!g[key].includes(item))throw new Error('来源条目已变化，请重新选择。');
            const count=this.s[this.key()].reduce((n,x)=>n+x[key].length,0)+(cut?0:1);if(count>(key==='terms'?5000:20000))throw new Error('条目数量已达到上限。');
            const copied=structuredClone(item);if(copied.inheritAction){copied.action=g.defaultAction;copied.inheritAction=false;}next[key].push({...copied,id:uid()});if(cut)g[key]=g[key].filter(x=>x!==item);this.save();this.render();
        }),this.btn('取消',()=>panel.remove())));this.body.prepend(panel);
    }
    renderProtection(content,g){
        if(!g.targets?.includes('all'))g.targets=['all'];
        const input=this.field('','补充需要保持原样的词或短语',null,{maxLength:2000,placeholder:'输入要保留的词或短语'}),list=node('div',{class:'wr-rule-list'});
        const filterInput=this.field(this.protectionFilter,'筛选当前分组保护词',v=>{this.protectionFilter=v;draw();},{type:'search',class:'text_pole wr-prot-filter',placeholder:'筛选当前分组保护词…'});
        const draw=()=>{list.replaceChildren();const q=this.protectionFilter.trim().toLowerCase();const shown=q?g.terms.filter(t=>t.text.toLowerCase().includes(q)):g.terms;for(const term of shown){
            const selected=this.selecting&&this.selection.has(term.id);
            const card=node('article',{class:`wr-word-card wr-protection-word ${term.enabled?'':'wr-rule-off'} ${selected?'wr-row-selected':''}`,'data-rule-id':term.id},...(this.selecting?[this.check('选择',this.selection.has(term.id),v=>{v?this.selection.add(term.id):this.selection.delete(term.id);card.classList.toggle('wr-row-selected',v);bulk.update();})]:[]),
                this.btn(term.text,()=>this.inlinePrompt('编辑保护词','保护词',term.text,v=>{term.text=v;this.save();this.render();},2000),{class:'wr-button wr-word-copy'}),
                this.switchControl('保护词',term.enabled,v=>{term.enabled=v;this.save();draw();},{compact:true}),
                this.menu(`更多操作 ${term.text}`,this.btn('复制到分类',()=>this.transferItem(g,term,false)),this.btn('移动到分类',()=>this.transferItem(g,term,true)),this.btn('删除',()=>{g.terms=g.terms.filter(t=>t!==term);this.save();draw();},{class:'wr-button menu_button wr-danger'})));
            list.append(card);
        }if(!list.childElementCount)list.append(node('div',{class:'wr-empty'},'暂无保护词，可在上方输入或粘贴多行批量添加。'));bulk.update();};
        const bulk=this.genericBatch(g,()=>g.terms,draw),addTerms=values=>{
            const clean=[...new Set(values.map(s=>s.trim()).filter(Boolean))];if(clean.some(s=>s.length>2000))throw new Error('每条保护词最多 2000 字。');
            const fresh=clean.filter(t=>!g.terms.some(x=>x.text===t));if(this.s.protectionGroups.reduce((n,g)=>n+g.terms.length,0)+fresh.length>5000)throw new Error('保护词数量已达到 5000。');
            g.terms.push(...fresh.map(text=>({id:uid(),text,enabled:true})));this.save(fresh.length?`已添加 ${fresh.length} 条保护词`:'保护词已存在');draw();
        },add=()=>{if(!input.value.trim())throw new Error('请填写保护词。');addTerms([input.value]);input.value='';input.focus();};
        const bulkCount=node('span',{class:'wr-batch-count'},'');
        const bulkText=this.area('','每行一条保护词',v=>{const n=v.split(/\r?\n/).map(s=>s.trim()).filter(Boolean).length;bulkCount.textContent=n?`已识别 ${n} 条`:'';},4);
        const bulkBox=node('div',{hidden:true},
            node('div',{class:'wr-batch-mode-head'},node('strong',{},'批量添加保护词'),node('small',{},'每行一条'),this.btn('返回单条',()=>exitBulk(),{class:'wr-button menu_button wr-ghost'})),
            bulkText,
            node('div',{class:'wr-batch-mode-foot'},bulkCount,this.btn('确认批量添加',()=>{addTerms(bulkText.value.split(/\r?\n/));bulkText.value='';bulkCount.textContent='';exitBulk();},{class:'wr-button menu_button wr-primary'})));
        const singleRow=node('div',{class:'wr-add-inline-single'},input,this.btn('添加',add,{class:'wr-button menu_button wr-primary'}),this.btn('批量',()=>enterBulk(input.value),{class:'wr-button menu_button wr-ghost',title:'切换批量添加'}));
        const enterBulk=(prefill='')=>{singleRow.hidden=true;bulkBox.hidden=false;if(prefill){bulkText.value=prefill;const n=prefill.split(/\r?\n/).map(s=>s.trim()).filter(Boolean).length;bulkCount.textContent=n?`已识别 ${n} 条`:'';}bulkText.focus();};
        const exitBulk=()=>{bulkBox.hidden=true;singleRow.hidden=false;input.focus();};
        input.placeholder='输入要保留的词或短语';
        input.addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();this.safe(add)();}});

        content.append(node('section',{class:'wr-smart-add','aria-label':'新增保护词'},singleRow,bulkBox),node('section',{class:'wr-function-group wr-collection-group','aria-label':'保护词列表'},node('div',{class:'wr-list-toolbar wr-prot-toolbar'},filterInput,node('small',{class:'wr-prot-count'},`${g.terms.length} 条`)),list));draw();
    }

    genericBatch(g,filtered,draw){
        const key=this.key()==='protectionGroups'?'terms':'rules',type=key==='terms'?'terms':'conditions',groupKey=this.key();
        const info=node('span',{class:'wr-batch-info'}),bar=node('div',{class:'wr-batch-bar',hidden:!this.selecting,'aria-label':'批量操作'});
        const update=()=>info.textContent=`已选 ${this.selection.size} 条${this.clipboard?.type===type?` · ${this.clipboard.mode==='cut'?'待移动':'已复制'} ${this.clipboard.rules.length} 条`:''}`;
        const capture=mode=>{const rows=g[key].filter(r=>this.selection.has(r.id));if(!rows.length)throw new Error('请先选择条目。');this.clipboard={type,mode,sourceId:g.id,sourceName:g.name,rules:structuredClone(rows),defaultAction:g.defaultAction};this.flash('已放入剪贴板，切换分类后粘贴');this.render();};
        const paste=()=>{
            const transfer=this.clipboard;if(transfer?.type!==type)throw new Error('请先复制当前类型的条目。');
            const source=this.s[groupKey].find(x=>x.id===transfer.sourceId);if(transfer.mode==='cut'){
                if(!source||source===g)throw new Error('请选择其他目标分类。');
                if(source.defaultAction!==transfer.defaultAction||transfer.rules.some(r=>JSON.stringify(source[key].find(x=>x.id===r.id))!==JSON.stringify(r)))throw new Error('来源内容已变化，请重新剪切。');
            }
            const staged=transfer.rules.map(r=>{const next={...structuredClone(r),id:uid()};if(next.inheritAction){next.action=transfer.defaultAction;next.inheritAction=false;}return next;});
            const count=this.s[groupKey].reduce((n,g)=>n+g[key].length,0)+staged.length-(transfer.mode==='cut'?transfer.rules.length:0);
            if(count>(key==='terms'?5000:20000))throw new Error('条目数量已达到上限。');
            g[key].push(...staged);if(transfer.mode==='cut'){const ids=new Set(transfer.rules.map(r=>r.id));source[key]=source[key].filter(r=>!ids.has(r.id));this.clipboard=null;}
            this.save();this.render();
        };
        const toggle=this.row(this.btn(this.selecting?'完成选择':'批量选择',()=>{this.selecting=!this.selecting;this.selection.clear();this.render();},{class:`wr-button menu_button wr-ghost ${this.selecting?'wr-active-toggle':''}`}),this.btn('粘贴到此类',paste,{hidden:this.clipboard?.type!==type}));
        bar.append(info,node('div',{class:'wr-batch-actions'},
            this.btn('全选',()=>{filtered().forEach(r=>this.selection.add(r.id));draw();}),
            this.btn('清空',()=>{this.selection.clear();draw();}),
            node('span',{class:'wr-batch-divider','aria-hidden':'true'}),
            this.btn('复制',()=>capture('copy')),
            this.btn('剪切',()=>capture('cut')),
            node('span',{class:'wr-batch-divider','aria-hidden':'true'}),
            this.btn('启用',()=>{g[key].filter(r=>this.selection.has(r.id)).forEach(r=>r.enabled=true);this.save();draw();}),
            this.btn('停用',()=>{g[key].filter(r=>this.selection.has(r.id)).forEach(r=>r.enabled=false);this.save();draw();})));
        update();return {toggle,bar,update};
    }
    contextKeepEditor(r,preview){
        if(!['direction','kinship','prefix'].includes(r.template))return null;
        r.contextKeep??=contextKeep(this.s.contextOptions);
        const update=(key,value)=>{r.contextKeep=validateContextKeep({...r.contextKeep,[key]:value.split(/\r?\n/).map(s=>s.trim()).filter(Boolean)});preview();};
        return node('details',{class:'wr-advanced wr-context-keep'},node('summary',{},'本规则的正常用法保留条件'),
            this.label('后接这些词时保留',this.area(r.contextKeep.after.join('\n'),'本规则后接保留词',v=>update('after',v)), '例如“手稿”：她娘的手稿会保留。每行一项。'),
            this.label('前接这些词时保留',this.area(r.contextKeep.before.join('\n'),'本规则前接保留词',v=>update('before',v)), '每行一项，可以填写完整短语。'),
            node('small',{},'修改后随本条规则保存。固定名称或特殊短语可直接加入保护词。'));
    }
    locateHit(event){
        const type=event.sourceType==='manual'?'保护词':event.sourceType==='dictionary'?'词库':'条件规则';
        const groups=this.s[type==='保护词'?'protectionGroups':type==='词库'?'groups':'ruleGroups'];
        const group=groups.find(g=>g.id===event.groupId),item=group?.[type==='保护词'?'terms':'rules'].find(r=>r.id===event.ruleId);
        if(!item){this.notice('这条记录的来源已变化，请重新测试。',true);return;}
        this.locateResult({type,group,item});
    }
    renderTest(body){
        const origin=this.testOrigin??{tab:'设置',presetView:false},tab=origin.tab,presetView=origin.presetView,selected=presetView?null:this.s[tab==='保护词'?'protectionGroups':tab==='条件规则'?'ruleGroups':'groups'].find(g=>g.id===origin.groupId),input=this.area(this.testInput??'','粘贴一段文字，查看处理效果',v=>{this.testInput=v;draw();},7),output=node('pre',{class:'wr-output wr-result'}),marked=node('div',{class:'wr-output wr-sentence-highlight'}),state=node('p',{});
        const inspector=createHitInspector(marked,e=>this.locateHit(e));
        const mode=this.select('all','测试范围',{all:'全部已启用内容',...(presetView?{category:'当前触发模板'}:selected?{category:'当前分类'}:{})},()=>draw());
        const protection=this.field('','选中测试结果中的文字，或输入保护词',null,{maxLength:2000});
        const draw=()=>{
            const source=structuredClone(this.s);
            if(mode.value==='category'){
                if(presetView){source.groups=[];source.ruleGroups=source.ruleGroups.map(g=>({...g,rules:g.rules.filter(r=>triggerPreset(r,g)===origin.preset)}));source.contextual=false;source.sentenceRules=[];}
                else if(tab==='保护词')source.protectionGroups=[selected];
                else{source.groups=tab==='词库'?[selected]:[];source.ruleGroups=tab==='条件规则'?[{...selected,rules:selected.rules.filter(r=>r.kind!=='context')}]:[];source.contextual=false;source.sentenceRules=[];}
            }
            const result=compile(source).run(input.value,{trace:true,explain:true});output.textContent=result.text;
            state.textContent=`${result.hits.reduce((n,h)=>n+h.count,0)} 次处理 · ${result.preserved?.length??0} 条保留记录`;
            inspector.update(input.value,result);
        };
        marked.addEventListener('mouseup',()=>{const selection=window.getSelection();if(selection?.anchorNode&&marked.contains(selection.anchorNode)){protection.value=selection.toString().trim();}});
        state.className='wr-test-stat';
        body.classList.add('wr-test-page');
        body.append(node('div',{class:'wr-test-toolbar'},this.row(mode,this.btn('载入最近 AI 回复',()=>{
            const m=this.app.context().chat.findLast(m=>!m.is_user&&!m.is_system&&typeof m.mes==='string');if(!m)throw new Error('当前聊天暂无 AI 回复。');
            input.value=typeof m.extra?.display_text==='string'?m.extra.display_text:m.mes;this.testInput=input.value;draw();
        })),state),this.label('测试原文',input),node('div',{class:'wr-comparison'},this.label('原文中的命中位置',marked),this.label('处理结果',output)),inspector.element,
            node('section',{class:'wr-import-card'},node('h4',{},'将文字加入保护词'),node('div',{class:'wr-input-actions'},protection,this.btn('加入保护',()=>{
                const text=protection.value.trim();if(!text)throw new Error('请填写需要保留的文字。');
                let g=this.s.protectionGroups.find(g=>g.targets.includes('all'));if(!g){g={id:uid(),name:'全局保护',enabled:true,targets:['all'],terms:[]};this.s.protectionGroups.push(g);}
                const old=g.terms.find(t=>t.text===text);if(old)old.enabled=true;else{if(this.s.protectionGroups.reduce((n,g)=>n+g.terms.length,0)>=5000)throw new Error('保护词数量已达到 5000。');g.terms.push({id:uid(),text,enabled:true});}
                this.save();draw();
            },{title:'加入全局保护并重新测试','aria-label':'加入全局保护并重新测试'}))));
        this.updateTest=draw;draw();
    }
    renderAudit(body){
        const search=this.field('','搜索冲突的原词或分类',v=>draw(v)),results=node('div',{});
        const draw=(query='')=>{
            results.replaceChildren();const issues=literalConflicts(this.s).filter(i=>[i.from,...i.rows.map(r=>r.group)].some(v=>v.includes(query)));
            for(const issue of issues){
                const hasCond=issue.rows.some(r=>r.type==='conditions');
                const rowsEl=issue.rows.map((r,idx)=>{
                    const type=r.type==='conditions'?'条件规则':'词库';
                    const group=(r.type==='conditions'?this.s.ruleGroups:this.s.groups).find(g=>g.id===r.groupId);
                    const item=group?.rules.find(x=>x.id===r.ruleId);
                    const isWinner=!hasCond&&idx===issue.rows.length-1;
                    const actionText=r.action==='replace'?(r.to===''?'直接删除':`→ ${r.to}`):ACTIONS[r.action];
                    const info=node('div',{class:'wr-audit-item-info'},
                        node('span',{class:'wr-badge'},r.group),
                        node('span',{class:'wr-audit-action'},actionText),
                        !hasCond?node('span',{class:`wr-audit-state ${isWinner?'wr-audit-winner':''}`},isWinner?'当前生效':'被覆盖'):null);
                    const ctrl=node('div',{class:'wr-audit-item-actions'},
                        item?this.switchControl('启停',item.enabled,v=>{item.enabled=v;this.save(v?'已启用':'已停用，冲突已更新');this.render();},{compact:true}):null,
                        item?this.btn('定位',()=>this.locateResult({type,group,item}),{class:'wr-button menu_button wr-ghost'}):null,
                        item?this.btn('删除',()=>{group.rules=group.rules.filter(x=>x!==item);this.save('已删除冲突条目');this.render();},{class:'wr-button menu_button wr-danger'}):null);
                    return node('div',{class:'wr-audit-item'},info,ctrl);
                });
                results.append(node('article',{class:'wr-audit-row wr-conflict-row'},node('b',{},issue.from),...rowsEl,node('small',{},hasCond?'处理顺序：条件规则 → 词库。可直接关掉或删除不需要的那一条。':`同名冲突时靠后的分类生效（当前采用：${issue.rows.at(-1).group}），可直接关掉或删除多余条目。`)));
            }
            // Identical conditions with different actions are actionable rule conflicts.
            const byCondition=new Map();
            for(const g of this.s.ruleGroups.filter(g=>g.enabled))for(const r of g.rules.filter(r=>r.enabled)){
                const key=JSON.stringify([r.kind,r.kind==='keywords'?[...r.keywords].sort():[r.template,r.prefix,r.suffix,r.min,r.max,r.start,r.end,r.keyword,r.startChars,r.endChars],r.matchMode,r.respectProtection,r.filters??null,r.safeContext]);
                const rows=byCondition.get(key)??[];rows.push({g,r,action:r.inheritAction?g.defaultAction:r.action});byCondition.set(key,rows);
            }
            for(const rows of byCondition.values())if(new Set(rows.map(x=>JSON.stringify([x.action,x.r.to??'']))).size>1&&rows.some(x=>[x.g.name,x.r.name].some(v=>v.includes(query)))){
                results.append(node('article',{class:'wr-audit-row wr-conflict-row'},node('b',{},'相同匹配条件采用不同处理'),...rows.map(({g,r,action})=>{
                    const info=node('div',{class:'wr-audit-item-info'},node('span',{class:'wr-badge'},g.name),node('span',{class:'wr-audit-action'},`${r.name||'规则'} · ${ACTIONS[action]}`));
                    const ctrl=node('div',{class:'wr-audit-item-actions'},
                        this.switchControl('启停',r.enabled,v=>{r.enabled=v;this.save(v?'已启用':'已停用');this.render();},{compact:true}),
                        this.btn('定位',()=>{this.tab='条件规则';this.view='';this.selected[this.tab]=g.id;this.search='';this.startRule(g,r.kind,r);},{class:'wr-button menu_button wr-ghost'}),
                        this.btn('删除',()=>{g.rules=g.rules.filter(x=>x!==r);this.save('已删除冲突规则');this.render();},{class:'wr-button menu_button wr-danger'}));
                    return node('div',{class:'wr-audit-item'},info,ctrl);
                })));
            }
            if(!results.childElementCount)results.append(node('div',{class:'wr-empty'},query?'当前搜索范围内没有冲突。':'当前已启用内容中没有发现冲突。'));
        };
        body.append(node('section',{class:'wr-function-group wr-audit-group','aria-label':'冲突结果'},search,results));draw();
    }
    renderBackup(body){
        const input=node('input',{type:'file',accept:'.json,application/json,text/plain',hidden:true,tabIndex:-1,'aria-label':'JSON 文件'}),preview=node('div',{}),feedback=node('p',{role:'status',class:'wr-import-feedback'});
        const filename=node('span',{class:'wr-import-filename'},'尚未选择文件');
        const mode=this.select('merge','导入方式',{merge:'追加分类',replace:'恢复完整配置'},()=>{});let incoming=null,readVersion=0;
        const parts={groups:true,ruleGroups:true,protectionGroups:true};
        const confirm=this.btn('确认导入',()=>{
            if(!incoming)throw new Error('请先选择文件。');
            if(mode.value==='replace'){
                if(!window.confirm('恢复此文件中的完整配置？当前配置会先下载备份。'))return;
                download(`ST-WordReplacer-before-import-${stamp()}.json`,this.s);this.app.settings=incoming;
            }else{
                const data={...this.s,groups:[...this.s.groups,...(parts.groups?incoming.groups:[])],ruleGroups:[...this.s.ruleGroups,...(parts.ruleGroups?incoming.ruleGroups:[])],protectionGroups:[...this.s.protectionGroups,...(parts.protectionGroups?incoming.protectionGroups:[])]};
                this.app.settings=validateSettings(data);
            }
            this.selected={};this.clipboard=null;this.draft=null;this.selection.clear();this.save();this.render();
            this.body.querySelector('.wr-import-feedback').textContent='导入完成，分类已更新。';
        },{class:'wr-button menu_button wr-primary',disabled:true});
        const reset=()=>{readVersion++;incoming=null;confirm.disabled=true;preview.replaceChildren();};
        const read=async(source,size)=>{
            reset();const version=readVersion;feedback.textContent='正在读取…';
            try{
                if(size>10*1024*1024)throw new Error('文件或文本上限为 10 MB。');
                const text=await source();if(version!==readVersion)return;
                const parsed=validateSettings(JSON.parse(text.replace(/^\uFEFF/,'')));compile(parsed);incoming=parsed;
                Object.assign(parts,{groups:true,ruleGroups:true,protectionGroups:true});
                for(const [key,title,itemKey]of [['groups','词库','rules'],['ruleGroups','条件规则','rules'],['protectionGroups','保护词','terms']])preview.append(this.check(`${title}：${incoming[key].length} 个分类，${incoming[key].reduce((n,g)=>n+g[itemKey].length,0)} 条`,true,v=>parts[key]=v));
                feedback.textContent='读取完成，选择导入方式后确认。';confirm.disabled=false;
            }catch(e){if(version===readVersion){incoming=null;confirm.disabled=true;feedback.textContent=`读取失败：${e.message}`;}}
        };
        const pasted=this.area('','粘贴词库 JSON 内容',()=>{reset();filename.textContent='粘贴内容';feedback.textContent='点击“读取粘贴内容”进行检查。';},7);
        const pastePanel=node('div',{class:'wr-import-paste',hidden:true},node('div',{class:'wr-input-actions'},pasted,this.btn('读取内容',()=>read(()=>pasted.value,new Blob([pasted.value]).size),{'aria-label':'读取粘贴内容'})));
        // ST hides native file inputs. Keep a visible button and open the picker
        // synchronously in its click handler, including on mobile browsers.
        const choose=this.btn('选择 JSON 文件',()=>{input.value='';input.click();},{class:'wr-button menu_button wr-primary wr-import-choose'});
        input.addEventListener('change',()=>{
            const file=input.files[0];if(!file)return;
            filename.textContent=file.name;pastePanel.hidden=true;pasted.value='';read(()=>file.text(),file.size);
        });
        const paste=this.btn('粘贴 JSON',()=>{pastePanel.hidden=!pastePanel.hidden;if(!pastePanel.hidden)pasted.focus();});
        const section=this.select('all','导出内容',{all:'完整配置',groups:'全部词库',ruleGroups:'全部条件规则',protectionGroups:'全部保护词'},()=>{});
        body.append(node('section',{class:'wr-import-card'},node('h4',{},'导入'),this.row(choose,paste),input,filename,pastePanel,preview,node('div',{class:'wr-input-actions'},mode,confirm),node('small',{},'恢复完整配置会替换当前内容，并在替换前下载备份。'),feedback),
            node('section',{class:'wr-import-card'},node('h4',{},'导出'),node('div',{class:'wr-input-actions'},section,this.btn('导出 JSON',()=>{
                const s=structuredClone(this.s);if(section.value!=='all'){
                    if(section.value==='protectionGroups'){
                        const targets=new Set(s.protectionGroups.flatMap(g=>g.targets));s.groups=s.groups.filter(g=>targets.has(g.id));s.ruleGroups=s.ruleGroups.filter(g=>targets.has(g.id));
                    }else{for(const k of ['groups','ruleGroups','protectionGroups'])if(k!==section.value)s[k]=[];}
                    s.exceptions=[];s.sentenceRules=[];s.contextual=false;
                }download(`ST-WordReplacer-${stamp()}.json`,s);
            })),node('small',{},'指定分类的保护词会一并导出对应分类，便于恢复保护范围。')));
    }
    renderSettings(){
        const body=this.body,s=this.s;
        const option=(title,checked,onChange)=>node('div',{class:'wr-option'},node('span',{class:'wr-option-copy'},title),this.switchControl(title,checked,onChange,{compact:true}));
        const card=(title,...children)=>node('section',{class:'wr-settings-card wr-function-group'},node('header',{class:'wr-card-head'},node('h4',{},title)),node('div',{class:'wr-settings-options'},...children));
        const warning=node('p',{class:'wr-settings-warning',role:'status',hidden:true});
        const draw=()=>{const text=!s.enabled?'':!s.assistant&&!s.user?'请选择至少一种消息。':!s.display&&!s.prompt?'请选择至少一个生效位置。':'';warning.textContent=text;warning.hidden=!text;};
        body.append(warning,node('div',{class:'wr-settings-grid'},
            card('处理哪些消息',option('AI 输出',s.assistant,v=>{s.assistant=v;this.save();}),option('你的消息',s.user,v=>{s.user=v;this.save();})),
            card('生效位置',option('聊天中显示',s.display,v=>{s.display=v;this.save();}),option('发送给模型',s.prompt,v=>{s.prompt=v;this.save();}),option('编辑消息后重新处理',s.edited,v=>{s.edited=v;this.save();})),
            card('内容保护',option('保护《书名》',s.protectTitles,v=>{s.protectTitles=v;this.save();}),option('保护代码块',s.protectCode,v=>{s.protectCode=v;this.save();})),
            card('数据与备份',node('div',{class:'wr-card-actions'},this.btn('导入 / 导出',()=>this.showView('导入与导出')),
                ...(this.app.beforeMigration?[this.btn('导出升级前配置',()=>download(`ST-WordReplacer-before-v4-${stamp()}.json`,this.app.beforeMigration))]:[])))));
        this.updateSummary=draw;draw();
    }
}
