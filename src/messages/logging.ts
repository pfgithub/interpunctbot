import Info from "../Info";

export const loggingMessages = {
	attach_files: (info: Info): string =>
		`${info.atme} needs permission to \`Attach Files\` to upload your log file here.
> More Info: <https://interpunct.info/logging>`,
	upload_probably_failed: (info: Info, errorCode: string): string =>
		`(Probably) Failed to upload the log file. For help, join the support server and ask with your error code \`${errorCode}\`.
> More Info: <https://interpunct.info/logging>
> Support Server: <https://discord.gg/HVWCeXc>`,
	log_sent: (info: Info): string =>
		`
> Use \`${info.prefix}log reset\` to clear the log and start a new one.`,
};
