const stopWords = new Set('recipe recipes easy healthy high protein low calorie calories meal meals with and the for using make'.split(' '));
export const cleanRecipeQuery = value => String(value || '').toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
export const recipeQueryTokens = value => [...new Set(cleanRecipeQuery(value).split(' ').filter(token => token.length > 1 && !stopWords.has(token)))];
export function recipeSearchMatch(title, query) {
  const normalized = cleanRecipeQuery(query), name = cleanRecipeQuery(title), tokens = recipeQueryTokens(query);
  if (!normalized || !tokens.length) return 'broad';
  if (name === normalized) return 'exact';
  const words = new Set(name.split(' '));
  return (` ${name} `).includes(` ${normalized} `) || tokens.every(token => words.has(token)) ? 'close' : 'broad';
}
export function providerSearchStatus(successes, failures) {
  if (!successes && failures) throw new Error('Recipe search is temporarily unavailable. Please retry.');
  return failures ? 'partial' : 'complete';
}
