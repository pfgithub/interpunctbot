import Info from "../Info";
import { assertNever } from "./errors";
import { clearRequest } from "../RequestManager";
import * as d from "discord-api-types/v10";
import {
	HandleInteractionOpts,
	HandleInteractionResponse,
	IKey,
} from "./gameTypes";

const BasicKeys = {
	rules: "rules",
	joining: { join: "join", end: "end", join_anyway: "join_anyway" },
	playing: { give_up: "give_up" },
};

// type ActionButtonComponent = {
// 	type: 2,
// 	style: 1 | 2 | 3 | 4, // primary, primary (green), secondary, destructive (red)
// 	label?: string,
// 	custom_id: string, // max 100 chars
// 	disabled?: boolean,
// 	emoji?: {name: string, id: string, animated: boolean},
// };
// type LinkButtonComponent = {
// 	type: 2,
// 	style: 5, // URL
// 	label: string,
// 	url: string,
// 	disabled: boolean,
// };
export type CustomID = `#${string}#${string}`;

export const buttonStyles = {
	primary: 1,
	secondary: 2,
	accept: 3,
	deny: 4,
} as const;
export type ButtonStyle = keyof typeof buttonStyles;

type ExtraButtonOpts = {
	disabled?: boolean;
	emoji?: { name: string; id: string; animated: boolean };
};

let global_cid_id = 0;

export function fixID(id: string): CustomID;
export function fixID(id: string | undefined): CustomID | undefined;
export function fixID(id: string | undefined): CustomID | undefined {
	if (id == null) return undefined;
	return `#${(global_cid_id++).toString(36)}#${id}` as const;
}

function button(
	id: string,
	label: string | undefined,
	style: ButtonStyle,
	opts: ExtraButtonOpts,
): d.APIMessageComponent {
	if (id.length > 100) throw new Error("bad id");
	return {
		type: 2,
		style: buttonStyles[style],
		label: label != null ? label.trim() || "\u200b" : undefined,
		custom_id: fixID(id),
		...opts,
	};
}

export type ActionRow =
	d.APIActionRowComponent<d.APIComponentInMessageActionRow>;
export function componentRow(children: d.APIMessageComponent[]): ActionRow {
	if (children.length > 5) throw new Error("too many buttons");
	return {
		type: 1,
		components: children as d.APIComponentInMessageActionRow[],
	};
}

// what is this what
// shouldn't this be the discord api type
export type SampleMessage = {
	content: string;
	components: ActionRow[];
	allowed_mentions: { parse: [] };
	embeds: {
		title: string;
		description: string;
		url?: string;
		color: 0x2f3136;
		timestamp?: string;
		footer?: { icon_url: string; text: string };
		thumbnail?: { url: string };
		image?: { url: string };
		author?: { name: string; url: string; icon_url: string };
		fields?: { name: string; value: string; inline?: boolean }[];
	}[];
};
export type RenderActionButtonActionCallbackOpt<T> = (
	author_id: string,
	info: Info,
	ikey: IKey,
) => HandleInteractionResponse<T> | undefined;
export type RenderActionButtonActionCallback<T> = (
	author_id: string,
	info: Info,
	ikey: IKey,
) => HandleInteractionResponse<T>;
export type RenderActionButtonAction<T> =
	| {
			kind: "callback";
			id: string;
			cb: RenderActionButtonActionCallback<T>;
	  }
	| {
			kind: "link";
			url: string;
	  }
	| {
			kind: "none";
	  };
export type RenderActionButton<T> = {
	kind: "button";

	label: string;
	color: ButtonStyle;
	action: RenderActionButtonAction<T>;
	emoji?: { id: string; name?: string; animated?: boolean };
	disabled?: boolean;
};
type RenderActionSelect<T> = {
	kind: "select";

	action: RenderActionButtonAction<T>;
	options: d.APISelectMenuOption[];
	placeholder?: string;
	min_values?: number;
	max_values?: number;
};
export type RenderActionRow<T> = (
	RenderActionButton<T> | RenderActionSelect<T>
)[];
export type RenderResult<T> = {
	content: string;
	components: RenderActionRow<T>[];
	allowed_mentions: { parse: [] };
	embeds: {
		title: string;
		description: string;
		url?: string;
		color: 0x2f3136;
		timestamp?: string;
		footer?: { icon_url: string; text: string };
		thumbnail?: { url: string };
		image?: { url: string };
		author?: { name: string; url: string; icon_url: string };
		fields?: { name: string; value: string; inline?: boolean }[];
	}[];
};

// if we want to, it's possible to allow multipart things
// like you call the callback multiple times. so for an overlay. like you call the root callback, find the button
// it's in, call that callback, find that button, … repeat

export function renderResultToHandledInteraction<T>(
	rr: RenderResult<T>,
	hia: HandleInteractionOpts<T>,
): HandleInteractionResponse<T> {
	const callbacks = new Map<string, RenderActionButtonActionCallback<T>>();

	rr.components.forEach((component) =>
		component.forEach((itm) => {
			if (itm.action.kind === "callback") {
				const pv = callbacks.get(itm.action.id);
				if (pv && pv !== itm.action.cb) {
					throw new Error(
						"Duplicate key " +
							itm.action.id +
							" with different handler.",
					);
				}
				callbacks.set(itm.action.id, itm.action.cb);
			}
		}),
	);

	if (hia.key_name === "*RELOAD*") {
		clearRequest(hia.author_id);
		return { kind: "update_state", state: hia.state };
	}
	const cb_v = callbacks.get(hia.key_name);
	if (!cb_v) {
		if (hia.key_name !== BasicKeys.joining.join_anyway)
			console.log("Key missing: " + hia.key_name + ", reloading panel.");
		return { kind: "update_state", state: hia.state };
	}

	return cb_v(hia.author_id, hia.info, hia.ikey);
}

export function renderResultToResult(
	rr: RenderResult<unknown>,
	key: (a: string) => string,
): SampleMessage {
	const keys = new Map<string, RenderActionButtonActionCallback<unknown>>();
	return {
		...rr,
		components: rr.components.map((component): ActionRow =>
			componentRow(
				component.map((itm): d.APIMessageComponent => {
					if (itm.action.kind === "callback") {
						const pv = keys.get(itm.action.id);
						if (pv && pv !== itm.action.cb) {
							throw new Error(
								"Duplicate key " +
									itm.action.id +
									" with different handler.",
							);
						}
						if (itm.action.id.includes("|"))
							throw new Error("keys cannot contain `|`");
						keys.set(itm.action.id, itm.action.cb);
					}
					const custom_id =
						itm.action.kind === "callback"
							? key(itm.action.id)
							: itm.action.kind === "link"
								? undefined
								: "NONE";
					if (itm.kind === "button") {
						const lbl = itm.label.trim() || "\u200b";
						return {
							type: 2,
							style:
								itm.action.kind === "link"
									? 5
									: buttonStyles[itm.color],
							url:
								itm.action.kind === "link"
									? itm.action.url
									: (undefined as unknown as string),
							label:
								lbl.length > 80
									? lbl.substring(0, 79) + "…"
									: lbl,
							custom_id: fixID(custom_id),
							disabled: itm.disabled,
							emoji: itm.emoji,
						} as d.APIButtonComponent;
					} else if (itm.kind === "select") {
						return {
							type: 3,
							custom_id: custom_id ?? "NONE",
							options: itm.options,
							min_values: itm.min_values ?? 1,
							max_values: itm.max_values ?? 1,
						};
					} else assertNever(itm);
				}),
			),
		),
	};
}

export { BasicKeys, button };
