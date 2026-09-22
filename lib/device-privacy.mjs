export const FLOW_CACHE_PREFIX='flowhf-';
export const DEVICE_CLEAR_DESCRIPTION='Removes FlowHF-owned local copies for all accounts on this browser, unsigned legacy drafts, pending sign-up drafts and FlowHF offline asset caches. Temporary previews and pending callbacks close. Your sign-in session, downloaded files, unrelated storage and server data are not deleted.';
function clearStorage(storage,owner){
 const keys=new Set([...(owner?[`flowhf:user:${owner}`]:[]),'flowhf:guest','flow-fitness','flowhf:pending-signup']);
 for(let index=0;index<(storage.length??0);index++){const key=storage.key(index);if(key&&(key.startsWith('flowhf:')||key==='flow-fitness'))keys.add(key);}
 for(const key of keys)storage.removeItem(key);
}
/** @param {Storage | null} [sessionStorage] */
export async function clearFlowDeviceData(storage,cacheStorage,owner,sessionStorage=null){
 clearStorage(storage,owner);if(sessionStorage)clearStorage(sessionStorage,owner);
 if(cacheStorage)for(const key of await cacheStorage.keys())if(key.startsWith(FLOW_CACHE_PREFIX))await cacheStorage.delete(key);
}
