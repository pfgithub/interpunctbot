// What features import. The wiring to the running bot is in runtime.ts, which features
// never import (so they and their tests don't start a bot).

export { arg } from "./args";
export type { ChannelArg, EmojiArg, UserArg } from "./args/entities";
export type { RoleArg } from "./args/roles";
export type { Choice } from "./args/core";
export {
	askedBy,
	asksSkipped,
	checkAnswer,
	expiredText,
	confirmation,
	skipAsks,
	finished,
	readAsked,
} from "./asking";
export { elementPageButtons, pageButtons, pageOf } from "./paging";
export {
	CARD_PAGE_SIZE,
	cardList,
	itemCard,
	jumpPage,
	type CardListOpts,
	type CardState,
	type ItemCard,
} from "./card-list";
export {
	bareName,
	EMOJI_FIELD,
	emojiForm,
	MAX_MENU_EMOJIS,
	NONE,
	serverEmojis,
	storedEmojiMarkup,
	TYPE_EMOJI,
	typedEmoji,
	typeEmojiOption,
	unlistedEmojis,
	type MenuEmoji,
} from "./emoji-menu";
export type { Ask } from "./skipped-asks";
export type { Audience } from "./guild-settings";
export {
	command,
	hiddenDocs,
	notice,
	slashGroup,
	type Command,
	type CommandDocs,
	type Install,
} from "./command";
export {
	callMarkdown,
	inOnePlace,
	moved,
	movedSlash,
	type MovedSlash,
	retired,
	type MovedTo,
} from "./notices";
export {
	INTERACTION_TOKEN_MS,
	inServer,
	type Ctx,
	type GuildCtx,
	type FetchedMessage,
	type ListedMessage,
	type GuildEmoji,
	type GuildLookup,
	type GuildMember,
	type FetchedButton,
	type GuildSettings,
} from "./context";
export { embed, type Embed } from "./embed";
export {
	docsError,
	docsUrl,
	docsUsage,
	helpButton,
	HELP_PAGE_PREFIX,
	renderDocs,
} from "./docs/command-docs";
export { callsIn, commandsNamed, docsCall } from "./docs/text";
export type { TextNode } from "./text-tree";
export {
	code,
	inlineCode,
	loadCommandPrefix,
	nameCommand,
	typedCommand,
	callOf,
	type CallArgs,
} from "./naming";
export { usageFail } from "./usage-fail";
export {
	element,
	onlyFor,
	viewWithIds,
	type Element,
	type Update,
} from "./elements";
export { inactive } from "./elements/press";
// UserError, then the markers and the internal-error texts for the style samples (features/styles)
export {
	UserError,
	internalErrorText,
	MARKERS,
	createErrorCode,
	refusedForPermission,
} from "./errors";
export { emoji, emojiText, hasEmoji } from "./app-emojis";
export { docsPage, errorPage, type DocsPage, type Feature } from "./feature";
export {
	areaHeader,
	areaHeading,
	settingsBackRow,
	type SettingsArea,
} from "./settings-area";
export {
	areaButton,
	areaButtonFor,
	areaDenial,
	openAreaButton,
} from "./area-button";
export type { Field, Input } from "./input";
export {
	ACCENT,
	collapsible,
	container,
	file,
	fitsLimits,
	layoutSize,
	mostThatFit,
	gallery,
	layout,
	row,
	section,
	separator,
	textBlock,
	thumbnail,
	type Block,
	type CollapsibleItem,
	type InnerBlock,
	type ItemBlock,
	type Layout,
	type Media,
	type Thumbnail,
} from "./layout";
export {
	designGist,
	designSlots,
	designTexts,
	mapDesignTexts,
	slotOf,
	SLOTS,
	starterDesign,
	type Design,
	type Part,
	type SlotName,
} from "./design";
export { checkDesign, pictureLink } from "./design/check";
export {
	designCode,
	editorLink,
	editorMarkdown,
	isDesignCode,
	readDesignCode,
} from "./design/code";
export {
	boxValue,
	designHint,
	readBox,
	readBoxAsTyped,
	storedDesign,
	unpostable,
} from "./design/forms";
export {
	dropBlocks,
	postedDesign,
	postedRows,
	rowsAsBlock,
	ownRowsAs,
	takeLinkRows,
} from "./design/posted";
export { designLayout, type SlotFill } from "./design/render";
export {
	button,
	channelSelect,
	mentionableSelect,
	message,
	modal,
	overflowMenu,
	roleSelect,
	select,
	stripPosition,
	userSelect,
	type Button,
	type LayoutRow,
	type MenuItem,
	type Modal,
	type LegacyMessage,
	type OverflowMenu,
	type Poll,
	type Row,
	type Select,
	type SelectOption,
	type Upload,
} from "./message";
export {
	channelMention,
	concatText,
	escapeMarkdown,
	escapeNoPings,
	joinText,
	markdownOf,
	markup,
	mention,
	raw,
	slashMention,
	splitText,
	Text,
	timestamp,
	treeText,
} from "./markup";
export {
	fixedText,
	joinPlain,
	localize,
	plainOf,
	plainText,
	renderedPlain,
	textOf,
	userMarkdown,
	userPlain,
	userText,
	type Catalog,
	type Localized,
	type LocalizedPlain,
	Plain,
	type PlainLike,
	type TextLike,
	type TextOptions,
} from "./i18n";
export {
	checkbox,
	checkboxGroup,
	colorPicker,
	fileUpload,
	labelled,
	modalText,
	radioGroup,
	selectInput,
	textInput,
	type ChoiceOption,
	type ModalInput,
	type ModalItem,
} from "./modal";
export {
	cantPostIn,
	presserCantManage,
	presserCantPostIn,
	checkRequires,
	denial,
	funOn,
	manageServer,
	runnerHasIn,
	runnerPermissionsIn,
	type BotPerm,
	type InServer,
	type Requires,
	type RunnerPerm,
} from "./requires";
export { roleDisplay, roleText } from "./role-display";
export {
	canManageRole,
	cantGiveRole,
	manageRoleError,
	type RoleRefusal,
} from "./roles";
export type { TextFallback } from "./text";
export { splitAtNewlines } from "./text";
export type { IfMarked } from "./sensitive";
export {
	answerFirst,
	progress,
	defer,
	fail,
	noAnswer,
	openModal,
	reply,
	update,
	warning,
	savedWarning,
	withWarnings,
	type Response,
	type Sent,
} from "./response";
export type { View } from "./view";
export {
	hasMentionEveryone,
	olderTextMentions,
	withoutUnsendable,
	setterMentions,
	textWithMentions,
} from "./mentions";
export {
	messageCommand,
	messageUrl,
	userCommand,
	type MessageCommand,
	type TargetUser,
	type UserCommand,
} from "./menu";
export {
	elementRoute,
	inertButton,
	route,
	type ElementPress,
	type Route,
} from "./routes";
export {
	fillMember,
	fitToPost,
	memberValues,
	tooLongToPost,
} from "./fill-member";
export {
	MAX_COLLAPSIBLE_ITEMS,
	MAX_COLLAPSIBLE_TEXT,
	MAX_CONTENT,
	MAX_EMBEDS,
	MAX_GALLERY_ITEMS,
	MAX_MODAL_TEXT,
	MAX_ROW_BUTTONS,
	MAX_SELECT_OPTIONS,
	MAX_SELECT_OPTION_TEXT,
	MAX_LAYOUT_TEXT,
	MAX_AUTOCOMPLETE_CHOICES,
} from "./limits";
export type { ReactionCtx } from "./events";
export type {
	MemberAddPayload,
	MemberRemovePayload,
	MessagePayload,
	ReactionPayload,
	ReactionRemovePayload,
} from "./payloads";
export { timedEvent, type BackgroundCtx } from "./timers";
export { durationFromText, typedTime } from "./duration";
export {
	CUSTOM_TIME,
	customTime,
	customTimeOption,
	deletedAlready,
	pickedTime,
	timesWith,
	withDraft,
} from "./drafts";
