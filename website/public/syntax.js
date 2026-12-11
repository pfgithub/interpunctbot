// Slash or text syntax for command references (<code class="ip-cmd"> holding .ip-form-slash and .ip-form-text).
// Slash by default; ?syntax=text (used by links from ip!help) or the toggle switches, and
// the choice is remembered in this browser.
(function () {
	// wildcard redirects (the old Netlify /support/* rules): GitHub Pages serves 404.html for these
	var wild = {
		"/support/": "https://discord.gg/e7BmyqD",
		"/invite/": "/invite/",
		"/invite_no_slash/": "/invite_no_slash/",
	};
	for (var prefix in wild) {
		if (
			location.pathname.indexOf(prefix) === 0 &&
			location.pathname !== prefix &&
			document.title.indexOf("404") === 0
		) {
			location.replace(wild[prefix]);
			return;
		}
	}

	var KEY = "ip-syntax";
	function get() {
		var q = new URLSearchParams(location.search).get("syntax");
		if (q === "text" || q === "slash") {
			set(q);
			return q;
		}
		try {
			return localStorage.getItem(KEY) === "text" ? "text" : "slash";
		} catch (e) {
			return "slash";
		}
	}
	function set(v) {
		try {
			localStorage.setItem(KEY, v);
		} catch (e) {
			/* private mode */
		}
	}
	function apply(mode) {
		// CSS shows .ip-form-slash or .ip-form-text, and the matching recorded examples
		document.documentElement.dataset.syntax = mode;
		document
			.querySelectorAll(".ip-syntax-toggle button")
			.forEach(function (b) {
				b.setAttribute("aria-pressed", String(b.dataset.mode === mode));
			});
	}
	function init() {
		var cmds = document.querySelectorAll(
			".ip-form-slash, .ip-example[data-form=slash]",
		);
		if (cmds.length) {
			var content = document.querySelector(".prose");
			if (content) {
				var bar = document.createElement("div");
				bar.className = "ip-syntax-toggle";
				bar.setAttribute("data-pagefind-ignore", "");
				bar.setAttribute("role", "group");
				bar.setAttribute("aria-label", "Command syntax");
				bar.innerHTML =
					'<span>Show commands as</span><button type="button" data-mode="slash">/slash</button><button type="button" data-mode="text">ip!text</button>';
				bar.addEventListener("click", function (e) {
					var m =
						e.target && e.target.dataset && e.target.dataset.mode;
					if (m) {
						set(m);
						apply(m);
					}
				});
				var h1 = content.querySelector("h1");
				content.insertBefore(
					bar,
					h1 ? h1.nextSibling : content.firstChild,
				);
			}
		}
		apply(get());
	}
	if (document.readyState === "loading")
		document.addEventListener("DOMContentLoaded", init);
	else init();
})();
