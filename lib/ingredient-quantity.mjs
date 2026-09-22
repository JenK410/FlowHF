const fractions={'¼':.25,'½':.5,'¾':.75,'⅓':1/3,'⅔':2/3,'⅛':.125,'⅜':.375,'⅝':.625,'⅞':.875};
const tokenPattern='(?:\\d+\\s+\\d+/\\d+|\\d+\\s*[¼½¾⅓⅔⅛⅜⅝⅞]|\\d+/\\d+|\\d+(?:\\.\\d+)?|[¼½¾⅓⅔⅛⅜⅝⅞])';
function numericToken(token) {
  const text=token.trim();
  if (text in fractions) return fractions[text];
  const mixed=text.match(/^(\d+)\s*([¼½¾⅓⅔⅛⅜⅝⅞])$/);
  if(mixed) return Number(mixed[1])+fractions[mixed[2]];
  const ascii=text.match(/^(?:(\d+)\s+)?(\d+)\/(\d+)$/);
  if(ascii) return Number(ascii[3]) ? Number(ascii[1]||0)+Number(ascii[2])/Number(ascii[3]) : null;
  const amount=Number(text);
  return Number.isFinite(amount) ? amount : null;
}
export function parseLeadingQuantity(line) {
  const text=String(line).trim();
  const match=text.match(new RegExp(`^(${tokenPattern})(?:\\s*[–-]\\s*(${tokenPattern}))?(?=\\s|$|\\()`));
  if(!match) return null;
  const amount=numericToken(match[1]), upper=match[2] ? numericToken(match[2]) : null;
  if(amount===null || (match[2] && upper===null)) return null;
  return {amount,upper,remainder:text.slice(match[0].length).trim()};
}
export function scaleIngredientLine(line,multiplier) {
  if(!Number.isFinite(multiplier) || multiplier<=0) throw new RangeError('Serving multiplier must be positive.');
  if(multiplier===1) return line;
  const parsed=parseLeadingQuantity(line);
  if(!parsed) return line; // Do not fabricate quantities for "to taste" or unknown formats.
  const format=amount=>String(Math.round(amount*multiplier*1000)/1000);
  const quantity=parsed.upper===null ? format(parsed.amount) : `${format(parsed.amount)}–${format(parsed.upper)}`;
  return `${quantity}${parsed.remainder ? ' '+parsed.remainder : ''}`;
}
