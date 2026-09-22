import {processBillingWebhook} from '../route';
export async function POST(request:Request){return processBillingWebhook(request,'test');}
