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
