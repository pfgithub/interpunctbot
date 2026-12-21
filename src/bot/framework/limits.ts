// Discord's limits on what a message can hold, for the framework's checks and splits
// (Discord refuses a body over them with 400 Invalid Form Body).

/** characters in a custom_id */
export const MAX_CUSTOM_ID = 100;
/** characters in a button's label */
export const MAX_LABEL = 80;
/** characters in a (non components v2) message's content */
export const MAX_CONTENT = 2000;
/** components in a components v2 message, however deep */
export const MAX_COMPONENTS = 40;
/** characters of text in a components v2 message, all its text displays together */
export const MAX_LAYOUT_TEXT = 4000;
/** characters a modal's text input holds */
export const MAX_MODAL_TEXT = 4000;
/** action rows in a (non components v2) message */
export const MAX_ROWS = 5;
/** buttons in an action row (a select fills a row alone) */
export const MAX_ROW_BUTTONS = 5;
/** options in a select menu */
export const MAX_SELECT_OPTIONS = 25;
/** characters in a select menu's placeholder */
export const MAX_SELECT_PLACEHOLDER = 150;
/** characters in a select option's label, value or description */
export const MAX_SELECT_OPTION_TEXT = 100;
/** slash (chat input) commands an application registers */
export const MAX_SLASH_COMMANDS = 100;
/** message commands (Apps on a message) an application registers */
export const MAX_MESSAGE_COMMANDS = 15;
/** user commands (Apps on a member) an application registers */
export const MAX_USER_COMMANDS = 15;
/** suggestions an autocomplete answer holds */
export const MAX_AUTOCOMPLETE_CHOICES = 25;
/** characters in an autocomplete suggestion's name or string value */
export const MAX_CHOICE_TEXT = 100;
/** characters in a slash command's or option's description */
export const MAX_SLASH_DESCRIPTION = 100;
/** texts in a components v2 section */
export const MAX_SECTION_TEXTS = 3;
/** items in a components v2 media gallery */
export const MAX_GALLERY_ITEMS = 10;
/** items in a components v2 collapsible */
export const MAX_COLLAPSIBLE_ITEMS = 10;
/** characters in a collapsible item's label or description */
export const MAX_COLLAPSIBLE_TEXT = 100;
/** action items in an overflow menu, all its groups together (and groups in it) */
export const MAX_MENU_ITEMS = 8;
/** characters in an overflow menu item's description */
export const MAX_MENU_ITEM_DESCRIPTION = 100;
/** characters in a media item's alt text */
export const MAX_MEDIA_DESCRIPTION = 1024;
/** a modal's limits: characters in its title, items' labels and descriptions; items; a choice's options; characters typed */
export const MODAL_LIMITS = {
	title: 45,
	items: 5,
	label: 45,
	description: 100,
	options: 10,
	text: MAX_MODAL_TEXT,
};
/** embeds in a message */
export const MAX_EMBEDS = 10;
/** characters in all of a message's embeds together */
export const MAX_EMBEDS_TEXT = 6000;
/** characters (fields: entries) in each part of an embed */
export const EMBED_LIMITS = {
	title: 256,
	description: 4096,
	fields: 25,
	"field name": 256,
	"field value": 1024,
	footer: 2048,
	author: 256,
};
