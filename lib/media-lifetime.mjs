export const EXTERNAL_MEDIA_DISCLOSURE='This sends your selected photo(s) to OpenRouter and its model provider for analysis. Their retention policies apply. Do not include faces, addresses or sensitive personal information. Continue?';
export function confirmExternalMedia(confirm){return confirm(EXTERNAL_MEDIA_DISCLOSURE)===true;}
export function createMediaLifetime(){let epoch=0,active=true;return{capture(){const captured=epoch;return()=>active&&captured===epoch;},close(){active=false;epoch++;}};}
