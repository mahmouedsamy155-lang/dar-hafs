(function(){
  var STUDENTS=Array.from({length:20},function(_,i){return "st-"+("0"+(i+1)).slice(-2);});
  var TEACHERS=Array.from({length:5},function(_,i){return "tc-"+("0"+(i+1)).slice(-2);});
  function url(id){
    if(STUDENTS.indexOf(id)>=0||TEACHERS.indexOf(id)>=0)return "./avatars/"+id+".jpg";
    return null;
  }
  window.dhAvatarResolve=function(v){if(!v)return null;v=String(v);return v.indexOf("avatar:")===0?url(v.slice(7)):v;};
  window.dhAvatarList=function(kind){var list=kind==="teacher"?TEACHERS:STUDENTS;return list.map(function(id){return{id:id,url:url(id)};});};
})();
