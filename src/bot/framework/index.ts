// What features import. The wiring to the running bot is in runtime.ts, which features
// never import (so they and their tests don't start a bot).

export { arg } from "./args";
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
	bareName,
	MAX_MENU_EMOJIS,
	NONE,
	serverEmojis,
	type MenuEmoji,
} from "./emoji-menu";
export type { ChannelArg, Choice, EmojiArg, RoleArg, UserArg } from "./args";
export type { Ask } from "./skipped-asks";
export type { Audience } from "./guild-settings";
export { command, notice, slashGroup } from "./command";
export {
	callMarkdown,
	inOnePlace,
	moved,
	removed,
	renamed,
	retired,
	type MovedTo,
} from "./notices";
export type { Command, CommandDocs } from "./command";
export type { Install, Localizations } from "./command";
export { inServer } from "./context";
export type {
	Ctx,
	GuildCtx,
	FetchedMessage,
	GuildEmoji,
	GuildLookup,
	GuildMember,
} from "./context";
export { embed } from "./embed";
export type { Embed } from "./embed";
export { docsError, docsUrl, docsUsage, renderDocs } from "./docs/command-docs";
export { hiddenDocs } from "./hidden-docs";
export {
	code,
	inlineCode,
	loadCommandPrefix,
	nameCommand,
	typedCommand,
} from "./naming";
export { usageFail } from "./usage-fail";
export { callOf, type CallArgs } from "./naming";
export { element, inactive, onlyFor } from "./elements";
export type { Element, Update } from "./elements";
export { UserError } from "./errors";
// the markers and the internal-error texts, for the style samples (features/styles)
export {
	internalErrorText,
	MARKERS,
	createErrorCode,
	refusedForPermission,
} from "./errors";
export { emoji, hasEmoji } from "./app-emojis";
export { docsPage, errorPage } from "./feature";
export type { DocsPage, Feature } from "./feature";
export {
	areaHeader,
	areaHeading,
	settingsBackRow,
	type SettingsArea,
} from "./settings-area";
export type { Field, Input } from "./input";
export {
	ACCENT,
	container,
	file,
	fitsLimits,
	gallery,
	layout,
	row,
	section,
	separator,
	textBlock,
	thumbnail,
} from "./layout";
export type { Block, InnerBlock, Layout, Media, Thumbnail } from "./layout";
export {
	boxValue,
	checkDesign,
	designCode,
	designHint,
	designGist,
	designLayout,
	designSlots,
	dropBlocks,
	designTexts,
	editorLink,
	editorMarkdown,
	isDesignCode,
	pictureLink,
	mapDesignTexts,
	postedDesign,
	postedRows,
	readBox,
	readDesignCode,
	rowsAsBlock,
	SLOTS,
	starterDesign,
	storedDesign,
	takeLinkRows,
	type Design,
	type SlotFill,
	type SlotName,
} from "./design";
export {
	button,
	channelSelect,
	mentionableSelect,
	message,
	modal,
	roleSelect,
	select,
	userSelect,
} from "./message";
export {
	escapeMarkdown,
	escapeNoPings,
	markup,
	mention,
	raw,
	slashMention,
	Text,
} from "./markup";
export type {
	Button,
	Modal,
	LegacyMessage,
	Poll,
	Row,
	Select,
	SelectOption,
	Upload,
} from "./message";
export {
	checkbox,
	checkboxGroup,
	fileUpload,
	labelled,
	modalText,
	radioGroup,
	selectInput,
	textInput,
} from "./modal";
export type { ChoiceOption, ModalInput, ModalItem } from "./modal";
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
} from "./requires";
export { roleDisplay } from "./role-display";
export { canManageRole, cantGiveRole, manageRoleError } from "./roles";
export type { RoleRefusal } from "./roles";
export type { BotPerm, InServer, Requires, RunnerPerm } from "./requires";
export type { TextFallback } from "./text";
export {
	answerFirst,
	defer,
	fail,
	noAnswer,
	openModal,
	reply,
	update,
	warning,
	withWarnings,
} from "./response";
export type { Response } from "./response";
export type { View } from "./view";
export {
	hasMentionEveryone,
	olderTextMentions,
	withoutUnsendable,
	setterMentions,
	textWithMentions,
} from "./mentions";
export { MAX_CHOICES, messageAction, messageUrl } from "./menu";
export type { MessageAction } from "./menu";
export { elementRoute, inertButton, route } from "./routes";
export type { ElementPress, Route } from "./routes";
export { fillMember, memberValues, tooLongToPost } from "./fill-member";
export {
	MAX_CONTENT,
	MAX_MODAL_TEXT,
	MAX_ROW_BUTTONS,
	MAX_SELECT_OPTIONS,
	MAX_SELECT_OPTION_TEXT,
} from "./limits";
export type { ReactionCtx } from "./events";
export type {
	MemberAddPayload,
	MemberRemovePayload,
	MessagePayload,
	ReactionPayload,
} from "./payloads";
export { timedEvent } from "./timers";
export type { BackgroundCtx } from "./timers";
export { durationFromText, typedTime } from "./duration";
export type { FetchedButton, GuildSettings } from "./context";
