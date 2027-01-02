"use strict";
(() => {
  const { pins, layers } = LearningData;
  const { calculate } = LearningEngine;
  const button = (label, action) => '<button type="button" data-lab="'+action+'">'+label+'</button>';
  function calculator(root, use) {
    root.innerHTML = '<div class="lr-calculator"><label>Calculator<input aria-label="Expression" inputmode="text" autocomplete="off" placeholder="(8 + 4) × 3"></label><output aria-live="polite"></output><div class="lr-keypad"></div><small>Angles in radians</small></div>';
    const input = root.querySelector("input"), out = root.querySelector("output"), pad = root.querySelector(".lr-keypad");
    const keys = ["(",")","^","⌫","C","7","8","9","÷","sqrt(","4","5","6","×","sin(","1","2","3","−","cos(","0",".","π","+","="];
    pad.innerHTML = keys.map(k=>button(k,k)).join("") + (use?button("Use result","use"):"");
    function solve() {
      try {
        const value = calculate(input.value);
        out.textContent = "= "+value;
        return String(value);
      } catch (e) { out.textContent = e.message; }
    }
    input.onkeydown = e => { if (e.key==="Enter") { e.preventDefault(); solve(); } };
    input.oninput = () => { out.textContent = ""; };
    pad.onclick = e => {
      const k = e.target.dataset.lab;
      if (!k) return;
      if (k==="=" || k==="use") {
        const value = solve();
        if (k==="use" && value !== undefined) use(value);
        return;
      }
      out.textContent = "";
      if (k==="C") input.value = "";
      else {
        const start = input.selectionStart, end = input.selectionEnd;
        input.setRangeText(k==="⌫"?"":k, k==="⌫" && start===end?Math.max(0,start-1):start, end, "end");
      }
    };
  }
  function grid(root, select) {
    root.innerHTML = '<div class="lr-grid"><canvas width="840" height="840" aria-label="Coordinate plane from minus six to six"></canvas></div><div class="lr-row"><label>x <input type="number" min="-6" max="6" step="1"></label><label>y <input type="number" min="-6" max="6" step="1"></label>'+button("Plot point","plot")+'</div><output></output>'+
      (select?"":'<div class="lr-row"><label>y = <input placeholder="x^2 - 3" value="x^2 - 3"></label>'+button("Graph","graph")+button("Clear","clear")+'</div>');
    const canvas = root.querySelector("canvas"), ctx = canvas.getContext("2d");
    const [xField,yField,fx] = root.querySelectorAll("input"), out = root.querySelector("output");
    const pos = n => 420+n*60;
    let point, equation = fx?.value;
    function draw() {
      ctx.fillStyle = "#f5f8ff"; ctx.fillRect(0,0,840,840);
      ctx.font = "23px system-ui"; ctx.textAlign = "center"; ctx.fillStyle="#4a5972";
      for(let i=-6; i<=6; i++) {
        const v=pos(i);
        ctx.strokeStyle = i?"#cbd7ed":"#415272"; ctx.lineWidth=i?1.5:3;
        ctx.beginPath(); ctx.moveTo(v,34); ctx.lineTo(v,806); ctx.moveTo(34,v); ctx.lineTo(806,v); ctx.stroke();
        if(i) { ctx.fillText(i,v,447); ctx.fillText(-i,397,v+8); }
      }
      ctx.fillText("0",399,447); ctx.fillText("x",819,410); ctx.fillText("y",440,30);
      if (equation) {
        ctx.beginPath(); ctx.strokeStyle="#4a55c7"; ctx.lineWidth=5;
        let pen=false, samples=0;
        for(let i=-390; i<=390; i++) {
          try {
            const y = calculate(equation,i/60);
            samples++;
            if (Math.abs(y)>7) { pen=false; continue; }
            if (pen) ctx.lineTo(420+i,pos(-y)); else ctx.moveTo(420+i,pos(-y));
            pen=true;
          } catch { pen=false; }
        }
        ctx.stroke();
        if(!samples) out.textContent="Check the equation.";
      }
      if(point) {
        const [x,y]=point;
        ctx.fillStyle="#da4e2c";ctx.beginPath();ctx.arc(pos(x),pos(-y),11,0,Math.PI*2);ctx.fill();
      }
    }
    function plot(x,y) {
      if (![x,y].every(n=>Number.isInteger(n) && Math.abs(n)<=6)) { out.textContent="Choose whole numbers between −6 and 6."; return; }
      point = [x,y]; xField.value=x; yField.value=y;
      out.textContent="("+x+", "+y+")"; draw(); select?.(x+", "+y);
    }
    canvas.onclick = e => {
      const rect=canvas.getBoundingClientRect();
      plot(Math.round((e.clientX-rect.left)*14/rect.width-7),Math.round(7-(e.clientY-rect.top)*14/rect.height));
    };
    root.querySelector('[data-lab="plot"]').onclick = () => plot(xField.valueAsNumber,yField.valueAsNumber);
    if(fx) {
      const graph = () => { equation = fx.value; out.textContent="";draw(); };
      root.querySelector('[data-lab="graph"]').onclick = graph;
      root.querySelector('[data-lab="clear"]').onclick = () => { point=null; fx.value=xField.value=yField.value=""; graph(); };
      fx.onkeydown = e => { if(e.key==="Enter") graph(); };
    }
    draw();
    return answer=>{
      point=answer.split(",").map(Number);
      draw();
      return canvas;
    };
  }

  // Simplified coastline guide for offline use. The optional detailed layer is
  // public-domain Natural Earth geometry, decoded locally without remote scripts.
  const coast = [
    "-168,66 -155,71 -130,70 -124,74 -100,72 -88,65 -93,59 -83,53 -77,58 -78,63 -66,60 -56,51 -65,45 -74,40 -81,32 -81,25 -85,30 -95,29 -97,21 -91,18 -87,22 -83,15 -78,9 -83,8 -90,14 -104,19 -112,29 -118,33 -124,41 -125,49 -132,55 -140,60 -151,60 -165,55 -160,60 -166,64",
    "-80,9 -72,12 -61,10 -50,1 -35,-6 -39,-16 -41,-23 -53,-33 -62,-40 -66,-48 -65,-55 -74,-52 -73,-42 -71,-29 -70,-18 -77,-12 -81,-4 -77,4",
    "-17,15 -12,25 -6,36 10,37 12,33 21,32 33,31 36,22 44,12 51,12 49,5 42,-2 40,-11 34,-20 32,-28 22,-35 17,-34 12,-20 13,-10 9,0 10,5 1,5 -7,4 -15,10",
    "-10,36 -9,43 0,44 -5,48 3,51 9,54 7,58 12,66 23,71 33,70 40,65 60,69 74,73 100,76 116,73 130,71 150,72 174,69 179,64 164,59 157,51 159,61 144,59 136,50 130,43 127,36 120,40 122,31 116,23 108,18 109,11 105,9 100,14 104,2 99,8 96,17 89,22 80,13 77,8 72,19 67,25 57,26 50,30 56,23 57,17 43,12 39,20 34,29 36,36 29,36 26,41 23,37 18,42 14,45 17,39 12,42 9,44 3,42 -1,37",
    "-73,77 -52,82 -27,83 -13,77 -21,69 -44,59 -54,66 -55,73",
    "113,-22 116,-35 124,-34 133,-32 139,-35 149,-38 153,-29 153,-24 146,-17 142,-11 139,-17 132,-12 125,-14 121,-19",
    "166,-46 173,-41 174,-35 179,-38 175,-42 170,-46",
    "130,-1 139,-2 148,-6 151,-11 142,-9 135,-5",
    "95,6 103,1 106,-6 114,-8 108,-8 100,-3",
    "109,1 117,7 119,0 115,-4 110,-3",
    "130,32 140,40 145,45 141,35 134,33",
    "120,19 124,14 126,7 122,9",
    "49,-12 50,-18 46,-25 43,-22 44,-16",
    "-8,50 -3,54 -6,58 -2,59 2,52",
    "-10,51 -10,54 -6,55 -6,52",
    "-24,64 -19,67 -13,66 -15,63",
    "-84,22 -80,23 -74,20 -78,20",
    "-180,-72 -130,-74 -70,-70 -62,-63 -55,-74 0,-70 45,-67 105,-66 155,-70 180,-76 180,-90 -180,-90"
  ].map(str=>str.split(" ").map(pair=>pair.split(",").map(Number)));
  let borders;
  async function countryLines() {
    if (borders) return borders;
    const r = await fetch("https://cdn.jsdelivr.net/npm/world-atlas@2.0.2/countries-50m.json",{referrerPolicy:"no-referrer",signal:AbortSignal.timeout(12000)});
    if (!r.ok) throw Error();
    const {arcs,transform,objects} = await r.json();
    const lines = arcs.map(arc=>{
      let x=0,y=0;
      return arc.map(([dx,dy])=>[(x+=dx)*transform.scale[0]+transform.translate[0],(y+=dy)*transform.scale[1]+transform.translate[1]]);
    });
    borders = objects.countries.geometries.map(g=>({
      name:g.properties.name, rings:(g.type==="Polygon"?g.arcs:g.arcs.flat()).map(ring=>ring.flatMap(i=>i<0?[...lines[~i]].reverse():lines[i]))
    }));
    return borders;
  }
  function atlas(root, question, onPick) {
    const quiz = !!question;
    let points = quiz ? question.options.map(id=>pins.find(p=>p.id===id)) : pins;
    root.innerHTML = '<div class="lr-row">'+button("−","out")+button("+","in")+button("World","reset")+button("Country borders","borders")+'</div>'+
      '<canvas class="lr-map" width="1440" height="792" aria-label="World map. Drag to pan and use the plus and minus controls to zoom."></canvas>'+
      '<div class="lr-pins"></div><output class="lr-place" aria-live="polite"></output><small class="lr-credit">Approximate coastlines · '+(quiz?"Choose a letter on the map or below.":"Search "+pins.length+" places, or select a dot.")+'</small>';
    const canvas=root.querySelector("canvas"), ctx=canvas.getContext("2d");
    const panel=root.querySelector(".lr-pins"), info=root.querySelector("output"), credit=root.querySelector(".lr-credit");
    let zoom=1, cx=0, cy=7, selected, polygons=borders, drag, paths=[];
    const xy = (lon,lat) => [720+(lon-cx)*4*zoom,396-(lat-cy)*4*zoom];
    function draw() {
      ctx.fillStyle="#dbeaf3";ctx.fillRect(0,0,1440,792);
      ctx.strokeStyle="#b6cfdf";ctx.lineWidth=1;
      for(let n=-180;n<=180;n+=15) {
        const [x,y]=xy(n,n);
        ctx.beginPath();ctx.moveTo(x,0);ctx.lineTo(x,792);ctx.moveTo(0,y);ctx.lineTo(1440,y);ctx.stroke();
      }
      paths=[];
      ctx.fillStyle="#fcf9eb";ctx.strokeStyle="#8dafa7";ctx.lineWidth=1.6;
      for(const country of polygons || [{rings:coast}]) {
        const path=new Path2D();
        for(const ring of country.rings) {
          ring.forEach(([lon,lat],i)=>{const [x,y]=xy(lon,lat); if(i===0)path.moveTo(x,y);else path.lineTo(x,y);});
          path.closePath();
        }
        ctx.fill(path,"evenodd");ctx.stroke(path);
        if (country.name) paths.push({path,name:country.name});
      }
      const radius = quiz ? Math.min(42,Math.max(20,17000/canvas.clientWidth)) : 5;
      const dot = (p,i) => {
        const [x,y]=xy(p.lon,p.lat);
        ctx.beginPath();ctx.arc(x,y,p===selected?radius+5:radius,0,Math.PI*2);
        ctx.fillStyle=p===selected?"#c04d1b":"#174f76";ctx.fill();
        if(quiz){ctx.fillStyle="white";ctx.font="bold "+Math.round(radius*1.35)+"px system-ui";ctx.textAlign="center";ctx.textBaseline="middle";ctx.fillText("ABCD"[i],x,y);}
      };
      points.forEach(dot);
      if(selected)dot(selected,points.indexOf(selected));
    }
    function choose(p,focus) {
      selected=p;
      if (quiz) {
        onPick(p.id);
        [...panel.children].forEach((b,i)=>b.setAttribute("aria-pressed",String(points[i]===p)));
      } else {
        info.textContent=[p.name,p.detail,p.region].filter(Boolean).join(" · ")+" · "+Math.abs(p.lat)+"°"+(p.lat<0?"S":"N")+" "+Math.abs(p.lon)+"°"+(p.lon<0?"W":"E");
      }
      if (focus) {cx=p.lon; cy=p.lat; zoom=4;}
      draw();
    }
    if (quiz) {
      panel.innerHTML=points.map((p,i)=>button("ABCD"[i],"pin")).join("");
      [...panel.children].forEach((b,i)=>b.onclick=()=>choose(points[i],false));
    } else {
      panel.innerHTML='<select aria-label="Map layer"></select><input type="search" placeholder="Search places" aria-label="Search places"><select aria-label="Places" translate="no"></select>';
      const input=panel.querySelector("input"), [filter,list]=panel.querySelectorAll("select");
      filter.replaceChildren(new Option("All places",""),...Object.keys(layers).map(s=>new Option(s,s)));
      function search() {
        const fold = s=>s.toLowerCase().normalize("NFD").replace(/\p{M}/gu,"");
        const query=fold(input.value.trim());
        points=(layers[filter.value]||pins).filter(p=>fold([p.name,p.detail,p.region].join(" ")).includes(query));
        list.replaceChildren(new Option(points.length?"Choose a place":"No results",""),...points.map(p=>new Option(p.name+" · "+p.detail,p.id)));
        selected=null;info.textContent="";zoom=1;cx=0;cy=7;
        if(points.length===1){list.selectedIndex=1;choose(points[0],true);}
        else draw();
      }
      input.oninput=search;filter.onchange=()=>{input.value="";search();};search();
      list.onchange=()=>{ if(list.value)choose(points.find(p=>p.id===list.value),true); };
    }
    function constrain() {
      cx=Math.max(-180,Math.min(180,cx)); cy=Math.max(-85,Math.min(85,cy));
      if(zoom===1){cx=0;cy=7;}
      draw();
    }
    const action = key=>root.querySelector('[data-lab="'+key+'"]');
    action("in").onclick=()=>{zoom=Math.min(32,zoom*2);constrain();};
    action("out").onclick=()=>{zoom=Math.max(1,zoom/2);constrain();};
    action("reset").onclick=()=>{zoom=1;constrain();};
    if(polygons) {
      action("borders").disabled=true;
      action("borders").textContent="Borders on";
      credit.textContent="Natural Earth · World Atlas";
    }
    action("borders").onclick=async e=>{
      const btn=e.currentTarget;btn.disabled=true;credit.textContent="Loading Natural Earth borders…";
      try {
        polygons=await countryLines();draw();btn.textContent="Borders on";
        credit.textContent="Natural Earth · World Atlas · "+(quiz?"Choose a letter.":"Select a country or capital.");
      } catch {btn.disabled=false;credit.textContent="Borders unavailable. Approximate coastlines shown.";}
    };
    function coords(e) {
      const r=canvas.getBoundingClientRect();
      return [(e.clientX-r.left)*1440/r.width,(e.clientY-r.top)*792/r.height];
    }
    canvas.onpointerdown=e=>{canvas.setPointerCapture(e.pointerId);drag={origin:coords(e),cx,cy,moved:false};};
    canvas.onpointermove=e=>{
      if(!drag)return;
      const [x,y]=coords(e), dx=x-drag.origin[0],dy=y-drag.origin[1];
      if(Math.hypot(dx,dy)>18 && zoom>1) drag.moved=true;
      if(drag.moved){cx=drag.cx-dx/(4*zoom);cy=drag.cy+dy/(4*zoom);constrain();}
    };
    canvas.onpointercancel=()=>{drag=null;};
    canvas.onpointerup=e=>{
      const click=drag && !drag.moved;drag=null;if(!click)return;
      const [x,y]=coords(e);
      let nearest, distance=quiz?55:27;
      for(const p of points) {
        const [a,b]=xy(p.lon,p.lat), d=Math.hypot(a-x,b-y);
        if(d<distance){nearest=p;distance=d;}
      }
      if(nearest) choose(nearest,false);
      else if(!quiz) {
        const country=paths.find(c=>ctx.isPointInPath(c.path,x,y,"evenodd"));
        if(country)info.textContent=country.name;
      }
    };
    draw();
    return answer=>{
      selected=points.find(p=>p.id===answer);
      zoom=1;constrain();
      return canvas;
    };
  }
  window.LearningLab={grid,calculator,atlas};
})();
