const assert=require('node:assert/strict');
const {create,visible}=require('../../wish-purchases.js');
const subscriptions=[];
const db={collection:collection=>({doc:person=>({collection:child=>({onSnapshot:(next,error)=>{
 const entry={collection,person,child,next,error,stopped:false};subscriptions.push(entry);return ()=>{entry.stopped=true;};
}})})})};
let changes=0;
const controller=create(db,{uid:'buyer',person:'Tessa'},()=>changes++);
controller.watch(['Tessa','Christa','Christa']);
assert.equal(subscriptions.length,2,'never subscribe to own status or duplicate listeners');
const [mine,status]=subscriptions;
const snapshot=rows=>({docs:rows.map(([id,data])=>({id,data:()=>data}))});
assert.deepEqual(controller.state('Tessa','wish'),{hidden:true});
assert.equal(controller.state('Christa','wish').ready,false);
mine.next(snapshot([['Christa|wish',{person:'Christa',wishId:'wish',status:'reserved'}]]));
status.next(snapshot([['wish',{status:'reserved'}]]));
assert.deepEqual(controller.state('Christa','wish'),{ready:true,error:false,status:'reserved',mine:true});
mine.error(new Error('permission-denied'));
assert.equal(controller.state('Christa','wish').error,true);
assert.equal(controller.state('Christa','wish').ready,false);
controller.stop();
const stoppedChanges=changes;
assert(subscriptions.every(s=>s.stopped));
status.next(snapshot([['wish',{status:'bought'}]]));
mine.next(snapshot([['Christa|wish',{person:'Christa',wishId:'wish',status:'bought'}]]));
assert.equal(changes,stoppedChanges,'late callbacks cannot restore data after logout');
assert.equal(controller.state('Christa','wish').status,null);
assert.equal(controller.state('Christa','wish').mine,false);
console.log('PASS purchase listener isolation, duplicate protection, failure state, logout cleanup and late callbacks');

for(const status of ['reserved','bought']){
 const claimed={ready:true,error:false,status,mine:false};
 assert.equal(visible('Christa','Maaike',claimed),false,'other relatives never see occupied wishes');
 assert.equal(visible('Christa','Tessa',{...claimed,mine:true}),true,'buyer keeps their wish');
 assert.equal(visible('Christa','Christa',{hidden:true}),true,'recipient always keeps own wish');
}
assert.equal(visible('Christa','Maaike',{ready:true,status:null,mine:false}),true,'released wish returns');
assert.equal(visible('Christa','Maaike',undefined),false,'no loading flash');
assert.equal(visible('Christa','Maaike',{ready:false,status:null}),false,'no flash while listeners load');
assert.equal(visible('Christa','Maaike',{ready:true,error:true,status:null}),false,'fail closed on listener errors');
console.log('PASS owner/buyer/other visibility for reserved, bought, released, loading and error states');

// Personal gift cards derive only from the signed-in user's private claims.
const {giftIdeas}=require('../../wish-purchases.js');
const sourceWishes=[{id:'same',person:'Christa',title:'Boek',price:'12.50',link:'https://example.test/book',note:'Hardcover'}, {id:'same',person:'Maaike',title:'Koffie'}];
const privateClaims=[{person:'Christa',wishId:'same',status:'reserved'},{person:'Maaike',wishId:'same',status:'bought'},{person:'Christa',wishId:'same',status:'reserved'},{person:'Tessa',wishId:'own',status:'reserved'}];
const cards=giftIdeas(privateClaims,sourceWishes,'Tessa');
assert.equal(cards.length,2,'deduplicate by recipient + wish, exclude own recipient');
assert.equal(cards[0].title,'Boek');assert.equal(cards[0].price,'12.50');
assert.equal(cards[1].title,'Koffie');assert.equal(cards[1].status,'bought');
assert.equal(cards[0].fromWish,true);
assert.equal(giftIdeas([{person:'Christa',wishId:'removed',status:'reserved'}],[],'Tessa')[0].missingWish,true);
assert.equal(giftIdeas([],sourceWishes,'Tessa').length,0,'released claim disappears without deleting any manual idea');
// No explicit watch is needed for a claim whose original wish no longer exists.
const extraStart=subscriptions.length;
const otherController=create(db,{uid:'buyer-two',person:'Tessa'},()=>{});
const privateListener=subscriptions[extraStart];
assert.equal(otherController.claims().length,0);
privateListener.next(snapshot([['Christa|same',{person:'Christa',wishId:'same',status:'reserved'}]]));
assert.equal(subscriptions[extraStart+1].person,'Christa','private claim automatically subscribes to recipient status');
assert.equal(otherController.giftIdeas(sourceWishes)[0].title,'Boek','existing claims show without writing or reserving again');
const copy=otherController.claims();copy[0].status='bought';
assert.equal(otherController.claims()[0].status,'reserved','callers cannot mutate internal claims');
privateListener.next(snapshot([['Christa|same',{person:'Christa',wishId:'same',status:'bought'}]]));
assert.equal(otherController.giftIdeas(sourceWishes)[0].status,'bought');
privateListener.next(snapshot([]));assert.equal(otherController.giftIdeas(sourceWishes).length,0);
privateListener.next(snapshot([['Christa|same',{person:'Christa',wishId:'same',status:'reserved'}]]));
privateListener.error(new Error('permission-denied'));assert.equal(otherController.giftIdeas(sourceWishes).length,0,'no stale cards on private-query failure');
otherController.stop();privateListener.next(snapshot([['Christa|same',{person:'Christa',wishId:'same',status:'bought'}]]));
assert.equal(otherController.giftIdeas(sourceWishes).length,0,'logout cannot retain or restore private gift cards');
console.log('PASS private linked gifts, existing reservations, bought/release synchronization, missing wishes, duplicate IDs, copy isolation, errors and logout');
