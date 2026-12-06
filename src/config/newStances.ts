/**
 * Public "New since your last visit" intro, for every individual galaxy. Each
 * galaxy fetches, remembers and dedupes its own activity (see newStancesIntro.ts).
 * BIP110 is archived: it can no longer gain stances, so it only shows its latest
 * existing activity to visitors who have not seen it yet.
 */
export const NEW_STANCES_PUBLIC_ENABLED = true;

export const NEW_STANCES_HEADING = "New since your last visit";
