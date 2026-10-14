const encoder=new TextEncoder();
const hex=bytes=>[...new Uint8Array(bytes)].map(value=>value.toString(16).padStart(2,'0')).join('');
export const testerTokenPattern=/^[A-Za-z0-9_-]{43}$/;
export const testerCampaignPattern=/^[A-Za-z0-9:_-]{1,80}$/;
export async function testerTokenHash(token){if(typeof token!=='string'||!testerTokenPattern.test(token))throw new TypeError('Invalid tester invitation token.');return hex(await crypto.subtle.digest('SHA-256',encoder.encode(token)));}
export function newTesterToken(){const bytes=crypto.getRandomValues(new Uint8Array(32));return btoa(String.fromCharCode(...bytes)).replaceAll('+','-').replaceAll('/','_').replaceAll('=','');}
export function testerInviteDates(now=Date.now()){if(!Number.isFinite(now))throw new TypeError('Invalid invitation time.');return{redeemBy:new Date(now+7*86400000).toISOString(),accessExpiresAt:new Date(now+7*86400000).toISOString()};}
export function testerCampaign(value){const campaign=typeof value==='string'?value.trim():'';if(!testerCampaignPattern.test(campaign))throw new TypeError('Use 1–80 letters, numbers, colons, underscores, or hyphens.');return campaign;}
