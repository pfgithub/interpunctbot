// The ticket command's name, for the command (panel.ts) and for the replies that name it
// where importing the command would make an import cycle (create.ts, disable.ts).

export const TICKET_COMMAND = { slash: "ticket", text: "ticket" } as const;
