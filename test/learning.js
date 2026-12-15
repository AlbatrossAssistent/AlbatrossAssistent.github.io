"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const E = require("../public/learning-engine");
const {places, layers, pins, languages} = require("../public/learning-data");

const config = {subject:"Maths", language:"German", mode:"mixed", level:1, locale:"English"};
test("Learning offers six complete formats and a balanced ten-question mix for each subject", () => {
  assert.ok(Object.keys(E.subjects).length>=6);
  for(const [subject,formats] of Object.entries(E.subjects)) {
    assert.ok(Object.keys(formats).length>=6);
    for(const level of [0,1,2]) for(const mode of [...Object.keys(formats),"mixed"]) {
      const c={...config,subject,level,mode};
      const slots=E.plan(c);
      assert.equal(slots.length,10);
      if(mode==="mixed")assert.equal(new Set(slots.map(s=>s.type)).size,6);
      const questions=E.practice(c,slots);
      assert.equal(questions.length,10);
      for(const [i,q] of questions.entries()) {
        assert.equal(q.type,slots[i].type);
        assert.ok(q.explanation && q.prompt && q.skill);
        assert.ok(E.correct(q,q.type==="flash"?"remembered":q.answer));
        assert.ok(!E.correct(q,""));
        assert.ok(E.assignment(c,slots).includes(formats[q.type]));
      }
    }
  }
});
test("Calculator evaluates graph expressions, decimal commas and scientific functions with bounded syntax",()=>{
  assert.equal(E.calculate("2x^2 - 3",-2),5);
  assert.equal(E.calculate("2^3^2"),512);
  assert.equal(E.calculate("-2^2"),-4);
  assert.equal(E.calculate("sqrt(16) × 3 + sin(π / 2)"),13);
  assert.equal(E.calculate("1,2 ÷ 3"),0.4);
  for(const s of ["1/0","sqrt(-9)","2 +","x","2 + (3","1; process.exit()","x.constructor","a".repeat(150)])assert.throws(()=>E.calculate(s));
});
const base={prompt:"Find the answer.",skill:"Practice",explanation:"Explanation.",items:[],answer:"2"};
test("Model output is checked for inconsistent arithmetic, invalid points, missing answers and duplicate choices",()=>{
  const question=(type,props)=>E.prepare(type,{...base,...props});
  assert.throws(()=>question("calc",{items:["1/2"]}));
  assert.ok(E.correct(question("calc",{items:["1/2"],answer:"0,5"}),"0.50"));
  assert.throws(()=>question("plot",{answer:"8,-3"}));
  assert.ok(E.correct(question("plot",{answer:"(-3,6)"}),"-3, 6"));
  assert.throws(()=>question("cloze",{prompt:"___ and ___"}));
  assert.throws(()=>question("short",{answer:""}));
  assert.throws(()=>question("choice",{items:["1","2","3"]}));
  assert.throws(()=>question("match",{items:["a|1","b|1","c|3"]}));
  const multi=question("select",{items:["a","b","c","d"]});
  assert.ok(E.correct(multi,["b","a"]));
  assert.ok(!E.correct(multi,["a","a"]));
  const order=question("order",{items:["a","b","c","d"]});
  assert.ok(!E.correct(order,["b","a","c","d"]));
  const match=question("match",{items:["one|1","two|2","three|3"]});
  assert.ok(!E.correct(match,["2","1","3"]));
  assert.ok(E.correct(question("short",{answer:"Café",items:["Coffee"]})," CAFÉ. "));
  assert.ok(E.correct(question("short",{answer:"Café",items:["Coffee"]}),"coffee"));
});
test("Every atlas entry can appear among four distinct pins and grade by country",()=>{
  assert.ok(places.length>=180);
  assert.ok(pins.length>=240);
  assert.equal(new Set(pins.map(p=>p.id)).size,pins.length);
  for(const [layer,points] of Object.entries(layers)) {
    const c={...config,subject:"Geography",mode:"map",layer};
    for(const q of E.practice(c,E.plan(c)))assert.equal(q.layer,layer);
    for(const p of points){
      assert.ok(p.name && p.detail && Math.abs(p.lat)<=90 && Math.abs(p.lon)<=180);
      const q=E.prepare("map",{...base,answer:p.id},layer);
      assert.equal(new Set(q.options).size,4);
      assert.ok(q.options.includes(p.id));
      assert.ok(E.correct(q,p.id));
    }
  }
  assert.throws(()=>E.prepare("map",{...base,answer:"Eiffel Tower"},"Cities"));
  assert.throws(()=>E.prepare("map",{...base,answer:"Nowhere"}));
});
test("Vocabulary and listening work for each target language",()=>{
  for(const language of Object.keys(languages)) for(const mode of ["vocab","listen"]) {
    const c={...config,subject:"Languages",mode,language};
    for(const q of E.practice(c,E.plan(c))) {
      assert.ok(q.answer.trim());
      assert.ok(E.correct(q,q.answer.toUpperCase()));
    }
  }
});
test("Ten answers change difficulty and reserve six slots for missed skills in the next practice and AI prompts",()=>{
  const c={...config,topic:"Graphs"};
  const questions=E.practice(c,E.plan(c));
  const results=questions.map(q=>({q,ok:q.type!=="plot"}));
  const review=E.review(results,1);
  assert.deepEqual(review.focus,["Coordinates"]);
  const previous={...review,results,source:"Practice"};
  const slots=E.plan(c,previous);
  assert.equal(slots.filter(s=>s.target?.type==="plot").length,6);
  assert.equal(slots.filter(s=>!s.target).length,4);
  const prompt=E.assignment(c,slots,previous);
  assert.match(prompt,/Learning topic: Graphs/);
  assert.equal(prompt.match(/practise Coordinates/g).length,6);
  const next=E.practice(c,slots,previous);
  assert.equal(next.length,10);
  assert.ok(next.some(q=>q===results.find(r=>!r.ok).q));
  const high=results.map(r=>({...r,ok:true})),low=results.map(r=>({...r,ok:false}));
  assert.equal(E.review(low,1).next,0);
  assert.equal(E.review(low,0).next,0);
  assert.equal(E.review(high,1).next,2);
  assert.equal(E.review(high,2).next,2);
  assert.equal(E.review(high,1).score,10);
  assert.ok(E.plan(c,{results:high}).every(s=>!s.target));
  const priority=E.plan(c,{results:low,focus:["Coordinates"]});
  assert.equal(priority[0].target.skill,"Coordinates");
});
