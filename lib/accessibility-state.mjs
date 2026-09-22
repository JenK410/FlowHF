// Presentation only: validators and selection business rules stay unchanged.
export function numericErrorAttributes(message,errorId) {
 return {'aria-invalid':Boolean(message),'aria-describedby':message?errorId:undefined};
}
