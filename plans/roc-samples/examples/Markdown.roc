## Clearly worse: string munging that TS does with a regex. quote.ts:
##   const unescaped = text.replace(/\\(\*|_|`|~|\\)/g, "$1");
##   const escaped = unescaped.replace(/(\*|_|`|~|\\)/g, "\\$1");
## Roc 0.1.0 has no regex, so it's a hand-written scan.

special : List(U8)
special = Str.to_utf8("*_`~\\")

escape_markdown : Str -> Str
escape_markdown = |text| {
	bytes = text.to_utf8()
	var $out = []
	var $i = 0
	while $i < bytes.len() {
		b = bytes.get($i) ?? 0
		next = bytes.get($i + 1)
		# unescape "\x" first, so already-escaped text isn't escaped twice
		(char, step) = match next {
			Ok(n) if b == '\\' and special.contains(n) => (n, 2)
			_ => (b, 1)
		}
		if special.contains(char) {
			$out = $out.append('\\')
		}
		$out = $out.append(char)
		$i = $i + step
	}
	Str.from_utf8_lossy($out)
}

expect escape_markdown("a*b_c") == "a\\*b\\_c"
expect escape_markdown("already \\*escaped") == "already \\*escaped"
