const {chromium}=require('playwright');
const assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',headless:true,args:['--no-sandbox'],...(process.env.HTTPS_PROXY?{proxy:{server:process.env.HTTPS_PROXY,bypass:'127.0.0.1,localhost'}}:{})});
 try{
 const page=await browser.newPage({serviceWorkers:'block',viewport:{width:390,height:844}});
 const errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('dialog',dialog=>dialog.accept());
 await page.goto(process.env.APP_BASE_URL||'http://127.0.0.1:8765/',{waitUntil:'networkidle'});
 await page.waitForFunction(()=>typeof firebaseActive==='boolean'&&window.WishPurchases);
 await page.evaluate(()=>new Promise(resolve=>{const stop=firebase.auth().onAuthStateChanged(()=>{stop();resolve();});}));
 await page.evaluate(()=>{
  currentUser={uid:'buyer',email:'tessa@example.test',displayName:'Tessa'};
  adminSettings.accounts=[{name:'Tessa',email:'tessa@example.test',active:true},{name:'Christa',email:'christa@example.test',active:true},{name:'Maaike',email:'maaike@example.test',active:true}];
  data=cloneDefaults();data.wishes=[{id:'old',person:'Christa',title:'Bestaande reservering'},{id:'new',person:'Christa',title:'Nieuw boek',price:'12.50',link:'https://example.test/book'},{id:'direct',person:'Christa',title:'Direct gekocht'}];
  data.groceries=[{id:'unchanged',text:'Melk',householdId:data.households[0].id}];
  privateGiftIdeas=[{id:'manual',recipients:['Christa'],title:'Eigen handmatig idee',status:'idea'}];
  window.testManual=JSON.stringify(privateGiftIdeas);window.testShared=JSON.stringify(data);
  window.testStore={'wishPurchases/Christa/statuses/old':{status:'reserved'},'wishPurchases/Christa/locks/old':{buyerUid:'buyer'},'wishPurchaseClaims/buyer/items/Christa|old':{person:'Christa',wishId:'old',status:'reserved'}};
  testStore['privateGiftIdeas/buyer/ideas/manual']=structuredClone(privateGiftIdeas[0]);
  window.testPrivateCallbacks={};window.testWrites=[];const listeners=new Map();
  const snapshot=path=>({exists:!!testStore[path],data:()=>structuredClone(testStore[path])});
  const collectionSnapshot=path=>({docs:Object.keys(testStore).filter(k=>k.startsWith(path+'/')&&!k.slice(path.length+1).includes('/')).map(k=>({id:k.slice(path.length+1),data:()=>structuredClone(testStore[k])}))});
  const notify=()=>{for(const[path,callbacks]of listeners)for(const next of callbacks)queueMicrotask(()=>next(collectionSnapshot(path)));};
  const docAt=path=>({path,collection:name=>collectionAt(path+'/'+name)});
  const collectionAt=path=>({doc:id=>docAt(path+'/'+id),orderBy:()=>collectionAt(path),onSnapshot:next=>{if(path.startsWith('privateGiftIdeas/'))testPrivateCallbacks[path]=next;if(!listeners.has(path))listeners.set(path,new Set());listeners.get(path).add(next);queueMicrotask(()=>next(collectionSnapshot(path)));return ()=>listeners.get(path).delete(next);}});
  db={collection:collectionAt,runTransaction:async fn=>{
   const writes=[];const result=await fn({get:async ref=>snapshot(ref.path),set:(ref,value)=>writes.push([ref.path,structuredClone(value)]),delete:ref=>writes.push([ref.path,null])});
   for(const[path,value]of writes){testWrites.push(path);if(value)testStore[path]=value;else delete testStore[path];}notify();return result;
  }};
  loginScreen.classList.add('hidden');subscribePrivateGiftIdeas();syncWishPurchases();fillSelects();navigate('cadeau-ideeen');renderPrivateGiftIdeasPage();
 });
 const linked=()=>page.locator('#privateGiftIdeaList [data-reserved-wish]');
 const book=()=>linked().filter({hasText:'Nieuw boek'});
 await page.waitForFunction(()=>wishPurchases.giftIdeas(data.wishes).length===1);
 assert.equal(await linked().filter({hasText:'Bestaande reservering'}).count(),1,'existing reservations appear automatically');
 assert.equal(await page.locator('#privateGiftIdeaList').getByText('Eigen handmatig idee',{exact:true}).count(),1);
 await page.evaluate(()=>{wishPersonFilter.value='Christa';renderWishes();navigate('verlanglijstjes');});
 await page.locator('#wishList article').filter({hasText:'Nieuw boek'}).getByRole('button',{name:'Reserveren',exact:true}).click();
 await page.evaluate(()=>navigate('cadeau-ideeen'));
 await page.waitForFunction(()=>wishPurchases.giftIdeas(data.wishes).length===2);
 assert.equal(await book().count(),1,'reservation adds one linked card');
 assert.match(await book().textContent(),/Gereserveerd/);assert.match(await book().textContent(),/12,50/);
 assert.equal(await book().getByRole('link',{name:'Bekijk winkel'}).getAttribute('href'),'https://example.test/book');
 await book().getByRole('button',{name:'Ik heb het gekocht',exact:true}).click();
 await page.waitForFunction(()=>wishPurchases.giftIdeas(data.wishes).find(i=>i.id==='new').status==='bought');
 assert.equal(await book().count(),1,'buying does not duplicate the card');
 assert.match(await book().locator('.private-idea-status').textContent(),/Gekocht/);
 await page.locator('#privateGiftIdeaSearch').fill('boek');assert.equal(await linked().count(),1);
 await page.locator('#privateGiftIdeaSearch').fill('');
 await book().getByRole('button',{name:'Vrijgeven',exact:true}).click();
 await page.waitForFunction(()=>!wishPurchases.giftIdeas(data.wishes).some(i=>i.id==='new'));
 assert.equal(await book().count(),0,'release removes only the linked card');
 await page.evaluate(()=>{navigate('verlanglijstjes');wishPersonFilter.value='Christa';renderWishes();});
 await page.locator('#wishList article').filter({hasText:'Direct gekocht'}).getByRole('button',{name:'Gekocht',exact:true}).click();
 await page.waitForFunction(()=>wishPurchases.giftIdeas(data.wishes).some(i=>i.id==='direct'&&i.status==='bought'));
 assert.equal(await page.evaluate(()=>JSON.stringify(data)===testShared),true,'no shared data, groceries or notifications changed');
 assert.equal(await page.evaluate(()=>JSON.stringify(privateGiftIdeas)===testManual),true,'manual ideas untouched');
 assert.equal(await page.evaluate(()=>testWrites.every(path=>path.startsWith('wishPurchase'))),true,'no copied gift-idea or shared writes');
 await page.evaluate(()=>{data.wishes=data.wishes.filter(w=>w.id!=='old');renderPrivateGiftIdeasPage();navigate('cadeau-ideeen');});
 const orphan=linked().filter({hasText:'oorspronkelijke wens is verwijderd'});
 assert.equal(await orphan.count(),1);
 await orphan.getByRole('button',{name:'Vrijgeven',exact:true}).click();
 await page.waitForFunction(()=>!wishPurchases.claims().some(i=>i.wishId==='old'));
 // Switching accounts queries that account's own claims; another person and the recipient see no cards.
 for(const [uid,name,email]of [['other','Maaike','maaike@example.test'],['owner','Christa','christa@example.test']]){
  await page.evaluate(({uid,name,email})=>{stopWishPurchases();privateGiftIdeas=[];currentUser={uid,email,displayName:name};subscribePrivateGiftIdeas();syncWishPurchases();renderPrivateGiftIdeasPage();testPrivateCallbacks['privateGiftIdeas/buyer/ideas']({docs:[{id:'late',data:()=>({title:'LEAKED PRIVATE IDEA',recipients:['Christa']})}]});},{uid,name,email});
  await page.waitForTimeout(50);
  assert.equal(await linked().count(),0);
  assert.equal((await page.locator('#privateGiftIdeaList').textContent()).includes('Direct gekocht'),false);assert.equal((await page.locator('#privateGiftIdeaList').textContent()).includes('LEAKED PRIVATE IDEA'),false);
 }
 await page.evaluate(()=>{stopWishPurchases();privateGiftIdeas=[];currentUser=null;renderPrivateGiftIdeasPage();});
 assert.match(await page.locator('#privateGiftIdeaList').textContent(),/Log in/);
 assert.deepEqual(errors,[]);
 console.log('PASS existing/reserved/direct bought cards, linked status, no duplicates, manual ideas/search, release, deleted wish, no shared writes and account isolation');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exit(1)});
