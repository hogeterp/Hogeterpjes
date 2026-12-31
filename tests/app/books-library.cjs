const assert=require('node:assert/strict');const B=require('../../boeken/library.js');
const book={title:' Een boek ',author:'Auteur',reader:'Christa',read:true};
const parsed=B.parseImport({format:'hogeterpjes-books-v1',books:[book]});assert.equal(parsed[0].title,'Een boek');assert.equal(parsed[0].read,true);
assert.throws(()=>B.parseImport({books:[]}));assert.throws(()=>B.parseImport({format:'hogeterpjes-books-v1',books:[{...book,read:'false'}]}));assert.throws(()=>B.parseImport({format:'hogeterpjes-books-v1',books:[{...book,reader:'Andere'}]}));
const existing=[{...parsed[0],id:'keep',read:false}];const snapshot=JSON.stringify(existing);
assert.equal(B.additions(existing,[...parsed,...parsed]).length,0);assert.equal(JSON.stringify(existing),snapshot);
assert.equal(B.additions([],[...parsed,...parsed]).length,1);assert.equal(B.additions(existing,[{...parsed[0],reader:'Rinze'}]).length,1);
assert.equal(B.additions(existing,[{...parsed[0],title:'EEN  BOEK'}]).length,0);
console.log('PASS book validation, read statuses, duplicate import, per-reader keys and preservation');
