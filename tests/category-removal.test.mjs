// 用途：删除分类时保留保护词，并维护全局和指定范围。
import test from 'node:test';
import assert from 'node:assert/strict';
import {createBlankSettings,compile,validateSettings} from '../engine.js';
import {categoryDependents,removeCategory} from '../model.js';
const fixture=()=>{
    const s=createBlankSettings();
    s.groups=['a','b'].map(id=>({id,name:id,enabled:true,rules:[{id:id+'w',from:'小三',to:'配角',enabled:true}]}));
    s.protectionGroups=[{id:'p',name:'名称',enabled:true,targets:['a'],terms:[{id:'t',text:'小三花',enabled:true}]}];
    return s;
};
test('唯一目标删除后转全局，保护词不丢失，配置回读与其他分类保护仍生效',()=>{
    const s=fixture(),term=structuredClone(s.protectionGroups[0].terms);
    assert.equal(compile(s).run('小三花').text,'配角花');
    assert.deepEqual(categoryDependents(s,'groups','a').map(g=>g.name),['名称']);
    removeCategory(s,'groups','a');assert.deepEqual(s.protectionGroups[0].targets,['all']);assert.deepEqual(s.protectionGroups[0].terms,term);
    const copy=validateSettings(JSON.parse(JSON.stringify(s)));
    assert.equal(compile(copy).run('小三花').text,'小三花');assert.equal(compile(copy).run('小三').text,'配角');
});
test('多个目标仅移除被删分类，已有全局保护保持，停用词不被启用',()=>{
    const s=fixture();s.protectionGroups[0].targets=['a','b'];s.protectionGroups[0].terms[0].enabled=false;
    s.protectionGroups.push({id:'global',name:'全局',enabled:true,targets:['all'],terms:[{id:'g',text:'名称',enabled:true}]});
    assert.deepEqual(categoryDependents(s,'groups','a'),[]);removeCategory(s,'groups','a');
    assert.deepEqual(s.protectionGroups.map(g=>g.targets),[['b'],['all']]);assert.equal(s.protectionGroups[0].terms[0].enabled,false);
});
test('可以依次删空词库分类，保留的保护词仍具有合法全局范围',()=>{
    const s=fixture();removeCategory(s,'groups','a');removeCategory(s,'groups','b');
    assert.equal(s.groups.length,0);assert.equal(validateSettings(s).protectionGroups[0].terms[0].text,'小三花');
});
test('删除条件分类维护保护范围，删除保护词分类不会重写其他范围；缺失分类不改变配置',()=>{
    const s=fixture();s.ruleGroups=[{id:'r',name:'条件',enabled:true,defaultAction:'word',rules:[{id:'rr',kind:'keywords',keywords:['词'],matchMode:'any',action:'word',enabled:true,respectProtection:true}]}];
    s.protectionGroups[0].targets=['r'];removeCategory(s,'ruleGroups','r');assert.deepEqual(s.protectionGroups[0].targets,['all']);
    const before=JSON.stringify(s);assert.throws(()=>removeCategory(s,'groups','missing'),/不存在/);assert.equal(JSON.stringify(s),before);
    removeCategory(s,'protectionGroups','p');assert.equal(s.protectionGroups.length,0);assert.equal(s.groups.length,2);
});
