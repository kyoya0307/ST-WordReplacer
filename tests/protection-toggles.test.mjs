// 用途：保护条件开关、整词清理与配置往返验证。
import test from 'node:test';
import assert from 'node:assert/strict';
import {compile,createBlankSettings,validateSettings} from '../engine.js';
import {validateFilters,compatibleFilters} from '../filters.js';
const fixture=()=>({...createBlankSettings(),ruleGroups:[{id:'g',name:'程度清理',enabled:true,defaultAction:'word',rules:['的','地'].map(suffix=>({id:suffix,kind:'pattern',prefix:'极',suffix,min:1,max:1,action:'word',enabled:true,respectProtection:true,filters:{exceptBefore:['北','南']}}))}]});
test('程度结构删除整个词组，前后正文保持，的与地分别处理',()=>{
 const s=validateSettings(fixture()),run=t=>compile(s).run(t,{trace:true}).text;
 assert.equal(run('极轻的脚步，极快地奔跑。'),'脚步，奔跑。');
 assert.equal(run('极重的门，极慢地走。'),'门，走。');
 assert.equal(run('极轻的极快地'),'');
 assert.equal(run('北极冷的冰层，南极冷的天气。'),'北极冷的冰层，南极冷的天气。');
 assert.equal(run('极，的。极\n地。'),'极，的。极\n地。');
});
test('关闭前接保护后参与清理，列表保留，备份恢复后状态不丢失',()=>{
 const s=fixture(),r=s.ruleGroups[0].rules[0];
 r.filters.disabled=['exceptBefore'];const copy=validateSettings(JSON.parse(JSON.stringify(s))),rule=copy.ruleGroups[0].rules[0];
 assert.deepEqual(rule.filters.exceptBefore,['北','南']);assert.deepEqual(rule.filters.disabled,['exceptBefore']);
 const result=compile(copy).run('北极冷的冰层。',{explain:true});assert.equal(result.text,'北冰层。');assert(!result.events.some(e=>e.kind==='protect'));
 rule.filters.disabled=[];assert.equal(compile(copy).run('北极冷的冰层。').text,'北极冷的冰层。');
});
test('后接与同句保留可独立关闭，不改变其他保护或字面条件',()=>{
 const s=fixture(),r=s.ruleGroups[0].rules[0];r.filters={exceptAfter:['脚步'],excludes:['标题']};
 assert.equal(compile(s).run('极轻的脚步，标题。').text,'极轻的脚步，标题。');
 r.filters.disabled=['exceptAfter'];assert.equal(compile(s).run('极轻的脚步。').text,'脚步。');
 assert.equal(compile(s).run('极轻的门，标题。').text,'极轻的门，标题。');
 r.filters.disabled.push('excludes');assert.equal(compile(s).run('极轻的门，标题。').text,'门，标题。');
 s.protectionGroups=[{id:'p',name:'保护',enabled:true,targets:['all'],terms:[{text:'极轻的门',enabled:true}]}];
 assert.equal(compile(s).run('极轻的门。').text,'极轻的门。');r.respectProtection=false;assert.equal(compile(s).run('极轻的门。').text,'门。');
});
test('停用保留条件不再误判为互斥，非法开关拒绝',()=>{
 assert.equal(compatibleFilters({after:['汁']},{exceptAfter:['汁']}),false);
 assert.equal(compatibleFilters({after:['汁']},{exceptAfter:['汁'],disabled:['exceptAfter']}),true);
 for(const disabled of [false,'exceptAfter',['unknown'],['after']])assert.throws(()=>validateFilters({disabled}));
 const original={exceptAfter:['汁'],disabled:['exceptAfter']},copy=validateFilters(original);copy.disabled.push('excludes');assert.deepEqual(original.disabled,['exceptAfter']);
});
