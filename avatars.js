(function(){
  var SKINS=["#E8C5A6","#DDB38F","#C99570","#F0D4BA","#B9815D"];
  var HAIRS=["#30271F","#473427","#5A4434","#26231F","#6B5038"];
  var CLOTH_T=["#245746","#D1B15A","#376B58","#E0C36D","#1F4A38"];
  var CLOTH_S=["#245746","#D1B15A","#376B58","#E0C36D","#1F4A38"];
  function mk(prefix,n,styles,cloth){
    var out=[],i;
    for(i=0;i<n;i++){
      out.push({id:prefix+"-"+("0"+(i+1)).slice(-2),skin:SKINS[i%SKINS.length],hair:HAIRS[(i*2+1)%HAIRS.length],style:styles[i%styles.length],cloth:cloth[i%cloth.length],glasses:(i%7===3)});
    }
    return out;
  }
  var STUDENTS=mk("st",20,["short","curly","buzz","wavy","cap","hijab","side","bun","long","bald"],CLOTH_S);
  var TEACHERS=mk("tc",5,["short","side","hijab","wavy","buzz"],CLOTH_T);
  var ALL=STUDENTS.concat(TEACHERS);
  var cachedUrl={};
  function hairPath(e){
    var t=e.hair;
    switch(e.style){
      case "buzz": return '<path d="M28 44c0-14 9-22 22-22s22 8 22 22c0-6-8-10-22-10s-22 4-22 10z" fill="'+t+'"/>';
      case "curly": return '<g fill="'+t+'"><circle cx="34" cy="32" r="9"/><circle cx="46" cy="26" r="10"/><circle cx="58" cy="27" r="9"/><circle cx="67" cy="35" r="8"/><path d="M28 44c0-13 10-20 22-20s22 7 22 20c0-7-9-11-22-11s-22 4-22 11z"/></g>';
      case "wavy": return '<path d="M27 46c-1-16 10-24 23-24s24 8 23 24c-3-5-6-9-11-8-4 1-6-4-12-4s-9 5-13 4c-5-1-8 3-10 8z" fill="'+t+'"/>';
      case "long": return '<g fill="'+t+'"><path d="M26 48c0-17 10-26 24-26s24 9 24 26v22c-4-2-6-10-6-18 0-6-8-9-18-9s-18 3-18 9c0 8-2 16-6 18z"/></g>';
      case "bun": return '<g fill="'+t+'"><circle cx="50" cy="17" r="8"/><path d="M28 46c0-15 10-23 22-23s22 8 22 23c-4-4-8-9-22-9s-18 5-22 9z"/></g>';
      case "side": return '<path d="M28 45c0-15 10-23 22-23s22 8 22 23c-2-6-8-8-8-8s-14 4-24 1c-6-2-9 3-12 7z" fill="'+t+'"/>';
      case "cap": return '<g><path d="M26 44c0-14 11-22 24-22s24 8 24 22z" fill="#245746"/><rect x="22" y="42" width="56" height="6" rx="3" fill="#D1B15A"/></g>';
      case "hijab": return '<path d="M24 50c0-18 11-28 26-28s26 10 26 28v6c0 10-6 18-14 20l-3-24c0-6-4-9-9-9s-9 3-9 9l-3 24c-8-2-14-10-14-20z" fill="'+(t==="#26231F"?"#D1B15A":"#245746")+'"/>';
      case "bald": return '<path d="M30 42c2-12 10-18 20-18s18 6 20 18c-4-8-11-11-20-11s-16 3-20 11z" fill="'+t+'"/>';
      default: return '<path d="M28 45c0-15 10-23 22-23s22 8 22 23c-3-8-10-11-22-11s-19 3-22 11z" fill="'+t+'"/>';
    }
  }
  function face(e){
    return e.style==="hijab"
      ? '<path d="M35 42h30v14c0 9-7 16-15 16s-15-7-15-16z" fill="'+e.skin+'"/>'
      : '<ellipse cx="50" cy="52" rx="17" ry="20" fill="'+e.skin+'"/>';
  }
  function svg(e){
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">'
      +'<defs><linearGradient id="bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#F7F2E6"/><stop offset="1" stop-color="#DCE9E1"/></linearGradient></defs>'
      +'<circle cx="50" cy="50" r="50" fill="url(#bg)"/>'
      +'<path d="M50 74c14 0 24 8 26 20v6H24v-6c2-12 12-20 26-20z" fill="'+e.cloth+'"/>'
      +'<path d="M44 68h12v9a6 6 0 0 1-12 0z" fill="'+e.skin+'"/>'
      +face(e)+hairPath(e)
      +'<ellipse cx="43" cy="53" rx="2.4" ry="2.8" fill="#2b2118"/><ellipse cx="57" cy="53" rx="2.4" ry="2.8" fill="#2b2118"/>'
      +'<path d="M39 47c2-2 5-2 7-1M54 46c2-1 5-1 7 1" stroke="#3a2a1c" stroke-width="1.6" fill="none" stroke-linecap="round"/>'
      +'<path d="M45 62c3 3 7 3 10 0" stroke="#8A6A12" stroke-width="2" fill="none" stroke-linecap="round"/>'
      +(e.glasses?'<g fill="none" stroke="#4a4a4a" stroke-width="1.8"><circle cx="43" cy="53" r="6"/><circle cx="57" cy="53" r="6"/><path d="M49 53h2"/></g>':'')
      +'</svg>';
  }
  function find(id){ for(var i=0;i<ALL.length;i++){ if(ALL[i].id===id) return ALL[i]; } return null; }
  function url(id){ var a=find(id); if(!a)return null;if(!cachedUrl[id])cachedUrl[id]="data:image/svg+xml;utf8,"+encodeURIComponent(svg(a));return cachedUrl[id]; }
  window.dhAvatarResolve=function(v){ if(!v) return null; v=String(v); return v.indexOf("avatar:")===0 ? url(v.slice(7)) : v; };
  window.dhAvatarList=function(kind){ var l=(kind==="teacher")?TEACHERS:STUDENTS; return l.map(function(a){ return {id:a.id,url:url(a.id)}; }); };
})();
