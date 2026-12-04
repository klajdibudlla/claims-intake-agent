/** Close unfinished markdown so a partial reply does not flash raw markers. */
export function stabilizeMarkdown(source: string): string {
  let text = source;
  const fences = text.match(/```/g);
  if (fences && fences.length % 2 === 1) text += "\n```";
  const bold = text.match(/\*\*/g);
  if (bold && bold.length % 2 === 1) text += "**";
  const underscores = text.match(/__/g);
  if (underscores && underscores.length % 2 === 1) text += "__";
  const strike = text.match(/~~/g);
  if (strike && strike.length % 2 === 1) text += "~~";

  const withoutPairs = text
    .replace(/```[\s\S]*?```/g, "")
    .replace(/\*\*/g, "")
    .replace(/__/g, "")
    .replace(/~~/g, "");
  const stars = withoutPairs.match(/\*/g);
  if (stars && stars.length % 2 === 1) text += "*";

  const fenceSpans = text.match(/```[\s\S]*?```/g) ?? [];
  const outside = fenceSpans.reduce((rest, span) => rest.replace(span, ""), text);
  const ticks = outside.match(/`/g);
  if (ticks && ticks.length % 2 === 1) text += "`";
  return text;
}
