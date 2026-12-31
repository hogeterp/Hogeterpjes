(function(root){
'use strict';
const owners=['Christa','Rinze','Samen'];
const key=b=>[b.reader||'Samen',b.title,b.author||''].map(s=>s.trim().replace(/\s+/g,' ').toLocaleLowerCase('nl')).join('|');
function parseImport(value){
 if(value?.format!=='hogeterpjes-books-v1'||!Array.isArray(value.books)||!value.books.length||value.books.length>1000)throw Error('Kies het voorbereide boekenbestand (maximaal 1000 boeken).');
 return value.books.map(b=>{
  if(!b||typeof b.title!=='string'||!b.title.trim()||b.title.trim().length>160||typeof b.author!=='string'||b.author.length>120||!owners.includes(b.reader)||typeof b.read!=='boolean')throw Error('Het boekenbestand bevat een ongeldige titel, auteur, lezer of gelezen-status.');
  return {title:b.title.trim(),author:b.author.trim(),reader:b.reader,read:b.read,note:''};
 });
}
function additions(existing,incoming){const seen=new Set(existing.map(key));return incoming.filter(b=>{const k=key(b);if(seen.has(k))return false;seen.add(k);return true;}).map(b=>({...b}));}
const api={parseImport,additions,key,owners};if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.BookLibrary=api;
})(typeof window!=='undefined'?window:globalThis);
