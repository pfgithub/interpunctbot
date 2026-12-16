// What the demo's page and the editor's page both use of the DOM.

/** The page's element matching `sel` (which the page always has). */
export const $ = <T extends HTMLElement = HTMLElement>(sel: string) =>
	document.querySelector<T>(sel)!;
