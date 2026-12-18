// An example's steps (src/bot/site/pages.ts exampleHtml) show the part of a tall message
// around where the member clicks, so a long panel doesn't fill the screen at every step;
// "Show all" opens the whole message. The last step, the channel as it ends, stays whole.
(function () {
	var TALL = 420;
	function crop() {
		document
			.querySelectorAll(
				".ip-frame:not(.ip-frame-end) > .ip-discord:not([data-cropped])",
			)
			.forEach(function (box) {
				// a hidden example (the other command form) is measured when it shows
				if (!box.offsetHeight || box.offsetHeight <= TALL + 80) return;
				// a form is the step itself: every field shows
				if (box.querySelector(".modal")) return;
				var pointed = box.querySelector("[data-pointed]");
				if (!pointed) return;
				box.dataset.cropped = "";
				var at =
					pointed.getBoundingClientRect().top -
					box.getBoundingClientRect().top;
				box.style.maxHeight = TALL + "px";
				box.scrollTop = Math.max(0, at - TALL / 2);
				if (box.scrollTop > 0) box.classList.add("ip-cut-top");
				if (box.scrollTop + TALL < box.scrollHeight)
					box.classList.add("ip-cut-bottom");
				var all = document.createElement("button");
				all.type = "button";
				all.className = "ip-show-all";
				all.textContent = "Show all";
				all.addEventListener("click", function () {
					box.style.maxHeight = "";
					box.classList.remove("ip-cut-top", "ip-cut-bottom");
					all.remove();
				});
				box.after(all);
			});
	}
	function init() {
		crop();
		// the slash/text toggle shows the other form's examples
		document.addEventListener("click", function (e) {
			if (
				e.target &&
				e.target.closest &&
				e.target.closest(".ip-syntax-toggle")
			)
				setTimeout(crop);
		});
	}
	if (document.readyState === "loading")
		document.addEventListener("DOMContentLoaded", init);
	else init();
})();
